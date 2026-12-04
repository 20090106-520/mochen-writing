/* ==========================================================================
   预览页交互 · 纯原生，无依赖
   ========================================================================== */

(function () {
  "use strict";

  var root = document.documentElement;
  var toastEl = document.querySelector(".toast");
  var toastTimer;

  function toast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toastEl.classList.remove("is-visible");
    }, 1800);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext !== false) {
      return navigator.clipboard.writeText(text).then(
        function () {
          return true;
        },
        function () {
          return legacyCopy(text);
        }
      );
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (error) {
      ok = false;
    }
    document.body.removeChild(area);
    return ok;
  }

  /* ---------- 主题 ---------- */

  var themeButtons = Array.prototype.slice.call(document.querySelectorAll("[data-theme-set]"));

  function stored(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function store(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (error) {
      /* file:// 下可能不可用，忽略 */
    }
  }

  function setTheme(theme) {
    root.setAttribute("data-theme", theme);
    themeButtons.forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.getAttribute("data-theme-set") === theme));
    });
    store("molten-kit-theme", theme);
    applyAccent();
  }

  themeButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      setTheme(button.getAttribute("data-theme-set"));
    });
  });

  /* ---------- 强调色 ---------- */

  var ACCENT_DARK = {
    "#3e63b5": "#8baaf2",
    "#2f6f6a": "#7fc0ba",
    "#6a5aa8": "#b7a8ee",
    "#a9473a": "#e9a096"
  };

  var accentButtons = Array.prototype.slice.call(document.querySelectorAll("[data-accent]"));
  var activeAccent = stored("molten-kit-accent");

  function applyAccent() {
    if (activeAccent && ACCENT_DARK[activeAccent]) {
      root.style.setProperty(
        "--accent",
        root.getAttribute("data-theme") === "dark" ? ACCENT_DARK[activeAccent] : activeAccent
      );
    } else {
      root.style.removeProperty("--accent");
    }

    accentButtons.forEach(function (button) {
      button.classList.toggle(
        "is-active",
        button.getAttribute("data-accent") === (activeAccent || "#3e63b5")
      );
    });
  }

  accentButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      activeAccent = button.getAttribute("data-accent");
      store("molten-kit-accent", activeAccent);
      applyAccent();
      toast("强调色已切换");
    });
  });

  setTheme(stored("molten-kit-theme") || "light");

  /* ---------- 复制 tokens ---------- */

  var tokenButton = document.querySelector("[data-copy-tokens]");
  if (tokenButton) {
    tokenButton.addEventListener("click", function () {
      var sources = window.__KIT_SOURCES__ || {};
      copyText(sources.tokens || "").then(function (ok) {
        toast(ok ? "tokens.css 已复制" : "复制失败，请手动选择");
      });
    });
  }

  /* ---------- 页签 ---------- */

  document.querySelectorAll("[data-tabs]").forEach(function (tabs) {
    var buttons = Array.prototype.slice.call(tabs.querySelectorAll("[data-tab]"));
    var panels = Array.prototype.slice.call(tabs.querySelectorAll("[data-panel]"));

    function activate(button) {
      if (!button || button.disabled) return;
      buttons.forEach(function (item) {
        var on = item === button;
        item.classList.toggle("is-active", on);
        item.setAttribute("aria-selected", String(on));
        item.tabIndex = on ? 0 : -1;
      });
      panels.forEach(function (panel) {
        panel.classList.toggle(
          "is-active",
          panel.getAttribute("data-panel") === button.getAttribute("data-tab")
        );
      });
    }

    buttons.forEach(function (button, index) {
      button.tabIndex = button.classList.contains("is-active") ? 0 : -1;
      button.addEventListener("click", function () {
        activate(button);
      });
      button.addEventListener("keydown", function (event) {
        if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        var enabled = buttons.filter(function (item) {
          return !item.disabled;
        });
        if (!enabled.length) return;
        var current = enabled.indexOf(button);
        var next = current;
        if (event.key === "Home") next = 0;
        else if (event.key === "End") next = enabled.length - 1;
        else {
          var step = event.key === "ArrowRight" ? 1 : -1;
          next = (current + step + enabled.length) % enabled.length;
        }
        activate(enabled[next]);
        enabled[next].focus();
      });
    });
  });

  /* ---------- 分段 ---------- */

  document.querySelectorAll("[data-seg]").forEach(function (seg) {
    var items = Array.prototype.slice.call(seg.querySelectorAll(".seg-item"));
    items.forEach(function (item) {
      item.addEventListener("click", function () {
        if (item.disabled) return;
        items.forEach(function (other) {
          other.classList.toggle("is-active", other === item);
        });
      });
    });
  });

  /* ---------- 下拉 ---------- */

  document.querySelectorAll(".js-select").forEach(function (select) {
    var trigger = select.querySelector(".select-trigger");
    var panel = select.querySelector(".select-panel");
    var valueLabel = select.querySelector(".select-value");
    if (!trigger || !panel) return;

    var options = Array.prototype.slice.call(panel.querySelectorAll(".select-option"));
    options.forEach(function (option) {
      option.tabIndex = -1;
      option.setAttribute("role", "option");
    });

    function enabledOptions() {
      return options.filter(function (option) {
        return option.getAttribute("aria-disabled") !== "true";
      });
    }

    function close(restoreFocus) {
      select.classList.remove("is-open");
      trigger.setAttribute("aria-expanded", "false");
      if (restoreFocus) trigger.focus({ preventScroll: true });
    }

    function open() {
      select.classList.add("is-open");
      trigger.setAttribute("aria-expanded", "true");
      var selected = panel.querySelector(".select-option.is-selected") || enabledOptions()[0];
      if (selected) selected.focus({ preventScroll: true });
    }

    function choose(option) {
      if (!option || option.getAttribute("aria-disabled") === "true") return;
      var label = option.querySelector(".select-option-text span");
      if (label && valueLabel) valueLabel.textContent = label.textContent.trim();
      options.forEach(function (item) {
        var on = item === option;
        item.classList.toggle("is-selected", on);
        item.setAttribute("aria-selected", String(on));
      });
      close(true);
    }

    trigger.addEventListener("click", function () {
      if (select.classList.contains("is-open")) close(true);
      else open();
    });

    trigger.addEventListener("keydown", function (event) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
        event.preventDefault();
        open();
      }
    });

    options.forEach(function (option) {
      option.addEventListener("click", function () {
        choose(option);
      });
    });

    panel.addEventListener("keydown", function (event) {
      var available = enabledOptions();
      if (!available.length) return;
      var current = available.indexOf(document.activeElement);

      if (event.key === "ArrowDown") {
        event.preventDefault();
        available[(Math.max(current, 0) + 1) % available.length].focus();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        available[(Math.max(current, 0) - 1 + available.length) % available.length].focus();
      } else if (event.key === "Home") {
        event.preventDefault();
        available[0].focus();
      } else if (event.key === "End") {
        event.preventDefault();
        available[available.length - 1].focus();
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        choose(document.activeElement);
      } else if (event.key === "Escape") {
        event.preventDefault();
        close(true);
      } else if (event.key === "Tab") {
        close(false);
      }
    });

    document.addEventListener(
      "pointerdown",
      function (event) {
        if (!select.contains(event.target)) close(false);
      },
      true
    );
  });

  /* ---------- 菜单 ---------- */

  document.querySelectorAll(".js-menu").forEach(function (menu) {
    var trigger = menu.querySelector(".btn");
    var panel = menu.querySelector(".menu-panel");
    if (!trigger || !panel) return;

    var items = Array.prototype.slice.call(panel.querySelectorAll(".menu-item:not(.is-disabled)"));

    menu.classList.add("is-open");
    trigger.setAttribute("aria-expanded", "true");

    function close(restoreFocus) {
      menu.classList.remove("is-open");
      trigger.setAttribute("aria-expanded", "false");
      if (restoreFocus) trigger.focus({ preventScroll: true });
    }

    function open(focusFirst) {
      menu.classList.add("is-open");
      trigger.setAttribute("aria-expanded", "true");
      if (focusFirst && items[0]) items[0].focus({ preventScroll: true });
    }

    trigger.addEventListener("click", function () {
      if (menu.classList.contains("is-open")) close(true);
      else open(true);
    });

    trigger.addEventListener("keydown", function (event) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        open(true);
      }
    });

    items.forEach(function (item) {
      item.addEventListener("click", function () {
        var label = item.textContent.trim().replace(/\s+/g, " ");
        close(true);
        toast("已选择：" + label);
      });
    });

    panel.addEventListener("keydown", function (event) {
      var current = items.indexOf(document.activeElement);
      if (event.key === "ArrowDown") {
        event.preventDefault();
        items[(Math.max(current, 0) + 1) % items.length].focus();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        items[(Math.max(current, 0) - 1 + items.length) % items.length].focus();
      } else if (event.key === "Home") {
        event.preventDefault();
        items[0].focus();
      } else if (event.key === "End") {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (event.key === "Escape") {
        event.preventDefault();
        close(true);
      } else if (event.key === "Tab") {
        close(false);
      }
    });

    document.addEventListener(
      "pointerdown",
      function (event) {
        if (!menu.contains(event.target)) close(false);
      },
      true
    );
  });

  /* ---------- 半选复选 ---------- */

  document.querySelectorAll("[data-indeterminate]").forEach(function (input) {
    input.indeterminate = true;
  });

  /* ---------- 源码浏览 ---------- */

  var sourceData = window.__KIT_SOURCES__ || { files: {} };
  var sourceList = document.querySelector(".source-list");
  var sourcePath = document.querySelector(".source-bar .path");
  var sourceLines = document.querySelector(".source-bar .lines");
  var sourceCode = document.querySelector(".code code");
  var copyCode = document.querySelector(".source-bar .copy-btn");

  var ORDER = [
    "MButton.vue",
    "MInput.vue",
    "MSelect.vue",
    "MSegmented.vue",
    "MTabs.vue",
    "MSwitch.vue",
    "MCheckbox.vue",
    "MTooltip.vue",
    "MMenu.vue",
    "MBadge.vue",
    "MEmpty.vue",
    "MSpinner.vue",
    "MSkeleton.vue"
  ];

  var entries = [
    {
      name: "tokens.css",
      path: "tokens.css",
      code: sourceData.tokens || "",
      icon: "i-layers"
    }
  ];

  ORDER.forEach(function (name) {
    if (sourceData.files && sourceData.files[name] !== undefined) {
      entries.push({
        name: name,
        path: "kit/" + name,
        code: sourceData.files[name],
        icon: "i-book"
      });
    }
  });

  var currentEntry = entries[0];

  function renderSource(entry, button) {
    currentEntry = entry;
    Array.prototype.slice
      .call(sourceList.querySelectorAll(".source-item"))
      .forEach(function (item) {
        item.classList.toggle("is-active", item === button);
        item.setAttribute("aria-selected", String(item === button));
      });

    sourcePath.textContent = entry.path;
    var lines = entry.code.split("\n");
    sourceLines.textContent = lines.length + " 行";

    var fragment = document.createDocumentFragment();
    lines.forEach(function (line, index) {
      var row = document.createElement("div");
      row.className = "code-line";
      var number = document.createElement("span");
      number.className = "ln";
      number.textContent = String(index + 1);
      var code = document.createElement("code");
      code.textContent = line || " ";
      row.appendChild(number);
      row.appendChild(code);
      fragment.appendChild(row);
    });

    sourceCode.textContent = "";
    sourceCode.appendChild(fragment);
    sourceCode.parentElement.scrollTop = 0;
  }

  if (sourceList) {
    entries.forEach(function (entry, index) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "source-item" + (index === 0 ? " is-active" : "");
      button.setAttribute("role", "tab");
      button.setAttribute("aria-selected", String(index === 0));

      var icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      icon.setAttribute("class", "ico");
      var use = document.createElementNS("http://www.w3.org/2000/svg", "use");
      use.setAttribute("href", "#" + entry.icon);
      icon.appendChild(use);

      var label = document.createElement("span");
      label.textContent = entry.name;
      var count = document.createElement("small");
      count.textContent = String(entry.code.split("\n").length);

      button.appendChild(icon);
      button.appendChild(label);
      button.appendChild(count);
      button.addEventListener("click", function () {
        renderSource(entry, button);
      });
      sourceList.appendChild(button);
    });

    renderSource(entries[0], sourceList.querySelector(".source-item"));
  }

  if (copyCode) {
    copyCode.addEventListener("click", function () {
      copyText(currentEntry.code).then(function (ok) {
        toast(ok ? currentEntry.path + " 已复制" : "复制失败，请手动选择");
      });
    });
  }

  /* ---------- 目录高亮 ---------- */

  var navLinks = Array.prototype.slice.call(document.querySelectorAll(".side nav a"));
  var sections = navLinks
    .map(function (link) {
      return document.querySelector(link.getAttribute("href"));
    })
    .filter(Boolean);

  if ("IntersectionObserver" in window && sections.length) {
    var observer = new IntersectionObserver(
      function (records) {
        records.forEach(function (record) {
          if (!record.isIntersecting) return;
          navLinks.forEach(function (link) {
            link.classList.toggle(
              "is-active",
              link.getAttribute("href") === "#" + record.target.id
            );
          });
        });
      },
      { rootMargin: "-18% 0px -68% 0px", threshold: 0 }
    );
    sections.forEach(function (section) {
      observer.observe(section);
    });
  }

  /* ---------- Esc 全局兜底 ---------- */

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    document.querySelectorAll(".js-select.is-open").forEach(function (select) {
      select.classList.remove("is-open");
      var trigger = select.querySelector(".select-trigger");
      if (trigger) trigger.setAttribute("aria-expanded", "false");
    });
  });
})();
