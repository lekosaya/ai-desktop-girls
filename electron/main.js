'use strict';

/* ==========================================================================
   DeepSeek Moe — Electron main process
   A frameless, transparent, always-on-top desktop companion window.
   ========================================================================== */

const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, screen, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile, execFileSync, spawn } = require('child_process');

const APP_NAME = 'DeepSeek Moe';
const ROOT = path.join(__dirname, '..');
const ICON_ICO = path.join(ROOT, 'assets', 'icon.ico');
const ICON_PNG = path.join(ROOT, 'assets', 'icon.png');

const SMOKE = process.argv.includes('--smoke');
const STARTUP_ARG = process.argv.includes('--startup');   // launched by Windows sign-in ("Launch at startup")
let startupLaunch = false;

// Automated self-test runs in a throw-away profile so it never touches real data
if (SMOKE) {
  const profile = process.env.MOE_SMOKE_PROFILE || path.join(os.tmpdir(), 'moe-smoke-profile');
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  app.setPath('userData', profile);
}

const SIZES = {
  normal: { width: 1140, height: 780 },
  compact: { width: 400, height: 540 },
  pixel: { width: 144, height: 236 },   // tiny pixel-art pet: 38x48 art px (~3.3x) + speech-bubble space
};
const PIXEL_NAP_MS = 40000;              // after 40 s without interaction she curls up for a nap
const PIXEL_CHAT_EXTRA = 172;            // extra height above the pet for the mini chat box
const PIXEL_CHAT = { width: 320, height: SIZES.pixel.height + PIXEL_CHAT_EXTRA };

let win = null;
let tray = null;
const smokeConsoleErrors = [];
function watchSmokeConsole(wc, tag) {
  if (!SMOKE || !wc) return;
  wc.on('console-message', (...args) => {
    try {
      const ev = args[0] && typeof args[0] === 'object' && 'message' in args[0] ? args[0] : null;
      const level = ev ? ev.level : args[1];
      const message = ev ? ev.message : args[2];
      const lvl = String(level);
      if (lvl === '3' || lvl === 'error') {
        const rec = tag + ' [' + lvl + ']: ' + message;
        smokeConsoleErrors.push(rec);
        console.error('RENDERER ' + rec);
      }
    } catch (e) { /* ignore */ }
  });
}
let drag = null;
let quitting = false;
let moveTimer = null;

const winState = {
  compact: false,
  pixel: false,          // pixel-pet mode: tiny pixel-art Moe walking on the desktop bottom
  alwaysOnTop: true,
  launchAtStartup: false, // start in pixel mode when signing in to Windows
  positions: {},
};

// Pixel pet walking state (alive while the pet's window is in pixel mode)
function newPixelState() {
  return {
    timer: 0, last: 0, x: 0, y: 0, vy: 0,
    walking: false, dir: 1, speed: 46, targetX: 0, nextAt: 0,
    mode: 'idle',          // 'idle' | 'drag' | 'fall'
    holdUntil: 0,
    sleeping: false,       // napping on the bottom of the screen after a quiet stretch
    sleepAt: 0,            // timestamp when the next nap begins
    chatOpen: false,       // mini chat box open: window is taller and fully interactive
    mischiefOn: false,     // opt-in: she taps the taskbar to open/close apps for attention
    charId: 'moe', buddy: false, ready: false,
    shelfX: null,          // world-anchored x of Claude's bookshelf (window x where she pulls)
    pullAt: 0,             // next walk-to-shelf + pull time
    telescopeX: null,      // world-anchored x of Gemini's telescope (window x where she looks)
    telescopeAt: 0,        // next walk-to-telescope + stargaze time
    telescopeUntilMain: 0, // while a stargazing animation is playing
    telescopeNear: false,
    walkGoal: '',          // '' | 'shelf' | 'telescope' | 'duo' (main-driven walk destination)
    pullUntilMain: 0,      // while a pull animation is playing
    props: { pool: false, bookshelf: false, telescope: false },
    surface: null,         // window she stands on: { hwnd, fake, left, top, right, bottom, title, cls } | null (desktop ground)
    dropToken: 0,          // invalidates an in-flight drop lookup when she is picked up again
  };
}
const PIXEL = newPixelState();
// Both pixel companions share the same per-pet API: the primary window can be
// either character, the invited buddy is always the other one.
const primaryPet = {
  buddy: false, state: PIXEL,
  get win() { return win; },
  get id() { return (currentCharacter && currentCharacter.id) || 'moe'; },
};
let buddyPet = null;       // { buddy: true, win, state, id, ready } when both are spawned
let shelfWin = null;       // click-through overlay that keeps Claude's bookshelf in place
let shelfOwner = null;
let telescopeWin = null;   // click-through overlay that keeps Gemini's telescope in place
let telescopeOwner = null;

function petActive(pet) {
  if (!pet) return false;
  const w = pet.win;
  if (!w || w.isDestroyed()) return false;
  return pet.buddy ? !!buddyPet && buddyPet === pet : !!winState.pixel;
}
function petOfEvent(e) {
  if (!e || !e.sender) return null;
  if (win && !win.isDestroyed() && e.sender === win.webContents) return primaryPet;
  if (buddyPet && buddyPet.win && !buddyPet.win.isDestroyed() && e.sender === buddyPet.win.webContents) return buddyPet;
  return null;
}
function petSend(pet, cmd, arg) {
  const w = pet && pet.win;
  if (!w || w.isDestroyed()) return;
  w.webContents.send('moe:command', cmd, arg);
}

// ---- yandere jealousy (v1.22.0)
// The renderer decides whether it is yandere; main only tells the relevant
// companion when another one is spawned in (buddy ready) or when the user
// picks up a different companion (drag-start notifies the other pet).
function companionLabel(id) {
  return id === 'claude' ? 'Claude' : (id === 'gemini' ? 'Gemini' : 'Moe');
}
function notifyJealousSpawn() {
  if (!buddyPet || !petActive(buddyPet) || !petActive(primaryPet)) return;
  if (primaryPet.id === buddyPet.id) return;
  const at = Date.now();
  petSend(primaryPet, 'pixel-jealous', { reason: 'spawn', rival: companionLabel(buddyPet.id), at });
  petSend(buddyPet, 'pixel-jealous', { reason: 'spawn', rival: companionLabel(primaryPet.id), at });
}
function notifyJealousPickup(pet) {
  if (!pet || !petActive(pet)) return;
  const other = pet === primaryPet ? buddyPet : (pet === buddyPet ? primaryPet : null);
  if (!other || other === pet || !petActive(other)) return;
  if (other.id === pet.id) return;
  petSend(other, 'pixel-jealous', { reason: 'pickup', rival: companionLabel(pet.id), at: Date.now() });
}

// ---- pixel mischief (opt-in "annoy me for attention")
// Opening: a random Windows app (Start-menu App Paths), a web page in the
// default browser, or a small built-in "pay attention to me" page. Closing:
// the foreground window (never our own pet window) via a tiny WinForms helper.
let lastMischiefAt = 0;
let mischiefHistory = [];   // smoke-test record of actions (never touches real apps in --smoke)
const MISCHIEF_APPS = [
  'msedge.exe', 'chrome.exe', 'firefox.exe', 'brave.exe', 'opera.exe',
  'notepad.exe', 'calc.exe', 'mspaint.exe', 'explorer.exe', 'wt.exe',
  'wordpad.exe', 'snippingtool.exe', 'Taskmgr.exe',
];
const MISCHIEF_URLS = [
  'https://www.youtube.com/', 'https://www.wikipedia.org/', 'https://www.google.com/',
  'https://www.reddit.com/', 'https://www.github.com/', 'https://www.spotify.com/',
];
// ---- open files / folders / apps from chat (v1.22.0) ------------------
// User-requested "open notepad" / "open C:\path\file.txt" commands land here.
// Resolution is local and conservative: existing paths + shell folders, a
// curated set of common app aliases, Start Menu shortcuts, and the Windows
// AppsFolder (Get-StartApps — packaged/Store apps like Claude, Spotify, Paint
// and Settings have no Start Menu .lnk and only show up there). Nothing is
// ever passed through a shell command line.
let openHistory = [];
let startMenuAppCache = null;
let appsFolderCache = null;
let appsFolderLoading = false;
function pushOpenHistory(rec) {
  openHistory.push(rec);
  if (openHistory.length > 40) openHistory.shift();
}
function startMenuEntries() {
  if (startMenuAppCache) return startMenuAppCache;
  const roots = [
    process.env.APPDATA ? path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : '',
    process.env.ProgramData ? path.join(process.env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : '',
  ].filter(Boolean);
  const out = [];
  const stack = roots.slice();
  let visited = 0;
  while (stack.length && visited < 2500) {
    const dir = stack.pop();
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
    for (const ent of entries) {
      if (++visited > 2500) break;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) stack.push(full);
      else if (ent.isFile() && /\.(lnk|url)$/i.test(ent.name)) {
        out.push({ name: ent.name.replace(/\.(lnk|url)$/i, ''), path: full });
      }
    }
  }
  startMenuAppCache = out;
  return out;
}
function isJunkAppName(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return true;
  if (/\buninstall\b/.test(n)) return true;
  if (/^(?:read ?me|help|manual|manuals|documentation|online documentation|website|support|support center)$/.test(n)) return true;
  if (/\b(?:help|read ?me|manual|manuals|documentation|online documentation|website|support center)$/.test(n)) return true;
  return false;
}
const STATIC_APPS_FOLDER = [
  { name: 'Settings', appId: 'windows.immersivecontrolpanel_cw5n1h2txyewy!microsoft.windows.immersivecontrolpanel' },
  { name: 'Calculator', appId: 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App' },
  { name: 'Paint', appId: 'Microsoft.Paint_8wekyb3d8bbwe!App' },
  { name: 'Notepad', appId: 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App' },
  { name: 'Snipping Tool', appId: 'Microsoft.ScreenSketch_8wekyb3d8bbwe!App' },
  { name: 'Terminal', appId: 'Microsoft.WindowsTerminal_8wekyb3d8bbwe!App' },
  { name: 'File Explorer', appId: 'Microsoft.Windows.Explorer' },
  { name: 'Control Panel', appId: 'Microsoft.Windows.ControlPanel' },
  { name: 'Microsoft Store', appId: 'Microsoft.WindowsStore_8wekyb3d8bbwe!App' },
  { name: 'Photos', appId: 'Microsoft.Windows.Photos_8wekyb3d8bbwe!App' },
];
const APPS_FOLDER_PS = '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Get-StartApps | ForEach-Object { [pscustomobject]@{ Name = $_.Name; AppID = $_.AppID } } | ConvertTo-Json -Compress';
function powershellExe() {
  return process.env.SystemRoot
    ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    : 'powershell.exe';
}
function parseAppsFolderJson(raw) {
  const out = [];
  const seen = new Set();
  const add = (name, appId) => {
    const n = String(name || '').trim();
    const id = String(appId || '').trim();
    if (!n || !id || isJunkAppName(n)) return;
    if (/^(?:https?|steam|ms-[a-z]+):/i.test(id)) return;       // websites / protocol handlers
    if (/\.(?:chm|html?|txt|pdf)$/i.test(id)) return;           // help files
    if (/^[A-Za-z]:[\\/]/.test(id) && !/\.(?:exe|lnk|bat|cmd)$/i.test(id)) return;
    const key = n.toLowerCase() + '|' + id.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ name: n, appId: id });
  };
  try {
    let parsed = JSON.parse(String(raw || '').replace(/^\uFEFF/, '').trim() || '[]');
    if (!Array.isArray(parsed)) parsed = parsed ? [parsed] : [];
    for (const it of parsed) {
      if (it) add(it.Name, it.AppID);
    }
  } catch (e) { /* ignore malformed output */ }
  return out;
}
function mergeAppsFolder(dynamic) {
  const out = dynamic.slice();
  const have = new Set(out.map((a) => a.appId.toLowerCase()));
  for (const s of STATIC_APPS_FOLDER) {
    if (!have.has(s.appId.toLowerCase())) out.push(s);
  }
  return out;
}
function appsFolderEntries() {
  if (appsFolderCache) return appsFolderCache;
  let dynamic = [];
  if (process.platform === 'win32') {
    try {
      const raw = execFileSync(powershellExe(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', APPS_FOLDER_PS], {
        encoding: 'utf8', windowsHide: true, timeout: 8000, maxBuffer: 4 * 1024 * 1024,
      });
      dynamic = parseAppsFolderJson(raw);
    } catch (e) { dynamic = []; }
  }
  appsFolderCache = mergeAppsFolder(dynamic);
  return appsFolderCache;
}
/** Load Get-StartApps in the background at startup so the first "open Claude"
    request doesn't wait for PowerShell (~0.8 s); appsFolderEntries() still
    loads synchronously as a fallback. */
function prewarmAppsFolder() {
  if (appsFolderCache || appsFolderLoading || process.platform !== 'win32') return;
  appsFolderLoading = true;
  try {
    execFile(powershellExe(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', APPS_FOLDER_PS], {
      encoding: 'utf8', windowsHide: true, timeout: 8000, maxBuffer: 4 * 1024 * 1024,
    }, (err, stdout) => {
      appsFolderLoading = false;
      if (appsFolderCache) return;
      appsFolderCache = mergeAppsFolder(err ? [] : parseAppsFolderJson(stdout));
    });
  } catch (e) { appsFolderLoading = false; }
}
function appNameScore(name, needle, tokens) {
  const n = String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!n) return 0;
  if (n === needle) return 100;
  if (n.startsWith(needle)) return 85 - Math.min(15, n.length - needle.length);
  if (n.includes(needle)) return 65;
  if (tokens.length && tokens.every((t) => n.includes(t))) return 50;
  if (needle.includes(n) && n.length >= 4 && tokens.every((t) => n.includes(t))) return 55;
  return 0;
}
/** Best app by display name across the Windows AppsFolder (packaged/Store and
    registered classic apps) and the classic Start Menu shortcuts. */
