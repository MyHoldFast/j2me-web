# 客户端启动与登录流程

证据来自反编译源码：`mi/MainMidlet.java`、`decompiled/bi.java`、`decompiled/cu.java`、`decompiled/av.java`。

## 时序

```
MainMidlet.startApp()                     MainMidlet.java
  if (cu.cu == null) new cu(this)         → 进 HandlerUI 配置页
        ↓ 用户操作
cu.keyPressed(-6) 或 keyPressed('s')       cu.java:440  "Save Changes & Back"
  → cu(0,5) 保存配置 / cu(1) 关闭 RMS
  → MainMidlet.cu()
      c = new bi(2); new Thread(c).start()
        ↓
bi.run()                                   bi.java:6173
  bs.a = bs.b("/t4")                      读 JAR 里 993 条字符串
  bs.b = bs.b("/t5")                      读 381 条
  av.n()                                  Thread.yield()
  while (b != 99) {                       主循环，b = 状态
      n2 = bi.a(b, 2, 按键码)
      if (n2 != 0 && n2 != b) { b = n2 & 0xFF; 进入新状态 }
  }
```

## 状态机

`bi.a(state, phase, key)` @ bi.java:2307 返回 `(参数<<8) | 新状态`。
`phase`：1=进入状态 2=每帧 3=离开状态。

| 状态 | 含义 | 处理 |
|---|---|---|
| 1 | **登录主菜单** | `bi.b(phase,key)` @ bi.java:395 |
| 7 | 账号密码登录流程 | `bi.i(phase,key)` @ bi.java:2218，发 `r=60` |
| 9 | **标题画面** | `ai.java` case 9，显示 title.png + "Press any key" |
| 19 | 主登录流程 | `bi.k(phase)` @ bi.java:2244，发 `r=65` |
| 35 | 连接/切服 | `bi.c(phase)` |
| 99 | 退出 | 跳出主循环 |

**标题画面（9）按键后返回 1 → 进入状态 1（登录主菜单）。**

## 登录主菜单（状态 1）

`av.K`（未登录，8 项），证据 `av.class` `<clinit>` 1471-1546：

| index | 字符串 | 内容 |
|---|---|---|
| 0 | av.d(15) | Visitors demo |
| 1 | av.d(1201) | Game Login |
| 2 | av.d(511) | 快速注册 ← **默认选中** |
| 3 | av.d(1004) | Later |
| 4 | av.d(1005) | Community |
| 5 | av.d(1006) | Help |
| 6 | av.d(22) | Performance set |
| 7 | av.d(1008) | Exit |

`av.L`（已登录，6 项）：`["Game Login","Later","Community","Help","Performance set","Exit"]`

选中逻辑（bi.java:400-418）：
```java
as = av.K;
if (ai.ac != null && !"".equals(ai.ac)) { as = av.L; object = av.d(1201); }  // "Game Login"
else { object = av.d(511); }                                                 // "快速注册"
for (i=0;i<as.length;i++) if (object.equals(as[i])) ar = i;
```

**首次启动无账号 → 默认落在 index 2「快速注册」。选「Game Login」需按 up 一次。**

## 登录连接（状态 7）

输入账号密码后确认，走到 `bi.java:3678`：

```java
byte by2 = av.a(av.d, av.aX);            // 查当前区服在 av.d[] 里的索引
if (by2 < 0 || by2 >= av.e.length) {     // av.d/av.e 为 null 时 → -1
    this.a(av.d(328), av.d(1076), true); // 弹「错误 / Choose the wrong area」
    return;
}
av.j = 2; av.i();                        // 配置写入 RMS "mmo2"
av.h();
a = "http://" + av.e[by2];               // ← 用区服地址覆盖 bi.a
this.f();
this.ch = 7;                             // 进状态 7 → 发 r=60
```

**这是必须 patch `av.d`/`av.e` 的原因**（见 PROGRESS.md「区服表补丁」）。

## 请求出口

