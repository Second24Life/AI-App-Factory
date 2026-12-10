import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { CHILD_ENV_ALLOWLIST, childEnv } from './run-command.js';

describe('childEnv', () => {
  it('keeps only allowlisted keys and drops secrets / npm workspace vars', () => {
    const env = childEnv({
      PATH: '/usr/bin',
      HOME: '/home/aaf',
      USERPROFILE: 'C:\\Users\\aaf',
      TEMP: '/tmp',
      TMP: '/tmp',
      SystemRoot: 'C:\\Windows',
      APPDATA: 'C:\\Users\\aaf\\AppData\\Roaming',
      LOCALAPPDATA: 'C:\\Users\\aaf\\AppData\\Local',
      AWS_SECRET_ACCESS_KEY: 'should-not-leak',
      OPENAI_API_KEY: 'should-not-leak',
      npm_config_user_agent: 'npm/10',
      npm_lifecycle_event: 'test',
      INIT_CWD: '/repo',
      NODE_OPTIONS: '--inspect',
      CUSTOM_SECRET: 'nope',
    });

    assert.deepEqual(env, {
      PATH: '/usr/bin',
      HOME: '/home/aaf',
      USERPROFILE: 'C:\\Users\\aaf',
      TEMP: '/tmp',
      TMP: '/tmp',
      SystemRoot: 'C:\\Windows',
      APPDATA: 'C:\\Users\\aaf\\AppData\\Roaming',
      LOCALAPPDATA: 'C:\\Users\\aaf\\AppData\\Local',
    });
    for (const key of [
      'AWS_SECRET_ACCESS_KEY',
      'npm_config_user_agent',
      'INIT_CWD',
      'NODE_OPTIONS',
      'CUSTOM_SECRET',
    ]) {
      assert.equal(Object.hasOwn(env, key), false, key);
    }
  });

  it('allowlist includes the documented baseline keys', () => {
    for (const key of ['PATH', 'HOME', 'USERPROFILE', 'TEMP', 'TMP', 'SystemRoot', 'APPDATA']) {
      assert.ok(CHILD_ENV_ALLOWLIST.includes(key as (typeof CHILD_ENV_ALLOWLIST)[number]), key);
    }
  });
});
