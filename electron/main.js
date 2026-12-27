'use strict';

/* ==========================================================================
   DeepSeek Moe — Electron main process
   A frameless, transparent, always-on-top desktop companion window.
   ========================================================================== */

const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, screen, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const APP_NAME = 'DeepSeek Moe';
const ROOT = path.join(__dirname, '..');
const ICON_ICO = path.join(ROOT, 'assets', 'icon.ico');
const ICON_PNG = path.join(ROOT, 'assets', 'icon.png');

const SMOKE = process.argv.includes('--smoke');

// Automated self-test runs in a throw-away profile so it never touches real data
if (SMOKE) {
  const profile = process.env.MOE_SMOKE_PROFILE || path.join(os.tmpdir(), 'moe-smoke-profile');
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  app.setPath('userData', profile);
}

const SIZES = {
  normal: { width: 1140, height: 780 },
  compact: { width: 400, height: 540 },
};

let win = null;
let tray = null;
let drag = null;
let quitting = false;
let moveTimer = null;

const winState = {
  compact: false,
  alwaysOnTop: true,
  positions: {},
};

/* ------------------------------------------------------------------ state */
function statePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWinState() {
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(), 'utf8'));
    if (raw && typeof raw === 'object') {
      winState.compact = !!raw.compact;
      if (raw.alwaysOnTop === false) winState.alwaysOnTop = false;
      winState.positions = raw.positions && typeof raw.positions === 'object' ? raw.positions : {};
    }
  } catch (e) { /* first run — use defaults */ }
}

function saveWinState() {
  if (win && !win.isDestroyed()) {
    const b = win.getBounds();
    winState.positions[winState.compact ? 'compact' : 'normal'] = { x: b.x, y: b.y };
  }
  try {
    fs.mkdirSync(path.dirname(statePath()), { recursive: true });
    fs.writeFileSync(statePath(), JSON.stringify(winState, null, 2));
  } catch (e) { /* non fatal */ }
}

/* ------------------------------------------------------- DeepSeek AI (optional)
   Off by default. When the user turns it on and saves their own DeepSeek API key,
   chat messages are sent from the main process to the DeepSeek API. The key lives
   in ai-config.json inside the app's data folder and is never handed to the page
   (the renderer only ever sees a masked version). */
const AI_DEFAULTS = {
  enabled: false,
  apiKey: '',
  model: 'deepseek-chat',
  baseUrl: 'https://api.deepseek.com',
};
// Any OpenAI-compatible provider can be used: the model name is free text
// (e.g. deepseek/deepseek-chat-v3-0324:free, gemini-2.5-flash, llama3.2).
function sanitizeModel(value) {
  // "models/gemini-..." (as printed in Google error messages) -> "gemini-..."
  const s = String(value == null ? '' : value).trim().replace(/^models\//, '').slice(0, 80);
  return /^[A-Za-z0-9._:\/@\-]+$/.test(s) ? s : '';
}

// Local servers (Ollama, LM Studio, ...) do not need an API key.
function isLocalBase(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:|\/|$)/i.test(String(url || ''));
}

function aiConfigPath() {
  return path.join(app.getPath('userData'), 'ai-config.json');
}

function normalizeBaseUrl(value) {
  let s = String(value == null ? '' : value).trim() || AI_DEFAULTS.baseUrl;
  s = s.replace(/\/+$/, '');
  s = s.replace(/\/chat\/completions$/i, '');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  return s;
}

function loadAiConfig() {
  const cfg = Object.assign({}, AI_DEFAULTS);
  try {
    const raw = JSON.parse(fs.readFileSync(aiConfigPath(), 'utf8'));
    if (raw && typeof raw === 'object') {
      cfg.enabled = !!raw.enabled;
      cfg.apiKey = typeof raw.apiKey === 'string' ? raw.apiKey : '';
      cfg.model = sanitizeModel(raw.model) || AI_DEFAULTS.model;
      cfg.baseUrl = normalizeBaseUrl(raw.baseUrl);
    }
  } catch (e) { /* no config yet */ }
  return cfg;
}

