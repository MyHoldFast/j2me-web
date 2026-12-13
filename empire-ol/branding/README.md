# 品牌配置与替换资源

本项目是对原 J2ME 游戏协议的独立重制。**所有面向用户的产品名、Logo、商标、版权文案、客户端标题图和 MIDlet 元信息都集中在这里**，不再散落在服务端 / 创作台 / JAR 补丁脚本中。

> 法务提示：原作的商标、美术、文案仍归其权利方所有。仓库里的 `jar/`、`apk/`、`analysis/` 仅作为兼容性研究和历史证据保留；交付给玩家的产物使用本目录定义的原创品牌。

## 1. 当前品牌

| 字段 | 值 |
|---|---|
| 中文名 | 烬野 |
| 英文名 | Emberwild |
| 全称 | 烬野纪元 / Emberwild Chronicles |
| 创作台 | 烬野创作台 / Emberwild Studio |
| 标语 | 在灰烬之上，重燃远征 |
| 主色 | `#f0703a`（余烬橙） |
| 辅色 | `#f6c453`（余烬金） |
| 版权 | ©2026 烬野工坊 |

视觉母题是「六边形余烬符文 + 火焰」。所有图形都是本项目原创 SVG，不包含原作角色或 Logo。

## 2. 文件结构

```
branding/
├── branding.json        # 唯一事实来源（名称/法务/主题/资源/迁移规则）
├── schema.json          # JSON Schema，编辑器可校验
├── render-assets.mjs    # SVG → PNG（无头 Chrome，按精确尺寸截图）
└── assets/
    ├── logo-mark.svg                # 品牌符号（透明）
    ├── logo-wordmark.svg            # 横版组合标（透明）
    ├── favicon.svg                  # 站点图标
    ├── title-screen.svg/.png        # J2ME 标题画面 240×320（不透明）
    ├── client-icon.svg/.png         # MIDlet 图标 48×48（不透明）
    ├── client-logo.svg/.png         # 竖版客户端 Logo 79×112（透明）
    ├── client-wordmark.svg/.png     # 横版客户端 Logo 120×63（透明）
    ├── background.svg/.png          # 客户端 /BG.png 130×130（替换 Handler's Mod 水印）
    ├── logo-mark-512.png            # 应用商店/文档用大图
    └── logo-wordmark-720.png        # 文档/横幅用大图
```

改完 SVG 后重新渲染：

```bash
node branding/render-assets.mjs
# 或指定浏览器
CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node branding/render-assets.mjs
```

## 3. 换品牌要改哪里

只改 `branding/branding.json` 即可，不需要动代码：

- `product.*`：产品名、英文名、标语、默认地图名、服务器显示名、官网/客服邮箱
- `studio.*`：创作台名称与描述
- `legal.*`：版权行、公司名、免责声明
- `theme.*`：余烬橙/金/深色底等主题色（前端用 CSS 变量即时应用；Ant Design 组件的主题色在构建时读取同一份默认值）
- `assets.*`：品牌资源路径（相对仓库根目录）
- `client.*`：JAR 的 `MIDlet-Name` / `MIDlet-Vendor` / `MIDlet-Description`
- `legacy.replacements`：把原作残留文案（`lakoo`、`Empire`、`©2009 拉阔游戏` 等）替换成当前品牌的规则，按数组顺序执行

常用字段还可以用环境变量临时覆盖（部署时很方便）：

```bash
BRAND_PRODUCT_NAME="我的游戏" \
BRAND_PRODUCT_NAME_EN="My Game" \
BRAND_STUDIO_NAME="我的创作台" \
BRAND_COPYRIGHT="©2027 我的工作室" \
node server/src/index.js
```

完整环境变量见 `server/src/branding.js` 的 `ENV_OVERRIDES`。也可以用 `BRAND_CONFIG=/path/to/branding.json` 指向另一份完整配置。

## 4. 各端如何使用

### 游戏服务端

`server/src/branding.js` 启动时加载配置：

- `world.js` / `protocol.js` 的默认地图名
- `handlers.js` 的服务器列表显示名、t4/t5 文案出口层替换
- `index.js` 启动日志
- `jar-service.js` 生成客户端 JAR 时调用 `tools/apply-branding.mjs`

### 创作台

- 后端 `GET /studio/api/branding` 返回公开字段与资源 URL
- 前端侧边栏 Logo、产品名、浏览器标题、favicon、主题色都由该接口驱动
- 资源通过 `/studio/branding/*` 静态托管

### 客户端 JAR

`tools/apply-branding.mjs` 在 `localize` 之后、URL patch 之前执行，替换：

1. `META-INF/MANIFEST.MF`：MIDlet 名称/厂商/描述；删除原厂付费与推广地址
2. `t1/t2/t4/t5` 文案表：逐条应用 `legacy.replacements`
3. class 常量池：UI 文案中的 `Empire` / `lakoo` / `©2009` / 旧支付域名 / `lkt/bbs`
4. 图片：`title/title.png`、`icon.png`、`logo/0.png`、`logo/1.png`、`BG.png`

> **站点部署也必须走这条流水线。** `tools/e2e.sh` 在 patch 前强制执行
> `apply-branding.mjs`；曾经漏掉这一步，导致 `games/jar/帝国OL-local-*.jar`
> 仍是 `lakoo.cn` / “Powered by Lakoo” 的原始包。

单独运行：

```bash
node tools/apply-branding.mjs build/empire-zh-local.jar /tmp/emberwild.jar
```

输出前会做**品牌残留检查**：`lakoo`、`拉阔`、`Empire`、`帝国`、`©2009`、`©2011`、
`Pinoyden`、`HUI 2.02`、`More Handler App`、`dzebb`、`mzoneph`、`ykhandler`、
`211.147.250.193`、`gmp.i139.cn`、`lkt/bbs` 任一命中都会报错并拒绝产出 JAR。

## 5. 新增一条替换规则

例如发现新的原作文案「Lakoo Games」：

```json
{ "find": "Lakoo Games", "replace": "烬野工坊" }
```

规则是**纯字符串替换、区分大小写**，按数组顺序执行。长词放前面（`lakoo.cn` 必须放在 `lakoo` 前），避免把域名拆坏。

## 6. 校验

```bash
cd server && npm test            # 含 branding.test.js：配置/覆盖/迁移/资源尺寸
cd studio && npm test            # 含创作台 branding API 视图
```

`server/test/branding.test.js` 会检查五个客户端 PNG（含 `BG.png` 130×130）的尺寸是否与 JAR 槽位一致，
并验证 `MIDlet-Name` 不再包含 `HandlerUI`、旧支付/渠道域名会被替换。改图后如果尺寸不对会直接失败。

站点交付前建议再跑一次：

```bash
EMPIRE_SERVER_PORT=18790 bash tools/e2e.sh host.docker.internal
# 解包 games/jar/emberwild-local-*.jar，确认 MANIFEST 是 Emberwild、无 lakoo 残留
```

## 7. 有意保留的内部标识

以下名称不会展示给玩家，保留是为了不破坏现有脚本/部署，不属于产品品牌：

- `EMPIRE_*` 环境变量与 `empire-ol/` 目录名
- `@empire/studio-*` workspace 包名
- 协议文档里对原作 `Empire Online` / `lakoo` 的历史引用（用于说明兼容目标和证据来源）
- `jar/`、`apk/`、`analysis/` 里的逆向研究素材

如果要做一次彻底的技术重命名，建议单独开 PR 用 `codemod` 处理，避免和品牌交付混在一起。
