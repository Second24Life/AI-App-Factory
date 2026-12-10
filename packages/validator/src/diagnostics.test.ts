import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatDiagnostic, parseTypeScriptDiagnostics } from './diagnostics.js';

describe('parseTypeScriptDiagnostics', () => {
  it('parses classic tsc error lines', () => {
    const text = [
      "src/models/todo.ts(12,7): error TS6133: 'unused' is declared but its value is never read.",
      'Found 1 error.',
    ].join('\n');

    const diagnostics = parseTypeScriptDiagnostics(text);
    assert.equal(diagnostics.length, 1);
    assert.deepEqual(diagnostics[0], {
      file: 'src/models/todo.ts',
      line: 12,
      column: 7,
      code: 'TS6133',
      message: "'unused' is declared but its value is never read.",
    });
    assert.equal(
      formatDiagnostic(diagnostics[0]!),
      "src/models/todo.ts:12:TS6133:'unused' is declared but its value is never read.",
    );
  });

  it('parses pretty tsc error lines and dedupes overlaps', () => {
    const pretty = "src/index.ts:3:1 - error TS2304: Cannot find name 'missingImport'.\n";
    const classic = "src/index.ts(3,1): error TS2304: Cannot find name 'missingImport'.\n";
    const diagnostics = parseTypeScriptDiagnostics(pretty, classic);
    assert.equal(diagnostics.length, 1);
    assert.equal(diagnostics[0]?.code, 'TS2304');
    assert.equal(diagnostics[0]?.file, 'src/index.ts');
    assert.equal(diagnostics[0]?.line, 3);
  });

  it('parses fileless TS5xxx diagnostics', () => {
    const text = "error TS5023: Unknown compiler option 'noFoo'.\n";
    const diagnostics = parseTypeScriptDiagnostics(text);
    assert.equal(diagnostics.length, 1);
    assert.deepEqual(diagnostics[0], {
      file: '',
      line: 0,
      column: 0,
      code: 'TS5023',
      message: "Unknown compiler option 'noFoo'.",
    });
    assert.equal(formatDiagnostic(diagnostics[0]!), "TS5023:Unknown compiler option 'noFoo'.");
  });

  it('returns an empty list when there are no diagnostics', () => {
    assert.deepEqual(parseTypeScriptDiagnostics('build ok\n'), []);
    assert.deepEqual(parseTypeScriptDiagnostics(''), []);
  });

  it('normalizes backslash paths', () => {
    const text = "src\\routes\\todos.ts(1,1): error TS2307: Cannot find module './missing.js'.\n";
    const diagnostics = parseTypeScriptDiagnostics(text);
    assert.equal(diagnostics[0]?.file, 'src/routes/todos.ts');
  });
});