`ai.e(String)` @ ai.java:5902 是所有请求的唯一出口：

```java
aM = string;
string = string + "&s=" + bZ;
aL.a(bi.a + string);     // ← 只用 bi.a
```

所以只要 `bi.a`（以及覆盖它的 `av.e`）指向本地，所有请求都会到本地服务端。

## 三层地址变量

| 变量 | 来源 | 是否会覆盖 bi.a |
|---|---|---|
| `bi.a` | 硬编码 `http://59.42.254.60:9090/m/h?` | 基准值 |
| `av.g[]` | 硬编码 5 个备用 IP | 不覆盖（轮询用） |
| `av.e[]` | RMS「mmo2」缓存 / 现由 patch 预置 | **会覆盖**（登录时） |

## 网络配置初始化（「Initializing network configuration」卡点）

这是整个链路里最容易卡死的一环，三层判定叠加，任何一层不过就无限重试。

### 调用链

```
状态 1（主菜单）phase 1
  → bi.b(int)  @ bi.java:377
      if (!av.a() && av.e != null && av.e.length > 0) return n2;   // 有区服表就直接过
      ah = 0;
      v.J = true;              // ← 置「加载中」，绘制层开始显示 Initializing 动画
      bo.a(128, null);         // ← 投递异步任务
  → bo.a(int, bx) @ bo.java:36
      if ((n & 0x80) != 0) { e = true; d = false; this.g |= n; a.a(); }
  → bo.run() → b() @ bo.java:204
      if ((this.g & 0x80) == 0) return 0;
      d = bl = MainMidlet.c.a(false);   // = bi.a(false)，真正的连接逻辑
      e = false;
  → bi.a(boolean) @ bi.java:344
      for (int j = 0; j < 100; ++j) {              // 最多 100 次
          url = av.g[j % n] + ai.y();              // av.g[] 里是硬编码备用地址
          byte[] r = ay.a(url, false);
          int n6 = ai.o(r);
          if (n6 > 0) { av.c = 1; av.i(); return true; }   // ← 唯一成功条件
      }
状态 1（主菜单）phase 2 @ bi.java:446
      if (v.J) { if (bo.e) return 0;   // e 还是 true → 继续等
                 v.J = false;          // 加载结束，按键恢复响应
                 boolean bl = bo.d; ... }
```

**`v.J == true` 期间按键被忽略**——这就是「菜单显示正常但点哪个都没反应」的原因。

### r=59 请求

`ai.y()` @ ai.java:2121：

```
r=59&v=55663&lan=0&scc=<Q>&hs=<R>
```

### r=59 响应格式（`ai.o(byte[])` @ ai.java:5611）

```
[u8 59][u8 count][ (UTF name, UTF addr, UTF extra) × count ]
```

- `count <= 0` → 返回 `count`（0 也当失败），且 `bi.t = readUTF()`。
- `count > 0` → 读 count 组三元组，写入 `av.d[] / av.e[] / av.f[]`，**返回 1**。
- `av.e[]` 被这里覆盖成服务器下发的地址（不带 `http://`，客户端自己拼）。

### 第二层坑：Content-Type 白名单（`ay.java:180`）

```java
var0 = var3_10.getType();                          // Content-Type
if (var0 == null || var0.startsWith("audio/midi") || var1_3) break block43;  // 放行去读
if (ay.c < 1) break block44;                       // 否则递归重试一次
ay.c = 0;
var1_6 = var7_16;                                  // = {99}
return var1_6;                                     // 返回错误字节
```

- 只有 `null` 或 `audio/midi` 开头放行，其它一律判类型不符
- 第一次不符 → `ay.c < 1` → 递归 `ay.a(url, false)` 重试
- 第二次不符 → `ay.c >= 1` → 返回 `{99}`
- `ai.o({99})` 首字节 99 ≠ 59 → `-11` → 失败

**现象识别**：抓包里每个 5 秒周期出现**两条** `r=59`，就是命中了这个重试分支。

