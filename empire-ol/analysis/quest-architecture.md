# 任务架构（逆向实证 12-03）

> 证据：decompiled/ai.java, bi.java, az.java。
> **诚实结论：这个客户端没有独立的"任务系统"类。任务由 NPC 对话脚本 + 少量列表命令驱动。**

## 1. 为什么找不到 Task/Quest 类

全库 100 个反编译类里没有 `Task`/`Quest`/`Mission` 类。
唯一的 "Mission" 字样是 `az.java:475` 的调试字符串：
```java
String cfr_ignored_0 = "Mission.SetWorldSub()" + this.toString();
```
那是反编译器的占位注释，**不是真的任务 API**。

## 2. 任务的真实载体：NPC 对话脚本

`az`（NPC 实体）里有任务状态字段：
```
af = -1, ag = -1     @ az.java:70-71
public final boolean b() { return af > 0 && ag > 0; }   @ az.java:469
```

`az.c()` @ az.java:472-478：
```java
if (ar != -1 && as != -1) {
    ai.a((int)a, ar, as, at, au);   // 触发场景动作
    return;
}
ai.aa();                            // 清空任务状态
```

对话选项里 `ar/as/at/au` 是脚本参数（目标坐标/动作 id），
任务"接取/完成"由服务端下发的对话数据 + 客户端文本解析驱动。

## 3. 任务相关的协议命令

| r | 构造 | 实际用途 | 证据 |
|---|---|---|---|
| 107 | `r=107&pid=&type=&page=&psize=10` | 列表查询（任务/邮件/排行待确认） | ai.java:1589 |
| 105 | `r=105&pid=&type=&pos=&tid=` | 单项操作（配合 107） | ai.java:1595 |
| 45 | `r=45&pid=&type=&sort=&page=&psize=20` | **雇佣兵列表**（type 1=已雇 2/3/4=可雇/回收） | ai.java:2167, bi.java:7843 |
| 46 | `r=46&pid=&sid=&type=` | **雇佣兵雇佣/解雇** | ai.java:2184, bi.java:7880 |
| 47 | `r=47&pid=` | **竞技场列表** | ai.java:2151, bi.java:8052 |
| 50 | `r=50&type=&mapid=&pid=&page=` | 地图相关列表 | ai.java:2161 |

**重要修正**：r=45/46/47 曾被误认为任务命令，实际是雇佣兵/竞技场。
回应文本实证：`"You do not hire any mercenaries"`（bi.java:7852）、
`"There are currently no contest"`（bi.java:8059）。

## 4. 任务提示文本（硬编码在 class 常量池）

ai.java:7689 有任务完成提示：
```
"Congratulations, have completed the task! Now use / cff0000 / i send stone
 / c, back to the mission NPC around it."
```
说明任务流程是：**完成任务 → 获得传送石 → 回 NPC 交付**。
这类文本在 class 常量池，不在资源文件（同 MANIFEST §12 的开场英文问题）。

## 5. 服务端现状与逆向缺口

| 项 | 状态 |
|---|---|
| r=45/46/47（雇佣兵/竞技场） | ❌ 未实现，走 fallback 空响应 |
| r=107/105 | ❌ 未实现 |
| NPC 对话数据 | ⚠ r=13 bit3 只给了最小 NPC（商人），无对话脚本 |
| 任务状态字段（az.af/ag） | ❌ 无来源 |

## 6. 下一步建议

如果要实现任务，正确路线不是找 Task 类，而是：
1. 抓真实服务端一次任务流程的请求/响应（需要连接原版服务器）
2. 或反编译 `ai.ae()` / `ai.a(int,int,int,int,int)` 的对话触发链
3. 任务数据结构大概率在 `r=13` 的某个段或 NPC 对话响应里

在没有真实样本的情况下无法凭空还原任务字段——**这是需要外部数据的缺口，不是逆向遗漏**。
