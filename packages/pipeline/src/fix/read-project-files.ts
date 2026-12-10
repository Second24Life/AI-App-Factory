import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'coverage', '.aaf-tmp']);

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
  '.map',
]);

const TEXT_BASENAMES = new Set(['.gitignore', '.npmrc', 'Dockerfile']);

/** Load a shallow text snapshot of the project for the fixer (skips node_modules/dist). */
export async function readProjectFiles(projectDir: string): Promise<Map<string, string>> {
  const root = path.resolve(projectDir);
  const files = new Map<string, string>();
  await walk(root, '', files);
  return files;
}

async function walk(root: string, prefix: string, out: Map<string, string>): Promise<void> {
  const entries = await readdir(path.join(root, prefix), { withFileTypes: true });
  for (const entry of entries) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      await walk(root, rel, out);
      continue;
    }
    if (!entry.isFile()) continue;
    if (!isTextFile(entry.name)) continue;
    const abs = path.join(root, ...rel.split('/'));
    const info = await stat(abs);
    // Skip unusually large blobs in the snapshot.
    if (info.size > 512_000) continue;
    out.set(rel.replaceAll('\\', '/'), await readFile(abs, 'utf8'));
  }
}

function isTextFile(name: string): boolean {
  if (TEXT_BASENAMES.has(name)) return true;
  const ext = path.extname(name);
  return TEXT_EXTENSIONS.has(ext);
}
