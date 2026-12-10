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
    iteration: partial.iteration ?? 1,
    previousAttempts: partial.previousAttempts ?? [],
    ...(partial.failedStep !== undefined ? { failedStep: partial.failedStep } : {}),
    ...(partial.plan !== undefined ? { plan: partial.plan } : {}),
    ...(partial.manifest !== undefined ? { manifest: partial.manifest } : {}),
  };
}

describe('DeterministicFixer', () => {
  const fixer = new DeterministicFixer();

  it('rewrites a missing import keeping the original .ts extension', () => {
    const files = new Map([
      ['src/index.ts', "import { createServer } from './server.ts';\nexport {};\n"],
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
            message: "Cannot find module './server.ts'.",
          },
        ],
      }),
      files,
    );
    assert.ok(patch);
    assert.match(patch!.files[0]!.content, /\.\/app\/server\.ts/);
    assert.doesNotMatch(patch!.files[0]!.content, /from '\.\/server\.ts'/);
  });

  it('replaces only the first matching import specifier', () => {
    const files = new Map([
      [
        'src/index.ts',
        [
          "import { a } from './missing.ts';",
          'const note = "./missing.ts";',
          "import { b } from './missing.ts';",
          '',
        ].join('\n'),
      ],
      ['src/lib/missing.ts', 'export const a = 1;\nexport const b = 2;\n'],
    ]);
    const patch = fixer.fix(
      failure({
        diagnostics: [
          {
            file: 'src/index.ts',
            line: 1,
            column: 1,
            code: 'TS2307',
            message: "Cannot find module './missing.ts'.",
          },
        ],
      }),
      files,
    );
    assert.ok(patch);
    const content = patch!.files[0]!.content;
    assert.match(content, /from '\.\/lib\/missing\.ts'/);
    assert.match(content, /const note = "\.\/missing\.ts"/);
    assert.match(content, /import \{ b \} from '\.\/missing\.ts'/);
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
