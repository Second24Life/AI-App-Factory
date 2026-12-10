import { readFile } from 'node:fs/promises';
import path from 'node:path';

import {
  asLlmPort,
  createLlmProvider,
  loadLlmConfig,
  type LlmConfig,
  type LlmProvider,
  type LlmProviderId,
} from '@aaf/llm';
import {
  createFeatureExtractor,
  createLlmFixer,
  runPipeline as defaultRunPipeline,
  toFixLoopJson,
  tryResolveDefaultTemplateRoot,
  type PipelineOptions,
  type PipelineResult,
  type RunPipeline,
} from '@aaf/pipeline';

import { parseCliArgs, type PromptSource } from './args.js';
import { helpText } from './help.js';
import { loadEnvFile, shouldLoadDotEnv } from './load-env.js';
import { CLI_NAME, CLI_VERSION } from './version.js';

export const EXIT_OK = 0;
export const EXIT_RUNTIME_ERROR = 1;
export const EXIT_USAGE_ERROR = 2;
/**
 * Pipeline finished and wrote output, but at least one stage used a stub
 * (unknown `templateId`, unresolved `templates/`, or `forceStub`). See `--json`
 * `warnings` / `generator` for the reason. Successful template generation exits `0`.
 */
export const EXIT_STUB = 3;

export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  cwd: string;
  readTextFile: (filePath: string) => Promise<string>;
  runPipeline: RunPipeline;
  /** Skip loading `.env` (tests). */
  skipEnvFile?: boolean;
}

/** Compact validation summary embedded in `--json` output. */
export interface CliValidationSummary {
  ok: boolean;
  steps: Array<{
    id: string;
    status: string;
    exitCode: number | null;
  }>;
}

/** Compact feature list embedded in `--json` output (from intake extraction / plan). */
export interface CliFeatureSummary {
  id: string;
  title: string;
  priority?: string;
}

/** JSON summary printed with `--json`. Stable contract for scripts and the API layer. */
export type CliJsonResult =
  | {
      ok: true;
      version: string;
      status: Exclude<PipelineResult['status'], 'failed'>;
      message: string;
      prompt: string;
      promptSource: PromptSource['kind'];
      outDir: string;
      stages: PipelineResult['stages'];
      stubStages: PipelineResult['stubStages'];
      /** Extracted intake features (empty when core-only). */
      features: CliFeatureSummary[];
      /** Starter template chosen by intake. */
      templateId?: string;
      /** Obvious entity names from intake / plan. */
      entities: string[];
      /** `template` or `stub` — which generator produced the tree. */
      generator?: string;
      /** Stub-fallback / stage notices (non-empty when exit 3 is likely). */
      warnings?: string[];
      validation?: CliValidationSummary;
      fixLoop?: Record<string, unknown>;
    }
  | {
      ok: false;
      version: string;
      error: {
        code: 'usage_error' | 'runtime_error' | 'pipeline_failed';
        message: string;
        stage?: PipelineResult['stages'][number];
      };
      validation?: CliValidationSummary;
      fixLoop?: Record<string, unknown>;
    };

export function defaultIo(): CliIo {
  return {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    cwd: process.cwd(),
    readTextFile: (filePath) => readFile(filePath, 'utf8'),
    runPipeline: defaultRunPipeline,
  };
}

