import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));       // studio/server/src
export const STUDIO_ROOT = path.resolve(HERE, '..', '..');       // studio
export const REPO_ROOT = path.resolve(STUDIO_ROOT, '..');        // empire-ol

const env = process.env;

export const config = {
  port: Number(env.STUDIO_PORT || 8920),
  host: env.STUDIO_HOST || '0.0.0.0',
  repoRoot: REPO_ROOT,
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
  /** 美术创作台：JAR 的 /ani 资源与原生瓦片图集。 */
  aniDir: env.EMPIRE_ANI_DIR || path.join(REPO_ROOT, 'jar', 'ani'),
  tileFile: env.EMPIRE_TILE_FILE || path.join(REPO_ROOT, 'jar', 'm', '6k'),
  /** 美术草稿与导出临时目录。 */
  artDir: env.STUDIO_ART_DIR || path.join(STUDIO_ROOT, '.art'),
  /** P2：注入后的 JAR 输出目录与游戏端激活文件。 */
  artJarDir: env.STUDIO_ART_JAR_DIR || path.join(STUDIO_ROOT, '.art', 'jars'),
  activeJar: env.EMPIRE_ART_JAR || path.join(REPO_ROOT, 'server', '.data', 'art.jar'),
  /** 可选写操作令牌；设置后 POST/DELETE 必须带 x-studio-token。 */
  token: env.STUDIO_TOKEN || '',
  /** 游戏端热重载令牌（/__admin/reload）；未设置时服务端只接受本机。 */
  adminToken: env.EMPIRE_ADMIN_TOKEN || env.STUDIO_TOKEN || '',
  /** P0：内容 revision 目录。 */
  revisionDir: env.STUDIO_REVISION_DIR || path.join(REPO_ROOT, 'server', '.data', 'revisions'),
  /** 等级经验内置表（LevelPage 的默认曲线）。 */
  expTableFile: env.STUDIO_EXP_TABLE || path.join(REPO_ROOT, 'server', 'src', 'data', 'exp-table.json'),
  /** 品牌配置与资源（默认 branding/branding.json；可用 BRAND_CONFIG / BRAND_ASSETS 覆盖）。 */
  brandingFile: env.BRAND_CONFIG || path.join(REPO_ROOT, 'branding', 'branding.json'),
  brandingAssetsDir: env.BRAND_ASSETS || path.join(REPO_ROOT, 'branding', 'assets'),
  opsEnabled: env.STUDIO_DISABLE_OPS !== '1',
} as const;
