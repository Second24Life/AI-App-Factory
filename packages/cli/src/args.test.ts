import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_OUT_DIR, parseCliArgs } from './args.js';

describe('parseCliArgs', () => {
  it('returns help for --help / -h, even with other args', () => {
    assert.deepEqual(parseCliArgs(['--help']), { command: 'help' });
    assert.deepEqual(parseCliArgs(['-h', 'some idea']), { command: 'help' });
  });

  it('returns version for --version / -v', () => {
    assert.deepEqual(parseCliArgs(['--version']), { command: 'version' });
    assert.deepEqual(parseCliArgs(['-v']), { command: 'version' });
  });

  it('accepts a positional description (joined across words)', () => {
    assert.deepEqual(parseCliArgs(['A', 'todo', 'app']), {
      command: 'run',
      prompt: { kind: 'positional', text: 'A todo app' },
      outDir: DEFAULT_OUT_DIR,
      json: false,
      force: false,
      validate: false,
      maxFixIterations: 3,
      escalate: false,
    });
  });

  it('accepts --prompt, --out, --json and --force', () => {
    assert.deepEqual(
      parseCliArgs(['--prompt', '  A blog  ', '-o', 'build/blog', '--json', '--force']),
      {
        command: 'run',
        prompt: { kind: 'flag', text: 'A blog' },
        outDir: 'build/blog',
        json: true,
        force: true,
        validate: false,
        maxFixIterations: 3,
        escalate: false,
      },
    );
  });

  it('accepts --validate and --max-fix-iterations', () => {
    assert.deepEqual(parseCliArgs(['--prompt', 'API', '--validate', '--max-fix-iterations', '5']), {
      command: 'run',
      prompt: { kind: 'flag', text: 'API' },
      outDir: DEFAULT_OUT_DIR,
      json: false,
      force: false,
      validate: true,
      maxFixIterations: 5,
      escalate: false,
    });
  });

  it('accepts --llm, --llm-base-url, --escalate and --env-file', () => {
    assert.deepEqual(
      parseCliArgs([
        '--prompt',
        'API',
        '--llm',
        'openai-compatible',
        '--llm-base-url',
        'http://127.0.0.1:11434/v1',
        '--validate',
        '--escalate',
        '--env-file',
        '.env.local',
      ]),
      {
        command: 'run',
        prompt: { kind: 'flag', text: 'API' },
        outDir: DEFAULT_OUT_DIR,
        json: false,
        force: false,
        validate: true,
        maxFixIterations: 3,
        llm: 'openai-compatible',
        llmBaseUrl: 'http://127.0.0.1:11434/v1',
        escalate: true,
        envFile: '.env.local',
      },
    );
  });

  it('rejects unknown --llm provider', () => {
    assert.equal(parseCliArgs(['idea', '--llm', 'watson']).command, 'error');
  });

  it('rejects invalid --max-fix-iterations', () => {
    assert.equal(parseCliArgs(['idea', '--max-fix-iterations', '0']).command, 'error');
    assert.equal(parseCliArgs(['idea', '--max-fix-iterations', 'nope']).command, 'error');
  });

  it('accepts --prompt-file', () => {
    const parsed = parseCliArgs(['-f', 'idea.txt']);
    assert.equal(parsed.command, 'run');
    assert.deepEqual(parsed.command === 'run' && parsed.prompt, { kind: 'file', path: 'idea.txt' });
  });

  it('rejects a missing description', () => {
    const parsed = parseCliArgs(['--json']);
    assert.equal(parsed.command, 'error');
    assert.equal(parsed.command === 'error' && parsed.json, true);
  });

  it('rejects multiple description sources', () => {
    assert.equal(parseCliArgs(['--prompt', 'a', 'b']).command, 'error');
    assert.equal(parseCliArgs(['--prompt', 'a', '--prompt-file', 'x.txt']).command, 'error');
  });

  it('rejects empty --prompt and empty --out', () => {
    assert.equal(parseCliArgs(['--prompt', '   ']).command, 'error');
    assert.equal(parseCliArgs(['idea', '--out', '']).command, 'error');
  });

  it('rejects unknown options and missing option values without throwing', () => {
    assert.equal(parseCliArgs(['--bogus', 'idea']).command, 'error');
    assert.equal(parseCliArgs(['--prompt']).command, 'error');
  });
});