function saveAiConfig(cfg) {
  try {
    fs.mkdirSync(path.dirname(aiConfigPath()), { recursive: true });
    fs.writeFileSync(aiConfigPath(), JSON.stringify(cfg, null, 2), { mode: 0o600 });
  } catch (e) { /* non fatal */ }
}

function maskKey(key) {
  if (!key) return '';
  if (key.length <= 8) return '•'.repeat(key.length);
  return key.slice(0, 3) + '…' + key.slice(-4);
}

function publicAiConfig(cfg) {
  return {
    available: true,
    enabled: cfg.enabled,
    hasKey: !!cfg.apiKey,
    keyMask: maskKey(cfg.apiKey),
    model: cfg.model,
    baseUrl: cfg.baseUrl,
    needsKey: !isLocalBase(cfg.baseUrl),
  };
}

async function askDeepSeek(payload) {
  const cfg = loadAiConfig();
  const local = isLocalBase(cfg.baseUrl);
  if (!cfg.enabled) return { ok: false, error: 'AI chat is turned off.', code: 'disabled' };
  if (!cfg.apiKey && !local) return { ok: false, error: 'No API key saved.', code: 'nokey' };

  const messages = Array.isArray(payload && payload.messages)
    ? payload.messages
        .filter((m) => m && ['system', 'user', 'assistant'].includes(m.role) && typeof m.content === 'string' && m.content.trim())
        .slice(-24)
        .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }))
    : [];
  if (!messages.some((m) => m.role === 'user')) return { ok: false, error: 'Nothing to send.', code: 'empty' };

  const body = { model: cfg.model, messages, stream: false, max_tokens: 700 };
  // Only the chat model of DeepSeek gets an explicit temperature; other
  // providers / reasoning models use their own defaults.
  if (cfg.model === 'deepseek-chat') body.temperature = 1.0;

  const headers = { 'Content-Type': 'application/json', 'Accept': 'application/json' };
  if (cfg.apiKey) headers.Authorization = 'Bearer ' + cfg.apiKey;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  try {
    const res = await fetch(cfg.baseUrl + '/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const raw = await res.text();
    let data = null;
    try { data = JSON.parse(raw); } catch (e) { /* not JSON */ }
    if (!res.ok) {
      const detail = data && data.error ? (data.error.message || data.error) : (raw || '').slice(0, 200);
      let code = res.status === 401 || res.status === 403 ? 'auth'
        : res.status === 402 ? 'balance'
        : res.status === 429 ? 'rate'
        : res.status === 400 && /api.?key|unauth|invalid.*key/i.test(String(detail)) ? 'auth'
        : 'http';
      return { ok: false, error: String(detail || ('HTTP ' + res.status)).slice(0, 300), code, status: res.status };
    }
    const choice = data && data.choices && data.choices[0];
    const content = choice && choice.message && typeof choice.message.content === 'string' ? choice.message.content.trim() : '';
    if (!content) return { ok: false, error: 'The model returned an empty reply.', code: 'empty' };
    return { ok: true, content, model: (data && data.model) || cfg.model };
  } catch (err) {
    const aborted = !!err && (err.name === 'AbortError' || /aborted/i.test(String(err)));
    return {
      ok: false,
      error: aborted ? 'The request timed out after 45 seconds.' : ('Network error: ' + ((err && err.message) || err)),
      code: aborted ? 'timeout' : 'network',
    };
  } finally {
    clearTimeout(timer);
  }
}

/* Ask the configured provider for its current model list. Used by "Fetch models"
   and to recover automatically when a provider retires a model name.
   Gemini's OpenAI-compatible endpoint has no /models, so the native list is used. */
