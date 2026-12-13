# 部署（大单体）

目标形态：**1 个 Node 进程 + 1 个 PostgreSQL**。会话、战斗、permit、竞技场配对、
绑定、token 都已持久化，重启可恢复；不需要 Redis。

## 0. 上线前检查（必须）

```bash
cd server
npm test                 # 590 单测
npm run content:check
npm run verify:reconnect # 真重启自检（PG + JSON 两种后端）
node ../tools/verify-hardening.mjs
```

`verify-hardening` 会验证：抓包默认关闭、日志不含密码、CORS 生产默认同源、
`/debug/state` 默认 404 + 开启后要 admin token。

## 1. Docker Compose（推荐）

```bash
cd empire-ol/deploy
cp .env.example .env
# 改 POSTGRES_PASSWORD / PUBLIC_HOST / PUBLIC_PORT / ADMIN_USERS
# 密码只用 URL 安全字符（A-Za-z0-9_-），它会被拼进 EMPIRE_PG_URL
mkdir -p data
cp /path/to/empireonli_fzakjph5.jar data/empire-src.jar   # 客户端 JAR 动态 patch 用

docker compose up -d --build
curl -fsS http://127.0.0.1:18790/healthz
```

游戏协议端口默认 `18790`。客户端 JAR 由 `GET /empire.jar` 动态生成
（按请求 Host patch 服务器地址），站点/模拟器加载这个 URL 即可。

### 反向代理

J2ME 客户端只会拼 `http://`，所以公网入口通常是 **80 端口的 nginx**：

```nginx
server {
  listen 80;
  server_name play.example.com;

  location / {
    proxy_pass http://127.0.0.1:18790;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 120s;
  }
}
```

`EMPIRE_TRUST_PROXY=1` 只在确定请求一定经过可信反代时开；否则会话绑定会认错 IP。

## 2. 传输安全（重要限制）

原版 J2ME 客户端在 `av.class` 里写死 `"http://" + 地址`，MIDP 1.0 也没有标准
HTTPS 能力。这意味着**公网上的账号密码和会话 key 是明文传输**。

因此：

- 内测/私服：可以接受，但不要复用真实密码；尽量用封闭入口（内网/VPN/白名单）。
- 正式商业发布：必须替换客户端网络层或改用自有客户端；仅靠服务端无法解决。
- 不要在公网直接暴露 PostgreSQL；本 compose 不映射 pg 端口。

## 3. 备份与恢复

```bash
# 每天 04:10 备份，保留 14 天
10 4 * * * cd /opt/emberwild/empire-ol && bash deploy/backup.sh >> /var/log/emberwild-backup.log 2>&1

# 演练恢复（会覆盖当前库）
bash deploy/restore.sh deploy/backups/empire-20261213-041000.sql.gz
```

只备份数据库不够：**内容包 `server/content/world.v2.json` 也要进版本控制/备份**，
`backup.sh` 会一起打包。

## 4. 裸机 systemd

```bash
sudo cp deploy/systemd/emberwild.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now emberwild
```

`/etc/emberwild.env` 里至少要有 `NODE_ENV=production`、`EMPIRE_PG_URL`、
`EMPIRE_BIND_HOST=0.0.0.0`、`EMPIRE_CAPTURE_REQUESTS=0`、`EMPIRE_DEBUG_STATE=0`。

## 5. 压测

```bash
cd empire-ol
node tools/loadtest.mjs --base http://127.0.0.1:18790 --concurrency 50 --seconds 15
node tools/loadtest.mjs --path '/m/h?r=59&pid=1' --concurrency 50 --seconds 15
```

先压只读接口（`/healthz`、r=59），再压登录/地图。单进程的实际容量以实测为准，
不要按「Node 很快」估。

## 6. 回滚

```bash
docker compose down
git checkout <上一个可用 commit>
docker compose up -d --build
bash deploy/restore.sh <备份>
```

数据库 schema 使用 `ALTER TABLE ... IF NOT EXISTS`，旧库可直接升级；当前没有
破坏性迁移，但仍建议回滚前先备份。