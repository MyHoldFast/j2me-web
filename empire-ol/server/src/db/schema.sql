-- Empire OL 服务端 schema（PostgreSQL 16）
--
-- 设计原则：
--   1. 玩家数据是「一份 JSON 快照 + 少量需要查询/排行的列」——因为帝国 OL 的角色
--      字段极其碎片化（r=13 段位图、装备、技能、buff…），逐字段建表既不可维护，
--      也对不上客户端语义。所以主体用 jsonb，热点列单独提出来做索引。
--   2. 账号与角色分离（一个账号多角色），和 accounts.json 的结构一致。
--   3. 所有写操作走事务 + updated_at，配合服务端的「写后缓存」实现最终一致。

CREATE TABLE IF NOT EXISTS accounts (
    un          TEXT PRIMARY KEY,              -- 账号名（客户端 un）
    uid         BIGINT       NOT NULL,         -- 服务端 uid（r=60 回包里的 av.bm）
    salt        TEXT         NOT NULL,
    pwd_hash    TEXT         NOT NULL,         -- sha256(salt:pwd)
    session_key TEXT         NOT NULL,         -- 每次登录轮换（av.bn）
    role        TEXT,                          -- player / admin / cs（空=按环境变量兜底）
    banned      BOOLEAN      NOT NULL DEFAULT FALSE,
    ban_reason  TEXT         NOT NULL DEFAULT '',
    created_at  BIGINT       NOT NULL,
    last_login_at BIGINT     NOT NULL DEFAULT 0
);

-- 老库迁移：CREATE TABLE IF NOT EXISTS 不会给已存在的表加列，必须显式 ALTER。
-- role 不设默认值：历史账号保持 NULL，继续走 EMPIRE_ADMIN_USERS 兜底；
-- 新账号入库时会显式写 role。
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS role TEXT;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS banned BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS ban_reason TEXT NOT NULL DEFAULT '';
-- 密码算法：NULL/空 = 历史 sha256；'scrypt' = 新格式。
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS pwd_algo TEXT;
-- 二级密码（r=28）也持久化；此前只存内存，重启即丢。
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS secondary_hash TEXT;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS secondary_salt TEXT;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS secondary_algo TEXT;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS secondary_at BIGINT NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS accounts_uid_idx ON accounts (uid);

CREATE TABLE IF NOT EXISTS players (
    id          BIGINT PRIMARY KEY,            -- 角色 id（r=13 的 pid）
    uid         BIGINT       NOT NULL REFERENCES accounts(uid) ON DELETE CASCADE,
    name        TEXT         NOT NULL,
    level       INTEGER      NOT NULL DEFAULT 1,
    exp         BIGINT       NOT NULL DEFAULT 0,
    exp_max     BIGINT       NOT NULL DEFAULT 160,
    hp          INTEGER      NOT NULL DEFAULT 100,
    mp          INTEGER      NOT NULL DEFAULT 50,
    gold        BIGINT       NOT NULL DEFAULT 0,
    map_id      INTEGER      NOT NULL DEFAULT 1,
    x           INTEGER      NOT NULL DEFAULT 0,
    y           INTEGER      NOT NULL DEFAULT 0,
    dir         SMALLINT     NOT NULL DEFAULT 0,
    data        JSONB        NOT NULL DEFAULT '{}'::jsonb,   -- 其余全部字段（bag/worn/skills/str/vit…）
    created_at  BIGINT       NOT NULL,
    updated_at  BIGINT       NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS players_name_idx ON players (name);
CREATE INDEX IF NOT EXISTS players_uid_idx ON players (uid);
CREATE INDEX IF NOT EXISTS players_level_idx ON players (level DESC, exp DESC);  -- 排行用

CREATE TABLE IF NOT EXISTS sessions (
    pid         BIGINT PRIMARY KEY,
    map_id      INTEGER      NOT NULL DEFAULT 1,
    x           INTEGER      NOT NULL DEFAULT 0,
    y           INTEGER      NOT NULL DEFAULT 0,
    dir         SMALLINT     NOT NULL DEFAULT 0,
    last_seen   BIGINT       NOT NULL,
    data        JSONB        NOT NULL DEFAULT '{}'::jsonb
);

-- 写审计（可选，用于排查"数据被谁改了"）
CREATE TABLE IF NOT EXISTS player_audit (
    id          BIGSERIAL PRIMARY KEY,
    pid         BIGINT       NOT NULL,
    patch       JSONB        NOT NULL,
    at          BIGINT       NOT NULL
);
CREATE INDEX IF NOT EXISTS player_audit_pid_idx ON player_audit (pid, at DESC);

-- 世界/地图内容（PG 为权威，创作台写入；启动时覆盖内存世界）
CREATE TABLE IF NOT EXISTS world_maps (
    id          BIGINT PRIMARY KEY,
    data        JSONB NOT NULL,
    updated_at  BIGINT NOT NULL
);

-- 运营数据（公会/国家/拍卖/工单/快照/审计/禁言/赛季）。
-- 单行 JSONB 是过渡方案；拆表后按集合分别建索引。
CREATE TABLE IF NOT EXISTS liveops_state (
    id          SMALLINT PRIMARY KEY DEFAULT 1,
    data        JSONB NOT NULL,
    updated_at  BIGINT NOT NULL
);