async function listAiModels() {
  const cfg = loadAiConfig();
  const local = isLocalBase(cfg.baseUrl);
  if (!local && !cfg.apiKey) return { ok: false, error: 'No API key saved.', code: 'nokey' };
  const isGoogle = /generativelanguage\.googleapis\.com/i.test(cfg.baseUrl);
  const url = isGoogle
    ? cfg.baseUrl.replace(/\/openai\/?$/i, '') + '/models?pageSize=200&key=' + encodeURIComponent(cfg.apiKey)
    : cfg.baseUrl + '/models';
  const headers = { 'Accept': 'application/json' };
  if (cfg.apiKey && !isGoogle) headers.Authorization = 'Bearer ' + cfg.apiKey;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    const raw = await res.text();
    let data = null;
    try { data = JSON.parse(raw); } catch (e) { /* not JSON */ }
    if (!res.ok) {
      const detail = data && data.error ? (data.error.message || data.error) : (raw || '').slice(0, 200);
      const code = res.status === 401 || res.status === 403 || (res.status === 400 && /api.?key|invalid/i.test(String(detail))) ? 'auth'
        : res.status === 429 ? 'rate'
        : res.status === 402 ? 'balance'
        : 'http';
      return { ok: false, error: String(detail || ('HTTP ' + res.status)).slice(0, 300), code, status: res.status };
    }
    let ids = [];
    if (data && Array.isArray(data.data)) {
      ids = data.data.map((m) => m && (m.id || m.name)).filter((v) => typeof v === 'string');
    } else if (data && Array.isArray(data.models)) {
      ids = data.models
        .filter((m) => m && (!Array.isArray(m.supportedGenerationMethods) || m.supportedGenerationMethods.includes('generateContent')))
        .map((m) => String(m.name || '').replace(/^models\//, ''));
    }
    ids = Array.from(new Set(ids.filter(Boolean))).slice(0, 400);
    if (!ids.length) return { ok: false, error: 'The provider returned an empty model list.', code: 'empty' };
    return { ok: true, models: ids };
  } catch (err) {
    const aborted = !!err && (err.name === 'AbortError' || /aborted/i.test(String(err)));
    return {
      ok: false,
      error: aborted ? 'The model list timed out.' : ('Network error: ' + ((err && err.message) || err)),
      code: aborted ? 'timeout' : 'network',
    };
  } finally {
    clearTimeout(timer);
  }
}

/* ----------------------------------------------------------------- bounds */
function clampToWorkArea(x, y, w, h, display) {
  const wa = (display || screen.getPrimaryDisplay()).workArea;
  const nx = Math.min(Math.max(Math.round(x), wa.x), wa.x + wa.width - w);
  const ny = Math.min(Math.max(Math.round(y), wa.y), wa.y + wa.height - h);
  return { x: nx, y: ny, width: w, height: h };
}

function computeBounds(compact) {
  const size = compact ? SIZES.compact : SIZES.normal;
  const pos = winState.positions[compact ? 'compact' : 'normal'];
  if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
    const rect = { x: pos.x, y: pos.y, width: size.width, height: size.height };
    const display = screen.getDisplayMatching(rect);
    const wa = display.workArea;
    const visible = rect.x + rect.width > wa.x + 60 && rect.x < wa.x + wa.width - 60 &&
                    rect.y + rect.height > wa.y + 60 && rect.y < wa.y + wa.height - 60;
    if (visible) return clampToWorkArea(pos.x, pos.y, size.width, size.height, display);
  }
  const wa = screen.getPrimaryDisplay().workArea;
  const margin = compact ? 36 : 22;
  return clampToWorkArea(wa.x + wa.width - size.width - margin, wa.y + wa.height - size.height - margin, size.width, size.height);
}

/* ------------------------------------------------------------------- tray */
function sendCommand(cmd) {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('moe:command', cmd);
}

