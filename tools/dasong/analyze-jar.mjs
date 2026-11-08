#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const jar = process.argv[2];
if (!jar) { console.error('usage: analyze-jar.mjs <jar>'); process.exit(2); }
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const out = path.join(root, 'analysis/dasong');
fs.mkdirSync(out, { recursive: true });
const bytes = fs.readFileSync(jar);
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
const listing = execFileSync('unzip', ['-Z1', jar], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
const manifestText = execFileSync('unzip', ['-p', jar, 'META-INF/MANIFEST.MF'], { encoding: 'utf8' });
const manifest = Object.fromEntries(manifestText.split(/\r?\n/).filter(Boolean).map(line => { const i=line.indexOf(':'); return [line.slice(0,i), line.slice(i+2)]; }));
const classes = listing.filter(x => x.endsWith('.class'));
const resources = listing.filter(x => !x.endsWith('/') && !x.endsWith('.class') && !x.startsWith('META-INF/'));
const networkNeedles = [
  'javax/microedition/io/Connector',
  'javax/microedition/io/HttpConnection',
  'javax/microedition/io/SocketConnection',
  'javax/microedition/io/StreamConnection',
  'java/net/',
];
const networkClasses = classes.filter(name => {
  const bytes = execFileSync('unzip', ['-p', jar, name]);
  return networkNeedles.some(needle => bytes.includes(Buffer.from(needle)));
});
const urls = [...new Set((execFileSync('unzip', ['-p', jar], { encoding:'latin1', maxBuffer: 50 * 1024 * 1024 }).match(/https?:[^\0\s"']+/gi) || []))].slice(0, 100);
const formats = resources.reduce((a, x) => { const ext=path.extname(x).toLowerCase() || '<none>'; a[ext]=(a[ext]||0)+1; return a; }, {});
const generatedAt = new Date().toISOString();
const common = { toolVersion:'1.0.0', jar:path.basename(jar), jarSha256:sha256, entryCount:listing.length, generatedAt };
fs.writeFileSync(path.join(out,'manifest.json'), JSON.stringify({...common, manifest, midletEntries:Object.entries(manifest).filter(([k])=>k.startsWith('MIDlet-'))}, null, 2)+'\n');
fs.writeFileSync(path.join(out,'inventory.json'), JSON.stringify({...common, classes, resources, formats, networkClasses, classCount:classes.length, resourceCount:resources.length}, null, 2)+'\n');
const report = ['# Dasong JAR static analysis','',`- Tool: ${common.toolVersion}`,`- JAR SHA-256: ${sha256}`,`- Entries: ${listing.length}`,`- Generated: ${generatedAt}`,'','## Runtime entry','',`- MIDlet: ${manifest['MIDlet-1'] || 'unknown'}`,`- Version: ${manifest['MIDlet-Version'] || 'unknown'}`,`- Classes: ${classes.length}`,'','## Resource formats','',...Object.entries(formats).map(([k,v])=>`- ${k}: ${v}`),'','## Network API classes','',...(networkClasses.length ? networkClasses.map(x=>`- ${x}`) : ['- No J2ME network API references found.']),'','## Network clues','',...(urls.length ? urls.map(x=>`- ${x}`) : ['- No URL literals found in the archive.']),'','## Unknowns and compatibility gap','','The original binary protocol, server endpoints, authentication semantics, and game rules are not established by static analysis alone. No TCP/WebSocket adapter is implemented without runtime evidence. This local server exposes an explicit JSON/HTTP research protocol only.',''].join('\n');
fs.writeFileSync(path.join(out,'report.md'), report);
console.log(JSON.stringify({ jarSha256:sha256, entryCount:listing.length, output:out }));
