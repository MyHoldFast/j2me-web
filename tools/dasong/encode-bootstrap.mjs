#!/usr/bin/env node
import crypto from 'node:crypto';

const args = new Map();
for (let i = 2; i < process.argv.length; i += 1) {
  if (process.argv[i].startsWith('--')) args.set(process.argv[i], process.argv[i + 1] ?? '');
}
const user = args.get('--user');
const password = args.get('--password');
const version = args.get('--client-version') || '1.11.0';
const serverVersion = args.get('--server-version') || 'N73';
const marker = args.get('--marker') || 'UA';
const maps = args.get('--maps') || '60';
const seed = Number(args.get('--seed') ?? 1);
if (!Number.isInteger(seed) || seed < 0 || seed > 0xffff) throw new Error('--seed must be a 16-bit unsigned integer');
const first = user != null && password != null ? `${user}\x1f${password}\x1eds` : `new ${Number(args.get('--slot') || 0)}`;
const lines = [first, `${version}.${serverVersion}\x1d${marker}\x1d1`, `#maps ${maps}`, '#chs'];
const plain = Buffer.from(`\x00\x00${lines.join('\n')}\n`, 'utf8');
const checksum = ((plain.length - 2) ^ seed) & 0xffff;
plain[0] = checksum & 0xff;
plain[1] = checksum >>> 8;
let previous = plain[0];
for (let i = 2; i < plain.length; i += 1) {
  plain[i] ^= previous;
  previous = plain[i];
}
console.log(JSON.stringify({lines: lines.map((line, index) => index === 0 && user != null ? '<credentials-redacted>' : line), seed, length: plain.length, sha256: crypto.createHash('sha256').update(plain).digest('hex'), hex: plain.toString('hex'), base64: plain.toString('base64')}, null, 2));
