# 协议逆向证据报告

## 证据等级

- **CONFIRMED**：直接来自 JAR Manifest、classfile 常量池或方法字节码。
- **STRONG**：多个 class/method 交叉支持，但仍未有真实服务器响应样本。
- **UNKNOWN**：不能从静态证据确定，服务端不应据此猜测实现。

## 客户端入口

- **CONFIRMED**：MIDlet 入口为 `Heart`，版本 `1.11.0`，CLDC-1.0/MIDP-2.0。
- **CONFIRMED**：JAR 包含 56 个 class、443 个非 class 资源。
- **CONFIRMED**：原始样本 SHA-256 为 `056ee3558457fa6407b403c8727cd7472724110652a28307795c15015c9ef30c`。

## 网络调用点

### `O0O0OO.run()V`

等级：**CONFIRMED**。

- 从实例字符串中拆分 path，并以 `http://10.0.0.172:80/` 作为静态 fallback。
- 通过 `Connector.open(String, int, boolean)` 打开 `HttpConnection`。
- 设置 `X-Online-Host`、`User-Agent`、`Referer`。
- 默认执行 `GET`；当请求数据非空时改为 `POST`。
- POST 数据使用 `UTF-8` 编码，并设置 `Content-Length`。
- 读取 `Location` 响应头；正文按 `UTF-8` 转为字符串。
- 识别响应标记 `failure`、`nolocat`、`<!--TROODONMARK-->`、`mobile=`、`prompt=`、`END`。

### `O0OOOO.O00OOO()V`

等级：**CONFIRMED**。

- 使用 `HttpConnection`，设置 `X-Online-Host`。
- 请求路径以 `.jsp` 结尾；另一条请求带 `?sn=<long>`。
- 使用 `POST` 和 `application/octet-stream` 语义，写入 `DataOutputStream`。
- 设置 `Content-Length`，随后通过 `DataInputStream` 读取响应。
- 响应码使用 `200` 和 `204` 分支处理；读取内容前后存在自定义二进制处理方法。
- 另有 `StreamConnection` 分支，说明客户端可能支持长连接/流式连接，但具体 URL、帧边界和握手仍为 **UNKNOWN**。

### `O0OOOO.O0000O0()[B` 请求体构造

等级：**CONFIRMED**。

- 通过 `ByteArrayOutputStream` 构造请求体。
- 初始写入两个 `0x00` 字节。
- 从共享 `Vector` 取字符串，使用 `UTF-8` 编码。
- 每条字符串以 `0x0A` 分隔；单次批量长度比较常量 `0x200`（512）字节。
- 批量完成后计算长度/计数并写回共享状态，随后由 `O00OOO()` 以 `application/octet-stream` POST。
- 不能仅凭该方法确定两个初始字节的字段含义、后续计数的端序或 payload 是否另有压缩/加密。

### HTTP 请求体变换（CFR 交叉验证）

等级：**CONFIRMED**。

对上述明文批次，CFR 还原出以下变换：

```text
checksum = (payloadLength - 2) XOR (OO00 + (int) O0O00O)
body[0] = checksum & 0xff
body[1] = checksum >> 8
previous = body[0]
for i = 2 .. body.length-1:
    body[i] = body[i] XOR previous
    previous = body[i]
```

`O0O00O` 在 `O00O000.<clinit>` 中确认为 `1L`；`OO00` 默认初始化为 `0`，当前所有可见赋值也为 `0`。因此初始静态路径的 `protocolSeed = 1`；codec 仍保留显式 seed 参数，以防授权运行样本证明会话期间发生变化。

`dasong-server/src/protocol/legacy-codec.ts` 已实现该变换的可逆编码/解码。

### Socket 长连接握手与帧

等级：**CONFIRMED**。

`O0OOOO.O00O00O()`：

```text
CONNECT <route-before-#>\n
0x80 0x5e ("xx" if user-agent length < 2, otherwise "rr") 0x80 "kawa" 0x0a
[user-agent 0x0a] [4-byte OO0OO prefix]
```

