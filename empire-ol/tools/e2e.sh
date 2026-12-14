#!/usr/bin/env bash
# 一键准备：patch JAR → 部署到站点 → 校验服务端响应 → 打印操作指引
# 用法: bash tools/e2e.sh [host]
#   host 默认 host.docker.internal（站点跑在 Docker 容器里）
set -euo pipefail

# ── 从 .env / .env.local 加载配置（用绝对路径，避免 cd 之后 dirname 失效）──
_SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
_EMPIRE_ROOT="$(cd "$_SCRIPT_DIR/.." && pwd)"
for _f in "$_EMPIRE_ROOT/.env.local" "$_EMPIRE_ROOT/.env"; do
  [ -f "$_f" ] || continue
  while IFS= read -r _line || [ -n "$_line" ]; do
    case "$_line" in ''|'#'*) continue;; esac
    _k="${_line%%=*}"; _v="${_line#*=}"
    _k="$(echo "$_k" | tr -d '[:space:]')"
    [ -z "$_k" ] && continue
    eval "_cur=\${$_k:-}"
    [ -n "$_cur" ] && continue
    export "$_k=$_v"
  done < "$_f"
done
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
HOST="${1:-host.docker.internal}"
PORT="${EMPIRE_SERVER_PORT:-18790}"
BRAND_ID="$(node -e "process.stdout.write(require('./branding/branding.json').id)" 2>/dev/null || echo emberwild)"
BRAND_MIDLET="$(node -e "process.stdout.write(require('./branding/branding.json').client.midletName)" 2>/dev/null || echo EmberwildHandlerUI)"
SITE_JAR_DIR="/Users/huangqinchao/work/project/xiaochao-bawang/games/jar"
# 优先用汉化版 JAR（/t4 /t5 字符串表已是中文，见 build/empire-zh-local.jar）。
# 早期这里用的是 Downloads 的英文版，t4/t5 是英文 → 主菜单/战斗菜单会显示英文。
if [ -f "$ROOT/build/empire-zh-local.jar" ]; then
  SRC_JAR="$ROOT/build/empire-zh-local.jar"
  HAS_AV_STATIC=1
else
  SRC_JAR="/Users/huangqinchao/Downloads/empireonli_fzakjph5.jar"
  HAS_AV_STATIC=0
fi
OUT_JAR=""   # 实际路径在 patch 后按内容哈希生成

echo "=== 1. 检查服务端 ==="
if ! lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "服务端未运行，请先执行："
  echo "  cd $ROOT/server && EMPIRE_BIND_HOST=0.0.0.0 EMPIRE_SERVER_PORT=$PORT \\"
  echo "    EMPIRE_CAPTURE_DIR=/tmp/empire-capture node src/index.js"
  exit 1
fi
echo "服务端在 :$PORT 监听 ✓"

echo
echo "=== 2. 品牌替换（logo/标题/图标/manifest/文案） ==="
# ★ 站点 JAR 必须走品牌流水线；否则 MANIFEST 仍是 lakoo.cn、title/logo
#   还是原作品牌（侵权）。服务端 /empire.jar 已经走这条，手动 e2e 也不能漏。
TMP_BRAND="$(mktemp -t empire-brand).jar"
node tools/apply-branding.mjs "$SRC_JAR" "$TMP_BRAND"
SRC_JAR="$TMP_BRAND"

echo
echo "=== 3. patch JAR（URL + 区服表） ==="
TMP1="$(mktemp -t empire-s1).jar"
EMPIRE_SERVER_HOST="$HOST" EMPIRE_SERVER_PORT="$PORT" \
  node tools/patch-jar.mjs "$SRC_JAR" "$TMP1"
if [ "$HAS_AV_STATIC" = "1" ]; then
  # 汉化版构建里 av.class 的 <clinit> 已经预置了区服表（Local + 地址），
  # 再跑 patch-av-static 会找不到 aconst_null 锚点，直接跳过。
  echo "汉化版 JAR 已内置区服表，跳过 patch-av-static"
  TMP2="$TMP1"
else
  TMP2="$(mktemp -t empire-s2).jar"
  node tools/patch-av-static.mjs "$TMP1" "$TMP2" "$HOST" "$PORT"
  rm -f "$TMP1"
fi

# 3) 客户端硬编码英文 UI 文案 → 中文（登录/注册、开场白、提示等）
TMP3="$(mktemp -t empire-s3).jar"
node tools/patch-i18n.mjs "$TMP2" "$TMP3"
TMP2="$TMP3"