function refreshTray() {
  if (!tray) return;
  const visible = !!(win && !win.isDestroyed() && win.isVisible());
  const menu = Menu.buildFromTemplate([
    { label: visible ? 'Hide Moe' : 'Show Moe', click: toggleWindow },
    ...(winState.compact ? [{ label: 'Open full panel & chat', click: () => { showWindow(); sendCommand('panel'); } }] : []),
    { type: 'separator' },
    {
      label: 'Compact (floating) mode',
      type: 'checkbox',
      checked: winState.compact,
      click: () => { showWindow(); sendCommand('compact'); },
    },
    {
      label: 'Always on top',
      type: 'checkbox',
      checked: winState.alwaysOnTop,
      click: () => { sendCommand('toggle-top'); },
    },
    { type: 'separator' },
    { label: 'Say something', click: () => { showWindow(); sendCommand('say'); } },
    { label: 'Start a focus session', click: () => { showWindow(); sendCommand('focus'); } },
    { label: 'Nap time', click: () => { showWindow(); sendCommand('nap'); } },
    { type: 'separator' },
    { label: 'Open data folder', click: () => { shell.openPath(app.getPath('userData')); } },
    { label: 'Quit DeepSeek Moe', click: () => quitApp() },
  ]);
  tray.setContextMenu(menu);
}

function createTray() {
  try {
    let image = nativeImage.createFromPath(ICON_ICO);
    if (image.isEmpty()) image = nativeImage.createFromPath(ICON_PNG);
    if (image.isEmpty()) return;
    tray = new Tray(image);
    tray.setToolTip(APP_NAME + ' — your chibi desktop companion');
    tray.on('click', toggleWindow);
    tray.on('double-click', showWindow);
    refreshTray();
  } catch (e) {
    console.error('[tray] failed:', e && e.message);
  }
}

function toggleWindow() {
  if (!win || win.isDestroyed()) { createWindow(); return; }
  if (win.isVisible()) win.hide();
  else { win.show(); win.focus(); }
  refreshTray();
}

function showWindow() {
  if (!win || win.isDestroyed()) return;
  if (!win.isVisible()) win.show();
  win.focus();
  refreshTray();
}

function quitApp() {
  quitting = true;
  saveWinState();
  if (tray) { try { tray.destroy(); } catch (e) { /* ignore */ } tray = null; }
  app.quit();
}

/* ----------------------------------------------------------------- window */
function setCompact(compact) {
  if (!win || win.isDestroyed()) return;
  winState.compact = compact;
  const size = compact ? SIZES.compact : SIZES.normal;
  const old = win.getBounds();
  const display = screen.getDisplayMatching(old);
  // keep the bottom-right corner anchored so she shrinks/expands in place
  const x = old.x + old.width - size.width;
  const y = old.y + old.height - size.height;
  const nb = clampToWorkArea(x, y, size.width, size.height, display);
  winState.positions[compact ? 'compact' : 'normal'] = { x: nb.x, y: nb.y };
  win.setSkipTaskbar(compact);
  win.setBounds(nb);
  saveWinState();
  refreshTray();
}

function createWindow() {
  loadWinState();
  if (process.argv.includes('--compact')) winState.compact = true;
  const bounds = computeBounds(winState.compact);

  win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: winState.compact,
    show: false,
    title: APP_NAME,
    icon: fs.existsSync(ICON_ICO) ? ICON_ICO : ICON_PNG,
    alwaysOnTop: winState.alwaysOnTop,
    roundedCorners: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });

  win.setMenuBarVisibility(false);
  if (winState.alwaysOnTop) win.setAlwaysOnTop(true, 'floating');

  win.loadFile(path.join(ROOT, 'index.html'));

  // The renderer calls `moe:ready` once it has applied the saved layout
  // (compact or full panel), so the window appears in the right shape without
  // a flash. The timer below is only a safety net in case the page fails.
  setTimeout(() => {
    if (win && !win.isDestroyed() && !win.isVisible()) { win.show(); refreshTray(); }
  }, 3000);

  win.on('show', refreshTray);
  win.on('hide', refreshTray);
  win.on('moved', () => {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(saveWinState, 350);
  });
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
      saveWinState();
      refreshTray();
    }
  });
  win.on('closed', () => { win = null; });

  // block navigation / new windows — this app is fully local and offline
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  win.webContents.on('did-finish-load', () => {
    if (SMOKE) setTimeout(() => runSmoke(), 1200);
  });
}

