import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { runPipelineStub } from './pipeline-stub.js';
import {
  EXIT_OK,
  EXIT_RUNTIME_ERROR,
  EXIT_USAGE_ERROR,
  runCli,
  type CliIo,
  type CliJsonResult,
} from './run.js';
import { CLI_VERSION } from './version.js';

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cwd = path.resolve('/work');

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
    runPipeline: runPipelineStub,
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
  });

  it('prints the version', async () => {
    const t = fakeIo();
    assert.equal(await runCli(['--version'], t.io), EXIT_OK);
    assert.equal(t.stdout(), `${CLI_VERSION}\n`);
  });

  it('prints a JSON summary with --json and resolves --out against cwd', async () => {
    const t = fakeIo();
    const code = await runCli(['--prompt', 'A todo API', '--out', 'todo', '--json'], t.io);
    assert.equal(code, EXIT_OK);
    const result = JSON.parse(t.stdout()) as CliJsonResult;
    assert.deepEqual(result, {
      ok: true,
      version: CLI_VERSION,
      status: 'not_implemented',
      message: 'Pipeline is not implemented yet; no files were generated.',
      prompt: 'A todo API',
      promptSource: 'flag',
      outDir: path.resolve(cwd, 'todo'),
      stages: ['intake', 'plan', 'generate', 'validate', 'package'],
    });
    assert.equal(t.stderr(), '');
  });

  it('prints a human-readable summary by default', async () => {
    const t = fakeIo();
    assert.equal(await runCli(['A', 'habit', 'tracker'], t.io), EXIT_OK);
    assert.match(t.stdout(), /not implemented/);
    assert.match(t.stdout(), /A habit tracker/);
    assert.ok(t.stdout().includes(path.resolve(cwd, 'out')));
  });

  it('passes the prompt and absolute outDir to the pipeline', async () => {
    let seen: unknown;
    const t = fakeIo({
      runPipeline: async (request) => {
        seen = request;
        return runPipelineStub(request);
      },
    });
    await runCli(['idea'], t.io);
    assert.deepEqual(seen, { prompt: 'idea', outDir: path.resolve(cwd, 'out') });
  });

  it('reads the prompt from --prompt-file relative to cwd', async () => {
    let readPath = '';
    const t = fakeIo({
      readTextFile: async (filePath) => {
        readPath = filePath;
        return '\n  A recipe app  \n';
      },
    });
    assert.equal(await runCli(['--prompt-file', 'idea.txt', '--json'], t.io), EXIT_OK);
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
});

describe('package', () => {
  it('CLI_VERSION matches package.json', async () => {
    const pkg = JSON.parse(await readFile(path.join(packageDir, 'package.json'), 'utf8')) as {
      version: string;
    };
    assert.equal(CLI_VERSION, pkg.version);
  });

  it('bin/aaf.js runs end to end', async () => {
    const run = promisify(execFile);
    const bin = path.join(packageDir, 'bin', 'aaf.js');
    const { stdout } = await run(process.execPath, [bin, '--json', 'A notes app']);
    const result = JSON.parse(stdout) as CliJsonResult;
    assert.equal(result.ok && result.prompt, 'A notes app');

    await assert.rejects(run(process.execPath, [bin]), (error: { code?: number }) => {
      assert.equal(error.code, EXIT_USAGE_ERROR);
      return true;
    });
  });
});
