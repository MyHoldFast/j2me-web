# NPC 实体结构（az）

证据：`decompiled/az.java:188` `az.a(DataInputStream, boolean bl)`

地图 flags bit 3（值 8）读 NPC 列表：
```java
u8 count;
for (i=0; i<count; i++) { az2.a(dis, true); }
// 塞进 az.aj[10]，最多 10 个
```

`az.a(dis, true)` 实际读取的字段序列（跳过所有 `if (!bl)` 块，共 31 项）：

```
i16 a
UTF b        // name
UTF c
i32 p
UTF q
u8 r
u8 s
i32 t
UTF u
u8 v
u8 w
i32 x
UTF y
u8 z
u8 A
i16 V
UTF W
UTF X
u8 Y
u8 Z
i16 aa
UTF ab
u8 ac
u8 ad
boolean ae
i32 af
i32 ag
i32 ar
i32 as
i32 at
i32 au
```

`if (!bl)` 块内的字段（d,e,f,g,h,i,j,k,l,m,n,o, B,al,C,D,am,E,F,an,G,H,ao,I,J,K,L,M,N,O,P,Q,R,S,T,U, ap,aq,ah,ai）在 bl=true 时**不读**。

出现顺序以 `az.java:188-280` 源码为准，上面已逐行核对。

## 实现建议

1. 先用 `count=0`（空 NPC 列表），客户端不崩，地图能进
2. 需要真实 NPC 时，从 APK 的 `GameNPC` 图鉴数据取 id/name/modelID
3. 外观资源：`/ani/spr/npc_XXXX.spr` 格式（bi.class 常量池有 `npc_9013.spr` 等）
