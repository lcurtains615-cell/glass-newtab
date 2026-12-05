"use strict";

/* ================= 配置 ================= */
const ENGINES = [
  { id: "bing",   name: "Bing",       letter: "B", color: "#0f6cbd", searchUrl: "https://www.bing.com/search?q=" },
  { id: "google", name: "Google",     letter: "G", color: "#4285f4", searchUrl: "https://www.google.com/search?q=" },
  { id: "duck",   name: "DuckDuckGo", letter: "D", color: "#de5833", searchUrl: "https://duckduckgo.com/?q=" },
  { id: "baidu",  name: "百度",        letter: "百", color: "#306eff", searchUrl: "https://www.baidu.com/s?wd=" },
];
const DEFAULT_ENGINE = "bing";
const DEFAULT_WALLPAPER = "wallpaper.png";

const SEARCH_ICON =
  '<svg class="s-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/></svg>';
const CHECK_ICON =
  '<svg class="check" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

/* ================= 元素 ================= */
const $ = (id) => document.getElementById(id);
const el = {
  wallpaper: $("wallpaper"),
  searchBar: $("searchBar"),
  engineBtn: $("engineBtn"),
  engineLetter: $("engineLetter"),
  engineMenu: $("engineMenu"),
  input: $("searchInput"),
  searchBtn: $("searchBtn"),
  suggestions: $("suggestions"),
  settingsBtn: $("settingsBtn"),
  modalMask: $("modalMask"),
  uploadBtn: $("uploadBtn"),
  resetWallBtn: $("resetWallBtn"),
  closeModalBtn: $("closeModalBtn"),
  fileInput: $("fileInput"),
};

/* ================= 存储（扩展内用 chrome.storage，直接打开页面调试时退回 localStorage） ================= */
const storage = {
  get(key, fallback = null) {
    return new Promise((resolve) => {
      if (window.chrome && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get(key, (r) => resolve(r[key] !== undefined ? r[key] : fallback));
      } else {
        const v = localStorage.getItem(key);
        resolve(v !== null ? v : fallback);
      }
    });
  },
  set(key, value) {
    if (window.chrome && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ [key]: value });
    } else {
      localStorage.setItem(key, String(value));
    }
  },
};

/* ================= 壁纸 ================= */
async function applyWallpaper() {
  const custom = await storage.get("customWallpaper", "");
  el.wallpaper.style.backgroundImage = `url("${custom || DEFAULT_WALLPAPER}")`;
}

/* ================= 搜索引擎 ================= */
let currentEngine = DEFAULT_ENGINE;

function engineById(id) {
  return ENGINES.find((e) => e.id === id) || ENGINES[0];
}

function renderEngineButton() {
  const e = engineById(currentEngine);
  el.engineLetter.textContent = e.letter;
  el.engineLetter.style.background = e.color;
}

function renderEngineMenu() {
  el.engineMenu.innerHTML = "";
  ENGINES.forEach((e) => {
    const item = document.createElement("button");
    item.className = "engine-item" + (e.id === currentEngine ? " active" : "");
    // innerHTML 仅拼接自有静态数据（引擎名/字母/内置 SVG），联想词文本一律走 textContent，无 XSS 风险
    item.innerHTML =
      `<span class="letter" style="background:${e.color}">${e.letter}</span>` +
      `<span>${e.name}</span>${CHECK_ICON}`;
    item.addEventListener("click", () => selectEngine(e.id));
    el.engineMenu.appendChild(item);
  });
}

async function selectEngine(id) {
  currentEngine = id;
  await storage.set("engine", id);
  renderEngineButton();
  renderEngineMenu();
  closeEngineMenu();
  el.input.focus();
  refreshSuggestions(); // 换引擎后按新引擎重新拉取联想词
}

function openEngineMenu() {
  renderEngineMenu();
  el.engineMenu.hidden = !el.engineMenu.hidden;
}
function closeEngineMenu() {
  el.engineMenu.hidden = true;
}

