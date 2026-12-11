#!/usr/bin/env bash
# 用 ASM CheckClassAdapter 对 JAR 里所有 class 做 JVM verifier 级校验。
# 比 javap 严格：会做数据流分析，能发现栈类型不匹配、局部变量未初始化等字节码错误。
#
# 用法: bash tools/verify-class.sh [jar路径]
# 依赖: 首次运行会自动下载 asm / asm-util / asm-tree / asm-analysis
set -euo pipefail

cd "$(dirname "$0")/.."
JAR="${1:-/Users/huangqinchao/work/project/xiaochao-bawang/games/jar/emberwild-local.jar}"
CACHE="${TMPDIR:-/tmp}/empire-asm"
VER=9.6
mkdir -p "$CACHE"

download() {
  local name="$1"
  [ -f "$CACHE/$name.jar" ] && return 0
  echo "下载 $name ..."
  curl -sSL -m 90 -o "$CACHE/$name.jar" \
    "https://repo1.maven.org/maven2/org/ow2/asm/$name/$VER/$name-$VER.jar"
}

download asm
download asm-util
download asm-tree
download asm-analysis

CP="$CACHE/asm.jar:$CACHE/asm-util.jar:$CACHE/asm-tree.jar:$CACHE/asm-analysis.jar"
JAVA_HOME_DIR="${JAVA_HOME:-$(/usr/libexec/java_home 2>/dev/null || echo /opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home)}"
J="$JAVA_HOME_DIR/bin"

# 编译校验器（缓存）
if [ ! -f "$CACHE/Check.class" ] || [ "$CACHE/Check.java" -nt "$CACHE/Check.class" ]; then
  cat > "$CACHE/Check.java" <<'JAVA'
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.util.CheckClassAdapter;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.file.*;
import java.util.*;

public class Check {
  public static void main(String[] a) throws Exception {
    Path root = Paths.get(a[0]);
    int ok = 0, bad = 0;
    List<String> errs = new ArrayList<>();
    List<Path> files = new ArrayList<>();
    Files.walk(root).filter(p -> p.toString().endsWith(".class")).forEach(files::add);
    for (Path f : files) {
      byte[] b = Files.readAllBytes(f);
      try {
        CheckClassAdapter.verify(new ClassReader(b), false, new PrintWriter(new StringWriter()));
        ok++;
      } catch (Throwable t) {
        bad++;
        errs.add(f.getFileName() + ": " + t.getClass().getSimpleName() + " " + String.valueOf(t.getMessage()).split("\n")[0]);
      }
    }
    System.out.println("ASM verifier 校验: 通过 " + ok + ", 失败 " + bad + " (共 " + files.size() + ")");
    errs.stream().limit(10).forEach(e -> System.out.println("  x " + e));
    if (bad > 0) System.exit(1);
  }
}
JAVA
  "$J/javac" -cp "$CP" -d "$CACHE" "$CACHE/Check.java"
fi

EXTRACT="$(mktemp -d)"
trap 'rm -rf "$EXTRACT"' EXIT
unzip -q "$JAR" -d "$EXTRACT"
"$J/java" -cp "$CP:$CACHE" Check "$EXTRACT"
