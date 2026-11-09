import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

test('encodes a deterministic non-secret bootstrap slot packet', () => {
  const output = JSON.parse(execFileSync(process.execPath, ['tools/dasong/encode-bootstrap.mjs', '--slot', '2', '--seed', '1'], {encoding: 'utf8'}));
  assert.deepEqual(output.lines, ['new 2', '1.11.0.N73\x1dUA\x1d1', '#maps 60', '#chs']);
  assert.equal(output.length, 38);
  assert.match(output.sha256, /^[a-f0-9]{64}$/);
});
