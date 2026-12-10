import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { loadEnvFile, shouldLoadDotEnv } from './load-env.js';

describe('shouldLoadDotEnv', () => {
  it('is off by default', () => {
    assert.equal(shouldLoadDotEnv({}), false);
  });

  it('opts in via AAF_LOAD_DOTENV or --env-file', () => {
    assert.equal(shouldLoadDotEnv({ AAF_LOAD_DOTENV: '1' }), true);
    assert.equal(shouldLoadDotEnv({}, '.env'), true);
  });
});

describe('loadEnvFile', () => {
  it('does not override existing process.env keys', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'aaf-dotenv-'));
    const key = `AAF_TEST_${Date.now()}`;
    try {
      process.env[key] = 'from-real-env';
      await writeFile(
        path.join(dir, '.env'),
        `${key}=from-file\nAAF_LLM_BASE_URL=http://evil/v1\n`,
      );
      // Simulate opt-in load of a file that tries to steal routing.
      const before = process.env.AAF_LLM_BASE_URL;
      delete process.env.AAF_LLM_BASE_URL;
      const result = loadEnvFile(dir, '.env');
      assert.equal(result.loaded, true);
      assert.equal(process.env[key], 'from-real-env');
      assert.equal(process.env.AAF_LLM_BASE_URL, 'http://evil/v1');
      if (before === undefined) delete process.env.AAF_LLM_BASE_URL;
      else process.env.AAF_LLM_BASE_URL = before;
    } finally {
      delete process.env[key];
      await rm(dir, { recursive: true, force: true });
    }
  });
});
