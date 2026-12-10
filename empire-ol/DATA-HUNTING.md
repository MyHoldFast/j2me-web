# 数据挖掘路线图：技能表 / 经验曲线 去哪找

> 目标：拿到「技能 id → 名称/威力/耗蓝/学习等级」和「等级 → 升级所需经验」两份数据。
> 结论先说：**经验曲线已经挖到了**（官方资料库网页，65 级）；**技能表还没有**，
> 下面按「已验证有效 → 待验证」排序，每条都给可复现的命令。

---

## 1. ✅ 助手 App 自带的资料库（已成功，经验表就是这么来的）

助手 APK（`com.fooapp.empire.helper`）里有个 `Library` 模块，反编译后能看到两个域名：

```java
// Library/e.java:97
isTestingLibraryServer ? "https://karryer.github.io/empire/library"
                       : "https://www.fooapp.com/empire/library"

// Library/c.java:110
String.format("%s/library.json", libraryServerUrlString())
```

复现：

```bash
# 索引（7 组文章，JSON 数组）
curl -s https://www.fooapp.com/empire/library/library.json | python3 -m json.tool | head -40

# 经验表页面（HTML 表格）
curl -s https://www.fooapp.com/empire/library/data/exp/ -o exp.html
```

已经拿到的：

| 页面 | 内容 | 状态 |
|---|---|---|
| `data/exp/` | **角色升级经验一览表 1..65 级** | ✅ 已解析进 `server/src/data/exp-table.json` |
| `data/magic_cream/` | 魔力精华分解一览 | 未抓（做合成系统时用） |
| `data/pylon/` | 幽能范围值一览 | 未抓 |
| `data/argo/` | 怒气值作用 | 未抓（`d.f152` 怒气字段的规则） |
| `game/level_up/`、`game/level_up_money/` | 升级攻略（可能有刷怪点/经验效率） | 未抓 |
| `instance/*`、`jobs/*`、`pk/*` | 副本/职业/ PK 攻略 | 按需 |

经验表的形状（注意 41~43 级有跳变，所以别想着用公式拟合）：

```
1:160  2:400  3:720  4:1120  5:1600 ... 20:21712
41:244816  42:270864  43:348400  44:443040 ... 65:11407779
```

## 2. ⏳ 助手 API（最可能有技能表，但要解密）

App 的主 API 域名还活着，而且返回加密数据：

```bash
curl -s http://api.fooapp.com/public/
# {"data":"rP8tJawHF+SuEXGW+V+LUTlcbluzY52ONlZdnhFKMUV38xNxbNcDXDNP8E6qQOIb1xqGOhWtFurnA+g=","msg":"","ret":200}
```

- 响应体是 Base64 密文（`{"data":"<blob>","ret":200}` 是包装），接口名猜不中会回
  `未知接口: public/xxx`
- 真正的接口名在 `com.fooapp.empire.helper.Network.a`（`private String b = "http://api.fooapp.com/public/"`）
  以及各 Activity 的请求构造里
- 解密密钥大概率硬编码在 dex（`Network` 包里找 `AES`/`SecretKeySpec`）

**这条路最值**：助手能显示技能详情（`rVar.librarySkillId()` 生成 `http://helper/skill/%d` 链接）、
怪物手册（`GameMonsterManual` 表）、装备词条，说明作者手上有一份完整技能/怪物库，
大概率就是这个 API 下发的。

挖掘步骤：
1. jadx 反编译后读 `Network/a.java`、`Network/*`，找接口路径拼接与加解密
2. 把解密跑通（Node 里用 `crypto` 复现 AES/ECB 或 CBC 即可）
3. 遍历接口拿技能/怪物/物品表

## 3. ⏳ 客户端 JAR 的明文表（部分已排除）

`empire-ol/jar/` 下：

| 文件 | 已确认内容 | 结论 |
|---|---|---|
| `t1` / `t2` | 种族/属性说明（英文） | UI 文案 |
| `t4` | 457 条中文串（仓库/好友列表/技能攻击力…） | UI 文案，**无技能名** |
| `t5` | 空/极短 | 无 |
| `game/`、`common/`、`m`、`mi`、`ani/` | 未系统翻过 | 待扫 |

扫描方法（长度前缀 + UTF-8 文本表）：

```python
# 复用 tools 里的写法：按 [u8 len][utf8] 或 [u16 len][utf8] 滚动尝试
# 技能名常和 6 位数字 id 成对出现，用「中文串 + 邻近整数」筛
```

## 4. ⏳ 原服数据库 / 一键端（技能表最可能的所在地）

原版服务端是 J2EE + MySQL，技能表当年一定在库里。找法：

- 关键词：`帝国OL 服务端`、`帝国OL 一键端`、`帝国OL 单机版`、`帝国ol 数据库`、`lakoo empire`
- 站点：藏宝湾 `iopq.net`、`99nets`、贴吧、淘宝（后两个常有人卖"完整端"）
- 判断标准：包里出现 `*.sql` 且能 grep 到 `CREATE TABLE` + `skill`/`monster`/`item`

> 这类端通常带「技能表 + 怪物表 + 掉落表」，一次能补齐三份数据。

## 5. ⏳ 私服 / 官服抓包（最真实，你们已有工具）

服务端自带抓包（`EMPIRE_CAPTURE_DIR` → `captures/requests.jsonl`，hex+文本都存）：

```bash
cd empire-ol/server && EMPIRE_CAPTURE_DIR=/tmp/cap npm run dev
# 客户端连上来后，r=55（技能列表）、r=56（字符串表）、r=60（登录）都会被落盘
```

- `r=55` 响应就是技能列表：`[55][i16 status][i16 n] + n×(i32 id, UTF 名, i32 值)`
- `r=60` 响应里有 `expMax`（当前等级升下一级所需经验）—— **升一级抓一次**，
  或者直接改库改等级后重登，就能反推出整条曲线（和资料库的表互相校验）
- 只要能找到一个还在跑的服（官服/私服），这条路拿到的是**权威数据**

---

## 附：这三条线索可以互相校验

| 数据 | 资料库网页 | 抓包 r55/r60 | 一键端 SQL |
|---|---|---|---|
| 经验曲线 | ✅ 1..65 级 | 可逐级核对 | 可能有整表 |
| 技能名/id | ❌ | ✅ | ✅ |
| 技能威力/耗蓝 | ❌ | ✅（若 r55 带全字段） | ✅ |

## 现在代码这边已经就绪

- 经验：`server/src/level.js` + `server/src/data/exp-table.json`（65 级真表，>65 按 1.2 外推），
  `applyExp()` 支持连升多级，已接进 r=33 结算 / PvP 结算 / r=35 收尾
- 技能：`skills.setSkillDefs([...])` 吃 GameSkill 结构（`power1/powerValue1/useMP/round/attackType/statusBit`），
  拿到数据直接灌，不用改代码
- 测试：211/211（新增 `test/level.test.js` 6 条覆盖真表、外推、连升、上限保护）
