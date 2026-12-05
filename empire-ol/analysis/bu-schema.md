# bu（物品）字段手册 —— world.json 直接可写

> 证据：`ai.b(DataInputStream)` @ `decompiled/ai.java:2667`，`bu.w()` @ `bu.java:942`
> 编码实现：`server/src/protocol.js` 的 `inventorySegment()`
> 写法：**语义名优先，原名兜底**，两种都能用（`"id":513` 等价 `"l":513`）

## 槽位规则（先看这个）

`am.a(bu)` @ `am.java:39` 严格按 `bu.i` 放槽位：

| 槽位 | 区域 |
|---|---|
| `0 – 19` | 装备区（20 格） |
| `20 – 49` | 背包区（3 页 × 10 格） |
| `50 +` | 仓库区 |

物品的 `slot` 写错区，界面就看不到它。**背包物品必须 `slot >= 20`。**

## 5 个分支由 `type`（原名 `r`）决定

`bu.w()` @ bu.java:942：

| type | 分支 | 附加字段 |
|---|---|---|
| `28` | case5 叠加物 | 仅 `a` |
| `27` | case3 时效物 | +`U` +`L M N O`，无 `P` |
| `12–25`、`36` | case1 装备/武器 | +`L M N O`，无 `P` |
| `29–31`、`35` | case4 材料 | 仅 `D E F G a T U` |
| 其他（0-11、26、32-34…） | case2 普通 | +`P`，无 `L M N O` |

## 公共头（所有分支）

| 语义名 | 原名 | 类型 | 说明 |
|---|---|---|---|
| `id` | `l` | i16 | 物品 id。**对应 `ani/spr/{id}.png` 图标**，如 513/514 |
| `slot` | `i` | i16 | 槽位，见上表 |
| `name` | `m` | UTF | 名称 |
| `desc` | `q` | UTF | 描述 |
| `s` | `s` | u8 | 未知（默认 1） |
| `type` | `r` | u8 | 类型码，决定分支 |
| `p` | `p` | u8 | 未知（默认 1） |
| `B` | `B` | i32 | 未知 |
| `j` | `j` | u8 | 未知 |
| `A` | `A` | u8 | 未知 |
| `expire` | `k` | i16 | 有效期（分钟；-1=永久；type=27 时单位是天） |

## 属性对（case1/2/3 都有）

| 语义名 | 原名 | 类型 | 说明 |
|---|---|---|---|
| `attr1Id` | `D` | u8 | 主属性类型码（80=近战攻击，81=？） |
| `attr1Val` | `E` | i16 | 主属性值 |
| `attr2Id` | `F` | u8 | 副属性类型码 |
| `attr2Val` | `G` | i16 | 副属性值 |
| `attr3Id` | `H` | u8 | 第三属性（仅在 `bu.m()` 为真时生效） |
| `attr3Val` | `I` | i16 | |
| `attr4Id` | `J` | u8 | 第四属性 |
| `attr4Val` | `K` | i16 | |

`bu.b(byte)` @ bu.java:242 的属性加成逻辑：把 `by` 与上述 Id 比对，命中就累加对应 Val。
所以 **`attr1Id` 填 80 才能在 `bv.c(4)` 力量/攻击里体现**。

## case1/2/3 共享段

| 语义名 | 原名 | 类型 | 说明 |
|---|---|---|---|
| `count` | `n` | i32 | 堆叠数量 |
| `o` | `o` | u8 | 未知 |
| `reqLevel` | `t` | u8 | 使用/装备需求等级 |
| `u`–`z` | 同名 | i16×6 | 六项数值（用途未确认，原样透传） |
| `durability` | `b` | u8 | 当前耐久 |
| `durabilityMax` | `R` | u8 | 最大耐久 |
| `c` `d` | 同名 | u8×2 | 未知 |
| `e` | `e` | i16 | 未知 |
| `f` | `f` | i16 | **>0 时**额外读 `g`(u8) + `h`(UTF) |
| `g` `h` | 同名 | u8/UTF | 追加文本（如附魔名） |
| `enchantId` | `ag` | i16 | 附魔 id |
| `enchantValue` | `ah` | u8 | 附魔值 |
| `enchantExtra` | `ai` | i16 | 附魔附加 |

> ★ `f > 0` 是编码陷阱：`i16()` 返回 Buffer，不能直接比较大小。
> 12-05 踩过——服务端漏写 `g/h`，客户端按 `f>0` 去读导致越界。现已修为先取数值再写。

## 分支独有

| 分支 | 字段 |
|---|---|
| case5（type=28） | `a`（u8，数量） |
| case4（type=29-31/35） | `attr1Id/Val` `attr2Id/Val` `a` `T` `U` |
| case1 / case3（type=12-25/36/27） | `L`(u8) `M`(i16) `N`(i16) `O`(u8) |
| case2（其他） | `P`(i16) |
| case3 额外 | `U`(u8) 在 `attr2Val` 之后 |

## 示例（world.json 的 `maps[].inventory`）

```json
{
  "id": 513, "slot": 20, "name": "红宝石",
  "desc": "闪着红光的宝石，可镶嵌在武器上提升属性",
  "type": 0, "s": 1, "p": 1, "B": 1, "count": 1,
  "attr1Id": 80, "attr1Val": 5,
  "durability": 100, "durabilityMax": 100
}
```

装备（type=12，必须 `slot` 在 0-19）：

```json
{
  "id": 10090, "slot": 0, "name": "短剑", "desc": "新手短剑",
  "type": 12, "count": 1, "reqLevel": 1,
  "attr1Id": 80, "attr1Val": 8, "attr2Id": 81, "attr2Val": 2,
  "durability": 45, "durabilityMax": 60,
  "L": 0, "M": 10, "N": 12, "O": 1
}
```

## 已验证

7 个用例逐字节对照客户端读取顺序，全部「完全消费」：
case2 / case5 / case4 / case1 / case3 / case1+f>0 / case2+f>0。
测试固化在 `server/test/protocol.test.js`（62/62）。

## 仍未知

`o` `u`–`z` `c` `d` `e` `T` `U` `P` `B` `j` `A` `s` `p` 的语义**没有真实样本可推断**，
目前原样透传。填 0 不影响显示；要让它们生效，需要真实服务端发包对照。