/* -------------------------------------------------------------------- IPC */
ipcMain.on('moe:ready', (_e, payload) => {
  if (!win || win.isDestroyed()) return;
  if (payload && typeof payload === 'object') {
    if (payload.alwaysOnTop !== undefined) {
      winState.alwaysOnTop = !!payload.alwaysOnTop;
      win.setAlwaysOnTop(winState.alwaysOnTop, 'floating');
    }
    // the window may have started in compact mode from the previous session;
    // tell the UI so its layout matches the actual window size
    win.webContents.send('moe:command', 'sync-compact', winState.compact);
  }
  saveWinState();
  refreshTray();
  if (!win.isVisible() && !SMOKE) { win.show(); win.focus(); }
});

ipcMain.on('moe:set-compact', (_e, compact) => setCompact(!!compact));

ipcMain.on('moe:set-top', (_e, on) => {
  winState.alwaysOnTop = !!on;
  if (win && !win.isDestroyed()) win.setAlwaysOnTop(winState.alwaysOnTop, 'floating');
  saveWinState();
  refreshTray();
});

ipcMain.on('moe:hide', () => {
  if (win && !win.isDestroyed()) { win.hide(); saveWinState(); refreshTray(); }
});

ipcMain.on('moe:quit', () => quitApp());

ipcMain.on('moe:drag-start', () => {
  if (!win || win.isDestroyed()) return;
  const p = screen.getCursorScreenPoint();
  const b = win.getBounds();
  drag = { dx: p.x - b.x, dy: p.y - b.y };
  winState.positions[winState.compact ? 'compact' : 'normal'] = { x: b.x, y: b.y };
});

ipcMain.on('moe:drag-move', () => {
  if (!win || win.isDestroyed() || !drag) return;
  const p = screen.getCursorScreenPoint();
  win.setPosition(p.x - drag.dx, p.y - drag.dy);
  winState.positions[winState.compact ? 'compact' : 'normal'] = { x: p.x - drag.dx, y: p.y - drag.dy };
});

ipcMain.on('moe:drag-end', () => {
  drag = null;
  saveWinState();
});

// ---- optional DeepSeek AI chat (internet is only ever used when this is on)
ipcMain.handle('moe:ai-get', () => publicAiConfig(loadAiConfig()));

ipcMain.handle('moe:ai-set', (_e, patch) => {
  const cfg = loadAiConfig();
  if (patch && typeof patch === 'object') {
    if (patch.enabled !== undefined) cfg.enabled = !!patch.enabled;
    if (patch.clearKey) cfg.apiKey = '';
    if (typeof patch.apiKey === 'string') cfg.apiKey = patch.apiKey.trim();
    if (patch.model !== undefined) {
      const m = sanitizeModel(patch.model);
      if (m) cfg.model = m;
    }
    if (patch.baseUrl !== undefined) cfg.baseUrl = normalizeBaseUrl(patch.baseUrl);
  }
  saveAiConfig(cfg);
  return publicAiConfig(cfg);
});

ipcMain.handle('moe:ai-chat', (_e, payload) => askDeepSeek(payload));
ipcMain.handle('moe:ai-models', () => listAiModels());

/* ------------------------------------------------------------- smoke test */
/* Launched with `--smoke`: drives the real window via the same APIs the UI
   uses, saves PNG captures and a JSON report, then exits. Used by the build
   script to verify the packaged app without any manual clicking. */
