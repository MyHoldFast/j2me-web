#!/usr/bin/env python3
"""从 APK 反编译产物生成 server/src/powers.js。

用法：
  python3 tools/gen-powers.py <反编译目录>            # 目录里含 sources/com/fooapp/...
  python3 tools/gen-powers.py <w.java> <d.java>       # 直接指定两个枚举文件

来源（助手 APK，包名 com.fooapp.empire.helper）：
  b/c/w.java  = GamePowerType.java     词条 id（装备/技能加成类型）
  b/c/d.java  = GameAttributeType.java 运行时属性 id（战斗公式输入）

为什么不手写：这两个枚举一共 171 条，手抄必错，而且以后换版本要能一键重生。
"""
import re
import sys
from pathlib import Path

HEADER = """// ⚠ 自动生成，勿手改。生成器：empire-ol/tools/gen-powers.py
// 源：APK 反编译 com.fooapp.empire.helper.b.c.w  (GamePowerType.java)
//     APK 反编译 com.fooapp.empire.helper.b.c.d  (GameAttributeType.java)
//
// 两套 id 空间不要混用：
//   POWER  装备/技能词条（+力量、+武器伤害%、技能攻击力…），写在 bu 的 attr1/attr2 里
//   ATTR   运行时属性（生命/攻击/命中/闪避/暴击/韧性…），战斗公式的输入
"""


def parse(path):
    """解析 java enum 的 `f408(0, "力量"),` 形式，丢掉没有名字的占位项。"""
    text = Path(path).read_text(encoding="utf-8")
    pat = re.compile(
        r"^\s+(\w+)\((\d+),\s*(?:\"([^\"]*)\"|BuildConfig\.FLAVOR|com\.fooapp[^)]*)\),?\s*$",
        re.M,
    )
    out = []
    for m in pat.finditer(text):
        label = (m.group(3) or "").strip()
        if label:
            out.append((int(m.group(2)), label, m.group(1)))
    return sorted(out)


def emit(powers, attrs):
    L = [HEADER, "/** 装备/技能词条 id → 名称（GamePowerType） */", "export const POWER = {"]
    L += [f"  {v}: '{k}'," for v, k, _ in powers]
    L += ["};", "", "/** 运行时属性 id → 名称（GameAttributeType） */", "export const ATTR = {"]
    L += [f"  {v}: '{k}'," for v, k, _ in attrs]
    L += [
        "};",
        "",
        "/** 反查：名称 → power id */",
        "export const powerId = (name) => {",
        "  for (const [id, key] of Object.entries(POWER)) if (key === name) return Number(id);",
        "  return null;",
        "};",
        "",
        "/** 反查：名称 → attr id */",
        "export const attrId = (name) => {",
        "  for (const [id, key] of Object.entries(ATTR)) if (key === name) return Number(id);",
        "  return null;",
        "};",
        "",
        "/** 公式里用到的固定 id（证据：GameBattle.a(d,...) 各 case 分支） */",
        "export const ID = {",
        "  HP: 0, MP: 1, MAX_HP: 2, MAX_MP: 3, LEVEL: 10, EXP: 11,",
        "  ATTACK: 23, DEFENCE: 24, RAGE: 33, ARMOR: 41, SPEED: 48,",
        "  MELEE_ATK: 49, RANGED_ATK: 50, MAGIC_ATK: 51,",
        "  MELEE_DEF: 52, RANGED_DEF: 53, MAGIC_DEF: 54,",
        "  DODGE: 55, HIT: 56, CRIT: 57, ELEM_RESIST: 58, CURSE_RESIST: 59,",
        "  DAMAGE: 60, MELEE_DMG: 63, RANGED_DMG: 64, MAGIC_DMG: 65,",
        "  MELEE_RESIST: 66, RANGED_RESIST: 67, MELEE_AP: 68, RANGED_AP: 69,",
        "  MELEE_HIT: 70, RANGED_HIT: 71, ELEM_HIT: 72, CURSE_HIT: 73,",
        "  WPN_MIN: 75, WPN_MAX: 76, WPN_TYPE: 77,",
        "  REVIVE: 91, FORCE_HIT: 115, CRIT_DMG: 116, LIFE_STEAL: 117,",
        "  ABNORMAL_HIT: 119, RESILIENCE: 123, ARMOR_PEN: 124, MAGIC_PEN: 125, REFLECT: 251,",
        "};",
        "",
        "/** 技能词条 id（对应 GameSkill.getDamage/getHitrate） */",
        "export const SKILL_POWER = { SKILL_ATK: 60, SKILL_HIT: 61, REVIVE_IN_BATTLE: 64 };",
        "",
    ]
    return "\n".join(L)


def main(argv):
    if len(argv) == 3:
        w_path, d_path = argv[1], argv[2]
    elif len(argv) == 2:
        base = Path(argv[1])
        cands = list(base.glob("**/com/fooapp/empire/helper/b/c/w.java"))
        if not cands:
            sys.exit("找不到 w.java，请检查反编译目录")
        w_path = cands[0]
        d_path = cands[0].with_name("d.java")
    else:
        sys.exit(__doc__)
    powers, attrs = parse(w_path), parse(d_path)
    out = Path(__file__).resolve().parent.parent / "server/src/powers.js"
    out.write_text(emit(powers, attrs), encoding="utf-8")
    print(f"POWER {len(powers)} 条, ATTR {len(attrs)} 条 -> {out}")


if __name__ == "__main__":
    main(sys.argv)
