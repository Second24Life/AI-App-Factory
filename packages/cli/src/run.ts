import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { parseCliArgs, type PromptSource } from './args.js';
import { helpText } from './help.js';
import { runPipelineStub, type PipelineResult, type RunPipeline } from './pipeline-stub.js';
import { CLI_NAME, CLI_VERSION } from './version.js';

export const EXIT_OK = 0;
export const EXIT_RUNTIME_ERROR = 1;
export const EXIT_USAGE_ERROR = 2;

export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  cwd: string;
  readTextFile: (filePath: string) => Promise<string>;
  runPipeline: RunPipeline;
}

/** JSON summary printed with `--json`. Stable contract for scripts and the API layer. */
export type CliJsonResult =
  | {
      ok: true;
      version: string;
      status: PipelineResult['status'];
      message: string;
      prompt: string;
      promptSource: PromptSource['kind'];
      outDir: string;
      stages: PipelineResult['stages'];
    }
  | {
      ok: false;
      version: string;
      error: { code: 'usage_error' | 'runtime_error'; message: string };
    };

export function defaultIo(): CliIo {
  return {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    cwd: process.cwd(),
    readTextFile: (filePath) => readFile(filePath, 'utf8'),
    runPipeline: runPipelineStub,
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

  let result: PipelineResult;
  try {
    result = await io.runPipeline({ prompt, outDir });
  } catch (error) {
    return fail(io, args.json, 'runtime_error', errorMessage(error), EXIT_RUNTIME_ERROR);
  }

  if (args.json) {
    const summary: CliJsonResult = {
      ok: true,
      version: CLI_VERSION,
      status: result.status,
      message: result.message,
      prompt,
      promptSource: args.prompt.kind,
      outDir,
      stages: result.stages,
    };
    io.stdout(`${JSON.stringify(summary, null, 2)}\n`);
  } else {
    io.stdout(
      [
        `${CLI_NAME}: ${result.message}`,
        `  prompt:  ${truncate(prompt, 80)}`,
        `  out:     ${outDir}`,
        `  stages:  ${result.stages.join(' -> ')}`,
        '',
      ].join('\n'),
    );
  }
  return EXIT_OK;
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

function fail(
  io: CliIo,
  json: boolean,
  code: 'usage_error' | 'runtime_error',
  message: string,
  exitCode: number,
): number {
  if (json) {
    const summary: CliJsonResult = { ok: false, version: CLI_VERSION, error: { code, message } };
    io.stdout(`${JSON.stringify(summary, null, 2)}\n`);
  } else {
    const hint = code === 'usage_error' ? `\nRun "${CLI_NAME} --help" for usage.` : '';
    io.stderr(`${CLI_NAME}: ${message}${hint}\n`);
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
