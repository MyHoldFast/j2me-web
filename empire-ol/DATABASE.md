# 持久化：PostgreSQL（不用 SQLite）

> 用户明确要求「正经的 pgsql」。这里记录**为什么**、**怎么跑**、**什么保证**、
> **代价是什么**。

## 1. 为什么不是 SQLite

| 维度 | SQLite | PostgreSQL（本项目选它） |
|---|---|---|
| 并发写 | 库级写锁，第二个玩家移动就和 tick 抢锁 | 行级锁 + MVCC，多人在线才是真并发 |
| 排行/邮件/拍卖 | 得自己造索引结构 | 窗口函数、GIN 索引、`jsonb` 查询直接上 |
| 运维 | 单文件，进程崩了要手工救 | 主备/备份/连接池都是成熟方案 |
| 类型 | 动态类型，字段错位不报错 | 强类型 + 约束，脏数据进不来 |

帝国 OL 的角色数据极度碎片化（r13 段位图二十多个段、装备词条、技能、buff 队列），
所以**不是**逐字段建表，而是：

```
热点列（要查询/排序/风控）    → 真列 + 索引
其余全部字段                 → jsonb（data 列）
```

## 2. 表结构（`src/db/schema.sql`）

| 表 | 用途 | 关键索引 |
|---|---|---|
| `accounts` | 账号（un/uid/salt/pwd_hash/session_key） | `uid` 唯一 |
| `players` | 角色（热点列 + `data jsonb`） | `name` 唯一、`uid`、`(level desc, exp desc)` 排行 |
| `sessions` | 在线位置（best-effort） | 主键 pid |
| `player_audit` | 每次落库的变更摘要（排障「谁改的」） | `(pid, at desc)` |
| `world_maps` | **世界地图内容**（JSONB，创作台写入；启动时覆盖内存世界） | 主键 `id` |

`players.data` 里存：`bag`、`worn`、`skills`、`str/vit`、外观字段、任务状态……
但**不存** `inventory` / `equipment`（它们是 `bag/worn` 的派生行，存两份必然打架）。

## 3. 写策略：写后缓存（write-behind）

```
handler（同步读内存） → accounts.updatePlayer() → 打脏标记 + 防抖 80ms → flushNow()
                                                          ↑
                                          tick（1s）兜底再刷一次
```

- **读**：永远走内存 `state`（68 个 handler 都是同步读，改异步要动全身）
- **写**：批量 upsert（`accounts` / `players`），失败时把脏标记放回集合，下一轮重试
- **代价**：进程被 `kill -9` 时最多丢 **1 秒**的写入（tick 周期）。可接受，
  因为是 MMO 而不是银行；真要更严就把 tick 调到 200ms 或改成同步写。

## 4. tick 循环（`src/tick.js`）

原来是「请求驱动」，对手掉线 PvP 就永远卡在等回合。tick 补上时间驱动：

| 每 1 秒做 | 说明 |
|---|---|
| 战斗回合超时 | `turn.isRoundTimeout` → 判 `RESULT.TIMEOUT` 并结束会话，让 r=33 能结算 |
| 会话 TTL 清扫 | 90s 无心跳视为离线 |
| 写后缓存刷盘 | `accounts.flushNow()` |
| 在线位置落库 | `sessions` 表，best-effort |

频率用 `EMPIRE_TICK_MS` 调（默认 1000）。上一轮没跑完会跳过，不堆积。

## 5. 怎么跑

```bash
# 1) 起 PG（仓库里的 docker-compose.yml，端口 55432 避免和本机 5432 冲突）
docker compose up -d pg

# 2) 起服务（不设 EMPIRE_PG_URL 时会回落 JSON，单机开发不断档）
EMPIRE_PG_URL=postgres://empire:empire@127.0.0.1:55432/empire npm run dev

# 3) 看表
docker exec -it empire-pg psql -U empire -d empire -c "select id,name,level,hp from players"
```

启动日志会打印：

```
[db] postgres ready: postgres://***@127.0.0.1:55432/empire
[db] persisted players: 1
[tick] started, interval=1000ms
```

## 6. 数据迁移

首次接库时 `accounts.attachDatabase()` 会判断：

- 库里有数据 → **以库为准**，内存替换成库里的
- 库是空的 → 把现有 `accounts.json` 的内容批量迁进去（一次性种子）

所以从 JSON 切 PG 不需要手工导数据，起一次就完成。

## 7. 已验证的事实（2026-12-10）

```
起服务     [db] postgres ready → [tick] started
r60 登录    → accounts 表出现该账号（session_key 轮换）
r63 建角    → players 表出现该角色
r22 穿装备  → data->'worn' = {"weapon":..., "armor":...}
r33 结算    → level/exp/hp/mp/gold 列更新（hp=42、exp=28、gold=14）
kill 重启   → r=40 仍返回 139 字节 2 件装备（数据从 PG 回载）
player_audit 每次落库追加一行
```

## 8. 备份建议

```bash
# 全量 dump（含 jsonb）
docker exec empire-pg pg_dump -U empire -d empire -Fc > empire_$(date +%F).dump
# 恢复
docker exec -i empire-pg pg_restore -U empire -d empire --clean < empire_xxx.dump
```

上线后建议：`wal_level=replica` + 每日 `pg_dump` + 保留 7 天。
`player_audit` 会持续增长，按 90 天分区或定期 `DELETE`。

## 9. 世界地图也进 PG

`world_maps(id BIGINT PK, data JSONB, updated_at BIGINT)`：

- 服务启动时 `repo.loadWorldMaps()`：有数据 → `world.applyDbMaps(rows)` 覆盖本地文件；
  空表 → `repo.saveWorldMaps(world.snapshotMaps())` 把 `world.json` 播种进去。
- 当前库里已有两张：`1 荒村`、`2 荒村外域`（各约 10KB JSONB）。
- 以后创作台改地图写 PG 即可，不用改服务端文件。

> 注意：因为 PG 是权威，改本地 `world.json` 不会影响运行中的地图；要改库里的 `data`。

**造型字段也在 PG**：`players.data->>'face'`、`race`、`gender`、`klass`。
`r=60` 的选人页和 `r=13` 的地图实体现在都读同一份。
