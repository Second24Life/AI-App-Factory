import type { FixLoopReport } from './types.js';

const STDERR_TAIL = 2_000;

/** Pretty multi-line summary for CLI stdout / stderr. */
export function formatFixLoopSummary(report: FixLoopReport): string {
  const lines: string[] = [
    `Validate/fix: ${report.ok ? 'ok' : 'failed'} after ${report.iterations.length} validation(s), max ${report.maxIterations} patch(es)`,
    `  project: ${report.projectDir}`,
  ];

  for (const iteration of report.iterations) {
    const failed = iteration.validation.steps.find((step) => step.status === 'failed');
    const status = iteration.validation.ok ? 'passed' : `failed (${failed?.id ?? 'unknown'})`;
    lines.push(`  #${iteration.index}: validate ${status}`);
    if (iteration.fix) {
      if (iteration.fix.applied) {
        const files = iteration.fix.files?.join(', ') ?? '';
        lines.push(
          `       fix applied (${iteration.fix.fixerId}): ${iteration.fix.reason ?? ''}${files ? ` [${files}]` : ''}`,
        );
      } else {
        lines.push(
          `       fix skipped (${iteration.fix.fixerId}): ${iteration.fix.reason ?? 'unfixable'}`,
        );
      }
    }
  }

  return lines.join('\n');
}

/** JSON-serializable report (validation logs trimmed for CLI embedding). */
export function toFixLoopJson(report: FixLoopReport): Record<string, unknown> {
  return {
    ok: report.ok,
    maxIterations: report.maxIterations,
    projectDir: report.projectDir,
    summary: report.summary,
    iterations: report.iterations.map((iteration) => ({
      index: iteration.index,
      ok: iteration.validation.ok,
      steps: iteration.validation.steps.map((step) => {
        const failed = step.status === 'failed';
        return {
          id: step.id,
          status: step.status,
          exitCode: step.exitCode,
          timedOut: step.timedOut,
          ...(failed
            ? {
                command: step.command,
                ...(step.error !== undefined ? { error: step.error } : {}),
                stderrTail: trimTail(step.stderr, STDERR_TAIL),
                stdoutTail: trimTail(step.stdout, STDERR_TAIL),
              }
            : {}),
          ...(step.diagnostics !== undefined && step.diagnostics.length > 0
            ? {
                diagnostics: step.diagnostics.map((d) => ({
                  file: d.file,
                  line: d.line,
                  code: d.code,
                  message: d.message,
                })),
              }
            : {}),
        };
      }),
      ...(iteration.fix !== undefined ? { fix: iteration.fix } : {}),
    })),
  };
}

function trimTail(text: string, max: number): string {
  if (text.length <= max) return text;
  return `[...truncated...]\n${text.slice(text.length - max)}`;
}
