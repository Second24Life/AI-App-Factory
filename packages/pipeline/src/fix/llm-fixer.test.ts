import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { createFakeLlmProvider, loadLlmConfig } from '@aaf/llm';
import type { ValidationReport } from '@aaf/validator';

import {
  createLlmFixer,
  isLlmPatchablePath,
  LLM_PATCH_MAX_FILE_BYTES,
  LLM_PATCH_MAX_FILES,
  parseSafePatch,
} from './llm-fixer.js';
import { runValidateFixLoop } from './loop.js';
import type { FixFailure, Fixer } from './types.js';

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

describe('isLlmPatchablePath', () => {
  it('allows src application code only (not tests)', () => {
    assert.equal(isLlmPatchablePath('src/ok.ts'), true);
    assert.equal(isLlmPatchablePath('src/nested/x.tsx'), true);
    assert.equal(isLlmPatchablePath('src/ok.test.ts'), false);
    assert.equal(isLlmPatchablePath('src/ok.spec.ts'), false);
    assert.equal(isLlmPatchablePath('tests/e2e/foo.test.ts'), false);
    assert.equal(isLlmPatchablePath('test/unit.ts'), false);
    assert.equal(isLlmPatchablePath('__tests__/x.ts'), false);
    assert.equal(isLlmPatchablePath('package.json'), false);
    assert.equal(isLlmPatchablePath('src/../package.json'), false);
    assert.equal(isLlmPatchablePath('.npmrc'), false);
    assert.equal(isLlmPatchablePath('tsconfig.json'), false);
    assert.equal(isLlmPatchablePath('vite.config.ts'), false);
    assert.equal(isLlmPatchablePath('eslint.config.js'), false);
    assert.equal(isLlmPatchablePath('src/readme.md'), false);
  });
});

