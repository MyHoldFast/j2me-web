#!/usr/bin/env node
import fs from 'node:fs'; import crypto from 'node:crypto';
const file=process.argv[2]; if(!file){console.error('usage: frame-replay.mjs <jsonl>');process.exit(2)}
const rows=fs.readFileSync(file,'utf8').split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
const valid=rows.every(x=>x && ['in','out'].includes(x.direction) && typeof x.payload==='string');
if(!valid){console.error('invalid frame');process.exit(1)}
console.log(JSON.stringify(rows.map(x=>({...x,length:Buffer.from(x.payload,'base64').length,payloadDigest:crypto.createHash('sha256').update(Buffer.from(x.payload,'base64')).digest('hex')}))));