/** Run the CLI and return the process exit code. Does not call `process.exit`. */
export async function runCli(argv: readonly string[], io: CliIo = defaultIo()): Promise<number> {
  const args = parseCliArgs(argv);

  switch (args.command) {
    case 'help':
      io.stdout(helpText());
      return EXIT_OK;
    case 'version':
      io.stdout(`${CLI_VERSION}\n`);
      return EXIT_OK;
    case 'error':
      return fail(io, args.json, 'usage_error', args.message, EXIT_USAGE_ERROR);
  }

  // Opt-in only: cwd `.env` must not silently redirect LLM traffic.
  if (!io.skipEnvFile && shouldLoadDotEnv(process.env, args.envFile)) {
    loadEnvFile(io.cwd, args.envFile ?? '.env');
  }

  let prompt: string;
  try {
    prompt = await resolvePrompt(args.prompt, io);
  } catch (error) {
    return fail(io, args.json, 'runtime_error', errorMessage(error), EXIT_RUNTIME_ERROR);
  }
  if (prompt === '') {
    return fail(io, args.json, 'usage_error', 'Prompt file is empty.', EXIT_USAGE_ERROR);
  }

  const outDir = path.resolve(io.cwd, args.outDir);

  let pipelineOptions: PipelineOptions;
  try {
    pipelineOptions = buildPipelineOptions(io.cwd, {
      force: args.force,
      validate: args.validate,
      maxFixIterations: args.maxFixIterations,
      ...(args.llm !== undefined ? { llm: args.llm } : {}),
      ...(args.llmBaseUrl !== undefined ? { llmBaseUrl: args.llmBaseUrl } : {}),
      escalate: args.escalate,
    });
  } catch (error) {
    return fail(io, args.json, 'usage_error', errorMessage(error), EXIT_USAGE_ERROR);
  }

  let result: PipelineResult;
  try {
    result = await io.runPipeline({ prompt, outDir }, pipelineOptions);
  } catch (error) {
    return fail(io, args.json, 'runtime_error', errorMessage(error), EXIT_RUNTIME_ERROR);
  }

  if (result.status === 'failed') {
    if (!args.json && result.fixLoop !== undefined) {
      io.stderr(`${result.fixLoop.summary}\n`);
    }
    return fail(
      io,
      args.json,
      'pipeline_failed',
      result.error?.message ?? result.message,
      EXIT_RUNTIME_ERROR,
      result.error?.stage,
      toValidationSummary(result),
      result.fixLoop !== undefined ? toFixLoopJson(result.fixLoop) : undefined,
    );
  }

  if (args.json) {
    const validation = toValidationSummary(result);
    const features = toFeatureSummary(result);
    const entities = toEntityNames(result);
    const templateId = result.extraction?.templateId ?? result.plan?.templateId;
    const summary: CliJsonResult = {
      ok: true,
      version: CLI_VERSION,
      status: result.status,
      message: result.message,
      prompt,
      promptSource: args.prompt.kind,
      outDir,
      stages: result.stages,
      stubStages: result.stubStages,
      features,
      entities,
      ...(templateId !== undefined ? { templateId } : {}),
      ...(result.generator !== undefined ? { generator: result.generator } : {}),
      ...(result.warnings !== undefined && result.warnings.length > 0
        ? { warnings: result.warnings }
        : {}),
      ...(validation !== undefined ? { validation } : {}),
      ...(result.fixLoop !== undefined ? { fixLoop: toFixLoopJson(result.fixLoop) } : {}),
    };
    io.stdout(`${JSON.stringify(summary, null, 2)}\n`);
  } else {
    const stubNote =
      result.stubStages.length > 0 ? `\n  stubs:   ${result.stubStages.join(', ')}` : '';
    const generatorNote =
      result.generator !== undefined ? `\n  generator: ${result.generator}` : '';
    const warningNote =
      result.warnings !== undefined && result.warnings.length > 0
        ? `\n  warnings: ${result.warnings.join(' | ')}`
        : '';
    const lines = [
      `${CLI_NAME}: ${result.message}`,
      `  prompt:  ${truncate(prompt, 80)}`,
      `  out:     ${outDir}`,
      `  stages:  ${result.stages.join(' -> ')}${stubNote}${generatorNote}${warningNote}`,
    ];
    if (result.fixLoop !== undefined) {
      lines.push(result.fixLoop.summary);
    }
    lines.push('');
    io.stdout(lines.join('\n'));
  }

  return result.status === 'stub' ? EXIT_STUB : EXIT_OK;
}

