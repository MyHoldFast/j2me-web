# 登录状态机静态证据

## 已确认客户端转换

```text
用户输入账号/密码
  ↓
<logon><usr>0x1e<pwd>
  ↓
保存字段 usr / pwd
  ↓
入队 <getua>0
  ↓
等待响应标签
```

`O000OOO.O0OO0(String)` 对 `<logon` 开头的字符串执行以下操作：

1. 找到 `0x1e` 分隔符。
2. `substring(6, separator)` 作为账号。
3. `substring(separator + 1)` 作为密码。
4. 写入本地 `usr` / `pwd` 配置。
5. 向共享网络 Vector 加入 `<getua>0`。

## 已确认响应标签

客户端存在以下分支/标签：

```text
<r>charset
<r>cnt
<r>finish_getua
<r>create
<name
<logon
<ua>finish_0
<ua>finish_1
```

这些标签只能确定客户端状态机入口，不能确定服务器返回的完整字段、账号校验算法、session 格式或角色列表数据。

## 当前安全实现

`dasong-server/src/protocol/legacy-state.ts` 只解析和分类这些已观察字符串。它不登录真实服务、不生成成功响应、不接受真实账号，也不把静态标签当作业务事实。
