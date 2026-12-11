import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));       // studio/server/src
export const STUDIO_ROOT = path.resolve(HERE, '..', '..');       // studio
export const REPO_ROOT = path.resolve(STUDIO_ROOT, '..');        // empire-ol

const env = process.env;

export const config = {
  port: Number(env.STUDIO_PORT || 8920),
  host: env.STUDIO_HOST || '0.0.0.0',
  /** 游戏服务端运行数据；创作台直接读写这份文件，游戏端启动时消费。 */
  worldFile: env.EMPIRE_WORLD_FILE || path.join(REPO_ROOT, 'server', '.data', 'world.json'),
  backupDir: env.EMPIRE_BACKUP_DIR || path.join(REPO_ROOT, 'server', '.data', 'backups'),
  /** 游戏服务端的静态素材（装饰/地面 PNG）。 */
  gameAssetsDir: env.EMPIRE_GAME_ASSETS || path.join(REPO_ROOT, 'server', 'assets'),
  /** APK 抽取的动画帧。 */
  framesDir: env.EMPIRE_FRAMES_DIR || path.join(REPO_ROOT, 'apk', 'frames'),
  /** React 构建产物。 */
  webDist: env.STUDIO_WEB_DIST || path.join(STUDIO_ROOT, 'web', 'dist'),
  /** 预览/联调用：真实游戏服务端。 */
  gameServer: env.EMPIRE_GAME_SERVER || 'http://127.0.0.1:8910',
  /** 游戏服务端目录（跑测试/重启用）。 */
  gameServerDir: env.EMPIRE_GAME_SERVER_DIR || path.join(REPO_ROOT, 'server'),
  /** APK 导入的资源包（manifest + 扁平文件），构建产物之外的可再生目录。 */
  resourcesDir: env.STUDIO_RESOURCES_DIR || path.join(STUDIO_ROOT, 'resources'),
  /** 创作台导入的装饰目录（游戏服务端启动时读取）。 */
  customPropsFile: env.EMPIRE_CUSTOM_PROPS || path.join(REPO_ROOT, 'server', '.data', 'props.json'),
  /** 品牌配置与资源（默认 branding/branding.json；可用 BRAND_CONFIG / BRAND_ASSETS 覆盖）。 */
  brandingFile: env.BRAND_CONFIG || path.join(REPO_ROOT, 'branding', 'branding.json'),
  brandingAssetsDir: env.BRAND_ASSETS || path.join(REPO_ROOT, 'branding', 'assets'),
  opsEnabled: env.STUDIO_DISABLE_OPS !== '1',
} as const;
