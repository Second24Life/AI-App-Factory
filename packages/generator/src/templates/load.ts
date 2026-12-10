import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { isSafeTreePath } from '../paths.js';

const SKIP_DIR_NAMES = new Set(['node_modules', 'dist', '.git']);
const SKIP_FILE_NAMES = new Set(['template.json']);

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.html',
  '.css',
  '.txt',
  '.svg',
]);

/**
 * Load every text file under `templateDir` into a POSIX-keyed map.
 * Skips `template.json`, `node_modules`, `dist`, and **symlinks** (files or dirs).
 * Dotfiles (e.g. `.gitignore`) are kept.
 */
export async function loadTemplateFiles(templateDir: string): Promise<Record<string, string>> {
  const info = await stat(templateDir);
  if (!info.isDirectory()) {
    throw new Error(`Template path is not a directory: ${templateDir}`);
  }

  const relativePaths = await listRelativeFiles(templateDir);
  relativePaths.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const files: Record<string, string> = {};
  for (const rel of relativePaths) {
    const posixPath = rel.split(path.sep).join('/');
    if (!isSafeTreePath(posixPath)) {
      throw new Error(`Unsafe path in template: ${posixPath}`);
    }
    if (!isTextFile(posixPath)) {
      throw new Error(`Non-text template file is not supported yet: ${posixPath}`);
    }
    files[posixPath] = await readFile(path.join(templateDir, ...posixPath.split('/')), 'utf8');
  }
  return files;
}

async function listRelativeFiles(root: string, prefix = ''): Promise<string[]> {
  const abs = prefix === '' ? root : path.join(root, prefix);
  const entries = await readdir(abs, { withFileTypes: true });
  // Stable walk order so nested reads stay deterministic across platforms.
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const files: string[] = [];
  for (const entry of entries) {
    // Symlinks are skipped so generation stays deterministic across platforms.
    if (entry.isSymbolicLink()) continue;
    const rel = prefix === '' ? entry.name : path.join(prefix, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIR_NAMES.has(entry.name)) continue;
      files.push(...(await listRelativeFiles(root, rel)));
      continue;
    }
    if (!entry.isFile()) continue;
    if (SKIP_FILE_NAMES.has(entry.name)) continue;
    files.push(rel);
  }
  return files;
}

function isTextFile(relPosix: string): boolean {
  const base = relPosix.split('/').pop() ?? relPosix;
  if (base.startsWith('.') && !base.includes('.', 1)) {
    // Dotfile without an extension (e.g. `.gitignore`).
    return true;
  }
  if (base === '.gitignore' || base === '.npmrc' || base === '.env.example') return true;
  const ext = path.posix.extname(relPosix);
  return TEXT_EXTENSIONS.has(ext);
}