function buildPipelineOptions(
  cwd: string,
  flags: {
    force: boolean;
    validate: boolean;
    maxFixIterations: number;
    llm?: LlmProviderId;
    llmBaseUrl?: string;
    escalate: boolean;
  },
): PipelineOptions {
  const options: PipelineOptions = {};
  if (flags.force) options.overwrite = true;
  const templateRoot = tryResolveDefaultTemplateRoot(cwd);
  if (templateRoot !== undefined) {
    options.generate = { templateRoot };
  }

  const llmBundle = resolveLlm(flags.llm, flags.llmBaseUrl);

  if (flags.validate) {
    const validateAndFix: NonNullable<PipelineOptions['validateAndFix']> = {
      maxIterations: flags.maxFixIterations,
    };
    if (llmBundle !== undefined) {
      validateAndFix.fixer = createLlmFixer({
        provider: llmBundle.provider,
        config: llmBundle.config,
        role: 'fix',
      });
      if (flags.escalate) {
        validateAndFix.escalate = true;
        validateAndFix.escalateFixer = createLlmFixer({
          provider: llmBundle.provider,
          config: llmBundle.config,
          role: 'escalate',
        });
      }
    }
    options.validateAndFix = validateAndFix;
  } else if (flags.escalate) {
    throw new Error('--escalate requires --validate.');
  }

  if (llmBundle !== undefined) {
    options.llm = asLlmPort({
      provider: llmBundle.provider,
      config: llmBundle.config,
      role: 'codegen',
    });
    options.featureExtractor = createFeatureExtractor({
      mode: 'llm',
      provider: llmBundle.provider,
      config: llmBundle.config,
    });
  }

  return options;
}

function resolveLlm(
  cliProvider: LlmProviderId | undefined,
  cliBaseUrl: string | undefined,
): { provider: LlmProvider; config: LlmConfig } | undefined {
  const config = loadLlmConfig({
    ...(cliProvider !== undefined ? { provider: cliProvider } : {}),
    ...(cliBaseUrl !== undefined ? { baseUrl: cliBaseUrl } : {}),
  });
  if (config === undefined) return undefined;
  return { provider: createLlmProvider({ config }), config };
}

async function resolvePrompt(source: PromptSource, io: CliIo): Promise<string> {
  if (source.kind !== 'file') return source.text;
  const filePath = path.resolve(io.cwd, source.path);
  try {
    return (await io.readTextFile(filePath)).trim();
  } catch (error) {
    throw new Error(`Cannot read prompt file "${filePath}": ${errorMessage(error)}`);
  }
}

function toValidationSummary(result: PipelineResult): CliValidationSummary | undefined {
  if (result.validation === undefined) return undefined;
  return {
    ok: result.validation.ok,
    steps: result.validation.steps.map((step) => ({
      id: step.id,
      status: step.status,
      exitCode: step.exitCode,
    })),
  };
}

function toFeatureSummary(result: PipelineResult): CliFeatureSummary[] {
  const extracted = result.extraction?.features;
  if (extracted !== undefined) {
    return extracted.map((feature) => {
      if (typeof feature === 'string') {
        return { id: feature, title: feature };
      }
      return {
        id: feature.id ?? feature.title,
        title: feature.title,
        ...(feature.priority !== undefined ? { priority: feature.priority } : {}),
      };
    });
  }
  const modules = result.plan?.modules ?? [];
  return modules
    .filter((module) => module.kind !== 'core')
    .map((module) => ({
      id: module.id,
      title: module.title,
    }));
}

/**
 * Single source for CLI `--json` `entities`: always the planner's `plan.entities`
 * (what the pipeline actually committed to). Intake hints are not mixed in.
 */
function toEntityNames(result: PipelineResult): string[] {
  return (result.plan?.entities ?? []).map((entity) => entity.name);
}

function fail(
  io: CliIo,
  json: boolean,
  code: 'usage_error' | 'runtime_error' | 'pipeline_failed',
  message: string,
  exitCode: number,
  stage?: PipelineResult['stages'][number],
  validation?: CliValidationSummary,
  fixLoop?: Record<string, unknown>,
): number {
  if (json) {
    const summary: CliJsonResult = {
      ok: false,
      version: CLI_VERSION,
      error: {
        code,
        message,
        ...(stage !== undefined ? { stage } : {}),
      },
      ...(validation !== undefined ? { validation } : {}),
      ...(fixLoop !== undefined ? { fixLoop } : {}),
    };
    io.stdout(`${JSON.stringify(summary, null, 2)}\n`);
  } else {
    const hint = code === 'usage_error' ? `\nRun "${CLI_NAME} --help" for usage.` : '';
    const stagePrefix = stage !== undefined ? `[${stage}] ` : '';
    io.stderr(`${CLI_NAME}: ${stagePrefix}${message}${hint}\n`);
  }
  return exitCode;
}

function truncate(text: string, max: number): string {
  const singleLine = text.replace(/\s+/g, ' ');
  return singleLine.length <= max ? singleLine : `${singleLine.slice(0, max - 1)}…`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
