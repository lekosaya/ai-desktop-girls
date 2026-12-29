'use strict';

/* Exposes a tiny, explicit desktop bridge to the renderer.
   The page itself has no Node.js access (contextIsolation is on). */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  platform: process.platform,

  /** Tell the shell the UI is ready and hand over the saved preferences. */
  ready: (payload) => ipcRenderer.send('moe:ready', payload && typeof payload === 'object' ? payload : {}),

  /** Switch between the full panel window and the small floating pet window. */
  setCompact: (compact) => ipcRenderer.send('moe:set-compact', !!compact),

  /** Which window mode the shell is in: 'normal' | 'compact' | 'pixel'. */
  getMode: () => ipcRenderer.invoke('moe:get-mode'),

  /** Pixel pet mode: tiny pixel-art Moe walking along the bottom of the desktop. */
  setPixel: (on) => ipcRenderer.send('moe:set-pixel', !!on),
  pixelShelf: (on) => ipcRenderer.send('moe:pixel-shelf', !!on),
  pixelTelescope: (on) => ipcRenderer.send('moe:pixel-telescope', !!on),
  pixelPropState: (st) => ipcRenderer.send('moe:pixel-props', st && typeof st === 'object' ? st : {}),
  pixelPullBook: () => ipcRenderer.send('moe:pixel-pull-book'),
  pixelTelescopeLook: () => ipcRenderer.send('moe:pixel-telescope-look'),
  pixelLeave: () => ipcRenderer.send('moe:pixel-leave'),
  pixelHold: (ms) => ipcRenderer.send('moe:pixel-hold', ms),
  pixelHoldClear: () => ipcRenderer.send('moe:pixel-hold-clear'),
  pixelWalk: (dir, dist, speed) => ipcRenderer.send('moe:pixel-walk', dir, dist, speed),
  pixelDrop: (dy) => ipcRenderer.send('moe:pixel-drop', dy),
  pixelPerchTest: (arg) => ipcRenderer.send('moe:pixel-perch-test', arg && typeof arg === 'object' ? arg : {}),
  pixelTouch: () => ipcRenderer.send('moe:pixel-touch'),
  pixelNap: (ms) => ipcRenderer.send('moe:pixel-nap', ms),
  pixelChat: (open) => ipcRenderer.send('moe:pixel-chat', !!open),
  setPixelInteractive: (on) => ipcRenderer.send('moe:pixel-interactive', !!on),
  pixelMenu: (state) => ipcRenderer.send('moe:pixel-menu', state && typeof state === 'object' ? state : {}),

  /** App awareness: local foreground-app watcher (only while pixel mode is on). */
  appWatch: (on) => ipcRenderer.send('moe:app-watch', !!on),

  /** Opt-in pixel mischief: tap the taskbar to open an app/tab or close the foreground one. */
  setMischief: (on) => ipcRenderer.send('moe:set-mischief', !!on),
  pixelMischief: (kind, delayMs) => ipcRenderer.send('moe:pixel-mischief', kind, delayMs),

  /** Tell the shell which companion is active (updates tray labels/tooltips). */
  setCharacter: (info) => ipcRenderer.send('moe:set-character', info && typeof info === 'object' ? info : {}),

  /** Pin the companion above normal windows. */
  setAlwaysOnTop: (on) => ipcRenderer.send('moe:set-top', !!on),

  /** Launch at startup: start in pixel mode when signing in to Windows. */
  getLaunchAtStartup: () => ipcRenderer.invoke('moe:get-launch-startup'),
  setLaunchAtStartup: (on) => ipcRenderer.invoke('moe:set-launch-startup', !!on),

  /** Ask the shell to open a local file/folder or app by name (from chat). */
  openTarget: (req) => ipcRenderer.invoke('moe:open-target',
    typeof req === 'string' ? { query: req } : (req && typeof req === 'object' ? req : {})),

  /** Hide to the system tray (the app keeps running). */
  hideToTray: () => ipcRenderer.send('moe:hide'),

  /** Fully quit the app. */
  quit: () => ipcRenderer.send('moe:quit'),

  /** Drag the whole window by grabbing the character. */
  dragStart: (shiftX, shiftY) => ipcRenderer.send('moe:drag-start', shiftX, shiftY),
  dragMove: () => ipcRenderer.send('moe:drag-move'),
  dragEnd: () => ipcRenderer.send('moe:drag-end'),

  /** Commands coming from the tray menu. */
  onCommand: (cb) => {
    if (typeof cb !== 'function') return;
    ipcRenderer.on('moe:command', (_event, cmd, arg) => cb(cmd, arg));
  },

  /** Optional AI chat (DeepSeek or any OpenAI-compatible provider). Off by
      default; handled by the main process. The API key is stored in the app's
      data folder and never exposed here. */
  ai: {
    get: () => ipcRenderer.invoke('moe:ai-get'),
    set: (patch) => ipcRenderer.invoke('moe:ai-set', patch && typeof patch === 'object' ? patch : {}),
    chat: (payload) => ipcRenderer.invoke('moe:ai-chat', payload && typeof payload === 'object' ? payload : {}),
    models: () => ipcRenderer.invoke('moe:ai-models'),
  },
});
