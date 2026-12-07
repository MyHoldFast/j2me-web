import { buildApp } from './app.js';
import { config } from './config.js';

const app = await buildApp();
try {
  await app.listen({ port: config.port, host: config.host });
} catch (e) {
  app.log.error(e);
  process.exit(1);
}
app.log.info(`创作台：http://127.0.0.1:${config.port}/studio/`);
app.log.info(`世界数据：${config.worldFile}`);
app.log.info(`游戏服务端：${config.gameServer}`);
