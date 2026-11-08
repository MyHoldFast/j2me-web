import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const jar = fileURLToPath(new URL('../../大宋豪侠2之武魂醒觉.jar', import.meta.url));

test('analysis records classes that reference J2ME network APIs', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('./analyze-jar.mjs', import.meta.url)), jar], {cwd: root});
  const inventory = JSON.parse(fs.readFileSync(new URL('../../analysis/dasong/inventory.json', import.meta.url)));
  const report = fs.readFileSync(new URL('../../analysis/dasong/report.md', import.meta.url), 'utf8');
  assert.ok(Array.isArray(inventory.networkClasses));
  assert.ok(inventory.networkClasses.some((name) => name.endsWith('.class')));
  assert.match(report, /Network API classes/);
});
