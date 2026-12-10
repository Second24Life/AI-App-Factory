import { access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const cliBin = path.join(repoRoot, 'packages/cli/bin/aaf.js');
export const pipelinePkg = path.join(repoRoot, 'packages/pipeline/package.json');
export const fixturePromptPath = path.join(repoRoot, 'tests/e2e/fixtures/prompt.txt');
export const templatesRoot = path.join(repoRoot, 'templates');

/** True when T007 artifacts needed for CLI e2e are present in this checkout. */
export async function isPipelineReady(): Promise<boolean> {
  try {
    await access(pipelinePkg);
    await access(cliBin);
    await access(fixturePromptPath);
    return true;
  } catch {
    return false;
  }
}

export function skipReason(ready: boolean): string | boolean {
  return ready ? false : 'Pipeline/CLI not available in this checkout (need T007).';
}

export type CliValidationSummary = {
  ok: boolean;
  steps: Array<{ id: string; status: string; exitCode: number | null }>;
};

export type CliJsonSuccess = {
  ok: true;
  status: 'ok' | 'stub';
  message: string;
  prompt: string;
  outDir: string;
  stages: string[];
  stubStages: string[];
  features?: Array<{ id: string; title: string; priority?: string }>;
  templateId?: string;
  entities?: string[];
  generator?: string;
  warnings?: string[];
  validation?: CliValidationSummary;
};

export type CliJsonFailure = {
  ok: false;
  error: { code: string; message: string; stage?: string };
  validation?: CliValidationSummary;
};

export type CliJsonResult = CliJsonSuccess | CliJsonFailure;
