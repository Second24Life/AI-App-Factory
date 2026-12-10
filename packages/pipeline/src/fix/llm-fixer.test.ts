import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createFakeLlmProvider, loadLlmConfig } from '@aaf/llm';
import type { ValidationReport } from '@aaf/validator';

import { createLlmFixer, parseSafePatch } from './llm-fixer.js';
import type { FixFailure } from './types.js';

function failure(): FixFailure {
  const validation: ValidationReport = {
    ok: false,
    steps: [
      {
        id: 'typecheck',
        command: 'npm run typecheck',
        status: 'failed',
        exitCode: 1,
        timedOut: false,
        durationMs: 1,
        stdout: '',
        stderr: 'error',
        diagnostics: [
          {
            code: 'TS2307',
            file: 'src/a.ts',
            message: "Cannot find module './b.js'",
            line: 1,
            column: 1,
          },
        ],
      },
    ],
    workDir: '/tmp/p',
    startedAt: '2026-01-01T00:00:00.000Z',
    durationMs: 1,
  };
  const failedStep = validation.steps[0]!;
  return {
    validation,
    failedStep,
    diagnostics: failedStep.diagnostics ?? [],
    iteration: 1,
    previousAttempts: [],
  };
}

describe('parseSafePatch', () => {
  it('accepts safe relative paths and drops denied / escaping ones', () => {
    const patch = parseSafePatch(
      JSON.stringify({
        reason: 'fix',
        files: [
          { path: 'src/ok.ts', content: 'export {};\n' },
          { path: '../escape.ts', content: 'nope' },
          { path: 'node_modules/x.js', content: 'nope' },
          { path: '.aaf-output.json', content: '{}' },
          { path: '.git/config', content: 'nope' },
        ],
      }),
    );
    assert.ok(patch);
    assert.deepEqual(
      patch!.files.map((f) => f.path),
      ['src/ok.ts'],
    );
  });

  it('returns null for empty / invalid JSON', () => {
    assert.equal(parseSafePatch('not json'), null);
    assert.equal(parseSafePatch('{"reason":"x","files":[]}'), null);
  });
});

describe('LlmFixer', () => {
  it('returns a path-safe patch from the model', async () => {
    const config = loadLlmConfig({ provider: 'fake', env: {} })!;
    const provider = createFakeLlmProvider({
      queue: [
        JSON.stringify({
          reason: 'add missing file',
          files: [
            { path: 'src/b.ts', content: 'export const b = 1;\n' },
            { path: 'node_modules/hack.js', content: 'steal' },
          ],
        }),
      ],
    });
    const fixer = createLlmFixer({ provider, config });
    const files = new Map([['src/a.ts', "import './b.js';\n"]]);
    const patch = await fixer.fix(failure(), files);
    assert.ok(patch);
    assert.equal(patch!.files.length, 1);
    assert.equal(patch!.files[0]!.path, 'src/b.ts');
    assert.equal(fixer.id, 'llm');
  });

  it('returns null when the model fails', async () => {
    const config = loadLlmConfig({ provider: 'fake', env: {} })!;
    const provider = createFakeLlmProvider({
      queue: [],
      defaultText: 'not-json',
    });
    // Force throw via aborted signal after crafting a provider that returns bad JSON
    const fixer = createLlmFixer({ provider, config });
    const patch = await fixer.fix(failure(), new Map());
    assert.equal(patch, null);
  });
});