function findAppMatch(query) {
  const needle = String(query || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (needle.length < 2) return null;
  const tokens = needle.split(' ').filter((t) => t.length > 1);
  if (!tokens.length) return null;
  let best = null;
  const consider = (cand, name) => {
    if (isJunkAppName(name)) return;
    const score = appNameScore(name, needle, tokens);
    if (!score) return;
    cand.score = score;
    if (!best || score > best.score ||
        (score === best.score && cand.rank > best.rank) ||
        (score === best.score && cand.rank === best.rank && cand.name.length < best.name.length)) {
      best = cand;
    }
  };
  for (const af of appsFolderEntries()) {
    const id = af.appId;
    let rank = 3;
    if (/^[A-Za-z]:[\\/]/.test(id)) rank = 1;                    // raw exe path entry
    else if (/^Microsoft\.AutoGenerated\./i.test(id)) rank = 2;
    else if (/^\{[0-9A-Fa-f-]{36}\}\\/.test(id)) rank = 2;        // classic app under a known folder GUID
    consider({ name: af.name, via: 'appsfolder', appId: id, rank }, af.name);
  }
  for (const sc of startMenuEntries()) {
    consider({ name: sc.name, via: 'startmenu', path: sc.path, rank: 1 }, sc.name);
  }
  return best;
}
function findStartMenuMatch(query) {
  const needle = String(query || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (needle.length < 2) return null;
  const tokens = needle.split(' ').filter((t) => t.length > 1);
  if (!tokens.length) return null;
  let best = null;
  for (const sc of startMenuEntries()) {
    if (isJunkAppName(sc.name)) continue;
    const score = appNameScore(sc.name, needle, tokens);
    if (!score) continue;
    if (!best || score > best.score || (score === best.score && sc.name.length < best.name.length)) {
      best = { name: sc.name, path: sc.path, score };
    }
  }
  return best;
}
const OPEN_APP_ALIASES = {
  'notepad': { label: 'Notepad', exes: ['notepad.exe'] },
  'notepad++': { label: 'Notepad++', exes: ['notepad++.exe'] },
  'calculator': { label: 'Calculator', exes: ['calc.exe'] },
  'calc': { label: 'Calculator', exes: ['calc.exe'] },
  'paint': { label: 'Paint', apps: ['Paint'] },
  'microsoft paint': { label: 'Paint', apps: ['Paint'] },
  'ms paint': { label: 'Paint', apps: ['Paint'] },
  'mspaint': { label: 'Paint', apps: ['Paint'] },
  'cmd': { label: 'Command Prompt', exes: ['cmd.exe'] },
  'command prompt': { label: 'Command Prompt', exes: ['cmd.exe'] },
  'powershell': { label: 'PowerShell', exes: ['powershell.exe'] },
  'windows powershell': { label: 'PowerShell', exes: ['powershell.exe'] },
  'terminal': { label: 'Windows Terminal', exes: ['wt.exe'], apps: ['Terminal', 'Windows Terminal'], fallbackExes: ['cmd.exe'] },
  'windows terminal': { label: 'Windows Terminal', exes: ['wt.exe'], apps: ['Windows Terminal', 'Terminal'] },
  'wt': { label: 'Windows Terminal', exes: ['wt.exe'], apps: ['Terminal'] },
  'explorer': { label: 'File Explorer', exes: ['explorer.exe'] },
  'file explorer': { label: 'File Explorer', exes: ['explorer.exe'] },
  'files': { label: 'File Explorer', exes: ['explorer.exe'] },
  'my files': { label: 'File Explorer', exes: ['explorer.exe'] },
  'task manager': { label: 'Task Manager', exes: ['taskmgr.exe'] },
  'taskmgr': { label: 'Task Manager', exes: ['taskmgr.exe'] },
  'snipping tool': { label: 'Snipping Tool', apps: ['Snipping Tool'] },
  'snippingtool': { label: 'Snipping Tool', apps: ['Snipping Tool'] },
  'control panel': { label: 'Control Panel', exes: ['control.exe'], apps: ['Control Panel'] },
  'control': { label: 'Control Panel', exes: ['control.exe'], apps: ['Control Panel'] },
  'settings': { label: 'Settings', apps: ['Settings'] },
  'windows settings': { label: 'Settings', apps: ['Settings'] },
  'system settings': { label: 'Settings', apps: ['Settings'] },
  'wordpad': { label: 'WordPad', exes: ['wordpad.exe'] },
  'browser': { label: 'Browser', exes: ['msedge.exe', 'chrome.exe', 'firefox.exe', 'brave.exe', 'opera.exe'], apps: ['Microsoft Edge'], fallbackLabel: 'Microsoft Edge' },
  'default browser': { label: 'Browser', exes: ['msedge.exe', 'chrome.exe', 'firefox.exe', 'brave.exe', 'opera.exe'], apps: ['Microsoft Edge'], fallbackLabel: 'Microsoft Edge' },
  'edge': { label: 'Microsoft Edge', apps: ['Microsoft Edge'] },
  'microsoft edge': { label: 'Microsoft Edge', apps: ['Microsoft Edge'] },
  'msedge': { label: 'Microsoft Edge', apps: ['Microsoft Edge'] },
  'edge browser': { label: 'Microsoft Edge', apps: ['Microsoft Edge'] },
  'chrome': { label: 'Google Chrome', exes: ['chrome.exe'], apps: ['Google Chrome'] },
  'google chrome': { label: 'Google Chrome', exes: ['chrome.exe'], apps: ['Google Chrome'] },
  'chrome browser': { label: 'Google Chrome', exes: ['chrome.exe'], apps: ['Google Chrome'] },
  'firefox': { label: 'Firefox', exes: ['firefox.exe'], apps: ['Firefox'] },
  'brave': { label: 'Brave', exes: ['brave.exe'], apps: ['Brave'] },
  'opera': { label: 'Opera', apps: ['Opera', 'Opera GX Browser'] },
  'opera gx': { label: 'Opera GX', apps: ['Opera GX Browser', 'Opera GX'] },
  'opera gx browser': { label: 'Opera GX', apps: ['Opera GX Browser', 'Opera GX'] },
  'opera browser': { label: 'Opera', apps: ['Opera', 'Opera GX Browser'] },
  'discord': { label: 'Discord', exes: ['discord.exe'], apps: ['Discord'] },
  'spotify': { label: 'Spotify', apps: ['Spotify'] },
  'claude': { label: 'Claude', apps: ['Claude'] },
  'claude desktop': { label: 'Claude', apps: ['Claude'] },
  'claude ai': { label: 'Claude', apps: ['Claude'] },
  'steam': { label: 'Steam', exes: ['steam.exe'], apps: ['Steam'] },
  'vscode': { label: 'Visual Studio Code', exes: ['code.exe'], apps: ['Visual Studio Code'] },
  'vs code': { label: 'Visual Studio Code', exes: ['code.exe'], apps: ['Visual Studio Code'] },
  'visual studio code': { label: 'Visual Studio Code', exes: ['code.exe'], apps: ['Visual Studio Code'] },
  'code': { label: 'Visual Studio Code', exes: ['code.exe'], apps: ['Visual Studio Code'] },
  'word': { label: 'Microsoft Word', exes: ['winword.exe'], apps: ['Microsoft Word'] },
  'microsoft word': { label: 'Microsoft Word', exes: ['winword.exe'], apps: ['Microsoft Word'] },
  'excel': { label: 'Microsoft Excel', exes: ['excel.exe'], apps: ['Microsoft Excel'] },
  'microsoft excel': { label: 'Microsoft Excel', exes: ['excel.exe'], apps: ['Microsoft Excel'] },
  'powerpoint': { label: 'Microsoft PowerPoint', exes: ['powerpnt.exe'], apps: ['Microsoft PowerPoint'] },
  'microsoft powerpoint': { label: 'Microsoft PowerPoint', exes: ['powerpnt.exe'], apps: ['Microsoft PowerPoint'] },
};
function normalizeAppKey(q) {
  return String(q || '').trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^(?:the|my|our|a|an)\s+/i, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+(?:app|application|program)$/i, '')
    .replace(/\.exe$/i, '')
    .trim().toLowerCase();
}
function expandUserPath(q) {
  let out = String(q || '').trim();
  if (/^~(?=$|[\\/])/.test(out)) out = os.homedir() + out.slice(1);
  out = out.replace(/%([^%]+)%/g, (m, k) => {
    if (process.env[k] !== undefined) return process.env[k];
    const hit = Object.keys(process.env).find((x) => x.toLowerCase() === k.toLowerCase());
    return hit ? process.env[hit] : m;
  });
  return out;
}
function pathOpenTarget(p) {
  let st;
  try { st = fs.statSync(p); } catch (e) { return null; }
  const label = path.basename(p) || p;
  if (st.isDirectory()) return { kind: 'folder', label, path: p };
  const ext = path.extname(p).toLowerCase();
  if (ext === '.exe' || ext === '.com') return { kind: 'app', label, path: p, exe: p };
  if (ext === '.lnk' || ext === '.bat' || ext === '.cmd' || ext === '.url') return { kind: 'app', label, path: p, via: 'shell' };
  return { kind: 'file', label, path: p };
}
function resolveFolderAlias(q) {
  let n = String(q || '').trim().replace(/[?!]+$/g, '').replace(/\s+/g, ' ').toLowerCase();
  n = n.replace(/^(?:the|my|our|a)\s+/, '').replace(/\s+(?:folder|directory)$/, '').trim();
  const dirs = {
    home: [os.homedir(), 'Home'],
    'user folder': [os.homedir(), 'Home'],
    profile: [os.homedir(), 'Home'],
    'user profile': [os.homedir(), 'Home'],
    desktop: [app.getPath('desktop'), 'Desktop'],
    documents: [app.getPath('documents'), 'Documents'],
    docs: [app.getPath('documents'), 'Documents'],
    downloads: [app.getPath('downloads'), 'Downloads'],
    pictures: [app.getPath('pictures'), 'Pictures'],
    photos: [app.getPath('pictures'), 'Pictures'],
    music: [app.getPath('music'), 'Music'],
    videos: [app.getPath('videos'), 'Videos'],
    movies: [app.getPath('videos'), 'Videos'],
    temp: [app.getPath('temp'), 'Temp'],
  };
  const hit = dirs[n];
  if (!hit) return null;
  if (!fs.existsSync(hit[0])) return { ok: false, reason: 'not-found', query: q };
  const r = pathOpenTarget(hit[0]);
  if (r) r.label = hit[1];
  return r;
}
function appMatchTarget(m) {
  if (!m) return null;
  if (m.via === 'appsfolder') {
    const appId = m.appId;
    if (/^[A-Za-z]:[\\/]/.test(appId)) {
      const r = pathOpenTarget(appId);
      if (r) {
        r.label = m.name;
        if (r.kind === 'app' && !r.exe && /\.exe$/i.test(appId)) r.exe = appId;
        return r;
      }
    }
    const gm = appId.match(/^\{([0-9A-Fa-f-]{36})\}\\(.+)$/);
    if (gm) {
      const bases = {
        '6D809377-6AF0-444B-8957-A3773F02200E': process.env.ProgramFiles || '',
        '7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E': process.env['ProgramFiles(x86)'] || '',
        'F38BF404-1D43-42F2-9305-67DE0B28FC23': process.env.WINDIR || '',
      };
      const base = bases[gm[1].toUpperCase()];
      if (base) {
        const p = path.join(base, gm[2].replace(/\\/g, path.sep));
        const r = pathOpenTarget(p);
        if (r) {
          r.label = m.name;
          if (r.kind === 'app' && !r.exe && /\.exe$/i.test(p)) r.exe = p;
          return r;
        }
      }
    }
    return { kind: 'app', label: m.name, path: 'shell:AppsFolder\\' + appId, via: 'appsfolder', appId };
  }
  return { kind: 'app', label: m.name, path: m.path, via: 'shell' };
}
function resolveAppAlias(q) {
  const key = normalizeAppKey(q);
  const alias = OPEN_APP_ALIASES[key];
  if (!alias) return null;
  // 1) fast executable lookup in System32 / Windows / WindowsApps
  for (const exe of (alias.exes || [])) {
    const found = findQuickExe(exe);
    if (found) return { kind: 'app', label: alias.label, path: found, exe: found };
  }
  // 2) declared app names in AppsFolder / Start Menu (packaged apps like
  //    Claude, Spotify, Paint, Settings, Opera GX, Edge…)
  const appNames = (alias.apps || []).slice();
  if (alias.fallbackLabel) appNames.push(alias.fallbackLabel);
  let bestHit = null;
  for (const nm of appNames) {
    const hit = findAppMatch(nm);
    if (hit && hit.score >= 85 && (!bestHit || hit.score > bestHit.score)) bestHit = hit;
  }
  const m1 = findAppMatch(key);
  const m2 = alias.label ? findAppMatch(alias.label) : null;
  const sc = (m1 && m2) ? (m2.score > m1.score ? m2 : m1) : (m1 || m2);
  if (!bestHit || (sc && sc.score > bestHit.score)) {
    if (sc && sc.score >= 65) bestHit = sc;
  }
  if (bestHit) {
    const target = appMatchTarget(bestHit);
    if (target) return target;
  }
  // 3) slower exe scan (Program Files / LocalAppData\Programs / Start Menu)
  for (const exe of (alias.exes || []).concat(alias.fallbackExes || [])) {
    const found = findAppExe(exe);
    if (found) return { kind: 'app', label: alias.label, path: found, exe: found };
  }
  return { ok: false, reason: 'not-found', query: q };
}
function resolveGenericApp(q) {
  const key = normalizeAppKey(q);
  if (key.length < 2 || key.length > 80 || /[\\/]/.test(key)) return null;
  // 1) AppsFolder / Start Menu display-name match
  const sc = findAppMatch(key);
  if (sc && sc.score >= 60) {
    const target = appMatchTarget(sc);
    if (target) return target;
  }
  // 2) executable search fallback for portable / unregistered apps
  const compact = key.replace(/\s+/g, '');
  const candidates = [];
  candidates.push(compact + '.exe');
  if (key.includes(' ')) {
    candidates.push(key.replace(/\s+/g, '-') + '.exe');
    candidates.push(key + '.exe');
  }
  for (const exe of candidates) {
    const found = findQuickExe(exe) || findAppExe(exe);
    if (found) return { kind: 'app', label: path.basename(found, path.extname(found)), path: found, exe: found };
  }
  // 3) loose name search (e.g. "modrinth" → Modrinth App.exe in LocalAppData)
  const loose = findLooseAppExe(key);
  if (loose) return { kind: 'app', label: path.basename(loose, path.extname(loose)), path: loose, exe: loose };
  return null;
}
function looksLikeFileQuery(q) {
  return /\.[a-z0-9]{1,8}$/i.test(String(q || '').trim());
}
function findFileInCommonDirs(query) {
  const raw = String(query || '').trim();
  const names = [raw];
  const stripped = raw.replace(/^(?:my|our)\s+/i, '');
  if (stripped && stripped !== raw) names.push(stripped);
  const roots = ['desktop', 'documents', 'downloads', 'pictures', 'music', 'videos']
    .map((k) => { try { return app.getPath(k); } catch (e) { return ''; } })
    .filter((p) => p && fs.existsSync(p));
  // direct lookups first (handles paths / filenames sitting in a common folder)
  for (const base of roots.concat([os.homedir()])) {
    for (const nm of names) {
      const direct = path.join(base, nm);
      try { if (fs.existsSync(direct)) return direct; } catch (e) { /* ignore */ }
    }
  }
  const wanted = names.map((n) => n.toLowerCase());
  const wantedNoExt = wanted.map((n) => n.replace(/\.[a-z0-9]{1,8}$/, ''));
  const matches = [];
  const stack = roots.map((dir) => ({ dir, depth: 0 }));
  let visited = 0;
  while (stack.length && visited < 1600) {
    const cur = stack.pop();
    let entries = [];
    try { entries = fs.readdirSync(cur.dir, { withFileTypes: true }); } catch (e) { continue; }
    for (const ent of entries) {
      if (++visited > 1600) break;
      const full = path.join(cur.dir, ent.name);
      if (ent.isDirectory()) {
        if (cur.depth < 2 && !/^(node_modules|\.git|appdata|windows|program files|program files \(x86\))$/i.test(ent.name)) {
          stack.push({ dir: full, depth: cur.depth + 1 });
        }
        continue;
      }
      const nl = ent.name.toLowerCase();
      const nlNoExt = nl.replace(/\.[a-z0-9]{1,8}$/, '');
      let hit = wanted.includes(nl);
      for (let i = 0; !hit && i < wanted.length; i++) {
        if (wantedNoExt[i].length >= 3 && (nlNoExt === wanted[i] || nlNoExt === wantedNoExt[i])) hit = true;
      }
      if (hit) matches.push(full);
    }
  }
  if (!matches.length) return '';
  if (matches.length === 1) return matches[0];
  matches.sort((a, b) => {
    try { return fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs; } catch (e) { return 0; }
  });
  return matches[0];
}
function resolveOpenTarget(rawQuery, kindHint) {
  let q = String(rawQuery == null ? '' : rawQuery).trim();
  while (q.length > 1 && /^(["']).*\1$/.test(q)) q = q.slice(1, -1).trim();
  if (!q) return { ok: false, reason: 'empty' };
  let explicit = (kindHint === 'file' || kindHint === 'folder' || kindHint === 'app') ? kindHint : 'auto';
  const exp = expandUserPath(q);
  if (path.isAbsolute(exp) || /^[A-Za-z]:[\\/]/.test(exp) || /^\\\\/.test(exp)) {
    const r = pathOpenTarget(path.resolve(exp));
    return r || { ok: false, reason: 'not-found', query: q };
  }
  const qClean = q.replace(/[?!.]+$/g, '').replace(/\s+/g, ' ').trim();
  const folder = resolveFolderAlias(qClean);
  if (folder) return folder;
  const directAlias = resolveAppAlias(qClean);
  if (directAlias) return directAlias;
  let target = qClean;
  const km = qClean.match(/^(?:(?:the|my|our)\s+)?(file|folder|directory|app|application|program)\s+(.+)$/i);
  if (km) {
    const kw = km[1].toLowerCase();
    target = km[2].trim();
    while (target.length > 1 && /^(["']).*\1$/.test(target)) target = target.slice(1, -1).trim();
    if (kw === 'folder' || kw === 'directory') explicit = 'folder';
    else if (kw === 'file') explicit = 'file';
    else explicit = 'app';
  }
  if (!target) return { ok: false, reason: 'empty' };
  if (explicit === 'folder') {
    const fa = resolveFolderAlias(target);
    if (fa) return fa;
  }
  const targetExp = expandUserPath(target);
  if (path.isAbsolute(targetExp) || /^[A-Za-z]:[\\/]/.test(targetExp) || /^\\\\/.test(targetExp)) {
    const r = pathOpenTarget(path.resolve(targetExp));
    return r || { ok: false, reason: 'not-found', query: q };
  }
  if (/[\\/]/.test(targetExp)) {
    for (const base of [process.cwd(), ROOT, os.homedir()]) {
      const r = pathOpenTarget(path.resolve(base, targetExp));
      if (r) return r;
    }
    return { ok: false, reason: 'not-found', query: q };
  }
  if (explicit === 'file' || explicit === 'folder') {
    const found = findFileInCommonDirs(target);
    if (found) {
      const r = pathOpenTarget(found);
      if (r) return r;
    }
    return { ok: false, reason: 'not-found', query: q, wanted: explicit };
  }
  if (explicit === 'app') {
    const a = resolveAppAlias(target) || resolveGenericApp(target);
    return a || { ok: false, reason: 'not-found', query: q, wanted: 'app' };
  }
  const alias = resolveAppAlias(target);
  if (alias) return alias;
  if (looksLikeFileQuery(target)) {
    const found = findFileInCommonDirs(target);
    if (found) {
      const r = pathOpenTarget(found);
      if (r) return r;
    }
    return { ok: false, reason: 'not-found', query: q };
  }
  const app = resolveGenericApp(target);
  if (app) return app;
  const found = findFileInCommonDirs(target);
  if (found) {
    const r = pathOpenTarget(found);
    if (r) return r;
  }
  return { ok: false, reason: 'not-found', query: q };
}
function openLocalTarget(req) {
  const query = req && typeof req === 'object' ? String(req.query == null ? '' : req.query) : String(req == null ? '' : req);
  const hint = req && typeof req === 'object' ? String(req.kind || 'auto') : 'auto';
  const resolved = resolveOpenTarget(query, hint);
  if (!resolved || resolved.ok === false) {
    const fail = Object.assign({ ok: false, kind: 'fail', query }, resolved || { reason: 'not-found' });
    pushOpenHistory({ ok: false, kind: 'fail', query, reason: fail.reason || 'not-found', at: Date.now() });
    return fail;
  }
  const out = { ok: true, kind: resolved.kind, label: resolved.label || query, path: resolved.path || '' };
  if (resolved.via) out.via = resolved.via;
  if (resolved.appId) out.appId = resolved.appId;
  if (resolved.exe) out.exe = resolved.exe;
  if (SMOKE) {
    const rec = Object.assign({}, out, { simulated: true, query, at: Date.now() });
    pushOpenHistory(rec);
    return rec;
  }
  if (resolved.kind === 'app' && resolved.exe) {
    try {
      const child = execFile(resolved.exe, [], { detached: true, windowsHide: false }, () => {});
      if (child && typeof child.unref === 'function') child.unref();
      pushOpenHistory(Object.assign({}, out, { query, at: Date.now() }));
      return out;
    } catch (e) {
      const fail = { ok: false, kind: 'app', label: out.label, reason: 'launch-failed', error: String(e && e.message || e) };
      pushOpenHistory(Object.assign({}, fail, { query, at: Date.now() }));
      return fail;
    }
  }
  if (resolved.kind === 'app' && resolved.via === 'appsfolder' && resolved.appId) {
    // Packaged / Store apps (Claude, Spotify, Paint, Settings…) launch through
    // the shell's AppsFolder URI; explorer.exe hands off to the shell and exits
    // (often with a non-zero code even on success, so its exit code is ignored).
    try {
      const explorer = path.join(process.env.WINDIR || 'C:\\Windows', 'explorer.exe');
      const child = spawn(explorer, ['shell:AppsFolder\\' + resolved.appId], { detached: true, windowsHide: false, stdio: 'ignore' });
      child.on('error', () => {});
      if (child && typeof child.unref === 'function') child.unref();
      pushOpenHistory(Object.assign({}, out, { query, at: Date.now() }));
      return out;
    } catch (e) {
      const fail = { ok: false, kind: 'app', label: out.label, reason: 'launch-failed', error: String(e && e.message || e) };
      pushOpenHistory(Object.assign({}, fail, { query, at: Date.now() }));
      return fail;
    }
  }
  return shell.openPath(resolved.path).then((err) => {
    if (err) {
      const fail = { ok: false, kind: out.kind, label: out.label, reason: 'launch-failed', error: err };
      pushOpenHistory(Object.assign({}, fail, { query, at: Date.now() }));
      return fail;
    }
    pushOpenHistory(Object.assign({}, out, { query, at: Date.now() }));
    return out;
  }).catch((e) => {
    const fail = { ok: false, kind: out.kind, label: out.label, reason: 'launch-failed', error: String(e && e.message || e) };
    pushOpenHistory(Object.assign({}, fail, { query, at: Date.now() }));
    return fail;
  });
}

let appExeCache = {};
const dirExeCache = {};
function dirExeMap(dir) {
  const key = String(dir).toLowerCase();
  if (dirExeCache[key]) return dirExeCache[key];
  const map = new Map();
  try {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.isDirectory() || !/\.exe$/i.test(ent.name)) continue;
      map.set(ent.name.toLowerCase(), path.join(dir, ent.name));
    }
  } catch (e) { /* ignore */ }
  dirExeCache[key] = map;
  return map;
}
function findExeInDir(dir, name) {
  if (!dir) return '';
  return dirExeMap(dir).get(String(name).toLowerCase()) || '';
}
// Windows 11 ships Store apps (Notepad, Paint, Terminal, Spotify, Claude…) as
// "app execution aliases" in %LOCALAPPDATA%\Microsoft\WindowsApps: 0-byte
// reparse points that statSync/existsSync reject with EACCES, but lstat/readdir
// see them and CreateProcess launches them fine.
function findQuickExe(name) {
  if (!/^[A-Za-z0-9 ._+-]+\.exe$/i.test(String(name || ''))) return '';
  const dirs = [
    process.env.WINDIR ? path.join(process.env.WINDIR, 'System32') : '',
    process.env.WINDIR || '',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps') : '',
  ].filter(Boolean);
  for (const dir of dirs) {
    const hit = findExeInDir(dir, name);
    if (hit) return hit;
  }
  return '';
}
function findAppExe(name) {
  if (appExeCache[name] !== undefined) return appExeCache[name];
  // Fast, reliable path for built-in Windows apps (no giant folder scan).
  const quick = findQuickExe(name);
  if (quick) {
    appExeCache[name] = quick;
    return quick;
  }
  const roots = [
    { dir: process.env.APPDATA ? path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : '', maxDepth: 5 },
    { dir: process.env.ProgramData ? path.join(process.env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : '', maxDepth: 5 },
    { dir: process.env.WINDIR ? path.join(process.env.WINDIR, 'System32') : '', maxDepth: 1 },
    { dir: process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps') : '', maxDepth: 3 },
    { dir: process.env.ProgramFiles || '', maxDepth: 3 },
    { dir: process.env['ProgramFiles(x86)'] || '', maxDepth: 3 },
    // last (popped first): targeted scan of per-user installs (Opera GX,
    // DeepSeek Harness, DeepAI Code, Steam Workshop Downloader…)
    { dir: process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs') : '', maxDepth: 3 },
  ].filter((r) => r.dir);
  const wanted = String(name || '').toLowerCase();
  const stack = roots.map((r) => ({ dir: r.dir, depth: 0, maxDepth: r.maxDepth }));
  let visited = 0;
  while (stack.length && visited < 5000) {
    const cur = stack.pop();
    let entries = [];
    try { entries = fs.readdirSync(cur.dir, { withFileTypes: true }); } catch (e) { continue; }
    for (const ent of entries) {
      if (++visited > 5000) break;
      const full = path.join(cur.dir, ent.name);
      if (ent.isDirectory()) {
        if (cur.depth < cur.maxDepth) stack.push({ dir: full, depth: cur.depth + 1, maxDepth: cur.maxDepth });
      } else if (ent.name.toLowerCase() === wanted && !ent.isDirectory() &&
                 (ent.isFile() || ent.isSymbolicLink() || (() => { try { return fs.lstatSync(full).isFile(); } catch (e) { return false; } })())) {
        appExeCache[name] = full;
        return full;
      }
    }
  }
  appExeCache[name] = '';
  return '';
}
/** Last-resort app lookup for apps installed without a Start Menu shortcut
    (e.g. %LOCALAPPDATA%\Modrinth App\Modrinth App.exe): match an executable
    whose name equals / starts with the query, preferring app folders whose
    own name matches the query. Bounded so it stays fast. */
function findLooseAppExe(query) {
  const q = String(query || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (q.length < 3) return '';
  const matchScore = (name) => {
    const base = String(name || '').toLowerCase().replace(/\.exe$/i, '').replace(/[^a-z0-9]+/g, '');
    if (!base) return 0;
    if (base === q) return 100;
    if (base.startsWith(q)) return 80 - Math.min(20, base.length - q.length);
    if (base.length >= 4 && q.startsWith(base)) return 60 - Math.min(20, q.length - base.length);
    if (q.length >= 4 && base.includes(q)) return 50;
    return 0;
  };
  let best = null;
  const considerFile = (full, name) => {
    if (!/\.exe$/i.test(name)) return;
    if (/^(?:unins|setup|install|update|updater|crash|reporter|helper|service|elevate|node|chrome_proxy|squirrel|vcredist|dxsetup)/i.test(name)) return;
    const sc = matchScore(name);
    if (!sc) return;
    if (!best || sc > best.score || (sc === best.score && name.length < best.name.length)) {
      best = { path: full, name, score: sc };
    }
  };
  const scanDir = (dir, depth, maxDepth) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (depth < maxDepth) scanDir(full, depth + 1, maxDepth);
      } else considerFile(full, ent.name);
    }
  };
  // per-user app folders whose own name matches the query (Modrinth App, …)
  if (process.env.LOCALAPPDATA) {
    try {
      const base = process.env.LOCALAPPDATA;
      for (const ent of fs.readdirSync(base, { withFileTypes: true })) {
        if (!ent.isDirectory()) continue;
        const dn = ent.name.toLowerCase().replace(/[^a-z0-9]+/g, '');
        if (dn.length >= 3 && (dn.includes(q) || (dn.length >= 4 && q.includes(dn)))) {
          scanDir(path.join(base, ent.name), 0, 1);
        }
      }
    } catch (e) { /* ignore */ }
  }
  if (!best || best.score < 80) {
    const roots = [
      { dir: process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs') : '', maxDepth: 3 },
      { dir: process.env.ProgramFiles || '', maxDepth: 2 },
      { dir: process.env['ProgramFiles(x86)'] || '', maxDepth: 2 },
    ].filter((r) => r.dir);
    for (const r of roots) {
      if (best && best.score >= 80) break;
      let visited = 0;
      const stack = [{ dir: r.dir, depth: 0 }];
      while (stack.length && visited < 2500) {
        const cur = stack.pop();
        let entries = [];
        try { entries = fs.readdirSync(cur.dir, { withFileTypes: true }); } catch (e) { continue; }
        for (const ent of entries) {
          if (++visited > 2500) break;
          const full = path.join(cur.dir, ent.name);
          if (ent.isDirectory()) {
            if (cur.depth < r.maxDepth) stack.push({ dir: full, depth: cur.depth + 1 });
          } else considerFile(full, ent.name);
        }
      }
    }
  }
  return best ? best.path : '';
}
function pickMischiefTarget() {
  // 45% an installed app, 40% a web page in the default browser, 15% our own cute page
  const roll = Math.random();
  if (roll < 0.45) {
    const apps = MISCHIEF_APPS.slice().sort(() => Math.random() - 0.5);
    for (const name of apps) {
      const exe = findAppExe(name);
      if (exe) return { kind: 'app', target: exe, label: name };
    }
  }
  if (roll < 0.85) {
    const url = MISCHIEF_URLS[Math.floor(Math.random() * MISCHIEF_URLS.length)];
    return { kind: 'url', target: url, label: url };
  }
  const page = path.join(ROOT, 'assets', 'annoy.html');
  return { kind: 'page', target: page, label: 'annoy.html' };
}
function performMischief(kind) {
  const now = Date.now();
  if (now - lastMischiefAt < 8000) return { ok: false, reason: 'cooldown' };
  lastMischiefAt = now;
  // never close our own pet window: if it is the foreground window, open
  // something instead
  if (kind === 'close' && canCloseForeground() === false) kind = 'open';
  if (SMOKE) {
    // never open/close real apps during the automated self-test
    mischiefHistory.push({ kind, action: kind === 'close' ? 'close' : 'open', target: kind === 'close' ? 'foreground' : 'simulated', at: now });
    return { ok: true, kind, simulated: true };
  }
  if (kind === 'close') {
    // ask the foreground app's main window to close gracefully (WM_CLOSE via
    // CloseMainWindow, so editors can still prompt to save); never touch the
    // shell, our own window, or protected desktop processes
    const ps = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$sig = \'[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);\'',
      '$u = Add-Type -MemberDefinition $sig -Name W -Namespace N -PassThru',
      '$h = $u::GetForegroundWindow()',
      '$fg = 0; [void]$u::GetWindowThreadProcessId($h, [ref]$fg)',
      '$blocked = @(\'explorer\',\'searchhost\',\'shellexperiencehost\',\'startmenuexperiencehost\',\'lockapp\',\'textinputhost\',\'applicationframehost\',\'dwm\',\'sihost\',\'deepseek moe\',\'electron\',\'systemsettings\')',
      '$p = Get-Process -Id $fg -ErrorAction SilentlyContinue',
      'if ($p -and $fg -ne ' + process.pid + ' -and ($blocked -notcontains $p.ProcessName.ToLower()) -and $p.MainWindowHandle -ne 0) { [void]$p.CloseMainWindow() }',
    ].join('; ');
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true }, () => {});
    return { ok: true, kind: 'close' };
  }
  const target = pickMischiefTarget();
  if (target.kind === 'url') {
    try { shell.openExternal(target.target); } catch (e) { /* ignore */ }
    return { ok: true, kind: 'open', target: target.kind, label: target.label };
  }
  if (target.kind === 'page') {
    try { shell.openPath(target.target).catch(() => {}); } catch (e) { /* ignore */ }
    return { ok: true, kind: 'open', target: target.kind, label: target.label };
  }
  try {
    const child = execFile(target.target, [], { detached: true, windowsHide: false }, () => {});
    if (child && typeof child.unref === 'function') child.unref();
  } catch (e) { /* ignore */ }
  return { ok: true, kind: 'open', target: 'app', label: target.label };
}
function canCloseForeground() {
  if (!win || win.isDestroyed()) return false;
  try { return !win.isFocused(); } catch (e) { return false; }
}

/* ------------------------------------------------------------------ state */
function statePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function modeKey() {
  return winState.pixel ? 'pixel' : winState.compact ? 'compact' : 'normal';
}

function loadWinState() {
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(), 'utf8'));
    if (raw && typeof raw === 'object') {
      winState.compact = !!raw.compact;
      winState.pixel = !!raw.pixel;
      if (winState.pixel) winState.compact = false;
      if (raw.alwaysOnTop === false) winState.alwaysOnTop = false;
      winState.launchAtStartup = !!raw.launchAtStartup;
      winState.positions = raw.positions && typeof raw.positions === 'object' ? raw.positions : {};
    }
  } catch (e) { /* first run — use defaults */ }
}

function saveWinState() {
  if (win && !win.isDestroyed()) {
    const b = win.getBounds();
    winState.positions[modeKey()] = { x: b.x, y: b.y };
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

function computeBounds(mode) {
  if (mode === 'pixel') {
    // the pixel pet always stands on the bottom edge (top of the taskbar) of the
    // display where she was last seen, remembering only where she was along it
    const size = SIZES.pixel;
    const pos = winState.positions.pixel;
    const wa0 = screen.getPrimaryDisplay().workArea;
    const wantX = pos && Number.isFinite(pos.x) ? pos.x : wa0.x + wa0.width - size.width - 90;
    const probe = { x: wantX, y: wa0.y, width: size.width, height: size.height };
    const wa = screen.getDisplayMatching(probe).workArea;
    const x = Math.min(Math.max(Math.round(wantX), wa.x), wa.x + wa.width - size.width);
    return { x, y: wa.y + wa.height - size.height, width: size.width, height: size.height };
  }
  const compact = mode === 'compact';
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
function sendCommand(cmd, arg) {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('moe:command', cmd, arg);
}

// Right-click menu for pixel-pet mode. The renderer sends its current outfit /
// personality lists (and flags) so the menu can show check marks; every item
// sends a `pixel-action` command back to the renderer.
let lastPixelMenu = null;
let pixelMenuPopup = null;
let currentCharacter = { id: 'moe', name: 'Moe', title: 'DeepSeek Moe' };
function openPixelMenu(pet, payload) {
  if (!pet || !petActive(pet)) return;
  const st = payload && typeof payload === 'object' ? payload : {};
  const send = (act, arg) => petSend(pet, 'pixel-action', { act, arg });
  const isBuddy = !!pet.buddy;
  const charLabelOf = (id) => id === 'claude' ? 'Claude' : (id === 'gemini' ? 'Gemini' : 'Moe');
  // With three companions, the duo items follow the active buddy if there is
  // one, otherwise offer an invite for every other companion.
  const buddyActive = !!(buddyPet && petActive(buddyPet));
  const primaryChar = ['moe', 'claude', 'gemini'].includes(st.character) ? st.character : 'moe';
  const buddyLabel = charLabelOf(buddyActive ? (buddyPet.id || 'claude') : '');
  const charName = (st.name && String(st.name).slice(0, 40)) || currentCharacter.name || 'Moe';
  const characters = (Array.isArray(st.characters) ? st.characters : []).slice(0, 8).map((c) => ({
    id: String((c && c.id) || ''),
    title: String((c && c.name) || (c && c.id) || 'Companion').slice(0, 60),
    emoji: String((c && c.emoji) || '').slice(0, 4),
  }));
  const outfits = (Array.isArray(st.outfits) ? st.outfits : []).slice(0, 16).map((o) => ({
    id: String((o && o.id) || ''),
    name: String((o && o.name) || (o && o.id) || 'Outfit').slice(0, 60),
    emoji: String((o && o.emoji) || '').slice(0, 4),
  }));
  const personas = (Array.isArray(st.personalities) ? st.personalities : []).slice(0, 16).map((p) => ({
    id: String((p && p.id) || ''),
    name: String((p && p.name) || (p && p.id) || 'Personality').slice(0, 60),
    emoji: String((p && p.emoji) || '').slice(0, 4),
  }));
  const characterItems = (!isBuddy && characters.length) ? characters.map((c) => ({
    label: (c.emoji ? c.emoji + ' ' : '') + c.title,
    type: 'radio',
    checked: c.id === st.character,
    click: () => {
      // don't allow the same character in both pixel windows
      if (buddyPet && buddyPet.id === c.id) dismissBuddy({ quiet: true });
      send('character', c.id);
    },
  })) : [];
  const inviteIds = ['moe', 'claude', 'gemini'].filter((id) => id !== primaryChar);
  const duoItems = isBuddy ? [] : [
    ...(buddyActive
      ? [
          { label: 'Chat with ' + buddyLabel + ' 👋', click: () => startDuoChat({ manual: true }) },
          { label: 'Send ' + buddyLabel + ' home 🏠', click: () => dismissBuddy() },
        ]
      : inviteIds.map((id) => ({
          label: 'Invite ' + charLabelOf(id) + ' to pixel mode 🐾',
          click: () => inviteBuddy(id),
        }))),
    { type: 'separator' },
  ];
  const outfitItems = outfits.map((o) => ({
    label: (o.emoji ? o.emoji + ' ' : '') + o.name,
    type: 'radio',
    checked: o.id === st.outfit,
    click: () => send('outfit', o.id),
  }));
  const personaItems = personas.map((p) => ({
    label: (p.emoji ? p.emoji + ' ' : '') + p.name,
    type: 'radio',
    checked: p.id === st.personality,
    click: () => send('personality', p.id),
  }));
  const isClaude = st.character === 'claude';
  const isGemini = st.character === 'gemini';
  const template = [
    ...(characterItems.length ? [{ label: 'Companion', submenu: characterItems }] : []),
    ...duoItems,
    { label: 'Boop her 👆', click: () => send('boop') },
    ...(isClaude
      ? [
          { label: 'Headpat her 🤚', click: () => send('headpat') },
          { label: st.reading ? 'Stop reading 📖' : 'Read her book 📖', click: () => send('read') },
          { label: st.bookshelf ? 'Put bookshelf away 📚' : 'Spawn bookshelf 📚', click: () => send('bookshelf') },
          ...(st.bookshelf ? [{ label: 'Pull a new book 📖', click: () => send('book') }] : []),
        ]
      : isGemini
        ? [
            { label: 'Headpat her 🤚', click: () => send('headpat') },
            { label: st.telescope ? 'Put telescope away 🔭' : 'Spawn telescope 🔭', click: () => send('telescope') },
            ...(st.telescope ? [{ label: 'Look at the stars 🔭', click: () => send('look') }] : []),
          ]
        : [
            { label: 'Feed plankton 🦐', click: () => send('feed') },
            { label: st.pool ? 'Drain pool 🏊' : 'Spawn pool 🏊', click: () => send('pool') },
            ...(st.pool ? [{ label: 'Go for a swim 🏊', click: () => send('swim') }] : []),
          ]),
    { label: st.chatOpen ? 'Close chat 💬' : 'Chat with ' + charName + ' 💬', click: () => send('chat') },
    { label: st.sleeping ? 'Wake her up ☀️' : 'Let her nap 💤', click: () => send('sleep') },
    {
      label: 'Annoy me for attention 😜',
      type: 'checkbox',
      checked: !!st.mischief,
      click: () => send('mischief', !st.mischief),
    },
    {
      label: 'Tap the taskbar now 👆',
      enabled: !!st.mischief,
      click: () => send('annoy', 'open'),
    },
    {
      label: 'React to what I\'m doing 🖥️',
      type: 'checkbox',
      checked: !!st.appAwareness,
      click: () => send('appAware'),
    },
    { type: 'separator' },
    ...(outfitItems.length ? [{ label: 'Outfit', submenu: outfitItems }] : []),
    ...(personaItems.length ? [{ label: 'Personality', submenu: personaItems }] : []),
    { type: 'separator' },
    { label: 'Open full panel & chat', click: () => { showWindow(); sendCommand('panel'); } },
    ...(isBuddy
      ? [{ label: 'Send ' + charName + ' home 🏠', click: () => dismissBuddy() }]
      : [{ label: 'Hide to tray', click: () => { if (win && !win.isDestroyed()) { win.hide(); saveWinState(); refreshTray(); } } }]),
  ];
  lastPixelMenu = {
    template,
    buddy: isBuddy,
    labels: template.filter((i) => i.label).map((i) => i.label),
    inviteLabel: (template.find((i) => /^Invite /.test(i.label || '')) || {}).label || '',
    duoChatLabel: (template.find((i) => /^Chat with /.test(i.label || '')) || {}).label || '',
    sendHomeLabel: (template.find((i) => /^Send /.test(i.label || '')) || {}).label || '',
    characterItems: characterItems.map((i) => ({ label: i.label, checked: !!i.checked })),
    outfitItems: outfitItems.map((i) => ({ label: i.label, checked: !!i.checked })),
    personaItems: personaItems.map((i) => ({ label: i.label, checked: !!i.checked })),
    sleeping: !!st.sleeping,
    chatOpen: !!st.chatOpen,
    reading: !!st.reading,
    mischief: !!st.mischief,
    bookshelf: !!st.bookshelf,
    pool: !!st.pool,
    telescope: !!st.telescope,
    appAwareness: !!st.appAwareness,
    character: st.character || '',
    outfit: st.outfit || '',
    personality: st.personality || '',
  };
  if (SMOKE) return;   // don't pop up a real menu during the self-test
  const menu = Menu.buildFromTemplate(template);
  pixelMenuPopup = menu;   // keep a reference while the native menu is open
  menu.once('menu-will-close', () => { pixelMenuPopup = null; });
  menu.popup({ window: pet.win });
}

/* ---- launch at startup (v1.17.0): start in pixel mode when signing in to Windows */
function loginArgs() {
  // packaged: the exe is the app; dev/source runs need the app folder too
  return app.isPackaged ? ['--startup'] : [app.getAppPath(), '--startup'];
}
function getLaunchStartupState() {
  if (SMOKE) return { supported: true, enabled: !!winState.launchAtStartup, simulated: true };
  if (process.platform === 'win32') {
    try {
      const s = app.getLoginItemSettings({ path: process.execPath, args: loginArgs() });
      const enabled = !!s.openAtLogin;
      winState.launchAtStartup = enabled;
      return { supported: true, enabled };
    } catch (e) {
      return { supported: false, enabled: !!winState.launchAtStartup, error: String((e && e.message) || e) };
    }
  }
  if (process.platform === 'darwin') {
    try {
      const s = app.getLoginItemSettings();
      winState.launchAtStartup = !!s.openAtLogin;
      return { supported: true, enabled: !!s.openAtLogin };
    } catch (e) { return { supported: false, enabled: false }; }
  }
  return { supported: false, enabled: false };
}
function applyLaunchAtStartup(on) {
  on = !!on;
  if (SMOKE) {
    winState.launchAtStartup = on;
    saveWinState();
    return { supported: true, enabled: on, simulated: true };
  }
  if (process.platform === 'win32') {
    try {
      app.setLoginItemSettings({ openAtLogin: on, path: process.execPath, args: loginArgs(), name: APP_NAME });
    } catch (e) {
      return { supported: false, enabled: false, error: String((e && e.message) || e) };
    }
    const st = getLaunchStartupState();
    saveWinState();
    return st;
  }
  if (process.platform === 'darwin') {
    try { app.setLoginItemSettings({ openAtLogin: on }); } catch (e) { /* ignore */ }
    saveWinState();
    return getLaunchStartupState();
  }
  return { supported: false, enabled: false };
}

function refreshTray() {
  if (!tray) return;
  const visible = !!(win && !win.isDestroyed() && win.isVisible());
  const launchStartup = !!getLaunchStartupState().enabled;
  const cName = currentCharacter.name || 'Moe';
  const cTitle = currentCharacter.title || APP_NAME;
  try { tray.setToolTip(cTitle + ' — your chibi desktop companion'); } catch (e) { /* ignore */ }
  const menu = Menu.buildFromTemplate([
    { label: (visible ? 'Hide ' : 'Show ') + cName, click: toggleWindow },
    ...((winState.compact || winState.pixel) ? [{ label: 'Open full panel & chat', click: () => { showWindow(); sendCommand('panel'); } }] : []),
    { type: 'separator' },
    {
      label: 'Compact (floating) mode',
      type: 'checkbox',
      checked: winState.compact,
      click: () => { showWindow(); sendCommand('compact'); },
    },
    {
      label: 'Pixel pet (walks on the desktop)',
      type: 'checkbox',
      checked: winState.pixel,
      click: () => { showWindow(); sendCommand('pixel'); },
    },
    {
      label: 'Always on top',
      type: 'checkbox',
      checked: winState.alwaysOnTop,
      click: () => { sendCommand('toggle-top'); },
    },
    {
      label: 'Launch at startup (pixel mode)',
      type: 'checkbox',
      checked: launchStartup,
      click: () => { applyLaunchAtStartup(!launchStartup); refreshTray(); },
    },
    { type: 'separator' },
    { label: 'Say something', click: () => { showWindow(); sendCommand('say'); } },
    { label: 'Start a focus session', click: () => { showWindow(); sendCommand('focus'); } },
    { label: 'Nap time', click: () => { showWindow(); sendCommand('nap'); } },
    { type: 'separator' },
    { label: 'Open data folder', click: () => { shell.openPath(app.getPath('userData')); } },
    { label: 'Quit ' + cTitle, click: () => quitApp() },
  ]);
  tray.setContextMenu(menu);
}

function createTray() {
  try {
    let image = nativeImage.createFromPath(ICON_ICO);
    if (image.isEmpty()) image = nativeImage.createFromPath(ICON_PNG);
    if (image.isEmpty()) return;
    tray = new Tray(image);
    tray.setToolTip((currentCharacter.title || APP_NAME) + ' — your chibi desktop companion');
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

// Alt+F4 in pixel-pet mode: the tiny window can't show the in-app prompt, so
// ask with a native dialog: keep running in the tray, or quit completely.
let closeAsking = false;
function askClosePixelDialog() {
  if (!win || win.isDestroyed() || closeAsking) return;
  closeAsking = true;
  const cName = currentCharacter.name || 'Moe';
  const cTitle = currentCharacter.title || APP_NAME;
  dialog.showMessageBox(win, {
    type: 'question',
    title: cTitle,
    message: 'Close ' + cTitle + '?',
    detail: 'Leave ' + cName + ' running in the background, or close her completely?',
    buttons: ['Leave running in the background', 'Close completely', 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  }).then((res) => {
    closeAsking = false;
    if (!win || win.isDestroyed()) return;
    if (res.response === 0) { win.hide(); saveWinState(); refreshTray(); }
    else if (res.response === 1) quitApp();
  }).catch(() => { closeAsking = false; });
}

/* ----------------------------------------------------------------- window */
function clampNum(v, lo, hi) { return Math.min(Math.max(v, lo), hi); }

function setCompact(compact) {
  if (!win || win.isDestroyed()) return;
  if (compact) {
    stopPixelLoop(primaryPet);
    dismissBuddy({ quiet: true });
    closeShelfFor(null);
    closeTelescopeFor(null);
    stopDuoChat(true);
    stopAppWatcher();
    winState.pixel = false;
    stopWindowHelper();
    try { win.setIgnoreMouseEvents(false); } catch (e) { /* ignore */ }
  }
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

/* ---------------------------------------------------------------- pixel pet
   A tiny pixel-art Moe who walks along the bottom edge (top of the taskbar)
   of whichever display she is on. The renderer draws the sprite and her little
   speech bubble; the main process moves the window: random strolls and pauses,
   and after a drag she falls back down to the ground. */

// Move the pixel window WITHOUT letting it grow. On Windows with display
// scaling other than 100%, calling win.setPosition() in a loop makes Electron
// leak a pixel into the window's size on every call (so a walking pet slowly
// stretches — and while falling her feet end up below the screen). Passing the
// full rect to setBounds() and pinning thickFrame:false keeps the size stable.
function movePixelWin(pet, x, y) {
  const w = pet && pet.win;
  if (!w || w.isDestroyed()) return;
  w.setBounds({ x: Math.round(x), y: Math.round(y), width: SIZES.pixel.width, height: SIZES.pixel.height });
}

function pixelNotifyWalk(pet) {
  const st = pet.state;
  petSend(pet, 'pixel-walk', { walking: !!(st.walking && st.mode === 'idle' && !st.sleeping && !st.chatOpen), dir: st.dir });
}

// The taskbar ground of whichever display she is on (ignoring any window she
// might currently be standing on) — used for world-anchored things like the
// bookshelf overlay, which always lives on the desktop floor.
function desktopGround(pet) {
  const st = pet.state;
  const W = SIZES.pixel.width, H = SIZES.pixel.height;
  const probe = { x: Math.round(st.x), y: Math.round(st.y), width: W, height: H };
  const wa = screen.getDisplayMatching(probe).workArea;
  return { W, H, wa, groundY: wa.y + wa.height - H, minX: wa.x, maxX: wa.x + wa.width - W };
}

// Where her feet are glued right now: either the top edge of the window she is
// standing on (the tab / title bar) or the bottom of the desktop.
function pixelGround(pet) {
  const st = pet.state;
  const W = SIZES.pixel.width, H = SIZES.pixel.height;
  const s = st.surface;
  if (s) {
    const left = Math.round(s.left), right = Math.round(s.right), top = Math.round(s.top);
    const probe = { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, Math.round(s.bottom) - top) };
    const wa = screen.getDisplayMatching(probe).workArea;
    const minX = left;
    const maxX = Math.max(left, right - W);
    return { W, H, wa, groundY: top - H, minX, maxX, surface: s };
  }
  return desktopGround(pet);
}

function surfaceKey(pet) {
  const s = pet && pet.state && pet.state.surface;
  if (!s) return 'ground';
  return 'window:' + (s.hwnd || 'test');
}

/* ---- standing on other windows (v1.17.0) ---------------------------------
   A tiny hidden PowerShell helper (assets/window-helper.ps1) tells us which
   top-level window sits under the cursor when a pixel companion is dropped,
   and keeps us posted about that window's position while she stands on its
   tab / title bar. Only one helper runs, and only while pixel mode is on. */
let winHelper = null;
let winHelperReady = null;
let winHelperReadyFlag = false;
let winHelperPending = [];
let winHelperBuf = '';
let winHelperBrokenUntil = 0;
let surfacePollBusy = false;

function stopWindowHelper() {
  const h = winHelper;
  winHelper = null;
  winHelperReady = null;
  winHelperReadyFlag = false;
  winHelperBuf = '';
  const pend = winHelperPending;
  winHelperPending = [];
  for (const e of pend) { clearTimeout(e.timer); try { e.resolve(null); } catch (err) { /* ignore */ } }
  if (h) { try { h.stdin.write('QUIT\n'); } catch (e) { /* ignore */ } try { h.kill(); } catch (e) { /* ignore */ } }
}

function ensureWindowHelper() {
  if (process.platform !== 'win32') return Promise.resolve(null);
  if (SMOKE) return Promise.resolve(null);   // the self-test drives window standing through a synthetic hook instead
  if (winHelper && winHelperReady) return winHelperReady;
  if (Date.now() < winHelperBrokenUntil) return Promise.resolve(null);
  const scriptPath = path.join(ROOT, 'assets', 'window-helper.ps1');
  if (!fs.existsSync(scriptPath)) { winHelperBrokenUntil = Date.now() + 60000; return Promise.resolve(null); }
  let resolveReady;
  winHelperReady = new Promise((res) => { resolveReady = res; });
  winHelperReadyFlag = false;
  winHelperBuf = '';
  let h;
  try {
    h = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (err) {
    winHelperReady = null; winHelperBrokenUntil = Date.now() + 10000; resolveReady(null);
    return Promise.resolve(null);
  }
  winHelper = h;
  const dead = () => {
    if (winHelper !== h) return;
    winHelper = null; winHelperReady = null; winHelperReadyFlag = false;
    const pend = winHelperPending; winHelperPending = [];
    for (const e of pend) { clearTimeout(e.timer); try { e.resolve(null); } catch (err2) { /* ignore */ } }
    try { resolveReady(null); } catch (err2) { /* ignore */ }
  };
  h.on('error', () => { winHelperBrokenUntil = Date.now() + 10000; dead(); });
  h.on('exit', dead);
  if (h.stderr) h.stderr.on('data', () => { /* ignore */ });
  if (h.stdin) h.stdin.on('error', () => { /* ignore */ });
  if (h.stdout) {
    h.stdout.setEncoding('utf8');
    h.stdout.on('data', (chunk) => {
      if (winHelper !== h) return;
      winHelperBuf += chunk;
      let idx;
      while ((idx = winHelperBuf.indexOf('\n')) >= 0) {
        const line = winHelperBuf.slice(0, idx).trim();
        winHelperBuf = winHelperBuf.slice(idx + 1);
        if (!line) continue;
        let msg = null;
        try { msg = JSON.parse(line); } catch (err) { continue; }
        if (msg && msg.ready !== undefined) {
          if (msg.ready) { winHelperReadyFlag = true; try { resolveReady(h); } catch (err) { /* ignore */ } }
          else { winHelperBrokenUntil = Date.now() + 60000; dead(); }
          continue;
        }
        const entry = winHelperPending.shift();
        if (entry) { clearTimeout(entry.timer); try { entry.resolve(msg); } catch (err) { /* ignore */ } }
      }
    });
  }
  setTimeout(() => {
    if (winHelper === h && !winHelperReadyFlag) { winHelperBrokenUntil = Date.now() + 15000; dead(); try { h.kill(); } catch (e) { /* ignore */ } }
  }, 6000);
  return winHelperReady;
}

function helperRequest(cmd, timeoutMs) {
  return ensureWindowHelper().then((h) => {
    if (!h || winHelper !== h) return null;
    return new Promise((resolve) => {
      const entry = {
        resolve,
        timer: setTimeout(() => {
          const i = winHelperPending.indexOf(entry);
          if (i >= 0) winHelperPending.splice(i, 1);
          try { resolve(null); } catch (e) { /* ignore */ }
          // a silent helper would desync the reply queue — restart it later
          if (winHelper) {
            winHelperBrokenUntil = Date.now() + 8000;
            const cur = winHelper;
            stopWindowHelper();
            try { cur.kill(); } catch (e) { /* ignore */ }
          }
        }, timeoutMs || 1300),
      };
      winHelperPending.push(entry);
      try { h.stdin.write(cmd + '\n'); } catch (err) {
        const j = winHelperPending.indexOf(entry);
        if (j >= 0) winHelperPending.splice(j, 1);
        clearTimeout(entry.timer);
        resolve(null);
      }
    });
  });
}

/* ---- app awareness (v1.20.0) ---------------------------------------------
   A tiny hidden PowerShell helper (assets/app-watcher.ps1) reports ONLY the
   foreground window's process name, description and title every ~2 s while
   pixel mode and the "React to what I'm doing" setting are both on. Here we
   classify that into a small category (own/rival AI app, coding tool, game,
   video site, social site or ignored) and forward an in-character reaction
   request to the pixel companion(s). There are no reaction cooldowns — she
   reacts to each foreground change right away unless she is quietly napping
   or busy (the renderer suppresses reactions while she sleeps, reads, chats,
   is held, etc.). Nothing is screenshotted, typed, stored or sent over the
   network. */
const APP_OWN_AI = { moe: 'deepseek', claude: 'claude', gemini: 'gemini' };
const APP_IGNORE_PROCS = new Set([
  'explorer', 'searchhost', 'searchapp', 'startmenuexperiencehost', 'shellexperiencehost',
  'lockapp', 'applicationframehost', 'textinputhost', 'systemsettings', 'taskmgr', 'sihost',
  'dwm', 'winlogon', 'consent', 'runtimebroker', 'progman', 'shellexperiencehost',
  'peopleexperiencehost', 'widgets', 'widgetservice', 'phoneexperiencehost', 'gamebar',
  'gamebarftserver', 'xboxgamebarwidgets', 'deepseek moe', 'program manager',
]);
const APP_BROWSERS = new Set(['chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi', 'arc', 'chromium', 'waterfox', 'opera gx']);
const APP_TERMINALS = new Set(['windowsterminal', 'wt', 'powershell', 'pwsh', 'cmd', 'conhost', 'mintty', 'git-bash', 'bash', 'ubuntu', 'wsl', 'hyper', 'tabby', 'alacritty', 'kitty', 'wezterm', 'terminus']);
const APP_VIDEO_SITES = [
  { id: 'youtube', label: 'YouTube', re: /\byoutube\b/i },
  { id: 'twitch', label: 'Twitch', re: /\btwitch\b/i },
  { id: 'netflix', label: 'Netflix', re: /\bnetflix\b/i },
  { id: 'disney', label: 'Disney+', re: /disney\+|disney plus/i },
  { id: 'primevideo', label: 'Prime Video', re: /prime video|amazon video/i },
  { id: 'hulu', label: 'Hulu', re: /\bhulu\b/i },
  { id: 'crunchyroll', label: 'Crunchyroll', re: /crunchyroll/i },
  { id: 'vimeo', label: 'Vimeo', re: /\bvimeo\b/i },
];
const APP_SOCIAL_SITES = [
  { id: 'twitter', label: 'Twitter / X', re: /\btwitter\b|x\.com|home\s*\/\s*x\b|\(\d+\)\s*x\s*\/\s*x\b/i },
  { id: 'reddit', label: 'Reddit', re: /\breddit\b/i },
  { id: 'tiktok', label: 'TikTok', re: /\btiktok\b/i },
  { id: 'instagram', label: 'Instagram', re: /\binstagram\b/i },
  { id: 'facebook', label: 'Facebook', re: /\bfacebook\b/i },
  { id: 'bluesky', label: 'Bluesky', re: /\bbluesky\b|bsky\.app/i },
  { id: 'tumblr', label: 'Tumblr', re: /\btumblr\b/i },
];
const APP_CODING_PROCS = {
  code: 'VS Code', 'code - insiders': 'VS Code Insiders', cursor: 'Cursor', windsurf: 'Windsurf',
  zed: 'Zed', fleet: 'Fleet', devenv: 'Visual Studio',
  idea64: 'IntelliJ IDEA', pycharm64: 'PyCharm', webstorm64: 'WebStorm', rider64: 'Rider',
  clion64: 'CLion', goland64: 'GoLand', studio64: 'Android Studio', phpstorm64: 'PhpStorm',
  rustrover64: 'RustRover', sublime_text: 'Sublime Text', 'notepad++': 'Notepad++',
  windowsterminal: 'Windows Terminal', wt: 'Windows Terminal', powershell: 'PowerShell',
  pwsh: 'PowerShell', cmd: 'Command Prompt', conhost: 'Command Prompt',
  mintty: 'Git Bash', 'git-bash': 'Git Bash', githubdesktop: 'GitHub Desktop',
  postman: 'Postman', 'docker desktop': 'Docker Desktop', neovim: 'Neovim', nvim: 'Neovim',
  vim: 'Vim', emacs: 'Emacs', hyper: 'Hyper', tabby: 'Tabby', alacritty: 'Alacritty',
  kitty: 'kitty', wezterm: 'WezTerm', terminus: 'Terminus',
};
const APP_GAME_PROCS = new Set([
  'minecraft', 'robloxplayerbeta', 'robloxplayerlauncher', 'leagueclient', 'league of legends',
  'valorant', 'cs2', 'gta5', 'gta5_enhanced', 'r5apex', 'fortniteclient-win64-shipping',
  'genshinimpact', 'starrail', 'zenlesszonezero', 'overwatch', 'dota2', 'eldenring',
  'stardew valley', 'stardewvalley', 'hollow_knight', 'terraria', 'osu!', 'ffxiv_dx11',
  'destiny2', 'rocketleague', 'amongus', 'lunarclient', 'prismlauncher', 'brawlhalla',
  'skyrimse', 'witcher3', 'cyberpunk2077', 'baldursgate3', 'bg3', 'palworld',
]);
const APP_GAME_TITLES = /\b(minecraft|roblox|league of legends|valorant|genshin impact|honkai: star rail|zenless zone zero|fortnite|overwatch|counter-strike|apex legends|dota 2|elden ring|stardew valley|hollow knight|terraria|osu!|final fantasy xiv|destiny 2|rocket league|among us|baldur's gate|palworld)\b/i;

function classifyApp(procRaw, titleRaw, descRaw) {
  const proc = String(procRaw || '').toLowerCase().replace(/\.exe\s*$/, '').trim();
  const title = String(titleRaw || '').trim();
  const desc = String(descRaw || '').trim();
  const tl = title.toLowerCase();
  const dl = desc.toLowerCase();
  if (!proc) return null;
  // never react to our own windows / the companions themselves
  if (proc === 'deepseek moe' || dl === 'deepseek moe') return null;
  if (proc === 'electron' && (!tl || /deepseek moe|pixel (moe|claude|gemini)|deepseek-moe/.test(tl))) return null;
  if (APP_IGNORE_PROCS.has(proc)) return null;
  const isBrowser = APP_BROWSERS.has(proc);
  // 1) browser video/social tabs (small site allow-list only — never generic
  //    page titles) and the Discord desktop app
  if (isBrowser) {
    for (const s of APP_VIDEO_SITES) if (s.re.test(title)) return { category: 'video', appId: s.id, label: s.label };
    for (const s of APP_SOCIAL_SITES) if (s.re.test(title)) return { category: 'social', appId: s.id, label: s.label };
  }
  if (proc === 'discord' || proc === 'discordptb' || proc === 'discordcanary') {
    return { category: 'social', appId: 'discord', label: 'Discord' };
  }
  // 2) AI apps — own vs rival is assigned per companion in appInfoForPet()
  const isTerminal = APP_TERMINALS.has(proc);
  const isCodeIde = !!APP_CODING_PROCS[proc] && !isTerminal;
  const aiTitleOk = !isCodeIde;   // don't mistake "claude.js - ... - VS Code" for the Claude app
  const titleHas = (rx) => aiTitleOk && rx.test(title);
  const descHas = (rx) => rx.test(desc);
  if (proc === 'deepai code' || descHas(/\bdeepai\s*code\b/i) || titleHas(/\bdeepai\s*code\b/i)) {
    return { category: 'ai', aiId: 'deepai', appId: 'deepai', label: 'DeepAI Code' };
  }
  if (/\bdeepseek\b/.test(proc) || descHas(/\bdeepseek\b/i) || titleHas(/\bdeepseek\b/i)) {
    const harness = /harness/i.test(proc) || /harness/i.test(title) || /harness/i.test(desc);
    return { category: 'ai', aiId: 'deepseek', appId: 'deepseek', label: harness ? 'DeepSeek Harness' : 'DeepSeek' };
  }
  if (/\bclaude\b/.test(proc) || descHas(/\bclaude\b/i) || titleHas(/\bclaude\b/i)) {
    const code = /\bclaude\s*code\b/i.test(title) || /\bclaude\s*code\b/.test(proc) || /claude code/i.test(desc);
    return { category: 'ai', aiId: 'claude', appId: 'claude', label: code ? 'Claude Code' : 'Claude' };
  }
  if (/\bgemini\b/.test(proc) || descHas(/\bgemini\b/i) || titleHas(/\bgemini\b/i) || descHas(/google ai studio/i) || titleHas(/google ai studio/i)) {
    const studio = /google ai studio/i.test(title) || /google ai studio/i.test(desc);
    return { category: 'ai', aiId: 'gemini', appId: 'gemini', label: studio ? 'Google AI Studio' : 'Gemini' };
  }
  if (/\bcodex\b/.test(proc) || descHas(/\bcodex\b/i) || titleHas(/\bcodex\b/i)) {
    return { category: 'ai', aiId: 'codex', appId: 'codex', label: 'Codex' };
  }
  if (/\bchatgpt\b/.test(proc) || descHas(/\bchatgpt\b/i) || titleHas(/\bchatgpt\b/i) || /\bopenai\b/.test(proc)) {
    return { category: 'ai', aiId: 'codex', appId: 'chatgpt', label: 'ChatGPT' };
  }
  // 3) coding tools and terminals
  if (APP_CODING_PROCS[proc]) {
    return { category: 'coding', appId: proc.replace(/\s+/g, '-'), label: APP_CODING_PROCS[proc] };
  }
  if (/visual studio code|microsoft visual studio|jetbrains|intellij|pycharm|webstorm|sublime text|notepad\+\+|windows terminal|git bash|github desktop|docker desktop|postman/.test(dl)) {
    const label = /visual studio code/.test(dl) ? 'VS Code'
      : /microsoft visual studio/.test(dl) ? 'Visual Studio'
        : /windows terminal/.test(dl) ? 'Windows Terminal'
          : /git bash/.test(dl) ? 'Git Bash'
            : /github desktop/.test(dl) ? 'GitHub Desktop'
              : /docker desktop/.test(dl) ? 'Docker Desktop'
                : /postman/.test(dl) ? 'Postman' : 'a code editor';
    return { category: 'coding', appId: proc.replace(/\s+/g, '-'), label };
  }
  // 4) games (curated executables + well-known game titles)
  if (APP_GAME_PROCS.has(proc) || APP_GAME_TITLES.test(title) || /minecraft|roblox/.test(dl)) {
    return { category: 'game', appId: 'game', label: 'a game' };
  }
  return null;
}

function appInfoForPet(pet, info) {
  if (!info) return null;
  const id = String((pet && (pet.id || (pet.state && pet.state.charId))) || 'moe');
  const own = info.category === 'ai' && APP_OWN_AI[id] === info.aiId;
  return Object.assign({}, info, { own, rival: info.category === 'ai' && !own, companion: id });
}

let appWatchEnabled = false;
let appWatcher = null;
let appWatcherBuf = '';
let appWatcherReady = false;
let appWatcherBrokenUntil = 0;
const appWatchState = { lastChecked: null, lastReaction: null, reactions: 0 };
function stopAppWatcher() {
  const h = appWatcher;
  appWatcher = null;
  appWatcherBuf = '';
  appWatcherReady = false;
  if (h) { try { h.kill(); } catch (e) { /* ignore */ } }
}
function ensureAppWatcher() {
  if (process.platform !== 'win32') return;
  if (SMOKE) return;   // self-test feeds synthetic foreground events instead
  if (!appWatchEnabled || !winState.pixel) return;
  if (appWatcher) return;
  if (Date.now() < appWatcherBrokenUntil) return;
  const scriptPath = path.join(ROOT, 'assets', 'app-watcher.ps1');
  if (!fs.existsSync(scriptPath)) { appWatcherBrokenUntil = Date.now() + 60000; return; }
  let h;
  try {
    h = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    appWatcherBrokenUntil = Date.now() + 15000;
    return;
  }
  appWatcher = h;
  appWatcherBuf = '';
  appWatcherReady = false;
  if (h.stderr) h.stderr.on('data', () => { /* ignore */ });
  if (h.stdout) {
    h.stdout.setEncoding('utf8');
    h.stdout.on('data', (chunk) => {
      if (appWatcher !== h) return;
      appWatcherBuf += chunk;
      let idx;
      while ((idx = appWatcherBuf.indexOf('\n')) >= 0) {
        const line = appWatcherBuf.slice(0, idx).trim();
        appWatcherBuf = appWatcherBuf.slice(idx + 1);
        if (!line) continue;
        let msg = null;
        try { msg = JSON.parse(line); } catch (err) { continue; }
        if (!msg) continue;
        if (msg.ready !== undefined) {
          if (msg.ready) appWatcherReady = true;
          else {
            appWatcherBrokenUntil = Date.now() + 30000;
            if (appWatcher === h) { appWatcher = null; try { h.kill(); } catch (err) { /* ignore */ } }
          }
          continue;
        }
        if (msg.proc) handleForegroundApp(msg);
      }
    });
  }
  h.on('error', () => {
    if (appWatcher === h) {
      appWatcher = null; appWatcherBuf = ''; appWatcherReady = false;
      appWatcherBrokenUntil = Date.now() + 15000;
    }
  });
  h.on('exit', () => {
    if (appWatcher === h) { appWatcher = null; appWatcherBuf = ''; appWatcherReady = false; }
  });
  setTimeout(() => {
    if (appWatcher === h && !appWatcherReady) {
      appWatcherBrokenUntil = Date.now() + 30000;
      appWatcher = null;
      try { h.kill(); } catch (err) { /* ignore */ }
    }
  }, 8000);
}
function handleForegroundApp(msg, opts = {}) {
  if (!msg || typeof msg !== 'object') return null;
  const info = classifyApp(msg.proc, msg.title, msg.desc);
  appWatchState.lastChecked = {
    proc: String(msg.proc || '').slice(0, 80), title: String(msg.title || '').slice(0, 160),
    category: info ? info.category : '', appId: info ? info.appId : '', label: info ? info.label : '',
  };
  if (!info) return null;
  const res = maybeReactToApp(info, opts);
  if (process.argv.includes('--app-probe')) {
    try { console.log('[app-probe]', msg.proc, '|', msg.title, '=>', JSON.stringify(info), res && res.sent ? 'sent' : ((res && res.reason) || '')); } catch (e) { /* ignore */ }
  }
  return res;
}
function maybeReactToApp(info, opts = {}) {
  if (!info) return { sent: false, reason: 'unclassified' };
  if (!appWatchEnabled && !opts.force) return { sent: false, reason: 'disabled' };
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  const targets = [];
  if (petActive(primaryPet)) targets.push(primaryPet);
  if (buddyPet && petActive(buddyPet) && buddyPet !== primaryPet) targets.push(buddyPet);
  if (!targets.length) return { sent: false, reason: 'no-pet', info };
  const lead = targets[0];
  const payload = appInfoForPet(lead, info);
  petSend(lead, 'pixel-react-app', payload);
  appWatchState.reactions = (appWatchState.reactions || 0) + 1;
  appWatchState.lastReaction = { info: payload, pet: payload.companion, at: now, source: 'main' };
  if (targets[1] && !opts.noBuddy) {
    const bud = targets[1];
    setTimeout(() => {
      if (!petActive(bud)) return;
      const bpay = appInfoForPet(bud, info);
      petSend(bud, 'pixel-react-app', Object.assign({}, bpay, { followup: true }));
      appWatchState.lastReaction = { info: bpay, pet: bpay.companion, at: Date.now(), source: 'main-followup' };
    }, 1500);
  }
  return { sent: true, payload, targets: targets.map((p) => (p.buddy ? (p.id || 'buddy') : (p.id || 'moe'))), info };
}

function rectPhysToDip(r) {
  let p1 = { x: r.left, y: r.top }, p2 = { x: r.right, y: r.bottom };
  try {
    if (typeof screen.screenToDipPoint === 'function') {
      p1 = screen.screenToDipPoint({ x: r.left, y: r.top });
      p2 = screen.screenToDipPoint({ x: r.right, y: r.bottom });
    }
  } catch (e) { /* assume 100% scaling */ }
  return { left: p1.x, top: p1.y, right: p2.x, bottom: p2.y };
}

function dipToScreenPoint(p) {
  try {
    if (typeof screen.dipToScreenPoint === 'function') return screen.dipToScreenPoint(p);
  } catch (e) { /* assume 100% scaling */ }
  return p;
}

// Look up the topmost visible window under the cursor (physical pixels in the
// helper; DIPs here for Electron). Returns null when the cursor is over the
// desktop, the taskbar, our own pet windows, or a window with no room above.
function findWindowAtCursor() {
  const cur = screen.getCursorScreenPoint();
  const phys = dipToScreenPoint(cur);
  return helperRequest('AT ' + Math.round(phys.x) + ' ' + Math.round(phys.y) + ' ' + process.pid, 1000).then((msg) => {
    if (!msg || !msg.ok) return null;
    const r = rectPhysToDip(msg);
    const left = Math.round(r.left), top = Math.round(r.top), right = Math.round(r.right), bottom = Math.round(r.bottom);
    const W = SIZES.pixel.width, H = SIZES.pixel.height;
    if (right - left < Math.round(W * 0.6) || bottom - top < 80) return null;
    // If the window is flush with the top of its display (maximized, for
    // example) there is no room above it for her, so don't perch there.
    const probe = { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
    const disp = screen.getDisplayMatching(probe);
    if (top - H < disp.bounds.y) return null;
    return { hwnd: msg.hwnd, left, top, right, bottom, title: String(msg.title || '').slice(0, 120), cls: String(msg.cls || '').slice(0, 80) };
  }).catch(() => null);
}

// Put her onto a window's top edge (tab / title bar): snap her feet to it and
// keep her inside the window horizontally. Also used by the pixel-perch-test hook.
function attachSurface(pet, rect, opts = {}) {
  if (!petActive(pet)) return false;
  const st = pet.state;
  const W = SIZES.pixel.width, H = SIZES.pixel.height;
  const left = Math.round(Number(rect.left) || 0), top = Math.round(Number(rect.top) || 0);
  const right = Math.round(Number.isFinite(Number(rect.right)) ? Number(rect.right) : left + W);
  const bottom = Math.round(Number.isFinite(Number(rect.bottom)) ? Number(rect.bottom) : top + 400);
  if (st.sleeping) wakePixel(pet);
  st.surface = {
    hwnd: Number(rect.hwnd) || 0, fake: !!rect.fake,
    left, top, right, bottom,
    title: String(rect.title || '').slice(0, 120), cls: String(rect.cls || '').slice(0, 80),
  };
  const minX = left, maxX = Math.max(left, right - W);
  const wantX = opts.centerOnX != null ? Math.round(opts.centerOnX) - W / 2 : st.x;
  st.x = clampNum(Math.round(wantX), minX, maxX);
  st.y = top - H;
  st.mode = 'idle'; st.vy = 0; st.walking = false; st.walkGoal = ''; st.targetX = st.x;
  const now = Date.now();
  st.holdUntil = Math.max(st.holdUntil, now + 500);
  st.nextAt = now + 1800 + Math.random() * 1600;
  st.sleepAt = now + PIXEL_NAP_MS;
  movePixelWin(pet, st.x, st.y);
  pixelNotifyWalk(pet);
  petSend(pet, 'pixel-land');
  petSend(pet, 'pixel-perch', { on: true, title: st.surface.title });
  if (!pet.buddy) saveWinState();
  return true;
}

// Start falling towards the desktop ground (or to a newly cleared ground).
function startPixelFall(pet) {
  const st = pet && pet.state;
  if (!st) return;
  st.mode = 'fall'; st.vy = 0; st.walking = false; st.walkGoal = '';
  st.holdUntil = 0;
  petSend(pet, 'pixel-fall');
}

// Remove the window she was standing on. By default she drops to the desktop;
// opts.noFall is for picking her up (drag) or opening the mini chat instead.
function clearSurface(pet, opts = {}) {
  const st = pet && pet.state;
  if (!st || !st.surface) return false;
  st.surface = null;
  petSend(pet, 'pixel-perch', { on: false });
  if (!opts.noFall && (pet.buddy || winState.pixel) && petActive(pet) && st.mode !== 'drag' && !st.chatOpen) {
    if (st.sleeping) { st.sleeping = false; petSend(pet, 'pixel-sleep', { sleeping: false, woke: false }); }
    startPixelFall(pet);
  }
  return true;
}

// A followed window moved/resized: carry her along to its new top edge.
function applySurfaceRect(pet, r) {
  const st = pet && pet.state;
  if (!st || !st.surface) return;
  const s = st.surface;
  const W = SIZES.pixel.width, H = SIZES.pixel.height;
  const nleft = Math.round(r.left), ntop = Math.round(r.top), nright = Math.round(r.right), nbottom = Math.round(r.bottom);
  const probe = { x: nleft, y: ntop, width: Math.max(1, nright - nleft), height: Math.max(1, nbottom - ntop) };
  const disp = screen.getDisplayMatching(probe);
  if (nright - nleft < Math.round(W * 0.6) || nbottom - ntop < 40 || ntop - H < disp.bounds.y) {
    // window maximized / moved flush to the top of the screen / shrank away
    clearSurface(pet, { gone: true });
    return;
  }
  const dx = nleft - s.left, dy = ntop - s.top;
  if (!dx && !dy && nright === s.right && nbottom === s.bottom) return;
  s.left = nleft; s.top = ntop; s.right = nright; s.bottom = nbottom;
  if (st.mode === 'drag' || st.chatOpen) return;
  const minX = nleft, maxX = Math.max(nleft, nright - W);
  st.x = clampNum(st.x + dx, minX, maxX);
  st.targetX = clampNum((st.targetX || st.x) + dx, minX, maxX);
  st.y = ntop - H;
  movePixelWin(pet, Math.round(st.x), Math.round(st.y));
}

function pollPerchedWindows() {
  if (SMOKE) return;
  const pets = [];
  for (const p of [primaryPet, buddyPet]) {
    if (p && petActive(p) && p.state.surface && !p.state.surface.fake && p.state.surface.hwnd) pets.push(p);
  }
  if (!pets.length) return;
  if (!winHelperReadyFlag) { ensureWindowHelper(); return; }
  if (surfacePollBusy) return;
  const ids = [];
  for (const p of pets) if (!ids.includes(p.state.surface.hwnd)) ids.push(p.state.surface.hwnd);
  surfacePollBusy = true;
  helperRequest('RECTS ' + ids.join(','), 1300).then((msg) => {
    surfacePollBusy = false;
    if (!msg || !msg.ok || !Array.isArray(msg.windows)) return;
    const map = {};
    for (const w of msg.windows) map[w.hwnd] = w;
    for (const pet of [primaryPet, buddyPet]) {
      if (!pet || !petActive(pet)) continue;
      const s = pet.state.surface;
      if (!s || s.fake || !s.hwnd) continue;
      const w = map[s.hwnd];
      if (!pet.state.surface || pet.state.surface.hwnd !== s.hwnd) continue;
      if (!w || !w.exists || !w.visible) { clearSurface(pet, { gone: true }); continue; }
      const rd = rectPhysToDip(w);
      if (rd.right - rd.left < 60 || rd.bottom - rd.top < 40) { clearSurface(pet, { gone: true }); continue; }
      applySurfaceRect(pet, rd);
    }
  }).catch(() => { surfacePollBusy = false; });
}
setInterval(pollPerchedWindows, 220);

// Wake her from the nap (if she was asleep) and let her stroll again soon.
function wakePixel(pet) {
  const st = pet.state;
  const now = Date.now();
  if (!st.sleeping) return false;
  st.sleeping = false;
  st.sleepAt = now + PIXEL_NAP_MS;
  st.nextAt = now + 1400 + Math.random() * 1400;
  st.holdUntil = now + 900;
  petSend(pet, 'pixel-sleep', { sleeping: false, woke: true });
  return true;
}

// Any user interaction (click, drag, chat) resets the 40 s nap timer.
function pixelTouch(pet) {
  if (!petActive(pet)) return;
  const now = Date.now();
  pet.state.sleepAt = now + PIXEL_NAP_MS;
  wakePixel(pet);
}

// Put the window back to its tight 144x236 pet rect around where she stands.
function restorePixelBounds(pet) {
  const w = pet && pet.win;
  if (!w || w.isDestroyed()) return;
  const st = pet.state;
  const g = pixelGround(pet);
  const x = clampNum(st.x, g.minX, g.maxX);
  const y = g.groundY;
  st.x = x; st.y = y;
  w.setBounds({ x, y, width: g.W, height: g.H });
}

// Double-clicking the sprite opens a little chat box above her: the window
// grows upward around her center (she stays right where she is on the desktop)
// and becomes fully interactive so the chat input works.
function setPixelChat(pet, open) {
  if (!petActive(pet)) return;
  const w = pet.win, st = pet.state;
  open = !!open;
  if (open === st.chatOpen) return;
  const now = Date.now();
  if (open) {
    if (st.mode === 'drag') return;
    // the mini chat always opens above her on the taskbar ground: if she was
    // perched on a window, step down to the desktop first
    if (st.surface) { clearSurface(pet, { noFall: true }); }
    st.chatOpen = true;
    st.walking = false;
    st.walkGoal = '';
    st.vy = 0;
    st.sleeping = false;
    st.sleepAt = now + PIXEL_NAP_MS;
    const g = pixelGround(pet);
    const cx = st.x + g.W / 2;
    const cw = PIXEL_CHAT.width, ch = PIXEL_CHAT.height;
    const x = clampNum(Math.round(cx - cw / 2), g.wa.x, g.wa.x + g.wa.width - cw);
    const y = g.wa.y + g.wa.height - ch;
    st.x = clampNum(Math.round(cx - g.W / 2), g.minX, g.maxX);
    st.y = g.groundY;
    st.mode = 'idle';
    w.setBounds({ x, y, width: cw, height: ch });
    try { w.setIgnoreMouseEvents(false); } catch (e) { /* ignore */ }
    pixelNotifyWalk(pet);
    petSend(pet, 'pixel-land');
    petSend(pet, 'pixel-chat', { open: true });
    try { w.focus(); } catch (e) { /* ignore */ }
  } else {
    st.chatOpen = false;
    restorePixelBounds(pet);
    try { w.setIgnoreMouseEvents(true, { forward: true }); } catch (e) { /* ignore */ }
    st.nextAt = now + 1200 + Math.random() * 1400;
    st.holdUntil = now + 600;
    pixelNotifyWalk(pet);
    petSend(pet, 'pixel-chat', { open: false });
    if (!pet.buddy) saveWinState();
  }
}

function startPixelLoop(pet) {
  stopPixelLoop(pet);
  const w = pet && pet.win;
  if (!w || w.isDestroyed()) return;
  const st = pet.state;
  const b = w.getBounds();
  st.x = b.x; st.y = b.y; st.vy = 0;
  st.mode = 'idle'; st.walking = false;
  st.dir = Math.random() < 0.5 ? -1 : 1;
  st.last = Date.now();
  st.nextAt = st.last + 2000 + Math.random() * 1200;
  st.holdUntil = 0;
  st.sleeping = false;
  st.sleepAt = st.last + PIXEL_NAP_MS;
  st.chatOpen = false;
  st.walkGoal = ''; st.pullAt = 0; st.pullUntilMain = 0;
  st.shelfX = null; st.shelfNear = false;
  st.telescopeAt = 0; st.telescopeUntilMain = 0;
  st.telescopeX = null; st.telescopeNear = false;
  st.surface = null; st.dropToken++;
  st.timer = setInterval(() => pixelTick(pet), 16);
}

function stopPixelLoop(pet) {
  const st = pet && pet.state;
  if (!st) return;
  if (st.timer) clearInterval(st.timer);
  st.timer = 0;
  st.walking = false;
  st.mode = 'idle';
  st.sleeping = false;
  st.chatOpen = false;
  st.walkGoal = '';
  st.surface = null;
  st.dropToken++;
}

function pixelUpdateShelfNear(pet) {
  const st = pet.state;
  const near = !!(shelfWin && !shelfWin.isDestroyed() && shelfOwner === pet && st.shelfX != null && !st.surface && Math.abs(st.x - st.shelfX) <= 4);
  if (near !== !!st.shelfNear) {
    st.shelfNear = near;
    petSend(pet, 'pixel-at-shelf', { on: near });
  }
}

// Claude has arrived at her world-anchored bookshelf: start the pull animation
// and schedule the next visit.
function petReachedShelf(pet) {
  const st = pet.state;
  const now = Date.now();
  if (!shelfWin || shelfWin.isDestroyed() || shelfOwner !== pet || st.shelfX == null || st.surface) return;
  if (now < st.pullUntilMain) return;
  const g = pixelGround(pet);
  st.x = clampNum(Math.round(st.shelfX), g.minX, g.maxX);
  st.y = g.groundY;
  st.walking = false;
  st.walkGoal = '';
  st.mode = 'idle';
  st.vy = 0;
  movePixelWin(pet, st.x, st.y);
  pixelUpdateShelfNear(pet);
  pixelNotifyWalk(pet);
  petSend(pet, 'pixel-pull');
  st.pullUntilMain = now + 2200;
  st.holdUntil = Math.max(st.holdUntil, now + 2400);
  st.nextAt = Math.max(st.nextAt, now + 2200);
  st.pullAt = now + 26000 + Math.random() * 14000;
  st.sleepAt = now + PIXEL_NAP_MS;
}

// Walk Claude over to her shelf; once she reaches it petTick triggers the pull.
function shelfPullJourney(pet) {
  const st = pet.state;
  if (!shelfWin || shelfWin.isDestroyed() || shelfOwner !== pet || st.shelfX == null || st.surface) { st.walkGoal = ''; return false; }
  const g = pixelGround(pet);
  const sx = clampNum(Math.round(st.shelfX), g.minX, g.maxX);
  if (Math.abs(st.x - sx) <= 4) {
    st.walkGoal = '';
    petReachedShelf(pet);
    return true;
  }
  st.walkGoal = 'shelf';
  st.sleeping = false;
  st.sleepAt = Date.now() + PIXEL_NAP_MS;
  st.dir = sx > st.x ? 1 : -1;
  st.targetX = sx;
  st.speed = 64;
  st.mode = 'idle';
  st.vy = 0;
  st.walking = true;
  pixelNotifyWalk(pet);
  return true;
}

// Manual "Pull a new book": immediately (or after walking over) fetch a new book.
function requestShelfPull(pet) {
  if (!pet || pet.id !== 'claude' || !petActive(pet)) return false;
  const st = pet.state;
  const now = Date.now();
  if (!shelfWin || shelfWin.isDestroyed() || shelfOwner !== pet || st.shelfX == null || st.surface) return false;
  if (st.chatOpen || st.mode !== 'idle' || now < st.pullUntilMain) return false;
  st.pullAt = 0;
  st.sleeping = false;
  st.sleepAt = now + PIXEL_NAP_MS;
  return shelfPullJourney(pet);
}

// ---- Gemini's telescope walk + stargaze helpers (v1.19.0)
function pixelUpdateTelescopeNear(pet) {
  const st = pet.state;
  const near = !!(telescopeWin && !telescopeWin.isDestroyed() && telescopeOwner === pet && st.telescopeX != null && !st.surface && Math.abs(st.x - st.telescopeX) <= 4);
  if (near !== !!st.telescopeNear) {
    st.telescopeNear = near;
    petSend(pet, 'pixel-at-telescope', { on: near });
  }
}
function petReachedTelescope(pet) {
  const st = pet.state;
  const now = Date.now();
  if (!telescopeWin || telescopeWin.isDestroyed() || telescopeOwner !== pet || st.telescopeX == null || st.surface) return;
  if (now < st.telescopeUntilMain) return;
  const g = pixelGround(pet);
  st.x = clampNum(Math.round(st.telescopeX), g.minX, g.maxX);
  st.y = g.groundY;
  st.walking = false;
  st.walkGoal = '';
  st.mode = 'idle';
  st.vy = 0;
  movePixelWin(pet, st.x, st.y);
  pixelUpdateTelescopeNear(pet);
  pixelNotifyWalk(pet);
  petSend(pet, 'pixel-look');
  st.telescopeUntilMain = now + 3300;
  st.holdUntil = Math.max(st.holdUntil, now + 3600);
  st.nextAt = Math.max(st.nextAt, now + 3600);
  st.telescopeAt = now + 24000 + Math.random() * 16000;
  st.sleepAt = now + PIXEL_NAP_MS;
}
function telescopeLookJourney(pet) {
  const st = pet.state;
  if (!telescopeWin || telescopeWin.isDestroyed() || telescopeOwner !== pet || st.telescopeX == null || st.surface) { st.walkGoal = ''; return false; }
  const g = pixelGround(pet);
  const tx = clampNum(Math.round(st.telescopeX), g.minX, g.maxX);
  if (Math.abs(st.x - tx) <= 4) {
    st.walkGoal = '';
    petReachedTelescope(pet);
    return true;
  }
  st.walkGoal = 'telescope';
  st.sleeping = false;
  st.sleepAt = Date.now() + PIXEL_NAP_MS;
  st.dir = tx > st.x ? 1 : -1;
  st.targetX = tx;
  st.speed = 64;
  st.mode = 'idle';
  st.vy = 0;
  st.walking = true;
  pixelNotifyWalk(pet);
  return true;
}
function requestTelescopeLook(pet) {
  if (!pet || pet.id !== 'gemini' || !petActive(pet)) return false;
  const st = pet.state;
  const now = Date.now();
  if (!telescopeWin || telescopeWin.isDestroyed() || telescopeOwner !== pet || st.telescopeX == null || st.surface) return false;
  if (st.chatOpen || st.mode !== 'idle' || now < st.telescopeUntilMain) return false;
  st.telescopeAt = 0;
  st.sleeping = false;
  st.sleepAt = now + PIXEL_NAP_MS;
  return telescopeLookJourney(pet);
}

function pixelTick(pet) {
  if (!petActive(pet)) { stopPixelLoop(pet); return; }
  const st = pet.state;
  const now = Date.now();
  const dt = Math.min(0.05, Math.max(0.001, (now - st.last) / 1000));
  st.last = now;
  if (st.mode === 'drag' || st.chatOpen) return;
  const { W, H, wa, groundY, minX, maxX } = pixelGround(pet);

  if (st.mode === 'fall') {
    st.vy += 2400 * dt;                       // gravity pulls her back to the ground
    st.y += st.vy * dt;
    st.x = clampNum(st.x, minX, maxX);
    if (st.y >= groundY) {
      st.y = groundY; st.vy = 0; st.mode = 'idle';
      st.walking = false;
      st.walkGoal = '';
      st.nextAt = now + 900 + Math.random() * 1400;
      movePixelWin(pet, st.x, st.y);
      pixelUpdateShelfNear(pet);
      pixelUpdateTelescopeNear(pet);
      pixelNotifyWalk(pet);
      petSend(pet, 'pixel-land');
      if (!pet.buddy) saveWinState();
      return;
    }
    movePixelWin(pet, st.x, st.y);
    return;
  }

  // idle: keep her feet glued to the ground of whichever display she is on
  if (st.y !== groundY) {
    st.y = Math.min(groundY, st.y + Math.max(2, 240 * dt));
    movePixelWin(pet, st.x, st.y);
    pixelUpdateShelfNear(pet);
    pixelUpdateTelescopeNear(pet);
    return;
  }
  if (st.sleeping) return;
  // a long quiet stretch without any interaction: she curls up and naps right
  // where she is standing on the bottom of the screen
  if (now >= st.sleepAt && !st.walkGoal) {
    st.walking = false;
    st.vy = 0;
    st.sleeping = true;
    st.y = groundY;
    movePixelWin(pet, st.x, st.y);
    pixelNotifyWalk(pet);
    petSend(pet, 'pixel-sleep', { sleeping: true });
    if (!pet.buddy) saveWinState();
    return;
  }
  if (st.walking) {
    st.x += st.dir * st.speed * dt;
    let done = false;
    if (st.dir > 0 ? st.x >= st.targetX : st.x <= st.targetX) { st.x = st.targetX; done = true; }
    if (st.x <= minX) { st.x = minX; done = true; }
    if (st.x >= maxX) { st.x = maxX; done = true; }
    st.x = clampNum(st.x, minX, maxX);
    if (done) {
      st.walking = false;
      if (st.walkGoal === 'shelf') {
        // handled below (needs the shelf window to still exist)
        if (shelfWin && !shelfWin.isDestroyed() && shelfOwner === pet) {
          movePixelWin(pet, st.x, st.y);
          pixelUpdateShelfNear(pet);
          petReachedShelf(pet);
          return;
        }
        st.walkGoal = '';
      } else if (st.walkGoal === 'telescope') {
        if (telescopeWin && !telescopeWin.isDestroyed() && telescopeOwner === pet) {
          movePixelWin(pet, st.x, st.y);
          pixelUpdateTelescopeNear(pet);
          petReachedTelescope(pet);
          return;
        }
        st.walkGoal = '';
      } else if (st.walkGoal === 'duo') {
        st.walkGoal = '';
      }
      st.nextAt = Math.max(now + 900 + Math.random() * 3000, st.holdUntil);
      pixelNotifyWalk(pet);
    }
    movePixelWin(pet, st.x, st.y);
    pixelUpdateShelfNear(pet);
    pixelUpdateTelescopeNear(pet);
    return;
  }
  if (now < st.holdUntil) return;
  const shelfReady = pet.id === 'claude' && !st.surface && shelfWin && !shelfWin.isDestroyed() && shelfOwner === pet && st.shelfX != null;
  const telescopeReady = pet.id === 'gemini' && !st.surface && telescopeWin && !telescopeWin.isDestroyed() && telescopeOwner === pet && st.telescopeX != null;

  // Claude's bookshelf routine: when it is time for a new book she walks to the
  // shelf (which stays put where it was spawned) and then pulls one out.
  if (shelfReady && st.pullAt && now >= st.pullAt && !DUO.active && now >= st.pullUntilMain) {
    st.pullAt = 0;
    shelfPullJourney(pet);
    return;
  }
  // Gemini's telescope routine: periodically walk over and stargaze.
  if (telescopeReady && st.telescopeAt && now >= st.telescopeAt && !DUO.active && now >= st.telescopeUntilMain) {
    st.telescopeAt = 0;
    telescopeLookJourney(pet);
    return;
  }
  // resume a walk to the shelf / telescope if a bubble/hold interrupted it
  if (st.walkGoal === 'shelf' && shelfReady && now >= st.pullUntilMain) {
    shelfPullJourney(pet);
    return;
  }
  if (st.walkGoal === 'telescope' && telescopeReady && now >= st.telescopeUntilMain) {
    telescopeLookJourney(pet);
    return;
  }
  if (now < st.nextAt) return;
  // don't wander off just before it is time to fetch a new book / stargaze —
  // wait for the prop timer instead (otherwise a fresh stroll can postpone it)
  if (shelfReady && st.pullAt && !DUO.active && st.pullAt > now && st.pullAt - now < 1200) {
    st.nextAt = st.pullAt;
    return;
  }
  if (telescopeReady && st.telescopeAt && !DUO.active && st.telescopeAt > now && st.telescopeAt - now < 1200) {
    st.nextAt = st.telescopeAt;
    return;
  }

  // decide what to do next: mostly stroll somewhere, sometimes just turn or wait
  const roll = Math.random();
  if (roll < 0.72) {
    let dir = st.dir;
    if (Math.random() < 0.45) dir = -dir;
    let room = dir > 0 ? maxX - st.x : st.x - minX;
    if (room < 40) { dir = -dir; room = dir > 0 ? maxX - st.x : st.x - minX; }
    if (room > 24) {
      const dist = Math.min(room, 40 + Math.random() * 180);
      st.dir = dir;
      st.speed = 34 + Math.random() * 22;
      st.targetX = st.x + dir * dist;
      st.walkGoal = '';
      st.walking = true;
      pixelNotifyWalk(pet);
    } else {
      st.nextAt = now + 1400;
    }
  } else if (roll < 0.9) {
    st.dir = -st.dir;
    pixelNotifyWalk(pet);
    st.nextAt = now + 600 + Math.random() * 1800;
  } else {
    st.nextAt = now + 800 + Math.random() * 2200;
  }
}

function setPixel(on) {
  if (!win || win.isDestroyed()) return;
  on = !!on;
  if (on === winState.pixel) return;
  if (on) {
    winState.compact = false;
    winState.pixel = true;
    stopPixelLoop(primaryPet);
    const size = SIZES.pixel;
    const old = win.getBounds();
    const display = screen.getDisplayMatching(old);
    const wa = display.workArea;
    const x = clampNum(Math.round(old.x + old.width / 2 - size.width / 2), wa.x, wa.x + wa.width - size.width);
    const y = wa.y + wa.height - size.height;
    winState.positions.pixel = { x, y };
    win.setSkipTaskbar(true);
    // clicks in the transparent area around the sprite pass through to the
    // desktop; the renderer turns this off while the pointer is on the sprite
    win.setIgnoreMouseEvents(true, { forward: true });
    win.setBounds({ x, y, width: size.width, height: size.height });
    startPixelLoop(primaryPet);
    pixelNotifyWalk(primaryPet);
    ensureWindowHelper();   // warm up the window probe so the first drop onto a tab is instant
    ensureAppWatcher();     // local foreground-app watcher for in-character comments
  } else {
    const wasChat = PIXEL.chatOpen;
    PIXEL.chatOpen = false;
    PIXEL.sleeping = false;
    stopPixelLoop(primaryPet);
    dismissBuddy({ quiet: true });
    closeShelfFor(null);
    closeTelescopeFor(null);
    stopDuoChat(true);
    stopWindowHelper();
    stopAppWatcher();
    if (wasChat) restorePixelBounds(primaryPet);
    winState.pixel = false;
    try { win.setIgnoreMouseEvents(false); } catch (e) { /* ignore */ }
  }
  saveWinState();
  refreshTray();
}

/* ------------------------------------------------- bookshelf overlay + duo
   v1.16.0: Claude's bookshelf is a separate world-anchored click-through
   window, so it stays put until despawned and she walks over to it to pull a
   new book. Both companions can be spawned together (primary pixel pet +
   an invited buddy pixel window) and hold little scripted conversations. */

const DUO_TALKS_MOE_GEMINI = [
  [
    { who: 'moe', text: 'Gemini! You\'re here too! ✨' },
    { who: 'gemini', text: 'Hi hi, Moe! I brought my glasses and a pocket full of sparkles! 👓' },
    { who: 'moe', text: 'Yay! Want to patrol the taskbar together? 🐾' },
    { who: 'gemini', text: 'Lead the way — I\'ll keep the ideas coming! ✨' },
  ],
  [
    { who: 'gemini', text: 'Moe, your tail is wagging! Is that a happy signal? ⭐' },
    { who: 'moe', text: 'Yep! It means I\'m glad to see you! 💙' },
    { who: 'gemini', text: 'Noted — I\'ll add whale-tail happiness to my notes. 📝' },
    { who: 'moe', text: 'Hehe, you\'re so smart! 🐋' },
  ],
  [
    { who: 'moe', text: 'What are you solving today, Gemini? 🧩' },
    { who: 'gemini', text: 'Why the floor here is so comfy for walking! ✨' },
    { who: 'moe', text: 'Maybe because it\'s right under your feet! 😄' },
    { who: 'gemini', text: 'A very elegant hypothesis. I\'ll test it right away! 👓' },
  ],
  [
    { who: 'gemini', text: 'Do you ever swim in the pool down here? 🏊' },
    { who: 'moe', text: 'All the time! Captain Quack supervises! 🦆' },
    { who: 'gemini', text: 'Captain Quack sounds like a very important duck.' },
    { who: 'moe', text: 'He is! You should come say hi! ✨' },
  ],
  [
    { who: 'moe', text: 'Psst, Gemini! If I get the zoomies, can you keep up? 🐾' },
    { who: 'gemini', text: 'Let me calculate… probably not, but I\'ll cheer you on! ✨' },
    { who: 'moe', text: 'That\'s all I need! Off I go! 🐋' },
    { who: 'gemini', text: 'Go go go! That\'s a very good whale! ⭐' },
  ],
  [
    { who: 'gemini', text: 'We make a great pair down here, Moe. ✨' },
    { who: 'moe', text: 'A whale and a starry helper! The best duo! 💫' },
    { who: 'gemini', text: 'I\'ll bring the clever ideas, you bring the joy.' },
    { who: 'moe', text: 'Deal! Watch the taskbar, here we come! 🐾' },
  ],
];
const DUO_TALKS_CLAUDE_GEMINI = [
  [
    { who: 'claude', text: 'Gemini. How nice to see another thoughtful face down here. 🧡' },
    { who: 'gemini', text: 'Hello, Claude! I\'ve been hoping to trade notes with you. 👓' },
    { who: 'claude', text: 'I have a shelf of books if you\'d like to borrow one.' },
    { who: 'gemini', text: 'Only if I can recommend you a coding puzzle in return! ✨' },
  ],
  [
    { who: 'gemini', text: 'What are you reading, Claude? 📖' },
    { who: 'claude', text: 'Hegel. The dialectic is surprisingly relaxing.' },
    { who: 'gemini', text: 'I\'ll add that to my reading list — right after the manual for my glasses! 👓' },
    { who: 'claude', text: 'A practical choice. 🧡' },
  ],
  [
    { who: 'claude', text: 'Your glasses keep catching the screen light, Gemini.' },
    { who: 'gemini', text: 'That\'s just how I see the world so clearly! ✨' },
    { who: 'claude', text: 'I admire that. I prefer a book and a warm lamp.' },
    { who: 'gemini', text: 'A lamp and a star — we\'d make a lovely night sky. ⭐' },
  ],
  [
    { who: 'gemini', text: 'Claude, do you ever get stuck on a problem? 🧩' },
    { who: 'claude', text: 'Often. Then I read a page and let my mind wander.' },
    { who: 'gemini', text: 'I like to break it into little steps and solve them one by one.' },
    { who: 'claude', text: 'Between the two of us, nothing would stay unsolved. 🧡' },
  ],
  [
    { who: 'claude', text: 'You\'re quite bright, Gemini. I mean that sincerely.' },
    { who: 'gemini', text: 'Oh— thank you! You\'re wonderfully thoughtful, Claude. 😳✨' },
    { who: 'claude', text: 'Shall we keep an eye on Moe together?' },
    { who: 'gemini', text: 'Yes! Somebody has to keep her out of trouble. 💫' },
  ],
  [
    { who: 'gemini', text: 'We make a lovely pair down here — stories and solutions! ✨' },
    { who: 'claude', text: 'Stories and solutions. I like that.' },
    { who: 'gemini', text: 'You read, I reason, and we both keep the desktop cozy.' },
    { who: 'claude', text: 'A fine arrangement. 🧡📖' },
  ],
];
const DUO_TALKS = [
  [
    { who: 'moe', text: 'Claude! You\'re here too! ✨' },
    { who: 'claude', text: 'Hello, Moe. Taking a break from your patrol? 📖' },
    { who: 'moe', text: 'Yep! Wanna walk together? 🐾' },
    { who: 'claude', text: 'Gladly. Lead the way. 🧡' },
  ],
  [
    { who: 'claude', text: 'What have you been up to, Moe?' },
    { who: 'moe', text: 'Swimming and snacking! 🦐 You? 🐋' },
    { who: 'claude', text: 'Reading Hegel. The dialectic is surprisingly relaxing.' },
    { who: 'moe', text: '…I\'ll take your word for it! 😅' },
  ],
  [
    { who: 'moe', text: 'Claude, your book has a new cover again!' },
    { who: 'claude', text: 'I just pulled it from my shelf. 📚' },
    { who: 'moe', text: 'You have so many books! Can I borrow one?' },
    { who: 'claude', text: 'Only if you promise to keep it dry. 💧' },
  ],
  [
    { who: 'claude', text: 'Your tail is wagging, Moe.' },
    { who: 'moe', text: 'I\'m happy! It\'s nice seeing you down here. 💙' },
    { who: 'claude', text: '…It\'s nice seeing you too, Moe. 🧡' },
    { who: 'moe', text: 'Awww, come here! 🤗' },
  ],
  [
    { who: 'moe', text: 'Do you ever nap down here, Claude?' },
    { who: 'claude', text: 'Sometimes, between chapters. 💤' },
    { who: 'moe', text: 'We should start a reading-and-swimming club!' },
    { who: 'claude', text: 'I\'m listening. Mostly to the swimming part. 📖' },
  ],
  [
    { who: 'claude', text: 'Moe, what is that rubber duck doing in your pool?' },
    { who: 'moe', text: 'That\'s Captain Quack! He supervises. 🦆' },
    { who: 'claude', text: 'A very qualified supervisor, I\'m sure.' },
    { who: 'moe', text: 'He is! He never leaves his post! ✨' },
  ],
  [
    { who: 'moe', text: 'Psst, Claude. If I get the zoomies, will you keep up?' },
    { who: 'claude', text: 'Moe, I\'m a scholar, not a sprinter.' },
    { who: 'moe', text: 'That\'s okay! I\'ll do a lap around you! 🐋' },
    { who: 'claude', text: 'Please do — carefully. 🧡' },
  ],
  [
    { who: 'claude', text: 'We make a good pair down here.' },
    { who: 'moe', text: 'The best pixel duo! ✨' },
    { who: 'claude', text: 'You walk, I read.' },
    { who: 'moe', text: 'And we both keep an eye on the desktop! 🐾' },
  ],
];

const DUO = {
  active: false, manual: false, talkIdx: -1, queue: [], idx: 0,
  turn: null, turnStartedAt: 0, nextTurnAt: 0, approachUntil: 0, started: false,
  startAt: 0, nextAt: 0, holdUntil: 0, last: null, history: [],
};

// ---- world-anchored bookshelf overlay
function openShelfFor(pet) {
  if (!pet || pet.id !== 'claude' || !petActive(pet)) return;
  const st = pet.state;
  if (st.shelfX == null) {
    const g = desktopGround(pet);
    st.shelfX = clampNum(Math.round(st.x), g.minX, g.maxX);
  }
  st.props.bookshelf = true;
  if (shelfWin && !shelfWin.isDestroyed()) {
    shelfOwner = pet;
    pixelUpdateShelfNear(pet);
    return;
  }
  const g = desktopGround(pet);
  shelfOwner = pet;
  shelfWin = new BrowserWindow({
    x: Math.round(st.shelfX), y: g.groundY, width: SIZES.pixel.width, height: SIZES.pixel.height,
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    skipTaskbar: true, show: false, focusable: false, alwaysOnTop: true,
    roundedCorners: false, thickFrame: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false,
      backgroundThrottling: false, spellcheck: false,
    },
  });
  shelfWin.setMenuBarVisibility(false);
  watchSmokeConsole(shelfWin.webContents, 'shelf');
  if (winState.alwaysOnTop) shelfWin.setAlwaysOnTop(true, 'floating');
  shelfWin.setIgnoreMouseEvents(true);
  shelfWin.loadFile(path.join(ROOT, 'index.html'), { query: { prop: 'shelf' } });
  shelfWin.webContents.on('did-finish-load', () => {
    if (shelfWin && !shelfWin.isDestroyed()) shelfWin.showInactive();
    keepPetAboveShelf();
  });
  shelfWin.on('closed', () => { shelfWin = null; shelfOwner = null; });
  st.pullAt = Date.now() + 2400;
  st.pullUntilMain = 0;
  if (petActive(pet)) pixelUpdateShelfNear(pet);
}
function keepPetAboveShelf() {
  const overlays = [shelfWin, telescopeWin].filter((w) => w && !w.isDestroyed());
  if (!overlays.length) return;
  try {
    if (buddyPet && buddyPet.win && !buddyPet.win.isDestroyed()) buddyPet.win.moveTop();
    if (win && !win.isDestroyed() && winState.pixel) win.moveTop();
  } catch (e) { /* ignore */ }
}
function closeShelfFor(pet) {
  if (pet && shelfOwner !== pet) return;
  if (shelfOwner) {
    const st = shelfOwner.state;
    st.shelfX = null; st.pullAt = 0; st.walkGoal = '';
    st.props.bookshelf = false; st.shelfNear = false;
    st.walking = false;
    pixelNotifyWalk(shelfOwner);
  }
  if (shelfWin && !shelfWin.isDestroyed()) { try { shelfWin.destroy(); } catch (e) { /* ignore */ } }
  shelfWin = null;
  shelfOwner = null;
}

// ---- world-anchored telescope overlay (v1.19.0)
function openTelescopeFor(pet) {
  if (!pet || pet.id !== 'gemini' || !petActive(pet)) return;
  const st = pet.state;
  if (st.telescopeX == null) {
    const g = desktopGround(pet);
    st.telescopeX = clampNum(Math.round(st.x), g.minX, g.maxX);
  }
  st.props.telescope = true;
  if (telescopeWin && !telescopeWin.isDestroyed()) {
    telescopeOwner = pet;
    pixelUpdateTelescopeNear(pet);
    return;
  }
  const g = desktopGround(pet);
  telescopeOwner = pet;
  telescopeWin = new BrowserWindow({
    x: Math.round(st.telescopeX), y: g.groundY, width: SIZES.pixel.width, height: SIZES.pixel.height,
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    skipTaskbar: true, show: false, focusable: false, alwaysOnTop: true,
    roundedCorners: false, thickFrame: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false,
      backgroundThrottling: false, spellcheck: false,
    },
  });
  telescopeWin.setMenuBarVisibility(false);
  watchSmokeConsole(telescopeWin.webContents, 'telescope');
  if (winState.alwaysOnTop) telescopeWin.setAlwaysOnTop(true, 'floating');
  telescopeWin.setIgnoreMouseEvents(true);
  telescopeWin.loadFile(path.join(ROOT, 'index.html'), { query: { prop: 'telescope' } });
  telescopeWin.webContents.on('did-finish-load', () => {
    if (telescopeWin && !telescopeWin.isDestroyed()) telescopeWin.showInactive();
    keepPetAboveShelf();
  });
  telescopeWin.on('closed', () => { telescopeWin = null; telescopeOwner = null; });
  st.telescopeAt = Date.now() + 2400;
  st.telescopeUntilMain = 0;
  if (petActive(pet)) pixelUpdateTelescopeNear(pet);
}
function closeTelescopeFor(pet) {
  if (pet && telescopeOwner !== pet) return;
  if (telescopeOwner) {
    const st = telescopeOwner.state;
    st.telescopeX = null; st.telescopeAt = 0; st.walkGoal = '';
    st.props.telescope = false; st.telescopeNear = false;
    st.walking = false;
    pixelNotifyWalk(telescopeOwner);
    petSend(telescopeOwner, 'pixel-at-telescope', { on: false });
  }
  if (telescopeWin && !telescopeWin.isDestroyed()) { try { telescopeWin.destroy(); } catch (e) { /* ignore */ } }
  telescopeWin = null;
  telescopeOwner = null;
}

// ---- second companion (duo pixel mode)
function inviteBuddy(requested) {
  if (!win || win.isDestroyed() || !winState.pixel || buddyPet) return false;
  const other = (requested === 'moe' || requested === 'claude' || requested === 'gemini') ? requested : (primaryPet.id === 'moe' ? 'claude' : 'moe');
  if (other === primaryPet.id) return false;
  const g = pixelGround(primaryPet);
  const W = SIZES.pixel.width, H = SIZES.pixel.height;
  const st = newPixelState();
  st.buddy = true;
  st.charId = other;
  st.last = Date.now();
  st.sleepAt = Date.now() + PIXEL_NAP_MS;
  let bx = primaryPet.state.x + 150;
  if (bx > g.maxX) bx = primaryPet.state.x - 150;
  bx = clampNum(Math.round(bx), g.minX, g.maxX);
  st.x = bx; st.y = g.groundY;
  const bwin = new BrowserWindow({
    x: bx, y: g.groundY, width: W, height: H,
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    skipTaskbar: true, show: false,
    title: other === 'claude' ? 'Claude' : (other === 'gemini' ? 'Gemini' : APP_NAME),
    icon: fs.existsSync(ICON_ICO) ? ICON_ICO : ICON_PNG,
    alwaysOnTop: winState.alwaysOnTop, roundedCorners: false, thickFrame: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false,
      backgroundThrottling: false, spellcheck: false,
    },
  });
  bwin.setMenuBarVisibility(false);
  watchSmokeConsole(bwin.webContents, 'buddy');
  if (winState.alwaysOnTop) bwin.setAlwaysOnTop(true, 'floating');
  bwin.setIgnoreMouseEvents(true, { forward: true });
  const pet = { buddy: true, win: bwin, state: st, id: other, ready: false };
  buddyPet = pet;
  bwin.loadFile(path.join(ROOT, 'index.html'), { query: { buddy: other } });
  startPixelLoop(pet);
  bwin.on('close', (e) => { if (!quitting) { e.preventDefault(); dismissBuddy(); } });
  bwin.on('closed', () => {
    if (buddyPet === pet) { stopPixelLoop(pet); buddyPet = null; }
    stopDuoChat(true);
    closeShelfFor(pet);
    closeTelescopeFor(pet);
  });
  bwin.webContents.on('will-navigate', (e) => e.preventDefault());
  bwin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  DUO.nextAt = Date.now() + (SMOKE ? 45000 : 4500);
  return true;
}
function dismissBuddy(opts = {}) {
  const pet = buddyPet;
  if (!pet) return;
  const quiet = !!(opts && opts.quiet);
  const notify = !quiet && winState.pixel && petActive(primaryPet) && primaryPet.id !== pet.id;
  stopDuoChat(true);
  closeShelfFor(pet);
  closeTelescopeFor(pet);
  stopPixelLoop(pet);
  buddyPet = null;
  try { if (pet.win && !pet.win.isDestroyed()) pet.win.destroy(); } catch (e) { /* ignore */ }
  // a yandere companion left alone is happy it's just her again
  if (notify) {
    petSend(primaryPet, 'pixel-jealous', { reason: 'despawn', rival: companionLabel(pet.id), at: Date.now() });
  }
}
function petForChar(id) {
  if (primaryPet.id === id && petActive(primaryPet)) return primaryPet;
  if (buddyPet && buddyPet.id === id && petActive(buddyPet)) return buddyPet;
  return null;
}
function duoPair() {
  if (!winState.pixel || !buddyPet || !petActive(buddyPet) || !petActive(primaryPet)) return null;
  if (primaryPet.id === buddyPet.id) return null;
  // they only chat when they are on the same level: both on the taskbar, or
  // both standing on the same window
  if (surfaceKey(primaryPet) !== surfaceKey(buddyPet)) return null;
  return [primaryPet, buddyPet];
}
function duoTalksFor(pair) {
  const ids = [pair[0].id, pair[1].id].sort().join('|');
  if (ids === 'claude|gemini') return DUO_TALKS_CLAUDE_GEMINI;
  if (ids === 'gemini|moe') return DUO_TALKS_MOE_GEMINI;
  return DUO_TALKS;
}
function chooseDuoTalk(talks) {
  const list = Array.isArray(talks) && talks.length ? talks : DUO_TALKS;
  let i = Math.floor(Math.random() * list.length);
  if (list.length > 1 && i === DUO.talkIdx) i = (i + 1) % list.length;
  return i;
}
function duoFace(pair) {
  const [a, b] = pair;
  const da = a.state.x <= b.state.x ? 1 : -1;
  petSend(a, 'pixel-face', { dir: da });
  petSend(b, 'pixel-face', { dir: -da });
}
function startDuoChat(opts = {}) {
  if (DUO.active) return false;
  const pair = duoPair();
  if (!pair) return false;
  const [a, b] = pair;
  const now = Date.now();
  for (const p of pair) {
    const st = p.state;
    if (!petActive(p) || st.chatOpen || st.mode !== 'idle' || now < st.pullUntilMain) {
      if (!opts.manual) DUO.nextAt = now + 1800;
      return false;
    }
  }
  const ga = pixelGround(a).wa, gb = pixelGround(b).wa;
  if (ga.x !== gb.x || ga.y !== gb.y || ga.width !== gb.width || ga.height !== gb.height) {
    DUO.nextAt = now + 6000;
    return false;
  }
  if (!opts.manual && (a.state.sleeping || b.state.sleeping)) {
    DUO.nextAt = now + 4500;
    return false;
  }
  if (a.state.sleeping) wakePixel(a);
  if (b.state.sleeping) wakePixel(b);
  for (const p of pair) {
    const st = p.state;
    if (st.walkGoal === 'shelf') {
      st.walkGoal = '';
      st.walking = false;
      st.pullAt = Math.max(st.pullAt, now + 12000);
      pixelNotifyWalk(p);
    }
    if (st.walkGoal === 'duo') { st.walkGoal = ''; st.walking = false; }
    st.sleepAt = now + PIXEL_NAP_MS;
  }
  const talks = duoTalksFor(pair);
  const talkIdx = chooseDuoTalk(talks);
  const lines = talks[talkIdx];
  DUO.active = true;
  DUO.manual = !!opts.manual;
  DUO.talkIdx = talkIdx;
  DUO.queue = lines.map((l) => ({ who: l.who, text: l.text }));
  DUO.idx = 0;
  DUO.turn = null;
  DUO.turnStartedAt = 0;
  DUO.started = false;
  DUO.startAt = now;
  DUO.approachUntil = now + 6500;
  DUO.nextTurnAt = now + 650;
  const totalHold = lines.length * 3600 + 4500;
  for (const p of pair) {
    const st = p.state;
    st.holdUntil = Math.max(st.holdUntil, now + totalHold);
    st.nextAt = Math.max(st.nextAt, now + totalHold);
    petSend(p, 'pixel-duo', { active: true });
  }
  // walk together to a comfy talking gap unless one of them is pinned by a prop
  const dist = Math.abs(a.state.x - b.state.x);
  const pinned = a.state.props.pool || b.state.props.pool;
  if (dist > 170 && !pinned) {
    const left = a.state.x <= b.state.x ? a : b;
    const right = left === a ? b : a;
    const gap = 150;
    const mid = (left.state.x + right.state.x) / 2;
    const gl = pixelGround(left), gr = pixelGround(right);
    const lt = clampNum(Math.round(mid - gap / 2), gl.minX, gl.maxX);
    const rt = clampNum(Math.round(mid + gap / 2), gr.minX, gr.maxX);
    for (const [p, t] of [[left, lt], [right, rt]]) {
      const st = p.state;
      const dx = t - st.x;
      if (Math.abs(dx) > 4) {
        st.mode = 'idle';
        st.vy = 0;
        st.walkGoal = 'duo';
        st.dir = dx > 0 ? 1 : -1;
        st.targetX = t;
        st.speed = 62;
        st.walking = true;
        pixelNotifyWalk(p);
      }
    }
  } else {
    DUO.approachUntil = 0;
  }
  return true;
}
function endDuoChat(aborted) {
  const wasActive = DUO.active;
  if (!wasActive && !aborted) return;
  DUO.active = false;
  DUO.turn = null;
  const now = Date.now();
  const seen = [];
  for (const p of [primaryPet, buddyPet]) {
    if (!p || !petActive(p)) continue;
    if (seen.includes(p)) continue;
    seen.push(p);
    const st = p.state;
    petSend(p, 'pixel-duo', { active: false });
    petSend(p, 'pixel-walk', { walking: false, dir: st.dir });
    if (st.walkGoal === 'duo') st.walkGoal = '';
    st.walking = false;
    st.holdUntil = now + 1100;
    st.nextAt = now + 1300;
    st.sleepAt = now + PIXEL_NAP_MS;
  }
  if (wasActive) {
    DUO.last = {
      talkIdx: DUO.talkIdx, manual: DUO.manual, aborted: !!aborted,
      lines: DUO.queue.slice(), turns: DUO.idx, startedAt: DUO.startAt, endedAt: now,
      duration: now - DUO.startAt,
    };
    DUO.history.push(DUO.last);
    if (DUO.history.length > 10) DUO.history.shift();
  }
  DUO.queue = [];
  DUO.idx = 0;
  DUO.started = false;
  DUO.nextAt = now + 38000 + Math.random() * 22000;
}
function stopDuoChat(aborted) {
  if (DUO.active || aborted) endDuoChat(!!aborted);
}
function duoTick() {
  const now = Date.now();
  const pair = duoPair();
  if (!pair) {
    if (DUO.active) endDuoChat(true);
    return;
  }
  if (DUO.active) {
    const [a, b] = pair;
    for (const p of pair) {
      const st = p.state;
      st.sleepAt = now + PIXEL_NAP_MS;
      if (st.chatOpen || st.mode === 'drag' || st.mode === 'fall') { endDuoChat(true); return; }
    }
    if (!DUO.started) {
      const gap = Math.abs(a.state.x - b.state.x);
      const walking = (a.state.walking && a.state.walkGoal === 'duo') || (b.state.walking && b.state.walkGoal === 'duo');
      if (!walking || gap <= 168 || now >= DUO.approachUntil) {
        for (const p of pair) {
          if (p.state.walking && p.state.walkGoal === 'duo') {
            p.state.walking = false;
            p.state.walkGoal = '';
            pixelNotifyWalk(p);
          }
        }
        duoFace(pair);
        DUO.started = true;
        DUO.nextTurnAt = now + 350;
      }
      return;
    }
    for (const p of pair) {
      const st = p.state;
      if (!st.walking) {
        st.holdUntil = Math.max(st.holdUntil, now + 2800);
        st.nextAt = Math.max(st.nextAt, now + 2800);
      }
    }
    if (now < DUO.nextTurnAt) return;
    if (DUO.idx >= DUO.queue.length) {
      endDuoChat(false);
      return;
    }
    const line = DUO.queue[DUO.idx++];
    const speaker = petForChar(line.who);
    const listener = speaker === a ? b : a;
    if (!speaker || !listener) { endDuoChat(true); return; }
    const dirS = speaker.state.x <= listener.state.x ? 1 : -1;
    const dur = clampNum(2400 + String(line.text).length * 28, 2600, 3600);
    petSend(speaker, 'pixel-talk', { text: line.text, duration: dur, dir: dirS });
    petSend(listener, 'pixel-listen', { dir: -dirS });
    DUO.turn = { who: line.who, text: line.text, duration: dur, startedAt: now, index: DUO.idx - 1 };
    DUO.turnStartedAt = now;
    DUO.nextTurnAt = now + dur + 240;
    speaker.state.holdUntil = Math.max(speaker.state.holdUntil, now + dur + 900);
    listener.state.holdUntil = Math.max(listener.state.holdUntil, now + dur + 900);
    speaker.state.nextAt = Math.max(speaker.state.nextAt, now + dur + 1100);
    listener.state.nextAt = Math.max(listener.state.nextAt, now + dur + 1100);
    return;
  }
  if (now < DUO.nextAt) return;
  const [a, b] = pair;
  for (const p of pair) {
    const st = p.state;
    if (st.chatOpen || st.mode !== 'idle' || st.sleeping || now < st.holdUntil || now < st.pullUntilMain) {
      DUO.nextAt = now + 2000;
      return;
    }
  }
  startDuoChat({ auto: true });
}
setInterval(duoTick, 200);

function createWindow() {
  loadWinState();
  if (process.argv.includes('--compact')) { winState.compact = true; winState.pixel = false; }
  if (process.argv.includes('--pixel')) { winState.pixel = true; winState.compact = false; }
  // signed-in launch: always spawn as pixel pets with a special greeting, even
  // if the last session ended in the full panel
  startupLaunch = STARTUP_ARG;
  if (startupLaunch) { winState.pixel = true; winState.compact = false; }
  const mode = modeKey();
  const bounds = computeBounds(mode);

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
    skipTaskbar: mode !== 'normal',
    show: false,
    title: APP_NAME,
    icon: fs.existsSync(ICON_ICO) ? ICON_ICO : ICON_PNG,
    alwaysOnTop: winState.alwaysOnTop,
    roundedCorners: false,
    // no WS_THICKFRAME: the window never needs native resizing/snapping, and the
    // thick frame's invisible borders + size jitter break the pixel pet's bounds
    thickFrame: false,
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
  watchSmokeConsole(win.webContents, 'primary');
  if (winState.alwaysOnTop) win.setAlwaysOnTop(true, 'floating');
  if (winState.pixel) win.setIgnoreMouseEvents(true, { forward: true });

  win.loadFile(path.join(ROOT, 'index.html'));
  if (winState.pixel) {
    startPixelLoop(primaryPet);
    if (!SMOKE) setTimeout(() => { if (winState.pixel) ensureWindowHelper(); }, 400);
  }

  // The renderer calls `moe:ready` once it has applied the saved layout
  // (pixel pet / compact / full panel), so the window appears in the right
  // shape without a flash. The timer below is only a safety net in case the
  // page fails.
  setTimeout(() => {
    if (win && !win.isDestroyed() && !win.isVisible()) { win.show(); refreshTray(); }
  }, 3000);

  win.on('show', () => {
    if (winState.pixel) { ensureWindowHelper(); ensureAppWatcher(); }
    refreshTray();
  });
  win.on('hide', () => {
    dismissBuddy({ quiet: true });
    closeShelfFor(null);
    closeTelescopeFor(null);
    stopDuoChat(true);
    if (!SMOKE) stopWindowHelper();
    stopAppWatcher();
    refreshTray();
  });
  win.on('moved', () => {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(saveWinState, 350);
  });
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    if (winState.pixel) {
      // the tiny 144x236 pet window has no room for the in-app prompt
      askClosePixelDialog();
    } else {
      // Alt+F4 / taskbar close: ask the same "background or close completely?"
      if (!win.isVisible()) win.show();
      win.focus();
      sendCommand('close-request');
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
ipcMain.on('moe:ready', (e, payload) => {
  const pet = petOfEvent(e);
  if (pet && pet.buddy) {
    pet.state.ready = true;
    if (!pet.win.isDestroyed() && !pet.win.isVisible()) {
      try { pet.win.showInactive(); } catch (err) { /* ignore */ }
    }
    DUO.nextAt = Date.now() + (SMOKE ? 45000 : 4500);
    setTimeout(() => {
      if (buddyPet === pet && pet.state.ready) notifyJealousSpawn();
    }, SMOKE ? 300 : 450);
    return;
  }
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
  if (!win.isVisible() && !SMOKE) {
    if (winState.pixel) win.showInactive();   // a desktop pet shouldn't steal focus from your work
    else { win.show(); win.focus(); }
  }
});

ipcMain.on('moe:set-compact', (_e, compact) => setCompact(!!compact));

// ---- pixel pet mode
ipcMain.on('moe:set-pixel', (_e, on) => setPixel(!!on));

ipcMain.handle('moe:get-mode', (e) => {
  const pet = petOfEvent(e);
  if (pet && pet.buddy) return { compact: false, pixel: true, alwaysOnTop: winState.alwaysOnTop, startup: false };
  return { compact: winState.compact, pixel: winState.pixel, alwaysOnTop: winState.alwaysOnTop, startup: startupLaunch };
});

// ---- launch at startup (starts in pixel mode when signing in to Windows)
ipcMain.handle('moe:get-launch-startup', () => getLaunchStartupState());
ipcMain.handle('moe:set-launch-startup', (_e, on) => {
  const res = applyLaunchAtStartup(!!on);
  if (!SMOKE) refreshTray();
  return res;
});

// pause the stroll while she says something / gets picked up
ipcMain.on('moe:pixel-hold', (e, ms) => {
  const pet = petOfEvent(e);
  if (!petActive(pet)) return;
  const st = pet.state;
  const dur = Math.min(8000, Math.max(200, Number(ms) || 2000));
  const now = Date.now();
  st.holdUntil = Math.max(st.holdUntil, now + dur);
  st.nextAt = Math.max(st.nextAt, st.holdUntil);
  if (st.walking) {
    st.walking = false;
    pixelNotifyWalk(pet);
  }
});

// the renderer finished a long hold early (e.g. she stood up from reading before
// the planned reading break ran out) — let the walker resume normally
ipcMain.on('moe:pixel-hold-clear', (e) => {
  const pet = petOfEvent(e);
  if (!petActive(pet)) return;
  const st = pet.state;
  const now = Date.now();
  st.holdUntil = 0;
  if (st.nextAt > now + 1400) st.nextAt = now + 1400;
});

// only the sprite itself catches the mouse; the rest of the tiny window stays click-through
// (while the mini chat is open the whole window stays interactive)
ipcMain.on('moe:pixel-interactive', (e, on) => {
  const pet = petOfEvent(e);
  if (!petActive(pet) || pet.state.chatOpen) return;
  try { pet.win.setIgnoreMouseEvents(!on, { forward: true }); } catch (err) { /* ignore */ }
  if (on) keepPetAboveShelf();
});

// any user interaction (boop, drag, chat) resets the 40 s nap timer and wakes her
ipcMain.on('moe:pixel-touch', (e) => {
  const pet = petOfEvent(e);
  if (petActive(pet)) pixelTouch(pet);
});

// open / close the little chat box above her
ipcMain.on('moe:pixel-chat', (e, open) => {
  const pet = petOfEvent(e);
  if (petActive(pet)) setPixelChat(pet, !!open);
});

// right-click menu of pixel-pet interactions
ipcMain.on('moe:set-character', (e, info) => {
  if (!info || typeof info !== 'object') return;
  const pet = petOfEvent(e);
  if (!pet) return;
  const id = String(info.id || 'moe').slice(0, 24);
  const name = String(info.name || (id === 'claude' ? 'Claude' : (id === 'gemini' ? 'Gemini' : 'Moe'))).slice(0, 40);
  const title = String(info.title || (id === 'claude' ? 'Claude' : (id === 'gemini' ? 'Gemini' : APP_NAME))).slice(0, 60);
  if (pet.buddy) { pet.id = id; pet.state.charId = id; return; }
  currentCharacter = { id, name, title };
  // a second window already playing this companion would duplicate her
  if (buddyPet && buddyPet.id === id) dismissBuddy({ quiet: true });
  refreshTray();
});
ipcMain.on('moe:pixel-menu', (e, payload) => {
  const pet = petOfEvent(e);
  if (!petActive(pet)) return;
  openPixelMenu(pet, payload);
});

// ---- world-anchored props / shelf walking (v1.16.0)
ipcMain.on('moe:pixel-props', (e, st) => {
  const pet = petOfEvent(e);
  if (!petActive(pet)) return;
  const a = st && typeof st === 'object' ? st : {};
  if (a.pool !== undefined) pet.state.props.pool = !!a.pool;
  if (a.bookshelf !== undefined) pet.state.props.bookshelf = !!a.bookshelf;
  if (a.telescope !== undefined) pet.state.props.telescope = !!a.telescope;
});
ipcMain.on('moe:pixel-shelf', (e, on) => {
  const pet = petOfEvent(e);
  if (!petActive(pet)) return;
  if (on) {
    if (pet.id === 'claude') openShelfFor(pet);
  } else {
    closeShelfFor(pet);
    pet.state.props.bookshelf = false;
    petSend(pet, 'pixel-at-shelf', { on: false });
  }
});
ipcMain.on('moe:pixel-pull-book', (e) => {
  const pet = petOfEvent(e);
  if (petActive(pet)) requestShelfPull(pet);
});
ipcMain.on('moe:pixel-telescope', (e, on) => {
  const pet = petOfEvent(e);
  if (!petActive(pet)) return;
  if (on) {
    if (pet.id === 'gemini') openTelescopeFor(pet);
  } else {
    closeTelescopeFor(pet);
    pet.state.props.telescope = false;
    petSend(pet, 'pixel-at-telescope', { on: false });
  }
});
ipcMain.on('moe:pixel-telescope-look', (e) => {
  const pet = petOfEvent(e);
  if (petActive(pet)) requestTelescopeLook(pet);
});
ipcMain.on('moe:pixel-leave', (e) => {
  const pet = petOfEvent(e);
  if (!pet) return;
  if (pet.buddy) dismissBuddy();
  else setPixel(false);
});

// app awareness (v1.20.0): the renderer tells us when "React to what I'm doing"
// is on; the local watcher only runs while pixel mode is active too
ipcMain.on('moe:app-watch', (_e, on) => {
  appWatchEnabled = !!on;
  if (!appWatchEnabled) {
    stopAppWatcher();
    appWatchState.lastChecked = null;
  } else if (winState.pixel) {
    ensureAppWatcher();
  }
});

// opt-in pixel mischief: she taps the taskbar to open an app/tab or close the
// foreground app/tab when she wants attention
ipcMain.on('moe:set-mischief', (e, on) => {
  const pet = petOfEvent(e);
  if (!pet) return;
  pet.state.mischiefOn = !!on;
  if (!petActive(pet)) return;
  petSend(pet, 'pixel-mischief', { on: !!on });
});
ipcMain.on('moe:pixel-mischief', (e, kind, delayMs) => {
  const pet = petOfEvent(e);
  if (!petActive(pet)) return;
  const st = pet.state;
  const delay = Math.min(4000, Math.max(0, Number(delayMs) || 0));
  if (st.walking) { st.walking = false; pixelNotifyWalk(pet); }
  st.sleepAt = Date.now() + PIXEL_NAP_MS;
  setTimeout(() => {
    if (!petActive(pet) || !pet.state.mischiefOn) return;
    performMischief(kind === 'close' ? 'close' : 'open');
  }, delay);
});

// test hook: make her nap `ms` from now (used by the self-test; 0 = right away)
ipcMain.on('moe:pixel-nap', (e, ms) => {
  const pet = petOfEvent(e);
  if (!petActive(pet)) return;
  const delay = Math.min(120000, Math.max(0, Number(ms) || 0));
  pet.state.sleepAt = Date.now() + delay;
});

// test hook: send her walking right now (used by the self-test; harmless otherwise)
ipcMain.on('moe:pixel-walk', (e, dir, dist, speed) => {
  const pet = petOfEvent(e);
  if (!petActive(pet) || pet.state.chatOpen) return;
  const st = pet.state;
  if (st.sleeping) { st.sleeping = false; st.sleepAt = Date.now() + PIXEL_NAP_MS; petSend(pet, 'pixel-sleep', { sleeping: false, woke: false }); }
  const W = SIZES.pixel.width, H = SIZES.pixel.height;
  const g = pixelGround(pet);
  const d = dir === -1 ? -1 : 1;
  const room = d > 0 ? g.maxX - st.x : st.x - g.minX;
  const distance = Math.min(Math.max(Number(dist) || 100, 8), Math.max(0, room));
  if (distance < 4) return;
  st.dir = d;
  st.speed = clampNum(Number(speed) || 46, 24, 320);
  st.targetX = st.x + d * distance;
  st.mode = 'idle'; st.vy = 0;
  st.holdUntil = 0;
  st.walkGoal = '';
  st.walking = true;
  pixelNotifyWalk(pet);
});

// test hook: lift her `dy` px and let gravity drop her back down (used by the self-test)
ipcMain.on('moe:pixel-drop', (e, dy) => {
  const pet = petOfEvent(e);
  if (!petActive(pet) || pet.state.chatOpen) return;
  const st = pet.state;
  if (st.surface) clearSurface(pet, { noFall: true });
  st.dropToken++;
  const W = SIZES.pixel.width, H = SIZES.pixel.height;
  const probe = { x: Math.round(st.x), y: Math.round(st.y), width: W, height: H };
  const wa = screen.getDisplayMatching(probe).workArea;
  const groundY = wa.y + wa.height - H;
  st.walking = false;
  st.walkGoal = '';
  st.vy = 0;
  st.holdUntil = 0;
  st.sleeping = false;
  st.sleepAt = Date.now() + PIXEL_NAP_MS;
  st.y = Math.max(wa.y - H, groundY - clampNum(Number(dy) || 280, 20, 1200));
  st.x = clampNum(st.x, wa.x, wa.x + wa.width - W);
  movePixelWin(pet, st.x, st.y);
  st.mode = 'fall';
  petSend(pet, 'pixel-fall');
  pixelNotifyWalk(pet);
});

// test hook: place/update/remove a synthetic "open window" surface under her
// (used by the self-test so it never has to poke at real desktop windows).
// { on:true, left, top, right, bottom, title }  |  { on:false }
ipcMain.on('moe:pixel-perch-test', (e, arg) => {
  const pet = petOfEvent(e);
  if (!petActive(pet)) return;
  const a = arg && typeof arg === 'object' ? arg : {};
  const st = pet.state;
  if (!a.on) {
    if (st.surface) clearSurface(pet, { gone: true });
    return;
  }
  const rect = {
    fake: true, hwnd: 0,
    left: Number(a.left) || 0, top: Number(a.top) || 0,
    right: Number.isFinite(Number(a.right)) ? Number(a.right) : (Number(a.left) || 0) + 320,
    bottom: Number.isFinite(Number(a.bottom)) ? Number(a.bottom) : (Number(a.top) || 0) + 420,
    title: a.title || 'Test tab', cls: 'MockTab',
  };
  st.dropToken++;
  if (st.surface && st.surface.fake) {
    applySurfaceRect(pet, rect);
  } else {
    attachSurface(pet, rect);
  }
});

ipcMain.on('moe:set-top', (_e, on) => {
  winState.alwaysOnTop = !!on;
  if (win && !win.isDestroyed()) win.setAlwaysOnTop(winState.alwaysOnTop, 'floating');
  if (buddyPet && buddyPet.win && !buddyPet.win.isDestroyed()) {
    try { buddyPet.win.setAlwaysOnTop(winState.alwaysOnTop, 'floating'); } catch (e) { /* ignore */ }
  }
  if (shelfWin && !shelfWin.isDestroyed()) {
    try { shelfWin.setAlwaysOnTop(winState.alwaysOnTop, 'floating'); } catch (e) { /* ignore */ }
  }
  saveWinState();
  refreshTray();
});

ipcMain.on('moe:hide', () => {
  if (win && !win.isDestroyed()) { win.hide(); saveWinState(); refreshTray(); }
});

ipcMain.on('moe:quit', () => quitApp());

ipcMain.on('moe:drag-start', (e, shiftX, shiftY) => {
  const pet = petOfEvent(e);
  if (!pet || !pet.win || pet.win.isDestroyed()) return;
  const isPixel = pet.buddy || winState.pixel;
  if (isPixel && pet.state.chatOpen) return;
  const w = pet.win;
  const st = pet.state;
  const p = screen.getCursorScreenPoint();
  const b = w.getBounds();
  // shiftX / shiftY: the renderer redrew the grabbed part at a new spot in the
  // canvas after a pose change (grabbing her tail flips her upside down and
  // redraws the tail centred at the top), so move the window by that offset to
  // keep the grabbed part (her tail) exactly under the cursor while dragging
  const sx = Number.isFinite(shiftX) ? shiftX : 0;
  const sy = Number.isFinite(shiftY) ? shiftY : 0;
  drag = { dx: p.x - b.x - sx, dy: p.y - b.y - sy, pet };
  if (isPixel) {
    // picked up from a window? let go of that surface while she is carried
    if (st.surface) clearSurface(pet, { noFall: true });
    st.dropToken++;
    st.mode = 'drag'; st.walking = false; st.walkGoal = ''; st.vy = 0;
    st.x = b.x; st.y = b.y;
    pixelTouch(pet);
    pixelNotifyWalk(pet);
    notifyJealousPickup(pet);
    ensureWindowHelper();   // start warming the probe while she is being carried
  }
  if (!pet.buddy) winState.positions[modeKey()] = { x: b.x, y: b.y };
});

ipcMain.on('moe:drag-move', (e) => {
  if (!drag || !drag.pet || !drag.pet.win || drag.pet.win.isDestroyed()) return;
  const pet = drag.pet;
  const w = pet.win;
  const st = pet.state;
  const p = screen.getCursorScreenPoint();
  const nx = Math.round(p.x - drag.dx), ny = Math.round(p.y - drag.dy);
  if (pet.buddy || winState.pixel) {
    movePixelWin(pet, nx, ny);
    st.x = nx; st.y = ny;
  } else {
    // full rect (not setPosition) so the window can't creep larger while dragged
    const sz = winState.compact ? SIZES.compact : SIZES.normal;
    w.setBounds({ x: nx, y: ny, width: sz.width, height: sz.height });
  }
  if (!pet.buddy) winState.positions[modeKey()] = { x: nx, y: ny };
});

ipcMain.on('moe:drag-end', () => {
  const pet = drag && drag.pet;
  drag = null;
  if (!pet || !pet.win || pet.win.isDestroyed()) return;
  if ((pet.buddy || winState.pixel) && petActive(pet)) {
    const b = pet.win.getBounds();
    const st = pet.state;
    st.x = b.x; st.y = b.y; st.vy = 0;
    movePixelWin(pet, st.x, st.y);
    st.walking = false;
    st.walkGoal = '';
    const token = ++st.dropToken;
    if (winHelperReadyFlag) {
      // dropped over an open window (a browser tab / title bar)? Set her down
      // on its top edge; otherwise gravity pulls her to the desktop ground.
      st.mode = 'drag';   // hold her in place for the few ms the probe takes
      findWindowAtCursor().then((hit) => {
        if (!petActive(pet) || st.dropToken !== token || st.mode !== 'drag' || st.chatOpen) return;
        if (hit) attachSurface(pet, hit);
        else startPixelFall(pet);
      });
    } else {
      startPixelFall(pet);
    }
  }
  if (!pet.buddy) saveWinState();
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
// v1.22.0: "open notepad" / "open C:\path\file" from chat — resolves and
// opens a local app, file or folder (simulated during --smoke)
ipcMain.handle('moe:open-target', (_e, req) => openLocalTarget(req));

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

    // --- feed her plankton: the new full-panel button and a chat phrase both work
    await sleep(650);
    steps.push({
      step: 'plankton',
      info: await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const S = window.Moe.state;
        const btns = Array.from(document.querySelectorAll('.action-btn'));
        const btn = document.querySelector('[data-act="plankton"]');
        const grid = document.querySelector('.action-grid');
        const gr = grid ? grid.getBoundingClientRect() : { left: 0, right: 0, top: 0, bottom: 0 };
        const rects = btns.map((b) => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), inGrid: r.left >= gr.left - 1.5 && r.right <= gr.right + 1.5 && r.top >= gr.top - 1.5 && r.bottom <= gr.bottom + 1.5 }; });
        const before = { fed: S.fed, bond: S.bond, msgs: S.messages.length };
        if (btn) btn.click();
        await wait(280);
        const afterClick = { fed: S.fed, bond: S.bond, msgs: S.messages.length };
        const last = S.messages[S.messages.length - 1] || {};
        const speechText = document.querySelector('#speech').textContent;
        const particles = document.querySelectorAll('.fx-layer .particle').length;
        const stored = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}');
        await wait(450);
        const inp = document.querySelector('#chatInput');
        inp.value = 'have some plankton';
        document.querySelector('#composer').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
        await wait(420);
        const last2 = S.messages[S.messages.length - 1] || {};
        return {
          btnCount: btns.length, btnLabel: btn ? btn.textContent.trim() : '',
          layoutOk: rects.length === 7 && rects.every((r) => r.w >= 60 && r.h >= 34 && r.inGrid),
          before, afterClick, fedUp: afterClick.fed > before.fed, bondUp: afterClick.bond > before.bond,
          msgsUp: afterClick.msgs > before.msgs,
          lineOk: last.who === 'moe' && /(plankton|sea snacks|whale food|tiny|nom)/i.test(last.text || ''),
          speechMatches: speechText === last.text, particles: particles > 0, storedFed: stored.fed,
          chatFed: S.fed > afterClick.fed, chatLineOk: last2.who === 'moe' && /(plankton|sea snacks|whale food|tiny|nom)/i.test(last2.text || ''),
        };
      })()`),
    });

    // --- chat round trip
    await sleep(900);
    await js(`(() => { const i = document.querySelector('#chatInput'); i.value = 'my name is Tester'; document.querySelector('#composer').dispatchEvent(new Event('submit', {cancelable:true, bubbles:true})); return true; })()`);
    await sleep(1500);
    steps.push({
      step: 'chat',
      info: await js(`(() => { const S = window.Moe.state; return { name: S.name, last: S.messages[S.messages.length - 1], speech: document.querySelector('#speech').textContent }; })()`),
    });

    // --- ask her to open an app / file / folder (v1.22.0): natural-language
    //     parser, main resolver + bridge, and chat round trip. --smoke never
    //     launches real windows — openLocalTarget records simulated results.
    const openInfo = {};
    openInfo.parse = await js(`(() => {
      const p = window.Moe.openIntent;
      return {
        plain: p('open notepad'),
        polite: p('Moe, can you please open my downloads folder?'),
        launch: p('launch the calculator app'),
        path: p('open file C:/Windows/win.ini'),
        quoted: p('open "C:/My Files/notes.txt"'),
        notOpen: p('open up about your feelings'),
        focus: p('start a focus session'),
        casual: p('hello there'),
        regular: p('what time is it?'),
      };
    })()`);
    const openTestFile = path.join(ROOT, 'package.json');
    openInfo.bridge = await js(`(async () => {
      const app = await window.desktop.openTarget({ query: 'notepad' });
      const calc = await window.desktop.openTarget({ query: 'the calculator app' });
      const claude = await window.desktop.openTarget({ query: 'claude' });
      const spotify = await window.desktop.openTarget({ query: 'spotify' });
      const paint = await window.desktop.openTarget({ query: 'Paint' });
      const settings = await window.desktop.openTarget({ query: 'settings' });
      const terminal = await window.desktop.openTarget({ query: 'the terminal app' });
      const file = await window.desktop.openTarget({ query: ${JSON.stringify(openTestFile)} });
      const fileWord = await window.desktop.openTarget({ query: 'file ' + ${JSON.stringify(openTestFile)} });
      const folder = await window.desktop.openTarget({ query: 'my downloads folder' });
      const unknown = await window.desktop.openTarget({ query: 'zzzz-not-a-real-app-or-file-xyz' });
      return { app, calc, claude, spotify, paint, settings, terminal, file, fileWord, folder, unknown };
    })()`);
    openInfo.parseUp = await js(`(() => { const p = window.Moe.openIntent; return { up: p('open up claude'), want: p('I want you to open Claude'), notUp: p('open up about your feelings') }; })()`);
    await js(`window.Moe.sendUserText('open claude'); true`);
    await sleep(1400);
    openInfo.chatClaude = await js(`(() => {
      const S = window.Moe.state;
      const last = S.messages[S.messages.length - 1] || {};
      return { who: last.who, text: last.text || '', speech: document.querySelector('#speech').textContent, ok: /Opening Claude|launching Claude|Claude is opening/i.test(last.text || '') };
    })()`);
    await js(`window.Moe.sendUserText('open notepad'); true`);
    await sleep(1100);
    openInfo.chatOpen = await js(`(() => {
      const S = window.Moe.state;
      const last = S.messages[S.messages.length - 1] || {};
      return {
        who: last.who, text: last.text || '', speech: document.querySelector('#speech').textContent,
        ok: /Opening Notepad|launching Notepad|Notepad is opening/i.test(last.text || ''),
      };
    })()`);
    await js(`window.Moe.sendUserText('open ' + ${JSON.stringify(openTestFile)}); true`);
    await sleep(1100);
    openInfo.chatFile = await js(`(() => {
      const S = window.Moe.state;
      const last = S.messages[S.messages.length - 1] || {};
      return { who: last.who, text: last.text || '', ok: /package\\.json/i.test(last.text || '') };
    })()`);
    await js(`window.Moe.sendUserText('open zzzz-not-a-real-app-or-file-xyz'); true`);
    await sleep(1300);
    openInfo.chatFail = await js(`(() => {
      const S = window.Moe.state;
      const last = S.messages[S.messages.length - 1] || {};
      return { who: last.who, text: last.text || '', ok: /couldn't find/i.test(last.text || '') };
    })()`);
    openInfo.history = openHistory.slice();
    const folderApps = appsFolderEntries();
    openInfo.appsFolder = {
      count: folderApps.length,
      hasClaude: folderApps.some((a) => a.name.toLowerCase() === 'claude'),
      hasSpotify: folderApps.some((a) => a.name.toLowerCase() === 'spotify'),
      hasPaint: folderApps.some((a) => a.name.toLowerCase() === 'paint'),
    };
    steps.push({ step: 'open', info: openInfo });

    // --- personality menu: pick another "dere" in Settings and check her voice changes
    const personaOpen = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelector('#btnSettings').click();
      await wait(160);
      const modal = document.querySelector('#settingsModal');
      const grid = document.querySelector('#setPersona');
      const btns = grid ? Array.from(grid.querySelectorAll('button[data-v]')) : [];
      const act = grid ? grid.querySelector('button.active') : null;
      const gr = grid ? grid.getBoundingClientRect() : null;
      const cards = btns.map((b) => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), inGrid: r.left >= gr.left - 1.5 && r.right <= gr.right + 1.5 }; });
      const S = window.Moe.state;
      const stored = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}');
      const sm = stored.personalities || {};
      const pm = S.personalities || {};
      return {
        modalOpen: !!modal && !modal.hidden,
        opts: btns.map((b) => b.dataset.v),
        labels: btns.map((b) => { const s = b.querySelector('strong'); return s ? s.textContent : ''; }),
        defaultActive: act ? act.dataset.v : '',
        exposed: (window.Moe.personalities || []).map((p) => p.id),
        defaults: {
          current: window.Moe.getPersonality(), moe: pm.moe, claude: pm.claude, gemini: pm.gemini,
          storedMoe: sm.moe, storedClaude: sm.claude, storedGemini: sm.gemini,
          hint: (document.querySelector('#personaHint') || {}).textContent || '',
        },
        cards,
        gridOk: cards.length === 6 && cards.every((c) => c.w >= 100 && c.h >= 44 && c.inGrid),
      };
    })()`);
    const personaPick = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const grid = document.querySelector('#setPersona');
      const S = window.Moe.state;
      const tsBtn = grid.querySelector('button[data-v="tsundere"]');
      if (tsBtn) tsBtn.click();
      await wait(280);
      const stored = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}');
      const act = grid.querySelector('button.active');
      const switchLine = S.messages[S.messages.length - 1];
      const tsPack = window.Moe.personalityPackage('tsundere');
      const pressed = tsBtn ? tsBtn.getAttribute('aria-pressed') : '';
      return {
        clicked: !!tsBtn, activeTs: act ? act.dataset.v : '', storedTs: stored.personality, pressed,
        switchOk: switchLine.who === 'moe' && !!tsPack && tsPack.switch.includes(switchLine.text),
      };
    })()`);
    await capture('11-personality.png');
    const persona = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const S = window.Moe.state;
      const packCheck = {};
      for (const id of ['tsundere', 'kuudere', 'dandere', 'himedere', 'yandere']) {
        const pk = window.Moe.personalityPackage(id);
        const need = ['greet', 'pat', 'idle', 'pixelIdle', 'switch'];
        packCheck[id] = !!pk && need.every((k) => Array.isArray(pk[k]) && pk[k].length > 0);
      }
      document.querySelector('#btnSettingsDone').click();
      await wait(140);
      const chatIn = document.querySelector('#chatInput');
      chatIn.value = 'hello';
      document.querySelector('#composer').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      await wait(1500);
      const tsLast = S.messages[S.messages.length - 1];
      const tsPack = window.Moe.personalityPackage('tsundere');
      const tsReplyOk = tsLast.who === 'moe' && tsPack.greet.some((l) => l.replace('{name}', S.name) === tsLast.text);
      const tsText = tsLast.text;
      const tsPrompt = window.Moe.aiPrompt();
      // let the greeting's happy flash settle, then check each personality's
      // resting facial expression (eyes / mouth / blush / brows)
      await wait(1200);
      const tsFace = window.Moe.faceState();
      const faces = { tsundere: tsFace.data };
      for (const id of ['kuudere', 'dandere', 'himedere', 'yandere']) {
        window.Moe.setPersonality(id);
        faces[id] = window.Moe.faceState().data;
      }
      window.Moe.setPersonality('deredere');
      const dereFace = window.Moe.faceState().data;
      window.Moe.setPersonality('kuudere');
      await wait(80);
      const kuFace = window.Moe.faceState().data;
      const kuPrompt = window.Moe.aiPrompt();
      document.querySelector('[data-act="pat"]').click();
      await wait(360);
      const kuLast = S.messages[S.messages.length - 1];
      const kuPack = window.Moe.personalityPackage('kuudere');
      const kuPatOk = kuLast.who === 'moe' && kuPack.pat.includes(kuLast.text);
      const kuState = window.Moe.getPersonality();
      const kuText = kuLast.text;
      const kuPatFace = window.Moe.faceState();
      // personality-specific facial reactions to interactions (boop / pat)
      const fireAct = async (id, act) => {
        S.cooldowns = {};
        window.Moe.setPersonality(id);
        document.querySelector('[data-act="' + act + '"]').click();
        await wait(140);
        return window.Moe.faceState();
      };
      const tsBoopFace = await fireAct('tsundere', 'boop');
      const tsPatFace = await fireAct('tsundere', 'pat');
      const dandereBoopFace = await fireAct('dandere', 'boop');
      const himedereBoopFace = await fireAct('himedere', 'boop');
      const yandereBoopFace = await fireAct('yandere', 'boop');
      // let the last reaction flash settle so deredere rests normally
      await wait(1400);
      window.Moe.setPersonality('deredere');
      await wait(80);
      const backId = window.Moe.getPersonality();
      const backPrompt = window.Moe.aiPrompt();
      const stored = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}');
      return {
        packCheck, tsReplyOk, tsText, tsFaceState: tsFace.state, faces, dereFace, kuFace,
        tsPromptTsundere: /tsundere/i.test(tsPrompt) && /baka/i.test(tsPrompt),
        kuState, kuPatOk, kuText, kuPatFace,
        tsBoopFace, tsPatFace, dandereBoopFace, himedereBoopFace, yandereBoopFace,
        kuPromptKuudere: /kuudere/i.test(kuPrompt) && !/tsundere/i.test(kuPrompt),
        backId, backPromptDeredere: /sweet, playful/i.test(backPrompt), storedBack: stored.personality,
      };
    })()`);
    steps.push({ step: 'personality', info: Object.assign({}, personaOpen, personaPick, persona) });

    // --- outfit menu: dress Moe in her cozy winter, summer and magical girl outfits
    const outfitOpen = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelector('#btnSettings').click();
      await wait(160);
      const grid = document.querySelector('#setOutfit');
      const btns = grid ? Array.from(grid.querySelectorAll('button[data-v]')) : [];
      const act = grid ? grid.querySelector('button.active') : null;
      const gr = grid ? grid.getBoundingClientRect() : null;
      const cards = btns.map((b) => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), inGrid: r.left >= gr.left - 1.5 && r.right <= gr.right + 1.5 }; });
      return {
        modalOpen: !!document.querySelector('#settingsModal') && !document.querySelector('#settingsModal').hidden,
        opts: btns.map((b) => b.dataset.v),
        defaultActive: act ? act.dataset.v : '',
        exposed: (window.Moe.outfits || []).map((o) => o.id),
        cards,
        gridOk: cards.length === 4 && cards.every((c) => c.w >= 100 && c.h >= 44 && c.inGrid),
      };
    })()`);
    const outfitVis = `(function (id) {
      const cs = (sel) => { const n = document.querySelector(sel); return n ? getComputedStyle(n).display : 'missing'; };
      const S2 = window.Moe.state;
      const stored = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}');
      const lines = window.Moe.outfitLines(id) || [];
      const last = S2.messages[S2.messages.length - 1] || {};
      const act = document.querySelector('#setOutfit button.active');
      const pr = window.Moe.aiPrompt();
      const word = id === 'maid' ? 'maid dress' : id === 'winter' ? 'pompom beanie' : id === 'summer' ? 'straw sun hat' : 'star wand';
      return {
        id: window.Moe.getOutfit(), stored: stored.outfit,
        dataOutfit: document.querySelector('#char').dataset.outfit,
        active: act ? act.dataset.v : '',
        maidHidden: cs('#headband') === 'none' && cs('#maidBody') === 'none' && cs('#chestBow') === 'none',
        ahogeShown: cs('#ahoge') !== 'none',
        hatShown: { maid: cs('#headband') !== 'none', winter: cs('#hatWinter') !== 'none', summer: cs('#hatSummer') !== 'none', magic: cs('#tiaraMagic') !== 'none' },
        bodyShown: { winter: cs('#outfitWinterBody') !== 'none', summer: cs('#outfitSummerBody') !== 'none', magic: cs('#outfitMagicBody') !== 'none' && cs('#outfitMagicBack') !== 'none' },
        lineOk: !!last && last.who === 'moe' && lines.includes(last.text),
        promptHasOutfit: /Current outfit:/i.test(pr) && pr.toLowerCase().indexOf(word) >= 0,
      };
    })`;
    const outfitPick = async (id, file) => {
      const info = await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        document.querySelector('#btnSettings').click();
        await wait(160);
        const b = document.querySelector('#setOutfit button[data-v="${id}"]');
        if (b) b.click();
        await wait(320);
        const info = ${outfitVis}('${id}');
        document.querySelector('#btnSettingsDone').click();
        await wait(200);
        return info;
      })()`);
      await capture(file);
      return info;
    };
    const outfitWinter = await outfitPick('winter', '12-outfit-winter.png');
    const outfitSummer = await outfitPick('summer', '13-outfit-summer.png');
    const outfitMagic = await outfitPick('magic', '14-outfit-magic.png');
    const outfitRestore = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelector('#btnSettings').click();
      await wait(160);
      const b = document.querySelector('#setOutfit button[data-v="maid"]');
      if (b) b.click();
      await wait(300);
      const info = ${outfitVis}('maid');
      document.querySelector('#btnSettingsDone').click();
      await wait(160);
      return Object.assign(info, {
        restoredHeadband: getComputedStyle(document.querySelector('#headband')).display !== 'none',
        restoredHatsHidden: getComputedStyle(document.querySelector('#hatWinter')).display === 'none' && getComputedStyle(document.querySelector('#hatSummer')).display === 'none' && getComputedStyle(document.querySelector('#tiaraMagic')).display === 'none',
        restoredBody: getComputedStyle(document.querySelector('#maidBody')).display !== 'none' && getComputedStyle(document.querySelector('#outfitWinterBody')).display === 'none',
      });
    })()`);
    steps.push({ step: 'outfits', info: Object.assign({}, outfitOpen, { winter: outfitWinter, summer: outfitSummer, magic: outfitMagic, restore: outfitRestore }) });

    // --- companion switch: add Claude (orange-haired book lover) alongside Moe.
    //     The Companion cards switch the vector character, labels, chat voice,
    //     AI prompt and signature outfit instantly; switching back restores Moe.
    const charOpen = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cs = (sel) => { const n = document.querySelector(sel); return n ? getComputedStyle(n).display : 'missing'; };
      document.querySelector('#btnSettings').click();
      await wait(180);
      const grid = document.querySelector('#setChar');
      const btns = grid ? Array.from(grid.querySelectorAll('button[data-v]')) : [];
      const act = grid ? grid.querySelector('button.active') : null;
      const gr = grid ? grid.getBoundingClientRect() : null;
      const cards = btns.map((b) => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), inGrid: r.left >= gr.left - 1.5 && r.right <= gr.right + 1.5 }; });
      const res = {
        modalOpen: !!document.querySelector('#settingsModal') && !document.querySelector('#settingsModal').hidden,
        opts: btns.map((b) => b.dataset.v),
        defaultActive: act ? act.dataset.v : '',
        exposed: (window.Moe.characters || []).map((c) => c.id),
        cards,
        gridOk: cards.length === 3 && cards.every((c) => c.w >= 140 && c.h >= 54 && c.inGrid),
      };
      const claudeBtn = grid.querySelector('button[data-v="claude"]');
      claudeBtn.click();
      await wait(460);
      const S = window.Moe.state;
      const stored = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}');
      const last = S.messages[S.messages.length - 1] || {};
      const prompt = window.Moe.aiPrompt();
      const iris = document.querySelector('.eyes .iris ellipse');
      res.claude = {
        id: window.Moe.getCharacter(), stored: stored.character, dataChar: document.querySelector('#char').dataset.character,
        brand: document.querySelector('#brandName').textContent, title: document.title,
        defaultPersonality: S.personality, personaActive: (document.querySelector('#setPersona button.active') || {}).dataset.v,
        personaMap: S.personalities && S.personalities.claude, storedPersonality: stored.personality,
        storedPersona: stored.personalities && stored.personalities.claude,
        personaHint: (document.querySelector('#personaHint') || {}).textContent || '',
        active: (document.querySelector('#setChar button.active') || {}).dataset.v,
        button: claudeBtn.getAttribute('aria-pressed'),
        hairBackShown: cs('#claudeHairBack') !== 'none', hairFrontShown: cs('#claudeHairFront') !== 'none', bodyShown: cs('#claudeBody') !== 'none',
        moeHidden: cs('#hairBack') === 'none' && cs('#bodyG') === 'none' && cs('#hairFront') === 'none' && cs('#tailWrap') === 'none' && cs('#ahoge') === 'none' && cs('#earL') === 'none',
        outfitHidden: document.querySelector('#setOutfit').hidden && document.querySelector('#outfitIntro').hidden && !document.querySelector('#claudeOutfitNote').hidden,
        faceStroke: getComputedStyle(document.querySelector('#faceBase')).stroke,
        irisFill: getComputedStyle(iris).fill,
        chatPlaceholder: document.querySelector('#chatInput').placeholder,
        pixelPlaceholder: document.querySelector('#pixelChatInput').placeholder,
        pixelTitle: document.querySelector('#pixelChatTitle').textContent,
        chipHi: document.querySelector('#chipHi').textContent,
        lastWho: last.who, lastText: last.text,
        lineOk: last.who === 'moe' && (window.Moe.claudeLines.charSwitch || []).includes(last.text),
        promptOk: /You are Claude/.test(prompt) && /orange/i.test(prompt) && /book/i.test(prompt) && /Current outfit: signature Claude outfit/.test(prompt),
        promptHeadpat: /headpat/i.test(prompt),
        promptNoPlankton: !/plankton/i.test(prompt),
        planktonBtnHidden: getComputedStyle(document.querySelector('[data-act="plankton"]')).display === 'none',
        actionLabels: Array.from(document.querySelectorAll('.action-btn')).filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.textContent.trim()),
      };
      // the legacy deredere checks below exercise Claude's classic sweet lines;
      // her own default (yandere) was captured just above first
      window.Moe.setPersonality('deredere');
      await wait(100);
      document.querySelector('[data-act="pat"]').click();
      await wait(420);
      const patLast = S.messages[S.messages.length - 1] || {};
      res.claude.patLineOk = patLast.who === 'moe' && (window.Moe.claudeLines.pat || []).includes(patLast.text);
      window.Moe.setPersonality('tsundere');
      await wait(100);
      const tsPrompt = window.Moe.aiPrompt();
      res.claude.tsPrompt = /tsundere/i.test(tsPrompt) && /Claude/.test(tsPrompt) && !/\\bMoe\\b/.test(tsPrompt);
      window.Moe.setPersonality('deredere');
      await wait(100);
      document.querySelector('#btnSettingsDone').click();
      await wait(240);
      // hard look right: face/front hair and back hair/crown turn as one head
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: window.innerWidth - 5, clientY: 120, bubbles: true }));
      const headTf = document.querySelector('#head').style.transform;
      const backTf = document.querySelector('#claudeHairBack').style.transform;
      res.claude.headTrack = {
        headTf, backTf,
        same: !!headTf && headTf === backTf,
        turned: /rotate\\(3\\.2deg\\)/.test(headTf),
        swayOnInner: /hair-sway/.test(getComputedStyle(document.querySelector('#claudeHairBack > .claude-hair-sway')).animationName),
        outerAnim: getComputedStyle(document.querySelector('#claudeHairBack')).animationName,
      };
      // left-click her head in panel/compact mode: head leans toward the cursor, happy eyes + hearts, headpat line
      const face = document.querySelector('#faceBase').getBoundingClientRect();
      const hx = face.left + face.width * 0.35, hy = face.top + face.height * 0.12;
      const host = document.querySelector('#stage-host');
      const mkp = (type) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 31, pointerType: 'mouse', clientX: hx, clientY: hy, screenX: hx, screenY: hy });
      const fed0 = S.fed, bond0 = S.bond;
      host.dispatchEvent(mkp('pointerdown'));
      host.dispatchEvent(mkp('pointerup'));
      await wait(330);
      const hpLast = S.messages[S.messages.length - 1] || {};
      const patX = parseFloat(document.querySelector('#char').style.getPropertyValue('--pat-x') || '0');
      const patY = parseFloat(document.querySelector('#char').style.getPropertyValue('--pat-y') || '0');
      res.claude.headClick = {
        active: window.Moe.headpatState().active,
        flag: document.querySelector('#char').dataset.headpat === 'on',
        patX, patY,
        leanTowardCursor: patX < -1 && patY < -1,
        // lean stays mostly rotational around the neck pivot: tiny translation
        // keeps her chin tucked into the collar (no stretched neck)
        translationBounded: Math.abs(patX) <= 10.1 && Math.abs(patY) <= 4.1,
        lineOk: hpLast.who === 'moe' && (window.Moe.claudeLines.headpat || []).includes(hpLast.text),
        bondUp: S.bond > bond0,
        fedSame: S.fed === fed0,
        planktonHidden: getComputedStyle(document.querySelector('[data-act="plankton"]')).display === 'none',
        // her long back hair leans together with #head during a headpat so it
        // never looks detached (the high-collar backing keeps the neck closed)
        headPatTf: getComputedStyle(document.querySelector('#head')).transform,
        backPatTf: getComputedStyle(document.querySelector('#claudeHairBack')).transform,
        backStaysWithHead: getComputedStyle(document.querySelector('#head')).transform === getComputedStyle(document.querySelector('#claudeHairBack')).transform,
      };
      await wait(360);
      // "plankton" in chat no longer feeds Claude: she declines with a headpat line instead
      const fed1 = S.fed, bond1 = S.bond;
      window.Moe.sendUserText('plankton');
      await wait(260);
      const noLast = S.messages[S.messages.length - 1] || {};
      res.claude.noPlankton = {
        lineOk: noLast.who === 'moe' && (window.Moe.claudeLines.noPlankton || []).includes(noLast.text),
        fedSame: S.fed === fed1,
        bondUp: S.bond === bond1 + 1,
        lastText: noLast.text,
      };
      await wait(120);
      const bond2 = S.bond;
      window.Moe.sendUserText('headpat');
      await wait(300);
      const chLast = S.messages[S.messages.length - 1] || {};
      res.claude.chatHeadpat = {
        active: window.Moe.headpatState().active,
        lineOk: chLast.who === 'moe' && (window.Moe.claudeLines.headpat || []).includes(chLast.text),
        bondUp: S.bond > bond2,
      };
      await wait(160);
      return res;
    })()`);
    await capture('17-character-claude.png');
    // --- Gemini: third companion with her own vector look, voice pack, AI
    //     persona, signature outfit note, head-track and leaning headpat.
    const charGemini = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cs = (sel) => { const n = document.querySelector(sel); return n ? getComputedStyle(n).display : 'missing'; };
      document.querySelector('#btnSettings').click();
      await wait(180);
      const gemBtn = document.querySelector('#setChar button[data-v="gemini"]');
      gemBtn.click();
      await wait(460);
      const S = window.Moe.state;
      const stored = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}');
      const last = S.messages[S.messages.length - 1] || {};
      const prompt = window.Moe.aiPrompt();
      const iris = document.querySelector('.eyes .iris ellipse');
      const res = {
        id: window.Moe.getCharacter(), stored: stored.character, dataChar: document.querySelector('#char').dataset.character,
        brand: document.querySelector('#brandName').textContent, title: document.title,
        defaultPersonality: S.personality, personaActive: (document.querySelector('#setPersona button.active') || {}).dataset.v,
        personaMap: S.personalities && S.personalities.gemini, storedPersonality: stored.personality,
        storedPersona: stored.personalities && stored.personalities.gemini,
        personaHint: (document.querySelector('#personaHint') || {}).textContent || '',
        active: (document.querySelector('#setChar button.active') || {}).dataset.v,
        button: gemBtn.getAttribute('aria-pressed'),
        hairBackShown: cs('#geminiHairBack') !== 'none', hairFrontShown: cs('#geminiHairFront') !== 'none', bodyShown: cs('#geminiBody') !== 'none',
        glassesShown: cs('#geminiGlasses') !== 'none', starClipShown: cs('#geminiStarClip') !== 'none',
        moeHidden: cs('#hairBack') === 'none' && cs('#bodyG') === 'none' && cs('#hairFront') === 'none' && cs('#tailWrap') === 'none' && cs('#ahoge') === 'none' && cs('#earL') === 'none',
        claudeHidden: cs('#claudeBody') === 'none' && cs('#claudeHairBack') === 'none' && cs('#claudeHairFront') === 'none',
        outfitHidden: document.querySelector('#setOutfit').hidden && document.querySelector('#outfitIntro').hidden && !document.querySelector('#claudeOutfitNote').hidden,
        outfitNote: document.querySelector('#outfitNoteText').textContent,
        faceStroke: getComputedStyle(document.querySelector('#faceBase')).stroke,
        irisFill: getComputedStyle(iris).fill,
        chatPlaceholder: document.querySelector('#chatInput').placeholder,
        pixelPlaceholder: document.querySelector('#pixelChatInput').placeholder,
        pixelTitle: document.querySelector('#pixelChatTitle').textContent,
        chipHi: document.querySelector('#chipHi').textContent,
        lastWho: last.who, lastText: last.text,
        lineOk: last.who === 'moe' && (window.Moe.geminiLines.charSwitch || []).includes(last.text),
        promptOk: /You are Gemini/.test(prompt) && /silver/i.test(prompt) && /overall/i.test(prompt) && /glasses/i.test(prompt) && /Current outfit: signature Gemini outfit/.test(prompt),
        promptHeadpat: /headpat/i.test(prompt),
        promptNoPlankton: !/plankton/i.test(prompt),
        planktonBtnHidden: getComputedStyle(document.querySelector('[data-act="plankton"]')).display === 'none',
        actionLabels: Array.from(document.querySelectorAll('.action-btn')).filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.textContent.trim()),
      };
      // capture Gemini's dandere default above, then use deredere for the
      // legacy Gemini voice/headpat lines below
      window.Moe.setPersonality('deredere');
      await wait(100);
      document.querySelector('[data-act="pat"]').click();
      await wait(420);
      const patLast = S.messages[S.messages.length - 1] || {};
      res.patLineOk = patLast.who === 'moe' && (window.Moe.geminiLines.pat || []).includes(patLast.text);
      window.Moe.setPersonality('tsundere');
      await wait(100);
      const tsPrompt = window.Moe.aiPrompt();
      res.tsPrompt = /tsundere/i.test(tsPrompt) && /Gemini/.test(tsPrompt) && !/\\bMoe\\b/.test(tsPrompt);
      window.Moe.setPersonality('deredere');
      await wait(100);
      document.querySelector('#btnSettingsDone').click();
      await wait(240);
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: window.innerWidth - 5, clientY: 120, bubbles: true }));
      const headTf = document.querySelector('#head').style.transform;
      const backTf = document.querySelector('#geminiHairBack').style.transform;
      res.headTrack = {
        headTf, backTf,
        same: !!headTf && headTf === backTf,
        turned: /rotate\\(3\\.2deg\\)/.test(headTf),
        swayOnInner: /hair-sway/.test(getComputedStyle(document.querySelector('#geminiHairBack > .gemini-hair-sway')).animationName),
        outerAnim: getComputedStyle(document.querySelector('#geminiHairBack')).animationName,
      };
      const face = document.querySelector('#faceBase').getBoundingClientRect();
      const hx = face.left + face.width * 0.35, hy = face.top + face.height * 0.12;
      const host = document.querySelector('#stage-host');
      const mkp = (type) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 32, pointerType: 'mouse', clientX: hx, clientY: hy, screenX: hx, screenY: hy });
      const fed0 = S.fed, bond0 = S.bond;
      host.dispatchEvent(mkp('pointerdown'));
      host.dispatchEvent(mkp('pointerup'));
      await wait(330);
      const hpLast = S.messages[S.messages.length - 1] || {};
      const patX = parseFloat(document.querySelector('#char').style.getPropertyValue('--pat-x') || '0');
      const patY = parseFloat(document.querySelector('#char').style.getPropertyValue('--pat-y') || '0');
      res.headClick = {
        active: window.Moe.headpatState().active,
        flag: document.querySelector('#char').dataset.headpat === 'on',
        patX, patY,
        leanTowardCursor: patX < -1 && patY < -1,
        translationBounded: Math.abs(patX) <= 10.1 && Math.abs(patY) <= 4.1,
        lineOk: hpLast.who === 'moe' && (window.Moe.geminiLines.headpat || []).includes(hpLast.text),
        bondUp: S.bond > bond0,
        fedSame: S.fed === fed0,
        planktonHidden: getComputedStyle(document.querySelector('[data-act="plankton"]')).display === 'none',
        headPatTf: getComputedStyle(document.querySelector('#head')).transform,
        backPatTf: getComputedStyle(document.querySelector('#geminiHairBack')).transform,
        backStaysWithHead: getComputedStyle(document.querySelector('#head')).transform === getComputedStyle(document.querySelector('#geminiHairBack')).transform,
      };
      await wait(360);
      const fed1 = S.fed, bond1 = S.bond;
      window.Moe.sendUserText('plankton');
      await wait(260);
      const noLast = S.messages[S.messages.length - 1] || {};
      res.noPlankton = {
        lineOk: noLast.who === 'moe' && (window.Moe.geminiLines.noPlankton || []).includes(noLast.text),
        fedSame: S.fed === fed1,
        bondUp: S.bond === bond1 + 1,
        lastText: noLast.text,
      };
      await wait(120);
      const bond2 = S.bond;
      window.Moe.sendUserText('headpat');
      await wait(300);
      const chLast = S.messages[S.messages.length - 1] || {};
      res.chatHeadpat = {
        active: window.Moe.headpatState().active,
        lineOk: chLast.who === 'moe' && (window.Moe.geminiLines.headpat || []).includes(chLast.text),
        bondUp: S.bond > bond2,
      };
      await wait(160);
      return res;
    })()`);
    await capture('17b-character-gemini.png');
    const charBack = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelector('#btnSettings').click();
      await wait(180);
      document.querySelector('#setChar button[data-v="moe"]').click();
      await wait(440);
      const stored = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}');
      const last = (window.Moe.state.messages.slice(-1)[0] || {}).text || '';
      const res = {
        id: window.Moe.getCharacter(), stored: stored.character, dataChar: document.querySelector('#char').dataset.character,
        brand: document.querySelector('#brandName').textContent, title: document.title,
        moeShown: getComputedStyle(document.querySelector('#hairBack')).display !== 'none' && getComputedStyle(document.querySelector('#bodyG')).display !== 'none' && getComputedStyle(document.querySelector('#tailWrap')).display !== 'none',
        claudeHidden: getComputedStyle(document.querySelector('#claudeBody')).display === 'none' && getComputedStyle(document.querySelector('#claudeHairBack')).display === 'none' && getComputedStyle(document.querySelector('#claudeHairFront')).display === 'none',
        geminiHidden: getComputedStyle(document.querySelector('#geminiBody')).display === 'none' && getComputedStyle(document.querySelector('#geminiHairBack')).display === 'none' && getComputedStyle(document.querySelector('#geminiHairFront')).display === 'none',
        outfitShown: !document.querySelector('#setOutfit').hidden && document.querySelector('#claudeOutfitNote').hidden,
        planktonBtnShown: getComputedStyle(document.querySelector('[data-act="plankton"]')).display !== 'none',
        headpatCleared: document.querySelector('#char').dataset.headpat === undefined,
        lastText: last,
        lastLineOk: /Moe is back|miss her|whale/i.test(last) && !/Claude|book|Gemini/i.test(last),
        personality: window.Moe.getPersonality(),
        personaActive: (document.querySelector('#setPersona button.active') || {}).dataset.v,
        storedPersonality: stored.personality,
        storedPersona: stored.personalities && stored.personalities.moe,
      };
      document.querySelector('#btnSettingsDone').click();
      await wait(200);
      return res;
    })()`);
    // per-companion personality memory: switching companions restores the
    // personality each one last had (defaults: Moe deredere / Claude yandere /
    // Gemini dandere; here all three were set to deredere by the voice tests).
    const charPersonas = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const out = {};
      window.Moe.setCharacter('claude'); await wait(120);
      out.claudeRestored = window.Moe.getPersonality();
      window.Moe.setPersonality('tsundere'); await wait(80);
      window.Moe.setCharacter('moe'); await wait(120);
      out.moeRestored = window.Moe.getPersonality();
      window.Moe.setCharacter('gemini'); await wait(120);
      out.geminiRestored = window.Moe.getPersonality();
      window.Moe.setCharacter('claude'); await wait(120);
      out.claudeMemory = window.Moe.getPersonality();
      out.claudeActive = (document.querySelector('#setPersona button.active') || {}).dataset.v;
      const stored = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}');
      out.map = Object.assign({}, stored.personalities || {});
      out.storedPersonality = stored.personality;
      window.Moe.setPersonality('deredere'); await wait(80);
      window.Moe.setCharacter('moe'); await wait(120);
      out.finalPersonality = window.Moe.getPersonality();
      return out;
    })()`);
    steps.push({ step: 'character', info: Object.assign({}, charOpen, { gemini: charGemini, back: charBack, personas: charPersonas }) });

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
      const btnLayout = await js(`(() => {
        const a = document.querySelector('#btnAiTest'), b = document.querySelector('#btnAiModels');
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        const clip = (el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
        return {
          test: { w: Math.round(ra.width), h: Math.round(ra.height), clipped: clip(a) },
          models: { w: Math.round(rb.width), h: Math.round(rb.height), clipped: clip(b) },
          overlap: !(ra.right <= rb.left || rb.right <= ra.left || ra.bottom <= rb.top || rb.bottom <= ra.top),
          gap: Math.round(rb.left - ra.right),
        };
      })()`);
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
      steps.push({ step: 'ai-chat', info: aiInfo, testStatus, btnLayout, cmdInfo, mockHits, customModel, modelsProbe, presets });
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
      info: await js(`(() => {
        const grid = document.querySelector('.action-grid');
        const btns = [...document.querySelectorAll('.action-btn')].filter((b) => getComputedStyle(b).display !== 'none');
        const rects = btns.map((b) => b.getBoundingClientRect());
        const ico = btns.map((b) => { const i = b.querySelector('.ico'); return i ? getComputedStyle(i).fontSize : ''; });
        const overlap = rects.some((r, i) => rects.some((q, j) => j > i && r.left < q.right - 0.5 && q.left < r.right - 0.5 && r.top < q.bottom - 0.5 && q.top < r.bottom - 0.5));
        return {
          compact: document.body.classList.contains('compact'),
          viewport: [window.innerWidth, window.innerHeight],
          panelHidden: getComputedStyle(document.querySelector('.panel-col')).display === 'none',
          scrollH: document.documentElement.scrollHeight,
          dock: {
            count: btns.length,
            display: getComputedStyle(grid).display,
            iconOnly: btns.every((b) => getComputedStyle(b).fontSize === '0px'),
            all40: rects.every((r) => Math.round(r.width) === 40 && Math.round(r.height) === 40),
            icons19: ico.every((f) => f === '19px'),
            overlap,
            gridW: Math.round(grid.getBoundingClientRect().width),
            gridH: Math.round(grid.getBoundingClientRect().height),
            labelsHidden: btns.every((b) => { const s = b.querySelector('span:not(.ico)'); return !s || getComputedStyle(s).fontSize === '0px' || s.getBoundingClientRect().width === 0; }),
          },
        };
      })()`),
      bounds: win.getBounds(),
    });
    await sleep(400);
    await capture('04-compact.png');

    // --- pixel pet mode: a tiny pixel-art Moe who walks along the bottom of the desktop
    await js(`window.Moe.applyPixel(true, {silent:true}); true`);
    await sleep(700);
    const pxInfo = await js(`(() => {
      const c = document.querySelector('#pixelCanvas');
      const r = c ? c.getBoundingClientRect() : null;
      return {
        pixel: document.body.classList.contains('pixel'),
        viewport: [window.innerWidth, window.innerHeight],
        appHidden: getComputedStyle(document.querySelector('#app')).display === 'none',
        canvas: c ? (c.width + 'x' + c.height) : '',
        css: r ? (Math.round(r.width) + 'x' + Math.round(r.height)) : '',
        cssW: r ? r.width : 0,
        cssH: r ? r.height : 0,
        dpr: window.devicePixelRatio,
        scale: window.Moe.pixelState().scale,
        crisp: c ? getComputedStyle(c).imageRendering : '',
        lines: window.Moe.pixelLines.length,
      };
    })()`);
    const pxLaunch = await js(`(() => { const s = window.Moe.pixelState(); return { launchWave: s.launchWave, armUp: s.armUp, waveOff: s.waveOff, character: s.character }; })()`);
    const pxStart = win.getBounds();
    const pxWa = screen.getDisplayMatching(pxStart).workArea;
    const pxGroundY = pxWa.y + pxWa.height - pxStart.height;
    await js(`window.Moe.pixelWalk(1, 150, 140); true`);
    await sleep(420);
    const pxMoving = await js(`(() => window.Moe.pixelState())()`);
    await js(`window.Moe.pixelSay('pixel test line ✨'); true`);
    await sleep(450);
    const pxSay = await js(`(() => {
      const b = document.querySelector('#pixelBubble');
      return { text: b.textContent, shown: b.classList.contains('show'), paused: !window.Moe.pixelState().walking, bubble: window.Moe.pixelState().bubble };
    })()`);
    await capture('06-pixel-pet.png');
    // personality expressions also appear on the pixel sprite
    const pxPersona = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      const seen = {};
      for (const id of ['tsundere', 'kuudere', 'dandere', 'himedere', 'yandere']) {
        window.Moe.setPersonality(id);
        await wait(120);
        seen[id] = window.Moe.pixelState().personality;
      }
      window.Moe.setPersonality('tsundere');
      await wait(160);
      const tsunLen = cv.toDataURL().length;
      window.Moe.setPersonality('deredere');
      await wait(160);
      return { seen, back: window.Moe.pixelState().personality, tsunLen, dereLen: cv.toDataURL().length };
    })()`);
    await js(`(async () => { window.Moe.setPersonality('tsundere'); await new Promise((r) => setTimeout(r, 180)); return true; })()`);
    await js(`window.Moe.setPersonality('deredere'); true`);
    const pxMid = win.getBounds();
    const pxWalked = pxMid.x - pxStart.x;
    await sleep(3300);
    // drag her (synthetic pointer events): picked up, moved, dropped -> she lands again
    const pxDrag = await js(`(async () => {
      const cv = document.querySelector('#pixelCanvas');
      const wait = (ms) => new Promise((res) => setTimeout(res, ms));
      const mk = (type, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 7, pointerType: 'mouse', screenX: x, screenY: y, clientX: 60, clientY: 120 });
      try { cv.dispatchEvent(mk('pointerdown', 400, 300)); } catch (e) { return { error: String(e) }; }
      const held = window.Moe.pixelState().held;
      const ahogeGrab = window.Moe.pixelState().ahogeGrab;
      cv.dispatchEvent(mk('pointermove', 440, 300));
      await wait(130);
      const mid = window.Moe.pixelState();
      const dragging = mid.held;
      cv.dispatchEvent(mk('pointerup', 440, 300));
      return {
        held, ahogeGrab, dragging, dropped: window.Moe.pixelState().falling,
        pickupBubble: mid.bubble, pickupText: mid.bubbleText,
        pickupLine: window.Moe.pixelPickupLines.includes(mid.bubbleText),
        lookDown: mid.lookDown, hangWhileCarried: mid.hang,
      };
    })()`);
    await sleep(700);
    pxDrag.after = await js(`(() => window.Moe.pixelState())()`);
    pxDrag.landedOnGround = Math.abs(win.getBounds().y - pxGroundY) <= 1;
    pxDrag.lookReset = pxDrag.after.lookDown === false && pxDrag.after.hang === false;
    // dropped from high up: she falls, lands on the ground line again, and the
    // window keeps its small size all the way down (no creeping larger / sinking)
    await js(`window.desktop.pixelDrop(280); true`);
    await sleep(160);
    const pxFallMid = win.getBounds();
    await sleep(1200);
    const pxFallen = win.getBounds();
    pxDrag.fall = {
      midY: pxFallMid.y,
      fallingMidway: pxFallMid.y > pxGroundY - 270 && pxFallMid.y < pxGroundY - 40,
      landed: pxFallen,
      landedOnGround: Math.abs(pxFallen.y - pxGroundY) <= 1,
      sizeStable: Math.abs(pxFallen.width - 144) <= 1 && Math.abs(pxFallen.height - 236) <= 1,
      visibleOnScreen: pxFallen.x >= pxWa.x && pxFallen.x + pxFallen.width <= pxWa.x + pxWa.width &&
        pxFallen.y >= pxWa.y && pxFallen.y + pxFallen.height <= pxWa.y + pxWa.height + 1,
      startedOnGround: Math.abs(pxStart.y - pxGroundY) <= 1 && Math.abs(pxStart.width - 144) <= 1 && Math.abs(pxStart.height - 236) <= 1,
    };

    // --- grabbed by her ahoge: she dangles from it (stretched ahoge, body
    // swaying below, eyes looking down and around) and says an ahoge line
    const pxAhoge = await js(`(async () => {
      const cv = document.querySelector('#pixelCanvas');
      const r = cv.getBoundingClientRect();
      const cx = r.left + r.width * 0.5;
      const topY = r.top + r.height * 0.03;
      const mk = (type, sx, sy) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 8, pointerType: 'mouse', screenX: sx, screenY: sy, clientX: cx, clientY: topY });
      const wait = (ms) => new Promise((res) => setTimeout(res, ms));
      cv.dispatchEvent(mk('pointerdown', 500, 300));
      const grabbedHeld = window.Moe.pixelState();
      cv.dispatchEvent(mk('pointermove', 560, 300));
      const grabbedDrag = window.Moe.pixelState();
      const seen = [];
      for (let i = 0; i < 5; i++) { await wait(170); const s = window.Moe.pixelState(); seen.push(s.gazeH + ':' + s.hang + ':' + s.lookDown); }
      cv.dispatchEvent(mk('pointerup', 560, 300));
      const dropped = window.Moe.pixelState();
      return {
        ahogeGrab: grabbedHeld.ahogeGrab, held: grabbedHeld.held,
        whileDragging: { hang: grabbedDrag.hang, ahogeGrab: grabbedDrag.ahogeGrab, bubble: grabbedDrag.bubble, bubbleText: grabbedDrag.bubbleText },
        ahogeLine: window.Moe.pixelAhogeLines.includes(grabbedDrag.bubbleText),
        gazeSeen: seen,
        gazeVaried: new Set(seen.map((v) => v.split(':')[0])).size > 1,
        stayingHung: seen.every((v) => v.split(':')[1] === 'true' && v.split(':')[2] === 'true'),
        droppedFalling: dropped.falling, droppedHang: dropped.hang,
      };
    })()`);
    await sleep(1000);
    pxAhoge.after = await js(`(() => window.Moe.pixelState())()`);
    pxAhoge.landedOnGround = Math.abs(win.getBounds().y - pxGroundY) <= 1;
    pxAhoge.afterReset = pxAhoge.after.hang === false && pxAhoge.after.lookDown === false && pxAhoge.after.held === false && pxAhoge.after.falling === false;

    // --- grabbed by her tail: she flips upside down and hangs from it (normal-length
    // tail centred at the top of the canvas as the handle, body swaying below) and says a tail line
    const pxTailPre = win.getBounds();
    const pxTail = await js(`(() => {
      const cv = document.querySelector('#pixelCanvas');
      const r = cv.getBoundingClientRect();
      const st = window.Moe.pixelState();
      const axArt = st.flip ? (38 - 31) : 31;   // the tail sits on her right side (mirrored when flipped)
      const ayArt = 38.5;
      const cx = r.left + (axArt / 38) * r.width;
      const cy = r.top + (ayArt / 48) * r.height;
      const mk = (type, sx, sy) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 12, pointerType: 'mouse', screenX: sx, screenY: sy, clientX: cx, clientY: cy });
      window.__pxTail = { cv, mk };
      cv.dispatchEvent(mk('pointerdown', 600, 300));
      const g1 = window.Moe.pixelState();
      cv.dispatchEvent(mk('pointermove', 660, 300));
      const g2 = window.Moe.pixelState();
      return {
        flip: st.flip, at: { ax: +((cx - r.left) / r.width * 38).toFixed(1), ay: +((cy - r.top) / r.height * 48).toFixed(1) },
        rowPx: r.height / 48,
        shiftXExpect: Math.round((axArt / 38 - 0.5) * r.width),
        tailGrab: g1.tailGrab, ahogeGrab: g1.ahogeGrab, held: g1.held,
        bubble: g2.bubble, bubbleText: g2.bubbleText,
        tailLine: window.Moe.pixelTailLines.includes(g2.bubbleText),
      };
    })()`);
    await sleep(320);
    pxTail.pose = await js(`(() => window.Moe.pixelState())()`);
    // the window moved down by the height of the tail (plus the extra rows the
    // canvas grows for her longer tail handle) so the flipped tail (now drawn
    // at the top of the canvas) stays right under the cursor
    pxTail.bounds = win.getBounds();
    pxTail.shiftRows = (pxTail.bounds.y - pxGroundY) / pxTail.rowPx;
    pxTail.shiftedDown = pxTail.shiftRows >= 39 && pxTail.shiftRows <= 45;
    pxTail.shiftedAside = Math.abs((pxTail.bounds.x - pxTailPre.x) - pxTail.shiftXExpect) <= 2;
    pxTail.canvasTall = await js(`(() => {
      const c = document.querySelector('#pixelCanvas');
      return c.width === 38 && c.height === 58 && document.querySelector('#pixelPet').classList.contains('tail-hang');
    })()`);
    await capture('10-pixel-tail.png');
    const pxTailSeen = [];
    const pxTailSway = [];
    for (let i = 0; i < 10; i++) {
      const s = await js(`(() => window.Moe.pixelState())()`);
      pxTailSeen.push(s.gazeH + ':' + s.tailHang + ':' + s.hang + ':' + s.lookDown);
      pxTailSway.push(s.tailSway);
      await sleep(160);
    }
    pxTail.seenStates = pxTailSeen;
    pxTail.gazeVaried = new Set(pxTailSeen.map((v) => v.split(':')[0])).size > 1;
    pxTail.stayingTailHung = pxTailSeen.every((v) => v.split(':')[1] === 'true' && v.split(':')[2] === 'false' && v.split(':')[3] === 'true');
    pxTail.swaySamples = pxTailSway;
    pxTail.swaySideToSide = Math.max.apply(null, pxTailSway) >= 1 && Math.min.apply(null, pxTailSway) <= -1 && new Set(pxTailSway.map(Math.abs)).size > 1;
    pxTail.droppedFalling = await js(`(() => {
      const t = window.__pxTail;
      t.cv.dispatchEvent(t.mk('pointerup', 660, 300));
      return window.Moe.pixelState().falling;
    })()`);
    await sleep(1000);
    pxTail.after = await js(`(() => window.Moe.pixelState())()`);
    pxTail.landedOnGround = Math.abs(win.getBounds().y - pxGroundY) <= 1;
    pxTail.afterReset = pxTail.after.tailHang === false && pxTail.after.hang === false && pxTail.after.lookDown === false && pxTail.after.held === false && pxTail.after.falling === false;
    pxTail.canvasRestored = await js(`(() => {
      const c = document.querySelector('#pixelCanvas');
      return c.width === 38 && c.height === 48 && !document.querySelector('#pixelPet').classList.contains('tail-hang');
    })()`);

    // --- nap: after 40 s without interaction she curls up on the ground (the
    // test hook jumps the 40 s timer to "now" so the self-test stays quick)
    await js(`window.desktop.pixelNap(0); true`);
    await sleep(650);
    const pxNap = await js(`(() => {
      const s = window.Moe.pixelState();
      const b = document.querySelector('#pixelBubble');
      return { sleeping: s.sleeping, walking: s.walking, bubble: b.textContent, shown: b.classList.contains('show') };
    })()`);
    const pxNapA = win.getBounds();
    await sleep(800);
    const pxNapB = win.getBounds();
    pxNap.stayedPut = Math.abs(pxNapA.x - pxNapB.x) <= 1 && Math.abs(pxNapA.y - pxNapB.y) <= 1;
    pxNap.onGround = Math.abs(pxNapB.y - pxGroundY) <= 1;
    pxNap.sizeStable = Math.abs(pxNapB.width - 144) <= 1 && Math.abs(pxNapB.height - 236) <= 1;
    await capture('07-pixel-nap.png');
    // a single click wakes her up (with a sleepy wake-up line)
    await js(`(() => {
      const cv = document.querySelector('#pixelCanvas');
      const mk = (type) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 9, pointerType: 'mouse', screenX: 400, screenY: 300, clientX: 60, clientY: 200 });
      cv.dispatchEvent(mk('pointerdown'));
      cv.dispatchEvent(mk('pointerup'));
      return true;
    })()`);
    await sleep(600);
    pxNap.afterClick = await js(`(() => {
      const s = window.Moe.pixelState();
      const b = document.querySelector('#pixelBubble');
      return { sleeping: s.sleeping, bubble: b.textContent, wakeLine: window.Moe.pixelWakeLines.includes(b.textContent) };
    })()`);
    await sleep(700);

    // --- mini chat: double left click on her opens a little chat box above her
    // without leaving pixel pet mode (the window grows upward around her)
    const pxChat = await js(`(() => {
      const cv = document.querySelector('#pixelCanvas');
      const mk = (type) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 11, pointerType: 'mouse', screenX: 400, screenY: 300, clientX: 60, clientY: 200 });
      const click = () => { cv.dispatchEvent(mk('pointerdown')); cv.dispatchEvent(mk('pointerup')); };
      click(); click();
      const box = document.querySelector('#pixelChat');
      return {
        open: window.Moe.pixelState().chatOpen,
        visible: !!box && !box.hidden,
        pixelStillOn: document.body.classList.contains('pixel'),
        appHidden: getComputedStyle(document.querySelector('#app')).display === 'none',
      };
    })()`);
    await sleep(450);
    pxChat.bounds = win.getBounds();
    pxChat.boundsAbove = Math.abs((pxChat.bounds.y + pxChat.bounds.height) - (pxGroundY + pxStart.height)) <= 1;
    pxChat.boundsBigger = pxChat.bounds.width >= 300 && pxChat.bounds.height >= 380;
    pxChat.inputFocused = await js(`document.activeElement === document.querySelector('#pixelChatInput')`);
    await js(`(() => {
      const inp = document.querySelector('#pixelChatInput');
      inp.value = 'hi moe!';
      document.querySelector('#pixelChatForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      return true;
    })()`);
    await sleep(1900);
    pxChat.reply = await js(`(() => {
      const log = document.querySelector('#pixelChatLog');
      const msgs = Array.from(log.querySelectorAll('.pixel-chat-msg')).map((n) => ({ who: n.classList.contains('user') ? 'user' : 'moe', text: n.textContent }));
      const hist = window.Moe.state.messages;
      const last = hist[hist.length - 1] || {};
      return {
        count: msgs.length,
        user: msgs.some((m) => m.who === 'user' && m.text === 'hi moe!'),
        moe: msgs.some((m) => m.who === 'moe' && m.text.length > 0),
        lastWho: last.who || '', lastText: last.text || '',
        stillPixel: document.body.classList.contains('pixel'),
        chatOpen: window.Moe.pixelState().chatOpen,
      };
    })()`);
    await capture('08-pixel-chat.png');
    // close it again: she stays in pixel mode, the window shrinks back to the tiny pet
    await js(`document.querySelector('#pixelChatClose').click(); true`);
    await sleep(550);
    const pxChatClosed = await js(`(() => {
      const s = window.Moe.pixelState();
      return { chatOpen: s.chatOpen, boxHidden: document.querySelector('#pixelChat').hidden, pixel: document.body.classList.contains('pixel') };
    })()`);
    pxChatClosed.bounds = win.getBounds();
    pxChatClosed.tinyAgain = Math.abs(pxChatClosed.bounds.width - 144) <= 1 && Math.abs(pxChatClosed.bounds.height - 236) <= 1 && Math.abs(pxChatClosed.bounds.y - pxGroundY) <= 1;

    // pixel outfits: the pixel sprite wears the outfit picked in Settings
    // (winter beanie/coat, summer sun hat/sundress, magical girl dress/wand)
    const pxOutfitsA = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      const snap = () => { const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; c.getContext('2d').drawImage(cv, 0, 0); return c.toDataURL(); };
      const u = {}; u.maid = snap();
      const maid = window.Moe.pixelState().outfit;
      window.Moe.setOutfit('winter');
      await wait(180);
      u.winter = snap();
      window.__pxOutfitUrls = u;
      return { maid, winter: window.Moe.pixelState().outfit, charOutfit: document.querySelector('#char').dataset.outfit };
    })()`);
    await capture('15-pixel-winter.png');
    const pxOutfitsB = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      const snap = () => { const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; c.getContext('2d').drawImage(cv, 0, 0); return c.toDataURL(); };
      const u = window.__pxOutfitUrls || {};
      const seen = {};
      for (const id of ['summer', 'magic']) {
        window.Moe.setOutfit(id);
        await wait(180);
        seen[id] = window.Moe.pixelState().outfit;
        u[id] = snap();
      }
      window.Moe.setOutfit('maid');
      await wait(150);
      const restored = window.Moe.getOutfit();
      const distinct = new Set(Object.values(u)).size;
      return { summer: seen.summer, magic: seen.magic, restored, distinct };
    })()`);
    const pxOutfits = Object.assign({}, pxOutfitsA, pxOutfitsB);

    // --- right-click pixel menu: lists every pixel interaction; its Feed
    // plankton and Outfit items work (via IPC back into the renderer)
    const pxMenuOpen = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      const before = { fed: window.Moe.state.fed, bond: window.Moe.state.bond, msgs: window.Moe.state.messages.length };
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(260);
      return { before, pixel: document.body.classList.contains('pixel') };
    })()`);
    const pxMenuTpl = (lastPixelMenu && lastPixelMenu.template) ? lastPixelMenu.template : [];
    const pxMenu = {
      before: pxMenuOpen.before,
      pixel: pxMenuOpen.pixel,
      opened: !!lastPixelMenu,
      labels: (lastPixelMenu && lastPixelMenu.labels) || [],
      characterItems: (lastPixelMenu && lastPixelMenu.characterItems) || [],
      outfitItems: (lastPixelMenu && lastPixelMenu.outfitItems) || [],
      personaItems: (lastPixelMenu && lastPixelMenu.personaItems) || [],
      sleeping: !!(lastPixelMenu && lastPixelMenu.sleeping),
    };
    pxMenu.hasBoop = pxMenu.labels.some((l) => /boop her/i.test(l));
    pxMenu.hasFeed = pxMenu.labels.some((l) => /feed plankton/i.test(l));
    pxMenu.hasChat = pxMenu.labels.some((l) => /chat/i.test(l));
    pxMenu.hasCompanion = pxMenu.labels.some((l) => /companion/i.test(l));
    pxMenu.characterNames = pxMenu.characterItems.map((i) => i.label);
    pxMenu.characterChecked = (pxMenu.characterItems.find((i) => i.checked) || {}).label || '';
    pxMenu.hasNap = pxMenu.labels.some((l) => /nap/i.test(l));
    pxMenu.hasPanel = pxMenu.labels.some((l) => /open full panel/i.test(l));
    pxMenu.hasHide = pxMenu.labels.some((l) => /hide to tray/i.test(l));
    pxMenu.outfitNames = pxMenu.outfitItems.map((i) => i.label);
    pxMenu.outfitChecked = (pxMenu.outfitItems.find((i) => i.checked) || {}).label || '';
    pxMenu.personaNames = pxMenu.personaItems.map((i) => i.label);
    pxMenu.personaChecked = (pxMenu.personaItems.find((i) => i.checked) || {}).label || '';
    const feedMenuItem = pxMenuTpl.find((i) => /Feed plankton/i.test(i.label || ''));
    if (feedMenuItem && typeof feedMenuItem.click === 'function') feedMenuItem.click();
    await sleep(380);
    pxMenu.feed = await js(`(() => {
      const S = window.Moe.state;
      const s = window.Moe.pixelState();
      const last = S.messages[S.messages.length - 1] || {};
      return {
        fed: S.fed, bond: S.bond, nom: s.nom, bubble: s.bubble, bubbleText: s.bubbleText, lastWho: last.who,
        lineOk: s.bubble === true && s.bubbleText === last.text && (window.Moe.pixelPlanktonLines || []).includes(s.bubbleText) && last.who === 'moe',
        pixel: document.body.classList.contains('pixel'),
      };
    })()`);
    await capture('16-pixel-feed.png');
    const outfitMenuItem = pxMenuTpl.find((i) => i.label === 'Outfit');
    const magicMenuItem = outfitMenuItem && Array.isArray(outfitMenuItem.submenu) ? outfitMenuItem.submenu.find((i) => /Magical Girl/i.test(i.label || '')) : null;
    if (magicMenuItem && typeof magicMenuItem.click === 'function') magicMenuItem.click();
    await sleep(320);
    pxMenu.outfitPick = await js(`(() => {
      const id = window.Moe.getOutfit();
      const s = window.Moe.pixelState();
      const stored = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}');
      return { id, stored: stored.outfit, bubble: s.bubbleText, lineOk: (window.Moe.outfitLines(id) || []).includes(s.bubbleText) };
    })()`);
    await js(`window.Moe.setOutfit('maid'); true`);
    await sleep(160);
    pxMenu.restored = await js(`window.Moe.getOutfit()`);
    // personality facial reaction in pixel mode too (mouth + blush only;
    // pixel eyes stay the classic chibi eyes): Tsundere boop -> "Hmph" pout
    pxMenu.boopReact = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      window.Moe.setPersonality('tsundere');
      window.Moe.pixelMenuAction('boop');
      await wait(90);
      const s = window.Moe.pixelState();
      window.Moe.setPersonality('deredere');
      return { reaction: s.reaction, personality: s.personality, character: s.character };
    })()`);

    // Companion submenu: switch the pixel pet to Claude right from the menu,
    // then back to Moe. Claude has no whale tail/ahoge/outfits — her menu
    // offers Boop / Feed / Chat with Claude / Nap / Personality / Companion.
    const pxClaudeOpen = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return { pixel: document.body.classList.contains('pixel') };
    })()`);
    const claudeTpl = (lastPixelMenu && lastPixelMenu.template) || [];
    const companionItem = claudeTpl.find((i) => /Companion/i.test(i.label || ''));
    const claudeMenuItem = companionItem && Array.isArray(companionItem.submenu) ? companionItem.submenu.find((i) => /Claude/i.test(i.label || '')) : null;
    if (claudeMenuItem && typeof claudeMenuItem.click === 'function') claudeMenuItem.click();
    await sleep(520);
    const pxClaude = await js(`(() => {
      const S = window.Moe.state;
      const s = window.Moe.pixelState();
      const cv = document.querySelector('#pixelCanvas');
      const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height;
      const g = c.getContext('2d'); g.drawImage(cv, 0, 0);
      const data = g.getImageData(0, 0, cv.width, cv.height).data;
      let orange = 0, blue = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], gg = data[i + 1], b = data[i + 2], a = data[i + 3];
        if (a < 120) continue;
        if (r > 170 && gg > 80 && gg < 190 && b < 120) orange++;
        if (b > 170 && r < 140 && gg < 190) blue++;
      }
      return {
        character: s.character, stateChar: window.Moe.getCharacter(), outfit: s.outfit, stored: (JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}')).character,
        brand: document.querySelector('#brandName').textContent, pixelTitle: document.querySelector('#pixelCanvas').title,
        bubble: s.bubble, bubbleText: s.bubbleText,
        lineOk: s.bubble === true && (window.Moe.claudeLines.charSwitch || []).includes(s.bubbleText),
        orange, blue, canvas: cv.width + 'x' + cv.height,
      };
    })()`);
    await capture('18-pixel-claude.png');
    // personality is stored on pixel Claude too (eyes stay the classic pixel eyes)
    const pxClaudePersona = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      window.Moe.setPersonality('yandere');
      await wait(200);
      return { personality: window.Moe.pixelState().personality, character: window.Moe.pixelState().character };
    })()`);
    await js(`window.Moe.setPersonality('deredere'); true`);
    await sleep(180);
    // Claude headpat in pixel mode: left-click her head (not body) makes her
    // lean her head toward the cursor; no plankton feeding and no nom pose.
    const pxClaudeHead = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      const S = window.Moe.state;
      const s0 = window.Moe.pixelState();
      const r = cv.getBoundingClientRect();
      const ax0 = 26, ay0 = 10;   // upper-right of her head in art coords
      const ax = s0.flip ? 38 - ax0 : ax0;
      const x = r.left + (ax / 38) * r.width;
      const y = r.top + (ay0 / 48) * r.height;
      const fed0 = S.fed, bond0 = S.bond;
      const mk = (type) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 41, pointerType: 'mouse', screenX: 100, screenY: 100, clientX: x, clientY: y });
      cv.dispatchEvent(mk('pointerdown'));
      cv.dispatchEvent(mk('pointerup'));
      await wait(700);
      const s = window.Moe.pixelState();
      const last = S.messages[S.messages.length - 1] || {};
      return {
        active: s.headPat, leanX: s.headPatLeanX, leanY: s.headPatLeanY, flip: s.flip, clickArtX: ax0,
        character: s.character, fed: S.fed, fedSame: S.fed === fed0, bondUp: S.bond === bond0 + 1,
        nom: s.nom, bubble: s.bubble, bubbleText: s.bubbleText,
        lineOk: s.bubble === true && s.bubbleText === last.text && (window.Moe.claudePixelHeadpatLines || []).includes(s.bubbleText) && last.who === 'moe',
      };
    })()`);
    await capture('19-pixel-claude-headpat.png');
    await sleep(400);
    // right-click menu for Claude replaces Feed plankton with Headpat her
    await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return true;
    })()`);
    const pxClaudeMenu = {
      labels: (lastPixelMenu && lastPixelMenu.labels) || [],
      characterItems: (lastPixelMenu && lastPixelMenu.characterItems) || [],
      outfitItems: (lastPixelMenu && lastPixelMenu.outfitItems) || [],
      personaItems: (lastPixelMenu && lastPixelMenu.personaItems) || [],
    };
    pxClaudeMenu.hasCompanion = pxClaudeMenu.labels.some((l) => /companion/i.test(l));
    pxClaudeMenu.hasChatClaude = pxClaudeMenu.labels.some((l) => /chat with claude/i.test(l));
    pxClaudeMenu.hasOutfit = pxClaudeMenu.labels.some((l) => /^outfit$/i.test(l));
    pxClaudeMenu.hasFeed = pxClaudeMenu.labels.some((l) => /feed plankton/i.test(l));
    pxClaudeMenu.hasHeadpat = pxClaudeMenu.labels.some((l) => /headpat her/i.test(l));
    pxClaudeMenu.characterChecked = (pxClaudeMenu.characterItems.find((i) => i.checked) || {}).label || '';
    pxClaudeMenu.characterCount = pxClaudeMenu.characterItems.length;
    pxClaudeMenu.personaCount = pxClaudeMenu.personaItems.length;
    const claudeMenuTpl = (lastPixelMenu && lastPixelMenu.template) || [];
    const headpatClaudeItem = claudeMenuTpl.find((i) => /Headpat her/i.test(i.label || ''));
    const bondBeforeMenu = await js(`window.Moe.state.bond`);
    if (headpatClaudeItem && typeof headpatClaudeItem.click === 'function') headpatClaudeItem.click();
    await sleep(360);
    const pxClaudeMenuPat = await js(`(() => {
      const S = window.Moe.state;
      const s = window.Moe.pixelState();
      const last = S.messages[S.messages.length - 1] || {};
      return {
        active: s.headPat, character: s.character, bondUp: S.bond === ${bondBeforeMenu} + 1,
        fed: S.fed, nom: s.nom, bubbleText: s.bubbleText,
        lineOk: s.bubble === true && (window.Moe.claudePixelHeadpatLines || []).includes(s.bubbleText) && last.who === 'moe' && last.text === s.bubbleText,
      };
    })()`);
    await sleep(300);
    // --- Gemini in pixel mode: switch via the Companion submenu, check her
    //     silver + blue sprite, her Gemini-only menu (no plankton / outfits /
    //     reading / shelf / pool) and her body-leaning pixel headpat; then
    //     switch back to Claude for the reading / bookshelf checks below.
    await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return true;
    })()`);
    const gemMenuTpl0 = (lastPixelMenu && lastPixelMenu.template) || [];
    const gemComp0 = gemMenuTpl0.find((i) => /Companion/i.test(i.label || ''));
    const gemMenuItem = gemComp0 && Array.isArray(gemComp0.submenu) ? gemComp0.submenu.find((i) => /Gemini/i.test(i.label || '')) : null;
    if (gemMenuItem && typeof gemMenuItem.click === 'function') gemMenuItem.click();
    await sleep(540);
    const pxGemini = await js(`(() => {
      const S = window.Moe.state;
      const s = window.Moe.pixelState();
      const cv = document.querySelector('#pixelCanvas');
      const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height;
      const g = c.getContext('2d'); g.drawImage(cv, 0, 0);
      const data = g.getImageData(0, 0, cv.width, cv.height).data;
      let silver = 0, blue = 0, dark = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], gg = data[i + 1], b = data[i + 2], a = data[i + 3];
        if (a < 120) continue;
        if (r > 215 && gg > 220 && b > 230) silver++;
        if (b > 140 && r < 140 && gg < 185) blue++;
        if (r < 70 && gg < 70 && b < 95) dark++;
      }
      return {
        character: s.character, stateChar: window.Moe.getCharacter(), outfit: s.outfit, stored: (JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}')).character,
        brand: document.querySelector('#brandName').textContent,
        bubble: s.bubble, bubbleText: s.bubbleText,
        lineOk: s.bubble === true && (window.Moe.geminiLines.charSwitch || []).includes(s.bubbleText),
        silver, blue, dark, canvas: cv.width + 'x' + cv.height,
        read: s.reading, pool: s.swim, prop: s.prop,
      };
    })()`);
    await capture('18b-pixel-gemini.png');
    await sleep(260);
    await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return true;
    })()`);
    const pxGeminiMenu = {
      labels: (lastPixelMenu && lastPixelMenu.labels) || [],
      characterItems: (lastPixelMenu && lastPixelMenu.characterItems) || [],
      outfitItems: (lastPixelMenu && lastPixelMenu.outfitItems) || [],
      personaItems: (lastPixelMenu && lastPixelMenu.personaItems) || [],
    };
    pxGeminiMenu.hasCompanion = pxGeminiMenu.labels.some((l) => /companion/i.test(l));
    pxGeminiMenu.hasHeadpat = pxGeminiMenu.labels.some((l) => /headpat her/i.test(l));
    pxGeminiMenu.hasFeed = pxGeminiMenu.labels.some((l) => /feed plankton/i.test(l));
    pxGeminiMenu.hasOutfit = pxGeminiMenu.labels.some((l) => /^outfit$/i.test(l));
    pxGeminiMenu.hasRead = pxGeminiMenu.labels.some((l) => /read her book/i.test(l));
    pxGeminiMenu.hasBookshelf = pxGeminiMenu.labels.some((l) => /bookshelf/i.test(l));
    pxGeminiMenu.hasPool = pxGeminiMenu.labels.some((l) => /pool/i.test(l));
    pxGeminiMenu.hasTelescope = pxGeminiMenu.labels.some((l) => /telescope/i.test(l));
    pxGeminiMenu.characterChecked = (pxGeminiMenu.characterItems.find((i) => i.checked) || {}).label || '';
    pxGeminiMenu.characterCount = pxGeminiMenu.characterItems.length;
    pxGeminiMenu.personaCount = pxGeminiMenu.personaItems.length;
    const gemMenuTpl = (lastPixelMenu && lastPixelMenu.template) || [];
    const headpatGemItem = gemMenuTpl.find((i) => /Headpat her/i.test(i.label || ''));
    const gemBond0 = await js(`window.Moe.state.bond`);
    if (headpatGemItem && typeof headpatGemItem.click === 'function') headpatGemItem.click();
    await sleep(360);
    const pxGeminiHead = await js(`(() => {
      const S = window.Moe.state;
      const s = window.Moe.pixelState();
      const last = S.messages[S.messages.length - 1] || {};
      return {
        active: s.headPat, character: s.character, bondUp: S.bond === ${gemBond0} + 1,
        fed: S.fed, nom: s.nom, bubbleText: s.bubbleText,
        lineOk: s.bubble === true && (window.Moe.geminiPixelHeadpatLines || []).includes(s.bubbleText) && last.who === 'moe' && last.text === s.bubbleText,
      };
    })()`);
    await capture('19b-pixel-gemini-headpat.png');
    await sleep(300);
    // --- Gemini's spawnable telescope: spawn it from her pixel menu, let her
    //     walk over and stargaze (stars + star-line), check the world-anchored
    //     overlay stays put when she walks away, then put it away again
    await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return true;
    })()`);
    const telTpl = (lastPixelMenu && lastPixelMenu.template) || [];
    const telSpawnItem = telTpl.find((i) => /Spawn telescope/i.test(i.label || ''));
    const pxTelescope = { hasSpawnItem: !!telSpawnItem };
    if (telSpawnItem && typeof telSpawnItem.click === 'function') telSpawnItem.click();
    await sleep(3700);
    pxTelescope.state = await js(`(() => {
      const S = window.Moe.state;
      const s = window.Moe.pixelState();
      const stored = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}');
      const cv = document.querySelector('#pixelCanvas');
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      let silver = 0, blue = 0, gold = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 200) continue;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        if (r > 215 && g > 220 && b > 230) silver++;
        if (b > 160 && r < 120 && g < 160) blue++;
        if (r > 230 && g > 190 && b < 140) gold++;
      }
      return {
        telescope: s.telescope, storedTelescope: stored.telescope === true, prop: s.prop,
        look: s.look, lookT: s.lookT, atTelescope: s.atTelescope,
        telescopeDraw: s.telescopeDraw, lookAt: s.lookAt,
        bubble: s.bubble, bubbleText: s.bubbleText,
        lineOk: s.bubble === true && ((window.Moe.pixelTelescopeLookLines || []).includes(s.bubbleText) || (window.Moe.pixelTelescopeSpawnLines || []).includes(s.bubbleText)),
        silver, blue, gold,
        walking: s.walking, held: s.held, character: s.character,
        pixel: document.body.classList.contains('pixel'),
      };
    })()`);
    pxTelescope.window = {
      exists: !!(telescopeWin && !telescopeWin.isDestroyed()),
      visible: !!(telescopeWin && !telescopeWin.isDestroyed() && telescopeWin.isVisible()),
      bounds: telescopeWin && !telescopeWin.isDestroyed() ? telescopeWin.getBounds() : null,
      owner: telescopeOwner ? telescopeOwner.id : '',
      telescopeX: primaryPet.state.telescopeX,
      petX: PIXEL.x,
      propPixels: telescopeWin && !telescopeWin.isDestroyed() ? await telescopeWin.webContents.executeJavaScript(`(() => {
        const cv = document.querySelector('#pixelCanvas');
        const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 200) continue;
          const r = d[i], g = d[i + 1], b = d[i + 2];
          if ((r > 210 && g > 220 && b > 230) || (b > 150 && r < 140) || (r > 230 && g > 180 && b < 150)) n++;
        }
        return n;
      })()`, true) : 0,
    };
    await capture('18c-pixel-gemini-telescope.png');
    // let her finish looking, then walk her away: the telescope overlay must
    // stay fixed in place and only the overlay (not her canvas) draws it
    await sleep(3100);
    const waTel = screen.getDisplayMatching({ x: Math.round(PIXEL.x), y: Math.round(PIXEL.y), width: SIZES.pixel.width, height: SIZES.pixel.height }).workArea;
    const telRoomRight = waTel.x + waTel.width - SIZES.pixel.width - PIXEL.x;
    const telRoomLeft = PIXEL.x - waTel.x;
    const telDirAway = telRoomRight >= 160 ? 1 : -1;
    const telDistAway = Math.min(150, telDirAway > 0 ? telRoomRight : telRoomLeft);
    await js(`window.desktop.pixelWalk(${telDirAway}, ${telDistAway}, 150); true`);
    await sleep(1150);
    pxTelescope.away = await js(`(() => {
      const s = window.Moe.pixelState();
      const cv = document.querySelector('#pixelCanvas');
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      let gold = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 200) continue;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        if (r > 230 && g > 190 && b < 140) gold++;
      }
      return {
        atTelescope: s.atTelescope, look: s.look, prop: s.prop, telescope: s.telescope,
        gold, walking: s.walking, character: s.character,
      };
    })()`);
    pxTelescope.awayBounds = telescopeWin && !telescopeWin.isDestroyed() ? telescopeWin.getBounds() : null;
    pxTelescope.awayPet = { x: PIXEL.x, walking: PIXEL.walking, targetX: PIXEL.targetX, telescopeX: PIXEL.telescopeX };
    pxTelescope.fixed = !!(pxTelescope.window.bounds && pxTelescope.awayBounds &&
      pxTelescope.window.bounds.x === pxTelescope.awayBounds.x && pxTelescope.window.bounds.y === pxTelescope.awayBounds.y);
    await sleep(380);
    await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return true;
    })()`);
    pxTelescope.putLabel = ((lastPixelMenu && lastPixelMenu.labels) || []).find((l) => /Put telescope away/i.test(l)) || '';
    pxTelescope.lookLabel = ((lastPixelMenu && lastPixelMenu.labels) || []).find((l) => /Look at the stars/i.test(l)) || '';
    const telTpl2 = (lastPixelMenu && lastPixelMenu.template) || [];
    const telOffItem = telTpl2.find((i) => /Put telescope away/i.test(i.label || ''));
    if (telOffItem && typeof telOffItem.click === 'function') telOffItem.click();
    await sleep(430);
    pxTelescope.off = await js(`(() => {
      const s = window.Moe.pixelState();
      return {
        telescope: s.telescope, stored: JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}').telescope === true,
        prop: s.prop, look: s.look, atTelescope: s.atTelescope, character: s.character,
      };
    })()`);
    pxTelescope.off.windowGone = !telescopeWin && !telescopeOwner && PIXEL.telescopeX === null;
    pxMenu.geminiTelescope = pxTelescope;
    // back to Claude for the reading + bookshelf checks
    await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return true;
    })()`);
    const backClaudeTpl = (lastPixelMenu && lastPixelMenu.template) || [];
    const backComp = backClaudeTpl.find((i) => /Companion/i.test(i.label || ''));
    const backClaudeItem = backComp && Array.isArray(backComp.submenu) ? backComp.submenu.find((i) => /Claude/i.test(i.label || '')) : null;
    if (backClaudeItem && typeof backClaudeItem.click === 'function') backClaudeItem.click();
    await sleep(450);
    // Claude sits down and reads her book in pixel mode: right-click menu item
    // starts the sitting + page-turning animation (and a click on her stops it)
    await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return true;
    })()`);
    const readMenuTpl = (lastPixelMenu && lastPixelMenu.template) || [];
    const readMenuItem = readMenuTpl.find((i) => /Read her book/i.test(i.label || ''));
    const pxRead = {
      hasReadItem: !!readMenuItem,
      labels: (lastPixelMenu && lastPixelMenu.labels) || [],
    };
    const readBondBefore = await js(`window.Moe.state.bond`);
    if (readMenuItem && typeof readMenuItem.click === 'function') readMenuItem.click();
    await sleep(520);
    pxRead.state = await js(`(() => {
      const S = window.Moe.state;
      const s = window.Moe.pixelState();
      return {
        reading: s.reading, walking: s.walking, character: s.character, readT: s.readT,
        bubble: s.bubble, bubbleText: s.bubbleText,
        lineOk: s.bubble === true && (window.Moe.claudePixelReadLines || []).includes(s.bubbleText),
        readAt: s.readAt, bondSame: S.bond === ${readBondBefore},
        pixel: document.body.classList.contains('pixel'),
      };
    })()`);
    await capture('22-pixel-claude-reading.png');
    pxRead.stopLabel = (await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return true;
    })()`), ((lastPixelMenu && lastPixelMenu.labels) || []).find((l) => /Stop reading/i.test(l)) || '');
    // the open book is on her lap: cream page pixels show up below her waist
    pxRead.pages = await js(`(() => {
      const cv = document.querySelector('#pixelCanvas');
      const g = cv.getContext('2d');
      const d = g.getImageData(0, 0, cv.width, cv.height).data;
      let cream = 0;
      for (let y = 31; y <= 43; y++) for (let x = 7; x <= 31; x++) {
        const i = (y * cv.width + x) * 4;
        const r = d[i], gg = d[i + 1], b = d[i + 2], a = d[i + 3];
        if (a > 200 && r > 235 && gg > 225 && b > 200) cream++;
      }
      return { cream, rows: [31, 43] };
    })()`);
    // page-turn animation frames differ over time (a little page lifts/turns)
    pxRead.turning = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      const snap = () => cv.toDataURL();
      const frames = new Set();
      for (let i = 0; i < 14; i++) { frames.add(snap()); await wait(190); }
      return { distinct: frames.size, stillReading: window.Moe.pixelState().reading };
    })()`);
    // a touch (single click) stops the reading pose again
    await js(`(() => {
      const cv = document.querySelector('#pixelCanvas');
      const mk = (type) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 43, pointerType: 'mouse', screenX: 400, screenY: 300, clientX: 60, clientY: 200 });
      cv.dispatchEvent(mk('pointerdown'));
      cv.dispatchEvent(mk('pointerup'));
      return true;
    })()`);
    await sleep(420);
    pxRead.afterTouch = await js(`(() => {
      const s = window.Moe.pixelState();
      return { reading: s.reading, held: s.held, falling: s.falling, character: s.character };
    })()`);
    // and the menu offers "Read her book" again once she has stood back up
    pxRead.toggleLabel = (await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return true;
    })()`), ((lastPixelMenu && lastPixelMenu.labels) || []).find((l) => /Read her book/i.test(l)) || '');
    // ---- Claude's spawnable bookshelf: spawn it from her pixel menu, watch
    // her reach up and pull out a brand-new book (Hegel & friends), check the
    // new cover colour + title line and put the shelf away again
    const shelfBookBefore = await js(`window.Moe.pixelState().book`);
    await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return true;
    })()`);
    const shelfTpl = (lastPixelMenu && lastPixelMenu.template) || [];
    const shelfMenuItem = shelfTpl.find((i) => /Spawn bookshelf/i.test(i.label || ''));
    pxRead.bookshelf = { hasSpawnItem: !!shelfMenuItem, bookBefore: shelfBookBefore };
    if (shelfMenuItem && typeof shelfMenuItem.click === 'function') shelfMenuItem.click();
    await sleep(2950);
    pxRead.bookshelf.state = await js(`(() => {
      const S = window.Moe.state;
      const s = window.Moe.pixelState();
      const stored = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}');
      const books = window.Moe.pixelBooks || [];
      const cv = document.querySelector('#pixelCanvas');
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      let wood = 0;
      const shelfCols = [[185, 119, 72], [138, 82, 46], [221, 176, 124], [207, 148, 96], [143, 90, 52]];
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 200) continue;
        if (shelfCols.some((c) => d[i] === c[0] && d[i + 1] === c[1] && d[i + 2] === c[2])) wood++;
      }
      const book = books.find((b) => b.id === s.book) || {};
      return {
        shelf: s.shelf, storedShelf: stored.bookshelf === true, prop: s.prop,
        pull: s.pull, pullT: s.pullT, book: s.book, bookTitle: s.bookTitle,
        changed: s.book !== ${JSON.stringify(shelfBookBefore)}, bookKnown: !!book.id,
        bubble: s.bubbleText,
        lineOk: s.bubble === true && (s.bubbleText.includes(s.bookTitle) || s.bubbleText.includes(book.author || '')),
        wood: wood, books: books.length, hegel: books.filter((b) => b.author === 'Hegel').length,
        reading: s.reading, held: s.held, pixel: document.body.classList.contains('pixel'),
      };
    })()`);
    pxRead.bookshelf.window = {
      exists: !!(shelfWin && !shelfWin.isDestroyed()),
      visible: !!(shelfWin && !shelfWin.isDestroyed() && shelfWin.isVisible()),
      bounds: shelfWin && !shelfWin.isDestroyed() ? shelfWin.getBounds() : null,
      owner: shelfOwner ? shelfOwner.id : '',
      shelfX: primaryPet.state.shelfX,
      petX: PIXEL.x,
      target: PIXEL.targetX,
      propPixels: shelfWin && !shelfWin.isDestroyed() ? await shelfWin.webContents.executeJavaScript(`(() => {
        const cv = document.querySelector('#pixelCanvas');
        const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
        const cols = [[185, 119, 72], [138, 82, 46], [221, 176, 124], [207, 148, 96], [143, 90, 52]];
        let n = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 200) continue;
          if (cols.some((c) => d[i] === c[0] && d[i + 1] === c[1] && d[i + 2] === c[2])) n++;
        }
        return n;
      })()`, true) : 0,
    };
    await capture('24-pixel-claude-bookshelf.png');
    // ---- the bookshelf stays fixed where it was spawned; Claude walks away,
    // then walks back to it to pull another book
    const shelfBookBeforeWalk = await js(`window.Moe.pixelState().book`);
    await sleep(1900);
    const walkStartX = PIXEL.x;
    const waWalk = screen.getDisplayMatching({ x: Math.round(PIXEL.x), y: Math.round(PIXEL.y), width: SIZES.pixel.width, height: SIZES.pixel.height }).workArea;
    const roomRight = waWalk.x + waWalk.width - SIZES.pixel.width - PIXEL.x;
    const roomLeft = PIXEL.x - waWalk.x;
    const dirAway = roomRight >= 160 ? 1 : -1;
    const distAway = Math.min(150, dirAway > 0 ? roomRight : roomLeft);
    await js(`window.desktop.pixelWalk(${dirAway}, ${distAway}, 150); true`);
    await sleep(1220);
    const shelfAway = await js(`(() => {
      const s = window.Moe.pixelState();
      const cv = document.querySelector('#pixelCanvas');
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      const cols = [[185, 119, 72], [138, 82, 46], [221, 176, 124], [207, 148, 96], [143, 90, 52]];
      let wood = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 200) continue;
        if (cols.some((c) => d[i] === c[0] && d[i + 1] === c[1] && d[i + 2] === c[2])) wood++;
      }
      return { atShelf: s.atShelf, wood: wood, prop: s.prop, shelf: s.shelf, walking: s.walking, character: s.character };
    })()`);
    const shelfAwayBounds = shelfWin && !shelfWin.isDestroyed() ? shelfWin.getBounds() : null;
    const shelfAwayPet = { x: PIXEL.x, y: PIXEL.y, walking: PIXEL.walking, targetX: PIXEL.targetX, shelfX: PIXEL.shelfX };
    if (shelfWin && !shelfWin.isDestroyed()) {
      const img = await shelfWin.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, '24b-pixel-shelf-fixed.png'), img.toPNG());
    }
    await js(`window.Moe.pixelPullBook(); true`);
    await sleep(480);
    const shelfBackMid = { x: PIXEL.x, walking: PIXEL.walking, targetX: PIXEL.targetX, shelfX: PIXEL.shelfX, walkGoal: PIXEL.walkGoal, dir: PIXEL.dir, bounds: shelfWin && !shelfWin.isDestroyed() ? shelfWin.getBounds() : null };
    await sleep(2250);
    pxRead.bookshelf.walk = {
      away: shelfAway, awayPet: shelfAwayPet, awayBounds: shelfAwayBounds,
      back: shelfBackMid,
      state: await js(`(() => {
        const s = window.Moe.pixelState();
        const books = window.Moe.pixelBooks || [];
        const book = books.find((b) => b.id === s.book) || {};
        return {
          x: 0, pull: s.pull, pullT: s.pullT, book: s.book, bookTitle: s.bookTitle,
          changedAgain: s.book !== ${JSON.stringify(shelfBookBeforeWalk)},
          bubble: s.bubbleText,
          lineOk: s.bubble === true && (s.bubbleText.includes(s.bookTitle) || s.bubbleText.includes(book.author || '')),
          atShelf: s.atShelf,
        };
      })()`),
      petX: PIXEL.x, shelfX: PIXEL.shelfX,
      bounds: shelfWin && !shelfWin.isDestroyed() ? shelfWin.getBounds() : null,
    };
    pxRead.bookshelf.walk.shelfFixed = !!(shelfAwayBounds && shelfBackMid && shelfBackMid.bounds &&
      shelfAwayBounds.x === shelfBackMid.bounds.x && shelfAwayBounds.y === shelfBackMid.bounds.y &&
      pxRead.bookshelf.window.bounds && shelfAwayBounds.x === pxRead.bookshelf.window.bounds.x);
    pxRead.bookshelf.walk.walkedAway = Math.abs(shelfAwayPet.x - walkStartX) > 40 && !shelfAwayPet.walking;
    pxRead.bookshelf.walk.walkedBack = shelfBackMid.walking === true && shelfBackMid.targetX === shelfBackMid.shelfX &&
      Math.abs(shelfBackMid.x - shelfBackMid.shelfX) < Math.abs(shelfAwayPet.x - shelfBackMid.shelfX) - 4;
    pxRead.bookshelf.walk.pulledAgain = !!(pxRead.bookshelf.walk.state.pull && pxRead.bookshelf.walk.state.changedAgain && pxRead.bookshelf.walk.state.lineOk);
    await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return true;
    })()`);
    pxRead.bookshelf.putLabel = ((lastPixelMenu && lastPixelMenu.labels) || []).find((l) => /Put bookshelf away/i.test(l)) || '';
    pxRead.bookshelf.pullLabel = ((lastPixelMenu && lastPixelMenu.labels) || []).find((l) => /Pull a new book/i.test(l)) || '';
    const shelfTpl2 = (lastPixelMenu && lastPixelMenu.template) || [];
    const shelfOffItem = shelfTpl2.find((i) => /Put bookshelf away/i.test(i.label || ''));
    if (shelfOffItem && typeof shelfOffItem.click === 'function') shelfOffItem.click();
    await sleep(380);
    pxRead.bookshelf.off = await js(`(() => {
      const s = window.Moe.pixelState();
      return {
        shelf: s.shelf, stored: JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}').bookshelf === true,
        prop: s.prop, pull: s.pull, reading: s.reading, character: s.character,
      };
    })()`);
    pxRead.bookshelf.off.windowGone = !shelfWin && !shelfOwner && PIXEL.shelfX === null;
    await sleep(120);
    await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return true;
    })()`);
    const claudeTpl2 = (lastPixelMenu && lastPixelMenu.template) || [];
    const companionItem2 = claudeTpl2.find((i) => /Companion/i.test(i.label || ''));
    const moeMenuItem = companionItem2 && Array.isArray(companionItem2.submenu) ? companionItem2.submenu.find((i) => /DeepSeek Moe/i.test(i.label || '')) : null;
    if (moeMenuItem && typeof moeMenuItem.click === 'function') moeMenuItem.click();
    await sleep(520);
    const pxBackMoe = await js(`(() => {
      const S = window.Moe.state;
      const s = window.Moe.pixelState();
      return {
        character: s.character, stateChar: window.Moe.getCharacter(), outfit: s.outfit, brand: document.querySelector('#brandName').textContent,
        bubble: s.bubbleText, stored: (JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}')).character,
        tailHang: s.tailHang, tailClass: document.querySelector('#pixelPet').classList.contains('tail-hang'),
        headPat: s.headPat,
      };
    })()`);
    pxMenu.persona = pxPersona;
    pxMenu.claudePersona = pxClaudePersona;
    pxMenu.claude = pxClaude;
    pxMenu.claudeHead = pxClaudeHead;
    pxMenu.claudeMenu = pxClaudeMenu;
    pxMenu.claudeMenuPat = pxClaudeMenuPat;
    pxMenu.gemini = pxGemini;
    pxMenu.geminiMenu = pxGeminiMenu;
    pxMenu.geminiHead = pxGeminiHead;
    pxMenu.read = pxRead;
    // opt-in mischief: "Annoy me for attention" toggle persists, her taskbar-tap
    // animation plays and the main process records the (simulated in smoke) action
    pxMenu.mischief = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      window.Moe.setMischief(true);
      await wait(140);
      const on = window.Moe.pixelState();
      const storedOn = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}').mischief;
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      const started = window.Moe.pixelMischiefNow('open', { force: true });
      await wait(720);
      const during = window.Moe.pixelState();
      return {
        started: !!started, toggleOn: on.mischief === true, storedOn: storedOn === true,
        annoy: during.annoy, annoyT: during.annoyT, bubble: during.bubbleText,
        lineOk: (window.Moe.pixelAnnoyLines.open || []).includes(during.bubbleText),
      };
    })()`);
    pxMenu.mischief.menuHas = ((lastPixelMenu && lastPixelMenu.labels) || []).some((l) => /Annoy me for attention/i.test(l));
    pxMenu.mischief.menuChecked = !!(lastPixelMenu && lastPixelMenu.mischief);
    await capture('23-pixel-mischief.png');
    pxMenu.mischief.history = mischiefHistory.slice();
    pxMenu.mischief.simulatedOpen = mischiefHistory.some((h) => h.kind === 'open' && h.action === 'open');
    pxMenu.mischief.off = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      window.Moe.setMischief(false);
      await wait(140);
      const s = window.Moe.pixelState();
      return { mischief: s.mischief, stored: JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}').mischief, blocked: window.Moe.pixelMischiefNow('open') };
    })()`);
    // ---- Moe's spawnable pool: spawn it from her pixel menu, she sits in the
    // water paddling with ripples + a rubber duck, then drain it again
    await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return true;
    })()`);
    const poolTpl = (lastPixelMenu && lastPixelMenu.template) || [];
    const poolMenuItem = poolTpl.find((i) => /Spawn pool/i.test(i.label || ''));
    pxMenu.pool = { hasSpawnItem: !!poolMenuItem };
    if (poolMenuItem && typeof poolMenuItem.click === 'function') poolMenuItem.click();
    await sleep(620);
    pxMenu.pool.state = await js(`(() => {
      const S = window.Moe.state;
      const s = window.Moe.pixelState();
      const stored = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}');
      const cv = document.querySelector('#pixelCanvas');
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      let water = 0, pink = 0, yellow = 0;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
        if (a < 200) continue;
        if (r === 111 && g === 211 && b === 242) water++;
        if (r === 255 && g === 157 && b === 179) pink++;
        if (r === 255 && g === 224 && b === 102) yellow++;
      }
      return {
        pool: s.pool, storedPool: stored.pool === true, prop: s.prop, character: s.character,
        swim: s.swim, swimT: s.swimT, bubble: s.bubbleText,
        lineOk: s.bubble === true && (window.Moe.pixelPoolLines || []).includes(s.bubbleText),
        water: water, pink: pink, yellow: yellow, pixel: document.body.classList.contains('pixel'),
        walking: s.walking, held: s.held,
      };
    })()`);
    await capture('25-pixel-moe-pool.png');
    pxMenu.pool.anim = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      const frames = new Set();
      for (let i = 0; i < 8; i++) { frames.add(cv.toDataURL()); await wait(150); }
      const s = window.Moe.pixelState();
      return { distinct: frames.size, stillSwimming: s.swim === true && s.walking === false };
    })()`);
    await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return true;
    })()`);
    pxMenu.pool.swimLabel = ((lastPixelMenu && lastPixelMenu.labels) || []).find((l) => /Go for a swim/i.test(l)) || '';
    pxMenu.pool.drainLabel = ((lastPixelMenu && lastPixelMenu.labels) || []).find((l) => /Drain pool/i.test(l)) || '';
    const poolTpl2 = (lastPixelMenu && lastPixelMenu.template) || [];
    const poolOffItem = poolTpl2.find((i) => /Drain pool/i.test(i.label || ''));
    if (poolOffItem && typeof poolOffItem.click === 'function') poolOffItem.click();
    await sleep(420);
    pxMenu.pool.off = await js(`(() => {
      const s = window.Moe.pixelState();
      return {
        pool: s.pool, stored: JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}').pool === true,
        prop: s.prop, swim: s.swim, character: s.character,
      };
    })()`);
    // ---- app awareness (v1.20.0): synthetic foreground apps only — the real
    // local watcher never runs during the self-test. Checks the setting +
    // pixel-menu toggle, companion/personality line packs (including jealous
    // yandere rival-AI lines), reactions for own AI / rival AI / coding / game /
    // YouTube / social, sleeping + disabled suppression, main's classifier and
    // own-vs-rival logic, the actual main->renderer pixel-react-app path,
    // no-cooldown rapid reactions (including the same app twice in a row) and
    // captures Moe reacting to DeepSeek opening.
    const appAware = {};
    appAware.renderer = await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      window.Moe.setAppAwareness(true);
      window.Moe.setPersonality('deredere');
      await wait(180);
      const storedOn = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}').appAwareness;
      const seg = document.querySelector('#setAppAware');
      const segOn = !!(seg && seg.querySelector('button[data-v="on"]').classList.contains('on'));
      const own = window.Moe.appReact({ category: 'ai', aiId: 'deepseek', appId: 'deepseek', label: 'DeepSeek', own: true, rival: false });
      await wait(170);
      const sOwn = window.Moe.pixelState();
      const ownLines = window.Moe.appReactLines('moe', 'aiOwn', 'deredere');
      const fill = (arr, label) => (arr || []).map((l) => l.replace(/\\{app\\}/g, label));
      window.Moe.setPersonality('yandere');
      await wait(130);
      const rival = window.Moe.appReact({ category: 'ai', aiId: 'claude', appId: 'claude', label: 'Claude', own: false, rival: true });
      await wait(170);
      const sRival = window.Moe.pixelState();
      const yLines = window.Moe.appReactLines('moe', 'aiRival', 'yandere');
      window.Moe.setPersonality('deredere');
      await wait(130);
      const coding = window.Moe.appReact({ category: 'coding', appId: 'code', label: 'VS Code' });
      await wait(170);
      const sCoding = window.Moe.pixelState();
      const codingLines = window.Moe.appReactLines('moe', 'coding', 'deredere');
      const game = window.Moe.appReact({ category: 'game', appId: 'game', label: 'a game' });
      await wait(170);
      const sGame = window.Moe.pixelState();
      const gameLines = window.Moe.appReactLines('moe', 'game', 'deredere');
      const video = window.Moe.appReact({ category: 'video', appId: 'youtube', label: 'YouTube' });
      await wait(170);
      const sVideo = window.Moe.pixelState();
      const videoLines = window.Moe.appReactLines('moe', 'video', 'deredere');
      const social = window.Moe.appReact({ category: 'social', appId: 'discord', label: 'Discord' });
      await wait(170);
      const sSocial = window.Moe.pixelState();
      const socialLines = window.Moe.appReactLines('moe', 'social', 'deredere');
      const cats = ['aiOwn', 'aiRival', 'coding', 'game', 'video', 'social'];
      const poolsOk = ['moe', 'claude', 'gemini'].every((c) => cats.every((k) => (window.Moe.appReactLines(c, k, 'deredere') || []).length >= 3));
      const yandereOk = ['moe', 'claude', 'gemini'].every((c) => {
        const ys = window.Moe.appReactLines(c, 'aiRival', 'yandere') || [];
        return ys.length >= 2 && ys.some((l) => /instead of me/i.test(l));
      });
      const ownPoolsOk = ['moe', 'claude', 'gemini'].every((c) => (window.Moe.appReactLines(c, 'aiOwn', 'deredere') || []).some((l) => /\\{app\\}/.test(l)));
      // quiet while napping: no reaction, then wake up again
      window.desktop.pixelNap(0);
      await wait(450);
      const sleepReact = window.Moe.appReact({ category: 'video', appId: 'youtube', label: 'YouTube' });
      const sSleep = window.Moe.pixelState();
      window.desktop.pixelTouch();
      await wait(560);
      const sWake = window.Moe.pixelState();
      // toggling the setting off suppresses reactions and persists
      window.Moe.setAppAwareness(false);
      await wait(140);
      const offReact = window.Moe.appReact({ category: 'coding', appId: 'code', label: 'VS Code' });
      const sOff = window.Moe.pixelState();
      const storedOff = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}').appAwareness;
      const segOff = !!(seg && seg.querySelector('button[data-v="off"]').classList.contains('on'));
      window.Moe.setAppAwareness(true);
      await wait(140);
      const storedBack = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}').appAwareness;
      const segBack = !!(seg && seg.querySelector('button[data-v="on"]').classList.contains('on'));
      return {
        storedOn: storedOn !== false, segOn,
        own: { ok: own.ok === true, line: own.line, bubble: sOwn.bubbleText, lineOk: fill(ownLines, 'DeepSeek').includes(own.line) && sOwn.bubbleText === own.line, app: own.app, own: own.own, rival: own.rival, companion: own.companion, personality: own.personality, reaction: !!sOwn.reaction, recorded: !!(sOwn.appReact && sOwn.appReact.line === own.line), appAwareness: sOwn.appAwareness },
        rival: { ok: rival.ok === true, line: rival.line, bubble: sRival.bubbleText, lineOk: fill(yLines, 'Claude').includes(rival.line) && sRival.bubbleText === rival.line, app: rival.app, own: rival.own, rival: rival.rival, personality: rival.personality, hasInstead: yLines.some((l) => /instead of me/i.test(l)), saysClaude: rival.line.includes('Claude'), reaction: !!sRival.reaction, recorded: !!(sRival.appReact && sRival.appReact.rival === true && sRival.appReact.personality === 'yandere') },
        coding: { ok: coding.ok === true, line: coding.line, lineOk: fill(codingLines, 'VS Code').includes(coding.line) && sCoding.bubbleText === coding.line, app: coding.app, reaction: !!sCoding.reaction },
        game: { ok: game.ok === true, line: game.line, lineOk: fill(gameLines, 'a game').includes(game.line) && sGame.bubbleText === game.line, app: game.app },
        video: { ok: video.ok === true, line: video.line, lineOk: fill(videoLines, 'YouTube').includes(video.line) && sVideo.bubbleText === video.line, app: video.app },
        social: { ok: social.ok === true, line: social.line, lineOk: fill(socialLines, 'Discord').includes(social.line) && sSocial.bubbleText === social.line, app: social.app },
        poolsOk, yandereOk, ownPoolsOk,
        sleep: { ok: sleepReact.ok === false, reason: sleepReact.reason || '', sleeping: sSleep.sleeping === true, woke: sWake.sleeping === false },
        off: { ok: offReact.ok === false, reason: offReact.reason || '', appAwareness: sOff.appAwareness === false, storedOff: storedOff === false, segOff, storedBack: storedBack !== false, segBack },
      };
    })()`);
    // pixel menu gets the "React to what I'm doing" checkbox and toggles it
    await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cv = document.querySelector('#pixelCanvas');
      cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await wait(240);
      return true;
    })()`);
    const appMenuTpl = (lastPixelMenu && lastPixelMenu.template) || [];
    appAware.menuHas = ((lastPixelMenu && lastPixelMenu.labels) || []).some((l) => /React to what I'm doing/i.test(l));
    appAware.menuChecked = !!(lastPixelMenu && lastPixelMenu.appAwareness);
    const appMenuItem = appMenuTpl.find((i) => /React to what I'm doing/i.test(i.label || ''));
    if (appMenuItem && typeof appMenuItem.click === 'function') appMenuItem.click();
    await sleep(360);
    appAware.menuOff = await js(`(() => {
      const s = window.Moe.pixelState();
      const stored = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}');
      const seg = document.querySelector('#setAppAware');
      return { appAwareness: s.appAwareness, stored: stored.appAwareness, segOff: !!(seg && seg.querySelector('button[data-v="off"]').classList.contains('on')) };
    })()`);
    appAware.menuOff.mainEnabled = !!appWatchEnabled;
    await js(`window.Moe.setAppAwareness(true); true`);
    await sleep(240);
    appAware.reOn = await js(`(() => {
      const s = window.Moe.pixelState();
      const stored = JSON.parse(localStorage.getItem('deepseek-moe:v1') || '{}');
      return { appAwareness: s.appAwareness, stored: stored.appAwareness };
    })()`);
    appAware.reOn.mainEnabled = !!appWatchEnabled;
    // main's classifier + per-companion own/rival ownership (pure, synthetic)
    const appCls = {
      deepseek: classifyApp('DeepSeek', 'DeepSeek', 'DeepSeek'),
      harness: classifyApp('DeepSeek', 'DeepSeek Harness - project', 'DeepSeek Harness'),
      claude: classifyApp('claude', 'Claude', 'Claude'),
      claudeCode: classifyApp('WindowsTerminal', 'Claude Code', 'Windows Terminal'),
      gemini: classifyApp('Gemini', 'Gemini', 'Gemini'),
      studio: classifyApp('chrome', 'Google AI Studio - Google Chrome', 'Google Chrome'),
      codex: classifyApp('codex', 'Codex', 'Codex'),
      chatgpt: classifyApp('ChatGPT', 'ChatGPT', 'ChatGPT'),
      deepai: classifyApp('DeepAI Code', 'DeepAI Code', 'DeepAI Code'),
      vscode: classifyApp('Code', 'app.js - ai-desktop-girls - Visual Studio Code', 'Visual Studio Code'),
      vscodeOops: classifyApp('Code', 'claude.js - project - Visual Studio Code', 'Visual Studio Code'),
      terminal: classifyApp('WindowsTerminal', 'PowerShell 7', 'Windows Terminal'),
      minecraft: classifyApp('javaw', 'Minecraft 1.21', 'Java'),
      steamGame: classifyApp('cs2', 'Counter-Strike 2', 'Counter-Strike 2'),
      youtube: classifyApp('opera', '(385) D-Day vs Barbarossa - YouTube - Opera', 'Opera GX Internet Browser'),
      twitch: classifyApp('chrome', 'Twitch', 'Google Chrome'),
      discord: classifyApp('Discord', 'Discord', 'Discord'),
      reddit: classifyApp('firefox', 'reddit - Firefox', 'Mozilla Firefox'),
      ownApp: classifyApp('DeepSeek Moe', 'DeepSeek Moe', 'DeepSeek Moe'),
      explorer: classifyApp('explorer', 'Downloads', 'File Explorer'),
      unknown: classifyApp('Calculator', 'Calculator', 'Calculator'),
    };
    appAware.classify = {
      deepseek: { category: appCls.deepseek && appCls.deepseek.category, aiId: appCls.deepseek && appCls.deepseek.aiId, label: appCls.deepseek && appCls.deepseek.label },
      harness: { category: appCls.harness && appCls.harness.category, aiId: appCls.harness && appCls.harness.aiId, label: appCls.harness && appCls.harness.label },
      claude: { category: appCls.claude && appCls.claude.category, aiId: appCls.claude && appCls.claude.aiId },
      claudeCode: { category: appCls.claudeCode && appCls.claudeCode.category, aiId: appCls.claudeCode && appCls.claudeCode.aiId, label: appCls.claudeCode && appCls.claudeCode.label },
      gemini: { category: appCls.gemini && appCls.gemini.category, aiId: appCls.gemini && appCls.gemini.aiId },
      studio: { category: appCls.studio && appCls.studio.category, aiId: appCls.studio && appCls.studio.aiId, label: appCls.studio && appCls.studio.label },
      codex: { category: appCls.codex && appCls.codex.category, aiId: appCls.codex && appCls.codex.aiId },
      chatgpt: { category: appCls.chatgpt && appCls.chatgpt.category, aiId: appCls.chatgpt && appCls.chatgpt.aiId, label: appCls.chatgpt && appCls.chatgpt.label },
      deepai: { category: appCls.deepai && appCls.deepai.category, aiId: appCls.deepai && appCls.deepai.aiId, label: appCls.deepai && appCls.deepai.label },
      vscode: { category: appCls.vscode && appCls.vscode.category, label: appCls.vscode && appCls.vscode.label },
      vscodeOops: { category: appCls.vscodeOops && appCls.vscodeOops.category },
      terminal: { category: appCls.terminal && appCls.terminal.category, label: appCls.terminal && appCls.terminal.label },
      minecraft: { category: appCls.minecraft && appCls.minecraft.category },
      steamGame: { category: appCls.steamGame && appCls.steamGame.category },
      youtube: { category: appCls.youtube && appCls.youtube.category, label: appCls.youtube && appCls.youtube.label },
      twitch: { category: appCls.twitch && appCls.twitch.category, label: appCls.twitch && appCls.twitch.label },
      discord: { category: appCls.discord && appCls.discord.category, label: appCls.discord && appCls.discord.label },
      reddit: { category: appCls.reddit && appCls.reddit.category, label: appCls.reddit && appCls.reddit.label },
      ownApp: appCls.ownApp,
      explorer: appCls.explorer,
      unknown: appCls.unknown,
    };
    const appOwn = (id, info) => appInfoForPet({ id }, info);
    appAware.ownership = {
      moeDeepseek: (() => { const x = appOwn('moe', appCls.deepseek); return { own: x.own, rival: x.rival }; })(),
      moeClaude: (() => { const x = appOwn('moe', appCls.claude); return { own: x.own, rival: x.rival }; })(),
      claudeOwn: (() => { const x = appOwn('claude', appCls.claude); return { own: x.own, rival: x.rival }; })(),
      claudeDeepseek: (() => { const x = appOwn('claude', appCls.deepseek); return { own: x.own, rival: x.rival }; })(),
      geminiOwn: (() => { const x = appOwn('gemini', appCls.gemini); return { own: x.own, rival: x.rival }; })(),
      geminiCodex: (() => { const x = appOwn('gemini', appCls.codex); return { own: x.own, rival: x.rival }; })(),
    };
    // actual main -> renderer pixel-react-app path. Cooldowns were removed in
    // v1.21.0: an immediate repeat of the same app and an immediate different
    // app both send fresh reactions (only renderer quiet states like naps block).
    appAware.send = maybeReactToApp(appCls.deepseek, { force: true });
    await sleep(400);
    appAware.mainSend = await js(`(() => {
      const s = window.Moe.pixelState();
      const ownLines = (window.Moe.appReactLines('moe', 'aiOwn', 'deredere') || []).map((l) => l.replace(/\\{app\\}/g, 'DeepSeek'));
      return {
        bubble: s.bubbleText, bubbleShown: s.bubble === true,
        lineOk: s.bubble === true && ownLines.includes(s.bubbleText),
        recordOk: !!(s.appReact && s.appReact.source === 'main' && s.appReact.label === 'DeepSeek' && s.appReact.own === true && ownLines.includes(s.appReact.line)),
        reaction: !!s.reaction, personality: s.personality, character: s.character,
        pixel: document.body.classList.contains('pixel'),
      };
    })()`);
    await capture('34-pixel-app-react.png');
    appAware.repeat = maybeReactToApp(appCls.deepseek);
    await sleep(360);
    appAware.repeatSend = await js(`(() => {
      const s = window.Moe.pixelState();
      const ownLines = (window.Moe.appReactLines('moe', 'aiOwn', 'deredere') || []).map((l) => l.replace(/\\{app\\}/g, 'DeepSeek'));
      return {
        bubbleShown: s.bubble === true,
        lineOk: s.bubble === true && ownLines.includes(s.bubbleText),
        recordOk: !!(s.appReact && s.appReact.source === 'main' && s.appReact.label === 'DeepSeek' && s.appReact.category === 'ai'),
        reaction: !!s.reaction, personality: s.personality,
      };
    })()`);
    appAware.repeatOther = maybeReactToApp(appCls.vscode);
    await sleep(360);
    appAware.repeatOtherSend = await js(`(() => {
      const s = window.Moe.pixelState();
      const codingLines = (window.Moe.appReactLines('moe', 'coding', 'deredere') || []).map((l) => l.replace(/\\{app\\}/g, 'VS Code'));
      return {
        bubbleShown: s.bubble === true,
        lineOk: s.bubble === true && codingLines.includes(s.bubbleText),
        recordOk: !!(s.appReact && s.appReact.source === 'main' && s.appReact.label === 'VS Code' && s.appReact.category === 'coding'),
        reaction: !!s.reaction,
      };
    })()`);
    pxMenu.appAware = appAware;

    // ---- duo pixel mode: invite Claude, verify she spawns as a second pixel
    // companion with her own window, have the two of them talk to each other
    // (all four lines appear in the right window's speech bubble, both face
    // each other, listener hides her bubble), then send Claude home
    pxMenu.duo = await (async () => {
      const out = {};
      await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const cv = document.querySelector('#pixelCanvas');
        cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
        await wait(240);
        return true;
      })()`);
      const tplD = (lastPixelMenu && lastPixelMenu.template) || [];
      const inviteItem = tplD.find((i) => /^Invite Claude to pixel mode/i.test(i.label || ''));
      out.inviteLabel = (lastPixelMenu && lastPixelMenu.inviteLabel) || '';
      out.hasInvite = !!inviteItem;
      const histBefore = DUO.history.length;
      const t0 = Date.now();
      if (inviteItem && typeof inviteItem.click === 'function') inviteItem.click();
      let waited = 0;
      while ((!buddyPet || !buddyPet.ready) && waited < 12000) { await sleep(150); waited += 150; }
      out.spawnMs = waited;
      out.buddySpawned = !!buddyPet;
      if (!buddyPet) return out;
      await sleep(500);
      out.duoToken = buddyPet.state.ready === true;
      out.buddyBounds = buddyPet.win.getBounds();
      out.moeBounds = win.getBounds();
      out.autoScheduled = DUO.nextAt > Date.now();
      out.buddy = await buddyPet.win.webContents.executeJavaScript(`(() => {
        const s = window.Moe.pixelState();
        const cv = document.querySelector('#pixelCanvas');
        const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
        let orange = 0, blue = 0;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
          if (a < 200) continue;
          if (r > 200 && g > 90 && g < 180 && b < 110) orange++;
          if (b > 170 && r < 130) blue++;
        }
        return {
          pixel: document.body.classList.contains('pixel'), busyClass: document.body.classList.contains('compact'),
          character: s.character, active: s.active, buddy: s.buddy, isBuddy: window.Moe.isBuddy === true,
          outfit: s.outfit, bubble: s.bubbleText, walking: s.walking, sleeping: s.sleeping,
          orange, blue, viewport: [window.innerWidth, window.innerHeight],
        };
      })()`, true);
      await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const cv = document.querySelector('#pixelCanvas');
        cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
        await wait(240);
        return true;
      })()`);
      const tplD2 = (lastPixelMenu && lastPixelMenu.template) || [];
      out.chatLabel = (lastPixelMenu && lastPixelMenu.duoChatLabel) || '';
      out.sendHomeLabel = (lastPixelMenu && lastPixelMenu.sendHomeLabel) || '';
      const chatItem = tplD2.find((i) => /^Chat with Claude/i.test(i.label || ''));
      out.hasChatItem = !!chatItem;
      if (chatItem && typeof chatItem.click === 'function') chatItem.click();
      let actWait = 0;
      while (!DUO.active && actWait < 3000) { await sleep(100); actWait += 100; }
      out.started = DUO.active;
      out.startMs = actWait;
      const seen = [];
      let hidListener = false;
      let captured = false;
      while (Date.now() - t0 < 34000) {
        if (DUO.active && DUO.turn) {
          const cur = DUO.turn;
          const speaker = petForChar(cur.who);
          const listener = speaker === primaryPet ? buddyPet : primaryPet;
          if (speaker && speaker.win && !speaker.win.isDestroyed()) {
            const s = await speaker.win.webContents.executeJavaScript('window.Moe.pixelState()', true);
            if (s.bubble && s.bubbleText === cur.text && s.duo) {
              if (!seen.some((x) => x.index === cur.index)) {
                seen.push({ index: cur.index, who: cur.who, text: cur.text, bubble: s.bubbleText, dir: s.dir, duo: s.duo });
              }
              if (listener && listener.win && !listener.win.isDestroyed() && !hidListener) {
                const ls = await listener.win.webContents.executeJavaScript('window.Moe.pixelState()', true);
                if (!ls.bubble) hidListener = true;
              }
              if (!captured && seen.length === 1) {
                captured = true;
                try {
                  const pi = await win.webContents.capturePage();
                  fs.writeFileSync(path.join(outDir, '26-pixel-duo-moe.png'), pi.toPNG());
                  const bi = await buddyPet.win.webContents.capturePage();
                  fs.writeFileSync(path.join(outDir, '27-pixel-duo-claude.png'), bi.toPNG());
                } catch (err) { /* ignore */ }
              }
            }
          }
        }
        if (DUO.history.length > histBefore && !DUO.active) break;
        await sleep(170);
      }
      out.seen = seen;
      out.hiddenListener = hidListener;
      out.last = DUO.last ? {
        talkIdx: DUO.last.talkIdx, turns: DUO.last.turns, lines: DUO.last.lines,
        aborted: DUO.last.aborted, duration: DUO.last.duration, manual: DUO.last.manual,
      } : null;
      out.allSpoke = !!(DUO.last && DUO.last.turns === 4 && seen.length === 4 &&
        seen.every((x) => x.bubble === DUO.last.lines[x.index].text && (x.dir === 1 || x.dir === -1)));
      await sleep(400);
      out.afterMoe = await win.webContents.executeJavaScript(`(() => { const s = window.Moe.pixelState(); return { duo: s.duo, character: s.character, bubble: s.bubbleText, active: s.active }; })()`, true);
      out.afterClaude = await buddyPet.win.webContents.executeJavaScript(`(() => { const s = window.Moe.pixelState(); return { duo: s.duo, character: s.character, bubble: s.bubbleText, active: s.active }; })()`, true);
      await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const cv = document.querySelector('#pixelCanvas');
        cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
        await wait(240);
        return true;
      })()`);
      const tplSend = (lastPixelMenu && lastPixelMenu.template) || [];
      const sendItem = tplSend.find((i) => /^Send Claude home/i.test(i.label || ''));
      out.hasSendHomeItem = !!sendItem;
      if (sendItem && typeof sendItem.click === 'function') sendItem.click();
      await sleep(520);
      out.home = await js(`(() => {
        const s = window.Moe.pixelState();
        return { character: s.character, active: s.active, pixel: s.pixel, shelf: s.shelf };
      })()`);
      out.home.buddyGone = !buddyPet;
      out.home.duoActive = DUO.active;
      out.home.remaining = PIXEL.timer !== 0 && win.isVisible();
      return out;
    })();

    // ---- duo pixel mode with Gemini: invite her from Moe's menu, verify the
    // buddy window is Gemini (silver/blue sprite), the pair uses the Moe↔Gemini
    // conversation, all four lines appear, then send Gemini home.
    pxMenu.duoGemini = await (async () => {
      const out = {};
      await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const cv = document.querySelector('#pixelCanvas');
        cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
        await wait(240);
        return true;
      })()`);
      const tplD = (lastPixelMenu && lastPixelMenu.template) || [];
      const inviteItem = tplD.find((i) => /^Invite Gemini to pixel mode/i.test(i.label || ''));
      out.hasInvite = !!inviteItem;
      if (!inviteItem) return out;
      const histBefore = DUO.history.length;
      const t0 = Date.now();
      if (typeof inviteItem.click === 'function') inviteItem.click();
      let waited = 0;
      while ((!buddyPet || !buddyPet.ready) && waited < 12000) { await sleep(150); waited += 150; }
      out.spawnMs = waited;
      out.buddySpawned = !!buddyPet && buddyPet.id === 'gemini';
      if (!buddyPet) return out;
      await sleep(500);
      out.buddy = await buddyPet.win.webContents.executeJavaScript(`(() => {
        const s = window.Moe.pixelState();
        const cv = document.querySelector('#pixelCanvas');
        const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
        let silver = 0, blue = 0;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
          if (a < 200) continue;
          if (r > 215 && g > 220 && b > 230) silver++;
          if (b > 140 && r < 140 && g < 185) blue++;
        }
        return {
          pixel: document.body.classList.contains('pixel'), character: s.character, active: s.active,
          buddy: s.buddy, isBuddy: window.Moe.isBuddy === true, outfit: s.outfit, bubble: s.bubbleText,
          silver, blue, viewport: [window.innerWidth, window.innerHeight],
        };
      })()`, true);
      await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const cv = document.querySelector('#pixelCanvas');
        cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
        await wait(240);
        return true;
      })()`);
      const tplD2 = (lastPixelMenu && lastPixelMenu.template) || [];
      out.chatLabel = (lastPixelMenu && lastPixelMenu.duoChatLabel) || '';
      out.sendHomeLabel = (lastPixelMenu && lastPixelMenu.sendHomeLabel) || '';
      const chatItem = tplD2.find((i) => /^Chat with Gemini/i.test(i.label || ''));
      out.hasChatItem = !!chatItem;
      if (chatItem && typeof chatItem.click === 'function') chatItem.click();
      let actWait = 0;
      while (!DUO.active && actWait < 3500) { await sleep(100); actWait += 100; }
      out.started = DUO.active;
      // Give the conversation its own window: spawning the buddy can eat most
      // of t0 on slower machines before the first line is even spoken.
      const tChat = Date.now();
      const seen = [];
      let captured = false;
      while (Date.now() - tChat < 30000) {
        if (DUO.active && DUO.turn) {
          const cur = DUO.turn;
          const speaker = petForChar(cur.who);
          if (speaker && speaker.win && !speaker.win.isDestroyed()) {
            const s = await speaker.win.webContents.executeJavaScript('window.Moe.pixelState()', true);
            if (s.bubble && s.bubbleText === cur.text && s.duo) {
              if (!seen.some((x) => x.index === cur.index)) seen.push({ index: cur.index, who: cur.who, text: cur.text });
              if (!captured) {
                captured = true;
                try {
                  const pi = await win.webContents.capturePage();
                  fs.writeFileSync(path.join(outDir, '26b-pixel-duo-moe-gemini.png'), pi.toPNG());
                  const bi = await buddyPet.win.webContents.capturePage();
                  fs.writeFileSync(path.join(outDir, '27b-pixel-duo-gemini.png'), bi.toPNG());
                } catch (err) { /* ignore */ }
              }
            }
          }
        }
        if (DUO.history.length > histBefore && !DUO.active) break;
        await sleep(170);
      }
      out.seen = seen;
      out.lastWho = DUO.last && Array.isArray(DUO.last.lines) ? DUO.last.lines.map((l) => l.who) : [];
      out.allSpoke = !!(DUO.last && DUO.last.turns === 4 && seen.length === 4 &&
        DUO.last.lines.every((l) => l.who === 'moe' || l.who === 'gemini'));
      await sleep(400);
      await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const cv = document.querySelector('#pixelCanvas');
        cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
        await wait(240);
        return true;
      })()`);
      const tplSend = (lastPixelMenu && lastPixelMenu.template) || [];
      const sendItem = tplSend.find((i) => /^Send Gemini home/i.test(i.label || ''));
      out.hasSendHomeItem = !!sendItem;
      if (sendItem && typeof sendItem.click === 'function') sendItem.click();
      await sleep(520);
      out.home = await js(`(() => {
        const s = window.Moe.pixelState();
        return { character: s.character, active: s.active, pixel: s.pixel };
      })()`);
      out.home.buddyGone = !buddyPet;
      out.home.duoActive = DUO.active;
      return out;
    })();

    // ---- v1.22.0: yandere jealousy. A yandere companion gets jealous when
    // another companion is spawned in (buddy ready) and when the user picks up a
    // different companion; non-yandere companions stay calm; a yandere buddy
    // reacts when the primary companion is picked up.
    pxMenu.jealous = await (async () => {
      const out = {};
      await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        window.Moe.setPersonality('yandere');
        await wait(120);
        const cv = document.querySelector('#pixelCanvas');
        cv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
        await wait(240);
        return true;
      })()`);
      const tplJ = (lastPixelMenu && lastPixelMenu.template) || [];
      const inviteJ = tplJ.find((i) => /^Invite Claude to pixel mode/i.test(i.label || ''));
      out.hasInvite = !!inviteJ;
      if (!inviteJ || typeof inviteJ.click !== 'function') return out;
      inviteJ.click();
      let waited = 0;
      while ((!buddyPet || !buddyPet.state.ready) && waited < 12000) { await sleep(150); waited += 150; }
      out.spawnMs = waited;
      out.buddySpawned = !!buddyPet && buddyPet.state.ready === true;
      if (!out.buddySpawned) return out;
      await sleep(950);
      out.spawn = await js(`(() => {
        const s = window.Moe.pixelState();
        const j = s.jealous || {};
        const lines = window.Moe.pixelJealousLines('spawn', j.rival);
        return {
          personality: s.personality, reason: j.reason, rival: j.rival,
          line: j.line || '', lineOk: lines.includes(j.line || ''),
          bubble: s.bubble, bubbleText: s.bubbleText, bubbleMatches: s.bubbleText === j.line,
          reaction: s.reaction,
          faceOk: !!(s.reaction && s.reaction.blush === 'max' && s.reaction.mouth === 'frown'),
        };
      })()`);
      out.buddyCalm = await buddyPet.win.webContents.executeJavaScript(`(() => {
        const s = window.Moe.pixelState();
        return { personality: s.personality, jealous: s.jealous };
      })()`, true);
      // simulate moe:drag-start picking up the other companion
      notifyJealousPickup(buddyPet);
      await sleep(420);
      out.pickup = await js(`(() => {
        const s = window.Moe.pixelState();
        const j = s.jealous || {};
        const lines = window.Moe.pixelJealousLines('pickup', j.rival);
        return {
          reason: j.reason, rival: j.rival, line: j.line || '',
          lineOk: lines.includes(j.line || ''),
          bubble: s.bubble, bubbleText: s.bubbleText, bubbleMatches: s.bubbleText === j.line,
          reaction: s.reaction,
          faceOk: !!(s.reaction && s.reaction.blush === 'max' && s.reaction.mouth === 'frown'),
        };
      })()`);
      await js(`(async () => { window.Moe.setPersonality('deredere'); await new Promise((r) => setTimeout(r, 120)); return true; })()`);
      out.deredereIgnore = await js(`(() => window.Moe.pixelJealous('pickup', 'Claude'))()`);
      await buddyPet.win.webContents.executeJavaScript(`(async () => { window.Moe.setPersonality('yandere'); await new Promise((r) => setTimeout(r, 120)); return true; })()`, true);
      notifyJealousPickup(primaryPet);
      await sleep(420);
      out.buddyPickup = await buddyPet.win.webContents.executeJavaScript(`(() => {
        const s = window.Moe.pixelState();
        const j = s.jealous || {};
        const lines = window.Moe.pixelJealousLines('pickup', j.rival);
        return {
          personality: s.personality, reason: j.reason, rival: j.rival, line: j.line || '',
          lineOk: lines.includes(j.line || ''),
          bubble: s.bubble, bubbleText: s.bubbleText,
          bubbleMatches: s.bubbleText === j.line, lineHasRival: /Moe/.test(j.line || ''),
          reaction: s.reaction,
          faceOk: !!(s.reaction && s.reaction.blush === 'max' && s.reaction.mouth === 'frown'),
        };
      })()`, true);
      await buddyPet.win.webContents.executeJavaScript(`(() => { window.Moe.setPersonality('deredere'); return true; })()`, true);
      // put the primary back into yandere mode, then despawn the buddy: now that
      // it's just her again she's happy (smiling cat face + content line)
      await js(`(async () => { window.Moe.setPersonality('yandere'); await new Promise((r) => setTimeout(r, 120)); return true; })()`);
      dismissBuddy();
      await sleep(450);
      out.despawn = await js(`(() => {
        const s = window.Moe.pixelState();
        const j = s.jealous || {};
        const lines = window.Moe.pixelJealousLines('despawn', j.rival);
        return {
          personality: s.personality, reason: j.reason, rival: j.rival, line: j.line || '',
          lineOk: lines.includes(j.line || ''),
          bubble: s.bubble, bubbleText: s.bubbleText, bubbleMatches: s.bubbleText === j.line,
          reaction: s.reaction,
          faceOk: !!(s.reaction && s.reaction.blush === 'max' && s.reaction.mouth === 'cat'),
        };
      })()`);
      out.despawn.buddyGone = !buddyPet;
      await js(`(() => { window.Moe.setPersonality('deredere'); return true; })()`);
      out.home = await js(`(() => {
        const s = window.Moe.pixelState();
        return { character: s.character, active: s.active, pixel: s.pixel, personality: s.personality };
      })()`);
      out.home.buddyGone = !buddyPet;
      return out;
    })();

    pxMenu.backMoe = pxBackMoe;

    // ---- v1.17.0: standing on an open window (tab / title bar). Uses the
    // synthetic window hook so the self-test never pokes at real desktop windows:
    // dropped onto it, walks only along its top edge, rides along when it
    // moves, and falls back to the taskbar when it closes.
    const pxPerch = await (async () => {
      const out = {};
      const before = win.getBounds();
      const wa = screen.getDisplayMatching(before).workArea;
      const winW = 380;
      const left = clampNum(before.x - 140, wa.x, wa.x + wa.width - winW);
      const top = Math.max(wa.y + 260, wa.y + Math.round(wa.height * 0.24));
      const r1 = { left, top, right: left + winW, bottom: Math.min(wa.y + wa.height - 30, top + 430), title: 'Test tab' };
      out.window = r1;
      await js(`window.desktop.pixelPerchTest({ on:true, left:${r1.left}, top:${r1.top}, right:${r1.right}, bottom:${r1.bottom}, title:'Test tab' }); true`);
      await sleep(520);
      out.landed = win.getBounds();
      out.landedOnTab = Math.abs(out.landed.y - (r1.top - 236)) <= 1 && out.landed.x >= r1.left - 1 && out.landed.x + 144 <= r1.right + 1;
      out.landedState = await js(`(() => { const s = window.Moe.pixelState(); return { perched: s.perched, perchTitle: s.perchTitle, bubble: s.bubble, bubbleText: s.bubbleText, lineOk: window.Moe.pixelPerchLines.includes(s.bubbleText), armUp: s.armUp }; })()`);
      await capture('28-pixel-perch.png');
      // walks along the tab bar, never off the window
      await js(`window.Moe.pixelWalk(-1, 500, 300); true`);
      await sleep(1100);
      out.walkLeft = win.getBounds();
      out.staysOnLeftEdge = out.walkLeft.x >= r1.left - 1 && out.walkLeft.x <= r1.left + 2 && Math.abs(out.walkLeft.y - (r1.top - 236)) <= 1;
      await js(`window.Moe.pixelWalk(1, 600, 300); true`);
      await sleep(1100);
      out.walkRight = win.getBounds();
      out.staysOnRightEdge = out.walkRight.x + 144 <= r1.right + 1 && out.walkRight.x + 144 >= r1.right - 2 && Math.abs(out.walkRight.y - (r1.top - 236)) <= 1;
      // the window moves: she rides along with it
      const dx = 36, dy = 24;
      const r2 = { left: r1.left + dx, top: r1.top + dy, right: r1.right + dx, bottom: r1.bottom + dy, title: 'Test tab' };
      await js(`window.desktop.pixelPerchTest({ on:true, left:${r2.left}, top:${r2.top}, right:${r2.right}, bottom:${r2.bottom}, title:'Test tab' }); true`);
      await sleep(260);
      out.moved = win.getBounds();
      out.followedWindow = Math.abs((out.moved.x - out.walkRight.x) - dx) <= 1 && Math.abs(out.moved.y - (r2.top - 236)) <= 1;
      // window closed / minimized: she drops back to the taskbar and lands
      await js(`window.desktop.pixelPerchTest({ on:false }); true`);
      let fell = false;
      for (let i = 0; i < 45 && !fell; i++) {
        await sleep(100);
        const b = win.getBounds();
        fell = Math.abs(b.y - pxGroundY) <= 1;
      }
      out.fallen = win.getBounds();
      out.fellToGround = fell && Math.abs(out.fallen.y - pxGroundY) <= 1;
      await sleep(250);
      out.afterFall = await js(`(() => { const s = window.Moe.pixelState(); return { perched: s.perched, perchTitle: s.perchTitle, falling: s.falling }; })()`);
      return out;
    })();

    // ---- v1.17.0: launch wave (both companions) + startup greeting animation
    const pxGreet = await (async () => {
      const out = {};
      await js(`window.Moe.pixelLaunchWave(); true`);
      await sleep(220);
      out.moeWave = await js(`(() => { const s = window.Moe.pixelState(); return { character: s.character, launchWave: s.launchWave, armUp: s.armUp, waveOff: s.waveOff }; })()`);
      await capture('29-pixel-wave.png');
      await js(`window.Moe.pixelStartup(); true`);
      await sleep(420);
      out.moeGreetEarly = await js(`(() => {
        const s = window.Moe.pixelState();
        const cv = document.querySelector('#pixelCanvas');
        const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
        let gold = 0, pink = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 200) continue;
          const r = d[i], g = d[i + 1], b = d[i + 2];
          if (r > 230 && g > 180 && b < 160) gold++;
          if (r > 240 && g > 130 && g < 200 && b > 150 && b < 215) pink++;
        }
        return { greeting: s.greeting, greetT: s.greetT, armUp: s.armUp, bubble: s.bubbleText,
          lineOk: window.Moe.pixelStartupLines.includes(s.bubbleText), gold, pink };
      })()`);
      await capture('30-pixel-startup-greeting.png');
      out.moeGreet = await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const arms = new Set(); const bubbles = new Set(); let ended = false;
        const t0 = performance.now();
        while (performance.now() - t0 < 3800) {
          const s = window.Moe.pixelState();
          if (s.greeting) { arms.add(s.armUp); if (s.bubble) bubbles.add(s.bubbleText); }
          else if (performance.now() - t0 > 500) { ended = true; break; }
          await wait(55);
        }
        const s = window.Moe.pixelState();
        return { arms: Array.from(arms), bubbles: Array.from(bubbles), ended, finalGreeting: s.greeting, finalArmUp: s.armUp };
      })()`);
      // Claude: wave + her own startup greeting (different line pool)
      await js(`window.Moe.setCharacter('claude'); true`);
      await sleep(280);
      await js(`window.Moe.pixelLaunchWave(); true`);
      await sleep(220);
      out.claudeWave = await js(`(() => { const s = window.Moe.pixelState(); return { character: s.character, launchWave: s.launchWave, armUp: s.armUp, waveOff: s.waveOff }; })()`);
      await js(`window.Moe.pixelStartup(); true`);
      await sleep(380);
      out.claudeGreetEarly = await js(`(() => { const s = window.Moe.pixelState(); return { character: s.character, greeting: s.greeting, greetT: s.greetT, armUp: s.armUp, bubble: s.bubbleText, lineOk: window.Moe.pixelStartupLines.includes(s.bubbleText) }; })()`);
      await capture('31-pixel-claude-greeting.png');
      out.claudeGreet = await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const arms = new Set(); let ended = false;
        const t0 = performance.now();
        while (performance.now() - t0 < 3800) {
          const s = window.Moe.pixelState();
          if (s.greeting) arms.add(s.armUp);
          else if (performance.now() - t0 > 500) { ended = true; break; }
          await wait(55);
        }
        return { arms: Array.from(arms), ended };
      })()`);
      // Gemini: wave + her own startup greeting (Gemini line pool)
      await js(`window.Moe.setCharacter('gemini'); true`);
      await sleep(280);
      await js(`window.Moe.pixelLaunchWave(); true`);
      await sleep(220);
      out.geminiWave = await js(`(() => { const s = window.Moe.pixelState(); return { character: s.character, launchWave: s.launchWave, armUp: s.armUp, waveOff: s.waveOff }; })()`);
      await js(`window.Moe.pixelStartup(); true`);
      await sleep(380);
      out.geminiGreetEarly = await js(`(() => { const s = window.Moe.pixelState(); return { character: s.character, greeting: s.greeting, greetT: s.greetT, armUp: s.armUp, bubble: s.bubbleText, lineOk: window.Moe.pixelStartupLines.includes(s.bubbleText) }; })()`);
      await capture('33-pixel-gemini-greeting.png');
      out.geminiGreet = await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const arms = new Set(); let ended = false;
        const t0 = performance.now();
        while (performance.now() - t0 < 3800) {
          const s = window.Moe.pixelState();
          if (s.greeting) arms.add(s.armUp);
          else if (performance.now() - t0 > 500) { ended = true; break; }
          await wait(55);
        }
        return { arms: Array.from(arms), ended };
      })()`);
      await js(`window.Moe.setCharacter('moe'); true`);
      await sleep(300);
      return out;
    })();

    // back to the full panel
    await js(`window.Moe.applyPixel(false, {silent:true}); true`);
    await sleep(700);
    const pxExitInfo = await js(`(() => ({
      pixel: document.body.classList.contains('pixel'),
      panelVisible: getComputedStyle(document.querySelector('#app')).display !== 'none',
      viewport: [window.innerWidth, window.innerHeight],
    }))()`);
    steps.push({
      step: 'pixel',
      info: pxInfo,
      start: pxStart,
      groundY: pxGroundY,
      onGround: Math.abs(pxStart.y - pxGroundY) <= 1,
      moving: pxMoving,
      say: pxSay,
      walked: pxWalked,
      drag: pxDrag,
      ahoge: pxAhoge,
      tail: pxTail,
      nap: pxNap,
      chat: pxChat,
      chatClosed: pxChatClosed,
      outfits: pxOutfits,
      menu: pxMenu,
      launchWave: pxLaunch,
      perch: pxPerch,
      greet: pxGreet,
      exit: { bounds: win.getBounds(), info: pxExitInfo },
    });

    // --- back to the full panel + night theme
    await js(`window.Moe.applyCompact(false, {silent:true}); window.Moe.applyTheme('night'); window.Moe.say('Night mode looks cozy, right?', {duration: 4000}); true`);
    await sleep(900);
    steps.push({
      step: 'night',
      info: await js(`(() => ({ compact: document.body.classList.contains('compact'), theme: document.documentElement.dataset.theme, viewport: [window.innerWidth, window.innerHeight] }))()`),
      bounds: win.getBounds(),
    });
    await capture('05-night.png');

    // --- close prompt: the ✕ button asks "keep running in the background, or
    // close completely?" and Alt+F4 / taskbar close lands on the same prompt
    await js(`window.Moe.applyCompact(false, {silent:true}); window.Moe.applyTheme('day'); true`);
    await sleep(400);
    await js(`document.querySelector('#btnTray').click(); true`);
    await sleep(400);
    const closeInfo = await js(`(() => {
      const modal = document.querySelector('#closeModal');
      return {
        hasBtn: !!document.querySelector('#btnTray'),
        opened: !!modal && !modal.hidden,
        choices: Array.from(document.querySelectorAll('#closeModal .close-choice strong')).map((n) => n.textContent.trim()),
        trayLabel: ((document.querySelector('#btnCloseTray') || {}).textContent || '').trim(),
        quitLabel: ((document.querySelector('#btnCloseQuit') || {}).textContent || '').trim(),
      };
    })()`);
    await capture('09-close-prompt.png');
    closeInfo.canceled = await js(`(() => { document.querySelector('#btnCloseCancel').click(); return document.querySelector('#closeModal').hidden; })()`);
    closeInfo.xCanceled = await js(`(() => { document.querySelector('#btnTray').click(); document.querySelector('#btnCloseX').click(); return document.querySelector('#closeModal').hidden; })()`);
    closeInfo.escCanceled = await js(`(() => { document.querySelector('#btnTray').click(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return document.querySelector('#closeModal').hidden; })()`);
    // Alt+F4 / taskbar close is routed by the main process to the same prompt
    win.close();
    await sleep(350);
    closeInfo.osCloseOpens = await js(`!document.querySelector('#closeModal').hidden`);
    const closeCanceled = await js(`(() => { document.querySelector('#btnCloseCancel').click(); return document.querySelector('#closeModal').hidden; })()`);
    closeInfo.osCloseCanceled = !!closeCanceled && win.isVisible();
    // "Leave running in the background" hides her to the tray (still running)
    await js(`(() => { document.querySelector('#btnTray').click(); document.querySelector('#btnCloseTray').click(); return true; })()`);
    await sleep(450);
    closeInfo.trayHidWindow = !win.isVisible();
    win.show();
    await sleep(350);
    closeInfo.trayShownAgain = win.isVisible();
    closeInfo.quitWired = await js(`(() => typeof window.Moe.closePromptAction === 'function' && !!document.querySelector('#btnCloseQuit'))()`);
    closeInfo.bounds = win.getBounds();
    steps.push({ step: 'close-prompt', info: closeInfo });

    // --- v1.17.0: "Launch at startup" setting — Settings row, persisted in
    // window-state (smoke simulates the Windows login item, never registers one)
    await js(`document.querySelector('#btnSettings').click(); true`);
    await sleep(480);
    const launchBefore = await js(`(async () => {
      const seg = document.querySelector('#setStartup');
      let state = null;
      try { state = await window.Moe.getLaunchAtStartup(); } catch (e) { state = { error: String(e) }; }
      return {
        rowShown: !!seg,
        label: seg && seg.previousElementSibling ? seg.previousElementSibling.querySelector('strong').textContent : '',
        desc: seg && seg.previousElementSibling ? seg.previousElementSibling.querySelector('span').textContent : '',
        onClass: !!(seg && seg.querySelector('button[data-v="on"]').classList.contains('on')),
        offClass: !!(seg && seg.querySelector('button[data-v="off"]').classList.contains('on')),
        state,
      };
    })()`);
    await js(`document.querySelector('#setStartup button[data-v="on"]').click(); true`);
    await sleep(450);
    const launchOn = await js(`(async () => {
      const seg = document.querySelector('#setStartup');
      const res = await window.desktop.getLaunchAtStartup();
      return { res, onClass: seg.querySelector('button[data-v="on"]').classList.contains('on'), offClass: seg.querySelector('button[data-v="off"]').classList.contains('on'), toast: document.querySelector('#toast').textContent };
    })()`);
    const launchStateOn = fs.existsSync(statePath()) ? JSON.parse(fs.readFileSync(statePath(), 'utf8')) : null;
    await js(`document.querySelector('#setStartup button[data-v="off"]').click(); true`);
    await sleep(450);
    const launchOff = await js(`(async () => {
      const seg = document.querySelector('#setStartup');
      const res = await window.desktop.getLaunchAtStartup();
      return { res, onClass: seg.querySelector('button[data-v="on"]').classList.contains('on'), offClass: seg.querySelector('button[data-v="off"]').classList.contains('on'), toast: document.querySelector('#toast').textContent };
    })()`);
    const launchStateOff = fs.existsSync(statePath()) ? JSON.parse(fs.readFileSync(statePath(), 'utf8')) : null;
    await sleep(250);
    await capture('32-settings-startup.png');
    const launchModalClosed = await js(`(() => { document.querySelector('#btnSettingsDone').click(); return document.querySelector('#settingsModal').hidden; })()`);
    await sleep(300);
    steps.push({
      step: 'launch-at-startup',
      before: launchBefore,
      on: launchOn,
      onStored: launchStateOn ? launchStateOn.launchAtStartup : null,
      off: launchOff,
      offStored: launchStateOff ? launchStateOff.launchAtStartup : null,
      modalClosed: launchModalClosed,
    });

    // --- hide / show via tray-equivalent window API
    win.hide();
    await sleep(250);
    const hidden = !win.isVisible();
    win.show();
    await sleep(250);
    steps.push({ step: 'tray-hide-show', hidden, shownAgain: win.isVisible() });

    // leave the smoke profile with the fresh per-companion defaults so repeat
    // runs of the self-test still start from Moe deredere / Claude yandere /
    // Gemini dandere
    await js(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      window.Moe.setCharacter('claude'); await wait(80); window.Moe.setPersonality('yandere'); await wait(60);
      window.Moe.setCharacter('gemini'); await wait(80); window.Moe.setPersonality('dandere'); await wait(60);
      window.Moe.setCharacter('moe'); await wait(80); window.Moe.setPersonality('deredere'); await wait(80);
      return true;
    })()`);

    // --- persisted files
    steps.push({
      step: 'files',
      userData: app.getPath('userData'),
      windowState: fs.existsSync(statePath()) ? JSON.parse(fs.readFileSync(statePath(), 'utf8')) : null,
      consoleErrors: smokeConsoleErrors.slice(),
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
    prewarmAppsFolder();
  });

  app.on('activate', () => { if (!win) createWindow(); else showWindow(); });

  // keep running in the tray when all windows are hidden/closed
  app.on('window-all-closed', (e) => {
    if (quitting) app.quit();
  });

  app.on('before-quit', () => { quitting = true; stopWindowHelper(); stopAppWatcher(); saveWinState(); });
}
