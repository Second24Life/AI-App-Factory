import type { AppPlan } from '@aaf/core';
import type {
  Diagnostic,
  StepResult,
  ValidateProjectOptions,
  ValidationReport,
} from '@aaf/validator';

/** Relative POSIX path → UTF-8 file contents (project snapshot for the fixer). */
export type ProjectFiles = ReadonlyMap<string, string>;

/** One full-file replacement inside the output directory. */
export interface FilePatch {
  /** Relative POSIX path under the project root. */
  path: string;
  /** Full new file contents. */
  content: string;
}

/** Patch returned by a fixer, or `null` when the failure is unfixable. */
export type FixPatch = {
  files: readonly FilePatch[];
  /** Short reason for logs / reports. */
  reason: string;
} | null;

/** Prior fix-loop attempt summary for the fixer. */
export interface FixAttempt {
  iteration: number;
  validation: ValidationReport;
  fix?: {
    applied: boolean;
    fixerId: string;
    reason?: string;
    files?: string[];
    rolledBack?: boolean;
  };
}

/** Structured failure view passed to `Fixer.fix`. */
export interface FixFailure {
  validation: ValidationReport;
  /** First failed step, when present. */
  failedStep?: StepResult;
  diagnostics: readonly Diagnostic[];
  /** 1-based index of the current validation round. */
  iteration: number;
  /** Earlier validate(/fix) attempts in this loop. */
  previousAttempts: readonly FixAttempt[];
  /** Planner plan when available (from the pipeline). */
  plan?: AppPlan;
  /** Parsed `plan-manifest.json` from the project, when present. */
  manifest?: unknown;
}

/**
 * Provider-agnostic repair port.
 * Prototype: deterministic / fake only. Later: anthropic / openai-compatible behind a flag.
 */
export interface Fixer {
  readonly id: string;
  fix(failure: FixFailure, files: ProjectFiles): Promise<FixPatch> | FixPatch;
}

export const DEFAULT_MAX_FIX_ITERATIONS = 3;

export interface FixLoopOptions {
  /** Max fix patches. Default: 3 (up to N patches and N+1 validations). */
  maxIterations?: number;
  /** Fixer implementation. Default: deterministic stub. */
  fixer?: Fixer;
  /**
   * When true, after `maxIterations` patches still fail, run **one** extra fix
   * attempt with `escalateFixer` (Opus / larger local model). Default false.
   */
  escalate?: boolean;
  /** Fixer used only for the post-exhaustion escalate attempt. */
  escalateFixer?: Fixer;
  /** Override validateProject options (timeouts, explicit steps, …). */
  validate?: ValidateProjectOptions;
  /** Planner plan forwarded into `FixFailure`. */
  plan?: AppPlan;
  /** Injected validateProject (tests). */
  validateProject?: (
    projectDir: string,
    options?: ValidateProjectOptions,
  ) => Promise<ValidationReport>;
  /** Injected project file reader (tests). */
  readProjectFiles?: (projectDir: string) => Promise<Map<string, string>> | Map<string, string>;
  /** Injected patch applier (tests). */
  applyPatch?: (projectDir: string, files: readonly FilePatch[]) => Promise<void> | void;
}

export interface FixIterationRecord {
  index: number;
  validation: ValidationReport;
  /** Present when validation failed and a fixer was consulted. */
  fix?: {
    applied: boolean;
    fixerId: string;
    reason?: string;
    files?: string[];
    rolledBack?: boolean;
  };
}

export interface FixLoopReport {
  ok: boolean;
  maxIterations: number;
  iterations: FixIterationRecord[];
  /** Absolute project directory that was validated. */
  projectDir: string;
  /** Human-readable multi-line summary. */
  summary: string;
}