服务端对应实现（`server/src/index.js`）：r=59 回 `Content-Type: audio/midi`，其它命令回 `application/octet-stream`。

### 第三层坑：连接超时 × 100

`bi.a(false)` 的循环里，如果服务端没监听，每次连接要等 HttpConnection 超时，100 次会拖很久。服务端必须先起来再启动客户端，否则客户端会长时间停在 Initializing。

### 判定清单

| 现象 | 含义 |
|---|---|
| `r=59` 每 5 秒一条 | 可能进展中（正在重试别的命令） |
| `r=59` 每 5 秒**两条** | Content-Type 白名单没过（第二层坑） |
| `r=59` 只出现一次后停止 | 初始化成功 |
| 出现 `r=60` | 已进登录流程 |

## 请求方法：客户端用 GET，不是 POST

**这是排查中最坑的一点。**

证据：
- `ay.java:134` `var3_10.setRequestMethod("GET")` —— 网络配置（r=59）
- 抓包实测：`method: GET`，`body` 为空，query 全在 URL 上

```
GET /m/h?r=59&v=55663&lan=0&scc=&hs=N73
```

### 由此踩到的 bug

服务端解析参数时，GET 传进来的是 `url.search`（**带前导 `?`**）：

```js
// 错误：按 & 分割后第一个 key 是 "?r"，不是 "r"
parseParams("?r=59&v=55663")   // => { "?r": "59", "v": "55663" }
```

结果 `params.r === undefined` → 路由取不到命令号 → 掉进 fallback 返回 `[0][0][0]`（3 字节）
→ `ai.o()` 首字节 0≠59 → 判定失败 → 每 5 秒重试，永远卡在 Initializing。

**为什么一直没发现**：我所有 curl / 校验脚本都用 `POST -d 'r=59'`，body 里没有 `?`，所以全部通过。
测的方向跟客户端真实行为不一致，把 bug 完全掩盖了。

### 修复

1. `server/src/codec.js` `parseParams` 去掉前导 `?`
2. `tools/verify-response.mjs` 从 POST 改为 **GET**（对齐客户端真实行为）
3. 加单测 `parseParams 处理 GET 的 url.search（前导 ?）` 锁住

### 教训

**校验工具的请求方式必须跟客户端一致**。方法（GET/POST）、请求头、query 位置任何一处不同，
都可能让校验全部通过而真机全部失败。

## 服务器对象：r=60 里的两段列表（关键）

一直卡在「选择服务器」界面的根本原因：**我的 r=60 把线路列表传成了空数组**。

### 两个不同的段

| 段 | 解析函数 | 存入 | 对象类型 | 内容 |
|---|---|---|---|---|
| 1 | `ai.d(dis)` @ ai.java:2856 | `bi.E` | `bx` | 服务器列表（id/名称/若干 int/u8） |
| 2 | `ai.e(dis)` @ ai.java:2886 | **`av.k`** | **`i`** | **线路列表**（连接地址就在这） |

### `i` 类是线路/服务器对象，不是角色

证据 `i.java`：

```java
public final class i {
    public byte a;      // 线路 id
    public String b;    // 名称
    public byte c;      // 负载状态：<30 Good / <100 Hot / else Full Member
    public String d;    // ★ 服务器地址，被赋给 bi.a
    public String e;    // 备用

    public final String a() {   // 显示名
        return c < 30 ? b + " (" + av.d(1136) + ")"      // Good
             : c < 100 ? b + " (" + av.d(1137) + ")"     // Hot
             : b + " (" + av.d(1138) + ")";              // Full Member
    }
}
```

`av.d(1136/1137/1138)` = `"Good"` / `"Hot"` / `"Full Member"` —— 服务器负载，不是角色等级。

### 地址从哪来（`bi.b()` case 60 @ bi.java:7186）