# 3.5) 移动队列非空时立刻发 r=12（否则服务端最多晚 10 秒才知道玩家走到哪，
#      碰撞开战会在玩家已经走开后按“路径”误触发）
TMP4="$(mktemp -t empire-s4).jar"
node tools/patch-auto-send.mjs "$TMP2" "$TMP4"
TMP2="$TMP4"

# 3.55) 注入农场建筑贴图 /building/9701-9704（.spr/.fr/.png）。
#       客户端场景物件的 ar 回退路径只认 JAR 资源。
TMP5="$(mktemp -t empire-art).jar"
node tools/inject-art.mjs "$TMP2" "$TMP5"
rm -f "$TMP2"
TMP2="$TMP5"

# 3.6) 不再打 patch-npc-visible。
#      怪物战斗后消失是原作逻辑（ba.e() → K=1000 帧，约 50s 重生）；
#      NPC 通过 world.json 里 b=0 避开 e()，无需修改客户端字节码。

# 站点 sw.js 是 cache-first（只有 .json / navigate 走网络），
# .jar 一旦被缓存就永远用旧的。所以用内容哈希做文件名，换名 ⟹ 换 URL ⟹ 必然重新下载。
HASH="$(shasum -a 256 "$TMP2" | cut -c1-8)"
OUT_JAR="$SITE_JAR_DIR/${BRAND_ID}-local-$HASH.jar"
cp "$TMP2" "$OUT_JAR"
rm -f "$TMP2" "$TMP_BRAND"
# 清掉同系列的旧版本，避免 /__jars 里堆一长串
find "$SITE_JAR_DIR" -maxdepth 1 -name "${BRAND_ID}-local*.jar" ! -name "${BRAND_ID}-local-$HASH.jar" -delete 2>/dev/null || true
# 旧品牌文件名（帝国OL-local-*.jar）也必须清掉，否则库里还能选到未替换品牌/旧端口的包。
find "$SITE_JAR_DIR" -maxdepth 1 -name '帝国OL-local*.jar' -delete 2>/dev/null || true
echo "部署: $(basename "$OUT_JAR")  (sha256:$HASH)"

echo
echo "=== 3. 校验响应字节（用客户端解析逻辑） ==="
node tools/verify-response.mjs

echo
echo "=== 3b. 校验 patch 后 class 字节码（JVM verifier 级） ==="
bash tools/verify-class.sh "$OUT_JAR"

echo
echo "=== 4. 站点索引检查 ==="
if curl -sS -m 5 "http://127.0.0.1:8080/__jars" 2>/dev/null | grep -q "${BRAND_ID}-local-"; then
  echo "站点已索引 patched JAR ✓"
else
  echo "⚠ 站点未索引到 JAR，检查 $SITE_JAR_DIR 和容器挂载"
fi

echo
echo "=== 操作指引 ==="
cat <<EOF
1. 浏览器打开 http://127.0.0.1:8080/#/library/j2me
2. 找到 ${BRAND_MIDLET}（文件名带哈希，如 ${BRAND_ID}-local-<hash>.jar），点启动
3. 过 HandlerUI 配置页（J2ME iframe 内控制台）：
     const C = window.__XIAOCHAO_INPUT_CONTROLLER__;
     C.press('u','choice'); C.release('u','choice');
4. 标题画面「Press any key to enter」→ 按一次 ok 进入登录主菜单：
     C.press('u','ok'); C.release('u','ok');
5. 主菜单默认选中第 3 项「快速注册」（index 2），要选「Game Login」按 up 一次：
     C.press('u','up'); C.release('u','up');
     C.press('u','ok'); C.release('u','ok');
   （菜单项：0=Visitors demo 1=Game Login 2=快速注册 3=Later 4=Community 5=Help 6=Performance set 7=Exit）
6. 输入任意账号密码（服务端不校验），登录
7. 实时看抓包：
     tail -f /tmp/empire-capture/requests.jsonl

判断标准：
- 抓包出现 r=60 / r=65 → 客户端连上本地服务端 ✓（核心目标）
- 出现 r=13 → 已进地图，服务端返回 flags=10（玩家+NPC）
- 出现 r=12 周期性请求 → 心跳正常
- 报「Choose the wrong area」→ av.d/av.e 补丁没生效，检查 JAR
- 长时间无请求 → 卡在菜单，用方向键确认选中项
EOF
