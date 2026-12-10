import { parseArgs } from 'node:util';

import { parseProviderId, type LlmProviderId } from '@aaf/llm';

export const DEFAULT_OUT_DIR = './out';
export const DEFAULT_MAX_FIX_ITERATIONS = 3;

/** Where the app description came from. */
export type PromptSource =
  | { kind: 'flag'; text: string }
  | { kind: 'positional'; text: string }
  | { kind: 'file'; path: string };

export type ParsedArgs =
  | { command: 'help' }
  | { command: 'version' }
  | {
      command: 'run';
      prompt: PromptSource;
      outDir: string;
      json: boolean;
      force: boolean;
      validate: boolean;
      maxFixIterations: number;
      /** When set, wire real/fake LLM into intake / planner / fixer. */
      llm?: LlmProviderId;
      llmBaseUrl?: string;
      escalate: boolean;
      /** Opt-in path to a dotenv file (default: do not load cwd `.env`). */
      envFile?: string;
    }
  | { command: 'error'; message: string; json: boolean };

const OPTIONS = {
  prompt: { type: 'string', short: 'p' },
  'prompt-file': { type: 'string', short: 'f' },
  out: { type: 'string', short: 'o' },
  json: { type: 'boolean', default: false },
  force: { type: 'boolean', default: false },
  validate: { type: 'boolean', default: false },
  'max-fix-iterations': { type: 'string' },
  llm: { type: 'string' },
  'llm-base-url': { type: 'string' },
  escalate: { type: 'boolean', default: false },
  'env-file': { type: 'string' },
  help: { type: 'boolean', short: 'h', default: false },
  version: { type: 'boolean', short: 'v', default: false },
} as const;

/** Parse `aaf` argv (without the node/script prefix). Never throws. */
export function parseCliArgs(argv: readonly string[]): ParsedArgs {
  // Detect --json up front so even argument errors can be reported as JSON.
  const json = argv.includes('--json');

  let parsed;
  try {
    parsed = parseArgs({ args: [...argv], options: OPTIONS, allowPositionals: true, strict: true });
  } catch (error) {
    return { command: 'error', message: errorMessage(error), json };
  }

  const { values, positionals } = parsed;
  if (values.help) return { command: 'help' };
  if (values.version) return { command: 'version' };

  const positionalText = positionals.join(' ').trim();
  const sources: PromptSource[] = [];
  if (values.prompt !== undefined) sources.push({ kind: 'flag', text: values.prompt.trim() });
  if (values['prompt-file'] !== undefined) {
    sources.push({ kind: 'file', path: values['prompt-file'] });
  }
  if (positionalText !== '') sources.push({ kind: 'positional', text: positionalText });

  if (sources.length === 0) {
    return {
      command: 'error',
      message:
        'Missing app description: pass --prompt, --prompt-file, or a positional description.',
      json,
    };
  }
  if (sources.length > 1) {
    return {
      command: 'error',
      message: 'Use only one of --prompt, --prompt-file, or a positional description.',
      json,
    };
  }

  const prompt = sources[0]!;
  if (prompt.kind === 'flag' && prompt.text === '') {
    return { command: 'error', message: '--prompt must not be empty.', json };
  }
  if (prompt.kind === 'file' && prompt.path.trim() === '') {
    return { command: 'error', message: '--prompt-file must not be empty.', json };
  }

  const outDir = values.out ?? DEFAULT_OUT_DIR;
  if (outDir.trim() === '') {
    return { command: 'error', message: '--out must not be empty.', json };
  }

  const maxFixRaw = values['max-fix-iterations'];
  let maxFixIterations = DEFAULT_MAX_FIX_ITERATIONS;
  if (maxFixRaw !== undefined) {
    const parsedMax = Number.parseInt(maxFixRaw, 10);
    if (!Number.isFinite(parsedMax) || parsedMax < 1) {
      return {
        command: 'error',
        message: '--max-fix-iterations must be a positive integer.',
        json,
      };
    }
    maxFixIterations = parsedMax;
  }

  let llm: LlmProviderId | undefined;
  if (values.llm !== undefined) {
    try {
      llm = parseProviderId(values.llm);
      if (llm === undefined) {
        return {
          command: 'error',
          message: '--llm must be fake | anthropic | openai-compatible.',
          json,
        };
      }
    } catch (error) {
      return { command: 'error', message: errorMessage(error), json };
    }
  }

  const llmBaseUrl = values['llm-base-url']?.trim();
  if (values['llm-base-url'] !== undefined && (llmBaseUrl === undefined || llmBaseUrl === '')) {
    return { command: 'error', message: '--llm-base-url must not be empty.', json };
  }

  const envFileRaw = values['env-file'];
  let envFile: string | undefined;
  if (envFileRaw !== undefined) {
    envFile = envFileRaw.trim();
    if (envFile === '') {
      return { command: 'error', message: '--env-file must not be empty.', json };
    }
  }

  return {
    command: 'run',
    prompt,
    outDir,
    json: values.json,
    force: values.force,
    validate: values.validate,
    maxFixIterations,
    ...(llm !== undefined ? { llm } : {}),
    ...(llmBaseUrl !== undefined && llmBaseUrl !== '' ? { llmBaseUrl } : {}),
    escalate: values.escalate,
    ...(envFile !== undefined ? { envFile } : {}),
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
