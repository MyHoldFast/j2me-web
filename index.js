(function () {
  var apps = document.getElementById("apps");
  var empty = document.getElementById("empty");

  function refreshEmpty() {
    empty.hidden = apps.children.length > 0;
  }

  function tile(info, local) {
    var a = document.createElement("a");
    a.className = "app" + (local ? " local" : "");
    a.href = "main.html?jar=" + (local ? LocalJars.PREFIX : "jar/") + encodeURIComponent(info.file);
    a.dataset.key = (local ? "l:" : "s:") + info.file;
    if (local) a.dataset.mine = tr("моё", "mine");
    var img = document.createElement("div");
    img.className = "icon";
    var src = local ? info.icon && URL.createObjectURL(info.icon) : info.icon && "__icon?jar=" + encodeURIComponent(info.file);
    if (src) img.style.backgroundImage = "url('" + src + "')";
    else img.textContent = (info.name || "?").charAt(0).toUpperCase();
    var name = document.createElement("span");
    name.className = "name";
    name.textContent = info.name;
    var vendor = document.createElement("span");
    vendor.className = "vendor";
    vendor.textContent = info.vendor || info.file;
    a.append(img, name, vendor, menuButton(a, info, local));
    return a;
  }

  var openMenu = null;

  function closeMenu() {
    if (!openMenu) return;
    openMenu.remove();
    openMenu = null;
  }

  function menuItem(menu, label, confirmLabel, action) {
    var item = document.createElement("button");
    item.textContent = label;
    item.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (!item.classList.contains("confirm")) {
        item.classList.add("confirm");
        item.textContent = confirmLabel;
        return;
      }
      closeMenu();
      action();
    });
    menu.appendChild(item);
  }

  function menuButton(a, info, local) {
    var jar = (local ? LocalJars.PREFIX : "jar/") + info.file;
    var btn = document.createElement("button");
    btn.className = "more";
    btn.title = tr("Действия", "Actions");
    btn.textContent = "⋮";
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      var same = openMenu && openMenu.parentNode === a;
      closeMenu();
      if (same) return;
      var menu = document.createElement("div");
      menu.className = "menu";
      menu.addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
      });
      menuItem(menu, tr("Очистить данные", "Clear data"), tr("Точно очистить?", "Clear data?"), function () {
        LocalJars.clearData(jar);
      });
      if (Object.keys(Settings.game(LocalJars.storageId(info.file))).length) {
        menuItem(menu, tr("Сбросить настройки", "Reset settings"), tr("Точно сбросить?", "Reset settings?"), function () {
          Settings.resetGame(LocalJars.storageId(info.file));
        });
      }
      if (local) {
        menuItem(menu, tr("Удалить", "Delete"), tr("Точно удалить?", "Delete?"), function () {
          remove(a, info.file, jar);
        });
      }
      a.appendChild(menu);
      openMenu = menu;
    });
    return btn;
  }

  function remove(a, file, jar) {
    var next = a.nextSibling;
    a.remove();
    refreshEmpty();
    LocalJars.remove(file).then(function () {
      return LocalJars.clearData(jar);
    }).catch(function () {
      apps.insertBefore(a, next);
      refreshEmpty();
    });
  }

  var about = document.getElementById("about-box");
  var aboutBackdrop = false;
  function toggleAbout(open) {
    about.hidden = !open;
  }
  document.getElementById("about").addEventListener("click", function () { toggleAbout(true); });
  about.querySelector(".about-close").addEventListener("click", function () { toggleAbout(false); });
  about.addEventListener("pointerdown", function (e) { aboutBackdrop = e.target === about; });
  about.addEventListener("click", function (e) {
    if (e.target === about && aboutBackdrop) toggleAbout(false);
  });

  document.addEventListener("click", closeMenu);
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    closeMenu();
    toggleAbout(false);
  });

  function place(el) {
    var old = apps.querySelector('[data-key="' + CSS.escape(el.dataset.key) + '"]');
    if (old) apps.replaceChild(el, old);
    else apps.insertBefore(el, apps.firstChild);
    refreshEmpty();
    return old;
  }

  function upload(files) {
    Array.prototype.forEach.call(files, function (file) {
      if (!/\.jar$/i.test(file.name)) return;
      var pending = tile({ file: file.name, name: file.name.replace(/\.jar$/i, ""), vendor: tr("Загрузка…", "Loading…") }, true);
      pending.classList.add("pending");
      var old = place(pending);
      LocalJars.add(file).then(function (info) {
        place(tile(info, true));
      }).catch(function () {
        if (old && pending.parentNode) apps.replaceChild(old, pending);
        else pending.remove();
        refreshEmpty();
      });
    });
  }

  document.getElementById("upload").addEventListener("change", function (e) {
    upload(e.target.files);
    e.target.value = "";
  });
  document.addEventListener("dragover", function (e) {
    e.preventDefault();
    document.body.classList.add("drop");
  });
  document.addEventListener("dragleave", function (e) {
    if (!e.relatedTarget) document.body.classList.remove("drop");
  });
  document.addEventListener("drop", function (e) {
    e.preventDefault();
    document.body.classList.remove("drop");
    upload(e.dataTransfer.files);
  });

  Promise.all([
    LocalJars.list().catch(function () {
      return [];
    }),
    fetch("__jars").then(function (r) {
      return r.json();
    }).catch(function () {
      return [];
    })
  ]).then(function (res) {
    res[0].sort(function (a, b) {
      return a.name.localeCompare(b.name);
    }).forEach(function (info) {
      apps.appendChild(tile(info, true));
    });
    res[1].forEach(function (info) {
      apps.appendChild(tile(info, false));
    });
    refreshEmpty();
  });
})();
