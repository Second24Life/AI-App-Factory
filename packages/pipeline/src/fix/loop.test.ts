import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import type { StepResult, ValidationReport } from '@aaf/validator';

import { applyPatch } from './apply-patch.js';
import { runValidateFixLoop } from './loop.js';
import type { FilePatch, Fixer, FixPatch } from './types.js';

function step(overrides: Partial<StepResult> & Pick<StepResult, 'id' | 'status'>): StepResult {
  return {
    command: `npm run ${overrides.id}`,
    exitCode: overrides.status === 'passed' ? 0 : 1,
    timedOut: false,
    durationMs: 1,
    stdout: '',
    stderr: '',
    ...overrides,
  };
}

function report(ok: boolean, steps: StepResult[]): ValidationReport {
  return {
    ok,
    steps,
    workDir: '/tmp/project',
    startedAt: '2026-01-01T00:00:00.000Z',
    durationMs: 1,
  };
}

const emptyFiles = async (): Promise<Map<string, string>> => new Map();
const noopApply = async (): Promise<void> => undefined;

describe('runValidateFixLoop', () => {
  it('returns green on the first try without calling the fixer', async () => {
    let validateCalls = 0;
    let fixCalls = 0;
    const fixer: Fixer = {
      id: 'fake',
      fix() {
        fixCalls += 1;
        return null;
      },
    };

    const result = await runValidateFixLoop('/tmp/project', {
      maxIterations: 3,
      fixer,
      validateProject: async () => {
        validateCalls += 1;
        return report(true, [step({ id: 'typecheck', status: 'passed' })]);
      },
      readProjectFiles: emptyFiles,
      applyPatch: noopApply,
    });

    assert.equal(result.ok, true);
    assert.equal(validateCalls, 1);
    assert.equal(fixCalls, 0);
    assert.equal(result.iterations.length, 1);
    assert.match(result.summary, /ok after 1 validation/);
  });

  it('applies a fix on iteration 1 and passes on iteration 2', async () => {
    let validateCalls = 0;
    const applied: FilePatch[][] = [];
    const fixer: Fixer = {
      id: 'fake',
      fix(): FixPatch {
        return {
          reason: 'test fix',
          files: [{ path: 'src/a.ts', content: 'export {};\n' }],
        };
      },
    };

    const result = await runValidateFixLoop('/tmp/project', {
      maxIterations: 3,
      fixer,
      validateProject: async () => {
        validateCalls += 1;
        if (validateCalls === 1) {
          return report(false, [step({ id: 'typecheck', status: 'failed' })]);
        }
        return report(true, [step({ id: 'typecheck', status: 'passed' })]);
      },
      readProjectFiles: emptyFiles,
      applyPatch: async (_dir, files) => {
        applied.push([...files]);
      },
    });

    assert.equal(result.ok, true);
    assert.equal(validateCalls, 2);
    assert.equal(applied.length, 1);
    assert.deepEqual(
      applied[0]?.map((f) => f.path),
      ['src/a.ts'],
    );
    assert.equal(result.iterations.length, 2);
    assert.equal(result.iterations[0]?.fix?.applied, true);
    assert.equal(result.iterations[1]?.fix, undefined);
  });

  it('re-validates after the final allowed patch (maxIterations=1)', async () => {
    let validateCalls = 0;
    const fixer: Fixer = {
      id: 'fake',
      fix(): FixPatch {
        return { reason: 'last patch', files: [{ path: 'x.ts', content: 'ok\n' }] };
      },
    };

    const result = await runValidateFixLoop('/tmp/project', {
      maxIterations: 1,
      fixer,
      validateProject: async () => {
        validateCalls += 1;
        if (validateCalls === 1) {
          return report(false, [step({ id: 'typecheck', status: 'failed' })]);
        }
        return report(true, [step({ id: 'typecheck', status: 'passed' })]);
      },
      readProjectFiles: emptyFiles,
      applyPatch: noopApply,
    });

    assert.equal(result.ok, true);
    assert.equal(validateCalls, 2);
    assert.equal(result.iterations.length, 2);
    assert.equal(result.iterations[0]?.fix?.applied, true);
    assert.equal(result.iterations[1]?.validation.ok, true);
  });

  it('gives up after N patches when fixes never go green', async () => {
    let validateCalls = 0;
    let applyCalls = 0;
    const fixer: Fixer = {
      id: 'fake',
      fix(): FixPatch {
        return { reason: 'noop', files: [{ path: 'x.ts', content: '' }] };
      },
    };

    const result = await runValidateFixLoop('/tmp/project', {
      maxIterations: 2,
      fixer,
      validateProject: async () => {
        validateCalls += 1;
        return report(false, [step({ id: 'build', status: 'failed' })]);
      },
      readProjectFiles: emptyFiles,
      applyPatch: async () => {
        applyCalls += 1;
      },
    });

    assert.equal(result.ok, false);
    assert.equal(validateCalls, 3);
    assert.equal(applyCalls, 2);
    assert.equal(result.iterations.length, 3);
  });

  it('runs one escalate fixer after maxIterations when escalate is set', async () => {
    let validateCalls = 0;
    const fixerIds: string[] = [];
    const fixer: Fixer = {
      id: 'base',
      fix() {
        fixerIds.push('base');
        return { reason: 'base', files: [{ path: 'a.ts', content: '1' }] };
      },
    };
    const escalateFixer: Fixer = {
      id: 'escalate',
      fix() {
        fixerIds.push('escalate');
        return { reason: 'escalate', files: [{ path: 'b.ts', content: '2' }] };
      },
    };

    const result = await runValidateFixLoop('/tmp/project', {
      maxIterations: 1,
      fixer,
      escalate: true,
      escalateFixer,
      validateProject: async () => {
        validateCalls += 1;
        if (validateCalls <= 2) {
          return report(false, [step({ id: 'typecheck', status: 'failed' })]);
        }
        return report(true, [step({ id: 'typecheck', status: 'passed' })]);
      },
      readProjectFiles: emptyFiles,
      applyPatch: noopApply,
    });

    assert.equal(result.ok, true);
    assert.deepEqual(fixerIds, ['base', 'escalate']);
    assert.equal(result.iterations[0]?.fix?.fixerId, 'base');
    assert.equal(result.iterations[1]?.fix?.fixerId, 'escalate');
  });

  it('stops when the fixer returns null', async () => {
    let validateCalls = 0;
    const fixer: Fixer = {
      id: 'fake',
      fix() {
        return null;
      },
    };

    const result = await runValidateFixLoop('/tmp/project', {
      maxIterations: 5,
      fixer,
      validateProject: async () => {
        validateCalls += 1;
        return report(false, [step({ id: 'typecheck', status: 'failed' })]);
      },
      readProjectFiles: emptyFiles,
      applyPatch: noopApply,
    });

    assert.equal(result.ok, false);
    assert.equal(validateCalls, 1);
    assert.equal(result.iterations[0]?.fix?.applied, false);
    assert.equal(result.iterations[0]?.fix?.reason, 'unfixable');
  });

  it('passes iteration, previousAttempts, plan and manifest to the fixer', async () => {
    const seen: unknown[] = [];
    const fixer: Fixer = {
      id: 'fake',
      fix(failure) {
        seen.push({
          iteration: failure.iteration,
          previous: failure.previousAttempts.length,
          planSlug: failure.plan?.app.slug,
          manifest: failure.manifest,
        });
        if (failure.iteration === 1) {
          return { reason: 'once', files: [{ path: 'a.ts', content: '1' }] };
        }
        return null;
      },
    };

    await runValidateFixLoop('/tmp/project', {
      maxIterations: 2,
      fixer,
      plan: {
        version: 1,
        source: 'heuristic',
        app: { name: 'App', slug: 'app', description: 'x' },
        stack: {
          language: 'typescript',
          runtime: 'node',
          packageManager: 'npm',
          httpFramework: null,
          uiFramework: null,
          database: 'memory',
        },
        modules: [],
        entities: [],
        routes: [],
        files: [],
        warnings: [],
      },
      validateProject: async () => report(false, [step({ id: 'typecheck', status: 'failed' })]),
      readProjectFiles: async () =>
        new Map([['plan-manifest.json', JSON.stringify({ templateId: 'node-api' })]]),
      applyPatch: noopApply,
    });

    assert.equal((seen[0] as { iteration: number }).iteration, 1);
    assert.equal((seen[0] as { planSlug: string }).planSlug, 'app');
    assert.deepEqual((seen[0] as { manifest: unknown }).manifest, { templateId: 'node-api' });
    assert.equal((seen[1] as { previous: number }).previous, 1);
  });

  it('deletes files created by a rolled-back patch', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'aaf-loop-rollback-'));
    try {
      await mkdir(path.join(dir, 'src'), { recursive: true });
      await writeFile(path.join(dir, 'src', 'keep.ts'), 'export const keep = 1;\n', 'utf8');

      let validateCalls = 0;
      const fixer: Fixer = {
        id: 'fake',
        fix(): FixPatch {
          return {
            reason: 'create then worsen',
            files: [{ path: 'src/new.ts', content: 'export const created = 1;\n' }],
          };
        },
      };

      const result = await runValidateFixLoop(dir, {
        maxIterations: 1,
        fixer,
        validateProject: async () => {
          validateCalls += 1;
          if (validateCalls === 1) {
            // Two steps: install passed, typecheck failed → 1 passed.
            return report(false, [
              step({ id: 'install', status: 'passed' }),
              step({ id: 'typecheck', status: 'failed' }),
            ]);
          }
          // After patch: fewer passing steps → triggers rollback.
          return report(false, [
            step({ id: 'install', status: 'failed' }),
            step({ id: 'typecheck', status: 'failed' }),
          ]);
        },
        readProjectFiles: async () =>
          new Map([['src/keep.ts', await readFile(path.join(dir, 'src', 'keep.ts'), 'utf8')]]),
        applyPatch,
      });

      assert.equal(result.ok, false);
      assert.equal(result.iterations[0]?.fix?.rolledBack, true);
      assert.equal(
        await readFile(path.join(dir, 'src', 'keep.ts'), 'utf8'),
        'export const keep = 1;\n',
      );
      await assert.rejects(() => access(path.join(dir, 'src', 'new.ts')), { code: 'ENOENT' });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
