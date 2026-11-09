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