/* ================= 联想词 ================= */
async function fetchText(url, timeout = 5000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// 百度联想词接口返回 GBK 编码，需要按字节解码
async function fetchTextGBK(url, timeout = 5000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const buf = await res.arrayBuffer();
    try {
      return new TextDecoder("gbk").decode(buf);
    } catch (e) {
      return new TextDecoder("utf-8").decode(buf);
    }
  } finally {
    clearTimeout(timer);
  }
}

// 联想词接口返回的 JSON 有时整体被转义（如 cb({\"AS\":...})），用宽松解析兼容两种格式
function parseLoose(text) {
  const tryParse = (payload) => {
    try {
      return JSON.parse(payload);
    } catch (e) {
      try {
        return JSON.parse(payload.replace(/\\"/g, '"'));
      } catch (e2) {
        return null;
      }
    }
  };
  // 按最先出现的分隔符判断对象/数组（Google 响应为 [query, [建议...], {...}]）
  const objStart = text.indexOf("{");
  const arrStart = text.indexOf("[");
  if (arrStart >= 0 && (objStart < 0 || arrStart < objStart)) {
    const end = text.lastIndexOf("]");
    if (end > arrStart) return tryParse(text.slice(arrStart, end + 1));
  }
  if (objStart >= 0) {
    const end = text.lastIndexOf("}");
    if (end > objStart) return tryParse(text.slice(objStart, end + 1));
  }
  return null;
}

const SUGGEST = {
  // Bing：if(typeof cb == 'function') cb({"AS":{"Results":[{"Type":"VS|AS","Suggests":[{"Txt":...}]}]}})
  // 注意：中文查询的建议在 Type "AS" 分组、英文多在 "VS"，统一收集全部分组
  async bing(q) {
    const url = `https://api.bing.com/qsonhs.aspx?type=cb&q=${encodeURIComponent(q)}&cb=cb`;
    const data = parseLoose(await fetchText(url));
    const out = [];
    if (data && data.AS && Array.isArray(data.AS.Results)) {
      data.AS.Results.forEach((r) => {
        (r.Suggests || []).forEach((s) => out.push(s.Txt));
      });
    }
    return [...new Set(out)].filter(Boolean);
  },
  // Google：["query", ["sugg1", "sugg2", ...]]
  async google(q) {
    const url = `https://suggestqueries.google.com/complete/search?client=chrome&q=${encodeURIComponent(q)}`;
    const arr = parseLoose(await fetchText(url));
    return Array.isArray(arr) ? arr[1] || [] : [];
  },
  // DuckDuckGo（type=list）：["query", ["sugg1", ...]]
  async duck(q) {
    const url = `https://duckduckgo.com/ac/?q=${encodeURIComponent(q)}&type=list`;
    const arr = parseLoose(await fetchText(url));
    return Array.isArray(arr) ? arr[1] || [] : [];
  },
  // 百度：window.baidu.sug({"g":[{"q":"..."}]})，GBK 编码
  async baidu(q) {
    const url = `https://suggestion.baidu.com/su?wd=${encodeURIComponent(q)}&json=1&p=3&sid=`;
    const data = parseLoose(await fetchTextGBK(url));
    return (data && Array.isArray(data.g) ? data.g : []).map((x) => x.q).filter(Boolean);
  },
};

let suggReqId = 0;
let activeIndex = -1;
let currentList = [];

async function refreshSuggestions() {
  const q = el.input.value.trim();
  if (!q) {
    hideSuggestions();
    return;
  }
  const id = ++suggReqId;
  let list = [];
  try {
    list = await SUGGEST[currentEngine](q);
  } catch (err) {
    list = [];
  }
  if (id !== suggReqId) return; // 丢弃过期响应
  list = list
    .filter((s) => s && s.toLowerCase() !== q.toLowerCase())
    .slice(0, 10);
  currentList = list;
  renderSuggestions(list);
}

function renderSuggestions(list) {
  activeIndex = -1;
  el.suggestions.innerHTML = "";
  if (!list.length) {
    hideSuggestions();
    return;
  }
  list.forEach((text, i) => {
    const item = document.createElement("div");
    item.className = "sugg-item";
    item.dataset.index = i;
    item.innerHTML = SEARCH_ICON;
    const span = document.createElement("span");
    span.textContent = text;
    item.appendChild(span);
    item.addEventListener("mousedown", (ev) => {
      ev.preventDefault(); // 保持输入框焦点
      doSearch(text);
    });
    el.suggestions.appendChild(item);
  });
  el.suggestions.hidden = false;
}

function hideSuggestions() {
  el.suggestions.hidden = true;
  activeIndex = -1;
  currentList = [];
}

function moveActive(delta) {
  const items = el.suggestions.querySelectorAll(".sugg-item");
  if (!items.length) return;
  if (activeIndex >= 0) items[activeIndex].classList.remove("active");
  if (activeIndex < 0) activeIndex = delta > 0 ? -1 : items.length;
  activeIndex = (activeIndex + delta + items.length) % items.length;
  items[activeIndex].classList.add("active");
  items[activeIndex].scrollIntoView({ block: "nearest" });
}

/* ================= 搜索 ================= */
function doSearch(q) {
  q = (q !== undefined && q !== null ? String(q) : el.input.value).trim();
  if (!q) return;
  const e = engineById(currentEngine);
  window.location.href = e.searchUrl + encodeURIComponent(q);
}

/* ================= 事件绑定 ================= */
let debounceTimer = null;
function onInput() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(refreshSuggestions, 180);
}

function onKeydown(ev) {
  if (ev.key === "ArrowDown") {
    ev.preventDefault();
    if (el.suggestions.hidden) refreshSuggestions();
    else moveActive(1);
  } else if (ev.key === "ArrowUp") {
    ev.preventDefault();
    moveActive(-1);
  } else if (ev.key === "Enter") {
    if (activeIndex >= 0 && currentList[activeIndex]) doSearch(currentList[activeIndex]);
    else doSearch(el.input.value);
  } else if (ev.key === "Escape") {
    if (!el.suggestions.hidden) hideSuggestions();
    else if (!el.engineMenu.hidden) closeEngineMenu();
    else el.input.blur();
  }
}

el.input.addEventListener("input", onInput);
el.input.addEventListener("keydown", onKeydown);
el.input.addEventListener("focus", () => {
  if (el.input.value.trim()) refreshSuggestions();
});
el.input.addEventListener("blur", () => {
  setTimeout(() => {
    if (!el.suggestions.hidden) hideSuggestions();
  }, 120);
});

el.searchBtn.addEventListener("click", () => doSearch(el.input.value));

el.engineBtn.addEventListener("click", (ev) => {
  ev.stopPropagation();
  openEngineMenu();
});
document.addEventListener("click", (ev) => {
  if (!el.engineMenu.hidden && !el.engineMenu.contains(ev.target)) closeEngineMenu();
});

// 按 "/" 快速聚焦搜索框
document.addEventListener("keydown", (ev) => {
  if (ev.key === "/" && document.activeElement !== el.input) {
    ev.preventDefault();
    el.input.focus();
  }
});

/* ================= 设置 / 壁纸 ================= */
el.settingsBtn.addEventListener("click", () => {
  el.modalMask.hidden = false;
});
el.closeModalBtn.addEventListener("click", () => {
  el.modalMask.hidden = true;
});
el.modalMask.addEventListener("click", (ev) => {
  if (ev.target === el.modalMask) el.modalMask.hidden = true;
});

el.uploadBtn.addEventListener("click", () => el.fileInput.click());
el.fileInput.addEventListener("change", () => {
  const file = el.fileInput.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    await storage.set("customWallpaper", reader.result);
    applyWallpaper();
    el.fileInput.value = "";
    el.modalMask.hidden = true;
  };
  reader.readAsDataURL(file);
});

el.resetWallBtn.addEventListener("click", async () => {
  await storage.set("customWallpaper", "");
  applyWallpaper();
  el.modalMask.hidden = true;
});

/* ================= 初始化 ================= */
(async function init() {
  renderEngineButton();
  renderEngineMenu();

  const savedEngine = await storage.get("engine", DEFAULT_ENGINE);
  if (savedEngine && ENGINES.some((e) => e.id === savedEngine)) {
    currentEngine = savedEngine;
    renderEngineButton();
  }

  applyWallpaper();
  el.input.focus();
})();
