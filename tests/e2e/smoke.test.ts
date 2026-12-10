import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { promisify } from 'node:util';

import {
  cliBin,
  fixturePromptPath,
  isPipelineReady,
  skipReason,
  type CliJsonResult,
} from './helpers.js';

const execFileAsync = promisify(execFile);

const EXIT_OK = 0;

let ready = false;
let workRoot = '';

before(async () => {
  ready = await isPipelineReady();
  if (ready) {
    workRoot = await mkdtemp(path.join(os.tmpdir(), 'aaf-e2e-smoke-'));
  }
});

after(async () => {
  if (workRoot !== '') {
    await rm(workRoot, { recursive: true, force: true });
  }
});

describe('e2e CLI smoke', { timeout: 300_000 }, () => {
  it('generates node-api from the fixture prompt and passes validation', async (t) => {
    if (!ready) {
      t.skip(String(skipReason(false)));
      return;
    }

    const outDir = path.join(workRoot, 'notes-api');
    const prompt = (await readFile(fixturePromptPath, 'utf8')).trim();
    assert.ok(prompt.length > 0, 'fixture prompt must not be empty');

    const { exitCode, stdout, stderr } = await runCli([
      '--json',
      '--prompt-file',
      fixturePromptPath,
      '--out',
      outDir,
    ]);

    assert.equal(stderr, '', `CLI stderr should be empty, got: ${stderr}`);
    assert.equal(exitCode, EXIT_OK, `expected exit 0, got ${exitCode}; stdout=${stdout}`);

    const result = JSON.parse(stdout) as CliJsonResult;
    assert.equal(result.ok, true, `pipeline failed: ${stdout}`);
    if (!result.ok) return;

    assert.equal(result.status, 'ok');
    assert.deepEqual(result.stubStages, []);
    assert.equal(result.generator, 'template');
    assert.equal(result.warnings, undefined);
    assert.equal(result.prompt, prompt);
    assert.equal(result.outDir, outDir);
    assert.deepEqual(result.stages, ['intake', 'plan', 'generate', 'validate', 'package']);
    assert.equal(result.templateId, 'node-api');

    assert.ok(result.validation, 'CLI --json must include a validation summary');
    assert.equal(result.validation.ok, true);
    assert.ok(result.validation.steps.length > 0);
    for (const step of result.validation.steps) {
      assert.equal(step.status, 'passed', `step ${step.id} should pass`);
    }

    await access(path.join(outDir, 'package.json'));
    await access(path.join(outDir, 'src', 'index.ts'));
    await access(path.join(outDir, 'src', 'server.ts'));
    await access(path.join(outDir, 'README.md'));
    await access(path.join(outDir, 'plan-manifest.json'));

    const pkg = JSON.parse(await readFile(path.join(outDir, 'package.json'), 'utf8')) as {
      name: string;
      scripts?: Record<string, string>;
    };
    assert.ok(pkg.name.length > 0);
    assert.doesNotMatch(pkg.name, /\{\{/);
    assert.ok(pkg.scripts?.build, 'generated package must expose a build script');

    const readme = await readFile(path.join(outDir, 'README.md'), 'utf8');
    assert.match(readme, /## Features/);
  });

  it('generates vite-react from a UI prompt and passes validation', async (t) => {
    if (!ready) {
      t.skip(String(skipReason(false)));
      return;
    }

    const outDir = path.join(workRoot, 'react-dashboard');
    const { exitCode, stdout, stderr } = await runCli([
      '--json',
      '--prompt',
      'React dashboard with auth and a todo list over a REST API',
      '--out',
      outDir,
    ]);

    assert.equal(stderr, '', `CLI stderr should be empty, got: ${stderr}`);
    assert.equal(exitCode, EXIT_OK, `expected exit 0, got ${exitCode}; stdout=${stdout}`);

    const result = JSON.parse(stdout) as CliJsonResult;
    assert.equal(result.ok, true, `pipeline failed: ${stdout}`);
    if (!result.ok) return;

    assert.equal(result.status, 'ok');
    assert.deepEqual(result.stubStages, []);
    assert.equal(result.generator, 'template');
    assert.equal(result.templateId, 'vite-react');
    assert.ok(result.validation?.ok);

    await access(path.join(outDir, 'index.html'));
    await access(path.join(outDir, 'src', 'App.tsx'));
    await access(path.join(outDir, 'vite.config.ts'));
    await access(path.join(outDir, 'plan-manifest.json'));

    const app = await readFile(path.join(outDir, 'src', 'App.tsx'), 'utf8');
    assert.doesNotMatch(app, /\{\{/);

    const tree = await listTree(outDir);
    assert.ok(tree.includes('package.json'));
    assert.ok(tree.includes('src/App.tsx') || tree.includes(`src${path.sep}App.tsx`));
  });

  it('resolves templates when CLI cwd is outside the repo (os.tmpdir)', async (t) => {
    if (!ready) {
      t.skip(String(skipReason(false)));
      return;
    }

    const outDir = path.join(workRoot, 'from-tmpdir');
    const { exitCode, stdout, stderr } = await runCli(
      ['--json', '--prompt', 'A tiny notes API', '--out', outDir],
      os.tmpdir(),
    );

    assert.equal(stderr, '', `CLI stderr should be empty, got: ${stderr}`);
    assert.equal(
      exitCode,
      EXIT_OK,
      `expected exit 0 from tmpdir cwd, got ${exitCode}; stdout=${stdout}`,
    );

    const result = JSON.parse(stdout) as CliJsonResult;
    assert.equal(result.ok, true, `pipeline failed from tmpdir: ${stdout}`);
    if (!result.ok) return;
    assert.equal(result.status, 'ok');
    assert.equal(result.generator, 'template');
    assert.deepEqual(result.stubStages, []);
    assert.ok(result.validation?.ok);
  });

  it('codegen: blog site with auth from os.tmpdir (vite-react)', async (t) => {
    if (!ready) {
      t.skip(String(skipReason(false)));
      return;
    }

    const outDir = path.join(workRoot, 'blog-ru');
    const { exitCode, stdout, stderr } = await runCli(
      ['--json', '--prompt', 'Сайт блога: посты, комментарии, с авторизацией', '--out', outDir],
      os.tmpdir(),
    );

    assert.equal(stderr, '', `CLI stderr should be empty, got: ${stderr}`);
    assert.equal(exitCode, EXIT_OK, `expected exit 0, got ${exitCode}; stdout=${stdout}`);

    const result = JSON.parse(stdout) as CliJsonResult;
    assert.equal(result.ok, true, `pipeline failed: ${stdout}`);
    if (!result.ok) return;
    assert.equal(result.status, 'ok');
    assert.equal(result.generator, 'template');
    assert.equal(result.templateId, 'vite-react');
    assert.ok(result.validation?.ok);

    await access(path.join(outDir, 'src', 'models', 'posts.ts'));
    await access(path.join(outDir, 'src', 'pages', 'PostListPage.tsx'));
    await access(path.join(outDir, 'src', 'pages', 'LoginPage.tsx'));

    const model = await readFile(path.join(outDir, 'src', 'models', 'posts.ts'), 'utf8');
    assert.match(model, /export interface Post/);
    const app = await readFile(path.join(outDir, 'src', 'App.tsx'), 'utf8');
    assert.match(app, /PostListPage/);
    // vite-only emit → mock by default (no API companion / no client)
    await assert.rejects(() => access(path.join(outDir, 'src', 'api', 'client.ts')));
    const data = await readFile(path.join(outDir, 'src', 'data', 'posts.ts'), 'utf8');
    assert.match(data, /return false;/);
  });

  it('codegen: blog posts+comments API with relations (node-api)', async (t) => {
    if (!ready) {
      t.skip(String(skipReason(false)));
      return;
    }

    const outDir = path.join(workRoot, 'blog-relations-api');
    const { exitCode, stdout, stderr } = await runCli(
      ['--json', '--prompt', 'блог: посты и комментарии', '--out', outDir],
      os.tmpdir(),
    );

    assert.equal(stderr, '', `CLI stderr should be empty, got: ${stderr}`);
    assert.equal(exitCode, EXIT_OK, `expected exit 0, got ${exitCode}; stdout=${stdout}`);

    const result = JSON.parse(stdout) as CliJsonResult;
    assert.equal(result.ok, true, `pipeline failed: ${stdout}`);
    if (!result.ok) return;
    assert.equal(result.status, 'ok');
    assert.equal(result.generator, 'template');
    assert.equal(result.templateId, 'node-api');
    assert.ok(result.validation?.ok);

    await access(path.join(outDir, 'src', 'models', 'posts.ts'));
    await access(path.join(outDir, 'src', 'models', 'comments.ts'));
    await access(path.join(outDir, 'src', 'routes', 'posts.ts'));

    const commentsModel = await readFile(path.join(outDir, 'src', 'models', 'comments.ts'), 'utf8');
    assert.match(commentsModel, /postId/);
    const postsRoutes = await readFile(path.join(outDir, 'src', 'routes', 'posts.ts'), 'utf8');
    assert.match(postsRoutes, /comments/);
    assert.match(postsRoutes, /deleteCommentBy/);
    const serverTest = await readFile(path.join(outDir, 'src', 'server.test.ts'), 'utf8');
    assert.match(serverTest, /nested/);
    const readme = await readFile(path.join(outDir, 'README.md'), 'utf8');
    assert.match(readme, /cascade/i);

    // Generated app's own tests (FK + nested + cascade) must pass.
    await execFileAsync('npm', ['test'], {
      cwd: outDir,
      timeout: 120_000,
      env: { ...process.env, npm_config_audit: 'false', npm_config_fund: 'false' },
    });
  });

  it('codegen: blog posts+comments+auth API EN (node-api)', async (t) => {
    if (!ready) {
      t.skip(String(skipReason(false)));
      return;
    }

    const outDir = path.join(workRoot, 'blog-auth-relations-api-en');
    const { exitCode, stdout, stderr } = await runCli(
      ['--json', '--prompt', 'Blog API with posts and comments and login', '--out', outDir],
      os.tmpdir(),
    );

    assert.equal(stderr, '', `CLI stderr should be empty, got: ${stderr}`);
    assert.equal(exitCode, EXIT_OK, `expected exit 0, got ${exitCode}; stdout=${stdout}`);

    const result = JSON.parse(stdout) as CliJsonResult;
    assert.equal(result.ok, true, `pipeline failed: ${stdout}`);
    if (!result.ok) return;
    assert.equal(result.status, 'ok');
    assert.equal(result.templateId, 'node-api');
    assert.ok(result.validation?.ok);

    const commentsModel = await readFile(path.join(outDir, 'src', 'models', 'comments.ts'), 'utf8');
    assert.match(commentsModel, /postId/);
    assert.match(commentsModel, /userId/);
    assert.match(commentsModel, /Omit<CommentCreateInput, "userId">/);

    const serverTest = await readFile(path.join(outDir, 'src', 'server.test.ts'), 'utf8');
    assert.match(serverTest, /nested/);
    assert.match(serverTest, /rejects spoofed userId/);
    assert.doesNotMatch(serverTest, /userId:\s*nestUser\.id,\s*\n\s*userId:/);

    const commentsRoutes = await readFile(
      path.join(outDir, 'src', 'routes', 'comments.ts'),
      'utf8',
    );
    assert.match(commentsRoutes, /auth\.user\.id/);

    await execFileAsync('npm', ['test'], {
      cwd: outDir,
      timeout: 120_000,
      env: { ...process.env, npm_config_audit: 'false', npm_config_fund: 'false' },
    });
  });

  it('codegen: blog posts+comments+auth API RU (node-api)', async (t) => {
    if (!ready) {
      t.skip(String(skipReason(false)));
      return;
    }

    const outDir = path.join(workRoot, 'blog-auth-relations-api-ru');
    const { exitCode, stdout, stderr } = await runCli(
      ['--json', '--prompt', 'API блога: посты, комментарии, авторизация', '--out', outDir],
      os.tmpdir(),
    );

    assert.equal(stderr, '', `CLI stderr should be empty, got: ${stderr}`);
    assert.equal(exitCode, EXIT_OK, `expected exit 0, got ${exitCode}; stdout=${stdout}`);

    const result = JSON.parse(stdout) as CliJsonResult;
    assert.equal(result.ok, true, `pipeline failed: ${stdout}`);
    if (!result.ok) return;
    assert.equal(result.status, 'ok');
    assert.equal(result.templateId, 'node-api');
    assert.ok(result.validation?.ok);

    const commentsModel = await readFile(path.join(outDir, 'src', 'models', 'comments.ts'), 'utf8');
    assert.match(commentsModel, /Omit<CommentCreateInput, "userId">/);
    const serverTest = await readFile(path.join(outDir, 'src', 'server.test.ts'), 'utf8');
    assert.match(serverTest, /nested/);

    await execFileAsync('npm', ['test'], {
      cwd: outDir,
      timeout: 120_000,
      env: { ...process.env, npm_config_audit: 'false', npm_config_fund: 'false' },
    });
  });

  it('codegen: blog posts+comments+auth site EN (vite-react)', async (t) => {
    if (!ready) {
      t.skip(String(skipReason(false)));
      return;
    }

    const outDir = path.join(workRoot, 'blog-auth-relations-ui-en');
    const { exitCode, stdout, stderr } = await runCli(
      ['--json', '--prompt', 'A react blog with posts, comments and login', '--out', outDir],
      os.tmpdir(),
    );

    assert.equal(stderr, '', `CLI stderr should be empty, got: ${stderr}`);
    assert.equal(exitCode, EXIT_OK, `expected exit 0, got ${exitCode}; stdout=${stdout}`);

    const result = JSON.parse(stdout) as CliJsonResult;
    assert.equal(result.ok, true, `pipeline failed: ${stdout}`);
    if (!result.ok) return;
    assert.equal(result.status, 'ok');
    assert.equal(result.templateId, 'vite-react');
    assert.ok(result.validation?.ok);

    const commentForm = await readFile(
      path.join(outDir, 'src', 'pages', 'CommentFormPage.tsx'),
      'utf8',
    );
    assert.match(commentForm, /\{"Post"\}/);
    assert.doesNotMatch(commentForm, /userId/);
    assert.doesNotMatch(commentForm, /\{\s*"postId"\s*\}/);
    const session = await readFile(path.join(outDir, 'src', 'auth', 'session.ts'), 'utf8');
    assert.match(session, /userId/);
  });

  it('codegen: blog posts+comments+auth site RU (vite-react)', async (t) => {
    if (!ready) {
      t.skip(String(skipReason(false)));
      return;
    }

    const outDir = path.join(workRoot, 'blog-auth-relations-ui-ru');
    const { exitCode, stdout, stderr } = await runCli(
      ['--json', '--prompt', 'Сайт блога с постами, комментариями и авторизацией', '--out', outDir],
      os.tmpdir(),
    );

    assert.equal(stderr, '', `CLI stderr should be empty, got: ${stderr}`);
    assert.equal(exitCode, EXIT_OK, `expected exit 0, got ${exitCode}; stdout=${stdout}`);

    const result = JSON.parse(stdout) as CliJsonResult;
    assert.equal(result.ok, true, `pipeline failed: ${stdout}`);
    if (!result.ok) return;
    assert.equal(result.status, 'ok');
    assert.equal(result.templateId, 'vite-react');
    assert.ok(result.validation?.ok);

    const commentForm = await readFile(
      path.join(outDir, 'src', 'pages', 'CommentFormPage.tsx'),
      'utf8',
    );
    assert.match(commentForm, /\{"Post"\}/);
    assert.doesNotMatch(commentForm, /userId/);
    assert.doesNotMatch(commentForm, /\{\s*"postId"\s*\}/);
  });

  it('codegen: todo list API from os.tmpdir (node-api)', async (t) => {
    if (!ready) {
      t.skip(String(skipReason(false)));
      return;
    }

    const outDir = path.join(workRoot, 'todo-api');
    const { exitCode, stdout, stderr } = await runCli(
      ['--json', '--prompt', 'A todo list API with users', '--out', outDir],
      os.tmpdir(),
    );

    assert.equal(stderr, '', `CLI stderr should be empty, got: ${stderr}`);
    assert.equal(exitCode, EXIT_OK, `expected exit 0, got ${exitCode}; stdout=${stdout}`);

    const result = JSON.parse(stdout) as CliJsonResult;
    assert.equal(result.ok, true, `pipeline failed: ${stdout}`);
    if (!result.ok) return;
    assert.equal(result.status, 'ok');
    assert.equal(result.generator, 'template');
    assert.equal(result.templateId, 'node-api');
    assert.ok(result.validation?.ok);

    await access(path.join(outDir, 'src', 'models', 'todos.ts'));
    await access(path.join(outDir, 'src', 'repos', 'todos-repo.ts'));
    await access(path.join(outDir, 'src', 'routes', 'todos.ts'));

    const model = await readFile(path.join(outDir, 'src', 'models', 'todos.ts'), 'utf8');
    assert.match(model, /export interface Todo/);
    const server = await readFile(path.join(outDir, 'src', 'server.ts'), 'utf8');
    assert.match(server, /handleTodoRoutes/);
    const routes = await readFile(path.join(outDir, 'src', 'routes', 'todos.ts'), 'utf8');
    assert.match(routes, /Invalid path encoding/);
    assert.match(routes, /\/api\/todos/);
    const http = await readFile(path.join(outDir, 'src', 'http.ts'), 'utf8');
    assert.match(http, /MAX_JSON_BODY_BYTES/);
    const readme = await readFile(path.join(outDir, 'README.md'), 'utf8');
    assert.match(readme, /GET \/api\/todos/);
  });

  it('--validate: generates node-api with green fix-loop then packages', async (t) => {
    if (!ready) {
      t.skip(String(skipReason(false)));
      return;
    }

    const outDir = path.join(workRoot, 'validated-notes');
    const { exitCode, stdout, stderr } = await runCli([
      '--json',
      '--validate',
      '--max-fix-iterations',
      '2',
      '--prompt',
      'A tiny notes API',
      '--out',
      outDir,
    ]);

    assert.equal(stderr, '', `CLI stderr should be empty, got: ${stderr}`);
    assert.equal(exitCode, EXIT_OK, `expected exit 0, got ${exitCode}; stdout=${stdout}`);

    const result = JSON.parse(stdout) as CliJsonResult & {
      fixLoop?: { ok?: boolean; iterations?: unknown[] };
    };
    assert.equal(result.ok, true, `pipeline failed: ${stdout}`);
    if (!result.ok) return;

    assert.equal(result.status, 'ok');
    assert.deepEqual(result.stages, ['intake', 'plan', 'generate', 'validate', 'package']);
    assert.ok(result.validation?.ok);
    assert.equal(result.fixLoop?.ok, true);
    assert.ok((result.fixLoop?.iterations?.length ?? 0) >= 1);

    await access(path.join(outDir, 'package.json'));
    await access(path.join(outDir, 'src', 'server.ts'));
  });

  it('--validate: generates vite-react with green fix-loop then packages', async (t) => {
    if (!ready) {
      t.skip(String(skipReason(false)));
      return;
    }

    const outDir = path.join(workRoot, 'validated-react');
    const { exitCode, stdout, stderr } = await runCli([
      '--json',
      '--validate',
      '--prompt',
      'React notes app with a simple UI',
      '--out',
      outDir,
    ]);

    assert.equal(stderr, '', `CLI stderr should be empty, got: ${stderr}`);
    assert.equal(exitCode, EXIT_OK, `expected exit 0, got ${exitCode}; stdout=${stdout}`);

    const result = JSON.parse(stdout) as CliJsonResult & {
      fixLoop?: { ok?: boolean; iterations?: unknown[] };
    };
    assert.equal(result.ok, true, `pipeline failed: ${stdout}`);
    if (!result.ok) return;

    assert.equal(result.status, 'ok');
    assert.equal(result.templateId, 'vite-react');
    assert.ok(result.validation?.ok);
    assert.equal(result.fixLoop?.ok, true);
    await access(path.join(outDir, 'src', 'App.tsx'));
  });
});

async function listTree(root: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(path.join(root, prefix), { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const rel = prefix === '' ? entry.name : path.join(prefix, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      files.push(...(await listTree(root, rel)));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files;
}

async function runCli(
  args: string[],
  cwd: string = path.dirname(fixturePromptPath),
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  try {
    const completed = await execFileAsync(process.execPath, [cliBin, ...args], {
      cwd,
      timeout: 280_000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return { exitCode: EXIT_OK, stdout: completed.stdout, stderr: completed.stderr };
  } catch (error) {
    const failed = error as {
      code?: number | string;
      stdout?: string;
      stderr?: string;
    };
    const exitCode = typeof failed.code === 'number' ? failed.code : 1;
    return {
      exitCode,
      stdout: failed.stdout ?? '',
      stderr: failed.stderr ?? '',
    };
  }
}
