(function () {
  var KEYS = { ArrowUp: -1, ArrowDown: -2, ArrowLeft: -3, ArrowRight: -4, Enter: -5, SoftLeft: -6, SoftRight: -7, Backspace: -8, Delete: -8, Escape: -11, "*": 42, "#": 35 };
  var BUTTONS = { up: -1, down: -2, left: -3, right: -4, ok: -5, choice: -6, back: -7, ret: -11, clear: -8, star: 42, pound: 35 };
  var ROTATE = {
    "90": { "-1": -3, "-4": -1, "-2": -4, "-3": -2, "50": 52, "54": 50, "56": 54, "52": 56 },
    "-90": { "-1": -4, "-3": -1, "-2": -3, "-4": -2, "50": 54, "52": 50, "56": 52, "54": 56 }
  };
  var held = {}, reps = {};

  for (var d = 0; d <= 9; d++) {
    KEYS[d] = 48 + d;
    BUTTONS["num" + d] = 48 + d;
  }

  var NAMES = { "-1": "up", "-2": "down", "-3": "left", "-4": "right", "-5": "ok", "-6": "soft1", "-7": "soft2", "-8": "clear", "-11": "back" };

  function rotated(code) {
    var map = ROTATE[config.rotate];
    if (map && map[code] !== undefined) code = map[code];
    return NAMES[code] ? config.keys[NAMES[code]] : code;
  }

  var down = {};

  function press(code) {
    code = rotated(code);
    var d = down[code];
    if (d && d.timer) {
      vmClearTimeout(d.timer);
      MIDP.sendKeyRelease(code);
    }
    down[code] = { frame: MIDP.frames | 0, time: performance.now() };
    MIDP.sendKeyPress(code);
  }

  function release(code) {
    code = rotated(code);
    var d = down[code];
    if (!d) return MIDP.sendKeyRelease(code);
    (function check() {
      if ((MIDP.frames | 0) - d.frame < 2 && performance.now() - d.time < 250) {
        d.timer = vmSetTimeout(check, 16);
        return;
      }
      if (down[code] === d) delete down[code];
      MIDP.sendKeyRelease(code);
    })();
  }

  var CODES = { KeyQ: -6, KeyE: -7 };

  function keyOf(e) {
    return e.code in CODES ? CODES[e.code] : e.key in KEYS ? KEYS[e.key] : null;
  }

  window.addEventListener("keydown", function (e) {
    var k = keyOf(e);
    if (k === null) return;
    if (e.repeat) MIDP.sendKeyRepeat(rotated(k));
    else press(k);
  });

  window.addEventListener("keyup", function (e) {
    var k = keyOf(e);
    if (k !== null && rotated(k) in down) release(k);
  }, true);

  window.addEventListener("blur", function () {
    Object.keys(held).forEach(function (id) {
      hold(id, null);
      delete held[id];
    });
    Object.keys(down).forEach(function (c) {
      if (!down[c].timer) {
        delete down[c];
        MIDP.sendKeyRelease(+c);
      }
    });
  });

  function keyAt(x, y) {
    var el = document.elementFromPoint(x, y);
    var key = el && el.closest && el.closest(".key");
    return key && key.id in BUTTONS ? key : null;
  }

  function hold(id, key) {
    var prev = held[id];
    if (prev === key) return;
    vmClearTimeout(reps[id]);
    if (prev) {
      prev.classList.remove("down");
      release(BUTTONS[prev.id]);
    }
    if (key) {
      key.classList.add("down");
      held[id] = key;
      press(BUTTONS[key.id]);
      reps[id] = vmSetTimeout(function tick() {
        MIDP.sendKeyRepeat(rotated(BUTTONS[key.id]));
        reps[id] = vmSetTimeout(tick, 100);
      }, 450);
    } else if (id in held) {
      held[id] = null;
    }
  }

  document.addEventListener("pointerdown", function (e) {
    if (e.target.closest && e.target.closest("#btroom, #panel")) return;
    var key = keyAt(e.clientX, e.clientY);
    if (!key) return;
    e.preventDefault();
    held[e.pointerId] = null;
    hold(e.pointerId, key);
  });

  document.addEventListener("pointermove", function (e) {
    if (!(e.pointerId in held)) return;
    hold(e.pointerId, keyAt(e.clientX, e.clientY));
  });

  function up(e) {
    if (!(e.pointerId in held)) return;
    hold(e.pointerId, null);
    delete held[e.pointerId];
  }

  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
  document.addEventListener("contextmenu", function (e) {
    if (e.target.closest && e.target.closest("#keypad")) e.preventDefault();
  });

})();
