import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { StepResult, ValidationReport } from '@aaf/validator';

import { DeterministicFixer } from './deterministic-fixer.js';
import type { FixFailure } from './types.js';

function failure(partial: Partial<FixFailure> & Pick<FixFailure, 'diagnostics'>): FixFailure {
  const validation: ValidationReport = partial.validation ?? {
    ok: false,
    steps: [],
    startedAt: '2026-01-01T00:00:00.000Z',
    durationMs: 1,
  };
  return {
    validation,
    diagnostics: partial.diagnostics,
    ...(partial.failedStep !== undefined ? { failedStep: partial.failedStep } : {}),
  };
}

describe('DeterministicFixer', () => {
  const fixer = new DeterministicFixer();

  it('prefixes an unused variable for TS6133', () => {
    const files = new Map([
      ['src/models/todo.ts', 'const unused = 1;\nexport const ok = unused + 0;\n'],
    ]);
    // Two occurrences — still under the rename cap.
    const patch = fixer.fix(
      failure({
        diagnostics: [
          {
            file: 'src/models/todo.ts',
            line: 1,
            column: 7,
            code: 'TS6133',
            message: "'unused' is declared but its value is never read.",
          },
        ],
      }),
      files,
    );
    assert.ok(patch);
    assert.match(patch!.reason, /TS6133/);
    assert.match(patch!.files[0]!.content, /_unused/);
  });

  it('rewrites a missing import to an existing generated module', () => {
    const files = new Map([
      ['src/index.ts', "import { createServer } from './server.js';\nexport {};\n"],
      ['src/app/server.ts', 'export function createServer() {}\n'],
    ]);
    const patch = fixer.fix(
      failure({
        diagnostics: [
          {
            file: 'src/index.ts',
            line: 1,
            column: 1,
            code: 'TS2307',
            message: "Cannot find module './server.js'.",
          },
        ],
      }),
      files,
    );
    assert.ok(patch);
    assert.match(patch!.files[0]!.content, /\.\/app\/server\.js/);
  });

  it('adds a missing package.json script', () => {
    const failedStep: StepResult = {
      id: 'typecheck',
      command: 'npm run typecheck',
      status: 'failed',
      exitCode: 1,
      timedOut: false,
      durationMs: 1,
      stdout: '',
      stderr: 'npm error Missing script: "typecheck"\n',
    };
    const files = new Map([
      ['package.json', JSON.stringify({ name: 'app', private: true, scripts: { build: 'tsc' } })],
    ]);
    const patch = fixer.fix(
      failure({
        diagnostics: [],
        failedStep,
        validation: {
          ok: false,
          steps: [failedStep],
          startedAt: '2026-01-01T00:00:00.000Z',
          durationMs: 1,
        },
      }),
      files,
    );
    assert.ok(patch);
    const pkg = JSON.parse(patch!.files[0]!.content) as { scripts: Record<string, string> };
    assert.equal(pkg.scripts.typecheck, 'tsc --noEmit');
  });

  it('returns null for unknown failures', () => {
    const patch = fixer.fix(failure({ diagnostics: [] }), new Map());
    assert.equal(patch, null);
  });
});
