(function () {
  var id = config.gameId;
  var gear = el("button", "", { id: "gear", title: tr("Настройки игры", "Game settings") });
  var panel = el("div", "", { id: "panel", hidden: true });
  var box = el("div", "panel-box", { tabIndex: -1 });
  panel.appendChild(box);
  document.body.append(gear, panel);

  var startSize = null, btKey = "", btStatus = null, page = "main";
  var state = Settings.resolve(id);

  function el(tag, cls, props) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (props) Object.keys(props).forEach(function (k) { e[k] = props[k]; });
    return e;
  }

  function txt(tag, cls, text) {
    return el(tag, cls, { textContent: text });
  }

  function pretty(s) {
    return s ? s.replace("x", " × ") : tr("окно", "window");
  }

  function canvasSize() {
    var c = document.getElementById("canvas");
    return c.width + "x" + c.height;
  }

  function save(key, value) {
    Settings.setGame(id, key, value);
    state = Settings.resolve(id);
  }

  function setScreen(mode, size) {
    config.screenMode = mode;
    if (mode === "manual") config.screen = size;
    save("screen", mode === "manual" ? size : mode);
    ScreenSetup.apply();
    render();
  }

  var apply = {
    scale: function (v) {
      config.scale = parseFloat(v) || 1;
      ScreenSetup.refit();
    },
    keypad: function (v) {
      config.keypad = v | 0;
      document.getElementById("keypad").className = "keypad-" + config.keypad;
      ScreenSetup.refit();
    },
    rotate: function (v) {
      config.rotate = v | 0;
      ScreenSetup.refit();
    },
    fps: function (v) {
      config.fps = v | 0;
    },
    jit: function () {
      location.reload();
    },
    platform: function () {
      location.reload();
    }
  };

  function head(title, sub, withBack) {
    var r = ScreenSetup.result();
    var h = el("div", "pb-head");
    if (withBack) {
      var b = el("button", "pb-close", { title: tr("Назад", "Back"), textContent: "‹" });
      b.addEventListener("click", back);
      h.appendChild(b);
    }
    var t = el("div", "pb-title");
    t.append(txt("b", "", title || r && r.name || config.jars.replace(/^.*[\/:]/, "").replace(/\.jar$/i, "")),
      txt("span", "", sub || tr("Настройки сохраняются для этой игры", "Settings are saved for this game")));
    var x = el("button", "pb-close", { title: tr("Закрыть", "Close"), textContent: "✕" });
    x.addEventListener("click", function () { toggle(false); });
    h.append(t, x);
    return h;
  }

  function go(v) {
    page = v;
    box.scrollTop = 0;
    render();
  }

  function back() {
    if (page !== "main") go("main");
    else toggle(false);
  }

  function propDefault(key) {
    var v = systemProperty(key);
    return v == null ? "" : String(v);
  }

  function propsChanged() {
    return JSON.stringify(Settings.props(id)) !== JSON.stringify(config.props || {});
  }

  function propRow(key, own) {
    var row = el("label", "prop");
    var name = el("span", "opt-name");
    name.append(txt("span", "prop-key", key));
    if (key in own) {
      var reset = el("button", "own", { type: "button", textContent: tr("своё ✕", "custom ✕"), title: tr("Вернуть значение по умолчанию", "Restore default") });
      reset.addEventListener("click", function (e) {
        e.preventDefault();
        Settings.setProp(id, key, null);
        render();
      });
      name.append(reset);
    }
    var def = propDefault(key);
    var input = el("input", "", { value: key in own ? own[key] : "", placeholder: def || tr("не задано", "not set"), spellcheck: false, autocomplete: "off", autocapitalize: "none" });
    input.addEventListener("change", function () {
      Settings.setProp(id, key, input.value === "" ? null : input.value);
      render();
    });
    row.append(name, input);
    return row;
  }

  function propsView() {
    var own = Settings.props(id);
    var keys = Settings.sysprops.slice();
    Object.keys(own).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
    var sec = el("section");
    if (propsChanged()) {
      var bar = el("div", "restart");
      var rb = txt("button", "", tr("Перезапустить", "Restart"));
      rb.addEventListener("click", function () { location.reload(); });
      bar.append(txt("span", "", tr("Свойства применятся после перезапуска игры.", "Properties apply after the game restarts.")), rb);
      sec.appendChild(bar);
    }
    var list = el("div", "props");
    keys.forEach(function (k) { list.appendChild(propRow(k, own)); });
    sec.appendChild(list);
    var add = el("form", "prop-add");
    var k = el("input", "", { placeholder: tr("Свойство", "Property"), spellcheck: false, autocomplete: "off", autocapitalize: "none" });
    var v = el("input", "", { placeholder: tr("Значение", "Value"), spellcheck: false, autocomplete: "off", autocapitalize: "none" });
    var ok = el("button", "", { type: "submit", textContent: tr("Добавить", "Add") });
    add.addEventListener("submit", function (e) {
      e.preventDefault();
      var key = k.value.trim();
      if (!key) return k.focus();
      Settings.setProp(id, key, v.value);
      render();
    });
    add.append(k, v, ok);
    sec.append(txt("h3", "", tr("Своё свойство", "Custom property")), add);
    box.append(head(tr("Системные свойства", "System properties"), tr("System.getProperty для этой игры", "System.getProperty for this game"), true), sec);
    if (Object.keys(own).length) {
      var f = el("div", "pb-foot");
      var reset = txt("button", "ghost", tr("Сбросить все свойства", "Reset all properties"));
      reset.addEventListener("click", function () {
        if (!reset.classList.contains("confirm")) {
          reset.classList.add("confirm");
          reset.textContent = tr("Точно сбросить?", "Reset?");
          return;
        }
        Settings.resetProps(id);
        render();
      });
      f.append(reset);
      box.appendChild(f);
    }
  }

  function segment() {
    var seg = el("div", "seg");
    [["auto", tr("Авто", "Auto")], ["manual", tr("Свой размер", "Custom")], ["fit", tr("По окну", "Fit window")]].forEach(function (o) {
      var b = txt("button", config.screenMode === o[0] ? "on" : "", o[1]);
      b.addEventListener("click", function () {
        if (o[0] === "manual") setScreen("manual", config.screenMode === "manual" ? config.screen : ScreenSetup.current() || canvasSize());
        else setScreen(o[0]);
      });
      seg.appendChild(b);
    });
    if (config.urlLocked.screen) seg.classList.add("locked");
    return seg;
  }

  function now() {
    var r = ScreenSetup.result();
    var size = config.screenMode === "fit" ? canvasSize() : ScreenSetup.current();
    var wrap = el("div", "scr-now");
    var big = txt("div", "scr-size", pretty(size));
    var src = "";
    if (config.urlLocked.screen) src = tr("Задано в адресе страницы", "Set in page URL");
    else if (config.screenMode === "manual") src = tr("Выбрано вручную", "Chosen manually");
    else if (config.screenMode === "fit") src = tr("Подстраивается под окно браузера", "Fits the browser window");
    else if (!r) src = tr("Определяется…", "Detecting…");
    else src = tr("Подобран автоматически", "Detected automatically");
    wrap.append(big, txt("div", "scr-src", src));
    return wrap;
  }

  function candidates() {
    var r = ScreenSetup.result();
    var box = el("div", "cands");
    if (!r) return box;
    var list = r.candidates.slice();
    if (r.observed && !list.some(function (c) { return c.size === r.observed; })) {
      list.push({ size: r.observed });
    }
    var others = list.filter(function (c) { return c.size !== ScreenSetup.current(); });
    if (others.length) {
      box.appendChild(txt("div", "sub", tr("Если картинка не та, попробуйте", "If the picture looks wrong, try")));
      var chips = el("div", "chips");
      others.forEach(function (c) {
        var b = txt("button", "chip", pretty(c.size));
        b.addEventListener("click", function () { setScreen("manual", c.size); });
        chips.appendChild(b);
      });
      box.appendChild(chips);
    }
    if (r.touch && config.keypad && !config.urlLocked.keypad) {
      var tip = el("div", "tip");
      var hide = txt("button", "ghost", tr("Скрыть", "Hide"));
      hide.addEventListener("click", function () {
        save("keypad", "0");
        apply.keypad("0");
        render();
      });
      tip.append(txt("span", "muted", tr("Игра сенсорная — экранная клавиатура ей не нужна.", "Touch game — the on-screen keypad is not needed.")), hide);
      box.appendChild(tip);
    }
    return box;
  }

  function manual() {
    var wrap = el("div", "manual");
    Settings.presets.forEach(function (g) {
      wrap.appendChild(txt("div", "sub", g.title));
      var chips = el("div", "chips");
      g.items.forEach(function (s) {
        var b = txt("button", "chip" + (config.screen === s ? " on" : ""), pretty(s));
        b.addEventListener("click", function () { setScreen("manual", s); });
        chips.appendChild(b);
      });
      wrap.appendChild(chips);
    });
    var cur = Settings.parse(config.screen) || [240, 320];
    var row = el("form", "custom");
    var w = el("input", "", { type: "number", min: 64, max: 2048, value: cur[0], inputMode: "numeric", title: tr("Ширина", "Width") });
    var h = el("input", "", { type: "number", min: 64, max: 2048, value: cur[1], inputMode: "numeric", title: tr("Высота", "Height") });
    var swap = el("button", "ghost", { type: "button", textContent: "⇄", title: tr("Поменять местами", "Swap") });
    var ok = el("button", "", { type: "submit", textContent: tr("Применить", "Apply") });
    swap.addEventListener("click", function () {
      setScreen("manual", cur[1] + "x" + cur[0]);
    });
    row.addEventListener("submit", function (e) {
      e.preventDefault();
      var a = Math.max(64, Math.min(2048, w.value | 0)), b = Math.max(64, Math.min(2048, h.value | 0));
      setScreen("manual", a + "x" + b);
    });
    row.append(txt("span", "sub", tr("Свой", "Custom")), w, txt("span", "", "×"), h, swap, ok);
    wrap.appendChild(row);
    return wrap;
  }

  function restart() {
    if (!startSize || startSize === canvasSize()) return null;
    var bar = el("div", "restart");
    var b = txt("button", "", tr("Перезапустить", "Restart"));
    b.addEventListener("click", function () { location.reload(); });
    bar.append(txt("span", "", tr("Игра запущена в " + pretty(startSize) + ". Новый размер точно заработает после перезапуска.", "The game started at " + pretty(startSize) + ". The new size will apply after a restart.")), b);
    return bar;
  }

  function selects() {
    var wrap = el("div", "opts");
    ["scale", "rotate", "keypad", "fps", "jit", "platform"].forEach(function (key) {
      var opt = Settings.options[key];
      var row = el("label", "opt");
      var name = el("span", "opt-name");
      name.append(txt("span", "", opt.label));
      if (state.own[key]) {
        var reset = el("button", "own", { type: "button", textContent: tr("своё ✕", "custom ✕"), title: tr("Вернуть значение по умолчанию", "Restore default") });
        reset.addEventListener("click", function (e) {
          e.preventDefault();
          save(key, null);
          apply[key](state.values[key]);
          render();
        });
        name.append(reset);
      }
      var sel = el("select");
      opt.items.forEach(function (it) {
        sel.appendChild(el("option", "", { value: it[0], textContent: it[1] }));
      });
      sel.value = !config.urlLocked[key] ? state.values[key] : key === "jit" ? (config.jit ? "1" : "0") : key === "platform" ? new URLSearchParams(location.search).get("platform") : String(config[key]);
      sel.disabled = !!config.urlLocked[key];
      sel.addEventListener("change", function () {
        save(key, sel.value);
        apply[key](sel.value);
        render();
      });
      row.append(name, sel);
      wrap.appendChild(row);
    });
    return wrap;
  }

  function linkText(st) {
    var link = !st.peers ? tr("нет связи с сервером", "no server connection") : st.via === "P2P" ? tr("напрямую (P2P)", "direct (P2P)") : st.via === "TURN" ? tr("через TURN", "via TURN") : tr("через сервер", "via server");
    return tr("Игроков: ", "Players: ") + st.peers + " · " + link + (st.via && st.rtt ? " · " + st.rtt + tr(" мс", " ms") : "");
  }

  function roomKey(st) {
    return st.room ? [st.room.mode, st.room.room, st.room.pass].join("\n") : "";
  }

  function bluetooth() {
    var st = BtRoom.state();
    btKey = roomKey(st);
    btStatus = null;
    if (!st.room) return null;
    var sec = el("section");
    var info = el("div", "bt-info");
    if (st.room.mode === "near") {
      info.appendChild(txt("b", "", tr("Рядом", "Nearby")));
    } else {
      [[tr("Комната", "Room"), st.room.room], [tr("Пароль", "Password"), st.room.pass]].forEach(function (p) {
        var line = el("div", "bt-line");
        line.append(txt("span", "muted", p[0]), txt("b", "bt-sel", p[1]));
        info.appendChild(line);
      });
    }
    btStatus = txt("span", "muted", linkText(st));
    info.appendChild(btStatus);
    var row = el("div", "bt-actions");
    var change = txt("button", "ghost", tr("Сменить комнату", "Change room"));
    change.addEventListener("click", function () {
      toggle(false);
      BtRoom.change();
    });
    row.appendChild(change);
    if (st.room.mode !== "near") {
      var cp = txt("button", "ghost", tr("Скопировать", "Copy"));
      cp.addEventListener("click", function () { BtRoom.copy(cp); });
      row.appendChild(cp);
    }
    sec.append(txt("h3", "", tr("Сетевая игра", "Multiplayer")), info, row);
    return sec;
  }

  function footer() {
    var f = el("div", "pb-foot");
    var reset = txt("button", "ghost", tr("Сбросить для этой игры", "Reset for this game"));
    reset.addEventListener("click", function () {
      if (!reset.classList.contains("confirm")) {
        reset.classList.add("confirm");
        reset.textContent = tr("Точно сбросить?", "Reset?");
        return;
      }
      var hadJit = state.own.jit || state.own.platform || Object.keys(Settings.props(id)).length;
      Settings.resetGame(id);
      if (hadJit) {
        location.reload();
        return;
      }
      state = Settings.resolve(id);
      config.screenMode = state.values.screen === "fit" ? "fit" : Settings.parse(state.values.screen) ? "manual" : "auto";
      if (config.screenMode === "manual") config.screen = state.values.screen;
      ["scale", "rotate", "keypad", "fps"].forEach(function (k) { apply[k](state.values[k]); });
      ScreenSetup.apply();
      render();
    });
    f.append(reset);
    return f;
  }

  function render() {
    if (panel.hidden) return;
    var scroll = box.scrollTop;
    box.textContent = "";
    if (page === "props") {
      propsView();
      box.scrollTop = scroll;
      if (!box.contains(document.activeElement)) box.focus({ preventScroll: true });
      return;
    }
    var scr = el("section");
    scr.append(txt("h3", "", tr("Экран", "Screen")), now(), segment());
    var rs = restart();
    if (rs) scr.appendChild(rs);
    if (config.screenMode === "auto") scr.appendChild(candidates());
    if (config.screenMode === "manual") scr.appendChild(manual());
    var view = el("section");
    view.append(txt("h3", "", tr("Изображение и управление", "Display and controls")), selects());
    var files = el("section");
    var fm = txt("button", "fm-open", tr("Открыть файлы телефона", "Open phone files"));
    fm.addEventListener("click", function () {
      toggle(false);
      Files.open();
    });
    files.append(txt("h3", "", tr("Файлы", "Files")), fm);
    var n = Object.keys(Settings.props(id)).length;
    var pb = txt("button", "fm-open ghost", tr("Системные свойства", "System properties") + (n ? " · " + n : ""));
    pb.addEventListener("click", function () { go("props"); });
    files.appendChild(pb);
    box.append(head());
    var bt = bluetooth();
    if (bt) box.appendChild(bt);
    box.append(scr, view, files, footer());
    box.scrollTop = scroll;
    if (!box.contains(document.activeElement)) box.focus({ preventScroll: true });
  }

  function toggle(open) {
    if (!open) page = "main";
    panel.hidden = !open;
    gear.classList.toggle("on", open);
    if (open) render();
    else if (panel.contains(document.activeElement)) document.activeElement.blur();
  }

  function place() {
    var c = document.getElementById("display").getBoundingClientRect();
    var s = 46, top = c.top >= s, right = innerWidth - c.right >= s, left = c.left >= s;
    gear.classList.toggle("left", !top && !right && left);
    gear.classList.toggle("over", !top && !right && !left);
  }

  BtRoom.watch(function (st) {
    gear.dataset.bt = !st.room ? "" : !st.peers ? "off" : st.via ? "direct" : "server";
    if (panel.hidden) return;
    if (btStatus && roomKey(st) === btKey) btStatus.textContent = linkText(st);
    else render();
  });
  ScreenSetup.onChange(function () {
    place();
    render();
  });
  window.addEventListener("resize", place);
  var origStarted = ScreenSetup.started;
  ScreenSetup.started = function () {
    startSize = canvasSize();
    origStarted();
    place();
  };

  gear.addEventListener("click", function () { toggle(panel.hidden); });
  var backdrop = false;
  panel.addEventListener("pointerdown", function (e) {
    backdrop = e.target === panel;
  });
  panel.addEventListener("click", function (e) {
    if (e.target === panel && backdrop) toggle(false);
  });
  panel.addEventListener("keydown", function (e) {
    e.stopPropagation();
    if (e.key === "Escape") back();
  });
  panel.addEventListener("keyup", function (e) { e.stopPropagation(); });
})();
