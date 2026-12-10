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

  it('matches allowlisted Windows keys case-insensitively and keeps original casing', () => {
    const env = childEnv({
      COMSPEC: 'C:\\Windows\\system32\\cmd.exe',
      WINDIR: 'C:\\Windows',
      PROGRAMFILES: 'C:\\Program Files',
      SYSTEMDRIVE: 'C:',
      Path: 'C:\\Windows\\system32',
    });

    assert.deepEqual(env, {
      COMSPEC: 'C:\\Windows\\system32\\cmd.exe',
      WINDIR: 'C:\\Windows',
      PROGRAMFILES: 'C:\\Program Files',
      SYSTEMDRIVE: 'C:',
      Path: 'C:\\Windows\\system32',
    });
  });

  it('forwards proxy / CA / CI keys in either case', () => {
    const env = childEnv({
      HTTP_PROXY: 'http://proxy.example:8080',
      https_proxy: 'https://proxy.example:8443',
      NO_PROXY: 'localhost,127.0.0.1',
      NODE_EXTRA_CA_CERTS: '/etc/ssl/custom.pem',
      SSL_CERT_FILE: '/etc/ssl/cert.pem',
      CI: 'true',
      AWS_SECRET_ACCESS_KEY: 'still-secret',
    });

    assert.equal(env.HTTP_PROXY, 'http://proxy.example:8080');
    assert.equal(env.https_proxy, 'https://proxy.example:8443');
    assert.equal(env.NO_PROXY, 'localhost,127.0.0.1');
    assert.equal(env.NODE_EXTRA_CA_CERTS, '/etc/ssl/custom.pem');
    assert.equal(env.SSL_CERT_FILE, '/etc/ssl/cert.pem');
    assert.equal(env.CI, 'true');
    assert.equal(Object.hasOwn(env, 'AWS_SECRET_ACCESS_KEY'), false);
  });

  it('allowlist includes the documented baseline keys', () => {
    const lower = new Set(CHILD_ENV_ALLOWLIST.map((key) => key.toLowerCase()));
    for (const key of [
      'PATH',
      'HOME',
      'USERPROFILE',
      'TEMP',
      'TMP',
      'SystemRoot',
      'SystemDrive',
      'APPDATA',
      'HTTP_PROXY',
      'HTTPS_PROXY',
      'NO_PROXY',
      'NODE_EXTRA_CA_CERTS',
      'SSL_CERT_FILE',
      'CI',
    ]) {
      assert.ok(lower.has(key.toLowerCase()), key);
    }
  });
});
