import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { PIPELINE_STAGES, type PipelineResult } from '@aaf/pipeline';

import {
  EXIT_OK,
  EXIT_RUNTIME_ERROR,
  EXIT_STUB,
  EXIT_USAGE_ERROR,
  runCli,
  type CliIo,
  type CliJsonResult,
} from './run.js';
import { CLI_VERSION } from './version.js';

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cwd = path.resolve('/work');

function stubResult(overrides: Partial<PipelineResult> = {}): PipelineResult {
  return {
    status: 'stub',
    message:
      'Pipeline completed with stub stages: Forced stub generator (GenerateOptions.forceStub=true).',
    stages: [...PIPELINE_STAGES],
    stubStages: ['generate'],
    generator: 'stub',
    warnings: ['Forced stub generator (GenerateOptions.forceStub=true).'],
    ...overrides,
  };
}

function fakeIo(overrides: Partial<CliIo> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = {
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    cwd,
    readTextFile: async () => {
      throw new Error('ENOENT');
    },
    runPipeline: async () => stubResult(),
    skipEnvFile: true,
    ...overrides,
  };
  return { io, stdout: () => out.join(''), stderr: () => err.join('') };
}

describe('runCli', () => {
  it('prints usage for --help', async () => {
    const t = fakeIo();
    assert.equal(await runCli(['--help'], t.io), EXIT_OK);
    assert.match(t.stdout(), /Usage:/);
    assert.match(t.stdout(), /--prompt-file/);
    assert.match(t.stdout(), /--force/);
    assert.match(t.stdout(), /--validate/);
    assert.match(t.stdout(), /--max-fix-iterations/);
    assert.match(t.stdout(), /temp copy/);
    assert.match(t.stdout(), /3 {2}stub fallback/);
    assert.match(t.stdout(), /warnings/);
  });

  it('prints the version', async () => {
    const t = fakeIo();
    assert.equal(await runCli(['--version'], t.io), EXIT_OK);
    assert.equal(t.stdout(), `${CLI_VERSION}\n`);
  });

  it('prints a JSON summary with --json, validation, and resolves --out against cwd', async () => {
    const t = fakeIo({
      runPipeline: async () =>
        stubResult({
          validation: {
            ok: true,
            steps: [
              {
                id: 'install',
                command: 'npm install',
                status: 'passed',
                exitCode: 0,
                timedOut: false,
                durationMs: 1,
                stdout: '',
                stderr: '',
              },
              {
                id: 'build',
                command: 'npm run build',
                status: 'passed',
                exitCode: 0,
                timedOut: false,
                durationMs: 1,
                stdout: '',
                stderr: '',
              },
            ],
            startedAt: '2026-01-01T00:00:00.000Z',
            durationMs: 2,
          },
        }),
    });
    const code = await runCli(['--prompt', 'A todo API', '--out', 'todo', '--json'], t.io);
    assert.equal(code, EXIT_STUB);
    const result = JSON.parse(t.stdout()) as CliJsonResult;
    assert.deepEqual(result, {
      ok: true,
      version: CLI_VERSION,
      status: 'stub',
      message:
        'Pipeline completed with stub stages: Forced stub generator (GenerateOptions.forceStub=true).',
      prompt: 'A todo API',
      promptSource: 'flag',
      outDir: path.resolve(cwd, 'todo'),
      stages: ['intake', 'plan', 'generate', 'validate', 'package'],
      stubStages: ['generate'],
      features: [],
      entities: [],
      generator: 'stub',
      warnings: ['Forced stub generator (GenerateOptions.forceStub=true).'],
      validation: {
        ok: true,
        steps: [
          { id: 'install', status: 'passed', exitCode: 0 },
          { id: 'build', status: 'passed', exitCode: 0 },
        ],
      },
    });
    assert.equal(t.stderr(), '');
  });

  it('includes extracted features, templateId, and entities in --json', async () => {
    const t = fakeIo({
      runPipeline: async () =>
        stubResult({
          extraction: {
            templateId: 'node-api',
            features: [
              { id: 'auth', title: 'User login', priority: 'must' },
              { id: 'manage-todos', title: 'Manage todos', priority: 'must' },
            ],
            entities: ['Todo'],
            relations: [],
            ui: false,
            api: true,
            constraints: {},
            source: 'rules',
            warnings: [],
          },
          plan: {
            version: 1,
            source: 'heuristic',
            app: { name: 'Todo', slug: 'todo', description: 'x' },
            stack: {
              language: 'typescript',
              runtime: 'node',
              packageManager: 'npm',
              httpFramework: 'hono',
              uiFramework: null,
              database: 'memory',
            },
            modules: [],
            entities: [{ name: 'Todo', plural: 'todos', fields: [] }],
            routes: [],
            files: [],
            warnings: [],
            templateId: 'node-api',
          },
        }),
    });
    const code = await runCli(['--prompt', 'todo with auth', '--json'], t.io);
    assert.equal(code, EXIT_STUB);
    const result = JSON.parse(t.stdout()) as CliJsonResult;
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.templateId, 'node-api');
    assert.deepEqual(result.features, [
      { id: 'auth', title: 'User login', priority: 'must' },
      { id: 'manage-todos', title: 'Manage todos', priority: 'must' },
    ]);
    // entities always come from plan.entities (not extraction.entities).
    assert.deepEqual(result.entities, ['Todo']);
  });

  it('prints a human-readable summary by default', async () => {
    const t = fakeIo();
    assert.equal(await runCli(['A', 'habit', 'tracker'], t.io), EXIT_STUB);
    assert.match(t.stdout(), /stub stages/);
    assert.match(t.stdout(), /A habit tracker/);
    assert.ok(t.stdout().includes(path.resolve(cwd, 'out')));
    assert.match(t.stdout(), /stubs:\s+generate/);
    assert.match(t.stdout(), /generator:\s+stub/);
    assert.match(t.stdout(), /warnings:/);
  });

  it('passes the prompt, absolute outDir, and templateRoot to the pipeline', async () => {
    let seenRequest: unknown;
    let seenOptions: unknown;
    const t = fakeIo({
      cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'),
      runPipeline: async (request, options) => {
        seenRequest = request;
        seenOptions = options;
        return stubResult({ status: 'ok', message: 'ok', stubStages: [] });
      },
    });
    await runCli(['idea'], t.io);
    assert.deepEqual(seenRequest, {
      prompt: 'idea',
      outDir: path.resolve(t.io.cwd, 'out'),
    });
    assert.equal(typeof seenOptions, 'object');
    const opts = seenOptions as { generate?: { templateRoot?: string } };
    assert.ok(opts.generate?.templateRoot);
    assert.match(opts.generate.templateRoot.replace(/\\/g, '/'), /templates$/);
  });

  it('passes overwrite: true when --force is set', async () => {
    let seenOptions: unknown;
    const t = fakeIo({
      cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'),
      runPipeline: async (_request, options) => {
        seenOptions = options;
        return stubResult({ status: 'ok', message: 'ok', stubStages: [] });
      },
    });
    await runCli(['idea', '--force'], t.io);
    const opts = seenOptions as { overwrite?: boolean; generate?: { templateRoot?: string } };
    assert.equal(opts.overwrite, true);
    assert.ok(opts.generate?.templateRoot);
  });

  it('passes validateAndFix when --validate is set', async () => {
    let seenOptions: unknown;
    const t = fakeIo({
      cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'),
      runPipeline: async (_request, options) => {
        seenOptions = options;
        return stubResult({
          status: 'ok',
          message: 'ok',
          stubStages: [],
          stages: ['intake', 'plan', 'generate', 'validate', 'package'],
        });
      },
    });
    await runCli(['idea', '--validate', '--max-fix-iterations', '4'], t.io);
    const opts = seenOptions as {
      validateAndFix?: { maxIterations?: number };
    };
    assert.deepEqual(opts.validateAndFix, { maxIterations: 4 });
  });

  it('wires fake LLM into intake/planner/fixer when --llm fake --validate', async () => {
    let seenOptions: unknown;
    const t = fakeIo({
      cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'),
      runPipeline: async (_request, options) => {
        seenOptions = options;
        return stubResult({ status: 'ok', message: 'ok', stubStages: [] });
      },
    });
    await runCli(['idea', '--llm', 'fake', '--validate', '--escalate'], t.io);
    const opts = seenOptions as {
      llm?: { name: string };
      featureExtractor?: { kind: string };
      validateAndFix?: {
        fixer?: { id: string };
        escalate?: boolean;
        escalateFixer?: { id: string };
      };
    };
    assert.ok(opts.llm?.name.startsWith('fake:'));
    assert.equal(opts.featureExtractor?.kind, 'llm');
    assert.equal(opts.validateAndFix?.fixer?.id, 'llm');
    assert.equal(opts.validateAndFix?.escalate, true);
    assert.equal(opts.validateAndFix?.escalateFixer?.id, 'llm-escalate');
  });

  it('does not enable validateAndFix by default', async () => {
    let seenOptions: unknown;
    const t = fakeIo({
      cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'),
      runPipeline: async (_request, options) => {
        seenOptions = options;
        return stubResult({ status: 'ok', message: 'ok', stubStages: [] });
      },
    });
    await runCli(['idea'], t.io);
    const opts = seenOptions as { validateAndFix?: unknown };
    assert.equal(opts.validateAndFix, undefined);
  });

  it('reads the prompt from --prompt-file relative to cwd', async () => {
    let readPath = '';
    const t = fakeIo({
      readTextFile: async (filePath) => {
        readPath = filePath;
        return '\n  A recipe app  \n';
      },
    });
    assert.equal(await runCli(['--prompt-file', 'idea.txt', '--json'], t.io), EXIT_STUB);
    assert.equal(readPath, path.resolve(cwd, 'idea.txt'));
    const result = JSON.parse(t.stdout()) as CliJsonResult;
    assert.equal(result.ok && result.prompt, 'A recipe app');
    assert.equal(result.ok && result.promptSource, 'file');
  });

  it('exits 1 when the prompt file cannot be read', async () => {
    const t = fakeIo();
    assert.equal(await runCli(['-f', 'missing.txt'], t.io), EXIT_RUNTIME_ERROR);
    assert.match(t.stderr(), /Cannot read prompt file/);
  });

  it('exits 2 when the prompt file is blank', async () => {
    const t = fakeIo({ readTextFile: async () => '   \n' });
    assert.equal(await runCli(['-f', 'blank.txt'], t.io), EXIT_USAGE_ERROR);
  });

  it('exits 2 on usage errors, with a JSON error under --json', async () => {
    const plain = fakeIo();
    assert.equal(await runCli([], plain.io), EXIT_USAGE_ERROR);
    assert.match(plain.stderr(), /--help/);
    assert.equal(plain.stdout(), '');

    const json = fakeIo();
    assert.equal(await runCli(['--json', '--nope'], json.io), EXIT_USAGE_ERROR);
    const result = JSON.parse(json.stdout()) as CliJsonResult;
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.error.code, 'usage_error');
  });

  it('exits 1 when the pipeline throws', async () => {
    const t = fakeIo({
      runPipeline: async () => {
        throw new Error('boom');
      },
    });
    assert.equal(await runCli(['idea', '--json'], t.io), EXIT_RUNTIME_ERROR);
    const result = JSON.parse(t.stdout()) as CliJsonResult;
    assert.deepEqual(!result.ok && result.error, { code: 'runtime_error', message: 'boom' });
  });

  it('exits 1 when the pipeline returns failed and includes validation in JSON', async () => {
    const t = fakeIo({
      runPipeline: async () =>
        stubResult({
          status: 'failed',
          message: 'Validation failed: step "build" exited 1.',
          stubStages: ['generate'],
          error: { stage: 'validate', message: 'Validation failed: step "build" exited 1.' },
          validation: {
            ok: false,
            steps: [
              {
                id: 'build',
                command: 'npm run build',
                status: 'failed',
                exitCode: 1,
                timedOut: false,
                durationMs: 1,
                stdout: '',
                stderr: 'boom',
              },
            ],
            startedAt: '2026-01-01T00:00:00.000Z',
            durationMs: 1,
          },
        }),
    });
    assert.equal(await runCli(['idea', '--json'], t.io), EXIT_RUNTIME_ERROR);
    const result = JSON.parse(t.stdout()) as CliJsonResult;
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.error.code, 'pipeline_failed');
    assert.equal(!result.ok && result.error.stage, 'validate');
    assert.deepEqual(!result.ok && result.validation, {
      ok: false,
      steps: [{ id: 'build', status: 'failed', exitCode: 1 }],
    });
  });

  it('exits 0 when the pipeline reports ok', async () => {
    const t = fakeIo({
      runPipeline: async () =>
        stubResult({
          status: 'ok',
          message: 'Pipeline completed successfully.',
          stubStages: [],
        }),
    });
    assert.equal(await runCli(['idea'], t.io), EXIT_OK);
  });
});

describe('package', () => {
  it('CLI_VERSION matches package.json', async () => {
    const pkg = JSON.parse(await readFile(path.join(packageDir, 'package.json'), 'utf8')) as {
      version: string;
    };
    assert.equal(CLI_VERSION, pkg.version);
  });

  it('bin/aaf.js launches and reports usage errors', async () => {
    const run = promisify(execFile);
    const bin = path.join(packageDir, 'bin', 'aaf.js');
    const { stdout } = await run(process.execPath, [bin, '--version']);
    assert.equal(stdout, `${CLI_VERSION}\n`);

    await assert.rejects(run(process.execPath, [bin]), (error: { code?: number }) => {
      assert.equal(error.code, EXIT_USAGE_ERROR);
      return true;
    });
  });
});
