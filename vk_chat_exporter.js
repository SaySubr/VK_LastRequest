(async () => {
  "use strict";

  const instanceKey = Symbol.for("VKChatExporter.instance");
  const databaseName = "vk-chat-exporter-v1";
  const themeStorageKey = "vk-chat-exporter:theme";
  const historyFields = new Set(["dateDivider", "loading", "error", "start", "end"]);
  const messageFields = new Set(["id", "author", "datetime", "text", "attachment", "reply", "quote", "edited", "deleted"]);
  const knownHistorySelector = "div.ConvoHistory__scrollbar";
  const knownTextSelector = "span.MessageText";
  const displayClock = /^(?:[01]?\d|2[0-3]):[0-5]\d$/u;
  const messageIdAttributes = ["data-message-id", "data-messageid", "data-msg-id", "data-msgid", "data-mid", "data-id"];
  const canScroll = (element) => /^(auto|scroll|overlay)$/u.test(getComputedStyle(element).overflowY)
    && element.clientHeight > 30 && element.getClientRects().length > 0;
  const previous = window[instanceKey];
  if (previous?.isConnected) return;

  const rows = new Map();
  const dirty = new Map();
  const listeners = new AbortController();
  const host = document.createElement("div");
  host.dataset.vkExporterVersion = "1";
  const shadow = host.attachShadow({ mode: "open" });
  window[instanceKey] = host;
  shadow.innerHTML = [
    '<style>',
    ':host{all:initial;position:fixed;right:22px;top:22px;z-index:2147483647;color-scheme:light;font:14px/1.48 system-ui,sans-serif;color:var(--ink);',
    '--ink:#182431;--muted:#586878;--surface:#fff;--tile:#f1f5fa;--line:#dce4ef;--accent:#1767c7;--pressed:#0d51a4;--accent-ink:#fff;',
    '--success:#17653d;--success-hover:#104b2d;--success-ink:#fff;--success-surface:#edf8f1;--success-line:#a4d5b6;--success-text:#145537;',
    '--lift:0 18px 58px #173a6430,0 1px 5px #00346920}',
    ':host([data-theme="dark"]){color-scheme:dark;--ink:#e7edf7;--muted:#a9bace;--surface:#172333;--tile:#223248;--line:#324863;--accent:#72aeff;--pressed:#a5cbff;--accent-ink:#0c2340;',
    '--success:#6bd597;--success-hover:#9becb4;--success-ink:#08291b;--success-surface:#18322a;--success-line:#376c54;--success-text:#a7e8bd;--lift:0 20px 60px #0007}',
    '[hidden]{display:none!important}',
    'section{box-sizing:border-box;width:min(500px,calc(100vw - 44px));max-height:calc(100dvh - 44px);overflow:auto;background:var(--surface);border:1px solid var(--line);border-radius:19px;box-shadow:var(--lift)}',
    'header{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:19px 20px 15px;border-bottom:1px solid var(--line)}',
    '.intro{display:flex;align-items:center;gap:12px}.symbol{display:grid;place-items:center;flex:none;width:38px;height:38px;border-radius:12px;background:var(--accent);color:var(--accent-ink);font-size:21px}',
    'h2,p{margin:0}h2{font-size:20px;line-height:1.18;letter-spacing:-.02em}header p{font-size:13px;color:var(--muted);margin-top:3px;overflow-wrap:anywhere}',
    '.body{padding:16px 20px 19px}.configuration{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}',
    'textarea,button,input{font:inherit;color:inherit;background:var(--tile);border:1px solid var(--line);border-radius:9px;padding:7px 10px}',
    'textarea{width:100%;min-height:110px;box-sizing:border-box;font-family:ui-monospace,monospace;resize:vertical;margin-top:8px}',
    'button{cursor:pointer;font-weight:600;min-height:36px}button:hover:not(:disabled){border-color:var(--accent)}',
    'button:focus-visible,input:focus-visible,textarea:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}',
    'button:disabled{opacity:.48;cursor:default}.primary{background:var(--accent);color:var(--accent-ink);border-color:transparent}.primary:hover:not(:disabled){background:var(--pressed);border-color:transparent}',
    '.header-actions{display:flex;align-items:center;gap:4px;flex-shrink:0}',
    '.header-button{display:grid;place-items:center;min-width:32px;min-height:32px;border-color:transparent;background:transparent;color:var(--muted);font-size:21px;line-height:1;padding:3px 7px}',
    '.header-button:hover:not(:disabled){background:var(--tile);color:var(--ink)}',
    '.row{display:flex;gap:7px;flex-wrap:wrap;margin:11px 0}.row button{flex:1 1 auto}.control-row .primary{flex-grow:1.7}',
    '.delay{display:flex;align-items:center;gap:7px;color:var(--muted);font-size:13px}.delay input{width:67px;padding:4px 7px}',
    'details{font-size:13px;color:var(--muted)}summary{cursor:pointer}details[open]{flex:1 0 100%;order:1}',
    'dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:12px 0}dl div{padding:8px 9px;border-radius:9px;background:var(--tile);min-width:0}',
    'dt{color:var(--muted);font-size:11px}dd{margin:2px 0 0;overflow-wrap:anywhere;font-weight:650;font-variant-numeric:tabular-nums}',
    '.feedback{margin-top:12px;padding:10px 11px;border:1px solid var(--line);border-radius:10px;overflow-wrap:anywhere}',
    '[data-state="finished"] :is(.symbol,.export-button:not(:disabled)){color:var(--success-ink);background:var(--success);border-color:transparent}',
    '[data-state="finished"] .export-button:hover:not(:disabled){background:var(--success-hover);border-color:transparent}',
    '[data-state="finished"] .feedback{background:var(--success-surface);border-color:var(--success-line)}',
    '[data-state="finished"] [role=status]{color:var(--success-text);font-weight:650}',
    '[data-storage]{margin-top:4px;color:var(--muted);font-size:12px}[data-storage]:empty{display:none}',
    '[data-picker]{position:fixed;inset:0;cursor:crosshair;touch-action:none}',
    '[data-outline]{position:fixed;pointer-events:none;box-sizing:border-box;border:2px solid #70d7ff;background:#70d7ff20}',
    '[data-picking]{position:fixed;bottom:20px;left:20px;right:auto;pointer-events:auto;max-width:calc(100vw - 40px);width:max-content;padding:11px;display:flex;align-items:center;gap:8px}',
    '@media(max-width:550px){:host{right:10px;top:10px}section{width:calc(100vw - 20px);max-height:calc(100dvh - 20px)}header{padding:13px 14px}.body{padding:12px 14px}dl{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '</style>',
    '<div data-picker hidden></div><div data-outline hidden></div>',
    '<section data-picking hidden><p data-prompt></p><button data-action="cancelPick">Отмена</button></section>',
    '<section aria-label="Экспорт переписки ВКонтакте"><header><div class="intro"><span class="symbol" aria-hidden="true">↓</span><div><h2>Экспорт переписки</h2><p data-selected-dialog>ВКонтакте</p></div></div>',
    '<div class="header-actions"><button class="header-button" type="button" data-action="theme" aria-label="Тёмная тема" aria-pressed="false">',
    '<span aria-hidden="true">☾</span></button><button class="header-button" data-action="close" aria-label="Закрыть" title="Закрыть">×</button></div></header><div class="body">',
    '<div class="configuration">',
    '<details data-setup><summary>Ручной профиль</summary><textarea aria-label="Профиль разметки JSON" spellcheck="false"></textarea>',
    '<div class="row"><button data-action="bind">Загрузить профиль</button></div></details>',
    '<label class="delay">Задержка, мс <input data-delay type="number" min="150" max="10000" step="50" value="800"></label></div>',
    '<div class="row control-row"><button class="primary" data-action="start">Выбрать сообщение</button><button data-action="pause">Пауза</button>',
    '<button data-action="resume">Продолжить</button><button data-action="stop">Остановить</button></div>',
    '<dl><div><dt>Сообщения</dt><dd data-stat="rows"></dd></div><div><dt>Повторы</dt><dd data-stat="duplicates"></dd></div>',
    '<div><dt>Длительность</dt><dd data-stat="elapsed"></dd></div><div><dt>Самая ранняя дата</dt><dd data-stat="first"></dd></div>',
    '<div><dt>Самая поздняя дата</dt><dd data-stat="last"></dd></div><div><dt>Шагов прокрутки</dt><dd data-stat="iterations"></dd></div></dl>',
    '<div class="row"><button class="export-button" data-action="json">Экспорт JSON</button><button class="export-button" data-action="html">Экспорт HTML</button>',
    '<button data-action="clear">Очистить</button></div>',
    '<div class="feedback"><p role="status"></p><p data-storage></p></div></div></section>',
  ].join("");
  document.documentElement.append(host);
  const profileInput = shadow.querySelector("textarea");
  const statusElement = shadow.querySelector("[role=status]");
  const storageElement = shadow.querySelector("[data-storage]");
  const delayInput = shadow.querySelector("[data-delay]");
  const picker = shadow.querySelector("[data-picker]");
  const outline = shadow.querySelector("[data-outline]");
  const pickingPanel = shadow.querySelector("[data-picking]");
  const panel = shadow.querySelector("section[aria-label]");
  const statusSymbol = panel.querySelector(".symbol");
  const selectedDialog = shadow.querySelector("[data-selected-dialog]");
  const buttons = Object.fromEntries([...shadow.querySelectorAll("button")]
    .map((button) => [button.dataset.action, button]));
  const themeIcon = buttons.theme.querySelector("span");
  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  let preferredTheme = null;
  try {
    const savedTheme = window.localStorage.getItem(themeStorageKey);
    if (savedTheme === "light" || savedTheme === "dark") preferredTheme = savedTheme;
  } catch {
    // The theme can still be changed for the current page if storage is blocked.
  }
  const stats = Object.fromEntries([...shadow.querySelectorAll("[data-stat]")]
    .map((element) => [element.dataset.stat, element]));
  function initialMetrics() {
    return {
      duplicates: 0, iterations: 0, elapsedMs: 0, discontinuities: 0,
      ambiguousFallbackGroups: 0, earliest: null, latest: null,
      minOrder: 0, maxOrder: 0, top: "unseen", bottom: "unseen", maxTextBlocks: 0,
      maxFrameSize: 0, scrollChanges: 0, idConflicts: 0,
    };
  }

  let metrics = initialMetrics();
  let profile;
  let scope;
  let identity;
  let history;
  let scroller;
  let picking;
  let selectedElement;
  let preparedLayout;
  let hovered;
  let pickTarget;
  let initialLocation;
  let reversed = false;
  let db;
  let dbEpoch = 0;
  let releaseScope;
  let flushInProgress;
  let worker;
  let controller;
  let phase = "up";
  let stepCount = 0;
  let runTimeMs = 0;
  let activeSince = 0;
  let previousKeys = new Set();
  let state = "setup";
  let requestedStop = "";
  let status = "Откройте нужный диалог, затем выберите текст любого обычного сообщения.";
  let storageStatus = "";
  let busy = false;

  const normalize = (value) => String(value ?? "").replace(/\s+/gu, " ").trim();
  const readable = (element) => normalize(element?.innerText ?? element?.textContent);
  const pad = (value) => String(value).padStart(2, "0");
  const isFieldAttribute = (name) =>
    typeof name === "string" && /^(id|datetime|title|aria-label|data-[\w-]*(?:id|mid|msg|timestamp|date|time))$/iu.test(name)
    && !/(token|cookie|password|secret|credential|authkey)/iu.test(name);
  const delay = () => Math.min(10000, Math.max(150, Number(delayInput.value) || 800));
  const clock = () => Math.round(metrics.elapsedMs + (activeSince ? performance.now() - activeSince : 0));
  const timeLabel = (timeMs) => {
    const seconds = Math.floor(timeMs / 1000);
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join(":");
  };

  function renderTheme() {
    const theme = preferredTheme ?? (systemTheme.matches ? "dark" : "light");
    const dark = theme === "dark";
    host.dataset.theme = theme;
    buttons.theme.setAttribute("aria-pressed", String(dark));
    buttons.theme.title = dark ? "Включить светлую тему" : "Включить тёмную тему";
    themeIcon.textContent = dark ? "☀︎" : "☾";
  }

  function toggleTheme() {
    preferredTheme = host.dataset.theme === "dark" ? "light" : "dark";
    try {
      window.localStorage.setItem(themeStorageKey, preferredTheme);
    } catch {
      // Keep using the selected theme in memory.
    }
    renderTheme();
  }

  function render() {
    panel.dataset.state = state;
    statusSymbol.textContent = state === "finished" ? "✓" : "↓";
    stats.rows.textContent = rows.size.toLocaleString("ru-RU");
    stats.duplicates.textContent = metrics.duplicates.toLocaleString("ru-RU");
    stats.first.textContent = metrics.earliest ?? "—";
    stats.last.textContent = metrics.latest ?? "—";
    stats.iterations.textContent = metrics.iterations.toLocaleString("ru-RU");
    stats.elapsed.textContent = timeLabel(clock());
    statusElement.textContent = status;
    storageElement.textContent = storageStatus;
    buttons.bind.disabled = busy || Boolean(profile);
    buttons.start.textContent = profile ? "Начать проход" : "Выбрать сообщение";
    buttons.start.disabled = busy || Boolean(worker) || state === "paused";
    buttons.pause.disabled = busy || !worker || Boolean(requestedStop);
    buttons.resume.disabled = busy || Boolean(worker) || state !== "paused";
    buttons.stop.disabled = busy || (worker ? Boolean(requestedStop) : state !== "paused");
    buttons.json.disabled = buttons.html.disabled = busy || !rows.size;
    buttons.clear.disabled = busy || Boolean(worker) || !profile;
    buttons.close.disabled = busy;
  }

  function validateSelector(value, label) {
    if (typeof value !== "string" || !value.trim() || value.length > 1500) {
      throw new Error("Проверьте селектор поля «" + label + "».");
    }
    document.createDocumentFragment().querySelector(value);
  }

  function validateProfile(value) {
    if (!value || !/^[a-z0-9][a-z0-9_-]{0,79}$/iu.test(value.key ?? "")
        || typeof value.key !== "string" || typeof value.dialog?.text !== "string"
        || !normalize(value.dialog.text) || normalize(value.dialog.text).length > 120) {
      throw new Error("Нужны ключ экспорта латиницей и точное имя из заголовка диалога.");
    }
    validateSelector(value.dialog.selector, "заголовок");
    validateSelector(value.history, "область ленты");
    validateSelector(value.message, "строка сообщения");
    const fields = value.fields ?? {};
    for (const [name, field] of Object.entries(fields)) {
      if ((!historyFields.has(name) && !messageFields.has(name))
          || typeof field?.selector !== "string") throw new Error("Некорректное поле: " + name);
      if (field.selector || historyFields.has(name)) validateSelector(field.selector, name);
      if (field.attribute != null && !isFieldAttribute(field.attribute)) {
        throw new Error("Проверьте атрибут поля «" + name + "».");
      }
    }
    if (!["id", "text", "attachment", "reply", "quote", "deleted"].some((name) => fields[name])) {
      throw new Error("Укажите в профиле текст, ID или другое доступное содержимое сообщения.");
    }
    const authors = value.authors ?? [];
    if (!Array.isArray(authors) || authors.length > 8) throw new Error("Проверьте список authors.");
    for (const rule of authors) {
      validateSelector(rule?.selector, "правило автора");
      if (typeof rule.name !== "string" || !normalize(rule.name)) throw new Error("Укажите имя автора.");
    }
    const scrollMode = value.scrollMode ?? "auto";
    if (!["auto", "normal", "reversed"].includes(scrollMode)) throw new Error("Проверьте scrollMode.");
    const autoMode = ["rows", "text_anchors"].includes(value.autoMode) ? value.autoMode : null;
    const textSelector = value.textSelector ?? knownTextSelector;
    if (autoMode) validateSelector(textSelector, "текст сообщения");
    return { ...value, fields, authors, scrollMode, autoMode, textSelector };
  }

  function uniqueElement(selector, label) {
    const matches = document.querySelectorAll(selector);
    if (matches.length !== 1) throw new Error("Для поля «" + label + "» нужен один элемент. Найдено: " + matches.length);
    return matches[0];
  }

  function observedSelectors(element) {
    const tag = CSS.escape(element.localName);
    const classes = Array.from(element.classList).slice(0, 10).map((name) => tag + "." + CSS.escape(name));
    const ids = messageIdAttributes.filter((name) => element.hasAttribute(name))
      .map((name) => "[" + CSS.escape(name) + "]");
    const role = element.getAttribute("role");
    const semantic = ["listitem", "article"].includes(role) ? [`[role="${role}"]`] : [];
    return [...ids, ...semantic, ...classes, ...(["article", "li", "p"].includes(tag) ? [tag] : [])];
  }

  function uniqueSelector(element) {
    const choices = observedSelectors(element);
    if (element.id) choices.unshift("#" + CSS.escape(element.id));
    for (const selector of choices) {
      if (document.querySelectorAll(selector).length === 1) return selector;
    }
    const path = [];
    for (let node = element; node?.parentElement; node = node.parentElement) {
      const peers = [...node.parentElement.children].filter((peer) => peer.localName === node.localName);
      path.unshift(CSS.escape(node.localName) + ":nth-of-type(" + (peers.indexOf(node) + 1) + ")");
      const selector = path.join(" > ");
      if (document.querySelectorAll(selector).length === 1) return selector;
    }
    throw new Error("Не удалось определить однозначный заголовок диалога.");
  }

  function matchingLeaves(root, predicate) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const hits = new Set();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node.parentElement;
      if (predicate(normalize(node.nodeValue)) && element?.getClientRects().length
          && predicate(readable(element))) hits.add(element);
    }
    return [...hits];
  }

  function titleText(element) {
    const text = readable(element);
    return text && text.length <= 120 && !displayClock.test(text)
      && !/(?:^был[аи]? |^в сети$|^наб[ие]рает|^участник|^загрузка|^назад$|^поиск$|^меню$|^звонок$)/iu.test(text) ? text : null;
  }

  function activeTitle(root) {
    const viewport = root.getBoundingClientRect();
    const candidates = new Map();
    const headings = "h1,h2,h3,h4,h5,h6,[role=heading]";
    for (let node = root, depth = 0; node?.parentElement && depth < 7; node = node.parentElement, depth += 1) {
      for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
        const box = sibling.getBoundingClientRect();
        if (box.bottom < viewport.top - 100 || box.top > viewport.top + 4
            || box.left > viewport.right || box.right < viewport.left) continue;
        const elements = [sibling, ...sibling.querySelectorAll("*")].slice(0, 180);
        for (const el of elements) {
          const label = titleText(el);
          if (!label || el.querySelector("button,input,[role=button]")
              || el.closest("button,input,[role=button]")) continue;
          const bounds = el.getBoundingClientRect();
          if (!bounds.height || bounds.height > 55 || bounds.bottom > viewport.top + 8
              || bounds.top < viewport.top - 110 || bounds.left < viewport.left - 8
              || bounds.right > viewport.right + 8) continue;
          const hint = [...el.classList, el.getAttribute("data-testid") ?? ""]
            .some((value) => /title|header.?name|dialog.?name|peer.?name/iu.test(value));
          const strength = el.matches(headings) ? 4 : hint ? 3 : (el === sibling && !el.childElementCount ? 2 : 0);
          if (!strength) continue;
          const rank = strength * 100 - depth * 5 - Math.max(0, viewport.top - bounds.bottom) / 10;
          const previous = candidates.get(label);
          if (!previous || rank > previous.rank) candidates.set(label, { el, rank });
        }
      }
    }
    const [best, next] = [...candidates.values()].sort((a, b) => b.rank - a.rank);
    return best && (!next || best.rank - next.rank >= 25) ? best.el : null;
  }

  function rowClocks(row, textSelector = profile?.textSelector ?? knownTextSelector) {
    const explicit = [...row.querySelectorAll("time[datetime]")].filter((el) =>
      el.getClientRects().length && !el.closest(textSelector));
    if (explicit.length) return explicit;
    const clocks = matchingLeaves(row, (value) => displayClock.test(value))
      .filter((element) => !element.closest(textSelector));
    if (clocks.length < 2) return clocks;
    const rightEdge = Math.max(...clocks.map((element) => element.getBoundingClientRect().right));
    return clocks.filter((element) => element.getBoundingClientRect().right >= rightEdge - 35);
  }

  function messageIdAttribute(row) {
    return messageIdAttributes.find((name) => /^-?\d+(?:[-_:]\d+)?$/u.test(row.getAttribute(name) ?? ""));
  }

  function sampled(elements, limit) {
    if (elements.length <= limit) return elements;
    return Array.from({ length: limit }, (_, index) =>
      elements[Math.round(index * (elements.length - 1) / (limit - 1))]);
  }

  function detectRows(historyRoot, bodies, picked, textSelector) {
    const candidates = new Set();
    for (const body of sampled(bodies, 16)) {
      for (let node = body.parentElement, depth = 0; node && node !== historyRoot && depth < 8;
        node = node.parentElement, depth += 1) {
        if (messageNodes(node, textSelector).length > 1) break;
        for (const selector of observedSelectors(node)) candidates.add(selector);
      }
    }
    let best;
    const knownClocks = new WeakMap();
    for (const selector of candidates) {
      const matches = [...historyRoot.querySelectorAll(selector)];
      if (!matches.length || !matches.some((row) => row.contains(picked))
          || matches.some((row) => historyRoot.contains(row.parentElement.closest(selector)))) continue;
      const sample = sampled(matches, 20);
      const described = sample.filter((row) => messageNodes(row, textSelector).length === 1).length;
      const ids = sample.map((row) => {
        const attribute = messageIdAttribute(row);
        return attribute && row.getAttribute(attribute);
      }).filter(Boolean);
      const distinct = new Set(ids).size;
      const identified = ids.length && distinct === ids.length ? ids.length / sample.length : 0;
      if (matches.length < 2 && !identified) continue;
      const valid = sample.filter((row) => {
        if (!knownClocks.has(row)) knownClocks.set(row, rowClocks(row, textSelector).length);
        return (identified && messageIdAttribute(row)) || knownClocks.get(row) === 1;
      });
      if (valid.length / sample.length < 0.75 || described < Math.min(2, sample.length)) continue;
      const score = valid.length / sample.length + Math.min(matches.length, 200) / 800
        + described / sample.length / 8 + identified / 3;
      if (!best || score > best.score) best = { selector, score };
    }
    return best?.selector ?? null;
  }

  function pickedScroller(element) {
    const candidates = [];
    for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
      if (canScroll(node)) candidates.push(node);
    }
    return candidates.find((node) => node.scrollHeight - node.clientHeight > 3)
      ?? candidates.find((node) => node.matches(knownHistorySelector)) ?? candidates[0]
      ?? element.closest(knownHistorySelector + ",[role=log]");
  }

  function inspectLayout(element, root) {
    const knownBody = element.closest(knownTextSelector);
    if (knownBody && root.contains(knownBody)) {
      return { root, textSelector: knownTextSelector,
        rowSelector: detectRows(root, messageNodes(root, knownTextSelector), knownBody, knownTextSelector) };
    }
    let best;
    for (let node = element, depth = 0; node && node !== root && depth < 5; node = node.parentElement, depth += 1) {
      if (!readable(node) || messageIdAttribute(node) || node.querySelector("time") || node.matches("time,[role=button]")) break;
      const candidates = observedSelectors(node).filter((selector) => !selector.startsWith("[data-"));
      for (const textSelector of candidates) {
        const peers = messageNodes(root, textSelector);
        if (peers.length < 2 || !peers.includes(node)) continue;
        const rowSelector = detectRows(root, peers, node, textSelector);
        if (!rowSelector) continue;
        const score = Math.min(peers.length, 100) - depth / 10;
        if (!best || score > best.score) best = { root, textSelector, rowSelector, score };
      }
    }
    if (!best) throw new Error("Строки не распознаны. Выберите текст обычного сообщения или откройте ручной профиль.");
    return best;
  }

  function messageNodes(root, selector) {
    const matches = new Set(root.querySelectorAll(selector));
    return [...matches].filter((element) => {
      for (let parent = element.parentElement; parent && parent !== root; parent = parent.parentElement) {
        if (matches.has(parent)) return false;
      }
      return true;
    });
  }

  function findScroller(root, messages) {
    let candidate;
    for (let element = messages[0]?.parentElement; root.contains(element); element = element.parentElement) {
      if (!canScroll(element) || !messages.every((row) => element.contains(row))) continue;
      if (element.scrollHeight - element.clientHeight > 3) return element;
      candidate ??= element;
    }
    if (candidate) return candidate;
    throw new Error("Прокручиваемая область не найдена. Выберите более широкую область ленты.");
  }

  function dialogRoute() {
    const params = new URLSearchParams(location.search);
    const peer = ["sel", "peer", "peer_id"].map((key) => params.get(key))
      .find((id) => /^(?:c|-)?\d+(?:_\d+)?$/u.test(id ?? ""));
    return JSON.stringify([location.pathname, peer ?? null]);
  }

  function assertDialog() {
    if (dialogRoute() !== initialLocation || !identity.isConnected || !history.isConnected
        || !scroller.isConnected || readable(identity) !== normalize(profile.dialog.text)
        || !history.contains(scroller) || !identity.getClientRects().length || !scroller.getClientRects().length) {
      throw new Error("Открытый диалог или его разметка изменились. Сбор остановлен.");
    }
  }

  function response(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function committed(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error("Транзакция прервана."));
    });
  }

  async function restore() {
    const epoch = ++dbEpoch;
    try {
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => {
        const storage = request.result;
        storage.createObjectStore("messages", { keyPath: ["scope", "key"] }).createIndex("scope", "scope");
        storage.createObjectStore("metadata");
      };
      db = await new Promise((resolve, reject) => {
        request.onblocked = () => reject(new Error("База заблокирована другой вкладкой."));
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          if (epoch !== dbEpoch) request.result.close();
          else resolve(request.result);
        };
      });
      db.onversionchange = () => {
        db?.close();
        db = undefined;
        storageStatus = "IndexedDB закрыта после смены версии. Экспорт из памяти доступен.";
        render();
      };
      const transaction = db.transaction(["messages", "metadata"], "readonly");
      const [saved, summary] = await Promise.all([
        response(transaction.objectStore("messages").index("scope").getAll(IDBKeyRange.only(scope))),
        response(transaction.objectStore("metadata").get(scope)),
        committed(transaction),
      ]);
      assertDialog();
      metrics = { ...metrics, ...summary };
      for (const record of saved) rows.set(record.key, record.message);
      storageStatus = saved.length ? "Из IndexedDB восстановлено: " + saved.length : "IndexedDB готова.";
    } catch (error) {
      dbEpoch += 1;
      db?.close();
      db = undefined;
      storageStatus = "IndexedDB недоступна. Экспорт из памяти доступен. " + error.message;
    }
  }

  function checkpoint() {
    if (!db) return Promise.resolve();
    if (flushInProgress) return flushInProgress;
    const batch = [...dirty];
    flushInProgress = (async () => {
      const transaction = db.transaction(["messages", "metadata"], "readwrite");
      const done = committed(transaction);
      const messages = transaction.objectStore("messages");
      for (const [key, message] of batch) messages.put({ scope, key, message });
      transaction.objectStore("metadata").put({ ...metrics, elapsedMs: clock() }, scope);
      await done;
      for (const [key, message] of batch) {
        if (dirty.get(key) === message) dirty.delete(key);
      }
      storageStatus = "Сохранено в IndexedDB: " + (rows.size - dirty.size);
    })().catch((error) => {
      storageStatus = "Ошибка сохранения. Сделайте экспорт из памяти. " + error.message;
    }).finally(() => {
      flushInProgress = undefined;
      render();
    });
    return flushInProgress;
  }

  async function flushLatest() {
    if (flushInProgress) await flushInProgress;
    await checkpoint();
  }

  function lockScope(key) {
    if (!navigator.locks) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      navigator.locks.request(databaseName + ":" + key, { ifAvailable: true }, (lock) => {
        if (!lock) {
          reject(new Error("Этот экспорт уже открыт в другой вкладке. Закройте его панель."));
          return;
        }
        return new Promise((release) => resolve(release));
      }).catch(reject);
    });
  }

  async function bind(settings = JSON.parse(profileInput.value)) {
    const selected = validateProfile(settings);
    const title = uniqueElement(selected.dialog.selector, "заголовок");
    const root = uniqueElement(selected.history, "область ленты");
    const found = messageNodes(root, selected.message);
    if (readable(title) !== normalize(selected.dialog.text) || root.contains(title)
        || document.body === root || document.documentElement === root) {
      throw new Error("Выберите отдельный заголовок и область сообщений нужного диалога.");
    }
    if (!found.length) throw new Error("Строки сообщений не найдены. Проверьте профиль.");
    const pane = selected.autoMode && !canScroll(root) ? root : findScroller(root, found);
    const route = dialogRoute();
    const key = JSON.stringify([route, selected.key, normalize(selected.dialog.text)]);
    releaseScope = await lockScope(key);
    if (dialogRoute() !== route || !title.isConnected || !root.isConnected || !pane.isConnected) {
      releaseScope?.();
      releaseScope = undefined;
      throw new Error("Диалог изменился при загрузке профиля.");
    }
    scope = key;
    profile = selected;
    identity = title;
    history = root;
    scroller = pane;
    initialLocation = route;
    reversed = profile.scrollMode === "reversed" ||
      (profile.scrollMode === "auto" && getComputedStyle(pane).flexDirection === "column-reverse");
    await restore();
    shadow.querySelector("[data-setup]").hidden = true;
    selectedDialog.textContent = selected.dialog.text;
    state = "ready";
    status = "Диалог выбран. Найдено строк в ленте: " + found.length + ".";
  }

  function fieldNodes(root, name) {
    const field = profile.fields[name];
    return !field ? [] : field.selector ? [...root.querySelectorAll(field.selector)] : [root];
  }

  function fieldValue(element, field) {
    if (!element) return "";
    if (field?.attribute) return normalize(element.getAttribute(field.attribute));
    const value = element.innerText ?? element.textContent ?? "";
    return value.replace(/\r\n?/gu, "\n").trim();
  }

  function fieldText(root, name) {
    return fieldValue(fieldNodes(root, name)[0], profile.fields[name]);
  }

  function marker(root, name) {
    return fieldNodes(root, name).some((element) =>
      element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible");
  }

  function dateParts(year, month, day) {
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== month - 1
        || date.getUTCDate() !== Number(day)) return null;
    return year + "-" + pad(month) + "-" + pad(day);
  }

  const months = ["янв", "фев", "мар", "апр", "ма", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

  function parseDate(value) {
    const source = normalize(value).toLocaleLowerCase("ru-RU").replace(/([а-яё.])(?=\d{4}\b)/gu, "$1 ");
    const iso = source.match(/(?:^|\s)(\d{4})-(\d{2})-(\d{2})(?=$|[\s,t])/u);
    if (iso) return dateParts(...iso.slice(1).map(Number));
    const numeric = source.match(/(?:^|\s)(\d{1,2})[./](\d{1,2})[./](\d{4})(?=$|[\s,.])/u);
    if (numeric) return dateParts(Number(numeric[3]), Number(numeric[2]), Number(numeric[1]));
    const written = source.match(/(?:^|\s)(\d{1,2})\s+([а-яё]+)\.?\s+(\d{4})(?=$|[\s,.])/u);
    if (!written) return null;
    const month = months.findIndex((prefix) => written[2].startsWith(prefix));
    return month < 0 ? null : dateParts(Number(written[3]), month + 1, Number(written[1]));
  }

  function parseTimestamp(value, divider) {
    const raw = normalize(value);
    const dividerDate = parseDate(divider);
    if (/^\d{10}(?:\d{3})?$/u.test(raw) && /timestamp/iu.test(profile.fields.datetime?.attribute ?? "")) {
      const instant = new Date(Number(raw) * (raw.length === 10 ? 1000 : 1));
      if (!Number.isNaN(instant.valueOf())) {
        const timestamp = instant.toISOString();
        return { date: timestamp.slice(0, 10), timestamp };
      }
    }
    const ownDate = parseDate(raw);
    const date = ownDate ?? dividerDate;
    const time = raw.match(/(?:^|[\sT,])([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(\.\d{1,3})?)?(?=$|[\sZz+-])/u);
    if (!date || !time) return { date, timestamp: null };
    const zone = ownDate ? raw.match(/(?:Z|[+-](?:0\d|1[0-4]):?[0-5]\d)$/iu)?.[0] : "";
    const offset = zone?.length === 5 ? zone.slice(0, 3) + ":" + zone.slice(3) : zone?.toUpperCase() ?? "";
    const suffix = time[3] ? ":" + time[3] + (time[4] ?? "") : "";
    return { date, timestamp: date + "T" + pad(time[1]) + ":" + time[2] + suffix + offset };
  }

  function authorFor(element) {
    const explicit = normalize(fieldText(element, "author"));
    if (explicit) return explicit;
    const matched = new Set(profile.authors.filter((rule) => element.matches(rule.selector))
      .map((rule) => normalize(rule.name)));
    return matched.size === 1 ? matched.values().next().value : null;
  }

  function attachmentFor(element) {
    const media = element.matches("img,video,audio,a,svg,object,embed") ? element
      : element.querySelector("video,audio,img,object,embed,a,svg");
    const tag = media?.localName;
    const mime = media?.getAttribute("type") ?? media?.querySelector("source[type]")?.getAttribute("type");
    const mimeType = /^(image|video|audio|application|text)\/[a-z0-9.+-]+$/iu.test(mime ?? "") ? mime : null;
    const type = mimeType?.split("/")[0]
      ?? ({ img: "image", video: "video", audio: "audio", a: "link", svg: "graphic", object: "file", embed: "file" })[tag]
      ?? "unknown";
    return { type, label: fieldValue(element, profile.fields.attachment)
      || normalize(media?.getAttribute("alt") ?? media?.getAttribute("aria-label")) || null, mimeType };
  }

  function autoEnvelope(body) {
    let envelope = body;
    for (let node = body.parentElement, depth = 0; node && node !== scroller && depth < 8;
      node = node.parentElement, depth += 1) {
      if (messageNodes(node, profile.textSelector).length !== 1) break;
      const clocks = rowClocks(node).length;
      if (clocks > 1) break;
      if (messageIdAttribute(node)) return node;
      if (clocks === 1) envelope = node;
    }
    return envelope;
  }

  function autoDividers(envelopes) {
    const bounds = scroller.getBoundingClientRect();
    const heading = (value) => /^(?:сегодня|вчера|\d{1,2}\s+[а-яё]+\.?|\d{1,2}\s+[а-яё]+\.?\s*\d{4}(?:\s+г(?:\.|ода)?)?|\d{1,2}[./]\d{1,2}[./]\d{4}|\d{4}-\d{2}-\d{2})$/iu.test(value);
    const dividers = new Set(matchingLeaves(scroller, heading));
    for (const year of matchingLeaves(scroller, (value) => /^\d{4}(?:\s+г\.?)?$/u.test(value))) {
      for (let node = year.parentElement, depth = 0; node && node !== scroller && depth < 2;
        node = node.parentElement, depth += 1) {
        if (heading(readable(node))) {
          dividers.add(node);
          break;
        }
      }
    }
    return [...dividers].filter((element) => {
      const rect = element.getBoundingClientRect();
      const midpoint = rect.left + rect.width / 2;
      return Math.abs(midpoint - (bounds.left + bounds.width / 2)) <= bounds.width * 0.19
        && !envelopes.some((row) => row.contains(element));
    });
  }

  function autoMessage(element, envelope, divider, fromText) {
    const clocks = rowClocks(envelope);
    const clock = clocks.length === 1 ? clocks[0] : null;
    const timeLabel = clock ? readable(clock) : null;
    const preciseTime = [clock?.getAttribute("datetime"), envelope.getAttribute("datetime"), clock?.getAttribute("title"),
      clock?.parentElement?.getAttribute("title"), clock?.getAttribute("aria-label")]
      .find((value) => value && parseDate(value) && /\d{1,2}:\d{2}/u.test(value));
    const timeText = normalize(preciseTime ?? timeLabel) || null;
    const { date, timestamp } = parseTimestamp(timeText, divider);
    const bodyNodes = [...envelope.querySelectorAll(profile.textSelector)];
    const forwarded = matchingLeaves(envelope, (value) => /^\d+\s+пересланн[а-яё]+\s+сообщени[а-яё]+$/iu.test(value))
      .filter((node) => !node.closest(profile.textSelector));
    const quoteTop = forwarded.length ? Math.min(...forwarded.map((node) => node.getBoundingClientRect().top)) : Infinity;
    const body = fromText && element.getBoundingClientRect().top < quoteTop ? element
      : bodyNodes.find((node) => node.getBoundingClientRect().top < quoteTop);
    const text = body ? fieldValue(body) || [...body.querySelectorAll("img[alt]")]
      .map((image) => image.getAttribute("alt")).join("") : "";
    const authors = new Set();
    for (const node of [envelope, ...envelope.querySelectorAll("[data-author-name],[data-sender-name],[rel=author],[itemprop=author],[class]")]) {
      if (node !== envelope && node.closest(profile.textSelector)) continue;
      const author = normalize(node.getAttribute("data-author-name") ?? node.getAttribute("data-sender-name"))
        || (node !== envelope && (node.matches("[rel=author],[itemprop=author]")
          || [...node.classList].some((name) => /(?:^|[-_])(?:sender|author)(?:[-_]|[A-Z]|$)/u.test(name))
          || [...node.classList].some((name) => /(?:Sender|Author)(?:Name|Title|__name|$)/u.test(name))) ? readable(node) : "");
      if (author && author.length <= 96 && !displayClock.test(author)) authors.add(author);
    }
    const author = authors.size === 1 ? authors.values().next().value : null;
    const idField = messageIdAttribute(envelope);
    const id = idField ? normalize(envelope.getAttribute(idField)) || null : null;
    const attachments = [...envelope.querySelectorAll("img,video,audio")].filter((media) => {
      if (media.closest(profile.textSelector)) return false;
      if (media.localName !== "img") return true;
      const rect = media.getBoundingClientRect();
      return rect.width >= 44 && rect.height >= 44;
    }).map(attachmentFor);
    const supplied = (attribute, label) => [...envelope.querySelectorAll(`[${attribute}],[aria-label]`)]
      .filter((node) => node.hasAttribute(attribute) || label.test(node.getAttribute("aria-label") ?? ""))
      .map((node) => fieldValue(node)).filter(Boolean);
    const quotes = [...new Set([...(forwarded.length ? bodyNodes.filter((node) => node !== body)
      .map((node) => fieldValue(node)).filter(Boolean) : []), ...supplied("data-quote", /^Цитата(?:\b|\s|$)/iu)])];
    const replies = supplied("data-reply", /^Ответ(?:\b|\s|$)/iu);
    const visibleFlag = (name, label) => {
      const explicit = envelope.getAttribute("data-" + name);
      if (explicit === "true" || explicit === "1") return true;
      if (explicit === "false" || explicit === "0") return false;
      const hits = [...envelope.querySelectorAll("[aria-label],[title]")];
      return hits.some((node) => !node.closest(profile.textSelector) && (
        label.test(normalize(node.getAttribute("aria-label"))) || label.test(normalize(node.getAttribute("title")))))
        ? true : null;
    };
    const edited = visibleFlag("edited", /^(?:изменено|отредактировано)$/iu);
    const deleted = visibleFlag("deleted", /^сообщение удалено$/iu);
    if (!id && !text && !attachments.length && !quotes.length && !replies.length && !deleted) return null;
    return { id, author, timestamp, date, dateText: divider, timeText, text, attachments,
      captureKind: fromText ? "text_anchor" : "row",
      replies, quotes, edited, deleted };
  }

  function readMessage(element, divider) {
    const fallbackId = messageIdAttribute(element);
    const id = normalize(fieldText(element, "id")) || (fallbackId ? element.getAttribute(fallbackId) : null);
    const author = authorFor(element);
    const timeText = normalize(fieldText(element, "datetime")) || null;
    const { date, timestamp } = parseTimestamp(timeText, divider);
    const text = fieldText(element, "text");
    const attachments = fieldNodes(element, "attachment").map(attachmentFor);
    const replies = fieldNodes(element, "reply").map((node) => fieldValue(node, profile.fields.reply)).filter(Boolean);
    const quotes = fieldNodes(element, "quote").map((node) => fieldValue(node, profile.fields.quote)).filter(Boolean);
    const edited = profile.fields.edited ? marker(element, "edited") : null;
    const deleted = profile.fields.deleted ? marker(element, "deleted") : null;
    if (!id && !text && !attachments.length && !replies.length && !quotes.length && !deleted) return null;
    return { id, author, timestamp, date, dateText: divider, timeText, text, attachments, replies, quotes, edited, deleted };
  }

  function composeKey(message) {
    return JSON.stringify([message.author, message.timeText, message.text,
      message.attachments, message.replies, message.quotes, message.deleted]);
  }

  function merge(previous, current) {
    const keepPreviousText = previous.edited === true && current.edited !== true;
    const edited = previous.edited === true || current.edited === true ? true : current.edited ?? previous.edited;
    const deleted = previous.deleted === true || current.deleted === true ? true : current.deleted ?? previous.deleted;
    return {
      ...previous,
      author: previous.author ?? current.author,
      date: previous.date ?? current.date,
      timestamp: previous.timestamp ?? current.timestamp,
      timeText: previous.timeText ?? current.timeText,
      dateText: previous.dateText ?? current.dateText,
      text: keepPreviousText ? previous.text : current.text || previous.text,
      attachments: current.attachments.length ? current.attachments : previous.attachments,
      replies: current.replies.length ? current.replies : previous.replies,
      quotes: current.quotes.length ? current.quotes : previous.quotes,
      ...(current.captureKind === "row" ? { captureKind: "row" } : {}),
      edited,
      deleted,
    };
  }

  function put(key, message, position) {
    const next = { ...message, position };
    rows.set(key, next);
    dirty.set(key, next);
    metrics.minOrder = Math.min(metrics.minOrder, position);
    metrics.maxOrder = Math.max(metrics.maxOrder, position);
    if (next.date) {
      if (!metrics.earliest || next.date < metrics.earliest) metrics.earliest = next.date;
      if (!metrics.latest || next.date > metrics.latest) metrics.latest = next.date;
    }
  }

  function fillOrder(frame) {
    let index = 0;
    while (index < frame.length) {
      const entry = frame[index];
      if (rows.has(entry.key)) {
        const previous = rows.get(entry.key);
        const merged = merge(previous, entry.message);
        if (JSON.stringify(merged) !== JSON.stringify(previous)) put(entry.key, merged, previous.position);
        index += 1;
        continue;
      }
      const start = index;
      while (index < frame.length && !rows.has(frame[index].key)) index += 1;
      const count = index - start;
      const before = rows.get(frame[start - 1]?.key)?.position;
      const after = rows.get(frame[index]?.key)?.position;
      let gap = 1024;
      let base;
      if (before != null && after != null && before < after) {
        gap = (after - before) / (count + 1);
        base = before;
      } else if (after != null) {
        base = after - (count + 1) * gap;
      } else {
        base = before ?? (phase === "up" ? metrics.minOrder - (count + 1) * gap : metrics.maxOrder);
      }
      for (let offset = 0; offset < count; offset += 1) {
        const item = frame[start + offset];
        put(item.key, item.message, base + (offset + 1) * gap);
      }
    }
  }

  function scan() {
    assertDialog();
    const automatic = Boolean(profile.autoMode);
    const bodies = automatic ? messageNodes(scroller, profile.textSelector) : [];
    metrics.maxTextBlocks = Math.max(metrics.maxTextBlocks, bodies.length);
    const selected = messageNodes(history, profile.message).filter((node) => scroller.contains(node));
    const wholeRows = new Set(profile.autoMode === "rows"
      ? selected.filter((node) => messageIdAttribute(node) || rowClocks(node).length <= 1) : []);
    const consistentText = (body) => {
      for (let node = body; node && node !== scroller; node = node.parentElement) {
        if (wholeRows.has(node)) return false;
      }
      return true;
    };
    const capturedEnvelopes = new Set(wholeRows);
    const shape = automatic ? [
      ...[...wholeRows].map((element) => ({ element, envelope: element, fromText: false })),
      ...bodies.filter(consistentText).flatMap((element) => {
        const envelope = autoEnvelope(element);
        if (capturedEnvelopes.has(envelope)) return [];
        capturedEnvelopes.add(envelope);
        return [{ element, envelope, fromText: true }];
      }),
    ] : selected.map((element) => ({ element }));
    const envelopes = automatic ? [...new Set(shape.map(({ envelope }) => envelope))] : [];
    const dividerNodes = automatic ? autoDividers(envelopes)
      : fieldNodes(history, "dateDivider").filter((node) => scroller.contains(node));
    const entries = [
      ...shape.map((entry) => ({ ...entry, divider: false })),
      ...dividerNodes.map((element) => ({ element, divider: true })),
    ].filter(({ element }) => element.getClientRects().length)
      .map((entry) => ({ ...entry, top: entry.element.getBoundingClientRect().top }))
      .sort((a, b) => a.top - b.top || (a.divider === b.divider ? 0 : a.divider ? -1 : 1));
    const frame = [];
    const frameKeys = new Set();
    const repetitions = new Map();
    const nearbyFallback = new Map();
    for (const key of previousKeys) {
      if (!key.startsWith("fallback:")) continue;
      const [, tuple, occurrence] = JSON.parse(key.slice("fallback:".length));
      const lookup = JSON.stringify([tuple, occurrence]);
      nearbyFallback.set(lookup, nearbyFallback.has(lookup) ? null : key);
    }
    const items = [];
    const idBodies = new Map();
    const repeatedIds = new Set();
    let divider = null;
    for (const entry of entries) {
      if (entry.divider) {
        divider = normalize(fieldValue(entry.element, profile.fields.dateDivider)) || null;
        continue;
      }
      const message = automatic ? autoMessage(entry.element, entry.envelope, divider, entry.fromText)
        : readMessage(entry.element, divider);
      if (!message) continue;
      items.push(message);
      if (message.id != null) {
        const previous = idBodies.get(message.id);
        if (previous !== undefined && previous !== message.text && previous && message.text) repeatedIds.add(message.id);
        if (message.text) idBodies.set(message.id, message.text);
      }
    }
    metrics.idConflicts = Math.max(metrics.idConflicts, repeatedIds.size);
    for (const message of items) {
      if (repeatedIds.has(message.id)) message.id = null;
      let key = "id:" + message.id;
      const byId = message.id == null ? null : rows.get(key);
      if (byId?.timestamp && message.timestamp && byId.timestamp !== message.timestamp && byId.text !== message.text) {
        message.id = null;
        metrics.idConflicts += 1;
      }
      if (message.id == null) {
        const tuple = composeKey(message);
        const day = message.date ?? message.dateText;
        const group = JSON.stringify([day, tuple]);
        const occurrence = (repetitions.get(group) ?? 0) + 1;
        repetitions.set(group, occurrence);
        key = "fallback:" + JSON.stringify([day, tuple, occurrence]);
        if (message.date) {
          const undatedKey = "fallback:" + JSON.stringify([null, tuple, occurrence]);
          const previous = rows.get(undatedKey);
          if (!rows.has(key) && previous && (previous.date === message.date
              || (!previous.date && previousKeys.has(undatedKey)))) key = undatedKey;
        } else if (!day && !rows.has(key)) {
          const nearby = nearbyFallback.get(JSON.stringify([tuple, occurrence]));
          if (nearby && !frameKeys.has(nearby)) key = nearby;
        }
        if (occurrence > 1 && !rows.has(key)) metrics.ambiguousFallbackGroups += 1;
      }
      if (rows.has(key) || frameKeys.has(key)) metrics.duplicates += 1;
      if (frameKeys.has(key)) continue;
      frameKeys.add(key);
      frame.push({ key, message });
    }
    metrics.maxFrameSize = Math.max(metrics.maxFrameSize, frame.length);
    if (frame.length) {
      if (previousKeys.size && !frame.some(({ key }) => previousKeys.has(key))) metrics.discontinuities += 1;
      previousKeys = frameKeys;
    }
    fillOrder(frame);
    render();
    const key = phase === "up" ? frame[0]?.key ?? "" : frame.at(-1)?.key ?? "";
    const edgeBodies = phase === "up" ? bodies.slice(0, 4) : bodies.slice(-4);
    const signature = JSON.stringify([key, edgeBodies.map((node) => readable(node).slice(0, 120))]);
    return { key, signature };
  }

  function wait(milliseconds, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", cancel);
        resolve();
      }, milliseconds);
      function cancel() {
        clearTimeout(timer);
        reject(signal.reason);
      }
      signal.addEventListener("abort", cancel, { once: true });
    });
  }

  function scrollPosition() {
    const span = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    return {
      span,
      position: Math.min(span, Math.max(0, reversed ? span + scroller.scrollTop : scroller.scrollTop)),
    };
  }

  function atBoundary({ position, span }, direction) {
    return direction === "up" ? position <= 2 : span - position <= 2;
  }

  function scrollTo(position, span) {
    assertDialog();
    scroller.scrollTo({ top: reversed ? position - span : position, behavior: "instant" });
  }

  async function traverse(signal) {
    let pendingScan;
    let recentMutation = performance.now();
    let lastCheckpoint = recentMutation;
    let edgeFailures = 0;
    let stalled = 0;
    let loadingFailures = 0;
    let observerFailure;
    const observer = new MutationObserver(() => {
      recentMutation = performance.now();
      if (pendingScan || signal.aborted) return;
      pendingScan = setTimeout(() => {
        pendingScan = undefined;
        if (signal.aborted) return;
        try {
          scan();
        } catch (error) {
          observerFailure = error;
          controller?.abort();
        }
      }, 50);
    });
    try {
      assertDialog();
      if (!canScroll(scroller)) {
        scan();
        metrics.top = metrics.bottom = "no_scroll_container";
        return "Текущий фрагмент собран. Прокручиваемый контейнер не найден.";
      }
      observer.observe(history, { subtree: true, childList: true, characterData: true,
        attributes: true, attributeFilter: [...new Set(["class", "datetime", ...Object.values(profile.fields)
          .map(({ attribute }) => attribute).filter(Boolean), ...messageIdAttributes])] });
      while (stepCount < 12000 && runTimeMs + performance.now() - activeSince < 3 * 60 * 60 * 1000) {
        signal.throwIfAborted();
        const edgeBefore = scan();
        const before = scrollPosition();
        const rowCountBefore = rows.size;
        const onEdge = atBoundary(before, phase);
        const markerName = phase === "up" ? "start" : "end";
        const step = Math.max(20, scroller.clientHeight * 0.6);
        const direction = phase === "up" ? -1 : 1;
        status = phase === "up" ? "Сбор от текущей позиции к ранним сообщениям." : "Обратный проход к свежим сообщениям.";
        if (profile.autoMode === "text_anchors") status += " Используются видимые текстовые элементы.";
        if (onEdge) status += " Проверка края ленты.";
        if (onEdge && edgeFailures > 0 && before.span > 3 && !marker(history, markerName)
            && !marker(history, "loading") && !marker(history, "error")) {
          const away = Math.min(before.span, Math.max(25, step * 0.7));
          scrollTo(phase === "up" ? away : before.span - away, before.span);
          await wait(140, signal);
          scan();
        }
        if (!marker(history, "loading") && !marker(history, "error")) {
          const current = scrollPosition();
          scrollTo(Math.max(0, Math.min(current.span, current.position + direction * step)), current.span);
        }
        metrics.iterations += 1;
        stepCount += 1;
        render();
        const stepDelay = delay();
        const waitStart = performance.now();
        const edgeWait = Math.min(6000, 2100 + edgeFailures * 650);
        const minimum = onEdge ? Math.max(stepDelay, edgeWait) : stepDelay;
        const timeout = Math.max(minimum + 1500, 4500);
        while (performance.now() - waitStart < timeout) {
          await wait(Math.min(150, stepDelay), signal);
          assertDialog();
          const settled = performance.now() - recentMutation >= Math.min(330, stepDelay);
          if (performance.now() - waitStart >= minimum && settled && !marker(history, "loading")) break;
        }
        const edgeAfter = scan();
        const after = scrollPosition();
        if (performance.now() - lastCheckpoint >= 5000) {
          lastCheckpoint = performance.now();
          void checkpoint();
        }
        if (marker(history, "error") || marker(history, "loading") || !edgeAfter.key) {
          loadingFailures += 1;
          if (loadingFailures >= 4) throw new Error("Лента не загрузилась после нескольких попыток.");
          status = "Ожидание ленты. Попытка " + loadingFailures + " из 4.";
          render();
          await wait(700 * loadingFailures, signal);
          continue;
        }
        loadingFailures = 0;
        const stableEdge = onEdge && atBoundary(after, phase) && edgeBefore.signature === edgeAfter.signature
          && Math.abs(before.span - after.span) <= 2 && rows.size === rowCountBefore;
        edgeFailures = stableEdge ? edgeFailures + 1 : 0;
        const explicitEdge = atBoundary(after, phase) && marker(history, markerName);
        const attempts = 4;
        if (explicitEdge || edgeFailures >= attempts) {
          const result = explicitEdge ? "marker" : after.span <= 3 ? "no_scroll_range" : "stable_scroll_boundary";
          if (phase === "down") {
            metrics.bottom = result;
            return metrics.scrollChanges
              ? "Оба прохода закончены. Полнота истории не подтверждена."
              : "Собран текущий фрагмент. Новых сообщений при прокрутке не появилось.";
          }
          metrics.top = result;
          phase = "down";
          edgeFailures = 0;
          stalled = 0;
          continue;
        }
        const moving = Math.abs(before.position - after.position) > 2
          || Math.abs(before.span - after.span) > 2 || edgeBefore.signature !== edgeAfter.signature || rows.size > rowCountBefore;
        if (moving) metrics.scrollChanges += 1;
        stalled = moving || atBoundary(after, phase) ? 0 : stalled + 1;
        if (stalled >= 6) throw new Error("Прокрутка перестала продвигаться. Проверьте область ленты.");
      }
      throw new Error("Достигнут лимит в 12 000 итераций или 3 часа активного сбора.");
    } catch (error) {
      throw observerFailure ?? error;
    } finally {
      observer.disconnect();
      clearTimeout(pendingScan);
    }
  }

  function start(resume) {
    if (worker || !profile || busy) return;
    assertDialog();
    if (!resume) {
      phase = "up";
      stepCount = 0;
      runTimeMs = 0;
      previousKeys.clear();
      metrics.top = metrics.bottom = "unseen";
      metrics.scrollChanges = 0;
    }
    state = "running";
    requestedStop = "";
    const run = new AbortController();
    controller = run;
    activeSince = performance.now();
    const ticker = setInterval(render, 1000);
    worker = (async () => {
      try {
        status = await traverse(run.signal);
        state = metrics.scrollChanges || metrics.top === "marker" && metrics.bottom === "marker" ? "finished" : "partial";
      } catch (error) {
        state = requestedStop === "paused" ? "paused" : "stopped";
        status = requestedStop === "paused" ? "Пауза."
          : requestedStop === "stopped" ? "Сбор остановлен." : error.message;
      } finally {
        clearInterval(ticker);
        runTimeMs += performance.now() - activeSince;
        metrics.elapsedMs = clock();
        activeSince = 0;
        controller = undefined;
        await flushLatest();
        worker = undefined;
        requestedStop = "";
        render();
      }
    })();
    render();
  }

  const pickInstructions = {
    message: "Щёлкните по тексту сообщения. Esc — отмена.",
    history: "Выберите прокручиваемую ленту. ↑ — родитель, ↓ — обратно.",
    title: "Щёлкните по названию диалога над лентой.",
  };

  function showPicker(stage) {
    picking = stage;
    hovered = pickTarget = null;
    outline.hidden = true;
    pickingPanel.querySelector("[data-prompt]").textContent = pickInstructions[stage];
    panel.hidden = true;
    picker.hidden = pickingPanel.hidden = false;
  }

  function closePicker() {
    picking = null;
    hovered = pickTarget = null;
    outline.hidden = picker.hidden = pickingPanel.hidden = true;
    panel.hidden = false;
  }

  function highlight(element) {
    pickTarget = element;
    const rect = element?.getBoundingClientRect();
    outline.hidden = !rect;
    if (rect) Object.assign(outline.style, {
      left: rect.left + "px", top: rect.top + "px",
      width: rect.width + "px", height: rect.height + "px",
    });
  }

  function pointed(event) {
    return document.elementsFromPoint(event.clientX, event.clientY).find((element) => element !== host) ?? null;
  }

  function selecting(event) {
    const next = pointed(event);
    if (next === hovered) return;
    hovered = next;
    highlight(picking === "message" ? next?.closest(knownTextSelector) ?? next : next);
  }

  async function selectLayout(title) {
    const { root, rowSelector, textSelector } = preparedLayout;
    const label = titleText(title);
    if (!label || root.contains(title) || title.contains(root)) {
      throw new Error("Выберите отдельное название диалога в шапке.");
    }
    const settings = { key: "chat", dialog: { selector: uniqueSelector(title), text: label },
      history: uniqueSelector(root), message: rowSelector ?? textSelector, textSelector,
      fields: { text: { selector: rowSelector ? textSelector : "" } },
      autoMode: rowSelector ? "rows" : "text_anchors" };
    closePicker();
    preparedLayout = selectedElement = undefined;
    busy = true;
    status = "Настраиваю экспорт выбранного диалога.";
    render();
    try {
      await bind(settings);
    } finally {
      busy = false;
      render();
    }
    start(false);
  }

  picker.addEventListener("pointermove", selecting, { signal: listeners.signal });
  picker.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    selecting(event);
    const element = pickTarget;
    if (!element || !picking || busy) return;
    try {
      if (picking === "title") {
        await selectLayout(element);
        return;
      }
      if (picking === "message") selectedElement = element;
      const root = picking === "history" ? element : pickedScroller(element);
      if (!root || !root.contains(selectedElement) || root === selectedElement || root === document.body
          || root === document.documentElement) {
        showPicker("history");
        return;
      }
      preparedLayout = inspectLayout(selectedElement, root);
      const title = activeTitle(root);
      if (title) await selectLayout(title);
      else showPicker("title");
    } catch (error) {
      closePicker();
      status = error.message;
      shadow.querySelector("[data-setup]").open = true;
      render();
    }
  }, { signal: listeners.signal });
  document.addEventListener("keydown", (event) => {
    if (!picking) return;
    if (event.key === "Escape") closePicker();
    else if (picking === "history" && event.key === "ArrowUp") highlight(pickTarget?.parentElement ?? pickTarget);
    else if (picking === "history" && event.key === "ArrowDown" && hovered) highlight(hovered);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true, signal: listeners.signal });

  function startFromPanel() {
    if (profile) start(false);
    else showPicker("message");
  }

  function stop(nextState) {
    if (!worker && state === "paused" && nextState === "stopped") {
      state = "stopped";
      status = "Сбор остановлен.";
      render();
      return;
    }
    if (controller) {
      requestedStop = nextState;
      controller.abort();
      render();
    }
  }

  function snapshot() {
    const messages = [...rows.values()].sort((a, b) => a.position - b.position
      || (a.timestamp ?? "").localeCompare(b.timestamp ?? ""));
    return {
      schemaVersion: 1,
      source: "vk_dom",
      exportedAt: new Date().toISOString(),
      dialog: { key: profile.key, name: profile.dialog.text },
      counts: {
        uniqueMessages: messages.length, duplicatesObserved: metrics.duplicates,
        withoutId: messages.filter(({ id }) => id === null).length,
        withoutAuthor: messages.filter(({ author }) => author === null).length,
        withoutTimestamp: messages.filter(({ timestamp }) => timestamp === null).length,
        capturedFromTextAnchors: messages.filter(({ captureKind }) => captureKind === "text_anchor").length,
        iterations: metrics.iterations, activeMilliseconds: clock(),
      },
      coverage: {
        complete: null, state, oldestEdge: metrics.top, newestEdge: metrics.bottom,
        captureMode: profile.autoMode ?? "manual_profile",
        maximumMountedMessages: metrics.maxFrameSize, observedScrollChanges: metrics.scrollChanges,
        messageIdConflictsObserved: metrics.idConflicts,
        maximumMountedTextBlocks: metrics.maxTextBlocks,
        earliestObservedDate: metrics.earliest, latestObservedDate: metrics.latest,
        framesWithoutOverlap: metrics.discontinuities, fallbackCollisionsObserved: metrics.ambiguousFallbackGroups,
        messageOrder: "reconstructed_visual_order",
      },
      messages,
    };
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/gu, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  function htmlFor(payload) {
    const e = escapeHtml;
    const articles = payload.messages.map((message) => {
      const when = message.timestamp || [message.date ?? message.dateText, message.timeText].filter(Boolean).join(" ");
      const annotations = [];
      if (message.edited) annotations.push("изменено");
      if (message.deleted) annotations.push("отметка об удалении");
      const metadata = [when || "Дата и время неизвестны", ...annotations].map(e).join(" · ");
      const blocks = [
        ...message.replies.map((reply) => "<blockquote>Ответ · " + e(reply) + "</blockquote>"),
        ...message.quotes.map((quote) => "<blockquote>Цитата · " + e(quote) + "</blockquote>"),
        ...message.attachments.map(({ type, label }) => {
          const names = { image: "изображение", video: "видео", audio: "аудио", link: "ссылка",
            graphic: "графика", file: "файл", application: "файл", text: "текстовый файл", unknown: "тип не определён" };
          return "<p>Вложение · " + e(names[type] ?? type) + (label ? " · " + e(label) : "") + "</p>";
        }),
      ];
      return "<article><strong>" + e(message.author ?? "Автор неизвестен") + "</strong> <time>" + metadata
        + "</time><div class='message'>" + e(message.text) + "</div>" + blocks.join("") + "</article>";
    });
    return [
      '<!doctype html><html lang="ru"><meta charset="utf-8">',
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">",
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<title>Переписка ВКонтакте</title>',
      '<style>html{color-scheme:dark}body{max-width:760px;margin:2rem auto;padding:0 1rem;background:#1a1b22;color:#eef;font:16px/1.5 system-ui}',
      'article{background:#242633;border-radius:10px;padding:.85rem 1rem;margin:.75rem 0;overflow-wrap:anywhere}',
      'time,blockquote{color:#bdc4da}.message,blockquote{white-space:pre-wrap}</style>',
      "<h1>" + e(payload.dialog.name) + "</h1><p>Сообщений: " + payload.counts.uniqueMessages
        + ". Полнота истории не подтверждена.</p><main>",
      ...articles,
      "</main></html>",
    ].join("\n");
  }

  function download(format) {
    const payload = snapshot();
    const content = format === "json" ? JSON.stringify(payload, null, 2) : htmlFor(payload);
    const url = URL.createObjectURL(new Blob([content], {
      type: format === "json" ? "application/json;charset=utf-8" : "text/html;charset=utf-8",
    }));
    try {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "vk-" + profile.key + "-" + new Date().toISOString().replaceAll(":", "-") + "." + format;
      shadow.append(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
      }
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  async function clear() {
    if (!window.confirm("Очистить собранные данные и контрольную точку этого диалога?")) return;
    if (flushInProgress) await flushInProgress;
    if (db) {
      const transaction = db.transaction(["messages", "metadata"], "readwrite");
      const store = transaction.objectStore("messages");
      const cursor = store.index("scope").openKeyCursor(IDBKeyRange.only(scope));
      cursor.onsuccess = () => {
        if (!cursor.result) return;
        store.delete(cursor.result.primaryKey);
        cursor.result.continue();
      };
      transaction.objectStore("metadata").delete(scope);
      await committed(transaction);
    }
    rows.clear();
    dirty.clear();
    previousKeys.clear();
    metrics = initialMetrics();
    state = "ready";
    status = "Собранные данные очищены.";
    storageStatus = db ? "Контрольная точка удалена." : "Очистка в памяти.";
  }

  async function close() {
    stop("stopped");
    if (worker) await worker;
    if (profile) await flushLatest();
    listeners.abort();
    db?.close();
    db = undefined;
    releaseScope?.();
    releaseScope = undefined;
    rows.clear();
    dirty.clear();
    previousKeys.clear();
    host.remove();
    delete window[instanceKey];
  }

  const actions = {
    bind, start: startFromPanel, pause: () => stop("paused"), resume: () => start(true),
    stop: () => stop("stopped"), json: () => download("json"), html: () => download("html"), clear, close,
    cancelPick: closePicker, theme: toggleTheme,
  };
  shadow.addEventListener("click", async (event) => {
    const button = event.target.closest("button");
    const action = button?.dataset.action;
    if (!action || button.disabled) return;
    const exclusive = ["bind", "clear", "close"].includes(action);
    if (exclusive) {
      busy = true;
      render();
    }
    try {
      await actions[action]();
    } catch (error) {
      status = error.message;
    } finally {
      if (exclusive) busy = false;
      render();
    }
  }, { signal: listeners.signal });
  window.addEventListener("pagehide", () => {
    controller?.abort();
    if (profile) void checkpoint();
  }, { signal: listeners.signal });
  systemTheme.addEventListener("change", renderTheme, { signal: listeners.signal });
  renderTheme();
  render();
})();
