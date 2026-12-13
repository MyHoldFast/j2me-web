// 轻量 Web 伴侣页（/companion）：给老客户端没有入口的系统补自助入口。
//
// 覆盖：
//   - 求婚/接受/拒绝/离婚（客户端没有求婚请求，见 wedding.js 顶部说明）；
//   - 公会科技研究（客户端只有管理端/Web 入口）；
//   - 宠物融合/拆解（客户端 r=44 预览 + xcombinepet 提交，Web 走同一套领域逻辑）。
//
// 鉴权：/api/auth/login 拿 Bearer token，所有操作走 /api/*；页面本身无状态。
export const COMPANION_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>烬野 · 伴侣页</title>
<style>
  :root { color-scheme: dark; --bg:#12100e; --card:#1e1a16; --line:#3a3028; --txt:#efe6d8; --muted:#a08c74; --gold:#d9a441; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--txt); font:14px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif; }
  header { padding:16px 20px; border-bottom:1px solid var(--line); display:flex; gap:12px; align-items:center; flex-wrap:wrap; }
  h1 { font-size:18px; margin:0; color:var(--gold); }
  main { display:grid; grid-template-columns:repeat(auto-fit,minmax(320px,1fr)); gap:16px; padding:16px; }
  section { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:14px; }
  h2 { font-size:15px; margin:0 0 10px; color:var(--gold); }
  input,select,button { font:inherit; background:#14110e; color:var(--txt); border:1px solid var(--line); border-radius:6px; padding:6px 8px; }
  button { cursor:pointer; background:#2a2119; }
  button.primary { background:#6b4a1f; border-color:#8a6428; }
  button:disabled { opacity:.5; cursor:not-allowed; }
  .row { display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin:8px 0; }
  .muted { color:var(--muted); font-size:12px; }
  .item { border-top:1px dashed var(--line); padding:8px 0; }
  pre { white-space:pre-wrap; word-break:break-all; font-size:12px; color:var(--muted); }
  #log { padding:0 20px 20px; }
</style>
</head>
<body>
<header>
  <h1>烬野 · 伴侣页</h1>
  <span class="muted">求婚 / 公会科技 / 宠物融合</span>
  <span style="flex:1"></span>
  <span id="who" class="muted"></span>
  <button id="logout">退出</button>
</header>

<main>
  <section id="loginBox">
    <h2>登录</h2>
    <div class="row"><input id="un" placeholder="账号" autocomplete="username"></div>
    <div class="row"><input id="pwd" type="password" placeholder="密码" autocomplete="current-password"></div>
    <div class="row"><button class="primary" id="login">登录</button></div>
    <div class="muted">与游戏同一个账号；token 只保存在本机 localStorage。</div>
  </section>

  <section id="charBox" hidden>
    <h2>选择角色</h2>
    <div class="row"><select id="pid"></select><button id="load">加载</button></div>
  </section>

  <section id="marriageBox" hidden>
    <h2>婚姻</h2>
    <div id="marriageInfo" class="muted"></div>
    <div class="row">
      <input id="targetPid" placeholder="对方角色 id" size="10">
      <select id="style"><option value="1099">中式</option><option value="2099" selected>西式</option></select>
      <button class="primary" id="propose">求婚</button>
      <button id="divorce">离婚</button>
    </div>
    <div id="proposals"></div>
  </section>

  <section id="guildBox" hidden>
    <h2>公会科技</h2>
    <div id="guildInfo" class="muted"></div>
    <div id="techTree"></div>
  </section>

  <section id="petBox" hidden>
    <h2>宠物融合</h2>
    <div id="petList" class="muted"></div>
    <div class="row">
      <input id="pet1" placeholder="主宠 id / defId">
      <input id="pet2" placeholder="副宠 id / defId">
      <button class="primary" id="combine">融合</button>
    </div>
    <div class="row">
      <input id="fusionPet" placeholder="宠物 id">
      <select id="fusionSlot"><option value="1">融合位 1</option><option value="2">融合位 2</option><option value="3">融合位 3</option></select>
      <button id="removeFusion">拆解</button>
    </div>
  </section>
</main>
<div id="log"><pre id="status"></pre></div>

<script>
(function () {
  var token = localStorage.getItem('emberwild_token') || '';
  var pid = '';
  var players = [];

  function $(id) { return document.getElementById(id); }
  function log(s) { var el = $('status'); el.textContent = String(s) + '\\n' + el.textContent; }
  function headers(json) {
    var h = {};
    if (token) h.Authorization = 'Bearer ' + token;
    if (json) h['Content-Type'] = 'application/json';
    return h;
  }
  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign(headers(!!opts.body), opts.headers || {});
    return fetch(path, opts).then(function (r) {
      return r.text().then(function (t) {
        var b; try { b = JSON.parse(t); } catch (e) { b = { raw: t }; }
        if (!r.ok || b.ok === false) throw new Error((b && (b.error || b.reason)) || ('HTTP ' + r.status));
        return b;
      });
    });
  }

  function show(connected) {
    $('loginBox').hidden = connected;
    $('charBox').hidden = !connected;
    $('marriageBox').hidden = !pid;
    $('guildBox').hidden = !pid;
    $('petBox').hidden = !pid;
  }

  function loadAll() {
    if (!pid) return;
    Promise.all([
      api('/api/marriages?pid=' + encodeURIComponent(pid)),
      api('/api/guilds/info?pid=' + encodeURIComponent(pid)).catch(function (e) { return { error: e.message }; }),
      api('/api/pets?pid=' + encodeURIComponent(pid))
    ]).then(function (rows) {
      renderMarriage(rows[0]);
      renderGuild(rows[1]);
      renderPets(rows[2]);
    }).catch(function (e) { log('加载失败: ' + e.message); });
  }

  function renderMarriage(data) {
    var m = data.marriage;
    $('marriageInfo').textContent = m ? ('配偶：' + (m.spouseName || m.spousePid) + '（' + (m.spousePid) + '）') : '未婚';
    var box = $('proposals'); box.innerHTML = '';
    var inc = (data.proposals && data.proposals.incoming) || [];
    if (!inc.length) { box.innerHTML = '<div class="muted">没有待处理求婚</div>'; }
    inc.forEach(function (p) {
      var div = document.createElement('div'); div.className = 'item';
      div.textContent = p.fromName + '（' + p.fromPid + '）向你求婚  ';
      var a = document.createElement('button'); a.textContent = '接受'; a.className = 'primary';
      var r = document.createElement('button'); r.textContent = '拒绝';
      a.onclick = function () { act('/api/marriages/accept', { pid: pid, fromPid: p.fromPid }, '已接受求婚'); };
      r.onclick = function () { act('/api/marriages/reject', { pid: pid, fromPid: p.fromPid }, '已拒绝求婚'); };
      div.appendChild(a); div.appendChild(r); box.appendChild(div);
    });
  }

  function renderGuild(data) {
    var g = data && data.guild;
    var info = $('guildInfo'), tree = $('techTree');
    tree.innerHTML = '';
    if (!g) { info.textContent = data && data.error ? ('未加入公会：' + data.error) : '未加入公会'; return; }
    info.textContent = '公会：' + (g.name || g.id) + '  资金：' + (g.funds || 0) + '  我的贡献：' + (g.myContribution || 0);
    (g.techTree || []).forEach(function (t) {
      var div = document.createElement('div'); div.className = 'item';
      div.textContent = t.name + '  Lv.' + t.level + '/' + t.maxLevel +
        '  加成 ' + t.bonus + '  下级 ' + (t.nextCost ? (t.nextCost.funds + ' 金 / ' + t.nextCost.contribution + ' 贡献') : '已满');
      if (!t.maxed) {
        var b = document.createElement('button'); b.textContent = '研究';
        b.onclick = function () { act('/api/guilds/research', { pid: pid, key: t.key, levels: 1 }, '科技研究已提交'); };
        div.appendChild(document.createTextNode(' '));
        div.appendChild(b);
      }
      tree.appendChild(div);
    });
  }

  function renderPets(data) {
    var list = (data && data.pets) || [];
    var box = $('petList'); box.innerHTML = '';
    if (!list.length) { box.textContent = '没有宠物'; return; }
    list.forEach(function (p) {
      var div = document.createElement('div'); div.className = 'item';
      var slots = (p.fusion && p.fusion.slots) ? p.fusion.slots.length : 0;
      div.textContent = p.id + '  ' + p.name + '  Lv.' + p.level +
        '  HP ' + p.hp + '/' + p.maxHp + '  ATK ' + p.atk + '  DEF ' + p.def +
        '  融合位 ' + slots + '/3' + (String(p.id) === String(data.activePetId) ? '  [出战]' : '');
      box.appendChild(div);
    });
  }

  function act(path, body, okMsg) {
    api(path, { method: 'POST', body: JSON.stringify(body) })
      .then(function () { log(okMsg); loadAll(); })
      .catch(function (e) { log('失败: ' + e.message); });
  }

  $('login').onclick = function () {
    api('/api/auth/login', { method: 'POST', body: JSON.stringify({ un: $('un').value, pwd: $('pwd').value }) })
      .then(function (b) {
        token = b.token; localStorage.setItem('emberwild_token', token);
        players = b.players || [];
        $('who').textContent = b.un + ' (' + b.role + ')';
        var sel = $('pid'); sel.innerHTML = '';
        players.forEach(function (p) {
          var o = document.createElement('option'); o.value = String(p.id);
          o.textContent = p.name + '  Lv.' + p.level + '  #' + p.id;
          sel.appendChild(o);
        });
        if (!players.length) { log('账号下没有角色，请先在游戏里建角'); }
        show(true);
        if (players.length) { pid = String(players[0].id); loadAll(); }
      })
      .catch(function (e) { log('登录失败: ' + e.message); });
  };

  $('logout').onclick = function () {
    localStorage.removeItem('emberwild_token'); token = ''; pid = ''; $('who').textContent = '';
    show(false); log('已退出');
  };

  $('load').onclick = function () { pid = $('pid').value; loadAll(); };
  $('propose').onclick = function () {
    act('/api/marriages/propose', { pid: pid, targetPid: $('targetPid').value, style: Number($('style').value) }, '求婚已发送');
  };
  $('divorce').onclick = function () { act('/api/marriages/divorce', { pid: pid }, '已离婚'); };
  $('combine').onclick = function () {
    act('/api/pets/combine', { pid: pid, pet1: $('pet1').value, pet2: $('pet2').value, type: 1 }, '融合完成');
  };
  $('removeFusion').onclick = function () {
    act('/api/pets/fusion/remove', { pid: pid, petId: $('fusionPet').value, slot: Number($('fusionSlot').value) }, '融合位已拆解');
  };

  if (token) {
    api('/api/me').then(function (b) {
      $('who').textContent = b.un + ' (' + b.role + ')';
      players = b.players || [];
      var sel = $('pid'); sel.innerHTML = '';
      players.forEach(function (p) {
        var o = document.createElement('option'); o.value = String(p.id);
        o.textContent = p.name + '  Lv.' + p.level + '  #' + p.id;
        sel.appendChild(o);
      });
      show(true);
      if (players.length) { pid = String(players[0].id); loadAll(); }
    }).catch(function () { localStorage.removeItem('emberwild_token'); token = ''; show(false); });
  } else {
    show(false);
  }
})();
</script>
</body>
</html>`;