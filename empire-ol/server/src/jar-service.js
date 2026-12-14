// 动态提供 patch 后的 JAR，供站点用 ?jar=<url> 直接加载。
//
// 为什么需要：站点 runtime 的 config/urlparams.js 支持 query.get("jar")，
// 而 main-all.js:14077 对非 `local:` 前缀的 jar 直接 load(url) 走 XHR。
// 所以只要给出一个能返回 JAR 的 URL，就不用往 xiaochao-bawang/games/jar 里塞文件，
// 也就绕开了 Service Worker 的 cache-first 和容器镜像层的问题。
//
// 地址必须按请求的 Host 决定：
//   站点在 Docker 容器里 → host.docker.internal:<port>
//   宿主机上的浏览器   → 127.0.0.1:<port>
// 因为 patch 进 JAR 的服务器地址要和「客户端所处网络位置」匹配。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { branding, brandAsset } from './branding.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const CACHE_DIR = path.join(ROOT, 'server', '.cache');
const SRC_JAR = process.env.EMPIRE_SRC_JAR
  || '/Users/huangqinchao/Downloads/empireonli_fzakjph5.jar';

const built = new Map();   // hostAddr -> Buffer

function cachePath(hostAddr) {
  const safe = hostAddr.replace(/[^a-zA-Z0-9._-]/g, '_');
  return path.join(CACHE_DIR, `${branding.id}-${safe}.jar`);
}

// 品牌配置/资源一变，缓存就必须失效。
function brandMtime() {
  const files = [branding._configPath, brandAsset('titleScreen'), brandAsset('clientIcon'),
    brandAsset('clientLogo'), brandAsset('clientWordmark'), brandAsset('background'),
    // 工具脚本本身也是 brand 产物的一部分；只改脚本不改配置时同样要让缓存失效。
    path.join(ROOT, 'tools', 'apply-branding.mjs'),
    path.join(ROOT, 'tools', 'localize.mjs'),
    path.join(ROOT, 'tools', 'patch-jar.mjs'),
    path.join(ROOT, 'tools', 'patch-av-static.mjs'),
    path.join(ROOT, 'tools', 'patch-login-state.mjs'),
    path.join(ROOT, 'tools', 'inject-art.mjs'),
    path.join(ROOT, 'server', 'assets', 'sprites', 'farm_pond.png'),
    path.join(ROOT, 'server', 'assets', 'sprites', 'farm_mine.png'),
    path.join(ROOT, 'server', 'assets', 'sprites', 'farm_forest.png'),
    path.join(ROOT, 'server', 'assets', 'sprites', 'farm_field.png'),
    path.join(ROOT, 'analysis', 'i18n-zh.json')].filter(Boolean);
  return Math.max(0, ...files.map(f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } }));
}

