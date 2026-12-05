# Empire OL 协议命令表（从 decompiled/ai.java 提取）

请求格式：`r=<NN>&pid=<pid>...`，服务端地址常量在 `bi.class:46`（已 patch）。
响应统一信封：`[u8 head][i16 status][payload]`，status<0 时 payload=UTF 错误消息。
证据：`ai.java:4129` `e(byte[])`、`ai.java:1704` `a(byte[],Vector)`、`ai.java:2262` `e(byte[],Vector)`。

## 登录 / 会话

| r | 方法 | 请求参数 | 说明 |
|---|---|---|---|
| 12 | `ai.Q()` | `pid,map,d,t,msg,b` | 心跳/状态同步（每 10s，`:5966`） |
| 54 | `ai.c(String)` | `uid,pwd,zone,cp,rop,s,v,scc` | zone 登录 |
| 60 | `ai.v()` | `un,pwd,cp,rop,v,lan,scc,hs` | **用户名密码登录** |
| 65 | `ai.w()` | `uid,pid,pwd,v,hs,b,cp,lan,scc,ke` | **主登录**（带 device key） |
| 66 | `ai.a(s,s2,s3)` | `un,pwd,cp,asno,rop,mob,v,lan,scc,hs` | 手机登录 |
| 67 | `ai.a(...)` | `v,lan,scc,hs,cp,rop,d` | 上报数据 |
| 63 | `ai.x()` | `uid,un,cn,cp,d` | 角色创建/改名 |
| 64 | `ai.a(...)` | `lan,pid,key,un,pwd` | 会话校验 |
| 68 | `ai.a(...)` | `op,pid,key,asno,un,oun,pwd,opwd,cn,acode` | 账号操作 |

## 地图 / 移动 / NPC（核心）

| r | 方法 | 参数 | 说明 |
|---|---|---|---|
| 13 | `ai.b(...)` | `pid,pwd,b,map,t,d,i,spx,fra` | **地图数据请求**（行走/进入） |
| 15 | `ai.b()` | `pid,d,map,t,up,a,b` | 地图动作 |
| 18 | `ai.R()` | `pid,d,t` | 状态广播 |
| 21 | `ai.a(...)` | `pid,att,msg` | 攻击指令 |
| 30 | `ai.a(...)` | `bid,pid,rnd,p,msg` | 战斗动作 |
| 36 | `ai.a(...)` | `bid,pid,rnd,msg` | 战斗动作 |
| 35 | `ai.b()` | `pid,tid,map,t,b,d,msg` | NPC 交互 |
| 90 | `ai.o(int)` | `pid,map,type` | 地图切换 |
| 97 | `ai.c()` | `pid,map,shop,b` | 商店 |
| 98 | `ai.u()` | `pid,map,shop` | 商店 |
| 43 | `ai.e()` | `pid,petid,tid` | 宠物战斗 |
| 44 | `ai.b()` | `pid,pet1,pet2,type` | 宠物合成 |

## 背包 / 装备 / 技能

| r | 参数 | 说明 |
|---|---|---|
| 20 | `pid,page,psize,id,type` | 物品列表 |
| 22 | `pid,op,id` | 物品操作 |
| 23 | `pid,page,psize,type,stype,value` | 物品查询 |
| 24 | `pid,type,bookid` | 图鉴 |
| 25/26 | `pid` | 列表 |
| 27 | `pid,type,wmap,warDate` | 战报 |
| 28 | `pid,type,pwd` | 分类查询 |
| 40 | `pid,type,sort,page,psize,f` | 装备列表 |
| 42 | `pid,store` | 仓库 |
| 55 | `pid,type,sort,page,psize,f` | 技能列表 |
| 77 | `pid,sl` | 技能学习 |
| 80 | `pid,shop,type` | 商店购买 |
| 81 | `pid,item` | 道具使用 |
| 87 | `pid` | 属性 |
| 91 | `pid,aid,op` | 技能操作 |
| 92 | `pid,sl,type` | 技能 |
| 93 | `pid,type,value,page` | 技能查询 |
| 94 | `pid,op,mid` | 技能操作 |
| 95 | `pid,type,itemid,page` | 物品 |
| 96 | `pid,hid,type` | 宝石 |

## 社交 / 竞技 / 排行

| r | 参数 | 说明 |
|---|---|---|
| 41 | `pid` | 好友 |
| 45 | `pid,type,sort,page,psize` | 好友列表 |
| 46 | `pid,sid,type` | 好友操作 |
| 47 | `pid` | 公会 |
| 48 | `pid,match` | 匹配 |
| 49 | `pid` | 竞技场 |
| 50 | `type,mapid,pid,page` | 地图排名 |
| 51 | `type,pid` | 排行 |
| 52 | `pid` | 消息 |
| 56 | `pid` | 邮件 |
| 58 | `lan,v,uid` | 账号 |
| **59** | `v,lan,scc,hs` | **网络配置/区服表**（启动必发，`ai.o()` 解析，见 client-flow.md） |
| 69 | `pid` | 公告 |
| 76 | `pid` | 活动 |
| 83 | `type,cid,pid` | 聊天 |
| 84 | `pid,cid,page,type` | 聊天 |
| 85 | `page,cid,pid,rank,level` | 排行榜 |
| 89 | `pid,war` | 战斗结果 |
| 105 | `pid,type,pos,tid` | 商城 |
| 107 | `pid,type,page,psize` | 商城 |
| 108 | - | 其他 |

## 初始化（关键）

服务端首次响应必须是**字符串表**（`ai.e(byte[])` 解析），否则 `av.d(n)` 查不到文字，UI 全空：

```
[u8 head][i16 count][ (u8 index)[u16 byteLen][UTF bytes] × count ]
```

`bs[index] = 类型码`，`br[index] = 字符串`。`ai.java:4141` 把 nArray 存进 `bs`，stringArray 存进 `br`。
已从 `update.txt` 和 APK 的 `all_strings_v2.txt` 拿到大量字符串，可用来填充这张表。
