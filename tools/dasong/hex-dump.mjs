#!/usr/bin/env node
import fs from 'node:fs'; import crypto from 'node:crypto';
const file=process.argv[2]; if(!file){console.error('usage: hex-dump.mjs <file>');process.exit(2)}
const b=fs.readFileSync(file); const n=Math.min(b.length,256);
console.log(JSON.stringify({length:b.length,sha256:crypto.createHash('sha256').update(b).digest('hex'),hex:b.subarray(0,n).toString('hex'),truncated:b.length>n}));