async function runSmoke() {
  const outDir = process.env.MOE_SMOKE_OUT || path.join(app.getPath('temp'), 'moe-smoke');
  fs.mkdirSync(outDir, { recursive: true });
  const steps = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const capture = async (name) => {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(outDir, name), img.toPNG());
  };
  let mock = null;
  let mockHits = 0;

  try {
    // the window is revealed by the renderer's `moe:ready` call; in self-test
    // mode show it explicitly so capturePage() has something to paint
    if (!win.isVisible()) win.show();
    await sleep(300);
    // start every self-test from the same, known state
    await win.webContents.executeJavaScript(
      `window.Moe.applyCompact(false, {silent:true}); window.Moe.applyTheme('day'); document.querySelector('#btnSettingsClose').click(); true`, true
    );
    await sleep(2600);
    steps.push({
      step: 'boot',
      info: await js(`(() => {
        const S = window.Moe && window.Moe.state;
        return {
          hasMoe: !!window.Moe, bridge: !!(window.desktop && window.desktop.isDesktop),
          state: S && S.state, theme: document.documentElement.dataset.theme,
          compact: document.body.classList.contains('compact'),
          viewport: [window.innerWidth, window.innerHeight],
          messages: S ? S.messages.length : 0, title: document.title,
          bridgeNode: !!(window.require || window.process), // must be false (context isolation)
          tail: !!document.querySelector('#whaleTail'),
          tailAnim: document.querySelector('#whaleTail') ? getComputedStyle(document.querySelector('#whaleTail')).animationName : '',
        };
      })()`),
      bounds: win.getBounds(),
      alwaysOnTop: win.isAlwaysOnTop(),
      visible: win.isVisible(),
      tray: !!tray,
    });
    await capture('01-normal.png');

    // --- pat action
    await js(`document.querySelector('[data-act="pat"]').click(); true`);
    await sleep(350);
    steps.push({
      step: 'pat',
      info: await js(`(() => { const S = window.Moe.state; return { state: S.state, bond: S.bond, speech: document.querySelector('#speech').textContent, particles: document.querySelectorAll('.fx-layer .particle').length, tailAnim: getComputedStyle(document.querySelector('#whaleTail')).animationName }; })()`),
    });
    await capture('02-pat.png');

    // --- chat round trip
    await sleep(900);
    await js(`(() => { const i = document.querySelector('#chatInput'); i.value = 'my name is Tester'; document.querySelector('#composer').dispatchEvent(new Event('submit', {cancelable:true, bubbles:true})); return true; })()`);
    await sleep(1500);
    steps.push({
      step: 'chat',
      info: await js(`(() => { const S = window.Moe.state; return { name: S.name, last: S.messages[S.messages.length - 1], speech: document.querySelector('#speech').textContent }; })()`),
    });

    // --- optional DeepSeek AI chat, exercised against a local mock endpoint
    //     (the self-test itself never touches the internet)
    try {
      const http = require('http');
      mock = http.createServer((req, res) => {
        let body = '';
        req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
        req.on('end', () => {
          mockHits++;
          let parsed = {};
          try { parsed = JSON.parse(body || '{}'); } catch (e) { /* ignore */ }
          const msgs = Array.isArray(parsed.messages) ? parsed.messages : [];
          let lastUser = '';
          for (let i = msgs.length - 1; i >= 0; i--) {
            if (msgs[i] && msgs[i].role === 'user') { lastUser = String(msgs[i].content || ''); break; }
          }
          const authOk = req.headers.authorization === 'Bearer smoke-test-key';
          const urlOk = /\/chat\/completions$/.test(req.url || '');
          if (req.method === 'GET' && /\/models$/.test(req.url || '') && authOk) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-model-a' }, { id: 'mock-model-b' }] }));
          } else if (req.method === 'POST' && urlOk && authOk) {
            const content = /^ping$/i.test(lastUser.trim())
              ? 'connected'
              : ('Ahoy from the mock DeepSeek! 🐋 So you asked: ' + lastUser.slice(0, 60));
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              id: 'mock', model: parsed.model,
              choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
            }));
          } else {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { message: 'mock: bad key or path' } }));
          }
        });
      });
      await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
      const mockUrl = 'http://127.0.0.1:' + mock.address().port;
      await js(`(async () => { await window.desktop.ai.set({ enabled: true, apiKey: 'smoke-test-key', model: 'deepseek-chat', baseUrl: ${JSON.stringify(mockUrl)} }); await window.Moe.refreshAi(); return true; })()`);
      await sleep(250);
      // 1) "Test connection" button in Settings
      await js(`(() => { document.querySelector('#btnSettings').click(); return true; })()`);
      await sleep(250);
      await js(`(() => { document.querySelector('#btnAiTest').click(); return true; })()`);
      await sleep(900);
      const testStatus = await js(`(() => { const s = document.querySelector('#aiStatus'); const k = document.querySelector('#aiKey'); return { text: s.textContent, kind: s.className, keyPlaceholder: k.placeholder, keyValue: k.value }; })()`);
      await capture('06-ai-settings.png');
      await js(`(() => { document.querySelector('#btnSettingsClose').click(); return true; })()`);
      await sleep(300);
      // 2) an ordinary chat message is answered by the mock DeepSeek endpoint
      await js(`(() => { const i = document.querySelector('#chatInput'); i.value = 'what do you think about whales?'; document.querySelector('#composer').dispatchEvent(new Event('submit', {cancelable:true, bubbles:true})); return true; })()`);
      await sleep(1500);
      const aiInfo = await js(`(() => {
        const S = window.Moe.state; const last = S.messages[S.messages.length - 1] || {};
        return {
          last, speech: document.querySelector('#speech').textContent,
          aiActive: window.Moe.aiActive(),
          pillShown: !document.querySelector('#aiPill').hidden,
          footHint: document.querySelector('#footHint').textContent,
        };
      })()`);
      // 3) local commands still work while AI chat is on
      await js(`(() => { const i = document.querySelector('#chatInput'); i.value = 'take a nap'; document.querySelector('#composer').dispatchEvent(new Event('submit', {cancelable:true, bubbles:true})); return true; })()`);
      await sleep(1400);
      const cmdInfo = await js(`(() => { const S = window.Moe.state; return { sleeping: S.sleeping, state: S.state, last: S.messages[S.messages.length - 1] }; })()`);
      await js(`window.Moe.wake(false); true`);
      await sleep(200);
      // 3b) provider model discovery ("Fetch models" / auto-recovery): the mock
      //     exposes GET /models, and the picker prefers current Gemini flash-lite
      const modelsProbe = await js(`(async () => {
        const r = await window.desktop.ai.models();
        const pick = window.Moe.aiPickModel(['gemini-2.5-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'text-embedding-004', 'gemma-3-27b-it'], 'gemini-2.5-flash');
        const gone = window.Moe.aiModelGone({ ok: false, status: 404, error: 'This model models/gemini-2.5-flash is no longer available to new users.' });
        const fine = window.Moe.aiModelGone({ ok: false, status: 401, error: 'Invalid API key' });
        return { ok: r.ok, models: r.models || [], pick, gone, fine };
      })()`);
      // 3c) the shipped Gemini preset points at a current model
      const presets = await js(`(() => { const p = window.Moe.aiProviders(); return { geminiModel: p.gemini.model, geminiBase: p.gemini.baseUrl }; })()`);
      // 3d) any OpenAI-compatible provider: custom model names are accepted,
      //     invalid ones are rejected, and local servers need no key
      const customModel = await js(`(async () => {
        const a = await window.desktop.ai.set({ model: 'acme/custom-model:free' });
        const b = await window.desktop.ai.set({ model: 'bad model with spaces' });
        const c = await window.desktop.ai.set({ baseUrl: 'http://127.0.0.1:11434/v1/chat/completions', clearKey: true });
        return { kept: a.model, rejected: b.model, baseUrl: c.baseUrl, needsKey: c.needsKey };
      })()`);
      steps.push({ step: 'ai-chat', info: aiInfo, testStatus, cmdInfo, mockHits, customModel, modelsProbe, presets });
      // 4) turn AI back off and forget the test key / test provider
      await js(`(async () => { await window.desktop.ai.set({ enabled: false, clearKey: true, baseUrl: '', model: 'deepseek-chat' }); await window.Moe.refreshAi(); return true; })()`);
      await sleep(250);
      steps.push({
        step: 'ai-off',
        info: await js(`(() => ({ aiActive: window.Moe.aiActive(), pillShown: !document.querySelector('#aiPill').hidden, footHint: document.querySelector('#footHint').textContent }))()`),
      });
    } catch (err) {
      steps.push({ step: 'ai-chat', error: String((err && err.stack) || err), info: {}, testStatus: {}, cmdInfo: {}, mockHits });
    } finally {
      if (mock) { try { mock.close(); } catch (e) { /* ignore */ } mock = null; }
    }

    // --- focus session (shortened so the test finishes quickly)
    await js(`document.querySelector('[data-act="focus"]').click(); true`);
    await sleep(500);
    steps.push({
      step: 'focus-start',
      info: await js(`(() => { const S = window.Moe.state; return { active: S.focus.active, state: S.state, cardHidden: document.querySelector('#focusCard').hidden, time: document.querySelector('#focusTime').textContent }; })()`),
    });
    await capture('03-focus.png');
    await js(`window.Moe.state.focus.endAt = Date.now() + 500; true`);
    await sleep(1700);
    steps.push({
      step: 'focus-complete',
      info: await js(`(() => { const S = window.Moe.state; return { active: S.focus.active, label: document.querySelector('#focusLabel').textContent, speech: document.querySelector('#speech').textContent }; })()`),
    });

    // --- compact mode (resizes the real window via IPC)
    await sleep(6500);
    await js(`window.Moe.applyCompact(true, {silent:true}); true`);
    await sleep(800);
    steps.push({
      step: 'compact',
      info: await js(`(() => ({ compact: document.body.classList.contains('compact'), viewport: [window.innerWidth, window.innerHeight], panelHidden: getComputedStyle(document.querySelector('.panel-col')).display === 'none', scrollH: document.documentElement.scrollHeight }))()`),
      bounds: win.getBounds(),
    });
    await sleep(400);
    await capture('04-compact.png');

    // --- back to the full panel + night theme
    await js(`window.Moe.applyCompact(false, {silent:true}); window.Moe.applyTheme('night'); window.Moe.say('Night mode looks cozy, right?', {duration: 4000}); true`);
    await sleep(900);
    steps.push({
      step: 'night',
      info: await js(`(() => ({ compact: document.body.classList.contains('compact'), theme: document.documentElement.dataset.theme, viewport: [window.innerWidth, window.innerHeight] }))()`),
      bounds: win.getBounds(),
    });
    await capture('05-night.png');

    // --- hide / show via tray-equivalent window API
    win.hide();
    await sleep(250);
    const hidden = !win.isVisible();
    win.show();
    await sleep(250);
    steps.push({ step: 'tray-hide-show', hidden, shownAgain: win.isVisible() });

    // --- persisted files
    steps.push({
      step: 'files',
      userData: app.getPath('userData'),
      windowState: fs.existsSync(statePath()) ? JSON.parse(fs.readFileSync(statePath(), 'utf8')) : null,
    });
  } catch (err) {
    steps.push({ error: String((err && err.stack) || err) });
  }

  fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(steps, null, 2));
  console.log('MOE_SMOKE_RESULT ' + JSON.stringify(steps));
  setTimeout(() => quitApp(), 400);
}

/* --------------------------------------------------------------- lifecycle */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => { showWindow(); });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.deepseekmoe.companion');
    createWindow();
    createTray();
  });

  app.on('activate', () => { if (!win) createWindow(); else showWindow(); });

  // keep running in the tray when all windows are hidden/closed
  app.on('window-all-closed', (e) => {
    if (quitting) app.quit();
  });

  app.on('before-quit', () => { quitting = true; saveWinState(); });
}