`O0OOOO.O0O00()` 数据帧：4 字节 `OO0OO` 前缀 + 两个长度字节 + UTF-8 行。之后使用
`O0OOOO = O0OOOO * 214013 + 2531011` 更新 LCG；从状态和 prefix[0] 得到 0–15 位旋转量，
对 payload length 做旋转写入长度字节，再从索引 6 开始做链式 XOR。

`legacy-socket-codec.ts` 已实现握手和出站帧编码；运行时 prefix/LCG 仍必须来自授权连接状态。

这说明主链路不是当前本地 JSON 协议可以直接兼容的文本 API；下一步应优先恢复 `Vector` 入队调用者和 `O0OOOO.OOOOO([B)` 响应解析器。

### `O0OOOO.OOOOO([B)V` 响应解析器

等级：**CONFIRMED**。

- 先按收到的 byte 数更新 `downtraffic` 统计。
- 输入按 byte 索引扫描，并调用 3 个自定义 byte/边界解析方法：`O00O0OO([B,I)I`、`O0OO00O([B,I)I`、`OOOOOO([B,I)I`。
- 将解析出的片段复制到新 byte array，优先用 `UTF-8` 构造 `String`，失败时回退到平台默认构造。
- 删除片段中的 `0x0A`，执行 `trim()`，再放入共享 `Vector`。
- 解析器存在多个特殊 byte 分支（包括 `0xEF`、`0xC0` 等比较常量）；这些分支的确切含义需要结合 3 个边界解析方法继续确认。
- 因此响应至少是“二进制帧中包含可拆分文本片段”的混合格式；不能把整个 HTTP response 当作单个 UTF-8 文本。

### 响应控制标记

等级：**STRONG**。

`O0OOOO.OOOOOO([B,I)I` 将相邻两个 byte 组合为 16-bit 值，并显式比较：

```text
0xFFFF
0xFFFE
0xFFFD
```

不同分支会把后续片段交给 `OOO00.OOO00(S,[B)` 或 `OOO00.O000OO(S,[B)`。这证明响应中存在至少三类控制/数据标记；具体标记含义尚未从调用上下文完全确认。

另外：

- `O0OOOO.O00O0OO([B,I)`：按长度切片并构造字符串，属于文本片段路径。
- `O0OOOO.O0OO00O([B,I)`：按长度切片后调用 `Image.createImage([B,I)`，属于图片资源路径。
- `O0OOOO.OOOOOO([B,I)`：负责控制标记和特殊片段分派。

因此主协议不是单纯文本协议，而是“控制标记 + 文本片段 + 图片/二进制片段”的混合响应流。

进一步从两个边界方法确认：文本和图片片段扫描到 `0x00` 终止，并在返回位置额外前进 2 字节。这强烈表明普通片段使用双零终止/分隔；但控制标记是否也统一遵循该分隔，仍需真实响应样本核对。

### `O00OO.OOOOO0(String)`

等级：**CONFIRMED**，但与主游戏登录链路的关系 **UNKNOWN**。

- 使用 `MessageConnection`/SMS 发送文本消息。
- URL 常量为 `http://list.92le.com/listdshx2/idxds2.jsp` 的联网检测/列表链路。

### `O0O0OOO.run()`

等级：**CONFIRMED**，功能为照片发送/网络附件，不等于主登录协议。

- POST 图片数据。
- 设置 `Content-Type`、`Content-Length`。
- 支持 `capture://video` 和 PNG 快照。

## 已确认的协议词汇

从 class 常量池观察到的响应/页面标签包括：

```text
<login> <logon> <log_suc> <id4login> <getua> <getua>0
<r>finish_getua <r>user <r>person <r>map <r>walk <r>fight
<r>endfight <r>npc <r>item <r>pets <r>peti <r>skill
<r>create <r>select <r>show <r>hide <r>wait <r>turn <r>step
<target> <postfield name= value= > END failure nolocat
CLIENTUA mobile= prompt= uptraffic downtraffic
```

