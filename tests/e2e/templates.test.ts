import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { promisify } from 'node:util';

import { templatesRoot } from './helpers.js';

const execFileAsync = promisify(execFile);

const PLACEHOLDERS = {
  appName: 'e2e-smoke-app',
  appTitle: 'E2E Smoke App',
  appDescription: 'Template verification fixture for AI App Factory e2e.',
} as const;

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.json',
  '.md',
  '.html',
  '.css',
  '.txt',
  '.gitignore',
]);

let workRoot = '';

before(async () => {
  workRoot = await mkdtemp(path.join(os.tmpdir(), 'aaf-e2e-templates-'));
});

after(async () => {
  if (workRoot !== '') {
    await rm(workRoot, { recursive: true, force: true });
  }
});

describe('e2e template verification', { timeout: 300_000 }, () => {
  it('node-api: copy, substitute placeholders, install, typecheck, build', async () => {
    await verifyTemplate('node-api');
  });

  it('vite-react: copy, substitute placeholders, install, typecheck, build', async () => {
    await verifyTemplate('vite-react');
  });
});

async function verifyTemplate(id: string): Promise<void> {
  const source = path.join(templatesRoot, id);
  const dest = path.join(workRoot, id);
  await accessDir(source);
  await mkdir(dest, { recursive: true });
  await cp(source, dest, {
    recursive: true,
    filter: (src) =>
      path.basename(src) !== 'template.json' && path.basename(src) !== 'node_modules',
  });

  await substituteTree(dest);
  await assertNoPlaceholdersLeft(dest);

  await runNpm(dest, ['install', '--no-audit', '--no-fund']);
  await runNpm(dest, ['run', 'typecheck']);
  await runNpm(dest, ['run', 'build']);
}

async function accessDir(dir: string): Promise<void> {
  const info = await stat(dir);
  assert.ok(info.isDirectory(), `missing template directory: ${dir}`);
}

async function substituteTree(root: string): Promise<void> {
  for (const rel of await listFiles(root)) {
    const abs = path.join(root, rel);
    if (!isTextFile(rel)) continue;
    const original = await readFile(abs, 'utf8');
    let next = original;
    for (const [key, value] of Object.entries(PLACEHOLDERS)) {
      next = next.split(`{{${key}}}`).join(value);
    }
    if (next !== original) {
      await writeFile(abs, next, 'utf8');
    }
  }
}

async function assertNoPlaceholdersLeft(root: string): Promise<void> {
  for (const rel of await listFiles(root)) {
    if (!isTextFile(rel)) continue;
    const text = await readFile(path.join(root, rel), 'utf8');
    assert.doesNotMatch(text, /\{\{[a-zA-Z0-9_]+\}\}/, `leftover placeholders in ${rel}`);
  }
}

async function listFiles(root: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(path.join(root, prefix), { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const rel = prefix === '' ? entry.name : path.join(prefix, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      files.push(...(await listFiles(root, rel)));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files;
}

function isTextFile(rel: string): boolean {
  const base = path.basename(rel);
  if (base === '.gitignore') return true;
  return TEXT_EXTENSIONS.has(path.extname(rel));
}

async function runNpm(cwd: string, args: string[]): Promise<void> {
  try {
    await execFileAsync('npm', args, {
      cwd,
      timeout: 240_000,
      maxBuffer: 4 * 1024 * 1024,
      env: childEnv(),
    });
  } catch (error) {
    const failed = error as { stdout?: string; stderr?: string; message?: string };
    assert.fail(
      `npm ${args.join(' ')} failed in ${cwd}: ${failed.stderr ?? failed.stdout ?? failed.message}`,
    );
  }
}

function childEnv(): NodeJS.ProcessEnv {
  const keys = [
    'PATH',
    'HOME',
    'USERPROFILE',
    'TEMP',
    'TMP',
    'TMPDIR',
    'SystemRoot',
    'APPDATA',
    'LOCALAPPDATA',
    'ComSpec',
    'PATHEXT',
  ] as const;
  const env: NodeJS.ProcessEnv = {};
  for (const key of keys) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}
