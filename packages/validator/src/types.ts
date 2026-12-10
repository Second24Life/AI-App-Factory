import type { ValidationStepId } from './steps.js';

/** One file of a generated project. `path` is relative, POSIX-style (`src/index.ts`). */
export interface TreeFile {
  path: string;
  content: string | Uint8Array;
}

/**
 * Minimal structural shape of the generator's `GeneratedTree` that the validator needs.
 * Accepts either a list of files or a `path → content` map, so it stays compatible with
 * `@aaf/generator` without importing it.
 */
export interface ValidatorTree {
  files:
    | ReadonlyArray<TreeFile>
    | ReadonlyMap<string, string | Uint8Array>
    | Readonly<Record<string, string | Uint8Array>>;
}

export interface ValidateOptions {
  /** Allowlisted steps to run, in order. Default: `['install', 'typecheck', 'build']`. */
  steps?: readonly ValidationStepId[];
  /** Keep the temp directory after validation (its path is reported as `workDir`). */
  keepTemp?: boolean;
  /** Parent directory for the temp dir. Default: `os.tmpdir()`. */
  tempRoot?: string;
  /** Per-step timeout in milliseconds. Default: 5 minutes. */
  timeoutMs?: number;
  /** Stop at the first failing step and mark the rest as skipped. Default: `true`. */
  stopOnFailure?: boolean;
  /** Max characters kept per stream (stdout/stderr) per step; the tail is kept. Default: 64 000. */
  maxLogChars?: number;
}

/** Options for validating an already-written project directory. */
export interface ValidateProjectOptions {
  /**
   * Allowlisted steps to run, in order.
   * Default: resolved from the project (`ci`/`install` + scripts that exist).
   */
  steps?: readonly ValidationStepId[];
  /** Per-step timeout in milliseconds. Default: 5 minutes. */
  timeoutMs?: number;
  /** Stop at the first failing step and mark the rest as skipped. Default: `true`. */
  stopOnFailure?: boolean;
  /** Max characters kept per stream (stdout/stderr) per step; the tail is kept. Default: 64 000. */
  maxLogChars?: number;
}

export type StepStatus = 'passed' | 'failed' | 'skipped';

/** Parsed compiler / tool diagnostic (TypeScript today). */
export interface Diagnostic {
  /** Project-relative path with POSIX separators; empty for fileless TS5xxx errors. */
  file: string;
  line: number;
  column: number;
  /** e.g. `TS2307` / `TS5023`. */
  code: string;
  message: string;
}

export interface StepResult {
  id: ValidationStepId;
  /** Human-readable command line, e.g. `npm run build`. */
  command: string;
  status: StepStatus;
  /** Process exit code; `null` if skipped, killed by a signal, or failed to spawn. */
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
  /** Set when the process could not be started or was killed. */
  error?: string;
  /** Parsed diagnostics when the step produced recognizable compiler errors. */
  diagnostics?: Diagnostic[];
}

export interface ValidationReport {
  ok: boolean;
  steps: StepResult[];
  /**
   * Directory that was validated.
   * For `validate(tree)` only set when `keepTemp: true`.
   * For `validateProject(dir)` always set to the project path.
   */
  workDir?: string;
  startedAt: string;
  durationMs: number;
}
