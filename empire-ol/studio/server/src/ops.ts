import { spawn } from 'node:child_process';
import path from 'node:path';
import type { TestRunResult } from '@empire/studio-shared';
import { REPO_ROOT, config } from './config.js';

/** 在游戏服务端目录运行 npm test（游戏端测试覆盖协议/战斗/地图）。 */
export function runGameTests(): Promise<TestRunResult> {
  const started = Date.now();
  return new Promise(resolve => {
    if (!config.opsEnabled) {
      resolve({ code: null, output: 'STUDIO_DISABLE_OPS=1，已禁用本地操作', durationMs: 0 });
      return;
    }
    const child = spawn('npm', ['test'], {
      cwd: config.gameServerDir,
      env: { ...process.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const collect = (c: Buffer) => {
      output += c.toString();
      if (output.length > 200_000) output = output.slice(-200_000);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
    }, 180_000);
    child.on('close', code => {
      clearTimeout(timer);
      resolve({
        code,
        output: output.split('\n').slice(-80).join('\n'),
        durationMs: Date.now() - started,
      });
    });
    child.on('error', e => {
      clearTimeout(timer);
      resolve({ code: null, output: `启动 npm test 失败：${e.message}`, durationMs: Date.now() - started });
    });
  });
}

/** 重启游戏服务端（tools/server.sh stop/start），延迟 1s 让 HTTP 响应先返回。 */
export function restartGameServer(): { restarted: boolean; reason?: string } {
  if (!config.opsEnabled) return { restarted: false, reason: 'STUDIO_DISABLE_OPS=1' };
  const script = path.join(REPO_ROOT, 'tools', 'server.sh');
  const cmd = `sleep 1; bash "${script}" stop >/dev/null 2>&1; bash "${script}" start >/dev/null 2>&1`;
  const child = spawn('bash', ['-c', cmd], { detached: true, stdio: 'ignore', cwd: REPO_ROOT });
  child.unref();
  return { restarted: true };
}