```java
if (var4_67 < 0) { ... return 1; }                       // 登录失败
if (bi.be && var2_93 == 60 && (var3_139 = av.a(av.aY)) != null) {
    if (av.j != 1) bi.a = var3_139.d;                    // ★ i.d → bi.a
    return 15;                                            // 进游戏
}
return 8;                                                 // 否则进「选择服务器」
```

- `av.a(byte)` @ av.java:遍历 `av.k`，找 `i.a == 参数` 的元素；`av.k` 为 null 或空则返回 null
- `av.aY` 从 RMS「mmo2」读，初始 0（av.java:1694）→ **线路 id 必须是 0 才能命中**
- 所以 `av.k` 为空时，`bi.a` 永远保持原值，客户端连不上 → 卡在选服界面

### `i.d` 的格式要求

`bi.a` 用于 `aL.a(bi.a + string)`（string 是 `r=60&...`），且初始值是
`"http://59.42.254.60:9090/m/h?"`（**带 http://、以 `?` 结尾**）。

所以 `i.d` 必须是 **`http://<host>:<port>/m/h?`** 完整 URL。

注意与 `av.e[]` 的区别：`av.e` 元素**不带** `http://`（客户端自己拼），而 `i.d` **必须带**。

### 字段顺序（不能错）

```
段1 ai.d: [i32 id][UTF name][i32][i32][i32][u8][u8][u8] × n
段2 ai.e: [u8 id][UTF name][UTF addr][UTF alt][u8 load] × n
```

### 服务端实现

`server/src/protocol.js` `loginFullResponse({ zoneAddr })`，
`handleLogin` 用请求的 Host 拼出 `http://${host}/m/h?`，
所以容器（host.docker.internal）和宿主机（127.0.0.1）都自动正确。

校验：`tools/verify-response.mjs` 的 `parseLogin` 会断言线路地址
`startsWith('http://')` 且 `endsWith('/m/h?')`，格式错了直接报错。

## 为什么「选择服务器」界面会卡死（已修）

### 根因链

1. 进入 Game Login 状态时，客户端显式执行 **`bi.be = false`**（`bi.java:3448`）
2. 于是 `bi.b()` case 60 里那个能进游戏的分支永远不成立：

   ```java
   if (bi.be && type==60 && av.a(av.aY) != null) {
       bi.a = av.a(av.aY).d;
       return 15;              // 进游戏（永远走不到）
   }
   if (type == 66) return 38;
   return 8;                   // ← 实际走这里
   ```

3. 返回 8 → 状态 8 = 「选择服务器」界面
4. **状态 8 只实现了 `case 1`（进入时建列表），没有 `case 2`（每帧按键）**，
   而列表选中后的回调 `a(bj,int)` 里**也没有 `case 24`** 的处理分支
   （状态 8 用 `var5_38.a((short)24)` 标记组件类型）。

   → 所以选中 `+Local` 之后**什么都不会发生**，界面就此死住。

### 另外注意 `bi.be` 的语义

- 状态 6（Game Login）进入时置 `false`
- r=60 失败时也置 `false`
- 只有 `bi.java:3672` 那一处（登录界面某选项满足）才置 `true`

所以正常流程本来就是「登录 → 选服 → 进游戏」，但选服那段是残缺的。

### 修复：patch 一个字节

字节码（`bi.b(byte[])` 内）：

```
2616: bipush 38    (10 26)
2618: ireturn      (AC)
2619: bipush 8     (10 08)   ← 改成 0x0F
2621: ireturn      (AC)
```

`tools/patch-login-state.mjs` 搜唯一序列 `10 26 AC 10 08 AC`，把第 5 字节 `0x08` → `0x0F`。
指令长度不变，无需重算偏移。找不到恰好 1 处就拒绝改动。

效果：r=60 成功后直接 `return 15` → 游戏主界面（`bi.d(int,int)`：case 1 建画面、
case 2 每帧 `e(false)` 收发）。`bi.a` 未被覆盖时保持 patch 后的本地地址，所以直连本地服务端。

校验：ASM verifier 101/101；`return 15` 序列存在、`return 8` 已消失。
