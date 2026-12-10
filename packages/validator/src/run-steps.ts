import { parseTypeScriptDiagnostics } from './diagnostics.js';
import { runCommand } from './run-command.js';
import { isValidationStepId, VALIDATION_STEPS, type ValidationStepId } from './steps.js';
import type { StepResult } from './types.js';

const DEFAULT_TIMEOUT_MS = 5 * 60_000;
const DEFAULT_MAX_LOG_CHARS = 64_000;

export interface RunStepsOptions {
  cwd: string;
  steps: readonly ValidationStepId[];
  timeoutMs?: number;
  stopOnFailure?: boolean;
  maxLogChars?: number;
}

/** Shared step runner used by `validate(tree)` and `validateProject(dir)`. */
export async function runValidationSteps(options: RunStepsOptions): Promise<StepResult[]> {
  for (const id of options.steps) {
    if (!isValidationStepId(id)) {
      throw new Error(`Unknown validation step: ${JSON.stringify(id)}`);
    }
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxLogChars = options.maxLogChars ?? DEFAULT_MAX_LOG_CHARS;
  const stopOnFailure = options.stopOnFailure ?? true;

  const results: StepResult[] = [];
  let failed = false;
  for (const id of options.steps) {
    const argv = VALIDATION_STEPS[id];
    const command = argv.join(' ');
    if (failed && stopOnFailure) {
      results.push({
        id,
        command,
        status: 'skipped',
        exitCode: null,
        timedOut: false,
        durationMs: 0,
        stdout: '',
        stderr: '',
      });
      continue;
    }
    const run = await runCommand(argv, {
      cwd: options.cwd,
      timeoutMs,
      maxLogChars,
    });
    const passed = run.exitCode === 0 && !run.timedOut;
    if (!passed) failed = true;
    const diagnostics =
      id === 'typecheck' || id === 'build'
        ? parseTypeScriptDiagnostics(run.stdout, run.stderr)
        : [];
    results.push({
      id,
      command,
      status: passed ? 'passed' : 'failed',
      ...run,
      ...(diagnostics.length > 0 ? { diagnostics } : {}),
    });
  }
  return results;
}

export { DEFAULT_TIMEOUT_MS, DEFAULT_MAX_LOG_CHARS };