这些词汇只能证明客户端存在对应解析分支，不能证明字段顺序、参数类型或服务端响应样例。

## 地图过渡命令

等级：**CONFIRMED**。

地图控制器把 `map move ...` 包装为：

```text
~map move <opaque-route> <zone> <destination>
```

其中 `zone` 和 `destination` 来自当前地图单元的高低字节字段；route 文本保持原样。`legacy-commands.ts` 只提取这两个数值，不推断服务器地图 ID 或坐标语义。

## 地图事件命令

等级：**CONFIRMED**。

客户端地图事件解析器识别 `t <event> <payload>`，并在自动寻路/事件触发时生成 `~t <event> <payload>`。已观察事件字母：

```text
c 角色/NPC 事件参数
n 名称/说明文本
d 删除或结束事件
m 消息追加
a 自动移动/触发后续移动
w 等待计时
p 玩家/角色文本追加
l 停止事件
t 头像/显示切换
r 原样转发后续文本
h 隐藏状态
```

业务字段和服务器权威含义仍保持 UNKNOWN；当前分类器只保留 event/payload。

## 战斗响应字段

等级：**CONFIRMED**。

客户端战斗解析器确认以下响应形状：

```text
<r>fight
<r>combat<id>
<r>select<targetType>,<opaqueTarget>
<r>step<id>
<r>lm<id>,<x>,<y>
<r>auto0|1
<r>endfight
```

`legacy-battle.ts` 已实现安全分类；伤害、技能、物品和角色属性仍不从字符串表面推断。

## 登录状态机

详见 `login-state-machine.md`。静态证据已经确认 `<logon` 使用 `0x1e` 分隔账号和密码，并在成功解析后入队 `<getua>0`；这只是客户端出站状态转换，不等于服务端认证成功。

## URL/路径证据

### 直接字符串

```text
http://10.0.0.172:80/
http://list.92le.com/listdshx2/idxds2.jsp
http://dl.92le.com/ad/fwdkd.jsp
http://hzw.92le.com/td/cexitds2.jsp?ver=
wp/register
wp/home
wp/login
```

### 代理/Host 行为

`X-Online-Host: <host>` 和 fallback `http://10.0.0.172:80/` 同时出现，说明这可能是旧 WAP/代理网络兼容策略。不能将 `10.0.0.172` 直接当作可用的公网服务端。

### CLIENTUA/WAP 探测

等级：**CONFIRMED**。

- `<postfield ...>` 标签会被解析为 `name=value` 拼接字符串。
- `CLIENTUA` 完成值按字节执行 `((byte ^ 0xff) + index) & 0xff`，再转大写十六进制。
- `wp/register`、`wp/home`、`wp/login` 分别选择 `_1`、`_2`、`_3`；其它页面选择 `_4`。
- `Location` 后续页面会被解析，`<ua>finish_0` / `<ua>finish_1` 写入 `ua_finish=yes`。

这些是客户端的 WAP/UA 探测协议，不代表账号认证已成功。

## 当前不能声称的内容

- **UNKNOWN**：原始登录请求的完整字段和签名。
- **UNKNOWN**：二进制 POST 的 magic、版本、长度字段、校验和、压缩/加密方式。
- **UNKNOWN**：`StreamConnection` 的确切 URL、握手和帧协议。
- **UNKNOWN**：服务器端角色、地图、战斗数据的权威格式。
- **UNKNOWN**：原服务器是否仍在线，以及任何真实账号/数据是否可用。

## 下一轮工作入口

1. 对 `O0OOOO.O00OOO()` 和 `O0O0OO.run()` 的字节码做带偏移的字段构造图。
2. 从所有调用者追踪传入 URL、path、请求体构造方法和响应解析方法。
3. 仅使用本地脱敏 fixture 做协议状态机测试。
4. 为已确认的 HTTP 头和响应标签增加“捕获但不伪造”的本地研究端点。
5. 只有得到重复的真实/授权响应样本后，才实现二进制兼容 codec。