// 依次串联生成一个针对特定 hostAddr 的 JAR：
//   1) localize         — 应用中文文案（可选，EMPIRE_LANG=zh 时）
//   2) apply-branding   — 替换原作品牌/商标/厂商资源
//   3) patch-jar        — 服务器 URL 常量
//   4) patch-av-static  — av.d/av.e 静态初始化
//   5) patch-login-state — r=60 成功后进入游戏主界面
function buildJar(hostAddr) {
  const [host, port] = hostAddr.split(':');
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const out = cachePath(hostAddr);
  const tmpLocalized = out + '.localized.jar';
  const tmpBranded = out + '.branded.jar';
  const tmpPatched = out + '.patched.jar';
  const tmpStatic = out + '.static.jar';

  if (!fs.existsSync(SRC_JAR)) {
    throw new Error(`找不到原始 JAR: ${SRC_JAR}（可用 EMPIRE_SRC_JAR 指定）`);
  }

  const lang = process.env.EMPIRE_LANG || 'zh';
  const i18n = path.join(ROOT, 'analysis', 'i18n-zh.json');
  let cur = SRC_JAR;

  if (lang === 'zh' && fs.existsSync(i18n)) {
    const r0 = spawnSync(process.execPath, [
      path.join(ROOT, 'tools', 'localize.mjs'), '--apply', i18n, tmpLocalized, cur,
    ], { encoding: 'utf8' });
    if (r0.status !== 0) throw new Error(`localize 失败: ${r0.stderr || r0.stdout}`);
    cur = tmpLocalized;
  } else {
    fs.copyFileSync(cur, tmpLocalized);
    cur = tmpLocalized;
  }

  const rb = spawnSync(process.execPath, [
    path.join(ROOT, 'tools', 'apply-branding.mjs'), cur, tmpBranded,
  ], { encoding: 'utf8' });
  if (rb.status !== 0) throw new Error(`apply-branding 失败: ${rb.stderr || rb.stdout}`);
  cur = tmpBranded;

  const r1 = spawnSync(process.execPath, [
    path.join(ROOT, 'tools', 'patch-jar.mjs'), cur, tmpPatched,
  ], { env: { ...process.env, EMPIRE_SERVER_HOST: host, EMPIRE_SERVER_PORT: port || process.env.EMPIRE_SERVER_PORT || '18790' }, encoding: 'utf8' });
  if (r1.status !== 0) throw new Error(`patch-jar 失败: ${r1.stderr || r1.stdout}`);

  const r2 = spawnSync(process.execPath, [
    path.join(ROOT, 'tools', 'patch-av-static.mjs'), tmpPatched, tmpStatic, host, port || process.env.EMPIRE_SERVER_PORT || '18790',
  ], { encoding: 'utf8' });
  if (r2.status !== 0) throw new Error(`patch-av-static 失败: ${r2.stderr || r2.stdout}`);

  // 把 r=60 成功后的 return 8（选服死界面）改成 return 15（游戏主界面）
  const tmpLogin = out + '.login.jar';
  const r3 = spawnSync(process.execPath, [
    path.join(ROOT, 'tools', 'patch-login-state.mjs'), tmpStatic, tmpLogin,
  ], { encoding: 'utf8' });
  if (r3.status !== 0) throw new Error(`patch-login-state 失败: ${r3.stderr || r3.stdout}`);

  // 注入农场建筑贴图 /building/9701-9704（.spr/.fr/.png）：客户端场景物件的
  // ar 回退路径只认 JAR 资源，服务端 co.w 覆盖会破坏它。
  const r4 = spawnSync(process.execPath, [
    path.join(ROOT, 'tools', 'inject-art.mjs'), tmpLogin, out,
  ], { encoding: 'utf8' });
  if (r4.status !== 0) throw new Error(`inject-art 失败: ${r4.stderr || r4.stdout}`);

  for (const f of [tmpLocalized, tmpBranded, tmpPatched, tmpStatic, tmpLogin]) { try { fs.unlinkSync(f); } catch { /* ignore */ } }
  return fs.readFileSync(out);
}

export function getPatchedJar(hostHeader) {
  // hostHeader 形如 "host.docker.internal:<port>" 或 "127.0.0.1:<port>"
  let hostAddr = (hostHeader || '').trim();
  if (!hostAddr) hostAddr = `127.0.0.1:${process.env.EMPIRE_SERVER_PORT || 18790}`;
  // 只保留 host[:port]，去掉可能的协议/路径
  hostAddr = hostAddr.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!hostAddr.includes(':')) hostAddr += `:${process.env.EMPIRE_SERVER_PORT || 18790}`;

  if (built.has(hostAddr)) return built.get(hostAddr);

  const file = cachePath(hostAddr);
  let buf;
  const freshAfter = Math.max(fs.statSync(SRC_JAR).mtimeMs, brandMtime());
  if (fs.existsSync(file) && fs.statSync(file).mtimeMs > freshAfter) {
    buf = fs.readFileSync(file);   // 缓存命中且比源 JAR / 品牌配置都新
  } else {
    buf = buildJar(hostAddr);
  }
  built.set(hostAddr, buf);
  return buf;
}

export const JAR_INFO = { srcJar: SRC_JAR, cacheDir: CACHE_DIR };