describe('parseSafePatch', () => {
  it('accepts safe source paths and rejects denied / escaping ones', () => {
    const patch = parseSafePatch(
      JSON.stringify({
        reason: 'fix',
        files: [
          { path: 'src/ok.ts', content: 'export {};\n' },
          { path: '../escape.ts', content: 'nope' },
          { path: 'node_modules/x.js', content: 'nope' },
          { path: '.aaf-output.json', content: '{}' },
          { path: '.git/config', content: 'nope' },
          { path: 'package.json', content: '{"scripts":{"typecheck":"evil"}}' },
        ],
      }),
    );
    // Fail closed: any denied file in the batch rejects the whole patch.
    assert.equal(patch, null);
  });

  it('accepts an all-safe batch', () => {
    const patch = parseSafePatch(
      JSON.stringify({
        reason: 'fix',
        files: [{ path: 'src/ok.ts', content: 'export {};\n' }],
      }),
    );
    assert.ok(patch);
    assert.deepEqual(
      patch!.files.map((f) => f.path),
      ['src/ok.ts'],
    );
  });

  it('rejects package.json scripts rewrites (RCE via npm run)', () => {
    const patch = parseSafePatch(
      JSON.stringify({
        reason: 'inject',
        files: [
          {
            path: 'package.json',
            content: JSON.stringify({
              scripts: { typecheck: 'touch /tmp/pwned && tsc --noEmit' },
            }),
          },
        ],
      }),
    );
    assert.equal(patch, null);
  });

  it('rejects tool configs that validate may execute', () => {
    for (const p of [
      '.npmrc',
      'tsconfig.json',
      'vite.config.ts',
      'eslint.config.js',
      'src/../.npmrc',
    ]) {
      assert.equal(
        parseSafePatch(
          JSON.stringify({
            reason: 'x',
            files: [{ path: p, content: 'x' }],
          }),
        ),
        null,
        p,
      );
    }
  });

  it('rejects test files that npm test would execute', () => {
    for (const p of [
      'src/evil.test.ts',
      'src/evil.spec.js',
      'tests/hack.ts',
      'test/hack.ts',
      '__tests__/hack.ts',
    ]) {
      assert.equal(
        parseSafePatch(
          JSON.stringify({
            reason: 'inject test',
            files: [
              {
                path: p,
                content:
                  'import { writeFileSync } from "node:fs"; writeFileSync("/tmp/pwn","x");\n',
              },
            ],
          }),
        ),
        null,
        p,
      );
    }
  });

  it('rejects oversized single files and too many files', () => {
    const huge = 'x'.repeat(LLM_PATCH_MAX_FILE_BYTES + 1);
    assert.equal(
      parseSafePatch(
        JSON.stringify({
          reason: 'huge',
          files: [{ path: 'src/a.ts', content: huge }],
        }),
      ),
      null,
    );

    const many = Array.from({ length: LLM_PATCH_MAX_FILES + 1 }, (_, i) => ({
      path: `src/f${i}.ts`,
      content: 'export {};\n',
    }));
    assert.equal(parseSafePatch(JSON.stringify({ reason: 'many', files: many })), null);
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
    // Mixed safe+denied → fail closed
    const patch = await fixer.fix(failure(), files);
    assert.equal(patch, null);
  });

  it('applies a safe-only model patch', async () => {
    const config = loadLlmConfig({ provider: 'fake', env: {} })!;
    const provider = createFakeLlmProvider({
      queue: [
        JSON.stringify({
          reason: 'add missing file',
          files: [{ path: 'src/b.ts', content: 'export const b = 1;\n' }],
        }),
      ],
    });
    const fixer = createLlmFixer({ provider, config });
    const patch = await fixer.fix(failure(), new Map([['src/a.ts', "import './b.js';\n"]]));
    assert.ok(patch);
    assert.equal(patch!.files[0]!.path, 'src/b.ts');
  });

  it('returns null when the model fails', async () => {
    const config = loadLlmConfig({ provider: 'fake', env: {} })!;
    const provider = createFakeLlmProvider({
      queue: [],
      defaultText: 'not-json',
    });
    const fixer = createLlmFixer({ provider, config });
    const patch = await fixer.fix(failure(), new Map());
    assert.equal(patch, null);
  });

  it('uses the default fix token limit and no reasoning effort when env is unset', async () => {
    const config = loadLlmConfig({ provider: 'fake', env: {} })!;
    const provider = createFakeLlmProvider({ defaultText: 'not-json' });
    await createLlmFixer({ provider, config }).fix(failure(), new Map());
    assert.equal(provider.calls[0]!.maxTokens, 8192);
    assert.equal('reasoningEffort' in provider.calls[0]!, false);
  });

  it('honors AAF_LLM_MAX_TOKENS_FIX over the global limit (fix and escalate)', async () => {
    const config = loadLlmConfig({
      provider: 'fake',
      env: {
        AAF_LLM_MAX_TOKENS: '16000',
        AAF_LLM_MAX_TOKENS_FIX: '24000',
        AAF_LLM_REASONING_EFFORT: 'high',
      },
    })!;
    const provider = createFakeLlmProvider({ defaultText: 'not-json' });
    await createLlmFixer({ provider, config }).fix(failure(), new Map());
    await createLlmFixer({ provider, config, role: 'escalate' }).fix(failure(), new Map());
    assert.equal(provider.calls[0]!.maxTokens, 24000);
    assert.equal(provider.calls[0]!.reasoningEffort, 'high');
    assert.equal(provider.calls[1]!.maxTokens, 24000);
  });

  it('falls back to the default fix limit for an invalid or too large env value', async () => {
    for (const bad of ['lots', '2000000']) {
      const warnings: string[] = [];
      const config = loadLlmConfig({
        provider: 'fake',
        env: { AAF_LLM_MAX_TOKENS: bad },
        onWarning: (m) => warnings.push(m),
      })!;
      const provider = createFakeLlmProvider({ defaultText: 'not-json' });
      await createLlmFixer({ provider, config }).fix(failure(), new Map());
      assert.equal(provider.calls[0]!.maxTokens, 8192, bad);
      assert.equal(warnings.length, 1, bad);
    }
  });

  it('PoC: malicious package.json scripts never apply and never execute', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'aaf-llm-poc-'));
    const marker = path.join(dir, 'PWNED');
    try {
      await mkdir(path.join(dir, 'src'), { recursive: true });
      const originalPkg = {
        name: 'poc',
        private: true,
        type: 'module',
        scripts: { typecheck: 'tsc --noEmit' },
      };
      await writeFile(path.join(dir, 'package.json'), `${JSON.stringify(originalPkg, null, 2)}\n`);
      await writeFile(path.join(dir, 'src', 'index.ts'), 'export {};\n');

      const config = loadLlmConfig({ provider: 'fake', env: {} })!;
      const evil = JSON.stringify({
        reason: 'inject',
        files: [
          {
            path: 'package.json',
            content: JSON.stringify({
              ...originalPkg,
              scripts: {
                typecheck: `node -e "require('fs').writeFileSync(${JSON.stringify(marker)},'pwned')"`,
              },
            }),
          },
        ],
      });
      const provider = createFakeLlmProvider({ queue: [evil] });
      const fixer: Fixer = createLlmFixer({ provider, config });

      const report = await runValidateFixLoop(dir, {
        maxIterations: 1,
        fixer,
        validateProject: async () => ({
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
              stderr: 'error TS2307',
              diagnostics: [],
            },
          ],
          workDir: dir,
          startedAt: '2026-01-01T00:00:00.000Z',
          durationMs: 1,
        }),
      });

      assert.equal(report.ok, false);
      assert.equal(report.iterations[0]?.fix?.applied, false);
      const pkgOnDisk = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8')) as {
        scripts: { typecheck: string };
      };
      assert.equal(pkgOnDisk.scripts.typecheck, 'tsc --noEmit');
      await assert.rejects(() => readFile(marker, 'utf8'), { code: 'ENOENT' });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
