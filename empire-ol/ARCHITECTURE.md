# 服务端架构：路由 / 守卫 / 出包校验

> 这一层是照 Rhynn 的工程实践补的（它的消息号分域、ClientCondition、非法包踢线），
> 但**迎合帝国 OL 的约束**：r 号客户端写死、断线要重登、客户端零容错。

## 1. 命令字命名（`src/rcommands.js`）

帝国 OL 的 r 值是客户端硬编码的（`ai.java` 里 `String s = "r=107"`），改不了。
所以只在服务端起名字、归逻辑域：

```js
CMD.MAP          // 13
CMD.BATTLE_END   // 33
CMD.ITEM_USE     // 81
nameOf(33)       // 'BATTLE_END'
domainOf(81)     // 'item'
```

`DOMAIN` 是**逻辑域**而不是数值区段——帝国 OL 的号不连续（12/13/15 是心跳与地图，
30/33/35 是战斗，43/44/45 又是邮件/宠物/雇佣兵），硬按百位分段反而误导。

## 2. 条件校验（`src/middleware.js`）

| 守卫 | 拦什么 | 错误码 |
|---|---|---|
| `requirePlayer` | pid 缺失 / 角色不存在 | -2 / -104 |
| `requireAlive` | 角色 hp<=0 还发移动/战斗指令 | -108 |
| `requireInBattle` | 没有战斗会话却发 r=30/36 | -109 |
| `requireSession` | r=58/64 的 un+key 无效 | -110 / -111 |

命令 → 守卫是查表（`GUARDS`），路由层自动挂，handler 不用自己判断。
拒绝时回的是**带真实 r 号的错误包**：`[u8 r][i16 负状态][UTF 消息]`——
不能回 `head=0`，因为客户端 `bi.b` 按 head 分发，0 会被当无类型丢掉。

灰度开关：`EMPIRE_GUARD_MODE=warn` 只记日志不拒包（防止某个真实客户端在
登录前就发 r=13 被挡死）。

## 3. 出包自校验（`src/validate.js`）

三件事：

1. **信封自检** `assertEnvelope(buf, r)`：长度 ≥3、head 与命令一致（带白名单例外）
2. **段顺序断言** `assertSegmentOrder(bits)`：r=13 的段位必须严格升序
   （客户端 `for j=0..31` 顺序读，错一位整条流报废，见 PROTOCOL §8.5 两次事故）
3. **异常兜底** `withValidation`：handler 抛异常 → 回最小成功包 + 记 `bad-packet`

**模式选择很关键**：
- 默认 `log`（`EMPIRE_VALIDATE_MODE=log`）：只记录诊断，**不改包**。
  因为有些命令的响应头天然与请求 r 不同（r=36 回 head=30、r=76/108 共用），
  贸然替换会毁掉本来正确的包。
- `strict`：非法包直接换成最小成功包，用于上线前自查。

## 4. 心跳语义：**不要拆**（`handleHeartbeat`）

帝国 OL 的 `r=12` 一肩三职：

| 职责 | 字段 |
|---|---|
| 心跳保活 | 每 N 秒一次 |
| 命令队列回执 | `d=` 里是 `ce` 队列（移动 type1/2、进场 type50、攻击 type70/71） |
| 时间戳 | `t=` |

所以**不能**按 Rhynn 的做法改成独立 `ping/pong`：
`ce.a` 队列的应答是客户端拿"我这一步走成了没有"的唯一途径，拆掉就等于
移动/进场全部失联。测试 `test/middleware.test.js` 里有一条专门锁住这个
不变量（带队列的响应必须比空响应更长）。

## 5. 交付清单

| 文件 | 作用 |
|---|---|
| `src/rcommands.js` | 命令字常量、逻辑域、`nameOf/domainOf` |
| `src/middleware.js` | 守卫 + 依赖注入 + 灰度模式 |
| `src/validate.js` | 信封自检、段顺序断言、`withValidation`、校验模式 |
| `src/router.js` | 注册时挂守卫与校验；拒绝走错误包 |
| `src/index.js` | 注入 `setDeps`、读 `EMPIRE_GUARD_MODE` / `EMPIRE_VALIDATE_MODE` |

测试：`test/middleware.test.js`（13 条），全量 **224/224**。

## 6. 端到端验证（真实 HTTP）

```
r65 登录      head=65   status=0     len=3
r13 地图       head=13   status=0     len=46778
r12 心跳       head=12   …            len=9
r55 技能       head=55   status=0     len=65
r40 装备       head=40   status=0     len=139
--- 脏包 ---
r13 假 pid     head=13   status=-104  （角色不存在）
r40 缺 pid     head=40   status=-2    （missing pid）
r15 假 pid     head=15   status=-104
```
