import type { z } from 'zod';

import type { SpecIssue } from './types.js';

export function formatIssuePath(path: readonly PropertyKey[]): string {
  let out = '';
  for (const segment of path) {
    if (typeof segment === 'number') out += `[${segment}]`;
    else out += out === '' ? String(segment) : `.${String(segment)}`;
  }
  return out === '' ? '(root)' : out;
}

export function toSpecIssues(error: z.ZodError): SpecIssue[] {
  return error.issues.map((issue) => ({
    path: formatIssuePath(issue.path),
    message: issue.message,
  }));
}

export function formatSpecIssues(issues: readonly SpecIssue[]): string {
  return issues.map((issue) => `- ${issue.path}: ${issue.message}`).join('\n');
}

export class SpecValidationError extends Error {
  readonly issues: readonly SpecIssue[];

  constructor(issues: readonly SpecIssue[]) {
    super(`Invalid app spec:\n${formatSpecIssues(issues)}`);
    this.name = 'SpecValidationError';
    this.issues = issues;
  }
}
