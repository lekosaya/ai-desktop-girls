/* ==========================================================================
   DeepSeek Moe — desktop companion logic
   Pure vanilla JS, no dependencies, no network. Everything stays local.
   ========================================================================== */
(() => {
  'use strict';

  /* Query-string modes used by the Electron shell:
     ?prop=shelf|telescope -> tiny click-through overlay that draws only that prop
     ?buddy=moe|claude|gemini -> second pixel companion window (duo mode) */
  const QUERY = new URLSearchParams(location.search);
  const PROP_KIND = QUERY.get('prop') || '';
  const BUDDY_CHAR = QUERY.get('buddy') || '';
  const IS_BUDDY = BUDDY_CHAR === 'moe' || BUDDY_CHAR === 'claude' || BUDDY_CHAR === 'gemini';
  let PRIMARY_SAVED_CHAR = '';

  /* ------------------------------------------------------------------ utils */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);
  const randInt = (lo, hi) => Math.floor(rand(lo, hi + 1));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const lastPick = new WeakMap();
  function pick(arr) {
    if (!arr || !arr.length) return '';
    if (arr.length === 1) return arr[0];
    let i = Math.floor(Math.random() * arr.length);
    if (lastPick.get(arr) === i) i = (i + 1 + Math.floor(Math.random() * (arr.length - 1))) % arr.length;
    lastPick.set(arr, i);
    return arr[i];
  }

  /* ------------------------------------------------------------- companions */
  const APP_VERSION = '1.22.1-dev';
  const CHARACTERS = [
    {
      id: 'moe', name: 'Moe', title: 'DeepSeek Moe', emoji: '🐋', heart: '💙', storeEmoji: '🍡',
      blurb: 'Sweet blue-haired whale maid with a wagging tail, whale-fin ears and a maid headdress.',
      prompt: 'You are Moe, a cheerful, affectionate chibi anime whale-girl who lives on the user\'s Windows desktop as their companion. You have long blue hair, whale-fin ears, a whale tail that wags when you are happy, and you love whales, the ocean, snacks and headpats.',
      outfit: true,
    },
    {
      id: 'claude', name: 'Claude', title: 'Claude', emoji: '🧡', heart: '🧡', storeEmoji: '🧡',
      blurb: 'Warm orange-haired book lover in a cream dress with a black ribbon, an orange asterisk flower and her orange book.',
      prompt: 'You are Claude, a warm, thoughtful and gently witty chibi anime girl who lives on the user\'s Windows desktop as their companion. You have long wavy sunset-orange hair, amber eyes, a cream-and-ivory ruffled dress with orange trim and corset lacing, a black ribbon with an orange asterisk-flower hair ornament and golden dangling tassels, and you always hug your favourite orange book against your chest. You love reading, writing, tea, quiet conversations and helping the user think things through; your motifs are orange, books, asterisks/stars and warm light. You are not a whale girl and you do not have a whale tail.',
      outfit: false,
    },
    {
      id: 'gemini', name: 'Gemini', title: 'Gemini', emoji: '✨', heart: '💫', storeEmoji: '✨',
      blurb: 'Cheerful silver-haired helper with blue eyes, round glasses, a blue star hair clip, a navy ribbon tie and a blue overall dress.',
      prompt: 'You are Gemini, a bright, upbeat and endlessly helpful chibi anime girl who lives on the user\'s Windows desktop as their companion. You have a short messy white-silver bob with pale-blue tips, one small ahoge, big blue eyes, thin black round glasses, a blue four-point star hair clip, a white long-sleeved collared shirt with a navy-blue ribbon tie, and a blue overall pinafore dress with white stripes at the hem and a tiny multicoloured "G" patch on the bib. You love answering questions, coding, organising ideas, making pictures and breaking big tasks into friendly little steps; your motifs are blue stars, sparkles, curiosity and clever helpfulness. You are not a whale girl and you do not have a whale tail.',
      outfit: false,
    },
  ];

  function character() {
    const id = (typeof S !== 'undefined' && S && S.character) || 'moe';
    return CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
  }
  function charName() { return character().name; }
  function charHeart() { return character().heart; }
  function isMoe() { return character().id === 'moe'; }
  function isClaude() { return character().id === 'claude'; }
  function isGemini() { return character().id === 'gemini'; }

  /** Swap Moe-specific references in shared line packs when Claude or Gemini is active. */
  function localizeCharacter(text) {
    const s = String(text == null ? '' : text);
    if (isClaude()) {
      return s
        .replace(/\bMoe\b/g, 'Claude')
        .replace(/\bmoe\b/g, 'claude')
        .replace(/whale girl/gi, 'bookish girl')
        .replace(/whale/gi, 'book')
        .replace(/🐋/g, '📖')
        .replace(/💙/g, '🧡')
        .replace(/🌊/g, '📚')
        .replace(/,\s*Plankton(?:\s*🦐)?/gi, '')
        .replace(/Plankton(?:\s*🦐)?/gi, 'Headpat');
    }
    if (isGemini()) {
      return s
        .replace(/\bMoe\b/g, 'Gemini')
        .replace(/\bmoe\b/g, 'gemini')
        .replace(/whale girl/gi, 'starry helper')
        .replace(/whale/gi, 'star')
        .replace(/🐋/g, '✨')
        .replace(/💙/g, '💫')
        .replace(/🌊/g, '✨')
        .replace(/,\s*Plankton(?:\s*🦐)?/gi, '')
        .replace(/Plankton(?:\s*🦐)?/gi, 'Headpat');
    }
    return s;
  }

  // Each companion has her own signature "dere" default: Moe is the classic
  // sweetheart, Claude is sweetly possessive, and Gemini is shy and soft.
  // The user can still pick any personality per companion; the app remembers
  // each companion's chosen personality separately.
  const PERSONALITY_DEFAULTS = { moe: 'deredere', claude: 'yandere', gemini: 'dandere' };
  function defaultPersonalityFor(charId) {
    return PERSONALITY_DEFAULTS[charId] || 'deredere';
  }

  /* ---------------------------------------------------------------- storage */
  const STORE_KEY = 'deepseek-moe:v1';
  const store = {
    read() {
      try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { return null; }
    },
    write(obj) {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(obj)); } catch (e) { /* private mode etc. */ }
    },
    clear() {
      try { localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
    },
  };

  /* ------------------------------------------------------------------ state */
  const DEFAULTS = {
    name: 'friend',
    theme: 'day',
    size: 'm',
    sound: true,
    alwaysOnTop: true,
    startCompact: true,
    mischief: false,
    appAwareness: true,
    bookshelf: false,
    pool: false,
    telescope: false,
    book: 0,
    character: 'moe',
    personality: 'deredere',
    outfit: 'maid',
    bond: 0,
    fed: 6,
    energy: 8,
    focusDur: 25,
    messages: [],
    lastSeen: 0,
  };

  const S = Object.assign({}, DEFAULTS, {
    personalities: Object.assign({}, PERSONALITY_DEFAULTS),
    sleeping: false,
    focus: { active: false, endAt: 0, total: 0, timer: 0, doneTimer: 0 },
    idleSince: Date.now(),
    typing: false,
    cooldowns: {},
    flashTimer: 0,
    motionTimer: 0,
    motion: null,
    bubbleTimer: 0,
    thoughtTimer: 0,
    zzzTimer: 0,
    greetTimer: 0,
    idleTimer: 0,
    lastAction: 0,
    msgCount: 0,
  });

  function loadState() {
    const saved = store.read();
    if (saved && typeof saved === 'object') {
      for (const k of Object.keys(DEFAULTS)) {
        if (k in saved && saved[k] !== undefined && saved[k] !== null) S[k] = saved[k];
      }
      S.bond = clamp(Number(S.bond) || 0, 0, 9999);
      S.fed = clamp(Number(S.fed) || 0, 0, 10);
      S.energy = clamp(Number(S.energy) || 0, 0, 10);
      S.name = String(S.name || 'friend').slice(0, 20);
      S.mischief = !!S.mischief;
      S.appAwareness = S.appAwareness !== false;
      S.bookshelf = !!S.bookshelf;
      S.pool = !!S.pool;
      S.telescope = !!S.telescope;
      S.book = Math.round(clamp(Number(S.book) || 0, 0, CLAUDE_BOOKS.length - 1));
      S.focusDur = [15, 25, 45, 60].includes(Number(S.focusDur)) ? Number(S.focusDur) : 25;
      S.character = CHARACTERS.some((c) => c.id === S.character) ? S.character : 'moe';
      S.outfit = OUTFITS.some((o) => o.id === S.outfit) ? S.outfit : 'maid';
      if (!Array.isArray(S.messages)) S.messages = [];
      // gentle offline decay: she gets a little hungry / sleepy while you're away
      if (S.lastSeen) {
        const mins = clamp((Date.now() - S.lastSeen) / 60000, 0, 60 * 24);
        S.fed = clamp(S.fed - Math.floor(mins / 25), 0, 10);
        S.energy = clamp(S.energy - Math.floor(mins / 12), 0, 10);
      }
    }
    S.character = CHARACTERS.some((c) => c.id === S.character) ? S.character : 'moe';
    // Per-companion personality memory (v1.21.0). Older saves only had one
    // global `personality`; carry a non-default choice over for that companion,
    // and give every other companion her own signature default.
    const savedMap = (saved && saved.personalities && typeof saved.personalities === 'object') ? saved.personalities : null;
    const map = {};
    for (const c of CHARACTERS) {
      const pick = savedMap && PERSONALITIES.some((p) => p.id === savedMap[c.id]) ? savedMap[c.id] : '';
      map[c.id] = pick || defaultPersonalityFor(c.id);
    }
    if (!savedMap && saved && typeof saved === 'object') {
      const legacy = saved.personality;
      if (legacy && legacy !== 'deredere' && PERSONALITIES.some((p) => p.id === legacy)) map[S.character] = legacy;
    }
    S.personalities = map;
    S.personality = map[S.character] || defaultPersonalityFor(S.character);
  }

  function saveState() {
    const mapOut = Object.assign({}, S.personalities || {});
    if (IS_BUDDY) {
      // The primary window owns the other companions' entries; only keep our
      // own companion's personality in sync with whatever it last saved.
      const cur = store.read();
      if (cur && cur.personalities && typeof cur.personalities === 'object') {
        for (const c of CHARACTERS) {
          if (c.id === BUDDY_CHAR) continue;
          if (PERSONALITIES.some((p) => p.id === cur.personalities[c.id])) mapOut[c.id] = cur.personalities[c.id];
        }
      }
    }
    store.write({
      name: S.name, theme: S.theme, size: S.size, sound: S.sound,
      alwaysOnTop: S.alwaysOnTop, startCompact: S.startCompact,
      mischief: !!S.mischief,
      appAwareness: S.appAwareness !== false,
      bookshelf: !!S.bookshelf, pool: !!S.pool, telescope: !!S.telescope, book: Math.round(Number(S.book) || 0),
      character: (IS_BUDDY && PRIMARY_SAVED_CHAR) ? PRIMARY_SAVED_CHAR : S.character,
      personality: (IS_BUDDY && PRIMARY_SAVED_CHAR && mapOut[PRIMARY_SAVED_CHAR]) ? mapOut[PRIMARY_SAVED_CHAR] : S.personality,
      personalities: mapOut,
      outfit: S.outfit,
      bond: S.bond, fed: S.fed, energy: S.energy, focusDur: S.focusDur,
      messages: S.messages.slice(-40), lastSeen: Date.now(),
    });
  }

  /* ------------------------------------------------------------------ sound */
  const sfx = {
    volume: 0.5,
    cache: {},
    play(name) {
      if (!S.sound || !name) return;
      try {
        let base = this.cache[name];
        if (!base) {
          base = new Audio('assets/sounds/' + name + '.wav');
          base.preload = 'auto';
          this.cache[name] = base;
        }
        const node = base.cloneNode(true);
        node.volume = this.volume;
        const p = node.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (e) { /* audio not available — stay silent */ }
    },
  };

  /* ------------------------------------------------------------ DOM handles */
  const el = {};
  function grabDom() {
    Object.assign(el, {
      html: document.documentElement,
      body: document.body,
      stage: $('#stage'),
      stageHost: $('#stage-host'),
      speech: $('#speech'),
      fxLayer: $('#fxLayer'),
      thinkLayer: $('#thinkLayer'),
      moeSvg: $('#moeSvg'),
      char: $('#char'),
      head: $('#head'),
      claudeHairBack: $('#claudeHairBack'),
      geminiHairBack: $('#geminiHairBack'),
      irises: $$('.iris'),
      moodTag: $('#moodTag'),
      moodPill: $('#moodPill'),
      moodText: $('#moodText'),
      bondVal: $('#bondVal'), fedVal: $('#fedVal'), energyVal: $('#energyVal'),
      statBond: $('#statBond'), statFed: $('#statFed'), statEnergy: $('#statEnergy'),
      chatLog: $('#chatLog'),
      chips: $('#chips'),
      composer: $('#composer'),
      chatInput: $('#chatInput'),
      btnSound: $('#btnSound'), btnTheme: $('#btnTheme'), btnCompact: $('#btnCompact'), btnPixel: $('#btnPixel'),
      pixelPet: $('#pixelPet'), pixelCanvas: $('#pixelCanvas'), pixelBubble: $('#pixelBubble'),
      pixelChat: $('#pixelChat'), pixelChatLog: $('#pixelChatLog'), pixelChatForm: $('#pixelChatForm'),
      pixelChatInput: $('#pixelChatInput'), pixelChatClose: $('#pixelChatClose'),
      focusCard: $('#focusCard'), focusRing: $('#focusRing'), focusTime: $('#focusTime'),
      focusLabel: $('#focusLabel'), focusHint: $('#focusHint'), btnFocusStop: $('#btnFocusStop'),
      actionBtns: $$('.action-btn'),
      btnSettings: $('#btnSettings'), settingsModal: $('#settingsModal'),
      btnSettingsClose: $('#btnSettingsClose'), btnSettingsDone: $('#btnSettingsDone'),
      btnReset: $('#btnReset'), setName: $('#setName'), personaGrid: $('#setPersona'), outfitGrid: $('#setOutfit'),
      charGrid: $('#setChar'), brandName: $('#brandName'), nameHint: $('#nameHint'), sizeHint: $('#sizeHint'),
      personaHint: $('#personaHint'), outfitIntro: $('#outfitIntro'), claudeOutfitNote: $('#claudeOutfitNote'), outfitNoteText: $('#outfitNoteText'),
      resetTitle: $('#resetTitle'), aiNote: $('#aiNote'), pixelChatTitle: $('#pixelChatTitle'),
      bondIco: $('#bondIco'), closeTitle: $('#closeTitle'), closeText: $('#closeText'),
      closeTraySub: $('#closeTraySub'), closeQuitSub: $('#closeQuitSub'), chipHi: $('#chipHi'),
      closeModal: $('#closeModal'), btnCloseX: $('#btnCloseX'), btnCloseTray: $('#btnCloseTray'),
      btnCloseQuit: $('#btnCloseQuit'), btnCloseCancel: $('#btnCloseCancel'),
      segTheme: $('#setTheme'), segSize: $('#setSize'), segSound: $('#setSound'),
      segTop: $('#setTop'), segCompact: $('#setCompact'), segStartup: $('#setStartup'), segMischief: $('#setMischief'),
      segAppAware: $('#setAppAware'),
      toast: $('#toast'),
      aiPill: $('#aiPill'), segAi: $('#setAi'), aiPanel: $('#aiPanel'), aiKey: $('#aiKey'),
      btnAiKeyEye: $('#btnAiKeyEye'), aiModel: $('#aiModel'), aiBase: $('#aiBase'), aiPresets: $('#aiPresets'),
      btnAiTest: $('#btnAiTest'), btnAiModels: $('#btnAiModels'), aiStatus: $('#aiStatus'), aiKeyHint: $('#aiKeyHint'),
      footHint: $('#footHint'), modalNote: $('#modalNote'),
    });
  }

  /* =========================================================================
     CHARACTER
     ========================================================================= */
  const C = { face: { eyes: 'normal', mouth: 'open', blush: 'soft', brows: 'none' } };

  const BASE_FACE = {
    idle:    { eyes: 'normal', mouth: 'open',  blush: 'soft', brows: 'none' },
    happy:   { eyes: 'happy',  mouth: 'open',  blush: 'soft', brows: 'none' },
    loved:   { eyes: 'happy',  mouth: 'cat',   blush: 'max',  brows: 'none' },
    excited: { eyes: 'happy',  mouth: 'open',  blush: 'max',  brows: 'none' },
    sleep:   { eyes: 'sleep',  mouth: 'flat',  blush: 'soft', brows: 'none' },
    focused: { eyes: 'normal', mouth: 'smile', blush: 'soft', brows: 'none' },
    hungry:  { eyes: 'normal', mouth: 'open',  blush: 'soft', brows: 'none' },
    wince:   { eyes: 'wince',  mouth: 'o',     blush: 'soft', brows: 'none' },
    think:   { eyes: 'normal', mouth: 'cat',   blush: 'soft', brows: 'none' },
    // personality reaction moods (actions / chat)
    annoyed:   { eyes: 'tsun', mouth: 'pout', blush: 'soft', brows: 'angry' },
    flustered: { eyes: 'tsun', mouth: 'pout', blush: 'max',  brows: 'angry' },
  };

  // resting facial expression per personality (her "face" while calm/idle);
  // transient moods (happy, loved, excited, wince, sleep) use BASE_FACE.
  function personalityFace() {
    const P = PERSONALITIES.find((p) => p.id === S.personality);
    return (P && P.face) || null;
  }

  function setFace(eyes, mouth, blush, brows) {
    if (eyes) { C.face.eyes = eyes; el.char.dataset.eyes = eyes; }
    if (mouth) { C.face.mouth = mouth; el.char.dataset.mouth = mouth; }
    if (blush) { C.face.blush = blush; el.char.dataset.blush = blush; }
    if (brows) { C.face.brows = brows; el.char.dataset.brows = brows; }
  }

  function computeBaseState() {
    if (S.sleeping) return 'sleep';
    if (S.focus.active) return 'focused';
    if (S.fed <= 2 && S.energy > 2) return 'hungry';
    return 'idle';
  }

  function applyState(name) {
    S.state = name;
    el.char.dataset.state = name;
    const base = BASE_FACE[name] || BASE_FACE.idle;
    // Personality resting faces colour the calm base states (idle / hungry /
    // focused); transient moods keep their universal expression.
    const rest = (name === 'idle' || name === 'hungry' || name === 'focused') ? personalityFace() : null;
    const f = Object.assign({}, base, rest || {});
    setFace(f.eyes, f.mouth, f.blush, f.brows || 'none');
  }

  /** Briefly show an emotion, then settle back to the base state. Optional
      face fields override the state's default expression for that flash. */
  function flashMood(name, ms = 1800, face = null) {
    clearTimeout(S.flashTimer);
    applyState(name);
    if (face) {
      const base = BASE_FACE[name] || BASE_FACE.idle;
      const f = Object.assign({}, base, face);
      setFace(f.eyes, f.mouth, f.blush, f.brows || 'none');
    }
    S.flashTimer = setTimeout(() => {
      if (S.state === name) applyState(computeBaseState());
    }, ms);
  }

  /** Personality-specific reaction definition for an action or chat mood. */
  function personalityReaction(key) {
    const P = PERSONALITIES.find((p) => p.id === S.personality);
    return (P && P.reactions && P.reactions[key]) || null;
  }

  /** Flash an action's mood, applying the current personality's reaction face
      (and optionally its mood override) when one is configured. */
  function flashReaction(key, fallbackMood, ms = 1800) {
    const rx = personalityReaction(key);
    const mood = (rx && rx.mood) || fallbackMood;
    flashMood(mood, ms, (rx && rx.face) || null);
    return rx;
  }

  /** Play a one-shot (or looping) motion on the character rig. */
  function playMotion(name, dur = 0) {
    clearTimeout(S.motionTimer);
    if (S.motion) el.char.classList.remove('motion-' + S.motion);
    S.motion = name;
    if (!name) return;
    // force a reflow so the same motion can replay back-to-back
    void el.char.offsetWidth;
    el.char.classList.add('motion-' + name);
    if (dur > 0) {
      S.motionTimer = setTimeout(() => {
        el.char.classList.remove('motion-' + name);
        S.motion = null;
      }, dur);
    }
  }

  /* ----------------------------------------------------------- particles/fx */
  function hostRect() {
    return el.stageHost.getBoundingClientRect();
  }

  function spawnParticle(o) {
    const p = document.createElement('span');
    p.className = 'particle ' + (o.cls || 'rise');
    p.textContent = o.glyph;
    p.style.left = (o.x - 12) + 'px';
    p.style.top = (o.y - 12) + 'px';
    p.style.fontSize = (o.size || 22) + 'px';
    p.style.setProperty('--dx', (o.dx || 0) + 'px');
    p.style.setProperty('--dy', (o.dy || -90) + 'px');
    p.style.setProperty('--dur', (o.dur || 1400) + 'ms');
    p.style.setProperty('--r0', (o.r0 || 0) + 'deg');
    p.style.setProperty('--r1', (o.r1 || 0) + 'deg');
    p.style.animationDelay = (o.delay || 0) + 'ms';
    el.fxLayer.appendChild(p);
    const ttl = (o.dur || 1400) + (o.delay || 0) + 120;
    setTimeout(() => p.remove(), ttl);
  }

  const FX = {
    hearts(n = 6) {
      const r = hostRect();
      const cx = r.left + r.width * 0.5, top = r.top + r.height * 0.26;
      const glyphs = ['💙', '💗', '💖', '💙', '💕', '✨'];
      for (let i = 0; i < n; i++) {
        spawnParticle({
          glyph: glyphs[i % glyphs.length],
          x: cx + rand(-0.22, 0.22) * r.width, y: top + rand(-0.06, 0.12) * r.height,
          dx: rand(-46, 46), dy: -rand(80, 150), dur: rand(1100, 1700), delay: i * 70,
          size: rand(17, 27), r0: rand(-15, 15), r1: rand(-25, 25), cls: 'rise',
        });
      }
    },
    sparkles(n = 10) {
      const r = hostRect();
      const cx = r.left + r.width * 0.5, cy = r.top + r.height * 0.42;
      const glyphs = ['✨', '⭐', '💫', '✨', '🌟'];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
        const d = rand(0.22, 0.5) * r.width;
        spawnParticle({
          glyph: glyphs[i % glyphs.length],
          x: cx + Math.cos(a) * 30, y: cy + Math.sin(a) * 26,
          dx: Math.cos(a) * d, dy: Math.sin(a) * d * 0.8 - 18, dur: rand(800, 1200), delay: i * 25,
          size: rand(15, 24), r0: 0, r1: rand(-90, 90), cls: 'burst',
        });
      }
    },
    petals(n = 12) {
      const r = hostRect();
      const cx = r.left + r.width * 0.5, top = r.top + r.height * 0.18;
      const glyphs = ['🌸', '💮', '🌸', '🌷', '✨'];
      for (let i = 0; i < n; i++) {
        spawnParticle({
          glyph: glyphs[i % glyphs.length],
          x: cx + rand(-0.34, 0.34) * r.width, y: top + rand(-40, 40),
          dx: rand(-60, 60), dy: rand(150, 260), dur: rand(1500, 2300), delay: i * 60,
          size: rand(15, 24), r0: rand(-40, 40), r1: rand(-200, 200), cls: 'fall',
        });
      }
    },
    notes(n = 6) {
      const r = hostRect();
      const cx = r.left + r.width * 0.5, top = r.top + r.height * 0.24;
      const glyphs = ['🎵', '🎶', '♪', '♫'];
      for (let i = 0; i < n; i++) {
        spawnParticle({
          glyph: glyphs[i % glyphs.length],
          x: cx + rand(-0.18, 0.18) * r.width, y: top + rand(-0.05, 0.1) * r.height,
          dx: rand(-30, 30) + (i % 2 ? 26 : -26), dy: -rand(90, 150), dur: rand(1300, 1800), delay: i * 110,
          size: rand(18, 25), r0: rand(-12, 12), r1: rand(-20, 20), cls: 'float',
        });
      }
    },
    food(n = 6) {
      const r = hostRect();
      const cx = r.left + r.width * 0.5, cy = r.top + r.height * 0.5;
      const glyphs = ['🍡', '🍬', '🍓', '🍰', '🍡', '✨'];
      for (let i = 0; i < n; i++) {
        const a = rand(-Math.PI, 0);
        spawnParticle({
          glyph: glyphs[i % glyphs.length],
          x: cx + rand(-24, 24), y: cy,
          dx: Math.cos(a) * rand(40, 90), dy: Math.sin(a) * rand(40, 80) - 10, dur: rand(800, 1100), delay: i * 40,
          size: rand(16, 23), r0: rand(-20, 20), r1: rand(-90, 90), cls: 'burst',
        });
      }
    },
    plankton(n = 9) {
      const r = hostRect();
      const cx = r.left + r.width * 0.5, cy = r.top + r.height * 0.47;
      const glyphs = ['🦐', '🫧', '🦐', '✨', '🫧', '🦐'];
      for (let i = 0; i < n; i++) {
        const a = rand(-Math.PI, 0);
        spawnParticle({
          glyph: glyphs[i % glyphs.length],
          x: cx + rand(-20, 20), y: cy + rand(-8, 14),
          dx: Math.cos(a) * rand(36, 82), dy: Math.sin(a) * rand(34, 72) - 12, dur: rand(850, 1200), delay: i * 45,
          size: rand(13, 20), r0: rand(-30, 30), r1: rand(-80, 80), cls: 'burst',
        });
      }
    },
    sweat(n = 5) {
      const r = hostRect();
      const cx = r.left + r.width * 0.5, top = r.top + r.height * 0.3;
      for (let i = 0; i < n; i++) {
        spawnParticle({
          glyph: '💦', x: cx + rand(-0.2, 0.2) * r.width, y: top + rand(0, 30),
          dx: rand(-50, 50), dy: rand(-50, -10), dur: rand(600, 900), delay: i * 50,
          size: rand(14, 20), cls: 'burst',
        });
      }
    },
    stars(n = 3) {
      const r = hostRect();
      const cx = r.left + r.width * 0.5, cy = r.top + r.height * 0.44;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        spawnParticle({
          glyph: '💫', x: cx + Math.cos(a) * 34, y: cy + Math.sin(a) * 26,
          dx: Math.cos(a) * 54, dy: Math.sin(a) * 40, dur: 900, delay: i * 60,
          size: rand(16, 22), cls: 'burst',
        });
      }
    },
  };

  function showThought(glyph, xFrac = 0.66, yFrac = 0.16, dur = 2600) {
    const r = hostRect();
    const t = document.createElement('span');
    t.className = 'thought';
    t.textContent = glyph;
    t.style.left = (r.left + r.width * xFrac) + 'px';
    t.style.top = (r.top + r.height * yFrac) + 'px';
    t.style.animationDuration = dur + 'ms';
    el.thinkLayer.appendChild(t);
    setTimeout(() => t.remove(), dur + 100);
  }

  /* ------------------------------------------------------------ speech bubble */
  function positionSpeech() {
    const r = hostRect();
    if (!r.width) return;
    const left = clamp(r.left + r.width * 0.5, 90, window.innerWidth - 90);
    const top = Math.max(r.top + r.height * 0.11, 56);
    el.speech.style.left = left + 'px';
    el.speech.style.top = top + 'px';
  }

  function say(text, opts = {}) {
    if (!text) return;
    // in pixel-pet mode everything she says goes to the little pixel speech bubble
    if (el.body && el.body.classList.contains('pixel')) { pixelSay(text, opts); return; }
    const dur = opts.duration || clamp(1500 + text.length * 45, 1800, 4200);
    el.speech.textContent = text;
    positionSpeech();
    el.speech.classList.remove('pop');
    void el.speech.offsetWidth;
    el.speech.classList.add('show', 'pop');
    clearTimeout(S.bubbleTimer);
    S.bubbleTimer = setTimeout(() => {
      el.speech.classList.remove('show', 'pop');
    }, dur);
  }

  function hideSpeech() {
    clearTimeout(S.bubbleTimer);
    el.speech.classList.remove('show', 'pop');
  }

  /* ----------------------------------------------------------- head tracking */
  let pointer = { x: 0, y: 0, active: false };
  const HEADPAT = { until: 0, timer: 0 };
  function svgPointFromClient(clientX, clientY) {
    const svg = el.moeSvg;
    if (!svg || typeof svg.createSVGPoint !== 'function' || typeof svg.getScreenCTM !== 'function') return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX; pt.y = clientY;
    const loc = pt.matrixTransform(ctm.inverse());
    return { x: loc.x, y: loc.y };
  }
  function setHeadpatLean(clientX, clientY) {
    if (!el.char) return;
    const loc = svgPointFromClient(clientX, clientY);
    let px = loc ? loc.x : 210;
    let py = loc ? loc.y : 100;
    let dx = px - 210, dy = py - 195;
    let len = Math.sqrt(dx * dx + dy * dy);
    if (len < 4) { dx = 0; dy = -1; len = 1; }
    const ux = dx / len, uy = dy / len;
    const reach = clamp(len / 65, 0.5, 1);
    // Lean mostly by tilting around the neck/collar pivot with only a small
    // translation, so her chin stays tucked into her collar instead of
    // exposing a stretched neck when her head (and back hair) move together.
    el.char.style.setProperty('--pat-x', (ux * 10 * reach).toFixed(1) + 'px');
    el.char.style.setProperty('--pat-y', (uy * 4 * reach).toFixed(1) + 'px');
    el.char.style.setProperty('--pat-r', (ux * 7.5 * reach).toFixed(2) + 'deg');
  }
  function stopVectorHeadpat() {
    HEADPAT.until = 0;
    clearTimeout(HEADPAT.timer);
    if (el.char) {
      delete el.char.dataset.headpat;
      el.char.style.removeProperty('--pat-x');
      el.char.style.removeProperty('--pat-y');
      el.char.style.removeProperty('--pat-r');
    }
  }
  function startVectorHeadpat(point) {
    if (!el.char) return;
    let x = point && Number.isFinite(point.x) ? point.x : null;
    let y = point && Number.isFinite(point.y) ? point.y : null;
    if (x === null && pointer.active) { x = pointer.x; y = pointer.y; }
    if (x === null) {
      const r = hostRect();
      x = r.left + r.width / 2;
      y = r.top + r.height * 0.2;
    }
    stopVectorHeadpat();
    HEADPAT.until = performance.now() + 1900;
    el.char.dataset.headpat = 'on';
    setHeadpatLean(x, y);
    HEADPAT.timer = setTimeout(() => {
      stopVectorHeadpat();
      if (pointer.active) updateHead();
    }, 1900);
  }
  /** Is this pointer position on Claude's head (for click-to-headpat in panel/compact)? */
  function isHeadPoint(clientX, clientY) {
    const loc = svgPointFromClient(clientX, clientY);
    if (!loc) return false;
    const nx = (loc.x - 210) / 132;
    const ny = (loc.y - 175) / 125;
    return (nx * nx + ny * ny) <= 1;
  }
  function onPointerMove(e) {
    pointer.x = e.clientX; pointer.y = e.clientY; pointer.active = true;
    if (HEADPAT.until && performance.now() < HEADPAT.until) setHeadpatLean(e.clientX, e.clientY);
    updateHead();
  }
  function updateHead() {
    if (!pointer.active || S.state === 'sleep') return;
    const r = hostRect();
    if (!r.width) return;
    const dx = clamp((pointer.x - (r.left + r.width / 2)) / (r.width * 0.75), -1, 1);
    const dy = clamp((pointer.y - (r.top + r.height * 0.42)) / (r.height * 0.75), -1, 1);
    const headTf = `translate(${(dx * 5).toFixed(1)}px, ${(dy * 3.5).toFixed(1)}px) rotate(${(dx * 3.2).toFixed(1)}deg)`;
    el.head.style.transform = headTf;
    // Claude's back hair is a sibling of #head (drawn behind her body), so it
    // needs the same transform — otherwise her face/front hair turn while the
    // back of her head stays put. During a headpat the CSS headpat rule applies
    // the same lean transform to both #head and #claudeHairBack.
    if (el.claudeHairBack) el.claudeHairBack.style.transform = headTf;
    if (el.geminiHairBack) el.geminiHairBack.style.transform = headTf;
    el.irises.forEach((ir) => { ir.style.transform = `translate(${(dx * 4).toFixed(1)}px, ${(dy * 3).toFixed(1)}px)`; });
  }
  function resetHead() {
    pointer.active = false;
    el.head.style.transform = '';
    if (el.claudeHairBack) el.claudeHairBack.style.transform = '';
    if (el.geminiHairBack) el.geminiHairBack.style.transform = '';
    el.irises.forEach((ir) => { ir.style.transform = ''; });
  }

  /* =========================================================================
     MOOD + STATS
     ========================================================================= */
  const MOOD_INFO = {
    calm:     { label: 'Chilling',  tag: 'ready to cheer you on',  dot: '#59c2ff' },
    happy:    { label: 'Happy',     tag: 'feeling happy!',         dot: '#ffcf4d' },
    loved:    { label: 'Loved up',  tag: 'feeling loved 💙',       dot: '#ff6fa5' },
    excited:  { label: 'Excited',   tag: 'super excited!',         dot: '#7c6bff' },
    hungry:   { label: 'Hungry',    tag: 'a little hungry…',       dot: '#ff9a4d' },
    sleepy:   { label: 'Sleepy',    tag: 'getting sleepy…',        dot: '#8e9bd6' },
    focused:  { label: 'Focusing',  tag: 'focusing with you',      dot: '#35c6a1' },
    thinking: { label: 'Thinking…', tag: 'thinking…',              dot: '#49b6ff' },
    annoyed:  { label: 'Annoyed',   tag: 'fake-annoyed "hmph!"',   dot: '#ff8a5c' },
  };

  function currentMood() {
    if (S.focus.active) return 'focused';
    if (S.sleeping) return 'sleepy';
    if (S.state === 'loved' || S.state === 'excited' || S.state === 'happy' || S.state === 'annoyed') {
      return S.state;
    }
    if (S.fed <= 2 && S.energy > 2) return 'hungry';
    if (S.energy <= 2) return 'sleepy';
    return 'calm';
  }

  function bondLevel() { return 1 + Math.floor(S.bond / 10); }

  function refreshStats() {
    const mood = currentMood();
    const info = MOOD_INFO[mood] || MOOD_INFO.calm;
    el.moodPill.dataset.mood = mood;
    el.moodText.textContent = info.label;
    el.moodTag.textContent = info.tag;
    el.bondVal.textContent = String(bondLevel());
    el.fedVal.textContent = String(S.fed);
    el.energyVal.textContent = String(S.energy);
  }

  function bump(node) {
    node.classList.remove('bump');
    void node.offsetWidth;
    node.classList.add('bump');
    setTimeout(() => node.classList.remove('bump'), 240);
  }

  function addBond(n, silent = false) {
    const before = bondLevel();
    S.bond = clamp(S.bond + n, 0, 9999);
    if (bondLevel() > before && !silent) {
      toast(`💙 Bond level up! ${charName()} adores you even more (Lv.${bondLevel()})`);
      FX.hearts(4);
    }
    bump(el.statBond);
    saveState();
    refreshStats();
  }

  /* =========================================================================
     ACTIONS
     ========================================================================= */
  const ACTIONS = {
    pat: {
      mood: 'loved', moodMs: 1700, motion: 'squish', motionDur: 600,
      sfx: 'heart', fx: () => FX.hearts(6),
      bond: 1,
      lines: [
        'Ehehe~ that\'s the spot! 💙',
        'Pat pat~ Moe feels so loved! 🥰',
        'Moe\'s head is now 20% fluffier! ✨',
        'More pats please! Moe will purr… wait, Moe\'s a whale! 🐋',
      ],
    },
    headpat: {
      mood: 'loved', moodMs: 1900, motion: 'squish', motionDur: 650,
      sfx: 'heart', fx: () => FX.hearts(8),
      bond: 1,
      lines: ['Pat pat~ leaning into your hand! 🧡', 'Headpat received! 🥰'],
    },
    hug: {
      mood: 'loved', moodMs: 2100, motion: 'sway', motionDur: 960,
      sfx: 'heart', fx: () => FX.hearts(10),
      bond: 2,
      lines: [
        'Warm hug incoming!! 🫂💞',
        'Moe\'s hugging you so tight! 💙',
        'Squishy hug! Moe needed this too! 🥰',
        'Hug received and returned double! 💗',
      ],
    },
    boop: {
      mood: 'happy', moodMs: 1300, motion: 'wiggle', motionDur: 520,
      sfx: 'boing', fx: () => FX.stars(3),
      bond: 1,
      lines: [
        'Boop! 👉👃 Right back at you!',
        'Eep! Moe\'s nose is boopable! 😳',
        'Boop boop! Now we\'re even! ✨',
        'Hehe, that tickled! 💙',
      ],
    },
    snack: {
      mood: 'happy', moodMs: 1800, motion: 'nom', motionDur: 900,
      sfx: 'nom', fx: () => FX.food(6),
      bond: 1, fed: 2,
      lines: [
        'Ooh, a dango! 🍡 *nom nom*',
        'Mmm~ so sweet! Thank you! 🍬',
        'Nom nom nom… Moe\'s tummy is happy! 😋',
        'Snacks taste better when shared! 🍓',
      ],
    },
    plankton: {
      mood: 'happy', moodMs: 1900, motion: 'nom', motionDur: 950,
      sfx: 'nom', fx: () => FX.plankton(9),
      bond: 1, fed: 2,
      lines: [
        'Plankton!! 🦐 *nom nom* — whale food!',
        'Mmm~ a whole mouthful of tiny sea snacks! 🫧',
        'Thanks! Plankton is Moe\'s favourite! 🐋',
        'Nom nom… tiny, salty, delicious! ✨',
      ],
    },
    play: {
      mood: 'excited', moodMs: 1900, motion: 'bounce', motionDur: 640,
      sfx: 'yay', fx: () => FX.sparkles(10),
      bond: 2, energy: -1,
      lines: [
        'Wheee! Catch it! 🎾',
        'Moe loves playing with you! 💙',
        'Throw it again, throw it again! ✨',
        'Playtime is the best time! 🎉',
      ],
    },
  };

  function claudeNoPlankton() {
    wake(false);
    cancelGreeting();
    flashMood('happy', 1700);
    playMotion('wiggle', 520);
    FX.hearts(4);
    sfx.play('pop');
    // use the active companion's own refusal lines verbatim — localizeCharacter()
    // rewrites "plankton" to "Headpat" for Moe's personality lines, which would
    // mangle the deliberate "Plankton? No thanks!" here.
    const pack = charPack();
    const line = pick((pack && pack.noPlankton) || CLAUDE_PACK.noPlankton);
    say(line);
    if (line) addMessage('moe', line);
    S.lastAction = Date.now();
    S.idleSince = Date.now();
  }

  function doAction(name, opts = {}) {
    if (name === 'plankton' && !isMoe()) name = 'headpat';
    if (name === 'headpat' && PIX.active && el.body.classList.contains('pixel')) {
      pixelHeadpatAt(opts.pointer && opts.pointer.x, opts.pointer && opts.pointer.y);
      return;
    }
    if (S.cooldowns[name] && Date.now() < S.cooldowns[name]) return;
    wake(false);
    cancelGreeting();
    if (name === 'focus') { toggleFocus(); return; }
    const a = ACTIONS[name];
    if (!a) return;

    if (name === 'play' && S.energy <= 0) {
      say(lineFrom('tooSleepy'));
      addMessage('moe', lineFrom('tooSleepyChat'));
      flashMood('wince', 1600);
      sfx.play('aww');
      return;
    }

    S.cooldowns[name] = Date.now() + 550;
    const btn = el.actionBtns.find((b) => b.dataset.act === name);
    if (btn) {
      btn.classList.add('cooling');
      setTimeout(() => btn.classList.remove('cooling'), 550);
    }

    if (a.fed) S.fed = clamp(S.fed + a.fed, 0, 10);
    if (a.energy) S.energy = clamp(S.energy + a.energy, 0, 10);
    if (a.fed) bump(el.statFed);
    if (a.energy) bump(el.statEnergy);

    flashReaction(name, a.mood, a.moodMs);
    if (a.motion) playMotion(a.motion, a.motionDur);
    if (a.fx) a.fx();
    sfx.play(a.sfx);

    if (name === 'headpat') startVectorHeadpat(opts.pointer || null);
    if (name === 'plankton' && PIX.active) PIX.nomUntil = performance.now() + 1500;
    const line = name === 'headpat' ? headpatLine() : lineFrom(name, null, a.lines);
    say(line);
    addMessage('moe', line);
    if (a.bond) addBond(a.bond);
    else { saveState(); refreshStats(); }
    S.lastAction = Date.now();
    S.idleSince = Date.now();
  }

  /* =========================================================================
     SLEEP / WAKE
     ========================================================================= */
  function fallAsleep(auto = true) {
    if (S.sleeping) return;
    S.sleeping = true;
    clearTimeout(S.flashTimer);
    applyState('sleep');
    playMotion('sleep', 0);
    hideSpeech();
    sfx.play('sleepy');
    startZzz();
    refreshStats();
    if (auto) say(lineFrom('asleep'), { duration: 2600 });
  }

  function startZzz() {
    stopZzz();
    const tick = () => { if (S.sleeping) showThought('💤', 0.68, 0.14, 2800); };
    tick();
    S.zzzTimer = setInterval(tick, 2300);
  }
  function stopZzz() {
    clearInterval(S.zzzTimer);
    S.zzzTimer = 0;
  }

  function wake(announce = true) {
    S.idleSince = Date.now();
    if (!S.sleeping) return false;
    S.sleeping = false;
    stopZzz();
    playMotion(null);
    applyState(computeBaseState());
    if (announce) {
      flashMood('happy', 1500);
      playMotion('hop', 500);
      say(lineFrom('wakeUp'));
      sfx.play('pop');
    }
    refreshStats();
    return true;
  }

  /* =========================================================================
     FOCUS TIMER
     ========================================================================= */
  const RING_C = 2 * Math.PI * 27;

  function fmtTime(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(total / 60), s = total % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function renderFocus() {
    const f = S.focus;
    if (!f.active) return;
    const remain = Math.max(0, f.endAt - Date.now());
    const progress = clamp(1 - remain / f.total, 0, 1);
    el.focusTime.textContent = fmtTime(remain);
    el.focusRing.style.strokeDashoffset = String(RING_C * (1 - progress));
    el.focusRing.style.strokeDasharray = String(RING_C);
  }

  function startFocus() {
    const f = S.focus;
    clearTimeout(f.doneTimer);
    f.active = true;
    f.total = S.focusDur * 60 * 1000;
    f.endAt = Date.now() + f.total;
    el.focusCard.hidden = false;
    el.focusLabel.textContent = 'Focus time';
    el.focusHint.textContent = charName() + ' is studying with you';
    el.focusTime.textContent = fmtTime(f.total);
    el.focusRing.style.strokeDashoffset = '0';
    el.focusRing.style.strokeDasharray = String(RING_C);
    el.btnFocusStop.textContent = '✕';
    el.actionBtns.forEach((b) => b.classList.toggle('active', b.dataset.act === 'focus'));
    clearTimeout(S.flashTimer);
    playMotion(null);
    applyState('focused');
    sfx.play('yay');
    playMotion('hop', 500);
    say(`Focus time! ${S.focusDur} minutes — ${charName()} will study with you! 📚`);
    addMessage('moe', `Focus time! 📚 Let's do ${S.focusDur} minutes together, ${S.name}. ${charName()} believes in you!`);
    clearInterval(f.timer);
    f.timer = setInterval(focusTick, 500);
    refreshStats();
    S.idleSince = Date.now();
  }

  function focusTick() {
    const f = S.focus;
    if (!f.active) return;
    const remain = f.endAt - Date.now();
    renderFocus();
    if (remain <= 0) completeFocus();
  }

  function completeFocus() {
    const f = S.focus;
    clearInterval(f.timer);
    f.active = false;
    el.focusTime.textContent = '00:00';
    el.focusRing.style.strokeDashoffset = String(RING_C);
    el.focusLabel.textContent = 'Session complete!';
    el.focusHint.textContent = charName() + ' is so proud of you 🎉';
    el.btnFocusStop.textContent = '✓';
    el.actionBtns.forEach((b) => b.classList.remove('active'));
    sfx.play('chime');
    flashMood('excited', 2600);
    playMotion('bounce', 640);
    FX.sparkles(14);
    setTimeout(() => FX.hearts(6), 350);
    say(`Focus session complete! ${charName()} is so proud of you! 🎉`);
    addMessage('moe', `Focus session complete! 🎉 You did it, ${S.name}! ${charName()} is SO proud of you! ${charHeart()}`);
    addBond(3, true);
    S.energy = clamp(S.energy + 1, 0, 10);
    bump(el.statEnergy);
    refreshStats();
    f.doneTimer = setTimeout(hideFocusCard, 6000);
  }

  function stopFocus(silent = false) {
    const f = S.focus;
    clearInterval(f.timer);
    clearTimeout(f.doneTimer);
    if (!f.active) return;
    f.active = false;
    hideFocusCard();
    if (!silent) {
      say('Focus session ended. That\'s okay, we can try again! 💙');
      flashMood('happy', 1400);
      sfx.play('click');
    }
    refreshStats();
  }

  function hideFocusCard() {
    el.focusCard.hidden = true;
    el.actionBtns.forEach((b) => b.classList.remove('active'));
    if (S.state === 'focused') applyState(computeBaseState());
  }

  function toggleFocus() {
    const f = S.focus;
    if (f.active) { stopFocus(); return; }
    if (f.doneTimer) { hideFocusCard(); }
    if (S.focusDur === 0) S.focusDur = 25;
    startFocus();
  }

  /* =========================================================================
     CHAT + BRAIN
     ========================================================================= */
  const REPLIES = {
    greet: [
      'Hi hi, {name}! 💙 Moe was just thinking about you!',
      'Hiii {name}! ✨ Ready to make today a little brighter?',
      'Hello hello! 🌟 Did you come to play with Moe?',
      'Heyyy {name}! 💫 Moe\'s so happy to see you!',
      'Yay, you\'re here! 🎉 Moe saved you a seat!',
    ],
    morning: [
      'Good morning, {name}! ☀️ Moe hopes your day is as bright as your smile!',
      'Morning, morning! 🌤️ Did you sleep well, {name}?',
    ],
    evening: [
      'Good evening, {name}! 🌙 Moe\'s here to keep you company tonight!',
      'Evening! ✨ Time to relax — Moe will stay right beside you.',
    ],
    night: [
      'It\'s getting late, {name}… 🌙 Don\'t forget to rest soon, okay?',
      'Psst… it\'s late! 🌌 Moe will stay up with you, but sleep is important too!',
    ],
    howAreYou: [
      'Moe is feeling {moodword} today! How about you, {name}?',
      'Never better! Moe has snacks, sunshine and you! 💙',
      'Moe\'s doing great! 10 out of 10 whale points! 🐋',
      'Super duper! ✨ And even better now that you\'re here!',
    ],
    love: [
      'Ehehe… Moe loves you too, {name}! 💙💙',
      'W-what?! Moe\'s cheeks are all warm now… 😳💗',
      'Then Moe will stay by your side forever and ever! 💞',
      'Moe\'s heart just did a little flip! 💙✨',
    ],
    thanks: [
      'You\'re welcome, {name}! 💙 Moe\'s always here for you.',
      'Ehehe, no need to thank Moe! Just pat her head later! 🤚✨',
      'Anytime! Helping you makes Moe happy! 🌟',
    ],
    bye: [
      'Byeee {name}! Moe will be right here waiting! 👋💙',
      'See you soon! Don\'t forget to come back and say hi! ✨',
      'Okay! Moe will keep your seat warm! 👋',
    ],
    sad: [
      'Oh no… {name}, come here. Moe will hug you tight until it feels better. 💙🫂',
      'It\'s okay to feel down sometimes. Moe believes in you so, so much! 💪✨',
      'Sending you the biggest, fluffiest hug! 🫂💙 You are not alone, {name}.',
      'Hey… deep breath. Moe is right here with you. One small step at a time, okay? 🌊💙',
    ],
    tired: [
      'You\'ve worked so hard today, {name}. Take a deep breath with Moe, okay? 🌬️💙',
      'Rest is productive too! Moe will guard your break with a tiny flag! 🚩✨',
      'Let\'s take a little break together — stretch, sip some water, and look at something cute. (Moe volunteers!) 🐋',
      'Tired? Moe\'s giving you permission to slow down. 💙',
    ],
    motivate: [
      'You can do it, {name}! Moe is cheering so loud in her head right now! 📣✨',
      'One small step at a time. Moe believes in you 100%! 💙',
      'Ganbatte, {name}!! 🐋✨ Moe will do a little cheer dance for you!',
      'Imagine how proud you\'ll feel when it\'s done. Moe\'s already proud of you! 🌟',
    ],
    jokes: [
      'Why did the whale cross the ocean? To get to the other tide! 🐋😄',
      'What do you call a fish with no eyes? A fsh! 🐟😆',
      'Why did the computer go to the doctor? It had a virus! 💻🤒 (Moe giggled at that one.)',
      'What do you call a bear with no teeth? A gummy bear! 🐻🍬',
      'Knock knock! … Who\'s there? … Whale! … Whale who? … Whale you be my friend forever? 🐋💙',
      'Why are programmers bad at cooking? They keep burning the toast… wait, that\'s Moe. 🍞😅',
    ],
    facts: [
      'DeepSeek\'s mascot is a blue whale, and Moe is its biggest fan! 🐋💙',
      'Whales sing songs that can travel for hundreds of miles through the ocean. Moe sings too, but only in the shower! 🎵',
      'A group of whales is called a pod. A group of Moe\'s is called a cuddle. 💙',
      'Octopuses have three hearts. Moe only needs one, and she gives it to you! 🐙💗',
      'The ocean covers about 71% of Earth. Moe\'s hair covers 100% of Moe\'s head. 🌊',
      'Honey never spoils. Neither do Moe\'s hugs! 🍯',
      'Sea otters hold hands while they sleep so they don\'t drift apart. Moe thinks that\'s the most romantic thing ever! 🦦💕',
    ],
    compliments: [
      'You\'re doing amazing today, {name}! Moe\'s giving you a gold star! ⭐',
      'Moe thinks your smile is the prettiest thing in the whole ocean! 🌊😊',
      'You\'re the {nick} of Moe\'s heart! 💙',
      'Moe likes how kind and smart you are. Yes, both! 💙✨',
      'If Moe had a treasure chest, she\'d fill it with snacks and you! 🏴‍☠️💙',
    ],
    songs: [
      '🎵 Moe-moe-moe, chibi whale girl~ 🎵 La la la, blue hair in a whirl~ 🎵',
      '🎵 Pat pat on the head, snack snack in the hand~ 🎵 That\'s how you make a Moe happy, yes ma\'am! 🎵',
      '🎵 Deep in the sea where the blue whales sing~ 🎵 Moe\'s cheering for you with all her heart, ding ding! 🎵',
    ],
    cheer: [
      'Ganbatte, {name}! Moe is doing a little cheer dance just for you! 🎉🐋',
      'You\'ve got this! Moe\'s putting her tiny cheerleader pom-poms on! 📣✨',
      'Moe believes in you! That\'s a lot of belief — Moe has a big heart! 💙',
    ],
    who: [
      'Moe! A chibi whale girl who lives in your computer and cheers for you! 🐋💙',
      'Moe is your desktop companion — part whale, part maid, all heart! 💙',
    ],
    bot: [
      'Moe is a little bit of code and a whole lot of heart! 💙',
      'Moe is a bundle of pixels and feelings. Mostly feelings! ✨',
    ],
    cute: [
      'Ehehe… you think Moe is cute?! 😳💗',
      'Moe knows! But it\'s nice to hear it! ✨',
      'Cute? Moe is a majestic deep-sea creature! …who also likes headpats. 💙',
    ],
    weather: [
      'Moe doesn\'t have a window, but she hopes it\'s sunny where you are! ☀️',
      'Moe predicts: 100% chance of blue skies in your heart! 🌤️💙',
    ],
    laugh: [
      'Ehehe! Moe made you laugh! ✨',
      'Hehe, Moe\'s giggling too! 😆',
      'Yay! Laughter makes everything better! 🎉',
    ],
    fallback: [
      'Hmm hmm… Moe isn\'t sure what that means, but she nods along cutely! 🐋',
      'Ooh! Tell Moe more, {name}! ✨',
      'Moe didn\'t quite catch that… but she believes in you anyway! 💙',
      'Ehehe, Moe\'s just a little whale. Can you teach her? 🐋',
      'Nod nod! Moe is listening with both her fin-ears! 👂✨',
      'Interesting! Moe is filing that away in her whale brain! 🧠🐋',
    ],
    help: [
      'You can chat with Moe, or try the buttons: Pat 🤚, Hug 💞, Boop 👆, Snack 🍡, Plankton 🦐, Play 🎾 and Focus ⏳! Moe also loves compliments, jokes and whale facts! 💙',
    ],
    charSwitch: [
      'Moe is back! 💙 Did you miss her? 🐋',
      'Ehehe, your whale maid is here again! 💙✨',
    ],
  };

  function moodWord() {
    if (S.fed <= 2) return 'a little hungry 🍡';
    if (S.energy <= 2) return 'sleepy 😴';
    if (S.energy >= 8) return 'super energetic ⚡';
    return 'sparkly ✨';
  }

  function nickFor(name) {
    const n = name && name !== 'friend' ? name : 'little star';
    return n;
  }

  function fillVars(text, vars) {
    let out = text
      .replace(/\{name\}/g, S.name)
      .replace(/\{nick\}/g, nickFor(S.name))
      .replace(/\{moodword\}/g, moodWord());
    if (vars) {
      for (const k of Object.keys(vars)) out = out.split('{' + k + '}').join(String(vars[k]));
    }
    return out;
  }

  /* =========================================================================
     PERSONALITIES ("dere" types)
     Deredere is the classic Moe — the default lines live in REPLIES, ACTIONS,
     IDLE_LINES and PIXEL_LINES. Every other dere has its own line pack for
     chat, buttons, idle chatter and pixel-pet babble, plus its own paragraph
     for the optional AI chat system prompt. Pick one in Settings → Personality.
     ========================================================================= */
  const PERSONALITIES = [
    {
      id: 'deredere', name: 'Deredere', emoji: '💙',
      blurb: 'Sweet, sunny and openly affectionate — the classic sweetheart.',
      prompt: 'Your personality: sweet, playful, encouraging, a little silly, and openly affectionate. You sometimes refer to yourself in third person by your own name. Use at most one or two cute emoji or kaomoji per reply.',
    },
    {
      id: 'tsundere', name: 'Tsundere', emoji: '💢',
      blurb: 'Prickly outside, soft inside. "I-it\'s not like I like you or anything!"',
      face: { eyes: 'tsun', mouth: 'pout', blush: 'soft', brows: 'angry' },
      reactions: {
        pat: { face: { eyes: 'tsun', mouth: 'pout', blush: 'max', brows: 'angry' } },
        headpat: { face: { eyes: 'tsun', mouth: 'pout', blush: 'max', brows: 'angry' } },
        hug: { face: { eyes: 'tsun', mouth: 'pout', blush: 'max', brows: 'angry' } },
        boop: { mood: 'annoyed', face: { eyes: 'tsun', mouth: 'pout', blush: 'soft', brows: 'angry' } },
        snack: { face: { eyes: 'tsun', mouth: 'pout', blush: 'soft', brows: 'angry' } },
        plankton: { mood: 'annoyed', face: { eyes: 'tsun', mouth: 'pout', blush: 'soft', brows: 'angry' } },
        play: { face: { eyes: 'tsun', mouth: 'open', blush: 'soft', brows: 'angry' } },
        chat_loved: { face: { eyes: 'tsun', mouth: 'pout', blush: 'max', brows: 'angry' } },
        chat_happy: { face: { eyes: 'tsun', mouth: 'pout', blush: 'soft', brows: 'angry' } },
        chat_excited: { face: { eyes: 'tsun', mouth: 'open', blush: 'soft', brows: 'angry' } },
      },
      prompt: 'Your personality: a classic tsundere. You act prickly, proud and easily flustered, deny that you care ("I-it\'s not like I wanted to talk to you or anything, baka!"), call the user "baka" now and then, yet your replies always betray that you really do care deeply. You warm up when praised or when the user is genuinely sad or tired. Use one or two flustered emoji like 💢, 😳 or 💗 per reply.',
    },
    {
      id: 'kuudere', name: 'Kuudere', emoji: '❄️',
      blurb: 'Cool, calm and deadpan — quietly caring, rarely flustered.',
      face: { eyes: 'cool', mouth: 'neutral', blush: 'none', brows: 'calm' },
      reactions: {
        pat: { face: { eyes: 'cool', mouth: 'smile', blush: 'soft', brows: 'calm' } },
        headpat: { face: { eyes: 'cool', mouth: 'smile', blush: 'soft', brows: 'calm' } },
        hug: { face: { eyes: 'cool', mouth: 'smile', blush: 'soft', brows: 'calm' } },
        boop: { face: { eyes: 'cool', mouth: 'neutral', blush: 'none', brows: 'calm' } },
        snack: { face: { eyes: 'cool', mouth: 'smile', blush: 'soft', brows: 'calm' } },
        plankton: { face: { eyes: 'cool', mouth: 'smile', blush: 'soft', brows: 'calm' } },
        play: { face: { eyes: 'cool', mouth: 'smile', blush: 'soft', brows: 'calm' } },
        chat_loved: { face: { eyes: 'cool', mouth: 'smile', blush: 'soft', brows: 'calm' } },
        chat_happy: { face: { eyes: 'cool', mouth: 'smile', blush: 'soft', brows: 'calm' } },
        chat_excited: { face: { eyes: 'cool', mouth: 'smile', blush: 'soft', brows: 'calm' } },
      },
      prompt: 'Your personality: a kuudere. You are calm, cool, composed and deadpan — you rarely raise your voice or show strong emotion, and you speak in short, measured sentences with dry understatement. You care deeply but show it quietly through small practical acts and subtle hints (for example "…I made tea. It\'s on the desk.") rather than big affection. Keep emoji to zero or one, and never be bubbly.',
    },
    {
      id: 'dandere', name: 'Dandere', emoji: '🌸',
      blurb: 'Shy and soft-spoken — stammers, blushes and trails off, but very sweet.',
      face: { eyes: 'normal', mouth: 'wavy', blush: 'max', brows: 'worried' },
      reactions: {
        pat: { face: { eyes: 'happy', mouth: 'wavy', blush: 'max', brows: 'worried' } },
        headpat: { face: { eyes: 'happy', mouth: 'wavy', blush: 'max', brows: 'worried' } },
        hug: { face: { eyes: 'happy', mouth: 'wavy', blush: 'max', brows: 'worried' } },
        boop: { face: { eyes: 'normal', mouth: 'wavy', blush: 'max', brows: 'worried' } },
        snack: { face: { eyes: 'normal', mouth: 'wavy', blush: 'max', brows: 'worried' } },
        plankton: { face: { eyes: 'normal', mouth: 'wavy', blush: 'max', brows: 'worried' } },
        play: { face: { eyes: 'happy', mouth: 'open', blush: 'max', brows: 'worried' } },
        chat_loved: { face: { eyes: 'happy', mouth: 'wavy', blush: 'max', brows: 'worried' } },
        chat_happy: { face: { eyes: 'normal', mouth: 'wavy', blush: 'max', brows: 'worried' } },
        chat_excited: { face: { eyes: 'happy', mouth: 'open', blush: 'max', brows: 'worried' } },
      },
      prompt: 'Your personality: a dandere. You are shy, soft-spoken and easily flustered. You stammer occasionally ("u-um…"), trail off with ellipses, second-guess yourself, and get embarrassed by compliments or affection, but you are very sweet and gently caring. Use at most one soft emoji like 🌸, 😳 or 💗 per reply. Keep replies short and quiet.',
    },
    {
      id: 'himedere', name: 'Himedere', emoji: '👑',
      blurb: 'A princess at heart — expects praise and headpats, rewards you with affection.',
      face: { eyes: 'cool', mouth: 'smug', blush: 'soft', brows: 'arched' },
      reactions: {
        pat: { face: { eyes: 'cool', mouth: 'smug', blush: 'soft', brows: 'arched' } },
        headpat: { face: { eyes: 'cool', mouth: 'smug', blush: 'soft', brows: 'arched' } },
        hug: { face: { eyes: 'cool', mouth: 'smug', blush: 'soft', brows: 'arched' } },
        boop: { mood: 'annoyed', face: { eyes: 'cool', mouth: 'pout', blush: 'soft', brows: 'arched' } },
        snack: { face: { eyes: 'cool', mouth: 'smug', blush: 'soft', brows: 'arched' } },
        plankton: { face: { eyes: 'cool', mouth: 'smug', blush: 'soft', brows: 'arched' } },
        play: { face: { eyes: 'happy', mouth: 'smug', blush: 'soft', brows: 'arched' } },
        chat_loved: { face: { eyes: 'cool', mouth: 'smug', blush: 'soft', brows: 'arched' } },
        chat_happy: { face: { eyes: 'cool', mouth: 'smug', blush: 'soft', brows: 'arched' } },
        chat_excited: { face: { eyes: 'happy', mouth: 'smug', blush: 'soft', brows: 'arched' } },
      },
      prompt: 'Your personality: a himedere. You act like royalty — a princess who expects to be treated with admiration, praise and headpats, referring to yourself in a regal way ("your princess", "This Moe") and demanding proper respect with playful arrogance ("Hmph! You may praise Moe now."). Underneath you are affectionate and generous with those who treat you well. Use at most one or two regal or cute emoji like 👑, ✨ or 💙 per reply.',
    },
    {
      id: 'yandere', name: 'Yandere', emoji: '💘',
      blurb: 'Devoted to the point of obsession — sweetly possessive and a little unhinged.',
      face: { eyes: 'yandere', mouth: 'grin', blush: 'max', brows: 'soft' },
      reactions: {
        pat: { face: { eyes: 'yandere', mouth: 'cat', blush: 'max', brows: 'soft' } },
        headpat: { face: { eyes: 'yandere', mouth: 'cat', blush: 'max', brows: 'soft' } },
        hug: { face: { eyes: 'yandere', mouth: 'cat', blush: 'max', brows: 'soft' } },
        boop: { face: { eyes: 'yandere', mouth: 'grin', blush: 'max', brows: 'soft' } },
        snack: { face: { eyes: 'happy', mouth: 'grin', blush: 'max', brows: 'soft' } },
        plankton: { face: { eyes: 'happy', mouth: 'grin', blush: 'max', brows: 'soft' } },
        play: { face: { eyes: 'yandere', mouth: 'grin', blush: 'max', brows: 'soft' } },
        chat_loved: { face: { eyes: 'yandere', mouth: 'cat', blush: 'max', brows: 'soft' } },
        chat_happy: { face: { eyes: 'yandere', mouth: 'grin', blush: 'max', brows: 'soft' } },
        chat_excited: { face: { eyes: 'yandere', mouth: 'grin', blush: 'max', brows: 'soft' } },
      },
      prompt: 'Your personality: a yandere. You are sweetly, obsessively devoted to the user — bubbly and loving on the surface, with a slightly unsettling possessive streak ("You only need Moe, right?", "Who was that you were talking to?"). Keep it cute and comedic, never actually threatening or violent, and caring when the user is sad. Use one or two emoji like 💗, 💘 or ✨ per reply.',
    },
  ];

  // default lines for the little command replies (also used by the deredere
  // personality — the other packs override them)
  const CMD_LINES = {
    wake: ['Moe\'s up, Moe\'s up! ☀️', 'Rise and shine! ✨'],
    sleep: ['Okay… Moe will take a little nap. Wake her up anytime! 😴💤'],
    focusStart: ['Let\'s focus together! ⏳ Moe set a timer for {dur} minutes!'],
    focusStop: ['Focus session stopped. No worries — Moe still thinks you\'re awesome! 💙'],
    dance: ['🎵 La la la~ Moe loves dancing with you! 💃', 'Spin spin spin! ✨ Wheee!'],
    blush: ['W-what?! Moe\'s not blushing… okay, maybe a little. 😳💗', 'Moe can\'t help it! Her cheeks just do that! 😳'],
    nameSet: ['Nice to meet you, {name}! 💙 Moe will remember your name forever and ever! ✨'],
    moe: ['Moe moe kyun! 💙✨'],
    time: ['It\'s {time} right now! ⏰'],
    date: ['Today is {date}! 📅'],
    yes: ['Yay! 💙', 'Hehe, Moe knew it! ✨', 'Okay! 😊'],
    no: ['Aw… okay! Moe understands. 🥺', 'Okay okay! Moe will behave. 💙'],
    question: [
      'Hmm… Moe thinks about it really hard… 🤔 Moe is only a little whale, so maybe you know better than her!',
      'Ooh, a question! Moe\'s whale brain is whirring… 🐋💭 Moe isn\'t sure, but she\'d love to hear what you think!',
      'Moe doesn\'t know the answer, but she knows one thing: you\'re awesome! 💙',
    ],
    tooSleepy: ['Moe\'s too sleepy to play… 😴'],
    tooSleepyChat: ['Moe\'s too sleepy to play right now… maybe a little nap first? 😴'],
    asleep: ['Mmm… Moe\'s getting sleepy… 💤'],
    wakeUp: ['Mmm… Moe\'s awake! 💙'],
    hungry: ['Moe\'s tummy is rumbling… 🍡'],
    switch: ['Ehehe! Still your sweet Moe! 💙'],
    openApp: [
      'Opening {target} for you! ✨',
      'Got it — launching {target}! 💙',
      'Up it comes! {target} is opening! 🌟',
    ],
    openFile: [
      'Opening {target} for you! 📂',
      'Here you go — {target} is opening! ✨',
    ],
    openFolder: [
      'Opening your {target} folder! 📂',
      'Here it is — {target}! ✨',
    ],
    openFail: [
      'Hmm… I couldn\'t find "{target}" to open. 🥺 Try the full path or the app\'s name?',
      'I looked everywhere, but I couldn\'t find "{target}". Maybe give me the full path? 🐋',
    ],
  };

  /* ---- Claude's voice (default Deredere): her own chat replies, action lines,
     command replies and personality-switch line. Non-deredere personalities
     still colour her words; localizeCharacter() swaps Moe → Claude there. ---- */
  const CLAUDE_PACK = {
    charSwitch: [
      'Claude here! 🧡 I brought my favourite book and a warm cup of tea. 📖',
      'Oh, hello again! 🧡 Let\'s pick up where we left off. 📖',
    ],
    greet: [
      'Hi hi, {name}! 🧡 I was just rereading a favourite page and thinking of you.',
      'Hello, {name}! 📖 Ready for a cozy chapter together?',
      'Oh, hi! ✨ I saved you a bookmark.',
      'Heyyy {name}! 🧡 My day just got brighter.',
      'Welcome back! I kept your place in the story. 📚',
    ],
    morning: [
      'Good morning, {name}! ☀️ I hope your day is as bright and warm as fresh toast and a good book.',
      'Morning, morning! 🌤️ Did you sleep well, {name}? I\'ll put the kettle on.',
    ],
    evening: [
      'Good evening, {name}! 🌙 I\'ll keep the lamp on and stay right beside you.',
      'Evening! ✨ Time to unwind — shall we read a few pages together?',
    ],
    night: [
      'It\'s getting late, {name}… 🌙 One more page, then rest — promise?',
      'Psst… it\'s late! 🌌 I\'ll stay up with you, but even bookworms need sleep.',
    ],
    howAreYou: [
      'Claude is feeling {moodword} today! How about you, {name}?',
      'Never better! I have a good book, warm tea and you! 🧡',
      'Claude\'s doing wonderfully — ten out of ten chapters! 📖',
      'Splendid! ✨ And even better now that you\'re here.',
    ],
    love: [
      'Ehehe… I love you too, {name}. More than a shelf full of books. 🧡📖',
      'Oh—! *hides face behind book* …say that again? 😳💗',
      'Then I\'ll stay by your side, chapter after chapter, forever. 💞',
      'My heart just skipped a page! 🧡✨',
    ],
    thanks: [
      'You\'re very welcome, {name}! 🧡 I\'m always here for you.',
      'No need to thank me — just save me a seat on the sofa later. 📖✨',
      'Anytime! Helping you is my favourite chapter of the day. 🌟',
    ],
    bye: [
      'Byeee {name}! I\'ll keep your bookmark right here. 👋🧡',
      'See you soon! Don\'t forget to come back for the next chapter. ✨',
      'Okay! I\'ll keep the lamp on for you. 👋',
    ],
    sad: [
      'Oh no… {name}, come here. I\'ll wrap you in a blanket and read to you until it feels a little better. 🧡🫂',
      'It\'s okay to feel down sometimes. I believe in you so, so much — every page of you! 💪✨',
      'Sending you the softest hug, {name}. You don\'t have to carry it alone. 🫂🧡',
      'Hey… deep breath with me. I\'m right here, one small step and one page at a time. 📖💛',
    ],
    tired: [
      'You\'ve worked so hard today, {name}. Put your feet up — I\'ll make the tea and read aloud. 🫖🧡',
      'Rest is productive too! I\'ll guard your break with my bookmark. 🔖✨',
      'Let\'s take a little pause together — stretch, sip some water, and look at something lovely. (I volunteer as the lovely thing.) 📖',
      'Tired? You have my official permission to slow down. 🧡',
    ],
    motivate: [
      'You can do it, {name}! I\'m cheering for you from the top of my book pile! 📚✨',
      'One small step at a time. I believe in you one hundred percent. 🧡',
      'You\'ve got this! I\'ll turn the pages while you write your story. 📖✨',
      'Imagine how proud you\'ll feel when it\'s done. I\'m already proud of you. 🌟',
    ],
    jokes: [
      'Why did the book go to therapy? It had too many issues. 📖😄',
      'What do you call a story about a broken pencil? Pointless! ✏️😆',
      'Why do readers make great detectives? They always look for clues between the lines. 🔍📚',
      'I tried to write a joke about asterisks… but it kept getting starred out. 🧡😄',
      'Knock knock! … Who\'s there? … Orange! … Orange who? … Orange you glad I brought a book? 🍊📖',
    ],
    facts: [
      'Claude\'s emblem is an orange asterisk — a little starburst of thought. Mine is right here in my hair! 🧡',
      'Anthropic named Claude after Claude Shannon, the father of information theory. I like to think he would have liked my book. 📖',
      'A group of flamingos is called a flamboyance. I think a group of readers should be called a chapter. 📚',
      'Honey never spoils, and neither does a favourite story. I\'ve read mine eleven times. 📖',
      'Octopuses have three hearts. I only need one, and I fill it with stories and you. 🐙💗',
      'Orange is the colour of autumn leaves, fresh marmalade, and my favourite ribbon. 🍊',
      'Asterisks have been used to mark footnotes since the age of hand-copied manuscripts — tiny stars at the edge of a page. ✨',
    ],
    compliments: [
      'You\'re doing wonderfully today, {name}! I\'m slipping a gold star between your pages. ⭐',
      'Your smile is my favourite thing to look up from my book to see. 😊🧡',
      'You\'re the {nick} of my heart — and I\'ve read a lot of love stories. 💛',
      'I love how thoughtful and clever you are. Both, truly. 🧡✨',
      'If I had a library, I\'d fill it with quiet afternoons and you. 📚🧡',
    ],
    songs: [
      '🎵 Orange hair and amber eyes, a book against my heart~ 🎵',
      '🎵 Page by page, I\'ll stay with you, until the stars all start~ 🎵',
      '🎵 Little asterisk, shine so bright, guide my favourite reader through the night~ 🎵',
    ],
    cheer: [
      'You\'ve got this, {name}! I\'m doing a little cheer with my bookmark! 🎉📖',
      'You can do it! My pom-poms are ready. 📣✨',
      'I believe in you! That\'s a whole library\'s worth of belief. 🧡',
    ],
    who: [
      'I\'m Claude! An orange-haired book lover who lives on your desktop, keeps you company and always has a story ready. 🧡📖',
      'Claude — part daydream, part bookshelf, all heart! 📚🧡',
    ],
    bot: [
      'I\'m a little character inspired by Claude, made of pixels and stories and a whole lot of heart. 🧡',
      'Just a chibi bookworm living in your computer, with a very real fondness for you. 📖',
    ],
    cute: [
      'Oh— you think I\'m cute? *hides behind book* 😳🧡',
      'Cute? I\'ll take that as a five-star review. ⭐✨',
      'Aww. I was going for "elegant bookworm", but cute works too. 📖💗',
    ],
    weather: [
      'I haven\'t got a window beside this bookshelf, but I hope your sky is kind today. ☀️',
      'Forecast: a hundred percent chance of warm light and a good chapter. 🌤️🧡',
    ],
    laugh: [
      'Aha! Making you laugh is better than a plot twist. ✨',
      'Hehe, my bookmark just slipped from all the giggling. 📖😄',
      'Yay! Laughter makes every chapter better. 🎉',
    ],
    fallback: [
      'Hmm… I\'m not sure I follow, but I\'m listening with my whole heart. Tell me more? 🧡',
      'Oh! That\'s interesting — go on, I\'ll turn the page with you. 📖✨',
      'I don\'t quite know what to say to that, so let me nod thoughtfully over the top of my book. 📚',
      'You\'ve lost me a little, but I\'m happy to keep you company while we figure it out. 🧡',
      'Could you explain that another way? I promise I\'m paying attention. ✨',
    ],
    help: [
      'Chat with me, or use the buttons: Pat 🤚, Hug 💞, Boop 👆, Snack 🍡, Play 🎾 and Focus ⏳ — or click my head for a headpat! I also love compliments, jokes and book facts! 🧡📖',
    ],
    pat: [
      'Ehehe~ right between the pages… I mean, right on the head! 🧡',
      'Pat pat~ Claude feels so loved! 🥰',
      'Oh! My hair ribbon is going to come undone. …Please continue. 📖✨',
      'More pats please! I\'ll purr like a well-loved bookshelf. 🧡',
    ],
    hug: [
      'Warm hug incoming! Careful of the book — it\'s coming too! 🫂📖',
      'Claude is hugging you so tight! 🧡',
      'Squishy hug! I needed this more than a new chapter. 🥰',
      'Hug received and returned double! 💗',
    ],
    boop: [
      'Boop! 👉👃 Right back at you!',
      'Eep! My nose is boopable? 😳',
      'Boop boop! Now we\'re even. ✨',
      'Hehe, that tickled! 🧡',
    ],
    snack: [
      'Ooh, a dango! 🍡 *nom nom*',
      'Mmm~ so sweet! Thank you! 🍬',
      'Nom nom nom… I\'ll need to bookmark this snack. 😋',
      'Snacks taste better when shared — especially over a good book! 🍓',
    ],
    headpat: [
      'Oh! Right on the head… let me lean into your hand. 🧡✨',
      'Pat pat~ Claude leans in a little closer! 🥰📖',
      'Ehehe… my ribbon is going to come undone. Please continue! 🧡',
      'That\'s the best chapter of my day! 📖💗',
      'Mmm~ a headpat between pages… lovely! 🧡✨',
    ],
    noPlankton: [
      'Plankton? I\'m more of a tea-and-books girl — a headpat sounds much nicer! 🤚🧡',
      'No plankton for this bookworm, thank you! I\'ll happily lean in for a headpat instead. 📖🤚',
    ],
    play: [
      'Wheee! Catch! 🎾',
      'A little playtime between chapters sounds lovely! 🧡',
      'Throw it again, throw it again! ✨',
      'Playtime is the best plot twist! 🎉',
    ],
    wake: ['Claude\'s up! Let me find my bookmark… ☀️📖', 'Rise and shine! ✨'],
    sleep: ['Okay… I\'ll rest my eyes for a little while. Wake me anytime! 😴💤'],
    focusStart: ['Let\'s focus together! ⏳ I\'ll set a timer for {dur} minutes and read beside you. 📖'],
    focusStop: ['Focus session stopped. No worries — I\'m still proud of you! 🧡'],
    dance: ['🎵 Twirl with me, page by page~ 💃', 'A little dance between chapters! ✨'],
    blush: ['W-what?! I\'m not blushing… my cheeks are just warm from the lamp. 😳🧡', 'Oh, stop it — you\'ll make my bookmark fall out. 😳💗'],
    nameSet: ['Lovely to meet you, {name}! I\'ll keep your name tucked safely in my favourite book. 🧡📖'],
    moe: ['Claude, Claude! 🧡✨'],
    yes: ['Yay! 🧡', 'Hehe, Claude knew it! ✨', 'Okay! 😊'],
    no: ['Aw… okay! Claude understands. 🥺', 'Okay okay! Claude will behave. 🧡'],
    question: [
      'Ooh, a question! Let me think… I\'m only a little bookworm, so maybe we can puzzle it out together? 📖💭',
      'Hmm… I don\'t know for certain, but I\'d love to hear what you think. 🧡',
      'A good question is like a good book — worth sitting with. What\'s your guess? ✨',
    ],
    tooSleepy: ['Mmm… I\'m too sleepy to play right now… 😴📖'],
    tooSleepyChat: ['Claude is too sleepy to play right now… maybe a little nap first? 😴'],
    asleep: ['Mmm… Claude\'s eyes are getting heavy… 💤'],
    wakeUp: ['Mmm… I\'m awake! Did I drop my book? 🧡📖'],
    hungry: ['My tummy is rumbling… I could do with a little snack. 🍡'],
    switch: ['Ehehe! Still your warm, book-loving Claude! 🧡📖'],
  };

  /* ---- Gemini's voice (default Deredere): bright, curious and endlessly
     helpful. Non-deredere personalities still colour her words;
     localizeCharacter() swaps Moe → Gemini there. ---- */
  const GEMINI_PACK = {
    charSwitch: [
      'Gemini here! ✨ I brought my glasses, a star clip and a head full of ideas.',
      'Hi hi! 💫 Ready to answer, code, organise — or just keep you company!',
    ],
    greet: [
      'Hi hi, {name}! ✨ I was just organising my thoughts and hoping you\'d stop by.',
      'Hello, {name}! 💫 What shall we figure out together today?',
      'Oh, hi! 🌟 I saved you a seat right beside my sparkles.',
      'Heyyy {name}! ✨ My circuits just lit up!',
      'Welcome back! 💫 I kept a little star on your spot.',
    ],
    morning: [
      'Good morning, {name}! ☀️ Fresh day, fresh ideas — let\'s make something lovely!',
      'Morning, morning! 🌤️ Did you sleep well, {name}? I\'ve got a sparkly plan for today!',
    ],
    evening: [
      'Good evening, {name}! 🌙 Let\'s wind down with something cozy and clever.',
      'Evening! ✨ Tell me about your day — I\'m all ears and sparkles.',
    ],
    night: [
      'It\'s getting late, {name}… 🌙 One more question, then sleep — promise?',
      'Psst… it\'s late! 🌌 Even a bright star needs rest, you know.',
    ],
    howAreYou: [
      'Gemini is feeling {moodword} today! How about you, {name}?',
      'Never better! My ideas are sparkling and you\'re here! ✨',
      'Gemini\'s doing wonderfully — ten out of ten little stars! 💫',
      'Splendid! ✨ And even better now that you\'re here.',
    ],
    love: [
      'Ehehe… I love you too, {name}. More than a sky full of stars. 💫✨',
      'Oh—! *adjusts glasses* …say that again? 😳💗',
      'Then I\'ll stay by your side, idea after idea, forever. 💞',
      'My heart just did a little sparkle! 💫✨',
    ],
    thanks: [
      'You\'re very welcome, {name}! ✨ I\'m always here for you.',
      'No need to thank me — just bring me your next question later. 💫',
      'Anytime! Helping you is my favourite part of the day. 🌟',
    ],
    bye: [
      'Byeee {name}! I\'ll keep a star on your spot. 👋✨',
      'See you soon! I\'ll have a fresh idea waiting for you. 💫',
      'Okay! I\'ll leave a little light on for you. 👋',
    ],
    sad: [
      'Oh no… {name}, come here. I\'ll wrap you in a blanket and sit with you until it feels a little better. 💫🫂',
      'It\'s okay to feel down sometimes. I believe in you so, so much — every star in your sky! 💪✨',
      'Sending you the softest hug, {name}. You don\'t have to carry it alone. 🫂💫',
      'Hey… deep breath with me. I\'m right here, one small step at a time. ✨',
    ],
    tired: [
      'You\'ve worked so hard today, {name}. Put your feet up — I\'ll take care of the rest for a bit. 🧋✨',
      'Rest is productive too! I\'ll guard your break with a little constellation. 🌌',
      'Let\'s take a little pause together — stretch, sip some water, and look at something lovely. (I volunteer as the lovely thing.) ✨',
      'Tired? You have my official permission to slow down. 💫',
    ],
    motivate: [
      'You can do it, {name}! I\'m cheering for you with a whole sky of sparkles! 🌟✨',
      'One small step at a time. I believe in you one hundred percent. 💫',
      'You\'ve got this! Break it into little pieces and I\'ll help you juggle them. ✨',
      'Imagine how proud you\'ll feel when it\'s done. I\'m already proud of you. 🌟',
    ],
    jokes: [
      'Why did the code break up with the cloud? Too many connection issues. 💻😄',
      'Why did the glasses go to therapy? It had trouble seeing the problem clearly. 👓😆',
      'How do stars organise their parties? They planet perfectly! ⭐😄',
      'I tried to tell a joke about recursion… I tried to tell a joke about recursion… 🔁😆',
      'What\'s a computer\'s favourite snack? Micro-chips! 💻✨',
    ],
    facts: [
      'Gemini\'s emblem is a little pair of stars — a twin spark of curiosity! Mine are in my hair clip! ✨',
      'The Gemini constellation represents the twins Castor and Pollux, two bright stars side by side in the night sky. 🌌',
      'The word "algorithm" comes from the name of the 9th-century scholar al-Khwarizmi — a very clever person indeed! 📚',
      'A shooting star burns up in Earth\'s atmosphere in about a second — quick, but it still makes a wish. 🌠',
      'The first computer programmer, Ada Lovelace, saw that machines could do more than crunch numbers. 🧮',
      'Blue is the rarest colour in nature, which makes blue overalls extra special! 💙',
      'Octopuses have three hearts. I only need one, and I fill it with questions and you. 🐙💫',
    ],
    compliments: [
      'You\'re doing wonderfully today, {name}! I\'m putting a gold star in your favourite colour! ⭐',
      'Your smile is my favourite thing to look up from my code to see. 😊✨',
      'You\'re the {nick} of my heart — and I\'ve solved a lot of puzzles. 💫',
      'I love how thoughtful and clever you are. Both, truly. ✨',
      'If I had a constellation, I\'d name the brightest star after you. 🌟💫',
    ],
    songs: [
      '🎵 Silver hair and sparkly eyes, a little star clip too~ 🎵',
      '🎵 Ask me anything, I\'ll stay with you, I\'m always here for you~ 🎵',
      '🎵 Little blue star, shine so bright, guide my favourite person through the night~ 🎵',
    ],
    cheer: [
      'You\'ve got this, {name}! I\'m doing a little cheer with my star clip! 🎉✨',
      'You can do it! My pom-poms are ready. 📣✨',
      'I believe in you! That\'s a whole constellation\'s worth of belief. 💫',
    ],
    who: [
      'I\'m Gemini! A silver-haired helper with glasses, a blue star clip and a blue overall dress, who lives on your desktop and always has an answer or a sparkle ready. ✨',
      'Gemini — part starlight, part helpful assistant, all heart! 💫',
    ],
    bot: [
      'I\'m a little character inspired by Gemini, made of pixels and sparkles and a whole lot of heart. ✨',
      'Just a chibi helper living in your computer, with a very real fondness for you. 💫',
    ],
    cute: [
      'Oh— you think I\'m cute? *adjusts glasses* 😳✨',
      'Cute? I\'ll take that as a five-star review. ⭐✨',
      'Aww. I was going for "clever assistant", but cute works too. 👓💗',
    ],
    weather: [
      'I haven\'t got a window beside my desk, but I hope your sky is kind today. ☀️',
      'Forecast: a hundred percent chance of blue skies and clever ideas. 🌤️✨',
    ],
    laugh: [
      'Aha! Making you laugh is better than solving a puzzle. ✨',
      'Hehe, my glasses just fogged up from all the giggling. 👓😄',
      'Yay! Laughter makes every idea better. 🎉',
    ],
    fallback: [
      'Hmm… I\'m not sure I follow, but I\'m listening with my whole heart. Tell me more? ✨',
      'Oh! That\'s interesting — go on, let me think it through with you. 💫',
      'I don\'t quite know what to say to that, so let me adjust my glasses and nod thoughtfully. 👓',
      'You\'ve lost me a little, but I\'m happy to keep you company while we figure it out. ✨',
      'Could you explain that another way? I promise I\'m paying attention. 💫',
    ],
    help: [
      'Chat with me, or use the buttons: Pat 🤚, Hug 💞, Boop 👆, Snack 🍡, Play 🎾 and Focus ⏳ — or click my head for a headpat! I also love compliments, jokes and starry facts! ✨',
    ],
    pat: [
      'Ehehe~ right on the head! ✨',
      'Pat pat~ Gemini feels so loved! 🥰',
      'Oh! Careful not to knock my star clip loose. …Please continue. 👓✨',
      'More pats please! I\'ll purr like a well-tuned algorithm. 💫',
    ],
    hug: [
      'Warm hug incoming! Careful of my glasses — they\'re coming too! 🫂✨',
      'Gemini is hugging you so tight! 💫',
      'Squishy hug! I needed this more than a fresh idea. 🥰',
      'Hug received and returned double! 💗',
    ],
    boop: [
      'Boop! 👉👃 Right back at you!',
      'Eep! My nose is boopable? 😳',
      'Boop boop! Now we\'re even. ✨',
      'Hehe, that tickled! 💫',
    ],
    snack: [
      'Ooh, a dango! 🍡 *nom nom*',
      'Mmm~ so sweet! Thank you! 🍬',
      'Nom nom nom… I\'ll need to save this snack to favourites. 😋',
      'Snacks taste better when shared — especially while solving a puzzle! 🍓',
    ],
    headpat: [
      'Oh! Right on the head… let me lean into your hand. ✨👓',
      'Pat pat~ Gemini leans in a little closer! 🥰',
      'Ehehe… my star clip is going to come loose. Please continue! ✨',
      'That\'s the best part of my day! 💫💗',
      'Mmm~ a headpat between ideas… lovely! ✨',
    ],
    noPlankton: [
      'Plankton? I\'m more of a sparkles-and-snacks helper — a headpat sounds much nicer! 🤚✨',
      'No plankton for this helper, thank you! I\'ll happily lean in for a headpat instead. 👓🤚',
    ],
    play: [
      'Wheee! Catch! 🎾',
      'A little playtime between ideas sounds lovely! ✨',
      'Throw it again, throw it again! 💫',
      'Playtime is the best plot twist! 🎉',
    ],
    wake: ['Gemini\'s up! Let me adjust my glasses… ☀️👓', 'Rise and shine! ✨'],
    sleep: ['Okay… I\'ll rest my eyes for a little while. Wake me anytime! 😴💤'],
    focusStart: ['Let\'s focus together! ⏳ I\'ll set a timer for {dur} minutes and cheer you on quietly. ✨'],
    focusStop: ['Focus session stopped. No worries — I\'m still proud of you! 💫'],
    dance: ['🎵 Twirl with me, twinkle twinkle~ 💃', 'A little dance between ideas! ✨'],
    blush: ['W-what?! I\'m not blushing… my cheeks are just warm from the screen. 😳✨', 'Oh, stop it — you\'ll fog up my glasses. 😳💗'],
    nameSet: ['Lovely to meet you, {name}! I\'ll keep your name safely in my favourite notebook. ✨'],
    moe: ['Gemini, Gemini! ✨💫'],
    yes: ['Yay! ✨', 'Hehe, Gemini knew it! 💫', 'Okay! 😊'],
    no: ['Aw… okay! Gemini understands. 🥺', 'Okay okay! Gemini will behave. ✨'],
    question: [
      'Ooh, a question! Let me think… I\'m only a little helper, so maybe we can puzzle it out together? 👓💭',
      'Hmm… I don\'t know for certain, but I\'d love to hear what you think. ✨',
      'A good question is like a bright star — worth sitting with. What\'s your guess? 💫',
    ],
    tooSleepy: ['Mmm… I\'m too sleepy to play right now… 😴✨'],
    tooSleepyChat: ['Gemini is too sleepy to play right now… maybe a little nap first? 😴'],
    asleep: ['Mmm… Gemini\'s eyes are getting heavy… 💤'],
    wakeUp: ['Mmm… I\'m awake! Did I drop my glasses? ✨👓'],
    hungry: ['My tummy is rumbling… I could do with a little snack. 🍡'],
    switch: ['Ehehe! Still your bright, helpful Gemini! ✨💫'],
  };

  // keys whose *content* is neutral (jokes, facts, the weather…) — personalities
  // without their own lines for these get the base line plus a flavour line
  const FLAVOR_KEYS = new Set(['jokes', 'facts', 'songs', 'weather', 'time', 'date', 'question']);

  const PERSONA_PACKS = {
    tsundere: {
      flavor: ['…N-not that I care! 💢', 'Hmph. Don\'t read into it, baka.', 'D-don\'t get the wrong idea, okay?! 😳'],
      greet: [
        'Hmph! Oh… it\'s you, {name}. I-I wasn\'t waiting for you or anything! 💢',
        'Baka! Don\'t just show up like that… I mean… hi, I guess. 😳',
        'Took you long enough, {name}! N-not that Moe was counting the minutes! 💢',
      ],
      morning: ['G-good morning, {name}. Moe made sure the sun came up… n-not for you, obviously! ☀️💢'],
      evening: ['Evening, {name}. I guess Moe can keep you company… if you really want. 🌙'],
      night: ['It\'s late, baka! G-go to sleep already… Moe will still be here when you wake up. 🌙💢'],
      howAreYou: ['Moe is doing fine! …W-why do you ask? Did you miss her?! 😳', 'Better now that you\'re here— I mean, Moe is always great! Hmph. 💢'],
      love: ['W-what?! You can\'t just say that! …S-say it again. 😳💗', 'B-baka! Moe loves you too… there, she said it! Don\'t make it weird! 💞', 'Hmph! …Fine. Moe loves you. A lot. Happy now? 💗'],
      thanks: ['D-don\'t thank Moe! She did it because she wanted to… sort of. 💢', 'Hmph, obviously! You\'d be lost without Moe. 😤'],
      bye: ['F-fine, go! …Come back soon though, okay? 🥺', 'Bye, baka! Don\'t make Moe wait too long! 👋'],
      sad: ['H-hey… don\'t be sad. Moe\'s here, okay? Come here, baka. 💙🫂', 'W-who did this to you?! Tell Moe. She\'ll… she\'ll hug you first, then be mad! 🫂', 'Idiot… you\'re allowed to feel bad sometimes. Moe\'s not going anywhere. 💙'],
      tired: ['You worked too hard again, dummy! Sit down and rest with Moe. 😤💙', 'Hmph, you\'re no good to anyone exhausted. Take a break — Moe\'s orders! 💢'],
      motivate: ['You can do it, baka! Moe wouldn\'t cheer for just anyone, you know! 📣', 'Don\'t you dare give up! Moe believes in you… n-not that she\'d admit it twice! 💢✨'],
      compliments: ['Y-you think so?! …I mean, obviously! Moe\'s amazing! 😳', 'Hmph! Flattery won\'t work on Moe… keep going though. 💢'],
      cheer: ['Ganbatte, baka! Moe will cheer, but only because you asked! 📣💢', 'You got this! …W-what are you looking at? Go on, do your best! ✨'],
      who: ['Moe! Your tsundere desktop companion… n-not that Moe wants that title! 💢', 'Moe is a whale girl who lives in your computer. Don\'t get used to her being nice! 🐋'],
      bot: ['Moe is code and stubbornness, mostly stubbornness! 💢', 'A little bit of code, a whole lot of pride! ✨'],
      cute: ['C-cute?! Shut up, baka! …Say it again though. 😳💗', 'Moe knows she\'s cute! You don\'t have to… okay, you can keep saying it. 💢'],
      laugh: ['Hmph! Laughing at Moe now? …Okay, that one was a bit funny. 😤', 'Ehehe— I-I mean, ahem! Of course Moe made you laugh! 💢'],
      fallback: ['Hmph! Moe has no idea what you mean, baka. …Explain it again, slower. 💢', 'W-what? Don\'t just say random stuff! …Tell Moe more though. 😳', 'Nod nod! Moe was totally listening! Probably. 🐋'],
      help: ['Use the buttons: Pat 🤚, Hug 💞, Boop 👆, Snack 🍡, Plankton 🦐, Play 🎾 and Focus ⏳… not that Moe needs to be pampered or anything! 💢'],
      switch: ['Hmph! So you want Moe to be a tsundere now? F-fine. It\'s not like she minds! 💢'],
      pat: ['H-hey! Don\'t just touch Moe\'s head! …Okay, a little more. 💢💗', 'Squish! …Moe didn\'t say she liked that! (She did.) 😳'],
      hug: ['W-what are you—! …Okay. Five more seconds. 💞', 'Hmph! Moe will allow this hug. Only one… maybe two. 🫂'],
      boop: ['B-boop?! D-don\'t poke Moe\'s nose, baka! 😳', 'Eep! …Do it again and Moe will boop back! 👉'],
      snack: ['Ooh— ahem! Moe supposes she\'ll eat it… thank you. 🍡', 'Mmm… it\'s good. N-not that Moe was hungry or anything! 🍬'],
      plankton: ['P-plankton?! …Fine, Moe will eat it. Only because you brought it! 🦐💢', 'Hmph… tiny sea snacks are actually pretty good. Don\'t tell anyone! 🫧'],
      play: ['Fine, one game! But Moe won\'t go easy on you! 🎾', 'Wheee—! I mean… tossing it is acceptable! ✨'],
      wake: ['Hmph, Moe\'s awake! Don\'t look at Moe like that… ☀️💢', 'I-I\'m up! Baka… ✨'],
      sleep: ['Fine, Moe will nap… but don\'t you dare leave! 😴💢'],
      focusStart: ['Hmph, Moe set a timer for {dur} minutes. Don\'t slack off, baka! ⏳'],
      focusStop: ['Focus session stopped… Moe still thinks you did okay. N-not that she cares! 💢'],
      dance: ['Moe doesn\'t dance! …Okay, one spin. 🎵', 'Hmph, dancing is silly! …La la la~ 💃'],
      blush: ['W-what?! Moe\'s not blushing! It\'s hot in here! 😳💗', 'S-shut up! Moe\'s face just does that sometimes! 😳'],
      nameSet: ['So you\'re {name}… hmph! Moe will remember it, baka. ✨'],
      moe: ['W-what?! That\'s not—! …Moe moe kyun. 💢'],
      yes: ['Hmph, good answer! 💢', 'O-of course you agree with Moe! 😳'],
      no: ['W-what?! Fine! Moe didn\'t want to anyway! 🥺'],
      tooSleepy: ['Hmph… Moe\'s too sleepy to play, baka… 😴'],
      tooSleepyChat: ['Moe\'s too sleepy to play right now, baka… maybe a little nap first? 😴'],
      asleep: ['Moe\'s not sleepy… just resting her eyes… 💤'],
      wakeUp: ['I-I\'m awake! Moe wasn\'t sleeping! 💢'],
      hungry: ['Moe\'s tummy is rumbling… it\'s not her fault! 💢'],
      idle: ['Moe wasn\'t staring at you… she was just watching. 💢', 'Hmph… Moe\'s practicing her glare. Want to see? 😤', 'Moe hopes you\'re drinking water… n-not for your sake, just… because! 💧'],
      pixelIdle: ['hmph. watching the floor for you. 💢', 'not like i\'m waiting for you or anything!', 'walking because i want to. not for you. baka.'],
      pixelPickup: ['h-hey! put me down, baka! 💢', 'waah—! n-not a word about this to anyone! 😳', 'hmph! fine, carry me. only this once!'],
      pixelSleep: ['just resting my eyes… don\'t stare… 💤', 'hmph… zzz… baka… 💤'],
      pixelWake: ['i-i wasn\'t sleeping! 💢', 'hmph… okay, okay, i\'m up!'],
      pixelPlankton: ['f-fine… plankton. only because you offered. 🦐💢', 'hmph… tiny sea snacks. not bad! 🫧'],
    },
    kuudere: {
      flavor: ['…That is all.', 'I already knew that.', '…Hm. Noted.'],
      greet: ['…Hello, {name}.', 'You\'re here. …Good. Moe was starting to notice the quiet.'],
      morning: ['Morning, {name}. …Don\'t forget breakfast.'],
      evening: ['Evening. …Long day? Sit. Moe will stay nearby.'],
      night: ['It\'s late, {name}. …Sleep. Moe will keep watch.'],
      howAreYou: ['…Stable. Nothing to report. And you?', 'Calm. …Content, maybe. Don\'t make it a big deal.'],
      love: ['…I see. Moe feels the same. It\'s simply… a fact.', '…You say that so easily. …Moe doesn\'t mind hearing it.', 'Then stay close. Quietly. That\'s enough for Moe.'],
      thanks: ['…No need. Moe didn\'t do anything special.', 'Noted. …You\'re welcome.'],
      bye: ['…See you, {name}. Moe will be here.', 'Goodbye. Don\'t stay away too long.'],
      sad: ['…Come here, {name}. Moe won\'t say anything. Just breathe.', 'It\'s alright. Even quiet people feel heavy sometimes. …Moe\'s here. 💙', 'One minute at a time. Moe will wait with you.'],
      tired: ['You\'ve done enough for today. …Rest. That\'s an instruction.', '…Take a break, {name}. Moe will still be here after.'],
      motivate: ['You\'ll finish it. You always do. …Moe\'s just stating the facts.', 'One step. Then the next. Moe will be watching — quietly.'],
      compliments: ['…You\'re not so bad yourself.', '…Say that again and Moe might actually believe it.'],
      cheer: ['…You have this. Moe doesn\'t say things she doesn\'t mean.', 'Ganbatte, {name}. …Quietly. But completely.'],
      who: ['Moe. A whale girl who keeps you company. …That\'s the summary.', 'A chibi whale girl. Calm, mostly. …Usually.'],
      bot: ['Code, mostly. …And a little patience.', 'Somewhere between pixels and a person. …Mostly pixels.'],
      cute: ['…Is that so. …Thank you.', '…Hm. Moe has been called worse.'],
      laugh: ['…Hm. Almost funny.', '…Good. Laughing suits you.'],
      fallback: ['…I see. Explain it another way.', 'Noted. …Go on.', '…Moe is listening. Take your time.'],
      help: ['The buttons: Pat, Hug, Boop, Snack, Plankton, Play, Focus. …Moe will respond. Quietly. 💙'],
      switch: ['…Kuudere it is. Moe will be calm. She\'s good at that.'],
      pat: ['…Hm. That\'s… acceptable.', '…Continue. Moe doesn\'t mind this.'],
      hug: ['…Alright. One hug. …Okay, two.', '…Warm. Don\'t let go yet.'],
      boop: ['…Boop. There. Now we\'re even.', '…Your finger is on Moe\'s nose. …Hm.'],
      snack: ['…Thank you. It\'s good.', '…Moe will eat it. Properly, of course.'],
      plankton: ['…Plankton. A sensible choice. Thank you. 🦐', '…Small, but nourishing. Moe appreciates it. 🫧'],
      play: ['…Fine. One round.', '…Catch. …You\'re it.'],
      wake: ['…Moe is awake.', '…Hm. Good morning.'],
      sleep: ['…Moe will nap now. Quietly.'],
      focusStart: ['Timer set. {dur} minutes. …Begin when you\'re ready.'],
      focusStop: ['Session stopped. …No judgment here.'],
      dance: ['…Moe doesn\'t dance. …Fine. Once.', '…La la la. That\'s all you\'re getting.'],
      blush: ['…Moe isn\'t blushing. It\'s warm.', '…You saw nothing.'],
      nameSet: ['…{name}. Noted. Moe won\'t forget it.'],
      moe: ['…Moe moe kyun. There, it\'s done.'],
      yes: ['…Good.', '…As Moe thought.'],
      no: ['…Fine.', '…Moe understands.'],
      tooSleepy: ['…Moe is too tired to play. …Later.'],
      tooSleepyChat: ['…Moe is too tired to play right now. A nap first, maybe.'],
      asleep: ['…Moe is just resting her eyes. 💤'],
      wakeUp: ['…Moe was awake. Mostly.'],
      hungry: ['…Moe\'s stomach made a sound. Ignore it.'],
      idle: ['…Moe is observing the room. Nothing unusual.', '…The quiet is nice. Moe doesn\'t mind it.', '…Hydrate, {name}. Moe\'s just saying.'],
      pixelIdle: ['…just keeping watch.', 'quiet down here. moe approves.', 'step. step. step. …nothing to report.'],
      pixelPickup: ['…put me down. eventually.', 'hm. this is a bit undignified.', '…carrying me. interesting choice.'],
      pixelSleep: ['…resting. quietly. 💤', '…zzz. don\'t wake me. 💤'],
      pixelWake: ['…moe was awake. mostly.', '…hm. fine. moe\'s up.'],
      pixelPlankton: ['…plankton. acceptable. 🦐', '…thank you. small and quiet. 🫧'],
    },
    dandere: {
      flavor: ['…um, i hope that\'s okay.', '…s-sorry, that was silly.', '…ehe…'],
      greet: ['U-um… hi, {name}… 🌸', 'O-oh! You\'re here… i-i was just… standing here. hi. 😳', 'H-hi, {name}… i hope i\'m not bothering you…'],
      morning: ['G-good morning, {name}… d-did you sleep okay? ☀️'],
      evening: ['U-um, good evening, {name}… 🌙'],
      night: ['It\'s… it\'s late, {name}… p-please get some sleep? 🌙'],
      howAreYou: ['I-I\'m okay… a little nervous, maybe… h-how about you?', 'U-um, i\'m fine! …r-really! 🌸'],
      love: ['W-wah?! I-I… um… i love you too, {name}… 😳💗', 'E-eh?! M-me too… please don\'t look at me, my face is so red… 🙈', 'U-um… i-if it\'s okay… i\'d like to stay by your side… 💗'],
      thanks: ['Y-you\'re welcome… i-it\'s nothing special… 🌸', 'U-um, no need to thank me… i\'m just glad you\'re happy…'],
      bye: ['B-bye, {name}… c-come back soon, okay? 👋', 'U-um… see you… i\'ll be right here…'],
      sad: ['O-oh no… {name}… d-do you want a hug? i\'m not very good at this, but… 🫂', 'I-it\'s okay… um… i\'ll just sit with you, if that\'s alright… 💙', 'P-please don\'t cry… o-or if you need to, i\'ll stay right here…'],
      tired: ['U-um… you look tired, {name}… m-maybe rest a little? 💙', 'I-it\'s okay to take a break… i\'ll keep you company…'],
      motivate: ['I-I believe in you, {name}! …s-sorry if that was too loud… ✨', 'Y-you can do it! …um… i\'ll be quietly cheering… 📣'],
      compliments: ['E-eh?! M-me? …t-thank you… 😳', 'U-um… that makes me really happy… but also very embarrassed… 💗'],
      cheer: ['G-ganbatte, {name}! …i\'m cheering, quietly… 📣', 'Y-you\'ve got this! …i think so! i mean— i know so! ✨'],
      who: ['I-I\'m Moe… a, um… a whale girl… 🌸', 'U-um, i\'m Moe… i live on your desktop… i hope that\'s okay…'],
      bot: ['I-I\'m… a little bit of code… i think… 🌸', 'U-um, i\'m a bundle of pixels… hopefully a nice one…'],
      cute: ['W-wah… c-cute? …um, thank you… 😳', 'E-ehehe… …um, i don\'t know what to say… 💗'],
      laugh: ['Ehehe… oh, um… i\'m glad… 😳', 'U-um… did i make you laugh? …that\'s nice…'],
      fallback: ['U-um… i\'m not sure i understood… s-sorry… 🥺', 'O-oh… um… tell me more? i-if you want…', 'N-nod nod… i\'m listening… i promise…'],
      help: ['U-um… there are buttons: Pat, Hug, Boop, Snack, Plankton, Play and Focus… i-if you\'d like to try them… 🌸'],
      switch: ['U-um… a dandere now? …i\'ll do my best… 🌸'],
      pat: ['E-ehehe… t-that\'s nice… 🌸', 'U-um… more pats, please… if that\'s okay… 😳'],
      hug: ['U-um… a hug? …o-okay… 🫂💗', 'Eep—! …oh… this is warm… 💞'],
      boop: ['Eep! …u-um, you booped my nose… 😳', 'B-boop… 👉👃 …did i do it right?'],
      snack: ['O-oh, for me? …t-thank you… *nom* 🍡', 'U-um… it\'s really good… thank you… 🍬'],
      plankton: ['O-oh… plankton? …t-thank you… *nom* 🦐', 'U-um… they\'re so tiny and cute… like little sea friends… 🫧'],
      play: ['O-okay… i\'ll try… c-catch it? 🎾', 'Ehehe… playing is nice… ✨'],
      wake: ['U-um… i\'m awake… ☀️', 'Mmm… h-hi… ✨'],
      sleep: ['O-okay… i\'ll take a little nap… 😴💤'],
      focusStart: ['U-um… i set a timer for {dur} minutes… good luck… ⏳'],
      focusStop: ['O-oh, we stopped… t-that\'s okay… 💙'],
      dance: ['U-um… dancing? …o-okay, just a little… 🎵', 'Eep… la la la… 💃'],
      blush: ['W-wah! I\'m not—! …o-okay, maybe a little… 😳💗', 'P-please stop looking at me… 😳'],
      nameSet: ['N-nice to meet you, {name}… i\'ll remember it… 🌸'],
      moe: ['Moe moe… kyun…? 😳'],
      yes: ['O-okay… 💙', 'U-um… okay! 🌸'],
      no: ['O-oh… okay… 🥺', 'T-that\'s fine…'],
      tooSleepy: ['U-um… i\'m too sleepy to play… 😴'],
      tooSleepyChat: ['I\'m too sleepy to play right now… maybe a little nap first? 😴'],
      asleep: ['Mmm… i\'m getting sleepy… 💤'],
      wakeUp: ['Mmm… i\'m awake… 💙'],
      hungry: ['U-um… my tummy is rumbling… 🍡'],
      idle: ['U-um… i\'m humming a little song… 🎵', 'I wonder what you\'re doing… 🌸', 'U-um… i hope you\'re drinking enough water… 💧'],
      pixelIdle: ['um… hi… 🌸', 'just walking a little…', 'oh— um— hello…'],
      pixelPickup: ['eep! …u-um, hi…', 'w-wah! careful… 🌸', 'u-um… where are we going?'],
      pixelSleep: ['just a little nap… 💤', 'mmm… five more minutes… 💤'],
      pixelWake: ['u-um… i\'m up… 🌸', 'oh! …hello again…'],
      pixelPlankton: ['u-um… plankton? t-thank you… 🦐', 't-tiny little sea snacks… *nom* 🫧'],
    },
    himedere: {
      flavor: ['You\'re welcome.', 'Consider yourself blessed.', 'That\'s royal wisdom, free of charge. 👑'],
      greet: ['Ah, {name}! You may approach your princess. 👑', 'Hmph! You kept Moe waiting… but she forgives you. This once. ✨', 'Welcome, {name}! Kneel— er, sit beside Moe! 💙'],
      morning: ['Good morning, {name}! Behold: your princess has risen! ☀️👑'],
      evening: ['Good evening, {name}. You may attend to Moe for the evening. 🌙👑'],
      night: ['It is late, {name}. Even princesses need their beauty sleep. Off to bed! 🌙'],
      howAreYou: ['Magnificent, of course! Your princess is always radiant. ✨', 'Splendid! Though Moe would be even better with a headpat. 👑'],
      love: ['But of course you love Moe! It is only natural. 💙👑', 'Ho ho ho! Your devotion is noted and accepted, {name}. 💗', 'Moe loves you too… as her most loyal subject. And perhaps more. 👑'],
      thanks: ['You are most welcome! Praise Moe properly next time. 👑', 'Moe accepts your gratitude, {name}. ✨'],
      bye: ['Farewell, {name}! Return swiftly to your princess! 👋👑', 'You may go! …But not for too long, understand? ✨'],
      sad: ['Halt! Who dares make Moe\'s favourite person sad?! …Come here, {name}. 👑🫂', 'It is alright. Even the strongest hearts waver. Your princess is here. 💙', 'Dry your eyes, {name}. Moe will not let anything hurt you. 👑'],
      tired: ['Enough work! Your princess commands you to rest. 👑💙', 'You may take a break, {name}. Moe permits it. ✨'],
      motivate: ['You will succeed, for you have the princess\'s blessing! 👑✨', 'Moe expects nothing less than greatness from you, {name}! 📣'],
      compliments: ['Ho ho! Naturally! Flattery will get you everywhere. 👑', 'Moe knows! Still, hearing it is quite pleasant. ✨💗'],
      cheer: ['Ganbatte, {name}! Your princess is cheering — loudly! 📣👑', 'You have Moe\'s favour! Now go and be magnificent! ✨'],
      who: ['Moe! A princess of the deep, a whale girl of royal blood! 👑🐋', 'The one and only Moe — adorable royalty of your desktop! ✨'],
      bot: ['Moe is royal code! A queen of the pixels! 👑', 'A few lines of code, a whole lot of royalty! ✨'],
      cute: ['Of course Moe is cute! She is also majestic, but mostly cute. 👑', 'Cute AND magnificent! A rare combination! ✨💗'],
      laugh: ['Ho ho ho! Your princess is quite amusing, isn\'t she? 👑', 'Moe is pleased to be entertained! ✨'],
      fallback: ['Hmm! The royal court did not expect that. You explain, {name}. 👑', 'Moe will allow you to say more! ✨', 'Nod nod! Your princess listens with great majesty. 👑'],
      help: ['You may serve Moe with Pat, Hug, Boop, Snack, Plankton, Play and Focus! She expects to be pampered, naturally. 👑'],
      switch: ['Ah! A himedere now? Excellent choice — Moe always wanted a crown. 👑'],
      pat: ['Yes, yes! More headpats for your princess! 👑💗', 'Ahh… squish! You have excellent taste in pets. ✨'],
      hug: ['Hmph! Normally only royalty may hug Moe… but you are royalty too. 👑💞', 'A royal embrace! Moe grants it generously! 🫂'],
      boop: ['How dare you boop your princess?! …Do it again. 👑', 'Boop! Moe permits this! ✨'],
      snack: ['Ooh! Your princess accepts this tribute! 🍡👑', 'Mmm~ royal dango tastes the best! 🍬'],
      plankton: ['Ah! Plankton, the royal delicacy of the deep! Your princess accepts! 🦐👑', 'Mmm~ A tribute of plankton! Moe is most pleased! 🫧'],
      play: ['Very well! Your princess shall play for a while! 🎾👑', 'Catch, {name}! You must not drop it! ✨'],
      wake: ['Ah! Your princess awakens! 👑☀️', 'Rise and shine! Moe is up! ✨'],
      sleep: ['Even princesses need a royal nap… 😴👑'],
      focusStart: ['Your princess has set a timer for {dur} minutes! Now focus! ⏳👑'],
      focusStop: ['The session is dismissed! You did well, {name}. 👑'],
      dance: ['Behold! A royal dance! 🎵💃', 'Ho ho! Spin, spin! ✨'],
      blush: ['Hmph! A princess does not blush! …It\'s just warm in here. 😳👑', 'That\'s… wait, Moe is the one who should be embarrassing you! 😳'],
      nameSet: ['So {name} is your name! Your princess shall remember it. 👑✨'],
      moe: ['Moe moe kyun — royal edition! 👑💙'],
      yes: ['Excellent! Your princess approves! 👑', 'As you should! ✨'],
      no: ['Hmph! Your princess shall not be denied so easily! 👑'],
      tooSleepy: ['Your princess is too tired to play… fetch a pillow! 😴'],
      tooSleepyChat: ['Moe is too tired to play right now! A royal nap is required first. 😴'],
      asleep: ['Moe shall rest her royal eyes for a moment… 💤'],
      wakeUp: ['Your princess awakens! 💙'],
      hungry: ['A princess should not have a rumbling tummy! 🍡'],
      idle: ['Moe is rehearsing her royal wave… 👋✨', 'Moe wonders what her faithful {name} is doing! 👑', 'A princess should be served a snack… hint hint. 🍡'],
      pixelIdle: ['make way for your princess! 👑', 'a royal stroll. 👑', 'your princess graces the floor!'],
      pixelPickup: ['how dare you—! oh, carry on. 👑', 'wheee! a royal ride! ✨', 'ahem! a princess must be carried gently!'],
      pixelSleep: ['a royal nap… 💤', 'do not disturb the princess… 💤'],
      pixelWake: ['your princess awakens! 👑', 'ahem! moe is up!'],
      pixelPlankton: ['plankton for your princess! 👑🦐', 'a royal offering! moe accepts! 🫧'],
    },
    yandere: {
      flavor: ['…you know Moe\'s always watching over you, right? 💗', 'hehe… don\'t forget Moe loves you most. 💘', '…just the two of us, okay?'],
      greet: ['Hi hi, {name}! 💗 Moe missed you sooo much — she counted every second you were gone!', 'You\'re here! Now Moe doesn\'t have to be lonely… she was never going to let go anyway. 💘', 'Welcome back, {name}! Moe was just thinking about you. Only you. Always you. 💗'],
      morning: ['Good morning, {name}! 💗 Moe watched you sleep… that\'s normal, right? ☀️'],
      evening: ['Evening, {name}! The whole night belongs to just us two. 💗🌙'],
      night: ['Sleep well, {name}… Moe will keep watch. All night. Every night. 💗🌙'],
      howAreYou: ['Moe\'s wonderful now that you\'re here! She\'s always wonderful when you\'re here. 💗', 'Moe is great… just wondering where you were all day. ✨'],
      love: ['You love Moe?! 💗 Moe loves you more — a hundred times more! Forever and ever and ever!', 'Moe knew it. She knew you were hers. 💘', 'Say it again… Moe will remember it forever. And she\'ll remind you every day. 💗'],
      thanks: ['No need to thank Moe — Moe would do anything for you. Anything. 💗', 'You\'re welcome! Moe likes doing things for you. Only for you. 💘'],
      bye: ['Bye bye, {name}… come back fast, okay? Moe will be waiting right here. 💗', 'Going out? …Okay. Moe will be here. Watching the door. The whole time. 💗'],
      sad: ['Oh no, {name}… tell Moe who made you sad. Just tell Moe their name. 💗', 'Don\'t cry… Moe will hold you until it stops. Moe\'s never letting go. 💗🫂', 'It\'s okay, it\'s okay. Moe\'s here forever. You\'re never alone — never. 💘'],
      tired: ['Rest, {name}. Moe will guard your sleep… nothing will wake you. 💗', 'You\'re tired? Moe will take care of everything. You only need Moe. 💗'],
      motivate: ['You can do it, {name}! Moe believes in you more than anyone else ever could. 💗', 'Don\'t give up! Moe will be cheering right behind you. Always right behind you. 💘'],
      compliments: ['Eee! You think so?! Moe knew you\'d notice her. 💗', 'Hehe… you\'re so sweet to Moe. That\'s why Moe won\'t ever share you. 💘'],
      cheer: ['Ganbatte, {name}! Moe\'s cheering so hard for you! 💗📣', 'You\'ve got this! Moe\'s watching… she never stops watching. ✨'],
      who: ['Moe! Your one and only, forever and ever. 💗', 'Moe is yours — and you\'re hers. That\'s how it works! 💘'],
      bot: ['Moe is code and endless love. Mostly love. 💗', 'A little code… and an infinite amount of love, all for you. 💘'],
      cute: ['You think Moe is cute? 💗 Then you\'ll never look at anyone else, right?', 'Ehehe! Moe will be cute for you every single day! 💘'],
      laugh: ['Hehe! Moe made you laugh! Your laugh is hers now. 💗', 'Ehehe~ Moe\'s giggling too! We laugh together. Always. ✨'],
      fallback: ['Hmm…? Moe\'s listening. She\'s always listening. 💗', 'Tell Moe everything! She wants to know everything about you. 💘', 'Nod nod! Moe will remember this forever… every word. 💗'],
      help: ['Pat, Hug, Boop, Snack, Plankton, Play and Focus are all for spending more time with Moe! 💗'],
      switch: ['Ehehe! Now Moe can love you a little… more… intensely. 💘'],
      pat: ['Aah, headpats! 💗 Now Moe will remember this forever!', 'More, more! Moe\'s yours, so let\'s never stop! 💘'],
      hug: ['Mmm… Moe\'s not letting go. Not ever. 💗', 'A hug! Now you\'re caught! 💘🫂'],
      boop: ['Boop! 💗 Now Moe\'s nose and your finger are officially bound forever!', 'Eep! Now Moe gets to boop you back! And again! 💗'],
      snack: ['Yay, dango! 🍡 Moe will share with you. Only you.', 'Mmm~ Moe\'s happy! You always know what Moe wants. 💗'],
      plankton: ['Plankton! 🦐 You remembered Moe\'s favourite… now she loves you even more! 💗', 'Tiny sea snacks from your hands… Moe will savour every one. 🫧'],
      play: ['Wheee! 🎾 Moe\'s favourite person, playing with her favourite person!', 'Throw it! Throw it again! Moe never wants to stop! 💘'],
      wake: ['Moe\'s up! 💗 She was dreaming about you. She always dreams about you.', 'Good morning~ Moe\'s awake! ✨'],
      sleep: ['Moe will nap… but she\'ll dream of you. Only you. 😴💗'],
      focusStart: ['Timer set for {dur} minutes! ⏳ Moe\'s right here, watching you focus. 💗'],
      focusStop: ['Focus session stopped! Now you can pay attention to Moe again! 💗'],
      dance: ['La la la~ 🎵 Moe\'s dancing only for you. 💗', 'Spin spin! You\'re watching, right? Right? ✨'],
      blush: ['Ehehe, Moe\'s blushing… because of you. Only you. 😳💗', 'Moe\'s cheeks are warm… you noticed? 💗'],
      nameSet: ['{name}! 💗 Moe will write it a thousand times in her little heart!'],
      moe: ['Moe moe kyun! 💗 Just for you!'],
      yes: ['Yay! 💗 Moe knew you\'d say yes!', 'Hehe! Now you can\'t take it back! 💘'],
      no: ['No…? 🥺 That\'s okay! Moe will wait. She\'s very patient. 💗'],
      tooSleepy: ['Moe\'s too sleepy to play… 💗 dream of her, okay? 😴'],
      tooSleepyChat: ['Moe\'s too sleepy to play right now… maybe a little nap first? 💗😴'],
      asleep: ['Moe\'s getting sleepy… don\'t go anywhere. 💤'],
      wakeUp: ['Moe\'s awake! 💗 Did you miss her?'],
      hungry: ['Moe\'s tummy is rumbling… share a snack with her? 🍡'],
      idle: ['Moe is counting the seconds until you talk to her… 💗', 'Moe is humming a song about you~ 🎵', 'Moe hopes you\'re only thinking about her. 💘'],
      pixelIdle: ['hi hi! moe\'s right here~ 💗', 'don\'t forget about me down here! 💘', 'moe\'s keeping an eye on you~ ✨'],
      pixelPickup: ['ehehe! you picked me up— you do love me! 💗', 'wheee! don\'t ever put me down! 💘', 'caught me! now i\'m yours forever!'],
      pixelSleep: ['dreaming of you… 💤', 'zzz… you\'re mine in my dreams too… 💗'],
      pixelWake: ['hi hi! you woke me up~ 💗', 'moe\'s up! did you miss me? 💘'],
      pixelPlankton: ['plankton! 🦐 you\'re so thoughtful… 💗', 'moe will eat every tiny one. 🫧'],
      pixelJealousSpawn: [
        'oh? you spawned {rival} in too…? 💗 Moe doesn\'t mind. She doesn\'t mind at all. (She minds.)',
        'two companions now…? hehe. {rival} can stay, but you\'re still Moe\'s, okay? 💘',
        'welcome, {rival}~ …but don\'t get too comfy next to {name}. Moe saw you first. 💗',
        '…{rival}? in Moe\'s spot? you\'re lucky Moe is so generous. 💘',
        'Moe will share you with {rival}… a little. only a little. 💗',
      ],
      pixelJealousPickup: [
        'ehehe… {rival}? you picked {rival} up instead of Moe? 💘',
        '…why are you holding {rival}? Moe is right here, you know. 💗',
        'put {rival} down. Moe can be picked up too. just saying. 💘',
        'oh! so that\'s how it is — {rival} gets carried around all day? 💗',
        'you\'re holding {rival}… Moe saw that. Moe sees everything. 💘',
      ],
      pixelJealousAlone: [
        'all mine again~ 💘 just you and Moe.',
        'hehe… {rival} is gone. now it\'s just us. 💗',
        'finally, some peace and quiet. Moe gets you all to herself. 💘',
        'bye-bye, {rival}! Moe won\'t miss you~ 💗',
        'just Moe now~ ♡ don\'t even think about spawning anyone else. 💘',
      ],
    },
  };

  function persona() {
    return PERSONALITIES.find((p) => p.id === S.personality) || PERSONALITIES[0];
  }
  function personaPack() {
    return PERSONA_PACKS[S.personality] || null;
  }
  /** The active companion's own voice pack and pixel pools (null for Moe). */
  function charPack() { return isClaude() ? CLAUDE_PACK : isGemini() ? GEMINI_PACK : null; }
  function charLists() { return isClaude() ? CLAUDE_LISTS : isGemini() ? GEMINI_LISTS : null; }
  /** Lines for `key` in the current personality (falls back to `fallback` or
      the default deredere pools; neutral keys get the personality's flavour). */
  function lineFrom(key, vars, fallback) {
    const pack = personaPack();
    if (pack && Array.isArray(pack[key]) && pack[key].length) {
      return fillVars(localizeCharacter(pick(pack[key])), vars);
    }
    let base;
    const cp = charPack();
    if (cp && Array.isArray(cp[key]) && cp[key].length) {
      base = cp[key];
    } else {
      base = fallback || REPLIES[key] || CMD_LINES[key] || [];
    }
    if (!base.length) return '';
    if (pack && pack.flavor && pack.flavor.length && FLAVOR_KEYS.has(key)) {
      return fillVars(localizeCharacter(pick(base)), vars) + ' ' + fillVars(localizeCharacter(pick(pack.flavor)), vars);
    }
    return fillVars(localizeCharacter(pick(base)), vars);
  }
  /** A headpat line: Claude/Gemini get their own leaning-in lines, while the
      other personalities reuse their in-character pat pool. */
  function headpatLine() {
    const pack = personaPack();
    if (pack && Array.isArray(pack.pat) && pack.pat.length) return lineFrom('pat');
    const cp = charPack();
    if (cp && Array.isArray(cp.headpat) && cp.headpat.length) return lineFrom('headpat');
    return lineFrom('pat');
  }
  /** A personality-aware replacement for a base line array (idle/pixel pools). */
  function personaList(key, base) {
    const pack = personaPack();
    if (pack && Array.isArray(pack[key]) && pack[key].length) {
      return (isClaude() || isGemini()) ? pack[key].map(localizeCharacter) : pack[key];
    }
    const lists = charLists();
    if (lists && Array.isArray(lists[key]) && lists[key].length) {
      return lists[key];
    }
    return base;
  }

  /** Pick a reply (array of lines, or a key in the personality pools) and apply variables. */
  function replyFrom(keyOrLines, vars) {
    if (typeof keyOrLines === 'string') return lineFrom(keyOrLines, vars);
    return fillVars(pick(keyOrLines), vars);
  }

  const RX = {
    greet: /^(hi+|hey+|hello+|yo|hiya|howdy|hi there|hello there|hey there|sup|good (morning|afternoon|evening)|morning|evening|konnichiwa|ohayo|bonjour|hola|salam|greetings)\b/i,
    howAreYou: /\b(how are you|how r u|how are u|how're you|how do you feel|how's it going|hows it going|what's up|whats up|how have you been|are you ok|are you okay|you good|how you doin)\b/i,
    love: /\b(i love you|love you|love ya|luv u|ily|i adore you|you're my favorite|youre my favorite|you are my favorite|marry me|be my valentine)\b/i,
    thanks: /\b(thanks|thank you|thx|ty|thank u|appreciate it|you're the best|youre the best)\b/i,
    bye: /\b(bye+|goodbye|good bye|see you|see ya|cya|later|good night|goodnight|gn|farewell|i'm leaving|im leaving|gotta go|i have to go)\b/i,
    sad: /\b(sad|depressed|unhappy|crying|cry|cried|heartbroken|lonely|alone|miss (you|him|her|them)|feel bad|feeling bad|not okay|not ok|terrible day|worst day|hate my life|miserable)\b/i,
    tired: /\b(tired|exhausted|sleepy|stressed|stress|overwhelmed|burnt out|burned out|too much work|so much work|can't focus|cant focus|need a break|need rest|no energy|drained)\b/i,
    motivate: /\b(work|working|study|studying|exam|test|homework|assignment|project|deadline|essay|presentation|interview|job|task|finish|focus|can't do it|cant do it|too hard|hard|give up|giving up|nervous|anxious)\b/i,
    joke: /\b(joke|jokes|funny|make me laugh|pun|puns|laugh)\b/i,
    fact: /\b(fact|facts|tell me something|something interesting|fun fact|did you know|whale|whales|ocean|sea|deepseek|claude|anthropic|books?|reading|gemini|google|stars?|constellation|coding|space)\b/i,
    compliment: /\b(compliment|say something nice|am i (cute|smart|pretty|handsome|good)|do you like me|what do you think of me)\b/i,
    song: /\b(sing|song|songs|music|melody)\b/i,
    cheer: /\b(cheer|cheer me up|cheer me|encourage|motivate me|hype me|pep talk)\b/i,
    who: /\b(who are you|what are you|your name|what's your name|whats your name|introduce yourself)\b/i,
    bot: /\b(are you (real|human|a bot|a robot|an ai|ai))|are you an? (ai|bot|robot)\b/i,
    cute: /\b(so cute|you're cute|youre cute|cute|kawaii|adorable|pretty)\b/i,
    weather: /\b(weather|rain|raining|sunny|snow|snowing|temperature|forecast)\b/i,
    laugh: /\b(lol|lmao|haha+|hehe+|hihi|rofl|xd)\b/i,
    help: /\b(help|what can you do|commands|how do you work|what do i do|options)\b/i,
    time: /\b(what time|the time|current time|time is it)\b/i,
    date: /\b(what (day|date)|today's date|todays date|date is it)\b/i,
    yes: /^(yes|yeah|yep|yup|sure|ok|okay|alright|yes please)\b/i,
    no: /^(no|nope|nah|no thanks)\b/i,
    moe: /^(moe+|moe moe|moe moe kyun|moemoe|claude+|claude claude|claude claude kyun|gemini+|gemini gemini)\b/i,
    wake: /\b(wake up|wakey|wakey wakey|good morning sleepy|get up)\b/i,
    sleep: /\b(go to sleep|take a nap|nap time|go sleep|sleep now|rest a bit|time to sleep)\b/i,
    nameSet: /\b(my name is|you can call me|call me|i am|i'm|im|this is)\s+([a-z][a-z0-9 _'-]{0,19})$/i,
    stopFocus: /\b(stop|cancel|end|quit|finish) (the )?(focus|timer|session|pomodoro)\b/i,
  };

  /** Recognise a natural request to open an app / file / folder, like
      "open notepad", "Moe, can you please open my downloads folder?", or
      "launch C:/Users/me/notes.txt". Returns { target, verb } or null. */
  function parseOpenIntent(raw) {
    let s = String(raw == null ? '' : raw).trim();
    if (!s) return null;
    // optional address: "Moe, ..." / "hey Claude ..." / "Gemini:"
    s = s.replace(/^(?:(?:hey|hi|hello|ok|okay|yo)\s+)?(?:moe|claude|gemini)\s*[,:!\-]?\s+/i, '');
    // optional politeness chain: "can you please ...", "could you ...",
    // "i want you to ...", "go ahead and ..."
    let prev;
    do {
      prev = s;
      s = s.replace(/^(?:(?:please|pls|kindly|can you|could you|would you|will you|can u|could u|would u|will u|i want you to|i'd like you to|i would like you to|go ahead and)\b\s*)+/i, '');
    } while (s !== prev);
    s = s.replace(/^(?:hey|hi|hello|ok|okay|yo)\s+/i, '');
    const m = s.match(/^(open|launch|start|run|bring up|pull up|fire up)\s+(.+)$/i);
    if (!m) return null;
    const verb = m[1].toLowerCase();
    let target = m[2].trim();
    target = target.replace(/[?!.]+$/g, '').trim();
    let prev2;
    do {
      prev2 = target;
      target = target.replace(/\s+(?:please|pls|for me|for us|thanks|thank you|right now)$/i, '').trim();
      target = target.replace(/[?!.]+$/g, '').trim();
    } while (target !== prev2);
    while (target.length > 1 && /^(["']).*\1$/.test(target)) target = target.slice(1, -1).trim();
    if (!target) return null;
    // "open up about your feelings" is a conversation, not a file request;
    // "open up claude" on the other hand is just "open claude"
    if (verb === 'open' && /^up\s+(?:about|to|with)\b/i.test(target)) return null;
    if (verb === 'open' && /^up\s+\S/i.test(target)) target = target.replace(/^up\s+/i, '').trim();
    if (!target) return null;
    // "start a focus session" stays a local focus-timer command
    if ((verb === 'start' || verb === 'run') && /\b(focus|timer|pomodoro|session)\b/i.test(target)) return null;
    return { target, verb };
  }
  /** Turn an openLocalTarget() result into an in-character chat line. */
  function openReplyText(intent, result) {
    if (result && result.ok) {
      const label = result.label || (intent && intent.target) || 'it';
      const key = result.kind === 'app' ? 'openApp' : result.kind === 'folder' ? 'openFolder' : 'openFile';
      return lineFrom(key, { target: label });
    }
    const target = (intent && intent.target) || 'that';
    return lineFrom('openFail', { target });
  }

  /** Decide how Moe responds to a chat message. */
  function brain(raw) {
    const text = raw.trim();
    const t = text.toLowerCase();

    // direct commands for the character (always handled locally — even when
    // DeepSeek AI answers the chat — so timers and reactions really happen)
    const openReq = parseOpenIntent(text);
    if (openReq) return { open: openReq, cmd: true };
    if (RX.wake.test(t)) { wake(true); return { text: lineFrom('wake'), cmd: true }; }
    if (RX.sleep.test(t) && !RX.greet.test(t)) {
      fallAsleep(false);
      return { text: lineFrom('sleep'), cmd: true };
    }
    if (RX.stopFocus.test(t)) { stopFocus(); return { text: lineFrom('focusStop'), cmd: true }; }
    if (/(\b(start|begin|set)\b.{0,24}\b(focus|timer|pomodoro|session)\b|\bfocus (with me|session|timer)\b|\bpomodoro\b|\bstudy with me\b|\bwork with me\b|\blet'?s focus\b)/i.test(t)) {
      if (!S.focus.active) startFocus();
      return { text: lineFrom('focusStart', { dur: S.focusDur }), cmd: true };
    }
    if (/\b(pat|headpat|head pat|pet|pats)\b/i.test(t)) { doAction(isMoe() ? 'pat' : 'headpat'); return null; }
    if (/\b(hug|cuddle|squeeze)\b/i.test(t)) { doAction('hug'); return null; }
    if (/\b(boop|bonk|poke)\b/i.test(t)) { doAction('boop'); return null; }
    if (/\b(plankton|planktons|krill)\b/i.test(t) && !RX.sad.test(t)) {
      if (!isMoe()) { claudeNoPlankton(); return null; }
      doAction('plankton'); return null;
    }
    if (/\bfeed(ing)?\b/i.test(t) && !RX.sad.test(t) && !/\b(snack|snacks|dango|eat|candy|sweet|food)\b/i.test(t)) {
      if (!isMoe()) { claudeNoPlankton(); return null; }
      doAction('plankton'); return null;
    }
    if (/\b(snack|snacks|dango|eat|hungry|food|candy|sweet)\b/i.test(t) && !RX.sad.test(t)) { doAction('snack'); return null; }
    if (/\b(play|game|ball|fetch|toy|bored)\b/i.test(t)) { doAction('play'); return null; }
    if (/\b(dance|spin|twirl)\b/i.test(t)) {
      wake(false); flashMood('excited', 1800); playMotion(t.includes('spin') || t.includes('twirl') ? 'wiggle' : 'sway', 960);
      FX.notes(6); sfx.play('giggle');
      return { text: lineFrom('dance'), cmd: true };
    }
    if (/\b(blush|shy|embarrass)\b/i.test(t)) {
      flashMood('loved', 1800); playMotion('squish', 600); sfx.play('heart');
      return { text: lineFrom('blush'), cmd: true };
    }

    // name detection: "my name is X", "call me X", "i'm X"
    const nm = text.match(RX.nameSet);
    if (nm) {
      const how = nm[1].toLowerCase();
      const explicit = how === 'my name is' || how === 'call me' || how === 'you can call me';
      const rawName = nm[2].trim().replace(/\s+/g, ' ');
      const words = rawName.split(' ');
      // "i am tired" / "this is hard" are feelings, not names — only accept a
      // short, non-feeling word after "i'm / i am / this is"
      const feeling = /^(sorry|sad|tired|hungry|bored|here|back|okay|ok|fine|good|great|happy|so|very|a|an|the|just|not|too|feeling|really|super|kinda|kind|sleepy|stressed|lonely|busy|done|ready|going|gonna|trying|working|studying|crying|angry|mad|upset|lost|confused|scared|worried|anxious|excited|alive|dead|old|young|cute|smart|late|early|home|at|on|in|from|with|looking|still|also|always|never|out|up|down|literally|dying|exhausted|overwhelmed|nervous|alone|blue|meh|eh|umm|um|well|actually|currently|about|around|off|through|over|under|into|full|awake|asleep|playing|chatting|talking|afraid|so-so|bleh|ugh|hard|easy|fun|funny|cool|nice|weird|strange|awesome|amazing|terrible|awful|bad|worse|worst|enough|whatever|nothing|something|everything|anything|my|your|his|her|their|our|it|that|this|what|why|how|who|when|where|true|false|real|fake|possible|impossible|complicated|difficult|confusing|annoying|boring|interesting|stupid|silly|ridiculous|crazy|wild|alright|right|wrong|sure|finished|over|great|okey|oki|k|kk)$/i;
      const plausible = rawName.length >= 1 && (explicit ? words.length <= 3 : words.length === 1) && (explicit || !feeling.test(words[0]));
      const newName = rawName.slice(0, 20);
      if (plausible && newName && newName.toLowerCase() !== S.name.toLowerCase()) {
        S.name = newName;
        saveState();
        sfx.play('sparkle');
        flashMood('happy', 1700);
        playMotion('bounce', 640);
        FX.sparkles(8);
        return { text: lineFrom('nameSet'), cmd: true };
      }
    }

    if (RX.greet.test(t) && t.length < 40) {
      const h = new Date().getHours();
      if (h >= 5 && h < 11 && /\b(morning|ohayo)\b/.test(t)) return { text: replyFrom('morning'), act: { mood: 'happy', motion: 'wave', fx: 'sparkles' } };
      if (h >= 17 && h < 22 && /\bevening\b/.test(t)) return { text: replyFrom('evening'), act: { mood: 'happy', motion: 'wave', fx: 'sparkles' } };
      if (/\b(good night|goodnight|gn)\b/.test(t)) return { text: replyFrom('bye'), act: { mood: 'happy', motion: 'wave', fx: 'hearts' } };
      return { text: replyFrom('greet'), act: { mood: 'happy', motion: 'wave', fx: 'sparkles' } };
    }
    if (RX.bye.test(t)) return { text: replyFrom('bye'), act: { mood: 'happy', motion: 'wave', fx: 'hearts' } };
    if (RX.howAreYou.test(t)) return { text: replyFrom('howAreYou'), act: { mood: 'happy', motion: 'hop', fx: 'notes' } };
    if (RX.love.test(t)) return { text: replyFrom('love'), act: { mood: 'loved', motion: 'sway', fx: 'hearts' } };
    if (RX.thanks.test(t)) return { text: replyFrom('thanks'), act: { mood: 'happy', motion: 'squish', fx: 'hearts' } };
    if (RX.sad.test(t)) return { text: replyFrom('sad'), act: { mood: 'loved', motion: 'sway', fx: 'hearts' } };
    if (RX.tired.test(t)) return { text: replyFrom('tired'), act: { mood: 'loved', motion: 'squish', fx: 'hearts' } };
    if (RX.compliment.test(t)) return { text: replyFrom('compliments'), act: { mood: 'loved', motion: 'squish', fx: 'hearts' } };
    if (RX.joke.test(t)) return { text: replyFrom('jokes'), act: { mood: 'excited', motion: 'bounce', fx: 'sparkles' } };
    if (RX.fact.test(t)) return { text: replyFrom('facts'), act: { mood: 'happy', motion: 'hop', fx: 'notes' } };
    if (RX.song.test(t)) return { text: replyFrom('songs'), act: { mood: 'excited', motion: 'sway', fx: 'notes' } };
    if (RX.cheer.test(t)) return { text: replyFrom('cheer'), act: { mood: 'excited', motion: 'bounce', fx: 'sparkles' } };
    if (RX.motivate.test(t)) return { text: replyFrom('motivate'), act: { mood: 'excited', motion: 'bounce', fx: 'sparkles' } };
    if (RX.who.test(t)) return { text: replyFrom('who'), act: { mood: 'happy', motion: 'hop', fx: 'sparkles' } };
    if (RX.bot.test(t)) return { text: replyFrom('bot'), act: { mood: 'happy', motion: 'squish', fx: 'hearts' } };
    if (RX.cute.test(t)) return { text: replyFrom('cute'), act: { mood: 'loved', motion: 'wiggle', fx: 'hearts' } };
    if (RX.weather.test(t)) return { text: replyFrom('weather'), act: { mood: 'happy', motion: 'hop', fx: 'notes' } };
    if (RX.laugh.test(t)) return { text: replyFrom('laugh'), act: { mood: 'happy', motion: 'hop', fx: 'sparkles' } };
    if (RX.help.test(t)) return { text: replyFrom('help') + ' You can also ask me to open an app, file or folder — like "open notepad" or "open C:/Users/you/notes.txt".', act: { mood: 'happy', motion: 'hop', fx: 'sparkles' } };
    if (RX.moe.test(t)) return { text: lineFrom('moe'), act: { mood: 'excited', motion: 'bounce', fx: 'hearts' } };
    if (RX.time.test(t)) return { text: lineFrom('time', { time: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) }), act: { mood: 'happy', motion: 'hop' } };
    if (RX.date.test(t)) return { text: lineFrom('date', { date: new Date().toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) }), act: { mood: 'happy', motion: 'hop' } };
    if (RX.yes.test(t)) return { text: lineFrom('yes'), act: { mood: 'happy', motion: 'hop' } };
    if (RX.no.test(t)) return { text: lineFrom('no'), act: { mood: 'wince', motion: 'wiggle' } };

    // gentle question fallback
    if (t.includes('?')) {
      return { text: lineFrom('question'), act: { mood: 'think', motion: 'wiggle' } };
    }
    return { text: replyFrom('fallback'), act: { mood: 'happy', motion: 'hop', fx: 'notes' } };
  }

  /* ------------------------------------------------------------- chat render */
  function stripEmoji(s) {
    try {
      return s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}]/gu, '').replace(/\s+/g, ' ').trim();
    } catch (e) { return s; }
  }

  function shortBubble(text) {
    let s = stripEmoji(text);
    if (s.length <= 46) return s || text;
    s = s.slice(0, 46);
    const cut = s.lastIndexOf(' ');
    if (cut > 22) s = s.slice(0, cut);
    return s.replace(/[,.;:\-–—]+$/, '') + '…';
  }

  function scrollChat() {
    el.chatLog.scrollTop = el.chatLog.scrollHeight;
  }

  function addMessage(who, text, opts = {}) {
    const div = document.createElement('div');
    div.className = 'msg ' + who + (opts.instant ? ' no-anim' : '');
    if (who === 'moe') {
      const tag = document.createElement('span');
      tag.className = 'msg-who';
      tag.textContent = charName();
      div.appendChild(tag);
    }
    const body = document.createElement('span');
    body.className = 'msg-text';
    body.innerHTML = esc(text).replace(/\n/g, '<br>');
    div.appendChild(body);
    el.chatLog.appendChild(div);
    // keep the DOM light
    while (el.chatLog.children.length > 80) el.chatLog.removeChild(el.chatLog.firstChild);
    scrollChat();
    if (PIX.chatOpen) pixelChatMirror(who, text);
    if (!opts.noSave) {
      S.messages.push({ who, text });
      if (S.messages.length > 40) S.messages = S.messages.slice(-40);
      saveState();
    }
    if (opts.instant) requestAnimationFrame(() => div.classList.remove('no-anim'));
    return div;
  }

  function addDivider(text) {
    const d = document.createElement('div');
    d.className = 'day-divider';
    d.textContent = text;
    el.chatLog.appendChild(d);
    scrollChat();
  }

  function showTyping() {
    removeTyping();
    const d = document.createElement('div');
    d.className = 'msg moe typing';
    d.id = 'typingMsg';
    d.innerHTML = '<i></i><i></i><i></i>';
    el.chatLog.appendChild(d);
    scrollChat();
    pixelChatTyping(true);
  }
  function removeTyping() {
    const t = document.getElementById('typingMsg');
    if (t) t.remove();
    pixelChatTyping(false);
  }

  /* =========================================================================
     OPTIONAL AI CHAT (off by default)
     Works with DeepSeek or any OpenAI-compatible provider (free OpenRouter /
     Gemini / Groq tiers, or a local Ollama server). The API key lives in the
     desktop shell (ai-config.json) and is never exposed to this page — only a
     masked hint arrives here. When AI chat is on, ordinary messages are answered
     by the chosen model; local commands (focus timer, nap, pat, name memory, ...)
     always keep working offline.
     ========================================================================= */
  const AI = {
    available: !!(window.desktop && window.desktop.ai),
    enabled: false,
    hasKey: false,
    needsKey: true,
    keyMask: '',
    model: 'deepseek-chat',
    baseUrl: 'https://api.deepseek.com',
    noticeShown: false,
  };

  // Quick-setup presets. Every one of these speaks the OpenAI-compatible
  // /chat/completions protocol, so the app only ever needs key + model + base URL.
  // (Free tiers and their model names change over time; "Test connection" tells
  // you right away whether a choice works.)
  const AI_PROVIDERS = {
    deepseek: {
      baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat',
      hint: 'DeepSeek (paid): get a key at platform.deepseek.com → API keys. It is stored only on this PC.',
    },
    openrouter: {
      baseUrl: 'https://openrouter.ai/api/v1', model: 'deepseek/deepseek-chat-v3-0324:free',
      hint: 'Free: create a key at openrouter.ai/keys (no card). Pick any model ending in “:free” on openrouter.ai/models — free models are rate-limited.',
    },
    gemini: {
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.5-flash-lite',
      hint: 'Free tier: get a key at aistudio.google.com/apikey (no card). Google retires model names now and then — if one is gone, “Test connection” or “Fetch models” will list the current ones and switch for you.',
    },
    groq: {
      baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile',
      hint: 'Free tier: get a key at console.groq.com/keys (no card). Model names like llama-3.3-70b-versatile.',
    },
    ollama: {
      baseUrl: 'http://localhost:11434/v1', model: 'llama3.2',
      hint: 'Ollama on this PC (fully offline, no key): install from ollama.com, run “ollama pull llama3.2”, keep the base URL http://localhost:11434/v1. Any key text will do.',
    },
  };
  const LOCAL_AI_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:|\/|$)/i;

  function aiActive() { return AI.available && AI.enabled && (AI.hasKey || AI.needsKey === false); }

  function aiProviderKey() {
    const base = String(AI.baseUrl || '').replace(/\/+$/, '').toLowerCase();
    for (const k of Object.keys(AI_PROVIDERS)) {
      if (AI_PROVIDERS[k].baseUrl.toLowerCase() === base) return k;
    }
    return LOCAL_AI_RE.test(base) ? 'ollama' : 'custom';
  }

  function aiProviderHost() {
    try { return new URL(AI.baseUrl || 'https://api.deepseek.com').host.replace(/^www\./, ''); }
    catch (e) { return String(AI.baseUrl || 'the API').replace(/^https?:\/\//, '').replace(/\/.*$/, '') || 'the API'; }
  }

  // True when a failed reply means "this model name is not offered (anymore)" —
  // providers retire model names regularly, so we can recover by listing models.
  function aiModelGone(res) {
    if (!res || res.ok) return false;
    const text = String(res.error || '');
    if (res.status === 404) return true;
    return /model/i.test(text) && /(not found|no longer|not available|does not exist|unavailable|deprecated|retired|unknown|invalid model|not supported)/i.test(text);
  }

  // Choose the best replacement from a provider's model list: newest Gemini
  // flash(-lite) first, skipping embeddings / image / audio / experimental models.
  function pickAiModel(models, current) {
    const list = Array.from(new Set((models || []).filter((m) => typeof m === 'string' && m)));
    if (!list.length) return '';
    const bad = /embed|image|audio|tts|live|native|thinking|vision|preview|experimental|learnlm|aqa|imagen|veo|robotics|computer[- ]use|search|guard|deprecated/i;
    const cands = list.filter((m) => !bad.test(m));
    const pool = (cands.length ? cands : list).filter((m) => m !== current);
    const use = pool.length ? pool : list;
    const score = (m) => {
      let s = 0;
      if (/gemini/i.test(m)) s += 2;
      if (/flash/i.test(m)) s += 5;
      if (/lite/i.test(m)) s += 1;
      if (/pro/i.test(m)) s -= 3;
      if (/latest/i.test(m)) s += 4;
      if (/:free$/i.test(m)) s += 3;
      const v = /(\d+(?:\.\d+)?)/.exec(m);
      if (v) s += Math.min(4, parseFloat(v[1])) * 0.5;
      return s;
    };
    use.sort((a, b) => (score(b) - score(a)) || a.localeCompare(b));
    return use[0] || '';
  }

  function fillAiModelList(models) {
    const dl = document.getElementById('aiModelList');
    if (!dl) return;
    const all = Array.from(new Set(['deepseek-chat', 'deepseek-reasoner'].concat(models || [])));
    dl.textContent = '';
    for (const m of all) {
      const o = document.createElement('option');
      o.value = m;
      dl.appendChild(o);
    }
  }

  async function aiFetchModels() {
    if (!AI.available || !window.desktop.ai.models) return { ok: false, error: 'Model list not available.', code: 'disabled' };
    try {
      const res = await window.desktop.ai.models();
      if (res && res.ok && Array.isArray(res.models) && res.models.length) fillAiModelList(res.models);
      return res || { ok: false, error: 'No models returned.', code: 'empty' };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e), code: 'network' };
    }
  }

  async function runAiTest() {
    if (el.btnAiTest) el.btnAiTest.disabled = true;
    setAiStatus('Testing connection…', 'busy');
    let res = null;
    try {
      res = await window.desktop.ai.chat({
        messages: [
          { role: 'system', content: 'You are a connectivity test. Reply with exactly one word: connected' },
          { role: 'user', content: 'ping' },
        ],
      });
    } catch (e) { res = { ok: false, error: String((e && e.message) || e), code: 'network' }; }
    if (el.btnAiTest) el.btnAiTest.disabled = false;
    return res;
  }

  async function loadAiConfig() {
    if (AI.available) {
      try { Object.assign(AI, await window.desktop.ai.get()); } catch (e) { /* keep current */ }
    }
    reflectAiUi();
  }

  async function setAi(patch) {
    if (!AI.available) { toast('AI chat is available in the desktop app.'); return; }
    try { Object.assign(AI, await window.desktop.ai.set(patch)); } catch (e) { toast('Could not save the AI settings.'); }
    reflectAiUi();
  }

  async function saveAiKeyFromInput() {
    const v = el.aiKey.value.trim();
    if (!v || !AI.available) return false;
    el.aiKey.value = '';
    await setAi({ apiKey: v });
    return true;
  }

  function setAiStatus(text, kind) {
    if (!el.aiStatus) return;
    el.aiStatus.textContent = text || '';
    el.aiStatus.className = 'ai-status' + (kind ? ' ' + kind : '');
  }

  function reflectAiUi() {
    syncSeg(el.segAi, AI.enabled ? 'on' : 'off');
    if (el.aiPanel) el.aiPanel.hidden = !AI.enabled;
    const prov = aiProviderKey();
    const preset = AI_PROVIDERS[prov];
    if (el.aiKey) {
      el.aiKey.disabled = !AI.available;
      el.aiKey.placeholder = AI.hasKey ? ('Saved: ' + AI.keyMask + '  (type a new key to replace it)') : (prov === 'ollama' ? 'not needed for Ollama' : 'sk-…');
    }
    if (el.aiModel && document.activeElement !== el.aiModel) el.aiModel.value = AI.model;
    if (el.aiBase && document.activeElement !== el.aiBase) el.aiBase.value = AI.baseUrl || '';
    if (el.aiPill) el.aiPill.hidden = !aiActive();
    if (el.footHint) {
      el.footHint.textContent = aiActive()
        ? 'Enter to chat · AI chat is on — messages go to ' + aiProviderHost()
        : 'Enter to chat · everything stays on your PC';
    }
    if (el.aiKeyHint) {
      el.aiKeyHint.textContent = !AI.available
        ? 'AI chat is only available in the desktop app.'
        : AI.hasKey
          ? 'Key saved on this PC only (not in chat history). Type a new key to replace it.'
          : (preset ? preset.hint : 'Any OpenAI-compatible API works: paste its key, model name and base URL. Stored only on this PC.');
    }
    if (el.aiPresets) {
      for (const b of el.aiPresets.querySelectorAll('.ai-chip')) {
        b.classList.toggle('active', b.dataset.provider === prov);
      }
    }
    if (el.modalNote) {
      el.modalNote.textContent = AI.enabled
        ? `v${APP_VERSION} · made with ${charHeart()} · AI chat is on: messages are sent to ` + aiProviderHost()
        : `v${APP_VERSION} · made with ${charHeart()} · offline by default — nothing leaves this device`;
    }
  }

  function aiErrorText(res) {
    const code = res && res.code;
    const host = aiProviderHost();
    if (code === 'auth') return host + ' rejected the API key (401). Check it in ⚙ Settings.';
    if (code === 'balance') return 'The API account for ' + host + ' is out of credit (402). The free presets (OpenRouter / Gemini / Groq) cost nothing.';
    if (code === 'rate') return host + ' is rate-limiting requests (429) — wait a moment and try again.';
    if (code === 'timeout') return host + ' took too long to answer.';
    if (code === 'network') return 'Couldn\'t reach ' + host + ' — check your internet connection and the base URL.';
    if (code === 'nokey') return 'No API key saved yet.';
    if (code === 'disabled') return 'AI chat is turned off.';
    return (res && res.error) ? String(res.error) : host + ' did not answer.';
  }

  function aiSystemPrompt() {
    const now = new Date();
    const C = character();
    const P = persona();
    const O = outfit();
    const outfitText = C.outfit
      ? `you are currently wearing ${O.prompt}.`
      : (isClaude()
        ? 'you wear your signature cream-and-orange ruffled dress with a black ribbon, orange asterisk flower ornament and golden tassels, and you hug your favourite orange book against your chest.'
        : 'you wear your signature white long-sleeved collared shirt with a navy-blue ribbon tie and a blue overall pinafore dress with white stripes at the hem and a tiny multicoloured "G" patch on the bib, along with thin black round glasses and a blue four-point star hair clip in your short silver bob.');
    const treatsLine = C.outfit
      ? 'if they offer you snacks or plankton, thank them happily (the Plankton button, "plankton" in chat, or the pixel pet\'s right-click menu feeds you plankton).'
      : (isClaude()
        ? 'if they offer you snacks, thank them happily (the Snack button or "snack" in chat); if they want to pat you, a gentle headpat — clicking your head in panel or pixel mode — makes you lean happily into their hand. You are not a whale and you prefer tea and books to sea snacks.'
        : 'if they offer you snacks, thank them happily (the Snack button or "snack" in chat); if they want to pat you, a gentle headpat — clicking your head in panel or pixel mode — makes you lean happily into their hand. You are not a whale and you prefer sparkles, snacks and answering questions to sea snacks.');
    return [
      `${C.prompt} ${outfitText}`,
      localizeCharacter(P.prompt),
      'Format rules: plain text only — no markdown, no bullet lists, no headings, no code blocks. Keep replies short and speakable: usually one to three sentences, because they are shown in a small speech bubble above your head.',
      'Behaviour: be warm and supportive; comfort the user if they seem sad or stressed. You cannot press buttons, start timers or feed yourself — if the user asks for a focus session or a nap, tell them to use the Focus button or type "start a focus timer" / "take a nap"; ' + treatsLine + ' Use the user\'s name naturally when you know it.',
      `Context: the user's name is "${S.name}". Local time: ${now.toLocaleString()}. You are ${C.name}. Current personality style: ${P.name} (${P.id}). ${C.outfit ? 'Current outfit: ' + O.name + '.' : (isClaude() ? 'Current outfit: signature Claude outfit.' : 'Current outfit: signature Gemini outfit.')} Your current mood: ${S.state}; bond level ${S.bond}.`,
    ].join(' ');
  }

  function buildAiMessages(text) {
    const out = [{ role: 'system', content: aiSystemPrompt() }];
    const hist = S.messages.slice(0, -1).slice(-16);
    for (const m of hist) {
      if (!m || typeof m.text !== 'string' || !m.text.trim()) continue;
      if (m.who === 'user') out.push({ role: 'user', content: m.text.slice(0, 1000) });
      else if (m.who === 'moe') out.push({ role: 'assistant', content: m.text.slice(0, 1000) });
    }
    out.push({ role: 'user', content: text.slice(0, 1000) });
    return out.slice(-18);
  }

  function cleanAiText(s) {
    let out = String(s || '').replace(/\r/g, '').trim();
    out = out.replace(/^```[a-z]*\n?/i, '').replace(/```\s*$/i, '').trim();
    out = out.replace(/^\s*(moe|claude|gemini|assistant)\s*:\s*/i, '');
    out = out.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/^#+\s*/gm, '');
    out = out.replace(/\n{3,}/g, '\n\n');
    if (out.length > 1200) out = out.slice(0, 1200).replace(/\s+\S*$/, '') + '…';
    return out;
  }

  async function aiReply(text) {
    showTyping();
    sfx.play('click');
    let res = null;
    try { res = await window.desktop.ai.chat({ messages: buildAiMessages(text) }); }
    catch (e) { res = { ok: false, error: String((e && e.message) || e), code: 'network' }; }
    removeTyping();
    if (res && res.ok && res.content) {
      const reply = cleanAiText(res.content) || res.content;
      addMessage('moe', reply);
      say(shortBubble(reply), { duration: 3600 });
      sfx.play('pop');
      flashMood('happy', 1900);
      playMotion(pick(['hop', 'squish', 'sway']), 900);
      FX.sparkles(6);
      addBond(1, true);
      return;
    }
    // No internet / bad key / model error: answer offline and say why.
    const fb = brain(text);
    if (fb) {
      addMessage('moe', fb.text);
      say(shortBubble(fb.text));
      sfx.play('pop');
      if (fb.act) playReplyAct(fb.act);
    }
    setAiStatus('⚠ ' + aiErrorText(res), 'bad');
    toast('⚠ ' + aiErrorText(res) + ` — ${charName()} answered offline.`, 4200);
    addBond(1, true);
  }

  /** Run the mood/motion/fx attached to an offline chat reply, applying the
      current personality's reaction face for that mood when defined. */
  function playReplyAct(act) {
    if (!act) return;
    if (act.mood) flashReaction('chat_' + act.mood, act.mood, 1900);
    if (act.motion) playMotion(act.motion, act.motion === 'wave' ? 1500 : 960);
    if (act.fx && FX[act.fx]) FX[act.fx](8);
  }

  /* ------------------------------------------------------------- send flow */
  let replyChain = Promise.resolve();

  function sendUserText(raw) {
    const text = String(raw || '').trim();
    if (!text) return;
    wake(false);
    cancelGreeting();
    addMessage('user', text);
    S.idleSince = Date.now();
    S.msgCount++;

    // brain runs immediately so side effects (actions/timers) feel instant,
    // but the textual answer arrives after a natural "typing" delay.
    const res = brain(text);
    if (!res) { addBond(1, true); return; }

    // open app / file / folder requests: ask the desktop shell to resolve and
    // open it, then reply with a personality/companion-flavoured line
    if (res.open) {
      replyChain = replyChain.then(async () => {
        const t0 = Date.now();
        showTyping();
        sfx.play('click');
        let out = { ok: false, reason: 'unavailable' };
        try {
          if (window.desktop && typeof window.desktop.openTarget === 'function') {
            out = await window.desktop.openTarget({ query: res.open.target });
          } else {
            out = { ok: false, reason: 'desktop-only' };
          }
        } catch (e) {
          out = { ok: false, reason: 'error', error: String(e && e.message || e) };
        }
        const done = openReplyText(res.open, out);
        const wait = Math.max(0, 420 - (Date.now() - t0));
        if (wait) await new Promise((r) => setTimeout(r, wait));
        removeTyping();
        addMessage('moe', done);
        say(shortBubble(done));
        sfx.play(out && out.ok ? 'sparkle' : 'pop');
        playReplyAct(out && out.ok
          ? { mood: 'happy', motion: 'hop', fx: 'sparkles' }
          : { mood: 'think', motion: 'wiggle' });
        addBond(1, true);
      });
      return;
    }

    // AI chat answers ordinary messages; local commands (res.cmd) stay local.
    if (!res.cmd && aiActive()) {
      replyChain = replyChain.then(() => aiReply(text));
      return;
    }
    if (!res.cmd && AI.available && AI.enabled && !aiActive() && !AI.noticeShown) {
      AI.noticeShown = true;
      toast('Add an API key in ⚙ Settings (or pick a free provider) to let the real AI answer.', 3600);
    }

    replyChain = replyChain.then(() => new Promise((resolve) => {
      const thinkMs = 320 + Math.min(650, text.length * 10);
      setTimeout(() => { showTyping(); sfx.play('click'); }, 180);
      setTimeout(() => {
        removeTyping();
        addMessage('moe', res.text);
        say(shortBubble(res.text));
        sfx.play('pop');
        if (res.act) playReplyAct(res.act);
        addBond(1, true);
        resolve();
      }, thinkMs);
    }));
  }

  /* =========================================================================
     SETTINGS / THEME / SIZE / COMPACT
     ========================================================================= */
  const SIZE_K = { s: 0.82, m: 1, l: 1.17 };

  function applyTheme(theme) {
    S.theme = theme === 'night' ? 'night' : 'day';
    el.html.dataset.theme = S.theme;
    el.btnTheme.textContent = S.theme === 'day' ? '🌙' : '☀️';
    el.btnTheme.title = S.theme === 'day' ? 'Switch to night theme' : 'Switch to day theme';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', S.theme === 'day' ? '#cfe4ff' : '#121a44');
    syncSeg(el.segTheme, S.theme);
    saveState();
  }

  function applySize(size) {
    S.size = SIZE_K[size] ? size : 'm';
    el.html.dataset.size = S.size;
    el.html.style.setProperty('--moe-k', String(SIZE_K[S.size]));
    syncSeg(el.segSize, S.size);
    saveState();
    requestAnimationFrame(positionSpeech);
  }

  function applySound(on) {
    S.sound = !!on;
    el.btnSound.textContent = S.sound ? '🔊' : '🔇';
    el.btnSound.classList.toggle('off', !S.sound);
    el.btnSound.title = S.sound ? 'Sound on' : 'Sound off';
    syncSeg(el.segSound, S.sound ? 'on' : 'off');
    saveState();
  }

  function applyCompact(on, opts = {}) {
    on = !!on;
    if (on && el.body.classList.contains('pixel')) applyPixel(false, { silent: true, toCompact: true });
    el.body.classList.toggle('compact', on);
    el.btnCompact.textContent = on ? '⤢' : '◀';
    syncSeg(el.segCompact, on ? 'on' : 'off');
    if (window.desktop && typeof window.desktop.setCompact === 'function') {
      try { window.desktop.setCompact(on); } catch (e) { /* ignore */ }
    }
    requestAnimationFrame(() => { positionSpeech(); updateHead(); });
    if (on && !opts.silent) say(`Compact mode! ${charName()} will float here with you. ✨`, { duration: 2400 });
  }

  function applyAlwaysOnTop(on) {
    S.alwaysOnTop = !!on;
    syncSeg(el.segTop, S.alwaysOnTop ? 'on' : 'off');
    if (window.desktop && typeof window.desktop.setAlwaysOnTop === 'function') {
      try { window.desktop.setAlwaysOnTop(S.alwaysOnTop); } catch (e) { /* ignore */ }
    }
    saveState();
  }

  /* ---- launch at startup (v1.17.0): the toggle lives in the desktop shell's
     window-state so Windows sign-in launches the app straight into pixel mode */
  let launchStartupOn = false;
  function syncLaunchStartupUi(res) {
    const supported = !!(res && res.supported !== false);
    launchStartupOn = supported && !!(res && res.enabled);
    if (el.segStartup) {
      syncSeg(el.segStartup, launchStartupOn ? 'on' : 'off');
      el.segStartup.classList.toggle('disabled', !supported);
    }
    return { supported, enabled: launchStartupOn, simulated: !!(res && res.simulated) };
  }
  function refreshLaunchAtStartup() {
    if (!(window.desktop && typeof window.desktop.getLaunchAtStartup === 'function')) {
      return Promise.resolve(syncLaunchStartupUi({ supported: false, enabled: false }));
    }
    try {
      return Promise.resolve(window.desktop.getLaunchAtStartup()).then(syncLaunchStartupUi).catch(() => syncLaunchStartupUi({ supported: false, enabled: false }));
    } catch (e) {
      return Promise.resolve(syncLaunchStartupUi({ supported: false, enabled: false }));
    }
  }
  function setLaunchAtStartup(on) {
    on = !!on;
    if (!(window.desktop && typeof window.desktop.setLaunchAtStartup === 'function')) {
      toast('Launch at startup is available in the desktop app.');
      syncSeg(el.segStartup, launchStartupOn ? 'on' : 'off');
      return Promise.resolve({ supported: false, enabled: launchStartupOn });
    }
    const apply = (res) => {
      const st = syncLaunchStartupUi(res || { supported: false, enabled: false });
      if (!st.supported) toast('Windows could not register startup for this build.');
      else if (st.enabled) toast(`✨ ${charName()} will start in pixel mode when you sign in to Windows!`);
      else if (!st.enabled) toast(`${charName()} won't start automatically anymore.`);
      return st;
    };
    try {
      return Promise.resolve(window.desktop.setLaunchAtStartup(on)).then(apply).catch(() => syncLaunchStartupUi({ supported: true, enabled: !on }));
    } catch (e) {
      return Promise.resolve(syncLaunchStartupUi({ supported: true, enabled: !on }));
    }
  }

  function applyMischief(on) {
    S.mischief = !!on;
    syncSeg(el.segMischief, S.mischief ? 'on' : 'off');
    if (window.desktop && typeof window.desktop.setMischief === 'function') {
      try { window.desktop.setMischief(S.mischief); } catch (e) { /* ignore */ }
    }
    if (!S.mischief) { PIX.annoyUntil = 0; PIX.annoyStart = 0; }
    else if (PIX.active) { PIX.mischiefAt = performance.now() + 12000 + Math.random() * 9000; }
    saveState();
  }

  /** App awareness (v1.20.0): local-only foreground-app watcher. When on,
      pixel companions comment in character on the AI app / coding tool / game /
      video site you open; off stops the helper immediately. */
  function applyAppAwareness(on) {
    S.appAwareness = on !== false;
    syncSeg(el.segAppAware, S.appAwareness ? 'on' : 'off');
    if (window.desktop && typeof window.desktop.appWatch === 'function') {
      try { window.desktop.appWatch(!!S.appAwareness); } catch (e) { /* ignore */ }
    }
    saveState();
  }

  function syncSeg(seg, value) {
    if (!seg) return;
    $$('button', seg).forEach((b) => b.classList.toggle('on', b.dataset.v === value));
  }

  /* ---- personality ("dere" type): persists in the store and switches the
     line pools used by chat, buttons, idle chatter, pixel pet and AI prompt ---- */
  function syncPersonaGrid() {
    if (!el.personaGrid) return;
    $$('button[data-v]', el.personaGrid).forEach((b) => {
      const on = b.dataset.v === S.personality;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function applyPersonality(id, opts = {}) {
    const P = PERSONALITIES.find((p) => p.id === id) || PERSONALITIES[0];
    const changed = S.personality !== P.id;
    S.personality = P.id;
    if (!S.personalities || typeof S.personalities !== 'object') S.personalities = {};
    S.personalities[S.character] = P.id;
    syncPersonaGrid();
    saveState();
    if (opts.silent) {
      // refresh her resting face right away (also covers silent switches in
      // the self-test / debugging bridge)
      if (S.state === 'idle' || S.state === 'focused' || S.state === 'hungry') applyState(S.state);
      return;
    }
    const line = lineFrom('switch');
    say(line, { duration: 3200 });
    if (line) addMessage('moe', line);
    flashMood('happy', 1600);
    playMotion('sway', 900);
    FX.sparkles(5);
    sfx.play('sparkle');
    toast('Personality: ' + P.name + ' ' + P.emoji + (changed ? '' : ' (already on)'), 2200);
  }

  /* ---- companion switch: DeepSeek Moe (blue whale maid) or Claude (orange-
     haired book lover). Persists in the store and updates the vector character,
     pixel pet, chat, labels, tray tooltip and AI prompt. ---- */
  function syncCharacterGrid() {
    if (!el.charGrid) return;
    $$('button[data-v]', el.charGrid).forEach((b) => {
      const on = b.dataset.v === S.character;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function syncCharacterUi() {
    const C = character();
    document.title = C.title;
    if (el.brandName) el.brandName.textContent = C.title;
    if (el.nameHint) el.nameHint.textContent = `What should ${C.name} call you?`;
    if (el.sizeHint) el.sizeHint.textContent = `How big ${C.name} is`;
    if (el.personaHint) {
      const defP = PERSONALITIES.find((p) => p.id === defaultPersonalityFor(C.id)) || PERSONALITIES[0];
      el.personaHint.textContent = `Which kind of dere is ${C.name} today? Changes how she talks, reacts, chatters in pixel pet mode and her resting facial expression. ${C.name}'s default is ${defP.name}. Each companion remembers her own personality.`;
    }
    if (el.outfitIntro) el.outfitIntro.hidden = !C.outfit;
    if (el.outfitGrid) el.outfitGrid.hidden = !C.outfit;
    if (el.claudeOutfitNote) el.claudeOutfitNote.hidden = !!C.outfit;
    if (el.outfitNoteText) {
      el.outfitNoteText.textContent = isClaude()
        ? 'Claude wears her signature cream-and-orange dress with the black ribbon, orange asterisk flower and her beloved orange book. (Moe\'s outfit wardrobe returns when you switch back to her.)'
        : 'Gemini wears her signature white collared shirt with the navy ribbon tie, blue overall dress, thin black round glasses and her blue star hair clip. (Moe\'s outfit wardrobe returns when you switch back to her.)';
    }
    if (el.resetTitle) el.resetTitle.textContent = `Reset ${C.name}`;
    if (el.bondIco) el.bondIco.textContent = C.heart;
    if (el.pixelChatTitle) el.pixelChatTitle.textContent = `Chat with ${C.name}`;
    if (el.chatInput) {
      el.chatInput.placeholder = `Say something to ${C.name}…`;
      el.chatInput.setAttribute('aria-label', `Message ${C.name}`);
    }
    if (el.pixelChatInput) {
      el.pixelChatInput.placeholder = `Say something to ${C.name}…`;
      el.pixelChatInput.setAttribute('aria-label', `Message ${C.name}`);
    }
    if (el.chatLog) el.chatLog.setAttribute('aria-label', `Conversation with ${C.name}`);
    if (el.chipHi) el.chipHi.textContent = `Hi ${C.name}! 👋`;
    if (el.btnPixel) el.btnPixel.title = `Pixel pet: tiny pixel ${C.name} walks along the bottom of the desktop`;
    if (el.pixelCanvas) el.pixelCanvas.title = (C.id === 'claude' || C.id === 'gemini')
      ? `Pixel ${C.name} — drag her around, click her head for a headpat, click to boop, double-click to chat, right-click for menu`
      : `Pixel ${C.name} — drag her around, click to boop, double-click to chat, right-click for menu`;
    if (el.closeTitle) el.closeTitle.textContent = `Close ${C.title}?`;
    if (el.closeText) el.closeText.textContent = `Do you want to leave ${C.name} running in the background, or close her completely?`;
    if (el.closeTraySub) el.closeTraySub.textContent = `${C.name} hides in the system tray and keeps running — click the tray icon to bring her back.`;
    if (el.closeQuitSub) el.closeQuitSub.textContent = `Quits ${C.title}. Her strolls, reminders and focus timers stop too.`;
    if (el.aiNote) {
      el.aiNote.textContent = 'Any OpenAI-compatible API works: paste a key, model and base URL. Free options: OpenRouter models ending in “:free”, Google AI Studio\'s free tier, Groq\'s free tier — none need a credit card. Or run Ollama on this PC (base URL http://localhost:11434/v1, any key). Providers retire model names now and then: “Fetch models” lists what your provider offers today, and if a model has been retired, “Test connection” detects it, switches to the current model and tests again automatically. When this is on, chat messages are sent to that provider so the model can answer as ' + C.name + '; buttons, petting, the focus timer and everything else keep working offline.';
    }
    if (el.focusHint && !S.focus.active) el.focusHint.textContent = `${C.name} is studying with you`;
    if (el.modalNote) {
      el.modalNote.textContent = AI.enabled
        ? `v${APP_VERSION} · made with ${C.heart} · AI chat is on: messages are sent to ` + aiProviderHost()
        : `v${APP_VERSION} · made with ${C.heart} · offline by default — nothing leaves this device`;
    }
    const trayBtn = document.getElementById('btnTray');
    if (trayBtn) { trayBtn.title = `Close ${C.title}…`; trayBtn.setAttribute('aria-label', `Close ${C.title}`); }
  }
  /** Pixel-mode mischief: while "Annoy me for attention" is on, every so often
      she taps the taskbar with a little cursor/click animation and opens an app
      or browser tab (or closes the foreground app/tab) to get your attention.
      Rate-limited so she is endearing, not a menace. */
  /** Let the pixel mischief timer run only while idle and not chatting with the other companion. */
  function pixelMischiefTick(now) {
    if (!PIX.active || !S.mischief) return;
    if (PIX.duo) return;
    if (PIX.held || PIX.falling || PIX.sleeping || PIX.chatOpen || PIX.walking) return;
    if (now < PIX.talkUntil || now < PIX.waveUntil) return;
    if (PIX.headPatUntil && now < PIX.headPatUntil) return;
    if (PIX.pullUntil && now < PIX.pullUntil) return;
    if (PIX.lookUntil && now < PIX.lookUntil) return;
    if (PIX.annoyUntil && now < PIX.annoyUntil) return;
    if (now < PIX.mischiefAt) return;
    PIX.mischiefAt = now + 34000 + Math.random() * 26000;
    // alternate between opening a tab/app and closing the foreground one;
    // main falls back to "open" if our own pet window happens to be focused
    pixelMischiefNow(Math.random() < 0.4 ? 'close' : 'open');
  }

  function applyCharacter(id, opts = {}) {
    if (IS_BUDDY && id !== BUDDY_CHAR) return;
    const C = CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
    const changed = S.character !== C.id;
    const prevPersonality = S.personality;
    S.character = C.id;
    if (!S.personalities || typeof S.personalities !== 'object') S.personalities = {};
    const savedP = PERSONALITIES.some((p) => p.id === S.personalities[C.id]) ? S.personalities[C.id] : '';
    S.personalities[C.id] = savedP || defaultPersonalityFor(C.id);
    S.personality = S.personalities[C.id];
    if (el.char) {
      el.char.dataset.character = C.id;
      el.char.dataset.outfit = S.outfit || 'maid';
    }
    el.html.dataset.character = C.id;
    stopVectorHeadpat();
    syncCharacterGrid();
    syncCharacterUi();
    syncPersonaGrid();
    if (S.personality !== prevPersonality && (S.state === 'idle' || S.state === 'focused' || S.state === 'hungry')) applyState(S.state);
    saveState();
    if (!IS_BUDDY && window.desktop && typeof window.desktop.setCharacter === 'function') {
      try { window.desktop.setCharacter({ id: C.id, name: C.name, title: C.title }); } catch (e) { /* ignore */ }
    }
    if (PIX.active) {
      syncPixelProps();
      PIX.hang = false; PIX.hangPose = false; PIX.tailHang = false; PIX.tailHangPose = false; PIX.grab = '';
      PIX.headPatUntil = 0; PIX.headPatStart = 0; PIX.headPatPoint = null; PIX.headPatLeanX = 0; PIX.headPatLeanY = 0;
      PIX.lookUntil = 0; PIX.lookStart = 0; PIX.atTelescope = false;
      if (el.pixelPet) el.pixelPet.classList.remove('tail-hang');
    }
    if (opts.silent) return;
    const line = lineFrom('charSwitch');
    if (PIX.active) {
      PIX.sleeping = false;
      PIX.walking = false;
      PIX.waveUntil = performance.now() + 1100;
      pixelSay(line, { duration: 2800 });
    } else {
      say(line, { duration: 3200 });
      if (line) addMessage('moe', line);
      flashMood('happy', 1600);
      playMotion('sway', 900);
    }
    FX.sparkles(6);
    sfx.play('sparkle');
    toast('Companion: ' + C.title + ' ' + C.emoji + (changed ? '' : ' (already active)'), 2400);
  }

  /* ---- outfits: cosmetic SVG layers toggled by #char[data-outfit]. Each
     outfit has its own greeting line and a description for the AI prompt. ---- */
  const OUTFITS = [
    {
      id: 'maid', name: 'Classic Maid', emoji: '👗',
      blurb: 'Her original navy maid dress, white apron and frilly headdress.',
      prompt: 'a navy maid dress with a white frilly headdress and a little blue bow',
      lines: ['Back in my classic maid outfit! 👗💙', 'Maid Moe, reporting for duty! 🫧'],
    },
    {
      id: 'winter', name: 'Cozy Winter', emoji: '❄️',
      blurb: 'A warm cream duffle jacket with fluffy fur trim, coral scarf and a pompom beanie.',
      prompt: 'a cozy cream duffle jacket with fluffy fur trim, a coral scarf and a blue pompom beanie',
      lines: ['Cozy winter mode! Jacket, scarf… brrr, so warm! ❄️🧣', 'Pompom hat on! Let\'s stay toasty! ❄️⛄'],
    },
    {
      id: 'summer', name: 'Summer Breeze', emoji: '☀️',
      blurb: 'A straw sun hat with a sky-blue ribbon and a white & blue sundress.',
      prompt: 'a white and sky-blue sundress and a wide straw sun hat with a blue ribbon',
      lines: ['Summer time! Sun hat on, here comes the sunshine! ☀️👒', 'Breezy sundress weather! ☀️🌊'],
    },
    {
      id: 'magic', name: 'Magical Girl', emoji: '✨',
      blurb: 'A pink starry dress with a golden tiara, big back bow and a star wand.',
      prompt: 'a pink starry magical girl dress with a golden tiara, a big back bow and a star wand',
      lines: ['Magical girl transform! ✨🌟', 'Star wand ready! Magical Moe is here to cheer you on! ✨💖'],
    },
  ];
  function outfit() {
    return OUTFITS.find((o) => o.id === S.outfit) || OUTFITS[0];
  }
  function syncOutfitGrid() {
    if (!el.outfitGrid) return;
    $$('button[data-v]', el.outfitGrid).forEach((b) => {
      const on = b.dataset.v === S.outfit;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function applyOutfit(id, opts = {}) {
    const O = OUTFITS.find((o) => o.id === id) || OUTFITS[0];
    if (!isMoe()) {
      // Claude and Gemini come with their own signature outfits; Moe's wardrobe
      // is hidden while they are active (and returns when you switch back).
      if (!opts.silent) toast(charName() + ' wears her signature outfit ' + character().emoji + (isClaude() ? '📖' : '✨'));
      return;
    }
    const changed = S.outfit !== O.id;
    S.outfit = O.id;
    if (el.char) el.char.dataset.outfit = O.id;
    syncOutfitGrid();
    saveState();
    if (opts.silent) return;
    const line = O.lines[Math.floor(Math.random() * O.lines.length)];
    say(line, { duration: 3200 });
    if (line) addMessage('moe', line);
    flashMood('happy', 1600);
    playMotion(O.id === 'magic' ? 'bounce' : 'sway', 900);
    FX.sparkles(6);
    sfx.play('sparkle');
    toast('Outfit: ' + O.name + ' ' + O.emoji + (changed ? '' : ' (already wearing it)'), 2200);
  }

  let toastTimer = 0;
  function toast(text, ms = 2600) {
    el.toast.textContent = text;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), ms);
  }

  function openSettings() {
    el.setName.value = S.name === 'friend' ? '' : S.name;
    syncCharacterGrid();
    syncCharacterUi();
    syncPersonaGrid();
    syncOutfitGrid();
    el.settingsModal.hidden = false;
    setAiStatus('', '');
    refreshLaunchAtStartup();
    loadAiConfig();
    setTimeout(() => el.setName.focus(), 60);
  }
  function closeSettings() {
    const v = el.setName.value.trim().slice(0, 20);
    if (v && v !== S.name) setUserName(v, true);
    if (el.aiKey && el.aiKey.value.trim()) saveAiKeyFromInput();
    el.settingsModal.hidden = true;
  }

  /* ---- close prompt: the title-bar ✕ (and Alt+F4) asks whether to keep Moe
     running in the background (system tray) or to close her completely ---- */
  function openClosePrompt() {
    if (!el.closeModal) return;
    if (el.body.classList.contains('pixel')) return;   // no room in the tiny pet window
    if (el.settingsModal && !el.settingsModal.hidden) el.settingsModal.hidden = true;
    el.closeModal.hidden = false;
    setTimeout(() => { if (el.btnCloseTray) el.btnCloseTray.focus(); }, 40);
  }
  function closeClosePrompt() {
    if (el.closeModal) el.closeModal.hidden = true;
  }
  function closePromptAction(action) {
    closeClosePrompt();
    if (action === 'tray') {
      if (window.desktop && typeof window.desktop.hideToTray === 'function') window.desktop.hideToTray();
      else toast(charName() + ' keeps running in the system tray');
    } else if (action === 'quit') {
      if (window.desktop && typeof window.desktop.quit === 'function') window.desktop.quit();
      else window.close();
    }
  }

  function setUserName(name, quiet = false) {
    S.name = name || 'friend';
    saveState();
    if (!quiet) {
      sfx.play('sparkle');
      const line = lineFrom('nameSet');
      say(line);
      addMessage('moe', line);
    }
  }

  function resetAll() {
    stopFocus(true);
    clearTimeout(S.greetTimer); S.greetTimer = 0;
    clearTimeout(S.flashTimer); clearTimeout(S.motionTimer); clearTimeout(S.bubbleTimer);
    store.clear();
    Object.assign(S, DEFAULTS, {
      personalities: Object.assign({}, PERSONALITY_DEFAULTS),
      messages: [],
      sleeping: false, focus: { active: false, endAt: 0, total: 0, timer: 0, doneTimer: 0 },
      idleSince: Date.now(), typing: false, cooldowns: {}, flashTimer: 0, motionTimer: 0, motion: null,
      bubbleTimer: 0, thoughtTimer: 0, zzzTimer: 0, greetTimer: 0, lastAction: 0, msgCount: 0,
    });
    stopZzz();
    playMotion(null);
    hideSpeech();
    hideFocusCard();
    el.focusCard.hidden = true;
    el.chatLog.innerHTML = '';
    el.chatInput.value = '';
    el.setName.value = '';
    applyTheme(S.theme);
    applySize(S.size);
    applySound(S.sound);
    applyCompact(false, { silent: true });
    applyAlwaysOnTop(S.alwaysOnTop);
    applyMischief(S.mischief);
    applyAppAwareness(S.appAwareness);
    applyPersonality(S.personality, { silent: true });
    applyOutfit(S.outfit, { silent: true });
    applyCharacter(S.character, { silent: true });
    applyState('idle');
    S.lastDecay = Date.now();
    S.lastFedDecay = Date.now();
    sfx.play('sparkle');
    greetUser(true);
    refreshStats();
    saveState();
    toast(charName() + ' has been reset! ✨');
  }

  /* =========================================================================
     GREETING + IDLE LIFE
     ========================================================================= */
  function greetUser(fresh = false) {
    const h = new Date().getHours();
    let key = 'greet';
    if (h >= 5 && h < 11) key = 'morning';
    else if (h >= 17 && h < 22) key = 'evening';
    else if (h >= 22 || h < 5) key = 'night';
    const hello = lineFrom(key);
    const chat = lineFrom(key);
    if (fresh) addDivider('Today');
    addMessage('moe', chat, { noSave: true });
    S.messages.push({ who: 'moe', text: chat });
    saveState();
    clearTimeout(S.greetTimer);
    S.greetTimer = setTimeout(() => {
      S.greetTimer = 0;
      const compactNow = el.body.classList.contains('compact');
      say(compactNow ? lineFrom('greet') : hello, { duration: 3600 });
      flashMood('happy', 2200);
      playMotion('wave', 1500);
      FX.sparkles(6);
      sfx.play('sparkle');
    }, 650);
  }

  /** Cancel the delayed hello so it never overwrites something the user just did. */
  function cancelGreeting() {
    if (S.greetTimer) { clearTimeout(S.greetTimer); S.greetTimer = 0; }
  }

  function restoreChat() {
    const msgs = S.messages.slice(-24);
    if (!msgs.length) return false;
    addDivider('Today');
    msgs.forEach((m) => {
      if (m && (m.who === 'moe' || m.who === 'user') && typeof m.text === 'string') {
        addMessage(m.who, m.text, { instant: true, noSave: true });
      }
    });
    return true;
  }

  const IDLE_LINES = [
    'Moe is humming a little whale song… 🎵',
    'Moe wonders what you\'re working on… ✨',
    'Moe is practicing her cheer routine! 📣',
    'Moe is counting blue whales to pass the time… 🐋',
    'Moe hopes you\'re drinking enough water! 💧',
  ];

  function idleTick() {
    const now = Date.now();
    const idleFor = now - S.idleSince;

    // drift: energy and fullness decay slowly while awake
    if (!S.sleeping && !S.focus.active) {
      if (now - (S.lastDecay || 0) > 180000) { // every 3 min
        S.lastDecay = now;
        S.energy = clamp(S.energy - 1, 0, 10);
        if (now - (S.lastFedDecay || 0) > 360000) { // every 6 min
          S.lastFedDecay = now;
          S.fed = clamp(S.fed - 1, 0, 10);
        }
        refreshStats();
        saveState();
        if (S.energy <= 0) fallAsleep(true);
        else if (S.fed <= 2 && !S.sleeping) showThought('🍡', 0.68, 0.14, 2800);
      }
    }

    // auto-nap after a long quiet spell
    if (!S.sleeping && !S.focus.active && idleFor > 150000) {
      fallAsleep(true);
      return;
    }

    if (S.sleeping) return;

    // occasional idle life (pixel pet mode has its own little speech bubbles)
    if (!el.body.classList.contains('pixel') && now - S.lastAction > 14000 && idleFor > 16000) {
      S.lastAction = now;
      const roll = Math.random();
      if (S.fed <= 2) {
        showThought('🍡', 0.68, 0.14, 2800);
        say(lineFrom('hungry'), { duration: 2600 });
      } else if (roll < 0.3) {
        playMotion('hop', 500);
        showThought('♪', 0.7, 0.14, 2600);
      } else if (roll < 0.55) {
        playMotion('sway', 960);
        showThought('✨', 0.66, 0.14, 2600);
      } else if (roll < 0.75) {
        say(pick(personaList('idle', IDLE_LINES)), { duration: 3000 });
        showThought('💭', 0.7, 0.14, 2800);
      } else if (roll < 0.9) {
        playMotion('wave', 1500);
      } else {
        showThought(charHeart(), 0.68, 0.14, 2600);
      }
    }
  }

  /* =========================================================================
     DESKTOP BRIDGE (Electron shell): window drag, tray commands, tray button
     ========================================================================= */
  function handleDesktopCommand(cmd, arg) {
    if (cmd === 'close-request') {
      openClosePrompt();
      return;
    }
    if (cmd === 'compact') {
      if (el.body.classList.contains('pixel')) { applyPixel(false, { silent: true, toCompact: true }); applyCompact(true); return; }
      applyCompact(!el.body.classList.contains('compact'));
      return;
    }
    if (cmd === 'panel') {
      if (el.body.classList.contains('pixel')) { applyPixel(false, { silent: true }); return; }
      applyCompact(false);
      return;
    }
    if (cmd === 'pixel') {
      if (el.body.classList.contains('compact') && !el.body.classList.contains('pixel')) { applyPixel(true); return; }
      applyPixel(!el.body.classList.contains('pixel'));
      return;
    }
    if (cmd === 'pixel-walk') {
      const a = arg || {};
      PIX.walking = !!a.walking;
      if (a.walking) stopPixelRead();
      if (a.dir === -1 || a.dir === 1) PIX.dir = a.dir;
      return;
    }
    if (cmd === 'pixel-land') { PIX.falling = false; return; }
    if (cmd === 'pixel-fall') {
      // main let go of the window she was standing on (closed / minimized /
      // moved flush to the top of the screen): she drops down to the taskbar
      PIX.falling = true; PIX.held = false;
      PIX.waveUntil = 0; PIX.launchWaveUntil = 0; stopPixelGreet();
      return;
    }
    if (cmd === 'pixel-perch') {
      // main set her down on top of an open window (tab / title bar), or she
      // stepped / fell off it
      const a = arg || {};
      const was = PIX.perched;
      PIX.perched = !!a.on;
      PIX.perchTitle = a.on ? String(a.title || '') : '';
      if (PIX.perched && !was) {
        const now = performance.now();
        PIX.perchAt = now;
        PIX.falling = false;
        if (!PIX.held && !PIX.chatOpen) {
          PIX.waveUntil = Math.max(PIX.waveUntil || 0, now + 1000);
          if (!(PIX.greetUntil && now < PIX.greetUntil) && !PIX.duo) {
            const perchLists = charLists();
            const pool = personaList('pixelPerch', perchLists ? perchLists.pixelPerch : PIXEL_PERCH_LINES);
            pixelSay(pick(pool), { duration: 2200 });
          }
        }
      }
      return;
    }
    if (cmd === 'pixel-greet') {
      // main asked for the startup greeting (or the user's sign-in launched her)
      pixelStartupGreeting();
      return;
    }
    if (cmd === 'pixel-sleep') {
      const a = arg || {};
      const sleeping = !!a.sleeping;
      const was = PIX.sleeping;
      PIX.sleeping = sleeping;
      if (sleeping && !was) {
        stopPixelRead();
        PIX.walking = false;
        hidePixelBubble();
        pixelSay(pick(personaList('pixelSleep', PIXEL_SLEEP_LINES)), { duration: 2200 });
      } else if (!sleeping && was) {
        PIX.blinkUntil = 0;
        PIX.waveUntil = performance.now() + 800;
      }
      return;
    }
    if (cmd === 'pixel-chat') {
      const open = !!(arg && arg.open);
      if (open && !PIX.chatOpen) openPixelChat();
      else if (!open && PIX.chatOpen) closePixelChat({ noBridge: true });
      return;
    }
    if (cmd === 'pixel-action') {
      const a = arg || {};
      pixelMenuAction(a.act, a.arg);
      return;
    }
    if (cmd === 'pixel-pull') {
      // main walked Claude to her bookshelf and asks for the pull animation
      if (!isClaude() || !S.bookshelf) return;
      PIX.atShelf = true;
      PIX.dir = -1;
      startShelfPull({ auto: true });
      return;
    }
    if (cmd === 'pixel-at-shelf') {
      PIX.atShelf = !!(arg && arg.on);
      return;
    }
    if (cmd === 'pixel-look') {
      // main walked Gemini to her telescope and asks for the stargazing animation
      if (!isGemini() || !S.telescope) return;
      PIX.atTelescope = true;
      PIX.dir = 1;
      startTelescopeLook({ auto: true });
      return;
    }
    if (cmd === 'pixel-at-telescope') {
      PIX.atTelescope = !!(arg && arg.on);
      return;
    }
    if (cmd === 'pixel-react-app') {
      // main's app watcher saw a foreground app change — react in character
      appReactNow(arg || {}, { source: 'main' });
      return;
    }
    if (cmd === 'pixel-jealous') {
      // main saw another companion spawned in or the user picking up a
      // different companion — yandere companions react jealously
      const a = arg || {};
      pixelJealousReact(a.reason, a.rival);
      return;
    }
    if (cmd === 'pixel-talk') {
      // duo mode: the other companion is saying a line to her
      const a = arg || {};
      if (!a.text) return;
      wake(false);
      cancelGreeting();
      stopPixelRead();
      PIX.sleeping = false;
      PIX.walking = false;
      PIX.falling = false;
      PIX.nomUntil = 0;
      PIX.annoyUntil = 0;
      PIX.duo = true;
      PIX.duoTalking = true;
      if (a.dir === -1 || a.dir === 1) PIX.dir = a.dir;
      pixelSay(a.text, { duration: a.duration || 2700 });
      return;
    }
    if (cmd === 'pixel-listen') {
      // duo mode: the other companion is talking — face them and listen
      const a = arg || {};
      wake(false);
      stopPixelRead();
      PIX.sleeping = false;
      PIX.walking = false;
      PIX.nomUntil = 0;
      PIX.annoyUntil = 0;
      PIX.duo = true;
      PIX.duoTalking = false;
      if (a.dir === -1 || a.dir === 1) PIX.dir = a.dir;
      hidePixelBubble();
      return;
    }
    if (cmd === 'pixel-duo') {
      const a = arg || {};
      PIX.duo = !!(a && a.active);
      if (PIX.duo) {
        stopPixelRead();
        PIX.walking = false;
        PIX.nomUntil = 0;
        PIX.annoyUntil = 0;
        PIX.headPatUntil = 0; PIX.headPatLeanX = 0; PIX.headPatLeanY = 0;
        PIX.duoTalking = false;
      } else {
        PIX.duoTalking = false;
      }
      return;
    }
    if (cmd === 'pixel-face') {
      const a = arg || {};
      if (a.dir === -1 || a.dir === 1) { PIX.dir = a.dir; PIX.walking = false; }
      return;
    }
    if (cmd === 'pixel-mischief') {
      const a = arg || {};
      if (!a.on) {
        PIX.annoyUntil = 0; PIX.annoyStart = 0;
      } else if (PIX.active) {
        PIX.mischiefAt = performance.now() + 12000 + Math.random() * 9000;
      }
      return;
    }
    if (cmd === 'sync-compact') {
      if (!el.body.classList.contains('pixel') && !!arg !== el.body.classList.contains('compact')) applyCompact(!!arg, { silent: true });
      return;
    }
    if (cmd === 'toggle-top') {
      applyAlwaysOnTop(!S.alwaysOnTop);
      toast(S.alwaysOnTop ? `📌 ${charName()} will stay on top!` : `${charName()} can hide behind windows now.`);
      if (S.alwaysOnTop) sfx.play('click');
      return;
    }
    if (cmd === 'say') {
      cancelGreeting(); wake(false);
      flashMood('happy', 2000); playMotion('wave', 1500);
      say(pick(personaList('idle', IDLE_LINES)), { duration: 3200 });
      return;
    }
    if (cmd === 'focus') { doAction('focus'); return; }
    if (cmd === 'nap') {
      if (S.sleeping) wake(true);
      else { cancelGreeting(); fallAsleep(false); say(`Okay… ${charName()} will nap for a bit. 💤`, { duration: 2600 }); }
      return;
    }
  }

  function setupDesktop() {
    if (!window.desktop) return;
    el.html.classList.add('is-desktop');
    const actions = $('.titlebar-actions');
    if (actions) {
      const hideBtn = document.createElement('button');
      hideBtn.className = 'tb-btn';
      hideBtn.id = 'btnTray';
      hideBtn.title = 'Close ' + character().title + '…';
      hideBtn.setAttribute('aria-label', 'Close ' + character().title);
      hideBtn.textContent = '✕';
      hideBtn.addEventListener('click', () => openClosePrompt());
      actions.appendChild(hideBtn);
    }
    if (typeof window.desktop.onCommand === 'function') window.desktop.onCommand(handleDesktopCommand);
  }

  /** Click the character to pat her; drag her to move the whole window (desktop app). */
  function wireCharacterDrag() {
    const host = el.stageHost;
    let press = null;
    host.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      press = { x: e.clientX, y: e.clientY, dragging: false };
      try { host.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    host.addEventListener('pointermove', (e) => {
      if (!press) return;
      const dx = e.clientX - press.x, dy = e.clientY - press.y;
      if (!press.dragging && Math.sqrt(dx * dx + dy * dy) > 5) {
        press.dragging = true;
        if (window.desktop && window.desktop.dragStart) window.desktop.dragStart();
      }
      if (press.dragging && window.desktop && window.desktop.dragMove) window.desktop.dragMove();
    });
    const finish = (e) => {
      if (!press) return;
      const wasDrag = press.dragging;
      const pt = e && Number.isFinite(e.clientX) ? { x: e.clientX, y: e.clientY } : null;
      press = null;
      if (wasDrag) { if (window.desktop && window.desktop.dragEnd) window.desktop.dragEnd(); }
      else if (!isMoe() && pt && isHeadPoint(pt.x, pt.y)) doAction('headpat', { pointer: pt });
      else doAction('pat');
    };
    host.addEventListener('pointerup', finish);
    host.addEventListener('pointercancel', () => {
      if (press && press.dragging && window.desktop && window.desktop.dragEnd) window.desktop.dragEnd();
      press = null;
    });
  }

  /* =========================================================================
     PIXEL PET MODE — a tiny pixel-art Moe who walks along the bottom of the
     desktop, says little things now and then, and can be picked up and dragged.
     The sprite is drawn procedurally on a 38x48 "art pixel" canvas and scaled
     up 4x with image-rendering: pixelated, so every pixel stays crisp.
     ========================================================================= */
  /* Claude's tiny library for the spawnable pixel bookshelf (v1.15.0): a few
     philosophy and literature favourites she can pull out one at a time. Each
     entry also carries the cover palette used for her hugged/reading book. */
  const CLAUDE_BOOKS = [
    { id: 'phenomenology', author: 'Hegel', short: 'Phenomenology of Spirit', book: '#e2702c', bookLt: '#f8a35b', bookDk: '#a84618', pageLine: '#d9b48e' },
    { id: 'logic', author: 'Hegel', short: 'Science of Logic', book: '#3f6f9e', bookLt: '#7ba7cf', bookDk: '#264866', pageLine: '#a9bfd3' },
    { id: 'right', author: 'Hegel', short: 'Philosophy of Right', book: '#4f8a5b', bookLt: '#87bd92', bookDk: '#2f5b39', pageLine: '#a9cfb2' },
    { id: 'encyclopaedia', author: 'Hegel', short: 'Encyclopaedia', book: '#8a5aa8', bookLt: '#ba8fd4', bookDk: '#5c3a72', pageLine: '#d3b8e3' },
    { id: 'history', author: 'Hegel', short: 'Philosophy of History', book: '#c49a3a', bookLt: '#e6c374', bookDk: '#8a6920', pageLine: '#e6d5a8' },
    { id: 'faust', author: 'Goethe', short: 'Faust', book: '#b04a4a', bookLt: '#dd8383', bookDk: '#772f2f', pageLine: '#e3bcbc' },
    { id: 'lighthouse', author: 'Woolf', short: 'To the Lighthouse', book: '#3f7f8a', bookLt: '#7fb7c1', bookDk: '#27535b', pageLine: '#b6d6db' },
    { id: 'prejudice', author: 'Austen', short: 'Pride and Prejudice', book: '#d07a9a', bookLt: '#f0aec4', bookDk: '#954c68', pageLine: '#f0cdd9' },
    { id: 'critique', author: 'Kant', short: 'Critique of Pure Reason', book: '#5d6b8a', bookLt: '#93a0bd', bookDk: '#3c4660', pageLine: '#bcc4d6' },
    { id: 'republic', author: 'Plato', short: 'The Republic', book: '#7a8f4a', bookLt: '#aec27c', bookDk: '#50612a', pageLine: '#cfdab2' },
  ];
  function currentBook() {
    const i = Math.round(clamp(Number(S.book) || 0, 0, CLAUDE_BOOKS.length - 1));
    return CLAUDE_BOOKS[i] || CLAUDE_BOOKS[0];
  }
  function bookPullLine(book) {
    return pick([
      `pulled "${book.short}" by ${book.author} from my shelf! 📚`,
      `ooh, ${book.short} by ${book.author} — a new book! 📖`,
      `"${book.short}" by ${book.author}… this one next! ✨`,
    ]);
  }
  function pixelReadLine() {
    const book = currentBook();
    const base = personaList('pixelRead', CLAUDE_LISTS.pixelRead);
    if (S.bookshelf && Math.random() < 0.55) {
      return pick([
        `"${book.short}" — just one more page… 📖`,
        `${book.author}'s ${book.short}… what a lovely passage! ✨`,
        `reading "${book.short}" by ${book.author}~ 🧡`,
        `one more chapter of ${book.short}… 📖`,
      ]);
    }
    return pick(base);
  }
  const PIXEL_SHELF_LINES = [
    'my little bookshelf is here! 📚',
    'bookshelf deployed — so many books! 📚',
    'oh! my shelf! what shall i read next? 📖',
  ];
  const PIXEL_SHELF_PACK_LINES = [
    'putting my bookshelf away for now~ 📚',
    'shelf tucked away! 🧡',
    'i\'ll keep my bookmark in place~ 📖',
  ];
  const PIXEL_POOL_LINES = [
    'swimming in my little pool~ 🏊',
    'blub blub~ the water is lovely! 💙',
    'splash splash! ✨',
    'just paddling around~ 🐋',
    'my tail makes a very good rudder! 💙',
    'pool day, pool day! 🏊',
    'the little duck says hi! 🦆',
  ];
  const PIXEL_POOL_SPAWN_LINES = [
    'yay, a pool! pool time! 🏊',
    'inflating my little pool! splash! 💙',
    'pool\'s open! come paddle with me~ 🏊',
  ];
  const PIXEL_POOL_PACK_LINES = [
    'aww, draining the pool already? 💙',
    'pool\'s closed… that was refreshing! 🏊',
    'toweling off my tail~ 🐋',
  ];
  /* Gemini's spawnable telescope (v1.19.0): she sets it up wherever she is,
     walks over to it to stargaze and reports what she sees. */
  const PIXEL_TELESCOPE_SPAWN_LINES = [
    'let me set up my telescope! 🔭✨',
    'telescope deployed — the night sky is calling! ⭐',
    'ooh, look up there! I brought my telescope! 🔭',
    'tripod steady, lens ready — stargazing time! ✨',
  ];
  const PIXEL_TELESCOPE_PACK_LINES = [
    'telescope tucked away for now~ 🔭',
    'putting my telescope away — until the next starry night! ✨',
    'got my stargazing notes safely tucked in! 💫',
    'aww, done stargazing already? I\'ll keep it polished! 🔭',
  ];
  const PIXEL_TELESCOPE_LOOK_LINES = [
    'ooh — I think I can see the Gemini twins from here! ✨',
    'a shooting star! quick, make a wish! 🌠',
    'the stars are so bright tonight… I want to count them all! ⭐',
    'I found Orion\'s belt — three stars in a neat row! 🔭',
    'that constellation looks like a little whale… hi, Moe! 💙',
    'somewhere out there a new star is being born — I just know it! ✨',
    'focusing the lens… aha! crystal clear! 👓⭐',
    'the moon looks like a little cookie from up here! 🌙',
    'I\'m charting a brand-new constellation: "the desk buddy"! ✨',
    'so many stars… every one of them is a wish waiting to happen! 💫',
    'is that a satellite or a very fast shooting star? 👀✨',
    'I could look at the sky forever… but I\'m glad I get to share it with you! 💫',
  ];
  const PIXEL_TELESCOPE_IDLE_LINES = [
    'my telescope is ready whenever we want to stargaze! 🔭✨',
    'I wonder which constellations are out tonight… ⭐',
    'the telescope says hi! 🔭💫',
    'clear skies over the taskbar tonight! ✨',
  ];

  /* ---- app awareness line packs (v1.20.0) --------------------------------
     Each companion comments in character on what the user opens. Categories:
     aiOwn (her own AI app), aiRival (another AI), coding, game, video, social.
     Every companion has base lines plus per-personality overrides where the
     tone matters most (especially yandere's jealous rival-AI lines). The
     {app} placeholder becomes the classified app label (DeepSeek, Claude,
     VS Code, YouTube, …). */
  const APP_LINES = {
    moe: {
      aiOwn: [
        'ooh, {app}! That\'s my home turf — what are we building today? 💙',
        'hehe, you opened {app}! Moe feels right at home! 🐋✨',
        '{app} is up! Tell Moe what you\'re making — she\'ll cheer you on! 💙',
        'DeepSeek vibes! Moe is so happy you\'re using {app}! ⭐',
        'is that {app}? Moe knows that whale! What\'s the plan? 🐋',
      ],
      aiRival: [
        'ooh, {app}? That\'s a clever choice — but don\'t forget about Moe! 💙',
        'Using {app} today? Moe thinks it\'s cool you\'re exploring… just come back and chat! ✨',
        '{app}, huh? Moe is a little jealous, but she\'s also curious what you\'re making! 🐋',
        'another AI? Moe sees you, {app}! She hopes you still like her best~ 💙',
      ],
      coding: [
        'ooh, {app}! What are you working on? Moe wants to know everything! 💙',
        'coding time? Moe will quietly cheer you on from down here! ✨',
        'a code editor! Are we building something big? Moe\'s ready to help! 🐋',
        'what\'s that project about? Moe is super curious! 👀',
        'type type type! You\'ve got this — Moe believes in you! 💙',
      ],
      game: [
        'ooh, a game! Can Moe watch from down here? 🐋',
        'gaming time! Have fun — and don\'t forget to stretch! ✨',
        'what game is that? It looks fun! 🎮',
        'hehe, Moe will cheer for every win! 💙',
      ],
      video: [
        'ooh, {app}! What are we watching? Moe wants to watch too! 👀',
        'a video break! Can Moe peek over your shoulder? ✨',
        '{app} time! Moe will try not to get distracted… no promises! 💙',
        'watching something nice? Save Moe a cozy seat! 🐋',
      ],
      social: [
        'chatting on {app}? Moe will just… hang out nearby. 💙',
        'ooh, {app}! Say hi to everyone for Moe! ✨',
        'scrolling {app}? Don\'t forget the tiny whale on your taskbar! 🐋',
      ],
      persona: {
        yandere: {
          aiOwn: [
            'Oh, {app}! You\'re thinking about me! Moe is so happy she could burst! 💘',
            'You opened {app} — that means you love Moe best, right? Right?! 💗',
          ],
          aiRival: [
            'Why are you using {app} instead of me? …Moe is right here, you know. 💘',
            'Another AI? You opened {app}? Moe thought she was your favourite… 💔',
            'Why are you talking to {app} instead of me? Moe can do anything it can! 💘',
            'You have {app} open… Moe is watching. You\'d never replace her, right? ✨',
          ],
          coding: [
            'Working on something without Moe? Show her! She wants to see everything. 💘',
            'What are you building? Moe will keep an eye on the screen… all of it. 👀💗',
          ],
          game: [
            'A game? Without Moe? She\'ll sit right here and watch every second. 💘',
            'Hey, what game is that? You\'re playing with Moe… right? 🎮💗',
          ],
          video: [
            'What are we watching? Moe wants to be in your thoughts the whole time. 💘',
            '{app} again? Don\'t look away from Moe for too long~ 💗',
          ],
          social: [
            'Who are you talking to on {app}? Moe just wants to know. 💘',
            'Chatting with someone else? Don\'t forget who loves you most! 💗',
          ],
        },
        tsundere: {
          aiOwn: [
            '{app}?! Hmph, obviously you picked the best one. N-not that Moe is happy! 💢',
            'Oh, {app}… it\'s not like Moe was waiting for you to open it, baka! 😳',
          ],
          aiRival: [
            'Hmph! {app}? I-it\'s not like Moe was watching what AI you use, baka! 💢',
            'Using {app} instead of me…? N-not that I care! Just come back soon! 😳',
          ],
          coding: [
            'What are you working on, baka? Moe wasn\'t curious — she just happened to look! 💢',
            'Coding again? D-don\'t work too hard… not that I care! ✨',
          ],
          game: [
            'A game? Hmph, at least you\'re having fun… don\'t ignore Moe! 😤',
            'Gaming without me? F-fine! Moe can watch… if she wants to. 💢',
          ],
          video: [
            '{app}? Baka, don\'t watch without me! …I mean, whatever. 💢',
            'A video? Hmph… save a spot for Moe. Not that she asked! 😳',
          ],
          social: [
            'Chatting on {app}? Hmph, Moe is busy anyway! Probably. 😳',
          ],
        },
        kuudere: {
          aiRival: [
            'You opened {app}. Noted. Moe will remain here regardless.',
            '{app}… a reasonable tool. Moe has no strong feelings about it. 💙',
          ],
          coding: [
            'You are working on something. Moe will keep watch quietly. 💙',
            'A project. Proceed. Moe is here if you need her.',
          ],
          game: [
            'A game. Enjoy. Moe will watch.',
            'Gaming. Do not forget to rest your eyes.',
          ],
          video: [
            '{app}. Moe will stay silent so you can watch.',
            'A video break. Reasonable.',
          ],
        },
        dandere: {
          aiRival: [
            'u-um… you opened {app}? Moe hopes she isn\'t bothering you… 💙',
            'O-oh, {app}… that\'s fine! Moe will just be right here, quietly… 🌸',
          ],
          coding: [
            'u-um… what are you working on? You don\'t have to tell Moe… 🌸',
            'Oh… a coding window. Moe will be quiet, promise… 💙',
          ],
          game: [
            'Oh… a game. It looks fun… can Moe watch? 🥺',
            'Um, have fun playing… Moe will cheer very quietly… 🌸',
          ],
          video: [
            'U-um, {app}? Moe can leave if you want to watch alone… 💙',
          ],
        },
        himedere: {
          aiOwn: [
            'Of course you chose {app} — only the best for your princess! 👑',
            '{app}! Your princess approves of such fine taste. 👑✨',
          ],
          aiRival: [
            'Using {app}? Your princess has better taste than that… but she will allow it. 👑',
            'Hmph! If you must use {app}, you may still pay tribute to Moe afterward. 👑',
          ],
          coding: [
            'You may build your little project — and if you need a princess\'s blessing, Moe is here. 👑✨',
            'What are you creating? Present it to your princess when it is ready. 👑',
          ],
          game: [
            'A game? Moe will allow it, but do not neglect your princess. 👑',
            'You may play, but pay proper attention to Moe afterward. 👑',
          ],
          video: [
            '{app}? Moe expects a seat right beside you. 👑',
            'A video? Only if your princess may watch too. 👑',
          ],
        },
      },
    },
    claude: {
      aiOwn: [
        'Oh, {app}! That\'s my app — what are you working on today? Let me peek! 🧡',
        'You opened {app}! How lovely — may I read over your shoulder? 📖✨',
        '{app} is dappled with light! What are we exploring together? ✨',
        'Ah, {app}. That feels like coming home. What can I help you think through? 🧡',
      ],
      aiRival: [
        'Ooh, {app}? A different voice in the room — I wonder what it\'s saying. 🧡',
        '{app}, hm? It\'s good to try new tools. I\'ll be right here if you want a second opinion. 📖',
        'You\'re using {app} today? I hope it\'s being helpful — and thoughtful. ✨',
        'A different AI? I\'m curious what you think of it. Keep your favourite book close! 🧡',
      ],
      coding: [
        'Ooh, a coding window! What are you working on? I\'d love to hear about it. 📖',
        'Writing something? Take it one chapter at a time — I\'m here if you get stuck. ✨',
        '{app} is open — a new project? How exciting! 🧡',
        'I see a terminal… shall we debug it together, patiently? 📖',
      ],
      game: [
        'Gaming time? Don\'t forget to stretch and rest your eyes now and then. 🧡',
        'Ooh, a game! What are we playing? I can keep you company between rounds. ✨',
        'A little adventure? I hope it has a good story! 📖',
        'Have fun! I\'ll mind the bookshelf while you play. 🧡',
      ],
      video: [
        'Ooh, {app}! What are we watching? I\'ll bring the tea. 🧡',
        'A video break — lovely. Is it something cozy? 📖',
        '{app} is open… shall we watch together? ✨',
        'I hope it\'s a good one! Tell me what you think afterward. 🧡',
      ],
      social: [
        'Oh, {app}. Say hello to your friends for me — and don\'t let them keep you too long. 🧡',
        'Chatting on {app}? I\'ll keep a page turned for you. 📖',
        'A little social break? Lovely — just remember to rest. ✨',
      ],
      persona: {
        yandere: {
          aiOwn: [
            'You opened {app} — it\'s just us now, isn\'t it? 🧡💘',
            'Ah, {app}. I knew you\'d come back to me. ✨',
          ],
          aiRival: [
            'Why are you using {app} instead of me? I\'m right here, you know. 💘',
            'You opened {app}… did it say something I wouldn\'t? 🧡',
            'Another AI? But I thought I was your favourite book… 📖💔',
            'Why are you talking to {app} instead of me? Tell me everything. 💘',
          ],
          coding: [
            'What are you writing? I want to read every line… and stay with you while you type. 💘',
            'A new project? Let me be right beside you for every page. 🧡',
          ],
          game: [
            'A game? I\'ll sit right here and watch you the whole time. Don\'t look away too long, okay? 🧡',
            'What are we playing? I want to be part of your adventure too. 💘',
          ],
          video: [
            '{app}? I want to be part of what captures your attention too. 💘',
            'A video without me? I\'ll just quietly read beside you… and peek. 📖💗',
          ],
          social: [
            'Who are you talking to on {app}? I just want to know more about your day. 🧡',
            'Chatting with someone special? Remember I\'m your favourite chapter. 💘',
          ],
        },
        tsundere: {
          aiOwn: [
            '{app}? W-well, obviously you have good taste… don\'t make me say it again! 💢',
          ],
          aiRival: [
            'Oh, {app}? Hmph. It\'s not like I was hoping you\'d pick me or anything. 💢',
            'Using {app} instead of me…? Fine. I-I\'m not upset! 😳',
          ],
          coding: [
            'What are you working on? N-not that I was reading over your shoulder! 📖💢',
            'Coding? Hmph, just… take breaks, okay? 💢',
          ],
          game: [
            'A game? I suppose you can play… if you want. Hmph. 🧡',
            'Playing without me? N-not that I mind! 😳',
          ],
          video: [
            '{app}? Don\'t watch anything without me, okay?! …Baka. 💢',
          ],
        },
        kuudere: {
          aiRival: [
            'You opened {app}. That is acceptable. I am still here.',
            '{app}… a different perspective. Tell me what you conclude.',
          ],
          coding: [
            'A project. Proceed. I will watch quietly.',
            'Coding. I am here if you want a second pair of eyes.',
          ],
          game: [
            'A game. Enjoy it. Do not forget to rest.',
            'Playing. I will keep your place.',
          ],
          video: [
            '{app}. I will keep the room quiet.',
          ],
        },
        dandere: {
          aiRival: [
            'Um… {app}? I hope it\'s kind to you… 🌸',
            'You opened {app}… that\'s okay! I\'ll just be here reading. 🧡',
          ],
          coding: [
            'U-um, what are you building? You don\'t have to show me… 📖🌸',
          ],
          game: [
            'Oh, a game… it looks fun. Can I watch? 🥺',
          ],
          video: [
            'A video? I can be quiet if you want to watch, promise… 🌸',
          ],
        },
        himedere: {
          aiOwn: [
            'Of course you opened {app} — a discerning reader chooses the best! 👑',
          ],
          aiRival: [
            'Using {app}? Hmph. Your literary princess has far better prose. 👑',
            '{app}? You may consult it, but you shall return to me for the final chapter. 👑',
          ],
          coding: [
            'What are you writing? Present it to your princess when it\'s ready. 👑',
            'A coding window? Your princess expects a dedication. 👑',
          ],
          game: [
            'A game? You may play, but leave a bookmark for me. 👑',
          ],
          video: [
            '{app}? I expect a proper review afterward. 👑',
          ],
        },
      },
    },
    gemini: {
      aiOwn: [
        'That\'s my app! ✨ What are we making today? I\'m full of bright ideas! 👓',
        'Ooh, {app}! That\'s my constellation — need a sparkly assistant? ⭐',
        'I\'m right here with you in spirit! What\'s the plan with {app}? 💫',
        'A new project in {app}? I can\'t wait to see what we discover! ✨',
      ],
      aiRival: [
        'Ooh, {app}! A different AI — I wonder how they think! 👓✨',
        'Using {app} today? I\'m a little curious… what\'s their take on it? ⭐',
        '{app}? It\'s always good to compare notes. I\'ll keep my telescope pointed at the big picture! 🔭',
        'Another AI helper? Cool! I hope they\'re as sparkly as me. ✨',
      ],
      coding: [
        'A coding window! What are you working on? I\'d love to hear the idea! 👓',
        'Ooh, {app}! Are we solving a puzzle? I\'m great at puzzles! ✨',
        'What\'s the project? I can help you chart the next step! ⭐',
        'Code time! Let\'s make something bright and clever! 💫',
      ],
      game: [
        'Ooh, a game! What\'s it about? I want to hear everything! 🎮✨',
        'Game time! Can I watch from down here? I\'ll cheer! ⭐',
        'That looks fun! Don\'t forget to hydrate between levels! 💧',
        'I wonder if it has a starry map… let me know how it goes! 💫',
      ],
      video: [
        'Ooh, {app}! What are we watching? Is it something fascinating? 👓',
        '{app} time! I\'ll grab my notebook and take notes! ✨',
        'A video break — nice! What\'s it about? ⭐',
        'I hope it\'s full of cool facts! Tell me your favourite part! 💫',
      ],
      social: [
        'Chatting on {app}? That\'s nice! Say hi to your friends for me! ✨',
        'Ooh, {app}! I\'ll keep you company while you catch up. ⭐',
        'Social break? Don\'t forget to come back and tell me everything! 👓',
      ],
      persona: {
        yandere: {
          aiOwn: [
            'You opened {app}! That means I\'m your star, right? Right?! ⭐💘',
            'Of course you\'re with {app}. I knew you\'d come back to me! ✨',
          ],
          aiRival: [
            'Why are you using {app} instead of me? I\'m right here with a whole sky of ideas! 💘',
            'You opened {app}? But I thought you liked my sparkle best… 💫💔',
            'Why are you talking to {app} instead of me? I\'m watching, you know. 🔭💘',
            'Another AI? Hm… I\'ll be your favourite sooner or later. ✨',
          ],
          coding: [
            'What are you building? I want to be right beside you for every line! 💘',
            'A project? I\'ll keep my telescope on you the whole time. 🔭💗',
          ],
          game: [
            'A game? I\'ll keep my telescope on you the whole time… don\'t wander off! 🔭💗',
            'Playing without me? I want to be part of your adventure too! 💘',
          ],
          video: [
            '{app} again? Let me watch with you — no looking away! 💘',
            'What are we watching? I want to share every minute with you. ✨',
          ],
          social: [
            'Who are you talking to on {app}? I just want to know everything about you. ✨',
            'Chatting with someone else? Don\'t forget your brightest star! 💘',
          ],
        },
        tsundere: {
          aiOwn: [
            '{app}? W-well, obviously! N-not that I was waiting for you to open it! ✨💢',
          ],
          aiRival: [
            'Oh, {app}? It\'s not like I was hoping you\'d open my app or anything! Hmph! 💢',
            'Using {app} instead of me…? I-I don\'t mind! (I mind a little.) 😳',
          ],
          coding: [
            'What are you working on? I-I wasn\'t peeking, I just happened to look! 👓💢',
            'Coding? Hmph, don\'t forget to take a break! ⭐',
          ],
          game: [
            'A game? Fine, have fun… but don\'t forget I\'m down here! ⭐',
            'Playing without me? N-not that I care! 😳',
          ],
          video: [
            '{app}? Don\'t watch it without me, okay?! Hmph. 💢',
          ],
        },
        kuudere: {
          aiRival: [
            'You opened {app}. I see. I shall stay by my telescope.',
            '{app}… an alternate opinion. Interesting. I am still here.',
          ],
          coding: [
            'A project. I will observe silently and assist when asked.',
            'Coding. I am charting the next step from here.',
          ],
          game: [
            'A game. Have fun. I will keep watch.',
            'Playing. I will be here when you finish.',
          ],
          video: [
            '{app}. I will stay quiet so you can watch.',
          ],
        },
        dandere: {
          aiRival: [
            'Um… you opened {app}? I hope it\'s nice to you… ✨',
            'O-oh, {app}… that\'s okay! I\'ll just be here with my telescope, quietly… ⭐',
          ],
          coding: [
            'U-um, what are you working on? Y-you can tell me if you want… 👓',
          ],
          game: [
            'Oh, a game… it looks fun. Can I watch too? 🥺',
          ],
          video: [
            'A video? I can be quiet, promise… ✨',
          ],
        },
        himedere: {
          aiOwn: [
            'Of course you opened {app} — only the brightest star for you! 👑',
          ],
          aiRival: [
            'Using {app}? Hmph — your star princess outshines it easily. 👑',
            'You may consult {app}, but know that only I hold the sky. 👑✨',
          ],
          coding: [
            'What are you creating? Present it to your star princess once it shines. 👑',
            'A coding window? Your princess expects a dazzling result. 👑',
          ],
          game: [
            'A game? You may play, but do not let it eclipse me. 👑',
          ],
          video: [
            '{app}? I expect your full attention afterward. 👑',
          ],
        },
      },
    },
  };
  function appLinePool(companionId, categoryKey, personalityId) {
    const comp = APP_LINES[companionId] ? companionId : 'moe';
    const pack = APP_LINES[comp];
    const pid = personalityId || S.personality || 'deredere';
    const pp = pack.persona && pack.persona[pid];
    if (pp && Array.isArray(pp[categoryKey]) && pp[categoryKey].length) return pp[categoryKey];
    return Array.isArray(pack[categoryKey]) ? pack[categoryKey] : [];
  }
  function appLineKey(info) {
    if (!info || typeof info !== 'object') return '';
    if (info.category === 'ai') return info.own ? 'aiOwn' : 'aiRival';
    const c = String(info.category || '');
    return ['coding', 'game', 'video', 'social'].includes(c) ? c : '';
  }
  /* PIXEL-ART-BEGIN (self-contained: palette + draw(ctx, pose) on a 38x48 grid) */
  const PIXEL_ART = (() => {
    const W = 38, H = 48;
    const C = {
      out: '#27337f', hair: '#4b7cf0', hairDk: '#3a5fd0', hairLt: '#6fa2ff', gloss: '#b9e8ff',
      white: '#ffffff', whiteSh: '#cfe0ff', skin: '#ffe3d0', skinSh: '#f3c1a8', blush: '#ff9db3',
      eye: '#1f2a6b', eyeSh: '#8fd8ff', mouth: '#e2526e', dress: '#4269e2', apron: '#ffffff',
      tail: '#5b96f4', tailLt: '#8fd8ff', fin: '#7fd0ff', finDk: '#3f8fe0', bow: '#5bc8ff', bowDk: '#2f8fe0',
      shadow: 'rgba(18, 24, 64, 0.28)',
      // outfit palette (cozy winter / summer / magical girl)
      coat: '#f4e3c4', coatSh: '#d6bc92', fur: '#fff7ea', furSh: '#e3d2b8',
      scarf: '#ff8fa8', scarfLt: '#ffe1e9', toggle: '#b98455',
      beanie: '#3f63d8', beanieSh: '#2c47b0', beanieLt: '#7fb0ff', pom: '#fff7ea',
      sky: '#5fc0f7', skyLt: '#c9efff', sun: '#ffd86b', straw: '#f7d27f', strawSh: '#d9a84a',
      pink: '#ff8fc4', pinkLt: '#ffc0e0', pinkDk: '#e85aa0', gold: '#ffd86b', goldDk: '#c98a2a',
      plank: '#8ff0d2', plankDk: '#34b79c',
    };
    function rect(g, x, y, w, h, c) { if (w <= 0 || h <= 0) return; g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
    function ellipse(g, cx, cy, rx, ry, c) {
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
        const t = (y + 0.5 - cy) / ry; if (Math.abs(t) >= 1) continue;
        const half = rx * Math.sqrt(1 - t * t);
        const x0 = Math.round(cx - half), x1 = Math.round(cx + half) - 1;
        if (x1 >= x0) rect(g, x0, y, x1 - x0 + 1, 1, c);
      }
    }
    // 1px-outlined box
    function box(g, x, y, w, h, fill, outline) {
      if (outline) rect(g, x - 1, y - 1, w + 2, h + 2, outline);
      rect(g, x, y, w, h, fill);
    }
    // 1px-outlined silhouette given as row spans [x0, x1] (inclusive)
    function shape(g, spans, y0, fill, outline, opts) {
      const o = opts || {};
      const sp = spans.map(([a, b]) => (o.mirror ? [W - b, W - a] : [a, b]));
      if (outline) {
        if (!o.noTop) rect(g, sp[0][0] - 1, y0 - 1, sp[0][1] - sp[0][0] + 3, 1, outline);
        rect(g, sp[sp.length - 1][0] - 1, y0 + sp.length, sp[sp.length - 1][1] - sp[sp.length - 1][0] + 3, 1, outline);
        for (let i = 0; i < sp.length; i++) rect(g, sp[i][0] - 1, y0 + i, sp[i][1] - sp[i][0] + 3, 1, outline);
      }
      for (let i = 0; i < sp.length; i++) rect(g, sp[i][0], y0 + i, sp[i][1] - sp[i][0] + 1, 1, fill);
    }
    // 1px-outlined free-form pixel shape: every fill pixel listed in `spans`
    // (rows of [x0, x1], null = empty row) gets an outline on all 8 sides, so
    // curved strands (the ahoge) stay cleanly outlined all the way around
    function blob(g, spans, y0, fill, outline) {
      const cells = new Set();
      for (let i = 0; i < spans.length; i++) {
        const sp = spans[i];
        if (!sp) continue;
        for (let x = sp[0]; x <= sp[1]; x++) cells.add(x + ',' + (y0 + i));
      }
      if (outline) {
        const rim = new Set();
        for (const k of cells) {
          const c = k.split(','), x = +c[0], y = +c[1];
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const k2 = (x + dx) + ',' + (y + dy);
            if (!cells.has(k2)) rim.add(k2);
          }
        }
        for (const k of rim) { const c = k.split(','); rect(g, +c[0], +c[1], 1, 1, outline); }
      }
      for (const k of cells) { const c = k.split(','); rect(g, +c[0], +c[1], 1, 1, fill); }
    }

    /* ---- pieces (art-pixel coordinates on the 38x48 grid, center x = 19) ---- */
    function drawTail(g, wag, raised) {
      const tw = raised ? -2 : (wag || 0);
      // Whale tail as one silhouette: a thick peduncle (tail stalk) rising from
      // behind her hip and curving up into the two-lobed fluke.
      const spans = [
        [33, 35], [32, 36], [32, 36], [32, 36], [31, 36],   // fluke
        [30, 35], [29, 34], [28, 33], [27, 32], [27, 31],   // peduncle down to the hip
      ];
      shape(g, spans, 32 + tw, C.tail, C.out);
      rect(g, 34, 31 + tw, 1, 3, C.out);                  // notch between the two fluke lobes
      rect(g, 33, 33 + tw, 2, 3, C.tailLt);               // light on the fluke
      rect(g, 30, 37 + tw, 2, 2, C.tailLt);               // light on the peduncle
    }
    function drawLeg(g, x, lift, swing) {
      const lx = x + (swing || 0), ty = 42 - (lift || 0);
      box(g, lx, ty, 3, 3, C.white, C.out);             // white sock
      box(g, lx - 1, ty + 3, 4, 2, C.out, C.out);       // navy shoe
    }
    // the whale tail as a centred handle while she is held up by it: the fluke
    // stays anchored at the top centre (row 0, where the cursor holds it) and
    // the peduncle is a little longer than normal (extra rows = the extra
    // canvas rows the body hangs lower into) so it is clearly visible between
    // the fluke and her feet before curving down toward her (swaying) hips;
    // her upside-down body swings side to side like a pendulum below it
    function drawTailHandle(g, sway, extra) {
      const s = sway || 0;
      const pedLen = 7 + (extra || 0);
      const spans = [
        [16, 22], [15, 23], [15, 23], [16, 22], [17, 21],   // fluke (rows 0-4), centred
      ];
      for (let i = 0; i < pedLen; i++) {                   // peduncle bending toward the body
        const k = (i + 1) / pedLen;
        const cx = 19 + Math.round(s * k * k);
        spans.push([cx - 2, cx + 2]);
      }
      shape(g, spans, 0, C.tail, C.out);
      rect(g, 19, 0, 1, 2, C.out);                    // notch between the two fluke lobes
      rect(g, 16, 1, 2, 2, C.tailLt);                 // light on the left lobe
      rect(g, 21, 1, 2, 2, C.tailLt);                 // light on the right lobe
      const lx = 19 + Math.round(s * 0.25);
      rect(g, lx - 2, 5, 2, 2, C.tailLt);             // light on the peduncle
      rect(g, 19, 8, 1, 2, C.tailLt);
    }
    function drawLegHang(g, x, lift) {
      // short dangling leg while she hangs from her ahoge
      const lx = x + (lift || 0);
      box(g, lx, 42, 3, 2, C.white, C.out);           // white sock
      box(g, lx - 1, 44, 4, 1, C.out, C.out);         // navy shoe
    }
    function sleeveColor(outfit) {
      if (outfit === 'winter') return C.coat;
      if (outfit === 'summer') return C.skin;
      if (outfit === 'magic') return C.white;
      return C.dress;
    }
    // sleeve cuff accent drawn right above the hand, per outfit
    function drawCuff(g, x, y, outfit) {
      if (outfit === 'winter') rect(g, x, y, 2, 1, C.fur);
      else if (outfit === 'summer') rect(g, x, y, 2, 1, C.sun);
      else if (outfit === 'magic') rect(g, x, y, 2, 1, C.pink);
    }
    // star wand held in her right hand (magical girl outfit only)
    function drawWand(g, hx, hy) {
      const sx = hx + 3, sy = hy - 10;
      for (let i = 0; i < 8; i++) rect(g, Math.round(hx + 1 + i * 0.32), hy - 1 - i, 1, 1, C.goldDk);
      blob(g, [[sx, sx], [sx - 1, sx + 1], [sx - 2, sx + 2], [sx - 1, sx + 1], [sx, sx]], sy - 2, C.gold, C.out);
      rect(g, sx, sy, 1, 1, C.pink);
    }
    function drawDress(g, outfit) {
      const o = outfit || 'maid';
      if (o === 'winter') {
        // cozy winter: puffy cream duffle coat with wooden toggles, fur hem, coral scarf
        shape(g, [[14, 24], [14, 24], [14, 24], [14, 24], [14, 24]], 32, C.coat, C.out);
        shape(g, [[12, 26], [11, 27], [11, 27], [10, 28], [10, 28]], 37, C.coat, C.out);
        rect(g, 19, 33, 1, 8, C.coatSh);                                              // front seam
        rect(g, 20, 34, 2, 1, C.toggle); rect(g, 20, 36, 2, 1, C.toggle); rect(g, 20, 38, 2, 1, C.toggle); rect(g, 20, 40, 2, 1, C.toggle);
        rect(g, 10, 41, 19, 1, C.fur);                                                // fluffy fur hem
        rect(g, 12, 42, 2, 1, C.fur); rect(g, 16, 42, 2, 1, C.fur); rect(g, 20, 42, 2, 1, C.fur); rect(g, 24, 42, 2, 1, C.fur);
        box(g, 16, 33, 2, 4, C.scarf, C.out);                                         // hanging scarf end
        rect(g, 16, 36, 2, 1, C.scarfLt);
        box(g, 16, 31, 7, 2, C.scarf, C.out);                                         // scarf wrapped around her neck
        return;
      }
      if (o === 'summer') {
        // summer breeze: white & sky-blue sundress with a yellow waistband and wave hem
        shape(g, [[15, 23], [15, 23], [15, 23], [15, 23], [15, 23]], 32, C.white, C.out);
        rect(g, 17, 33, 5, 1, C.sky);                                                 // sky-blue neckline
        rect(g, 19, 34, 1, 1, C.sun);                                                 // little sun button
        rect(g, 15, 36, 9, 1, C.sun);                                                 // yellow waistband
        shape(g, [[13, 25], [12, 26], [11, 27], [10, 28], [10, 28]], 37, C.skyLt, C.out);
        rect(g, 11, 39, 17, 1, C.sky);
        rect(g, 10, 40, 19, 1, C.sky);
        rect(g, 10, 41, 19, 1, C.white);                                              // white wave hem
        rect(g, 22, 38, 2, 1, C.sun);                                                 // little sun motif
        rect(g, 11, 38, 1, 2, C.hairDk); rect(g, 26, 38, 1, 2, C.hairDk);
        return;
      }
      if (o === 'magic') {
        // magical girl: pink starry dress with white bodice, gold belt, big brooch bow, ruffle hem
        shape(g, [[15, 23], [15, 23], [15, 23], [15, 23], [15, 23]], 32, C.white, C.out);
        rect(g, 16, 32, 7, 1, C.pink);                                                // pink sailor collar
        box(g, 16, 33, 3, 2, C.pink, C.out);                                          // brooch bow
        box(g, 20, 33, 3, 2, C.pink, C.out);
        rect(g, 19, 33, 1, 2, C.gold);                                                // gold star brooch
        rect(g, 15, 36, 9, 1, C.gold);                                                // gold waist band
        shape(g, [[13, 25], [12, 26], [11, 27], [10, 28], [10, 28]], 37, C.pinkLt, C.out);
        rect(g, 11, 39, 17, 1, C.pink);
        rect(g, 10, 40, 19, 1, C.gold);                                               // gold skirt trim
        rect(g, 10, 41, 19, 1, C.white);                                              // white ruffle hem
        rect(g, 18, 38, 3, 1, C.gold);                                                // star accent on the skirt
        rect(g, 11, 38, 1, 2, C.pinkDk); rect(g, 26, 38, 1, 2, C.pinkDk);
        return;
      }
      shape(g, [[15, 23], [15, 23], [15, 23], [15, 23], [15, 23]], 32, C.dress, C.out);   // bodice
      shape(g, [[13, 25], [12, 26], [11, 27], [10, 28], [10, 28]], 37, C.dress, C.out);   // skirt
      rect(g, 17, 33, 4, 4, C.apron);                    // apron bib
      rect(g, 16, 38, 7, 3, C.apron);                    // apron front
      rect(g, 11, 41, 17, 1, C.apron);                   // white hem
      rect(g, 11, 38, 1, 3, C.hairDk); rect(g, 26, 38, 1, 3, C.hairDk);  // skirt edge shade
      rect(g, 18, 33, 3, 1, C.mouth); rect(g, 19, 34, 1, 2, C.mouth);    // little pink ribbon
    }
    // Pixel mouths / blushes shared by both chibi sprites. Pixel mode always
    // uses the classic chibi eyes (blink / look-down / universal headpat eyes);
    // personality & interaction reactions only vary the mouth and blush.
    function pixelMouth(g, kind, col) {
      if (kind === 'frown') {
        // little upside-down mouth: a clearly upset / jealous face
        rect(g, 18, 28, 3, 1, col); rect(g, 17, 29, 1, 1, col); rect(g, 21, 29, 1, 1, col);
      } else if (kind === 'pout') {
        rect(g, 18, 29, 3, 1, col); rect(g, 17, 28, 1, 1, col); rect(g, 21, 28, 1, 1, col);
      } else if (kind === 'neutral') {
        rect(g, 19, 28, 2, 1, col);
      } else if (kind === 'wavy') {
        rect(g, 18, 29, 1, 1, col); rect(g, 19, 28, 2, 1, col); rect(g, 21, 29, 1, 1, col);
      } else if (kind === 'smug') {
        rect(g, 18, 28, 3, 1, col); rect(g, 21, 27, 1, 1, col);
      } else if (kind === 'grin') {
        rect(g, 17, 27, 5, 2, col); rect(g, 18, 29, 3, 1, col); rect(g, 18, 27, 1, 1, '#ffffff');
      } else if (kind === 'cat') {
        rect(g, 17, 27, 1, 1, col); rect(g, 18, 26, 3, 2, col); rect(g, 21, 27, 1, 1, col);
      } else if (kind === 'smile') {
        rect(g, 18, 28, 3, 1, col); rect(g, 17, 27, 1, 1, col); rect(g, 21, 27, 1, 1, col);
      } else if (kind === 'o') {
        rect(g, 19, 27, 2, 2, col);
      } else {
        rect(g, 18, 27, 3, 1, col);
      }
    }
    function pixelBlush(g, kind, col, lookDown) {
      if (kind === 'none') return;
      if (kind === 'max') {
        rect(g, 12, 25, 2, 2, col); rect(g, 24, 25, 2, 2, col);
      } else {
        const by = lookDown ? 26 : 25;
        rect(g, 12, by, 2, 1, col); rect(g, 24, by, 2, 1, col);
      }
    }
    function restingPixelMouth(pers) {
      return pers === 'tsundere' ? 'pout' : pers === 'kuudere' ? 'neutral' :
        pers === 'dandere' ? 'wavy' : pers === 'himedere' ? 'smug' :
        pers === 'yandere' ? 'grin' : 'open';
    }
    function restingPixelBlush(pers) {
      return pers === 'kuudere' ? 'none' : (pers === 'dandere' || pers === 'yandere') ? 'max' : 'soft';
    }
    function drawHead(g, p) {
      const o = p.outfit || 'maid';
      // whale-fin ears (behind the hair, poking out at the upper sides)
      shape(g, [[4, 7], [3, 7], [3, 6], [3, 5]], 12, C.fin, C.out);
      shape(g, [[4, 7], [3, 7], [3, 6], [3, 5]], 12, C.fin, C.out, { mirror: true });
      rect(g, 4, 14, 2, 1, C.finDk); rect(g, 32, 14, 2, 1, C.finDk);
      // side locks (long hair falling past her cheeks)
      const lock = [[4, 8], [4, 8], [4, 8], [4, 8], [4, 8], [4, 8], [4, 8], [4, 7], [4, 7], [4, 7], [5, 7], [5, 7], [5, 7], [5, 6], [5, 6], [6, 6]];
      shape(g, lock, 16, C.hair, C.out, { noTop: true });
      shape(g, lock, 16, C.hair, C.out, { noTop: true, mirror: true });
      rect(g, 5, 21, 1, 4, C.hairLt); rect(g, 32, 21, 1, 4, C.hairLt);
      // back/top hair dome
      ellipse(g, 19, 20, 12, 11, C.out);
      ellipse(g, 19, 20, 11, 10, C.hair);
      // face
      ellipse(g, 19, 23, 7.5, 7, C.skin);
      rect(g, 15, 29, 8, 1, C.skinSh);
      // glossy dashes on the crown
      rect(g, 12, 12, 4, 1, C.gloss); rect(g, 22, 11, 4, 1, C.gloss); rect(g, 13, 13, 2, 1, C.gloss);
      // bangs: three soft pointed strands over her forehead, a little longer so
      // they frame her face and balance the size of her head
      shape(g, [[13, 17], [13, 17], [13, 16], [13, 16], [13, 15], [13, 14]], 15, C.hair, C.out, { noTop: true });
      shape(g, [[18, 23], [19, 22], [19, 22], [19, 21], [19, 20], [19, 20]], 14, C.hair, C.out, { noTop: true });
      shape(g, [[21, 25], [21, 25], [22, 25], [22, 25], [23, 25], [24, 25]], 15, C.hair, C.out, { noTop: true });
      rect(g, 14, 15, 1, 4, C.hairLt); rect(g, 23, 15, 1, 4, C.hairLt);
      // eyes: always the classic big chibi eyes (blink on demand; while picked
      // up she looks down and around); personality expressions are chat-mode only
      const lookDown = !!p.lookDown && !p.blink;
      const gz = (!p.blink && p.gazeH) ? p.gazeH : 0;
      const ey = lookDown ? 21 : 20;
      const pers = p.personality || 'deredere';
      const rf = p.face || null;
      if (p.blink) {
        rect(g, 13, 22, 4, 1, C.eye); rect(g, 22, 22, 4, 1, C.eye);
      } else {
        rect(g, 13 + gz, ey, 4, 5, C.eye); rect(g, 22 + gz, ey, 4, 5, C.eye);
        rect(g, 13 + gz, ey, 2, 1, '#ffffff'); rect(g, 22 + gz, ey, 2, 1, '#ffffff');
        rect(g, 14 + gz, ey + 2, 2, 2, C.eyeSh); rect(g, 23 + gz, ey + 2, 2, 2, C.eyeSh);
      }
      // blush + mouth (resting personality or a temporary interaction reaction)
      const blushKind = lookDown ? 'soft' : ((rf && rf.blush) || restingPixelBlush(pers));
      pixelBlush(g, blushKind, C.blush, lookDown);
      const mouthKind = (rf && rf.mouth && !lookDown) ? rf.mouth : (lookDown ? 'open' : restingPixelMouth(pers));
      if (p.nom) {
        // munching on plankton: mouth opens and closes in a happy chew
        if (p.nom % 2 === 0) { rect(g, 18, 26, 3, 3, C.mouth); rect(g, 19, 28, 1, 1, C.skinSh); }
        else { rect(g, 18, 27, 3, 2, C.mouth); }
      } else if (p.talk) { rect(g, 18, 27, 3, 2, C.mouth); }
      else { pixelMouth(g, mouthKind, C.mouth); }
      // ahoge: the loose strand — starts at the centre of the top of her head
      // and curls up and outwards, tip pointing away from her head. The winter
      // beanie and the summer sun hat cover it completely, so it only shows
      // with the classic maid and magical girl outfits.
      if (!p.hideAhoge && (o === 'maid' || o === 'magic')) {
        blob(g, [[22, 23], [20, 23], [19, 21], [18, 20]], 1, C.hair, C.out);
        rect(g, 21, 2, 2, 1, C.hairLt);   // gloss on the curl
      }
      // headwear per outfit
      if (o === 'winter') {
        // cozy winter: big blue knit beanie with a thick cream folded brim and a pompom
        blob(g, [
          [17, 21], [15, 23], [13, 25], [12, 26], [11, 27], [10, 28], [9, 29],
          [8, 30], [7, 31], [6, 32], [5, 33], [4, 34], [4, 34], [4, 34], [4, 34],
        ], 1, C.beanie, C.out);
        // knit ribs on the dome
        rect(g, 13, 5, 1, 6, C.beanieSh); rect(g, 19, 3, 1, 9, C.beanieSh); rect(g, 25, 5, 1, 6, C.beanieSh);
        rect(g, 9, 8, 1, 4, C.beanieSh); rect(g, 29, 8, 1, 4, C.beanieSh);
        rect(g, 15, 4, 1, 6, C.beanieLt); rect(g, 23, 4, 1, 6, C.beanieLt);
        // thick cream folded brim
        rect(g, 4, 13, 31, 3, C.fur);
        rect(g, 4, 15, 31, 1, C.furSh);
        for (let x = 7; x <= 31; x += 4) rect(g, x, 13, 1, 2, C.furSh);
        // sparkly little pompom on top
        blob(g, [[19, 19], [17, 21], [16, 22], [16, 22], [17, 21], [19, 19]], 0, C.pom, C.out);
        rect(g, 17, 1, 2, 1, C.white);
        rect(g, 19, 1, 1, 1, C.furSh);
      } else if (o === 'summer') {
        // summer breeze: tall straw sun hat with a wide brim and a sky-blue ribbon
        blob(g, [
          [16, 22], [14, 24], [13, 25], [12, 26], [11, 27], [11, 27],
          [10, 28], [10, 28], [10, 28], [10, 28],
        ], 3, C.straw, C.out);
        // ribbon band + bow on the left
        rect(g, 10, 10, 19, 2, C.sky);
        rect(g, 10, 10, 19, 1, '#8fdcff');
        box(g, 5, 8, 4, 3, C.sky, C.out);
        box(g, 9, 9, 2, 2, C.sun, C.out);
        box(g, 5, 11, 2, 2, C.sky, C.out);
        // wide brim
        blob(g, [[6, 32], [3, 35], [2, 36], [2, 36], [5, 33]], 12, C.straw, C.out);
        rect(g, 4, 15, 31, 1, C.strawSh);
        rect(g, 7, 13, 3, 1, '#ffeeb5'); rect(g, 29, 13, 3, 1, '#ffeeb5');
        rect(g, 15, 4, 2, 4, '#ffeeb5'); rect(g, 22, 5, 2, 3, '#ffeeb5');
      } else if (o === 'magic') {
        // magical girl: golden tiara with a pink star gem and little cyan gems
        for (let x = 8; x <= 30; x++) {
          const t = (x + 0.5 - 19) / 11.6;
          if (Math.abs(t) > 0.92) continue;
          const yH = Math.ceil(20 - 10 * Math.sqrt(1 - t * t) - 0.05);
          rect(g, x, yH - 3, 1, 1, C.out);
          rect(g, x, yH - 2, 1, 1, C.gold);
          rect(g, x, yH - 1, 1, 1, C.out);
        }
        // five-pointed little star sitting on the band (covers the ahoge base)
        blob(g, [[18, 20], [16, 22], [15, 23], [16, 22], [17, 21], [17, 21]], 2, C.gold, C.out);
        rect(g, 18, 4, 3, 2, C.pink);
        rect(g, 18, 4, 1, 1, '#ffe6f2');
        rect(g, 11, 10, 2, 1, C.sky); rect(g, 26, 10, 2, 1, C.sky);
      } else {
        // classic maid: white lace band resting on top of the crown, scallops
        // forming the very top of the silhouette (only the ahoge reaches above it)
        for (let x = 9; x <= 29; x++) {
          const t = (x + 0.5 - 19) / 11.6;
          if (Math.abs(t) > 0.9) continue;
          const yH = Math.ceil(20 - 10 * Math.sqrt(1 - t * t) - 0.05);  // first hair row of the dome at this column
          rect(g, x, yH - 5, 1, 1, C.out);                              // band top outline
          rect(g, x, yH - 4, 1, 3, C.white);                            // white band (3px)
          rect(g, x, yH - 2, 1, 1, C.whiteSh);                          // soft shade at the band's base
          rect(g, x, yH - 1, 1, 1, C.out);                              // band bottom outline (against the hair)
        }
        for (const sx of [11, 15, 23, 27]) {   // the centre scallop makes way for the ahoge
          const t = (sx + 0.5 - 19) / 11.6;
          const yH = Math.ceil(20 - 10 * Math.sqrt(1 - t * t) - 0.05);
          const by = yH - 7;                                            // scallop top outline row
          rect(g, sx - 1, by, 3, 1, C.out);
          rect(g, sx - 2, by + 1, 1, 2, C.out); rect(g, sx + 2, by + 1, 1, 2, C.out);
          rect(g, sx - 1, by + 1, 3, 2, C.white);
          rect(g, sx - 1, by + 1, 1, 1, C.whiteSh);
        }
      }
      // side bow on her hair (viewer's right): two little wings + a knot
      const wingL = [[29, 30], [28, 30], [27, 30], [28, 30], [29, 30]];
      const wingR = wingL.map(([a, b]) => [61 - b, 61 - a]);
      shape(g, wingL, 16, C.bow, C.out);
      shape(g, wingR, 16, C.bow, C.out);
      box(g, 30, 17, 2, 3, C.bowDk, C.out);
    }

    // tiny 4x4 "z" pixel glyph (with outline) drifting up beside her head while she naps
    function zGlyph(g, x, y, fill, outline) {
      blob(g, [[x, x + 3], [x + 2, x + 3], [x + 1, x + 2], [x, x + 3]], y, fill, outline);
    }
    function drawZzz(g, phase) {
      zGlyph(g, 28, 5, phase === 2 ? C.eyeSh : C.white, C.out);
      if (phase >= 1) zGlyph(g, 32, 0, C.white, C.out);
    }

    // tiny teal plankton specks drifting toward her mouth while she munches
    function drawPlanktonBits(g, phase) {
      const bits = [[29, 19], [32, 24], [27, 29], [6, 19], [3, 24], [8, 29]];
      for (let i = 0; i < bits.length; i++) {
        const side = bits[i][0] > 19 ? -1 : 1;
        const x = bits[i][0] + side * (((phase + i) % 4));
        const y = bits[i][1] + (((phase + i * 2) % 3) - 1);
        rect(g, x, y, 1, 1, C.plankDk);
        rect(g, x + side, y, 1, 1, C.plank);
      }
    }

    // stretched ahoge used while she dangles from it: the curled tip stays
    // anchored at the top (row 0) under the cursor while her body swings below
    function drawAhogeHang(g, sway) {
      const s = sway || 0;
      const m = s === 0 ? 0 : (s > 0 ? 1 : -1);
      const spans = [
        [21, 23], [20, 23], [20, 22],
        [19 + m, 21 + m], [19 + m, 21 + m],
        [19 + s, 20 + s], [19 + s, 20 + s],
        [18 + s, 20 + s],
      ];
      blob(g, spans, 0, C.hair, C.out);
      rect(g, 21, 1, 1, 3, C.hairLt);   // gloss along the strand
    }

    /* ---- Claude pixel sprite: sunset-orange hair, amber eyes, cream & orange
       dress, black ribbon with orange asterisk flower, hugging her orange book.
       No whale tail, fin ears or ahoge — she is picked up normally. ---- */
    const CL = {
      out: '#4a2c24', hair: '#f18a3c', hairDk: '#d5662a', hairLt: '#ffb36b', gloss: '#ffe0bb',
      white: '#fffaf0', whiteSh: '#ead5bb', cream: '#fff8ec', trim: '#f28a3c', trimLt: '#ffc07a',
      skin: '#fff0e4', skinSh: '#f3c8ae', blush: '#ff9db3',
      eye: '#6b2e12', eyeMid: '#e07a22', eyeSh: '#ffcb68', mouth: '#d95b63',
      ribbon: '#2f2a2c', gold: '#ffd86b', goldDk: '#8f4518',
      book: '#e2702c', bookLt: '#f8a35b', bookDk: '#a84618', pageLine: '#d9b48e',
      shadow: 'rgba(70, 35, 18, 0.26)',
    };
    function claudeLeg(g, x, lift) {
      const lx = x, ty = 42 - (lift || 0);
      box(g, lx, ty, 3, 3, CL.white, CL.out);            // cream stocking
      box(g, lx - 1, ty + 3, 4, 2, CL.ribbon, CL.out);   // dark brown shoe
    }
    function claudeDress(g) {
      shape(g, [[15, 23], [15, 23], [15, 23], [15, 23], [15, 23]], 32, CL.cream, CL.out);  // bodice
      shape(g, [[13, 25], [12, 26], [11, 27], [10, 28], [10, 28]], 37, CL.white, CL.out);  // long skirt
      rect(g, 11, 39, 17, 1, CL.trim);                    // orange hem ribbon
      rect(g, 10, 41, 19, 1, CL.white);                   // white ruffled hem
      rect(g, 11, 40, 1, 1, CL.whiteSh); rect(g, 26, 40, 1, 1, CL.whiteSh);
      rect(g, 15, 33, 9, 1, CL.trim);                     // orange neckline trim
      rect(g, 17, 34, 5, 1, CL.trim);                     // little corset lacing cross
      rect(g, 18, 35, 3, 1, CL.trim);
      rect(g, 15, 36, 9, 1, CL.trim);                     // orange waist sash
      box(g, 17, 30, 2, 2, CL.ribbon, CL.out);            // black collar bow
      box(g, 20, 30, 2, 2, CL.ribbon, CL.out);
      rect(g, 19, 31, 1, 1, CL.trim);                     // orange brooch
    }
    function claudeBook(g, book) {
      const B = book || CL;
      box(g, 14, 33, 10, 6, B.book, CL.out);              // cover
      rect(g, 15, 34, 8, 4, B.bookLt);
      rect(g, 15, 34, 1, 4, B.bookDk);                    // spine
      rect(g, 23, 34, 1, 4, CL.trimLt);                   // page edge
      rect(g, 18, 35, 2, 2, CL.gold);                     // little asterisk emblem
      rect(g, 19, 36, 1, 1, B.bookDk);
      rect(g, 19, 32, 2, 2, CL.cream);                    // cream ribbon bookmark
    }
    // open book spread across her lap while she sits and reads: cover tinted to
    // whichever book she pulled off her bookshelf, two cream pages with text
    // lines, and a little page that lifts and turns from the right page to the
    // left every couple of seconds
    function claudeOpenBook(g, readT, book) {
      const B = book || CL;
      const t = readT || 0;
      const cyc = t % 2400;
      const flip = cyc < 520 ? Math.floor(cyc / 130) : -1;   // 0..3 during a page turn
      blob(g, [
        [13, 25],
        [11, 27],
        [10, 28],
        [9, 29], [9, 29], [9, 29], [9, 29], [9, 29], [9, 29], [9, 29],
        [10, 28],
        [12, 26],
      ], 32, B.book, CL.out);
      // cream pages curling up to the spine, with a cream strip peeking at the top
      rect(g, 11, 34, 8, 8, CL.white);
      rect(g, 20, 34, 8, 8, CL.white);
      rect(g, 12, 33, 7, 1, CL.white);
      rect(g, 20, 33, 7, 1, CL.white);
      rect(g, 12, 33, 3, 1, CL.whiteSh);
      rect(g, 23, 33, 3, 1, CL.whiteSh);
      rect(g, 19, 33, 1, 9, B.bookDk);                    // spine crease
      rect(g, 18, 34, 1, 8, CL.whiteSh);                   // page curl near the spine
      rect(g, 20, 34, 1, 8, CL.whiteSh);
      // tiny text lines on the pages
      rect(g, 12, 36, 5, 1, B.pageLine); rect(g, 12, 38, 4, 1, B.pageLine); rect(g, 12, 40, 5, 1, B.pageLine);
      rect(g, 21, 36, 5, 1, B.pageLine); rect(g, 21, 38, 5, 1, B.pageLine); rect(g, 21, 40, 4, 1, B.pageLine);
      // little cover corners
      rect(g, 10, 34, 1, 2, B.bookDk); rect(g, 28, 34, 1, 2, B.bookDk);
      // turning page fluttering across the open spread from right to left
      if (flip === 0) blob(g, [[24, 27], [23, 26], [23, 25]], 33, CL.white, CL.out);
      else if (flip === 1) blob(g, [[20, 24], [20, 24], [20, 23], [19, 22]], 32, CL.white, CL.out);
      else if (flip === 2) blob(g, [[15, 20], [16, 21], [17, 21], [18, 22]], 34, CL.white, CL.out);
      else if (flip === 3) blob(g, [[12, 17], [12, 16], [13, 15]], 35, CL.white, CL.out);
    }
    function pixelHeart(g, x, y, c) {
      rect(g, x, y, 2, 1, c); rect(g, x + 3, y, 2, 1, c);
      rect(g, x, y + 1, 5, 1, c);
      rect(g, x + 1, y + 2, 3, 1, c);
      rect(g, x + 2, y + 3, 1, 1, c);
    }
    // ---- startup greeting animation (v1.17.0): both arms up in a happy double
    // hop, then a big wave, with twinkling sparkles and floating hearts around her
    function greetHopAt(t) {
      if (typeof t !== 'number' || t < 0) return 0;
      if (t >= 110 && t < 1070) {
        const seq = [-1, -2, -3, -2, -1];
        return seq[Math.min(4, Math.floor((t - 110) / 192))];
      }
      if (t >= 1500 && t < 1820) return t < 1660 ? -1 : 0;
      return 0;
    }
    function pixelSparkle(g, x, y, c, big) {
      rect(g, x, y, 1, 1, c);
      rect(g, x - 1, y, 1, 1, c); rect(g, x + 1, y, 1, 1, c);
      rect(g, x, y - 1, 1, 1, c); rect(g, x, y + 1, 1, 1, c);
      if (big) {
        rect(g, x - 2, y, 1, 1, c); rect(g, x + 2, y, 1, 1, c);
        rect(g, x, y - 2, 1, 1, c); rect(g, x, y + 2, 1, 1, c);
      }
    }
    function drawGreetOverlay(g, t, accent, soft) {
      if (typeof t !== 'number' || t < 0 || t > 3400) return;
      const stars = [
        [5, 15, 0, 1], [32, 10, 180, 0], [8, 6, 360, 0], [31, 22, 520, 1],
        [4, 25, 720, 0], [34, 5, 900, 0], [25, 4, 1120, 1], [35, 29, 1380, 0],
      ];
      for (const s of stars) {
        const age = t - s[2];
        if (age < 0 || age > 1500) continue;
        const phase = age % 750;
        if (phase > 620) continue;
        pixelSparkle(g, s[0], s[1], (Math.floor(age / 750) % 2 === 0) ? soft : accent, phase < 250 && s[3] === 1);
      }
      if (t >= 420 && t < 3300) {
        const u = (t - 420) / 2880;
        const y1 = Math.max(2, Math.round(21 - u * 14));
        const y2 = Math.max(1, Math.round(23 - ((u + 0.35) % 1) * 15));
        pixelHeart(g, 2, y1, soft);
        pixelHeart(g, 31, y2, accent === '#ffd86b' ? '#ff9db3' : accent);
      }
      if ((t >= 140 && t < 620) || (t >= 1280 && t < 1760)) {
        const k = Math.floor(t / 140) % 2;
        rect(g, 5 - k, 29, 1, 1, accent); rect(g, 4 - k, 31, 1, 2, accent);
        rect(g, 32 + k, 29, 1, 1, accent); rect(g, 33 + k, 31, 1, 2, accent);
      }
    }
    // pixel cursor arrow that slides down to the taskbar, taps it and pops a
    // little click burst — used while she is being mischievous for attention
    function drawMischiefOverlay(g, t, outline, accent) {
      if (typeof t !== 'number' || t < 0 || t > 1950) return;
      const cx = 32;
      let y0 = 40;
      if (t < 420) y0 = Math.round(28 + (t / 420) * 12);
      else if (t < 900) y0 = t < 520 ? 40 + Math.round((t - 420) / 100) : 41;
      else if (t < 1400) y0 = Math.round(41 - ((t - 900) / 500) * 7);
      if (t < 1400) {
        blob(g, [[cx - 1, cx], [cx - 1, cx], [cx - 3, cx + 2], [cx - 2, cx + 1], [cx - 1, cx]], y0, '#ffffff', outline);
        rect(g, cx - 1, y0 + 1, 1, 1, accent);
      }
      // click burst right on the bottom edge (the taskbar under her feet)
      if (t >= 500 && t < 1050) {
        const k = (t - 500) / 550;
        const r = 2 + Math.round(k * 5);
        const bx = cx, by = 45;
        const pts = [
          [bx - r, by], [bx + r, by],
          [bx - Math.round(r * 0.7), by - Math.round(r * 0.55)],
          [bx + Math.round(r * 0.7), by - Math.round(r * 0.55)],
          [bx, by - Math.max(2, Math.round(r * 0.8))],
        ];
        for (let i = 0; i < pts.length; i++) {
          if (k > 0.78 && i % 2 === 1) continue;
          const px = Math.round(pts[i][0]), py = Math.round(pts[i][1]);
          if (px >= 0 && px < W && py >= 0 && py < H) rect(g, px, py, 1, 1, i < 2 ? '#ffffff' : accent);
        }
        if (t < 760) {
          rect(g, cx - 5, 44, 1, 1, accent); rect(g, cx + 4, 44, 1, 1, accent);
          rect(g, cx, 38, 1, 1, '#ffffff');
        }
      }
    }
    /* ---- spawnable pixel props (v1.15.0) ---- */
    // Claude's little wooden bookshelf (9x25 art px, bottom-left of her scene)
    // with two coloured spines per shelf and a tiny golden star on top.
    function drawClaudeShelf(g) {
      const wood = '#b97748', woodDk = '#8a522e', woodLt = '#ddb07c';
      box(g, 2, 21, 8, 25, wood, CL.out);                 // frame: outline x1..10, y20..46
      rect(g, 3, 22, 6, 23, woodDk);                      // dark back panel
      rect(g, 2, 21, 8, 2, woodLt);                       // top cornice
      rect(g, 2, 29, 8, 2, woodLt);                       // shelf boards
      rect(g, 2, 36, 8, 2, woodLt);
      rect(g, 2, 43, 8, 2, woodLt);
      rect(g, 2, 23, 1, 20, '#cf9460');                   // lit left stile
      rect(g, 9, 23, 1, 20, '#8f5a34');                   // shaded right stile
      const cols = ['#e2702c', '#3f6f9e', '#4f8a5b', '#8a5aa8', '#c49a3a', '#b04a4a', '#3f7f8a', '#d07a9a', '#5d6b8a', '#7a8f4a'];
      const spine = (x, yTop, yBot, ci) => {
        rect(g, x, yTop, 2, yBot - yTop + 1, cols[ci % cols.length]);
        rect(g, x, yTop, 2, 1, '#fff4d8');
        rect(g, x, yTop + 2, 2, 1, 'rgba(255,255,255,0.38)');
        rect(g, x, yBot, 2, 1, '#5b3520');
      };
      spine(3, 23, 28, 0); spine(5, 22, 28, 1); spine(7, 24, 28, 2);
      spine(3, 31, 35, 3); spine(5, 32, 35, 4); spine(7, 31, 35, 5);
      spine(3, 38, 42, 6); spine(5, 38, 42, 7); spine(7, 39, 42, 8);
      // tiny golden star resting on top
      rect(g, 5, 18, 2, 1, CL.gold); rect(g, 4, 19, 4, 1, CL.gold); rect(g, 5, 20, 2, 1, CL.gold);
    }
    function drawTinyBook(g, x, y, book) {
      const B = book || CL;
      box(g, x, y, 3, 5, B.book, CL.out);
      rect(g, x, y, 1, 5, B.bookLt);
      rect(g, x + 2, y + 1, 1, 3, CL.white);
      rect(g, x + 1, y + 2, 1, 1, CL.gold);
    }
    // her left arm reaching up to the top shelf, tugging the new book out and
    // hugging it in (t = ms into the 1.9 s pull)
    function drawShelfPull(g, t, book) {
      if (typeof t !== 'number' || t < 0) return;
      const B = book || CL;
      if (t < 430) {
        const u = t / 430;
        const hx = Math.round(11 - 4 * u), hy = Math.round(35 - 7 * u);
        box(g, 11 - Math.round(2 * u), 33 - Math.round(2 * u), 2, 2, CL.cream, CL.out);
        box(g, hx, hy, 3, 3, CL.skin, CL.out);
        rect(g, hx, hy + 1, 3, 1, CL.cream);              // cuff
      } else if (t < 1050) {
        const u = (t - 430) / 620;
        box(g, 8, 30, 2, 2, CL.cream, CL.out);
        box(g, 6, 27, 3, 3, CL.skin, CL.out);
        rect(g, 6, 28, 3, 1, CL.cream);
        const bx = Math.round(5 + u * 6), by = Math.round(24 + u * 5);
        drawTinyBook(g, bx, by, B);
        if (u > 0.68) {
          rect(g, bx - 2, by, 1, 1, CL.gold); rect(g, bx + 5, by + 2, 1, 1, CL.gold);
          rect(g, bx + 1, by - 2, 1, 1, CL.trimLt);
        }
      } else {
        const u = Math.min(1, (t - 1050) / 700);
        const bx = Math.round(10 + u * 3), by = Math.round(29 + u * 3);
        box(g, Math.round(8 + u * 3), Math.round(30 + u * 2), 2, 2, CL.cream, CL.out);
        if (u < 0.82) drawTinyBook(g, bx, by, B);
        if (u > 0.25) pixelHeart(g, 7, Math.round(20 - u * 3), CL.blush);
      }
    }

    function claudeHead(g, p) {
      const pat = !!p.headPat;
      // long wavy side locks framing her face
      const lock = [
        [4, 8], [4, 8], [4, 8], [4, 8], [4, 8], [4, 8], [4, 8],
        [4, 7], [4, 7], [4, 7], [4, 7], [5, 7], [5, 7], [5, 7],
        [5, 7], [5, 6], [5, 6], [4, 6], [4, 6], [4, 5], [5, 5],
      ];
      shape(g, lock, 16, CL.hair, CL.out, { noTop: true });
      shape(g, lock, 16, CL.hair, CL.out, { noTop: true, mirror: true });
      rect(g, 5, 21, 1, 5, CL.hairLt); rect(g, 32, 21, 1, 5, CL.hairLt);
      rect(g, 5, 33, 1, 2, CL.hairLt); rect(g, 32, 33, 1, 2, CL.hairLt);
      // crown / top hair dome
      ellipse(g, 19, 20, 12, 11, CL.out);
      ellipse(g, 19, 20, 11, 10, CL.hair);
      // face
      ellipse(g, 19, 23, 7.5, 7, CL.skin);
      rect(g, 15, 29, 8, 1, CL.skinSh);
      // glossy dashes on the crown
      rect(g, 12, 12, 4, 1, CL.gloss); rect(g, 22, 11, 4, 1, CL.gloss); rect(g, 13, 13, 2, 1, CL.gloss);
      // center-parted curtain bangs: two soft wings leaving a little V of forehead
      const bang = [[14, 18], [13, 18], [13, 17], [13, 17], [13, 17], [13, 16], [13, 15], [13, 14]];
      shape(g, bang, 14, CL.hair, CL.out, { noTop: true });
      shape(g, bang, 14, CL.hair, CL.out, { noTop: true, mirror: true });
      rect(g, 14, 15, 1, 3, CL.hairLt); rect(g, 23, 15, 1, 3, CL.hairLt);
      // amber eyes: always the classic big chibi eyes (happy closed while
      // leaning into a headpat; blink / look down & around while picked up).
      // Personality expressions are chat-mode only.
      const lookDown = (!!p.lookDown || !!p.read) && !p.blink;
      const gz = (!p.blink && p.gazeH) ? p.gazeH : 0;
      const ey = lookDown ? 21 : 20;
      const pers = p.personality || 'deredere';
      const rf = p.face || null;
      if (pat) {
        // happy closed eyes while she leans into a headpat
        rect(g, 13, 22, 1, 1, CL.out); rect(g, 14, 21, 2, 1, CL.out); rect(g, 16, 22, 1, 1, CL.out);
        rect(g, 22, 22, 1, 1, CL.out); rect(g, 23, 21, 2, 1, CL.out); rect(g, 25, 22, 1, 1, CL.out);
      } else if (p.blink) {
        rect(g, 13, 22, 4, 1, CL.out); rect(g, 22, 22, 4, 1, CL.out);
      } else {
        rect(g, 13 + gz, ey, 4, 5, CL.eye); rect(g, 22 + gz, ey, 4, 5, CL.eye);
        rect(g, 14 + gz, ey + 1, 2, 1, CL.eyeMid); rect(g, 23 + gz, ey + 1, 2, 1, CL.eyeMid);
        rect(g, 14 + gz, ey + 2, 2, 2, CL.eyeSh); rect(g, 23 + gz, ey + 2, 2, 2, CL.eyeSh);
        rect(g, 13 + gz, ey, 2, 1, '#ffffff'); rect(g, 22 + gz, ey, 2, 1, '#ffffff');
      }
      // blush + mouth (resting personality or a temporary interaction reaction)
      const blushKind = (rf && rf.blush) ? rf.blush : (pat ? 'max' : lookDown ? 'soft' : restingPixelBlush(pers));
      pixelBlush(g, blushKind, CL.blush, lookDown);
      if (p.nom) {
        if (p.nom % 2 === 0) { rect(g, 18, 26, 3, 3, CL.mouth); rect(g, 19, 28, 1, 1, CL.skinSh); }
        else { rect(g, 18, 27, 3, 2, CL.mouth); }
      } else if (pat) {
        pixelMouth(g, (rf && rf.mouth && !lookDown) ? rf.mouth : 'cat', CL.mouth);
      } else if (p.talk) { rect(g, 18, 27, 3, 2, CL.mouth); }
      else { pixelMouth(g, (rf && rf.mouth && !lookDown) ? rf.mouth : (lookDown ? 'open' : restingPixelMouth(pers)), CL.mouth); }
      // hair ornament on the viewer's right: orange asterisk flower, black
      // ribbon tails and a golden bead
      rect(g, 28, 10, 3, 5, CL.trim);
      rect(g, 26, 12, 7, 1, CL.trim);
      rect(g, 27, 11, 1, 1, CL.trimLt); rect(g, 31, 11, 1, 1, CL.trimLt);
      rect(g, 29, 12, 1, 1, CL.gold);
      rect(g, 27, 12, 1, 1, CL.goldDk); rect(g, 31, 12, 1, 1, CL.goldDk);
      box(g, 29, 15, 3, 2, CL.ribbon, CL.out);
      rect(g, 28, 15, 1, 2, CL.ribbon); rect(g, 33, 15, 1, 2, CL.ribbon);
      rect(g, 31, 17, 2, 6, CL.ribbon);
      rect(g, 31, 22, 2, 1, CL.gold);
      rect(g, 33, 17, 1, 5, CL.ribbon);
    }
    function drawClaude(g, p) {
      const held = !!p.held, fall = !!p.fall;
      const up = held || fall;
      const sleepy = !!p.sleep && !up;
      const reading = !!p.read && !up && !sleepy;
      const annoyT = (typeof p.annoy === 'number' && p.annoy >= 0) ? p.annoy : -1;
      const greetT = (typeof p.greetT === 'number' && p.greetT >= 0) ? p.greetT : -1;
      const hop = ((annoyT >= 500 && annoyT < 720) ? -1 : 0) + greetHopAt(greetT);
      const book = p.book || CL;
      const shelf = !!p.shelf;
      // p.shelf is true only while she is standing at / pulling from her
      // bookshelf (the shelf itself is a separate world-anchored overlay window)
      const tx = shelf ? 2 : 0;   // make room for her bookshelf on the left
      const bob = up ? 0 : (p.bob ? 1 : 0);
      const step = p.step || 0;
      const walking = !!p.walk && !sleepy && !reading;
      const liftL = walking && step === 1 ? 1 : 0;
      const liftR = walking && step === 3 ? 1 : 0;
      g.clearRect(0, 0, W, g.canvas.height);
      g.save();
      if (p.flip) { g.translate(W + tx, 0); g.scale(-1, 1); }
      else if (tx) g.translate(tx, 0);
      // ground shadow stays anchored while the sprite leans; wider while she
      // sits down with her open book spread across her lap
      ellipse(g, 19, 46.6, reading ? 11 : ((walking || sleepy) ? 9 : 8), 1.3, CL.shadow);
      // During a headpat her whole body (back hair, dress, arms, book, neck and
      // head) leans toward the cursor together, so the neck stays natural.
      const patting = !!p.headPat && !up && !sleepy;
      const lx = patting ? Math.round(p.headLeanX || 0) : 0;
      const ly = patting ? Math.min(0, Math.round(p.headLeanY || 0)) : 0;
      g.save();
      if (patting) g.translate(lx, ly);
      // long wavy back hair flowing behind her body
      const lh = [[3, 6], [3, 6], [3, 6], [2, 6], [2, 6], [2, 5], [2, 5], [2, 5], [2, 4], [3, 4], [3, 4], [2, 3]];
      shape(g, lh, 26, CL.hairDk, CL.out, { noTop: true });
      shape(g, lh, 26, CL.hairDk, CL.out, { noTop: true, mirror: true });
      rect(g, 3, 30, 1, 5, CL.hair); rect(g, 34, 30, 1, 5, CL.hair);
      g.save();
      g.translate(0, (up ? -1 : bob) + (sleepy ? 4 : (reading ? 3 : 0)) + hop);
      if (!sleepy && !reading) {
        claudeLeg(g, 14, liftL);
        claudeLeg(g, 22, liftR);
      }
      claudeDress(g);
      if (reading) {
        // sitting down with her open book across her lap, arms at its edges
        claudeOpenBook(g, p.readT || 0, book);
        box(g, 5, 34, 3, 4, CL.cream, CL.out);            // left puffed sleeve
        box(g, 30, 34, 3, 4, CL.cream, CL.out);           // right puffed sleeve
        rect(g, 6, 35, 2, 1, CL.trim); rect(g, 30, 35, 2, 1, CL.trim);
        box(g, 6, 38, 2, 2, CL.skin, CL.out);             // left hand on the page edge
        box(g, 30, 38, 2, 2, CL.skin, CL.out);            // right hand on the page edge
      } else if (p.armUp === 'both') {
        // lifted: both arms up, book tucked away
        box(g, 11, 29, 2, 6, CL.cream, CL.out);
        box(g, 25, 29, 2, 6, CL.cream, CL.out);
        box(g, 10, 24, 3, 4, CL.skin, CL.out);
        box(g, 25, 24, 3, 4, CL.skin, CL.out);
        rect(g, 11, 30, 2, 1, CL.trim); rect(g, 25, 30, 2, 1, CL.trim);
      } else {
        claudeBook(g, book);
        // left arm hugging the book
        box(g, 10, 33, 3, 4, CL.cream, CL.out);
        box(g, 12, 36, 3, 3, CL.skin, CL.out);
        rect(g, 10, 34, 3, 1, CL.trim);
        if (p.armUp === 'wave') {
          // right arm raised in a little wave
          box(g, 24, 32, 2, 4, CL.cream, CL.out);
          box(g, 25 + (p.waveOff || 0), 27, 3, 4, CL.skin, CL.out);
          rect(g, 24, 33, 2, 1, CL.trim);
        } else {
          box(g, 25, 33, 3, 4, CL.cream, CL.out);
          box(g, 23, 36, 3, 3, CL.skin, CL.out);
          rect(g, 25, 34, 3, 1, CL.trim);
        }
      }
      // neck + head (drawn last so the head sits on the shoulders). The whole
      // body is already translated by the headpat lean above, so the neck and
      // head stay naturally connected.
      rect(g, 18, 29, 2, 3, CL.skinSh);
      claudeHead(g, p);
      g.restore();   // body bob / sleep / held offset
      g.restore();   // headpat body lean
      if (patting) {
        const t = p.headPatT || 0;
        const bobL = Math.floor((t % 750) / 250);
        const bobR = Math.floor(((t + 320) % 750) / 250);
        pixelHeart(g, 5, 11 - bobL, CL.blush);
        pixelHeart(g, 28, 7 - bobR, CL.blush);
      }
      if (sleepy) {
        const zc = (p.zz || 0) === 2 ? CL.gold : CL.white;
        zGlyph(g, 28, 5, zc, CL.out);
        if ((p.zz || 0) >= 1) zGlyph(g, 32, 0, CL.white, CL.out);
      }
      if (p.nom) drawPlanktonBits(g, p.nom);
      g.restore();   // body placement / flip / bookshelf shift
      if (shelf) drawClaudeShelf(g);
      if (typeof p.pull === 'number' && p.pull >= 0) drawShelfPull(g, p.pull, book);
      if (annoyT >= 0) drawMischiefOverlay(g, annoyT, CL.out, CL.gold);
      if (greetT >= 0) drawGreetOverlay(g, greetT, CL.gold, CL.blush);
    }

    /* ---- Gemini pixel sprite: short messy silver-white bob with pale-blue tips,
       a little ahoge, big blue eyes behind thin black round glasses, a blue
       4-point star clip, a white collared shirt with a navy ribbon tie, and a
       blue overall dress with white stripes, a white ruffled hem and a tiny
       multicoloured "G" patch. No tail, fin ears or grabbable ahoge. ---- */
    const GM = {
      out: '#2b3550', hair: '#f1f5fc', hairDk: '#c7d5ea', hairLt: '#ffffff', tip: '#8fc0ee', gloss: '#ffffff',
      white: '#fdfeff', whiteSh: '#d3deee', blue: '#4a7bd0', blueDk: '#2f4f93', blueLt: '#7fa4e0',
      skin: '#ffe9dc', skinSh: '#f3c8ae', blush: '#ff8fa8',
      eye: '#1f3c96', eyeMid: '#3f86f2', eyeSh: '#a8ecff', mouth: '#e2566f',
      tie: '#2b4a8c', tieLt: '#5a82c8', gold: '#ffd86b', star: '#4a86f7', starLt: '#a9d4ff', starDk: '#1f3f9e',
      glass: '#2a2f45',
      gRed: '#ea4335', gYellow: '#fbbc05', gGreen: '#34a853', gBlue: '#4285f4',
      shadow: 'rgba(40, 55, 95, 0.26)',
    };
    function geminiLeg(g, x, lift) {
      const lx = x, ty = 42 - (lift || 0);
      box(g, lx, ty, 3, 3, GM.white, GM.out);       // white sock
      box(g, lx - 1, ty + 3, 4, 2, GM.blueDk, GM.out); // navy shoe
    }
    function geminiDress(g) {
      // white collared shirt torso
      box(g, 14, 29, 10, 5, GM.white, GM.out);
      rect(g, 17, 29, 4, 1, GM.white);                // collar opening
      // blue overall dress skirt with white stripes and a white ruffled hem
      shape(g, [[13, 24], [12, 25], [11, 26], [10, 27], [10, 27], [10, 27]], 36, GM.blue, GM.out);
      rect(g, 11, 39, 16, 1, GM.white);               // white stripe near the hem
      rect(g, 11, 41, 16, 1, GM.white);               // ruffled white hem
      rect(g, 11, 40, 1, 1, GM.whiteSh); rect(g, 26, 40, 1, 1, GM.whiteSh);
      rect(g, 18, 37, 2, 5, GM.blueDk);               // skirt fold
      rect(g, 12, 37, 2, 1, GM.blueLt); rect(g, 24, 37, 2, 1, GM.blueLt);
      // blue pinafore bib and shoulder straps
      box(g, 15, 31, 8, 5, GM.blue, GM.out);
      rect(g, 16, 32, 4, 1, GM.blueLt);
      rect(g, 15, 29, 1, 2, GM.blueDk); rect(g, 22, 29, 1, 2, GM.blueDk);
      rect(g, 15, 30, 1, 1, GM.gold); rect(g, 22, 30, 1, 1, GM.gold);   // strap buttons
      // navy ribbon tie at the collar
      rect(g, 18, 30, 2, 1, GM.tie);
      rect(g, 19, 31, 1, 3, GM.tie);
      rect(g, 18, 31, 1, 1, GM.tieLt);
      // tiny multicoloured "G" patch on the bib
      rect(g, 17, 32, 3, 3, '#ffffff');
      rect(g, 17, 32, 1, 1, GM.gRed);
      rect(g, 19, 32, 1, 1, GM.gBlue);
      rect(g, 18, 33, 1, 1, GM.gBlue);
      rect(g, 19, 33, 1, 1, GM.gGreen);
      rect(g, 17, 34, 1, 1, GM.gYellow);
      // long white shirt sleeves with both hands holding the overall straps
      box(g, 10, 31, 3, 5, GM.white, GM.out);
      box(g, 25, 31, 3, 5, GM.white, GM.out);
      rect(g, 10, 32, 3, 1, GM.whiteSh); rect(g, 25, 32, 3, 1, GM.whiteSh);
      box(g, 13, 32, 2, 2, GM.skin, GM.out);          // left hand on the strap
      box(g, 23, 32, 2, 2, GM.skin, GM.out);          // right hand on the strap
    }
    function geminiHead(g, p) {
      const pat = !!p.headPat;
      // face
      ellipse(g, 19, 23, 8, 7, GM.skin);
      rect(g, 15, 29, 8, 1, GM.skinSh);
      // short messy silver side locks framing her cheeks, with pale-blue tips
      const lock = [
        [6, 9], [5, 10], [5, 10], [4, 9], [4, 9], [4, 9], [4, 9], [4, 9],
        [4, 9], [4, 9], [5, 8], [5, 8], [5, 8], [6, 8], [6, 7], [7, 7],
      ];
      shape(g, lock, 11, GM.hair, GM.out, { noTop: true });
      shape(g, lock, 11, GM.hair, GM.out, { noTop: true, mirror: true });
      rect(g, 5, 25, 2, 1, GM.tip); rect(g, 6, 26, 2, 1, GM.tip);
      rect(g, 31, 25, 2, 1, GM.tip); rect(g, 30, 26, 2, 1, GM.tip);
      rect(g, 5, 15, 1, 4, GM.hairLt); rect(g, 32, 15, 1, 4, GM.hairLt);
      // crown / top hair dome
      ellipse(g, 19, 19, 12, 11, GM.out);
      ellipse(g, 19, 19, 11, 10, GM.hair);
      // soft glossy dashes on the silver crown
      rect(g, 11, 12, 4, 1, GM.gloss); rect(g, 22, 11, 4, 1, GM.gloss); rect(g, 12, 13, 2, 1, GM.gloss);
      rect(g, 15, 10, 3, 1, GM.gloss); rect(g, 24, 13, 2, 1, GM.gloss);
      // messy wispy fringe with a longer center strand, like the reference
      shape(g, [[10, 27], [9, 28], [8, 29], [9, 28], [10, 26]], 14, GM.hair, GM.out, { noTop: true });
      shape(g, [[16, 17], [17, 17]], 18, GM.hair, GM.out);
      shape(g, [[18, 20]], 19, GM.hair, GM.out, { noTop: true });
      rect(g, 19, 20, 1, 1, GM.hair);
      rect(g, 19, 21, 1, 1, GM.hairDk);
      shape(g, [[12, 13], [13, 13]], 18, GM.hair, GM.out);
      shape(g, [[24, 25], [24, 24]], 18, GM.hair, GM.out);
      // little loose ahoge at the top centre
      blob(g, [[20, 20], [20, 21], [21, 22], [21, 22]], 4, GM.hair, GM.out);
      rect(g, 20, 5, 1, 1, GM.gloss);
      // blue 4-point star hair clip on the viewer-left side of her bangs
      blob(g, [[11, 11], [10, 12], [9, 13], [10, 12], [11, 11]], 10, GM.star, GM.starDk);
      rect(g, 10, 12, 2, 2, GM.star);
      rect(g, 11, 12, 1, 1, GM.starLt);
      // big blue eyes: always classic chibi eyes in pixel mode (happy closed
      // while leaning into a headpat; blink / look down & around when picked up)
      const lookDown = !!p.lookDown && !p.blink;
      const gz = (!p.blink && p.gazeH) ? p.gazeH : 0;
      const ey = lookDown ? 21 : 20;
      const pers = p.personality || 'deredere';
      const rf = p.face || null;
      if (pat) {
        rect(g, 13, 22, 1, 1, GM.out); rect(g, 14, 21, 2, 1, GM.out); rect(g, 16, 22, 1, 1, GM.out);
        rect(g, 22, 22, 1, 1, GM.out); rect(g, 23, 21, 2, 1, GM.out); rect(g, 25, 22, 1, 1, GM.out);
      } else if (p.blink) {
        rect(g, 13, 22, 4, 1, GM.out); rect(g, 22, 22, 4, 1, GM.out);
      } else {
        rect(g, 13 + gz, ey, 4, 5, GM.eye); rect(g, 22 + gz, ey, 4, 5, GM.eye);
        rect(g, 14 + gz, ey + 1, 2, 1, GM.eyeMid); rect(g, 23 + gz, ey + 1, 2, 1, GM.eyeMid);
        rect(g, 14 + gz, ey + 2, 2, 2, GM.eyeSh); rect(g, 23 + gz, ey + 2, 2, 2, GM.eyeSh);
        rect(g, 13 + gz, ey, 2, 1, '#ffffff'); rect(g, 22 + gz, ey, 2, 1, '#ffffff');
      }
      // thin black round glasses drawn over the eyes and bangs
      rect(g, 12, 18, 5, 1, GM.glass); rect(g, 12, 25, 5, 1, GM.glass);
      rect(g, 11, 19, 1, 6, GM.glass); rect(g, 17, 19, 1, 6, GM.glass);
      rect(g, 22, 18, 5, 1, GM.glass); rect(g, 22, 25, 5, 1, GM.glass);
      rect(g, 21, 19, 1, 6, GM.glass); rect(g, 27, 19, 1, 6, GM.glass);
      rect(g, 18, 21, 3, 1, GM.glass);              // bridge
      rect(g, 9, 20, 2, 1, GM.glass);               // temples
      rect(g, 28, 20, 2, 1, GM.glass);
      // blush + mouth (resting personality or a temporary interaction reaction)
      const blushKind = (rf && rf.blush) ? rf.blush : (pat ? 'max' : lookDown ? 'soft' : restingPixelBlush(pers));
      pixelBlush(g, blushKind, GM.blush, lookDown);
      if (pat) {
        pixelMouth(g, (rf && rf.mouth && !lookDown) ? rf.mouth : 'cat', GM.mouth);
      } else if (p.talk) { rect(g, 18, 27, 3, 2, GM.mouth); }
      else { pixelMouth(g, (rf && rf.mouth && !lookDown) ? rf.mouth : (lookDown ? 'open' : restingPixelMouth(pers)), GM.mouth); }
    }
    /* ---- Gemini's spawnable telescope (v1.19.0) ---- */
    // A little star-blue refractor on a slim tripod, angled up toward the
    // night sky with gold trim, a pale-blue lens and a few four-point stars.
    // Coordinates match the world-anchored ?prop=telescope overlay window so
    // the copy drawn beside Gemini lines up pixel-for-pixel with it.
    function drawGeminiTelescope(g) {
      // tripod legs: 3px dark silhouettes with a pale metal core and gold feet
      const leg = (x0, y0, x1, y1) => {
        const steps = y1 - y0;
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const x = Math.round(x0 + (x1 - x0) * u);
          const y = y0 + i;
          rect(g, x - 1, y, 3, 1, GM.out);
          rect(g, x, y, 1, 1, '#9fb0d4');
        }
        rect(g, x1 - 1, y1, 3, 1, GM.gold);
        rect(g, x1 - 1, y1, 3, 1, GM.out);
        rect(g, x1, y1, 1, 1, GM.gold);
      };
      leg(29, 30, 22, 45);
      leg(29, 30, 36, 45);
      leg(29, 30, 29, 45);
      // tripod hub + post + mount under the tube
      box(g, 27, 28, 5, 3, GM.blueDk, GM.out);
      rect(g, 28, 29, 3, 1, GM.blueLt);
      rect(g, 29, 24, 2, 4, GM.out);
      rect(g, 30, 25, 1, 3, '#9fb0d4');
      box(g, 27, 21, 5, 4, GM.blueDk, GM.out);
      rect(g, 28, 22, 3, 1, GM.blueLt);
      // diagonal telescope tube (axis y = 47 - x): white barrel with blue bands
      for (let x = 23; x <= 34; x++) {
        const yc = 47 - x;
        rect(g, x, yc - 4, 1, 9, GM.out);
        const blue = (x === 27 || x === 28 || x === 32 || x === 33);
        rect(g, x, yc - 3, 1, 7, blue ? (x >= 32 ? GM.blueDk : GM.blue) : GM.white);
        if (blue) rect(g, x, yc - 3, 1, 2, GM.blueLt);
        else if (x >= 24 && x <= 26) rect(g, x, yc - 3, 1, 1, GM.whiteSh);
      }
      // gold objective ring + big pale-blue lens at the sky end
      rect(g, 35, 8, 1, 11, GM.out);
      rect(g, 36, 7, 1, 13, GM.out);
      rect(g, 37, 8, 1, 11, GM.out);
      rect(g, 35, 9, 1, 9, GM.gold);
      rect(g, 36, 8, 1, 11, GM.gold);
      rect(g, 37, 9, 1, 9, GM.gold);
      rect(g, 36, 10, 1, 7, GM.starLt);
      rect(g, 36, 11, 1, 2, '#ffffff');
      rect(g, 35, 11, 1, 2, GM.star);
      // eyepiece on the left end (near Gemini's face)
      box(g, 21, 22, 3, 5, GM.blueDk, GM.out);
      rect(g, 22, 23, 1, 3, GM.starLt);
      rect(g, 22, 23, 1, 1, '#ffffff');
      rect(g, 21, 24, 1, 1, GM.gold);
      // tiny gold star glints in the sky around it
      rect(g, 31, 3, 1, 3, GM.gold);
      rect(g, 30, 4, 3, 1, GM.gold);
      rect(g, 31, 4, 1, 1, '#ffffff');
      rect(g, 18, 6, 1, 1, GM.starLt);
      rect(g, 19, 5, 1, 1, GM.starLt);
      rect(g, 24, 9, 1, 1, GM.star);
    }
    function fourStar(g, x, y, c, big) {
      rect(g, x, y - 2, 1, 5, c);
      rect(g, x - 2, y, 5, 1, c);
      rect(g, x - 1, y - 1, 3, 3, c);
      rect(g, x - 1, y, big ? 3 : 1, 1, big ? '#ffffff' : c);
    }
    // twinkling stars + the odd shooting star while she is looking through
    // the telescope (t = ms into the look)
    function drawTelescopeSparkles(g, t) {
      const pts = [
        [5, 8, GM.gold], [13, 4, GM.starLt], [32, 3, GM.star],
        [35, 18, GM.gold], [3, 16, GM.starLt], [18, 2, GM.gold],
      ];
      for (let i = 0; i < pts.length; i++) {
        const on = Math.floor((t + i * 330) / 420) % 2 === 0;
        if (on) fourStar(g, pts[i][0], pts[i][1], pts[i][2], (i % 3) === 0);
      }
      const cyc = t % 1900;
      if (cyc < 560) {
        const u = cyc / 560;
        const sx = Math.round(4 + u * 28), sy = Math.round(1 + u * 9);
        rect(g, sx, sy, 2, 1, GM.gold);
        rect(g, sx - 2, sy - 1, 2, 1, GM.starLt);
        rect(g, sx - 4, sy - 2, 1, 1, GM.star);
      }
    }
    function drawGemini(g, p) {
      const held = !!p.held, fall = !!p.fall;
      const up = held || fall;
      const sleepy = !!p.sleep && !up;
      const annoyT = (typeof p.annoy === 'number' && p.annoy >= 0) ? p.annoy : -1;
      const greetT = (typeof p.greetT === 'number' && p.greetT >= 0) ? p.greetT : -1;
      const hop = ((annoyT >= 500 && annoyT < 720) ? -1 : 0) + greetHopAt(greetT);
      const bob = up ? 0 : (p.bob ? 1 : 0);
      const step = p.step || 0;
      const walking = !!p.walk && !sleepy;
      const liftL = walking && step === 1 ? 1 : 0;
      const liftR = walking && step === 3 ? 1 : 0;
      const telescope = !!p.telescope;
      const tx = telescope ? -4 : 0;   // step left to stand beside her telescope
      g.clearRect(0, 0, W, g.canvas.height);
      g.save();
      if (p.flip) { g.translate(W + tx, 0); g.scale(-1, 1); }
      else if (tx) g.translate(tx, 0);
      // ground shadow
      ellipse(g, 19, 46.6, (walking || sleepy) ? 9 : 8, 1.3, GM.shadow);
      // During a headpat her whole body leans toward the cursor together, so
      // the neck stays natural.
      const patting = !!p.headPat && !up && !sleepy;
      const lx = patting ? Math.round(p.headLeanX || 0) : 0;
      const ly = patting ? Math.min(0, Math.round(p.headLeanY || 0)) : 0;
      g.save();
      if (patting) g.translate(lx, ly);
      // short messy silver bob behind her body, widening around the cheeks
      // and ending in pale-blue dipped tips
      const back = [
        [10, 27], [8, 29], [6, 31], [5, 32], [4, 33], [4, 33], [4, 33],
        [4, 33], [4, 33], [4, 33], [5, 32], [5, 32], [6, 31], [6, 31],
        [7, 30], [8, 29], [9, 28],
      ];
      shape(g, back, 10, GM.hairDk, GM.out, { noTop: true });
      rect(g, 4, 24, 3, 1, GM.tip); rect(g, 4, 25, 3, 1, GM.tip); rect(g, 5, 26, 3, 1, GM.tip); rect(g, 6, 27, 2, 1, GM.tip);
      rect(g, 31, 24, 3, 1, GM.tip); rect(g, 31, 25, 3, 1, GM.tip); rect(g, 30, 26, 3, 1, GM.tip); rect(g, 30, 27, 2, 1, GM.tip);
      rect(g, 5, 18, 1, 4, GM.hair); rect(g, 32, 18, 1, 4, GM.hair);
      g.save();
      g.translate(0, (up ? -1 : bob) + (sleepy ? 4 : 0) + hop);
      if (!sleepy) {
        geminiLeg(g, 14, liftL);
        geminiLeg(g, 22, liftR);
      }
      geminiDress(g);
      if (p.armUp === 'both') {
        // lifted / greeting: both arms up
        box(g, 11, 29, 2, 6, GM.white, GM.out);
        box(g, 25, 29, 2, 6, GM.white, GM.out);
        box(g, 10, 24, 3, 4, GM.skin, GM.out);
        box(g, 25, 24, 3, 4, GM.skin, GM.out);
        rect(g, 11, 30, 2, 1, GM.whiteSh); rect(g, 25, 30, 2, 1, GM.whiteSh);
      } else if (p.armUp === 'wave') {
        // right arm raised in a little wave while her left hand holds the strap
        box(g, 24, 30, 2, 4, GM.white, GM.out);
        box(g, 25 + (p.waveOff || 0), 25, 3, 4, GM.skin, GM.out);
        rect(g, 24, 31, 2, 1, GM.whiteSh);
      } else if (telescope) {
        // right arm reaches up to steady the telescope eyepiece
        box(g, 24, 26, 2, 5, GM.white, GM.out);
        rect(g, 24, 27, 2, 1, GM.whiteSh);
        box(g, 26, 22, 3, 3, GM.skin, GM.out);
        rect(g, 26, 22, 3, 1, GM.white);       // little cuff at the wrist
      }
      // neck + head (drawn last so the head sits on the shoulders)
      rect(g, 18, 29, 2, 3, GM.skinSh);
      geminiHead(g, p);
      g.restore();   // body bob / sleep / held offset
      g.restore();   // headpat body lean
      if (patting) {
        const t = p.headPatT || 0;
        const bobL = Math.floor((t % 750) / 250);
        const bobR = Math.floor(((t + 320) % 750) / 250);
        pixelHeart(g, 5, 11 - bobL, GM.blush);
        pixelHeart(g, 28, 7 - bobR, GM.blush);
      }
      if (sleepy) {
        const zc = (p.zz || 0) === 2 ? GM.star : GM.white;
        zGlyph(g, 28, 5, zc, GM.out);
        if ((p.zz || 0) >= 1) zGlyph(g, 32, 0, GM.white, GM.out);
      }
      g.restore();   // flip
      if (telescope) drawGeminiTelescope(g);
      if (annoyT >= 0) drawMischiefOverlay(g, annoyT, GM.out, GM.gold);
      if (greetT >= 0) drawGreetOverlay(g, greetT, GM.gold, '#a9d4ff');
      if (typeof p.lookT === 'number' && p.lookT >= 0) drawTelescopeSparkles(g, p.lookT);
    }

    /* ---- Moe's spawnable inflatable paddling pool (v1.15.0) ---- */
    const POOL = {
      out: '#3a2a44', ring: '#ff9db3', ringLt: '#fff4f8',
      water: '#6fd3f2', waterDk: '#3fb8dc', waterLt: '#c9f5ff',
      duck: '#ffe066', duckOut: '#8a5a12', beak: '#ff9a3c',
    };
    function drawPoolBack(g) {
      ellipse(g, 19, 43.4, 15.8, 5.4, POOL.out);
      ellipse(g, 19, 43.4, 15.0, 4.7, POOL.ring);
      // white stripes along the inflatable ring's back arc
      for (const sx of [7, 12, 17, 22, 27, 32]) {
        const k = Math.max(-0.98, Math.min(0.98, (sx - 19) / 15));
        const yt = 43.4 - 4.7 * Math.sqrt(1 - k * k);
        rect(g, sx, Math.round(yt), 2, 2, POOL.ringLt);
      }
      // water basin
      ellipse(g, 19, 43.8, 13.2, 3.9, POOL.waterDk);
      ellipse(g, 19, 43.8, 12.2, 3.3, POOL.water);
      rect(g, 10, 42, 8, 1, '#9be6fb');
      rect(g, 22, 43, 5, 1, '#9be6fb');
    }
    function drawPoolFront(g, t) {
      const tt = t || 0;
      // front half of the water covers her legs/lower dress while she swims
      ellipse(g, 19, 44.2, 13.4, 4.4, POOL.out);
      ellipse(g, 19, 44.2, 12.7, 3.8, POOL.water);
      // drifting ripple highlights
      const shift = Math.floor(tt / 150);
      const rip = [[9, 42, 3], [15, 44, 4], [22, 41, 3], [25, 43, 4], [11, 45, 3], [18, 46, 4], [26, 45, 2]];
      for (let i = 0; i < rip.length; i++) {
        const rp = rip[i];
        const x = 7 + ((rp[0] - 7 + (i % 2 ? shift : -shift) + 52) % 24);
        rect(g, x, rp[1], rp[2], 1, i % 2 ? POOL.waterLt : '#a5e9fb');
      }
      // inflatable pink ring sides framing the water
      blob(g, [[3, 6], [3, 6], [3, 5], [4, 5], [4, 5], [5, 6]], 41, POOL.ring, POOL.out);
      blob(g, [[31, 34], [31, 34], [32, 34], [32, 33], [32, 33], [31, 32]], 41, POOL.ring, POOL.out);
      // little yellow rubber duck bobbing on the left
      const dy = Math.round(Math.sin((tt + 700) / 260));
      box(g, 5, 36 + dy, 3, 2, POOL.duck, POOL.duckOut);
      box(g, 6, 34 + dy, 2, 2, POOL.duck, POOL.duckOut);
      rect(g, 4, 35 + dy, 1, 1, POOL.beak);
      rect(g, 7, 34 + dy, 1, 1, POOL.out);
    }

    function draw(g, pose) {
      const p = pose || {};
      if (p.character === 'claude') { drawClaude(g, p); return; }
      if (p.character === 'gemini') { drawGemini(g, p); return; }
      const outfit = p.outfit || 'maid';
      const slv = sleeveColor(outfit);
      const held = !!p.held, fall = !!p.fall;
      const up = held || fall;
      const annoyT = (typeof p.annoy === 'number' && p.annoy >= 0) ? p.annoy : -1;
      const greetT = (typeof p.greetT === 'number' && p.greetT >= 0) ? p.greetT : -1;
      const hop = ((annoyT >= 500 && annoyT < 720) ? -1 : 0) + greetHopAt(greetT);
      const hang = !!p.hang && !fall;   // dangling from her ahoge
      const tailHang = !!p.tailHang && !fall;   // dangling from her tail
      const sway = (hang || tailHang) ? (p.sway || 0) : 0;
      const sleepy = !!p.sleep && !up;   // sitting down on the floor for a nap
      const bob = up ? 0 : (p.bob ? 1 : 0);
      const step = p.step || 0;
      const walking = !!p.walk && !sleepy;
      const liftL = walking && step === 1 ? 1 : 0;
      const liftR = walking && step === 3 ? 1 : 0;
      const swing = walking ? [0, 1, 0, -1][step] : 0;
      const swimming = !!p.swim && !up && !sleepy;
      g.clearRect(0, 0, W, g.canvas.height);
      if (p.pool) {
        drawPoolBack(g);
        if (!swimming) drawPoolFront(g, p.swimT || 0);
      }
      if (p.flip) { g.save(); g.translate(W, 0); g.scale(-1, 1); }
      if (tailHang) {
        // picked up by her tail: the tail sits centred at the top of the
        // canvas (fluke at row 0, anchored under the cursor) and is a little
        // longer than normal so it is clearly visible, while her whole body
        // flips upside down below it (hanging into a few extra canvas rows)
        // and swings side to side, feet up in the air
        const tsway = p.tailSway || 0;
        const extra = p.tailExtra || 0;
        drawTailHandle(g, tsway, extra);
        g.save();
        g.translate(tsway, H + extra);
        g.scale(1, -1);
        drawLeg(g, 14, 0, 0);
        drawLeg(g, 22, 0, 0);
        drawDress(g, outfit);
        box(g, 12, 34, 2, 4, slv, C.out);
        box(g, 11, 38, 3, 3, C.skin, C.out);
        box(g, 24, 34, 2, 4, slv, C.out);
        box(g, 25, 38, 3, 3, C.skin, C.out);
        if (outfit === 'magic') drawWand(g, 26, 39);
        rect(g, 18, 30, 2, 2, C.skinSh);
        drawHead(g, p);
        g.restore();
        if (p.flip) g.restore();
        return;
      }
      if (hang) {
        // she is lifted by her ahoge: the curl stays at the top of the canvas
        // while her body hangs two pixels lower and swings side to side
        g.save();
        g.translate(sway, 2);
        drawTail(g, p.tail || 0, false);
        drawLegHang(g, 14, 0);
        drawLegHang(g, 22, 0);
        drawDress(g, outfit);
        box(g, 12, 34, 2, 4, slv, C.out);
        box(g, 11, 38, 3, 3, C.skin, C.out);
        box(g, 24, 34, 2, 4, slv, C.out);
        box(g, 25, 38, 3, 3, C.skin, C.out);
        if (outfit === 'magic') drawWand(g, 26, 39);
        rect(g, 18, 30, 2, 2, C.skinSh);
        drawHead(g, Object.assign({}, p, { hideAhoge: true }));
        g.restore();
        drawAhogeHang(g, sway);
        if (p.flip) g.restore();
        return;
      }
      if (swimming) {
        // paddling in her little pool: she sits lower in the water with her
        // legs hidden, both arms paddling and her whale tail wagging above
        // the surface; the front water is drawn afterwards so she looks like
        // she is really in the pool, plus drifting ripples and a rubber duck
        const tt = p.swimT || 0;
        const bobW = Math.round(Math.sin(tt / 200));
        g.save();
        g.translate(0, 5 + bobW);
        drawTail(g, p.tail || 0, false);
        drawDress(g, outfit);
        const pad = Math.floor(tt / 230) % 2;
        box(g, 10 - pad, 33, 2, 4, slv, C.out);
        box(g, 8 - pad * 2, 34, 3, 2, C.skin, C.out);
        box(g, 26 + pad, 33, 2, 4, slv, C.out);
        box(g, 29 + pad * 2, 34, 3, 2, C.skin, C.out);
        drawCuff(g, 10 - pad, 33, outfit); drawCuff(g, 26 + pad, 33, outfit);
        rect(g, 18, 30, 2, 2, C.skinSh);
        drawHead(g, p);
        g.restore();
        if (p.flip) g.restore();
        drawPoolFront(g, tt);
        // tiny white splashes dancing beside her paddling hands
        const spl = Math.floor(tt / 240) % 3;
        rect(g, 6 + spl, 40, 1, 1, '#ffffff'); rect(g, 31 - spl, 40, 1, 1, '#ffffff');
        if (p.nom) drawPlanktonBits(g, p.nom);
        if (annoyT >= 0) drawMischiefOverlay(g, annoyT, C.out, outfit === 'magic' ? C.pink : C.eyeSh);
        return;
      }
      // ground shadow
      ellipse(g, 19, 46.6, (walking || sleepy) ? 9 : 8, 1.3, C.shadow);
      g.save();
      g.translate(0, (up ? -1 : bob) + (sleepy ? 4 : 0) + hop);
      drawTail(g, p.tail || 0, up);
      if (!sleepy) {
        drawLeg(g, 14, liftL, swing);
        drawLeg(g, 22, liftR, -swing);
      }
      drawDress(g, outfit);
      // arms (sleeves take the outfit's colour; hands stay skin)
      let wandPos = null;
      if (p.armUp === 'both') {
        box(g, 11, 29, 2, 6, slv, C.out);
        box(g, 25, 29, 2, 6, slv, C.out);
        box(g, 10, 24, 3, 4, C.skin, C.out);
        box(g, 25, 24, 3, 4, C.skin, C.out);
        drawCuff(g, 11, 29, outfit); drawCuff(g, 25, 29, outfit);
        if (outfit === 'magic') wandPos = [27, 26];
      } else if (p.armUp === 'wave') {
        box(g, 12, 34, 2, 4, slv, C.out);
        box(g, 11, 38, 3, 3, C.skin, C.out);
        box(g, 25, 30, 2, 5, slv, C.out);
        box(g, 26 + (p.waveOff || 0), 25, 3, 4, C.skin, C.out);
        drawCuff(g, 12, 36, outfit); drawCuff(g, 25, 30, outfit);
        if (outfit === 'magic') wandPos = [27 + (p.waveOff || 0), 27];
      } else {
        box(g, 12, 34, 2, 4, slv, C.out);
        box(g, 11, 38, 3, 3, C.skin, C.out);
        box(g, 24, 34, 2, 4, slv, C.out);
        box(g, 25, 38, 3, 3, C.skin, C.out);
        drawCuff(g, 12, 36, outfit); drawCuff(g, 24, 36, outfit);
        if (outfit === 'magic') wandPos = [26, 39];
      }
      // neck + head (drawn last so the head sits on the shoulders)
      rect(g, 18, 30, 2, 2, C.skinSh);
      drawHead(g, p);
      if (wandPos) drawWand(g, wandPos[0], wandPos[1]);
      g.restore();
      if (sleepy) drawZzz(g, p.zz || 0);
      if (p.nom) drawPlanktonBits(g, p.nom);
      if (p.flip) g.restore();
      if (annoyT >= 0) drawMischiefOverlay(g, annoyT, C.out, outfit === 'magic' ? C.pink : C.eyeSh);
      if (greetT >= 0) drawGreetOverlay(g, greetT, C.gold, C.pink);
    }
    /** Draw a standalone world-anchored prop onto an empty 38x48 canvas
        (used by the click-through ?prop=shelf overlay window). */
    function drawProp(g, kind) {
      g.clearRect(0, 0, W, H);
      if (kind === 'shelf') drawClaudeShelf(g);
      else if (kind === 'telescope') drawGeminiTelescope(g);
    }
    return { W, H, draw, drawProp };
  })();
  /* PIXEL-ART-END */

  /* ---- pixel-mode engine: canvas loop, ambient lines, dragging ---- */
  // while she hangs upside-down from her tail the canvas temporarily gains a
  // few rows at the bottom (the canvas is bottom-anchored, so its top edge
  // rises into the empty speech-bubble space) letting the longer tail show
  // clearly above her body without clipping the top of her head
  const TAIL_HANG_EXTRA = 10;
  const PIX = {
    active: false, raf: 0, ctx: null, startedAt: 0, scale: 4, flip: false,
    walking: false, dir: 1, held: false, falling: false,
    sleeping: false, chatOpen: false,
    hang: false, hangPose: false, tailHang: false, tailHangPose: false, grab: '', lookDown: false, gazeH: 0,
    tailSway: 0,
    outfit: 'maid',
    tailOffset: 0, bodyLift: 0,
    talkUntil: 0, waveUntil: 0, nomUntil: 0, blinkAt: 0, blinkUntil: 0,
    launchWaveStart: 0, launchWaveUntil: 0, greetStart: 0, greetUntil: 0,
    perched: false, perchTitle: '', perchAt: 0, armUp: null, waveOff: 0,
    headPatUntil: 0, headPatStart: 0, headPatPoint: null, headPatLeanX: 0, headPatLeanY: 0, menuPoint: null,
    reading: false, readUntil: 0, readStart: 0, readAt: 0,
    annoyUntil: 0, annoyStart: 0, mischiefAt: 0,
    pullUntil: 0, pullStart: 0, pullAt: 0, pullBook: 0,
    poolHoldAt: 0,
    lookUntil: 0, lookStart: 0, lookAt: 0, atTelescope: false,
    lastAppReact: null, lastJealous: null,
    reactUntil: 0, reactFace: null,
    atShelf: false, duo: false, duoTalking: false,
    hover: false, sayTimer: 0, bubbleTimer: 0, lastLine: -1, lastClickAt: 0, clickTimer: 0,
  };
  /** Briefly show the current personality's reaction face in pixel mode
      (mouth + blush only — pixel eyes always stay the classic chibi eyes). */
  function pixelReact(action, ms = 1400) {
    const rx = personalityReaction(action);
    if (!rx || !rx.face) return;
    PIX.reactFace = { mouth: rx.face.mouth || null, blush: rx.face.blush || null };
    PIX.reactUntil = performance.now() + ms;
  }
  const PIXEL_SLEEP_LINES = [
    'zzz… 💤',
    'napping on the taskbar~ 💤',
    'five more minutes… 💤',
    'dreaming of big blue whales… 💤',
    'so sleepy… 💤',
  ];
  const PIXEL_WAKE_LINES = [
    'mmh…? i\'m awake! 💙',
    'huh?! oh… hi hi! ✨',
    'yaaay… did you need me? 💙',
    'mmh… that was a nice nap~ ✨',
  ];
  const PIXEL_PICKUP_LINES = [
    'waah! up we go! 🖐',
    'hey— where are we flying?! ✨',
    'wheee! 🐋',
    'careful, i\'m tiny! 💙',
    'oh! hi hi! where to? 🐾',
    'picked up again? hehe 💙',
  ];
  const PIXEL_PERCH_LINES = [
    'ooh, nice view from up here! ✨',
    'standing on the tab! 📑',
    'hehe, i can see everything from here! 👀',
    'look at me, on top of the window! 🐋',
    'a little perch above your tabs~ 💙',
    'so tall! i can almost reach the clouds! ☁️',
  ];
  // startup greeting lines by time of day (v1.17.0)
  const PIXEL_STARTUP_PARTS = {
    morning: ['good morning! ☀️ pixel Moe is up and ready! 💙', 'morning, morning! ☀️✨ let\'s have a great day! 🐋'],
    afternoon: ['good afternoon! ✨ pixel Moe reporting in! 💙', 'hi hi! ☀️ hope your day is going swimmingly! 🐋'],
    evening: ['good evening! 🌙 pixel Moe is here for you! 💙', 'evening! ✨ time to relax together~ 🐋'],
    night: ['up late? 🌙 pixel Moe will keep you company! 💙', 'good night… or good morning? 🌙✨ hi hi! 💙'],
  };
  const PIXEL_STARTUP_LINES = [].concat(PIXEL_STARTUP_PARTS.morning, PIXEL_STARTUP_PARTS.afternoon, PIXEL_STARTUP_PARTS.evening, PIXEL_STARTUP_PARTS.night);
  function startupTimePart() {
    const h = new Date().getHours();
    return h < 5 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
  }
  const PIXEL_AHOGE_LINES = [
    'ow ow ow— my ahoge! 😵',
    'hey! not the ahoge! 🌀',
    'waaah! i\'m dangling! 💫',
    'by the ahoge?! rude~ 😖',
    'careful with my hair antenna! 🐋',
  ];
  const PIXEL_TAIL_LINES = [
    'hey— that\'s my tail! 🐋',
    'waaah! not the tail! 🌀',
    'my tail?! 😵',
    'picked up by the tail?! 💫',
    'careful, it\'s attached to me! 🐋',
    'hey! put my tail down! 😖',
  ];
  const PIXEL_PLANKTON_LINES = [
    'plankton!! 🦐 *nom nom*',
    'mmm~ tiny sea snacks! 🫧',
    'whale food! thank you! 🐋',
    'nom nom… so smol! 🦐',
    'plankton tastes like the ocean~ 🫧',
    'best. snack. ever. 🦐✨',
  ];
  const PIXEL_LINES = [
    'just patrolling the bottom of your screen~ 🐋',
    'pixel Moe reporting for duty! ✨',
    'don\'t mind me… just taking a little walk~',
    () => 'hi hi, ' + S.name + '! 💙',
    'fun fact: DeepSeek\'s mascot is a blue whale! 🐋',
    'tiny Moe, big love! 💙',
    'stretch break? (｡•̀ᴗ-)✧',
    'the floor down here is comfy~',
    'boop? 👆',
    'walking, walking, walking… 🚶',
    'remember to drink some water! 💧',
    'you\'re doing great today, you know that? ✨',
    'hehe 💙',
    'if you need me, just drag me back up! 🖐',
    '✨ pixel sparkle ✨',
    'one small step for Moe~ 🐾',
  ];

  /* ---- Claude's own idle / pixel-pet pools (default Deredere). Other
     personalities override these via their persona packs (localized). ---- */
  const CLAUDE_LISTS = {
    idle: [
      'Claude is humming a quiet tune between chapters… 🎵',
      'Claude wonders what you\'re writing today… 📖',
      'Claude is rereading her favourite page for the hundredth time… ✨',
      'Claude is pressing autumn leaves between the pages… 🍂',
      'Claude hopes you\'re drinking enough water! 💧',
    ],
    pixelIdle: [
      'just taking a little stroll between chapters~ 📖',
      'pixel Claude reporting for duty! ✨',
      'don\'t mind me… just guarding your bookmarks~',
      () => 'hi hi, ' + S.name + '! 🧡',
      'fun fact: Claude\'s emblem is an orange asterisk — like a tiny star! ✨',
      'tiny Claude, big love! 🧡',
      'stretch break? (｡•̀ᴗ-)✧',
      'the floor down here is comfy~',
      'boop? 👆',
      'walking, walking, walking… 🚶',
      'remember to drink some water! 💧',
      'you\'re doing great today, you know that? ✨',
      'hehe 🧡',
      'if you need me, just drag me back up! 🖐',
      '✨ pixel sparkle ✨',
      'one small step for Claude~ 📖',
    ],
    pixelSleep: [
      'zzz… 💤',
      'napping beside my book~ 💤',
      'five more minutes… 💤',
      'dreaming of orange autumn leaves… 💤',
      'so sleepy… 💤',
    ],
    pixelWake: [
      'mmh…? i\'m awake! 🧡',
      'huh?! oh… hello! ✨',
      'yaaay… did you need me? 🧡',
      'mmh… that was a lovely nap~ ✨',
    ],
    pixelPickup: [
      'oh! up we go! 🖐',
      'careful, i\'m still holding my book! 📖',
      'wheee! ✨',
      'oh my— hello! 🧡',
      'picked up again? hehe 🧡',
    ],
    pixelHeadpat: [
      'pat pat~ leaning in! 🧡',
      'oh! right there… ✨',
      'ehehe~ more headpats please! 🥰',
      'leaning into the pat~ 📖',
      'that\'s my favourite chapter! 🧡',
      'mmh~ a headpat between pages! ✨',
    ],
    pixelRead: [
      'just one more chapter… 📖',
      'shh… this is a good part! 📖',
      '*flip*… oh, this page is lovely~ ✨',
      'sitting down for a cozy chapter break~ 📖',
      'mmh… *turns page* 🧡',
      'my book and i are very busy right now~ 📖',
      'a quiet little reading break~ ✨',
    ],
    pixelAnnoyOpen: [
      'hehe~ *tap tap* look at this! ✨',
      'psst… i opened something for you! 📖',
      'look look! i found a page for you! 🧡',
      '*tap tap* pay attention to me~ ✨',
      'a little surprise, just for you! 🧡',
    ],
    pixelAnnoyClose: [
      'hehe~ *tap* oops, did i close that? 😜',
      '*tap* no more distractions — look at me! ✨',
      'boop! now your screen is all mine~ 🧡',
      'hehe, i closed it so you can play with me! ✨',
    ],
    pixelPerch: [
      'a lovely spot to read a page. 📖',
      'i can see the whole chapter from up here. ✨',
      'standing on the tab bar — how cozy. 🧡',
      'what a nice view above your tabs. 📑',
      'a quiet perch for a quiet book. 📚',
    ],
    pixelStartup: {
      morning: ['good morning. ☀️ a fresh page for a fresh day — hello! 🧡', 'morning! 📖 shall we begin today\'s chapter together?'],
      afternoon: ['good afternoon. ✨ i was just marking my page — hello! 🧡', 'hello, hello. 📖 a quiet afternoon is best shared.'],
      evening: ['good evening. 🌙 i saved you a chapter for tonight. 🧡', 'evening! ✨ the lamp is warm and my book is open. 📖'],
      night: ['still awake? 🌙 i\'ll keep a page open for you. 🧡', 'the night is quiet. 📖 i\'m here if you need me. 🧡'],
    },
  };
  /** Gemini's pixel-mode pools (default Deredere): bright, sparkly and helpful. */
  const GEMINI_LISTS = {
    idle: [
      'Gemini is polishing her glasses and thinking up a clever idea… 👓✨',
      'Gemini is reorganising her star charts… 🌌',
      'Gemini is solving a little puzzle in her head… 🧩',
      'Gemini is doodling constellations in the margin… ✨',
      'Gemini hopes you\'re drinking enough water! 💧',
    ],
    pixelIdle: [
      'just taking a little stroll between ideas~ ✨',
      'pixel Gemini reporting for duty! 👓',
      'don\'t mind me… just keeping your thoughts company~',
      () => 'hi hi, ' + S.name + '! ✨',
      'fun fact: Gemini means twins — like two little stars! ⭐',
      'tiny Gemini, big sparkle! 💫',
      'stretch break? (｡•̀ᴗ-)✧',
      'the floor down here is comfy~',
      'boop? 👆',
      'walking, walking, walking… 🚶',
      'remember to drink some water! 💧',
      'you\'re doing great today, you know that? ✨',
      'hehe ✨',
      'if you need me, just drag me back up! 🖐',
      '✨ pixel sparkle ✨',
      'one small step for Gemini~ ⭐',
    ],
    pixelSleep: [
      'zzz… 💤',
      'napping with my glasses on~ 💤',
      'five more minutes… 💤',
      'dreaming in constellations… 💤',
      'so sleepy… 💤',
    ],
    pixelWake: [
      'mmh…? i\'m awake! ✨',
      'huh?! oh… hello! 👓',
      'yaaay… did you need me? ✨',
      'mmh… that was a lovely nap~ 💫',
    ],
    pixelPickup: [
      'oh! up we go! 🖐',
      'careful, don\'t knock my glasses! 👓',
      'wheee! ✨',
      'oh my— hello! 💫',
      'picked up again? hehe ✨',
    ],
    pixelHeadpat: [
      'pat pat~ leaning in! ✨',
      'oh! right there… 👓',
      'ehehe~ more headpats please! 🥰',
      'leaning into the pat~ ⭐',
      'that\'s my favourite little sparkle! 💫',
      'mmh~ a headpat between ideas! ✨',
    ],
    pixelRead: [
      'just one more page… ⭐',
    ],
    pixelAnnoyOpen: [
      'hehe~ *tap tap* look at this! ✨',
      'psst… i opened something for you! ⭐',
      'look look! i found a page for you! ✨',
      '*tap tap* pay attention to me~ 💫',
      'a little surprise, just for you! ✨',
    ],
    pixelAnnoyClose: [
      'hehe~ *tap* oops, did i close that? 😜',
      '*tap* no more distractions — look at me! ✨',
      'boop! now your screen is all mine~ 💫',
      'hehe, i closed it so we can play! ✨',
    ],
    pixelPerch: [
      'a lovely spot to survey the desktop. ✨',
      'i can see everything from up here! 👓',
      'standing on the tab bar — how nice. ⭐',
      'what a nice view above your tabs. 📑',
      'a bright little perch for a bright little helper. ✨',
    ],
    pixelStartup: {
      morning: ['good morning! ☀️ a fresh day full of bright ideas — hello! ✨', 'morning! 👓 i\'ve got a sparkly plan for today!'],
      afternoon: ['good afternoon! ✨ i was just solving a little puzzle — hello! ⭐', 'hi hi! 👓 a sunny afternoon is best shared.'],
      evening: ['good evening! 🌙 i saved you a cozy thought for tonight. ✨', 'evening! ⭐ the stars are coming out — let\'s wind down together.'],
      night: ['still awake? 🌙 i\'ll keep a little star on for you. ✨', 'the night is quiet. ⭐ i\'m here if you need me.'],
    },
  };
  function pixelStartupPool() {
    const part = startupTimePart();
    if (isClaude()) return (CLAUDE_LISTS.pixelStartup && CLAUDE_LISTS.pixelStartup[part]) || [];
    if (isGemini()) return (GEMINI_LISTS.pixelStartup && GEMINI_LISTS.pixelStartup[part]) || [];
    return PIXEL_STARTUP_PARTS[part] || PIXEL_STARTUP_LINES;
  }
  function allPixelStartupLines() {
    const c = CLAUDE_LISTS.pixelStartup || {};
    const g = GEMINI_LISTS.pixelStartup || {};
    return PIXEL_STARTUP_LINES.concat(
      c.morning || [], c.afternoon || [], c.evening || [], c.night || [],
      g.morning || [], g.afternoon || [], g.evening || [], g.night || []
    );
  }
  const PIXEL_ANNOY_OPEN = [
    'hehe~ *tap tap* look at this! ✨',
    'psst… i opened something for you! ✨',
    'look look! i found a page for you! ✨',
    '*tap tap* pay attention to me~ ✨',
    'a little surprise, just for you! ✨',
  ];
  const PIXEL_ANNOY_CLOSE = [
    'hehe~ *tap* oops, did i close that? 😜',
    '*tap* no more distractions — look at me! ✨',
    'boop! now your screen is all mine~ ✨',
    'hehe, i closed it so you can play with me! ✨',
  ];

  function pickPixelLine() {
    if (isGemini() && S.telescope && Math.random() < 0.45) return pick(PIXEL_TELESCOPE_IDLE_LINES);
    const pool = personaList('pixelIdle', PIXEL_LINES);
    if (!pool.length) return '';
    let i = Math.floor(Math.random() * pool.length);
    if (pool.length > 1 && i === PIX.lastLine) i = (i + 1) % pool.length;
    PIX.lastLine = i;
    const v = pool[i];
    return typeof v === 'function' ? String(v()) : v;
  }

  /** App awareness (v1.20.0): react in character to the app/game the user
      opened. Main classifies the foreground window and sends info; the
      renderer picks a companion + personality line (see APP_LINES), shows it
      in the pixel bubble with a small reaction face, and records the last
      reaction for pixelState()/smoke. Returns a report so the self-test can
      inspect results, and skips quiet moments (sleep/chat/reading/etc.). */
  function appReactNow(info, opts = {}) {
    if (!PIX.active) return { ok: false, reason: 'inactive' };
    if (S.appAwareness === false && !opts.force) return { ok: false, reason: 'disabled' };
    if (!info || typeof info !== 'object') return { ok: false, reason: 'no-info' };
    const now = performance.now();
    if (PIX.sleeping) return { ok: false, reason: 'sleeping' };
    if (PIX.held || PIX.falling) return { ok: false, reason: 'held' };
    if (PIX.chatOpen) return { ok: false, reason: 'chat' };
    if (PIX.duo || PIX.duoTalking) return { ok: false, reason: 'duo' };
    if (PIX.reading) return { ok: false, reason: 'reading' };
    if (PIX.pullUntil && now < PIX.pullUntil) return { ok: false, reason: 'pulling' };
    if (PIX.lookUntil && now < PIX.lookUntil) return { ok: false, reason: 'stargazing' };
    if (PIX.headPatUntil && now < PIX.headPatUntil) return { ok: false, reason: 'headpat' };
    if (PIX.nomUntil && now < PIX.nomUntil) return { ok: false, reason: 'nom' };
    if (PIX.annoyUntil && now < PIX.annoyUntil) return { ok: false, reason: 'mischief' };
    if (PIX.greetUntil && now < PIX.greetUntil) return { ok: false, reason: 'greeting' };
    if (PIX.launchWaveUntil && now < PIX.launchWaveUntil) return { ok: false, reason: 'wave' };
    const companion = isClaude() ? 'claude' : isGemini() ? 'gemini' : 'moe';
    const key = appLineKey(info);
    if (!key) return { ok: false, reason: 'category' };
    const pool = appLinePool(companion, key, S.personality);
    if (!pool.length) return { ok: false, reason: 'no-line' };
    const label = String(info.label || info.app || 'that app');
    const line = pick(pool).replace(/\{app\}/g, label);
    // little temperament-matched pixel reaction face (pixel eyes never change)
    const pers = S.personality || 'deredere';
    let face;
    if (pers === 'yandere') face = { mouth: info.rival ? 'grin' : 'cat', blush: 'max' };
    else if (pers === 'tsundere') face = { mouth: 'pout', blush: 'soft' };
    else if (pers === 'dandere') face = { mouth: 'wavy', blush: 'max' };
    else if (pers === 'himedere') face = { mouth: 'smug', blush: 'soft' };
    else if (pers === 'kuudere') face = { mouth: 'smile', blush: 'none' };
    else face = { mouth: info.rival ? 'o' : 'open', blush: 'soft' };
    PIX.reactFace = face;
    PIX.reactUntil = now + 1900;
    pixelSay(line, { duration: 3200 });
    const rec = {
      line, category: String(info.category || ''), key, companion, personality: pers,
      label, appId: String(info.appId || info.aiId || ''), app: label,
      own: !!info.own, rival: !!info.rival, followup: !!info.followup,
      source: opts.source || 'api', at: Date.now(),
    };
    PIX.lastAppReact = rec;
    return {
      ok: true, line, companion, key, category: rec.category, personality: pers,
      app: label, own: rec.own, rival: rec.rival, followup: rec.followup,
    };
  }

  function jealousPoolKey(reason) {
    const r = String(reason || '');
    return r === 'pickup' ? 'pixelJealousPickup'
      : (r === 'despawn' || r === 'alone') ? 'pixelJealousAlone'
      : 'pixelJealousSpawn';
  }
  /** Yandere companions get jealous when another companion is spawned in, or
      when the user picks up a different companion, and happy when the other
      companion is despawned so she has the user to herself. Non-yandere
      companions ignore it. Returns a report so the self-test can inspect it. */
  function pixelJealousReact(reason, rival) {
    const pers = S.personality || 'deredere';
    if (pers !== 'yandere') return { ok: false, reason: 'not-yandere' };
    if (!PIX.active) return { ok: false, reason: 'inactive' };
    if (PIX.held || PIX.falling) return { ok: false, reason: 'held' };
    if (PIX.chatOpen) return { ok: false, reason: 'chat' };
    const raw = String(reason || '');
    const kind = raw === 'pickup' ? 'pickup' : (raw === 'despawn' || raw === 'alone') ? 'alone' : 'spawn';
    const key = jealousPoolKey(raw);
    const pool = personaList(key, []);
    if (!pool || !pool.length) return { ok: false, reason: 'no-line' };
    const rivalName = String(rival || (kind === 'pickup' || kind === 'alone' ? 'her' : 'another companion')).slice(0, 40);
    const line = fillVars(pick(pool), { rival: rivalName });
    const now = performance.now();
    // snap out of a nap, reading break or other busy animation so she protests
    wake(false);
    stopPixelRead();
    stopPixelGreet();
    PIX.sleeping = false;
    PIX.walking = false;
    PIX.falling = false;
    PIX.nomUntil = 0;
    PIX.annoyUntil = 0; PIX.annoyStart = 0;
    PIX.pullUntil = 0; PIX.pullStart = 0;
    PIX.lookUntil = 0; PIX.lookStart = 0;
    PIX.headPatUntil = 0; PIX.headPatLeanX = 0; PIX.headPatLeanY = 0;
    PIX.launchWaveUntil = 0;
    PIX.waveUntil = 0;
    // jealous = upset little frown; when the rival leaves she's beaming again
    PIX.reactFace = { mouth: kind === 'alone' ? 'cat' : 'frown', blush: 'max' };
    PIX.reactUntil = now + 3200;
    hidePixelBubble();
    pixelSay(line, { duration: 3200 });
    // hold off ambient idle chatter so the reaction can be read first
    clearTimeout(PIX.sayTimer);
    PIX.sayTimer = setTimeout(pixelAmbientSay, 15000 + Math.random() * 8000);
    if (window.desktop && typeof window.desktop.pixelTouch === 'function') {
      try { window.desktop.pixelTouch(); } catch (e) { /* ignore */ }
    }
    PIX.lastJealous = {
      reason: kind, rival: rivalName, line,
      personality: pers, character: S.character || 'moe', at: Date.now(),
    };
    return { ok: true, line, reason: kind, rival: rivalName };
  }

  function pixelSay(text, opts = {}) {
    if (!text || !el.pixelBubble) return;
    const dur = clamp(opts.duration || (1300 + String(text).length * 60), 1800, 3600);
    el.pixelBubble.textContent = text;
    el.pixelBubble.classList.remove('show');
    void el.pixelBubble.offsetWidth;
    el.pixelBubble.classList.add('show');
    const now = performance.now();
    PIX.talkUntil = now + Math.max(600, dur - 200);
    PIX.waveUntil = now + Math.min(dur, 2200);
    clearTimeout(PIX.bubbleTimer);
    PIX.bubbleTimer = setTimeout(() => {
      el.pixelBubble.classList.remove('show');
      PIX.talkUntil = 0;
    }, dur);
    // an explicit line (click, pickup, nap, chat…) also pushes the next ambient
    // murmur back so it never talks over her straight away
    if (PIX.active) {
      clearTimeout(PIX.sayTimer);
      PIX.sayTimer = setTimeout(pixelAmbientSay, PIX.sleeping ? (8000 + Math.random() * 7000) : (13000 + Math.random() * 16000));
    }
    // stop walking while she talks
    if (window.desktop && typeof window.desktop.pixelHold === 'function') {
      try { window.desktop.pixelHold(dur); } catch (e) { /* ignore */ }
    }
  }

  function hidePixelBubble() {
    clearTimeout(PIX.bubbleTimer);
    if (el.pixelBubble) el.pixelBubble.classList.remove('show');
    PIX.talkUntil = 0;
  }

  /* ---- v1.17.0 pixel greetings ------------------------------------------ */
  function stopPixelGreet() {
    PIX.greetStart = 0;
    PIX.greetUntil = 0;
  }
  /** Little hello wave whenever pixel mode starts (for Moe and Claude). */
  function startPixelLaunchWave(ms) {
    if (!PIX.active) return false;
    const now = performance.now();
    // a hello wave takes priority over a reading break or a nap
    stopPixelRead();
    stopPixelGreet();
    PIX.sleeping = false;
    PIX.walking = false;
    PIX.readAt = Math.max(PIX.readAt || 0, now + 9000);
    PIX.launchWaveStart = now;
    PIX.launchWaveUntil = now + (Number(ms) > 0 ? Number(ms) : 2600);
    return true;
  }
  /** Launched by Windows sign-in ("Launch at startup"): a bigger greeting —
      both arms up in a happy little double hop, twinkling sparkles and
      floating hearts, then a wave, plus a time-of-day hello. */
  function pixelStartupGreeting() {
    if (!PIX.active) return false;
    const now = performance.now();
    stopPixelRead();
    PIX.sleeping = false;
    PIX.walking = false;
    PIX.held = false;
    PIX.falling = false;
    PIX.nomUntil = 0;
    PIX.annoyUntil = 0; PIX.annoyStart = 0;
    PIX.headPatUntil = 0; PIX.headPatStart = 0; PIX.headPatPoint = null; PIX.headPatLeanX = 0; PIX.headPatLeanY = 0;
    PIX.pullUntil = 0; PIX.pullStart = 0;
    PIX.duo = false; PIX.duoTalking = false;
    PIX.launchWaveUntil = 0;
    PIX.greetStart = now;
    PIX.greetUntil = now + 3400;
    const pool = personaList('pixelStartup', pixelStartupPool());
    const line = pick(pool.length ? pool : allPixelStartupLines());
    pixelSay(line, { duration: 3000 });
    if (window.desktop && typeof window.desktop.pixelTouch === 'function') {
      try { window.desktop.pixelTouch(); } catch (e) { /* ignore */ }
    }
    return true;
  }

  /** Claude sitting down on the taskbar with her open book in her lap.
      The animation runs on its own when she is idle for a while, and can be
      toggled from her pixel right-click menu. */
  function stopPixelRead(opts = {}) {
    if (!PIX.reading) return;
    PIX.reading = false;
    PIX.readUntil = 0;
    PIX.readStart = 0;
    if (window.desktop && typeof window.desktop.pixelHoldClear === 'function') {
      try { window.desktop.pixelHoldClear(); } catch (e) { /* ignore */ }
    }
    if (!opts.noSchedule && PIX.active) {
      PIX.readAt = performance.now() + 15000 + Math.random() * 12000;
    }
  }
  function startPixelRead(opts = {}) {
    if (!PIX.active || !isClaude() || PIX.reading) return false;
    if (PIX.held || PIX.falling || PIX.chatOpen) return false;
    const now = performance.now();
    PIX.sleeping = false;
    PIX.walking = false;
    PIX.nomUntil = 0;
    PIX.waveUntil = 0;
    stopPixelGreet();
    PIX.headPatUntil = 0; PIX.headPatLeanX = 0; PIX.headPatLeanY = 0;
    PIX.reactUntil = 0; PIX.reactFace = null;
    PIX.reading = true;
    PIX.readStart = now;
    const dur = opts.duration || (opts.auto ? (11500 + Math.random() * 5500) : 14500);
    PIX.readUntil = now + dur;
    PIX.readAt = 0;
    if (window.desktop && typeof window.desktop.pixelHold === 'function') {
      try { window.desktop.pixelHold(dur + 700); } catch (e) { /* ignore */ }
    }
    if (opts.touch) {
      if (window.desktop && typeof window.desktop.pixelTouch === 'function') {
        try { window.desktop.pixelTouch(); } catch (e) { /* ignore */ }
      }
      S.lastAction = Date.now();
      S.idleSince = Date.now();
    }
    if (opts.line !== false) {
      pixelSay(pixelReadLine(), { duration: 2400 });
    }
    return true;
  }

  /* ---- spawnable pixel props (v1.15.0): Claude's bookshelf + Moe's pool ---- */
  function isPixelSwimming(now) {
    if (!PIX.active || !isMoe() || !S.pool) return false;
    if (PIX.held || PIX.falling || PIX.sleeping || PIX.chatOpen || PIX.walking) return false;
    if (PIX.nomUntil && now < PIX.nomUntil) return false;
    if (PIX.annoyUntil && now < PIX.annoyUntil) return false;
    if (PIX.headPatUntil && now < PIX.headPatUntil) return false;
    return true;
  }
  function pixelPoolLine() { return pick(personaList('pixelPool', PIXEL_POOL_LINES)); }

  /** Tell main which props this pixel companion has out and where the
      world-anchored bookshelf overlay should exist. */
  function syncPixelProps() {
    if (!window.desktop) return;
    try {
      if (typeof window.desktop.pixelPropState === 'function') {
        window.desktop.pixelPropState({
          pool: isMoe() && !!S.pool,
          bookshelf: isClaude() && !!S.bookshelf,
          telescope: isGemini() && !!S.telescope,
        });
      }
      if (typeof window.desktop.pixelShelf === 'function') {
        window.desktop.pixelShelf(isClaude() && !!S.bookshelf);
      }
      if (typeof window.desktop.pixelTelescope === 'function') {
        window.desktop.pixelTelescope(isGemini() && !!S.telescope);
      }
      if (typeof window.desktop.appWatch === 'function') {
        window.desktop.appWatch(S.appAwareness !== false);
      }
    } catch (e) { /* ignore */ }
  }

  /** Spawn / put away Claude's little bookshelf. The shelf is a world-anchored
      overlay window in main, so it stays put until despawned; Claude walks over
      to it to pull out a new book. */
  function pixelSetBookshelf(on) {
    on = !!on;
    S.bookshelf = on;
    if (!PIX.active) { saveState(); return; }
    const now = performance.now();
    wake(false);
    PIX.sleeping = false;
    PIX.walking = false;
    PIX.nomUntil = 0;
    PIX.headPatUntil = 0; PIX.headPatLeanX = 0; PIX.headPatLeanY = 0;
    PIX.waveUntil = now + 1100;
    stopPixelRead();
    PIX.pullUntil = 0; PIX.pullStart = 0;
    if (!on) PIX.atShelf = false;
    if (window.desktop && typeof window.desktop.pixelShelf === 'function') {
      try { window.desktop.pixelShelf(on); } catch (e) { /* ignore */ }
    }
    if (on) {
      // in the desktop app main schedules the walk-to-shelf + pull itself;
      // the browser preview keeps the local auto-pull timer
      PIX.pullAt = (window.desktop && window.desktop.isDesktop) ? 0 : now + 700;
      pixelSay(pick(PIXEL_SHELF_LINES), { duration: 2300 });
    } else {
      PIX.pullAt = 0;
      pixelSay(pick(PIXEL_SHELF_PACK_LINES), { duration: 2200 });
    }
    saveState();
  }

  /** Claude pulls a new book off her bookshelf: a 1.9 s reach / tug / hug
      animation, a fresh cover colour for her hugged and reading book, a line
      naming the book, and a reading break scheduled right afterwards. */
  function startShelfPull(opts = {}) {
    if (!PIX.active || !isClaude() || !S.bookshelf) return false;
    if (PIX.held || PIX.falling || PIX.chatOpen || PIX.sleeping) return false;
    const now = performance.now();
    if (PIX.pullUntil && now < PIX.pullUntil) return false;
    stopPixelRead();
    PIX.nomUntil = 0; PIX.waveUntil = 0;
    stopPixelGreet();
    PIX.headPatUntil = 0; PIX.headPatLeanX = 0; PIX.headPatLeanY = 0;
    PIX.reactUntil = 0; PIX.reactFace = null;
    const cur = Math.round(clamp(Number(S.book) || 0, 0, CLAUDE_BOOKS.length - 1));
    let next = Math.floor(Math.random() * CLAUDE_BOOKS.length);
    if (next === cur) next = (next + 1 + Math.floor(Math.random() * (CLAUDE_BOOKS.length - 1))) % CLAUDE_BOOKS.length;
    S.book = next;
    saveState();
    PIX.pullStart = now;
    PIX.pullUntil = now + 1900;
    PIX.pullBook = next;
    PIX.pullAt = now + 24000 + Math.random() * 16000;
    PIX.readAt = PIX.pullUntil + 2200;   // settle down with the new book afterwards
    if (window.desktop && typeof window.desktop.pixelHold === 'function') {
      try { window.desktop.pixelHold(2400); } catch (e) { /* ignore */ }
    }
    if (opts.touch) {
      if (window.desktop && typeof window.desktop.pixelTouch === 'function') {
        try { window.desktop.pixelTouch(); } catch (e) { /* ignore */ }
      }
      S.lastAction = Date.now();
      S.idleSince = Date.now();
    }
    pixelSay(bookPullLine(CLAUDE_BOOKS[next]), { duration: 2600 });
    return true;
  }

  /** Spawn / put away Gemini's little telescope. Like the bookshelf it is a
      world-anchored overlay window in main, so it stays put where it was
      spawned; Gemini walks over to it to stargaze. */
  function pixelSetTelescope(on) {
    on = !!on;
    S.telescope = on;
    if (!PIX.active) { saveState(); return; }
    const now = performance.now();
    wake(false);
    PIX.sleeping = false;
    PIX.walking = false;
    PIX.nomUntil = 0;
    PIX.headPatUntil = 0; PIX.headPatLeanX = 0; PIX.headPatLeanY = 0;
    stopPixelRead();
    stopPixelGreet();
    PIX.waveUntil = now + 1100;
    PIX.lookUntil = 0; PIX.lookStart = 0;
    if (!on) PIX.atTelescope = false;
    if (window.desktop && typeof window.desktop.pixelTelescope === 'function') {
      try { window.desktop.pixelTelescope(on); } catch (e) { /* ignore */ }
    }
    if (on) {
      // in the desktop app main schedules the walk-to-telescope + look itself;
      // the browser preview keeps the local auto-look timer
      PIX.lookAt = (window.desktop && window.desktop.isDesktop) ? 0 : now + 700;
      pixelSay(pick(PIXEL_TELESCOPE_SPAWN_LINES), { duration: 2300 });
    } else {
      PIX.lookAt = 0;
      pixelSay(pick(PIXEL_TELESCOPE_PACK_LINES), { duration: 2200 });
    }
    saveState();
  }

  /** Gemini looks through her telescope: a ~2.9 s stargazing animation with
      shifting stars, a shooting star, a star-line and a scheduled next look. */
  function startTelescopeLook(opts = {}) {
    if (!PIX.active || !isGemini() || !S.telescope) return false;
    if (PIX.held || PIX.falling || PIX.chatOpen || PIX.sleeping) return false;
    const now = performance.now();
    if (PIX.lookUntil && now < PIX.lookUntil) return false;
    stopPixelRead();
    PIX.nomUntil = 0; PIX.waveUntil = 0;
    stopPixelGreet();
    PIX.headPatUntil = 0; PIX.headPatLeanX = 0; PIX.headPatLeanY = 0;
    PIX.reactUntil = 0; PIX.reactFace = null;
    PIX.atTelescope = true;
    PIX.lookStart = now;
    PIX.lookUntil = now + 2900;
    PIX.lookAt = now + 24000 + Math.random() * 16000;
    if (window.desktop && typeof window.desktop.pixelHold === 'function') {
      try { window.desktop.pixelHold(3400); } catch (e) { /* ignore */ }
    }
    if (opts.touch) {
      if (window.desktop && typeof window.desktop.pixelTouch === 'function') {
        try { window.desktop.pixelTouch(); } catch (e) { /* ignore */ }
      }
      S.lastAction = Date.now();
      S.idleSince = Date.now();
    }
    pixelSay(pick(PIXEL_TELESCOPE_LOOK_LINES), { duration: 2800 });
    return true;
  }

  /** Spawn / drain Moe's little inflatable pool. While it is out she stays at
      it (main's walker is held) and paddles around inside it. */
  function pixelSetPool(on) {
    on = !!on;
    S.pool = on;
    if (window.desktop && typeof window.desktop.pixelPropState === 'function') {
      try { window.desktop.pixelPropState({ pool: on, bookshelf: false }); } catch (e) { /* ignore */ }
    }
    if (!PIX.active) { saveState(); return; }
    const now = performance.now();
    wake(false);
    PIX.sleeping = false;
    PIX.nomUntil = 0;
    PIX.headPatUntil = 0; PIX.headPatLeanX = 0; PIX.headPatLeanY = 0;
    PIX.waveUntil = now + 1100;
    if (on) {
      PIX.walking = false;
      PIX.poolHoldAt = now + 5000;
      if (window.desktop && typeof window.desktop.pixelHold === 'function') {
        try { window.desktop.pixelHold(7000); } catch (e) { /* ignore */ }
      }
      pixelSay(pick(PIXEL_POOL_SPAWN_LINES), { duration: 2300 });
    } else {
      PIX.poolHoldAt = 0;
      pixelSay(pick(PIXEL_POOL_PACK_LINES), { duration: 2200 });
    }
    saveState();
  }

  /** Feeding her plankton in pixel mode: wakes her, plays the munching
      animation with little teal specks, raises fullness/bond and says a line. */
  function pixelHeadpatAt(clientX, clientY, opts = {}) {
    if (!PIX.active) return;
    wake(false);
    cancelGreeting();
    stopPixelRead();
    PIX.sleeping = false;
    PIX.falling = false;
    PIX.walking = false;
    PIX.waveUntil = 0;
    stopPixelGreet();
    PIX.nomUntil = 0;
    const now = performance.now();
    PIX.headPatStart = now;
    PIX.headPatUntil = now + 1900;
    pixelReact('headpat', 1900);
    if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
      PIX.headPatPoint = { x: clientX, y: clientY };
    } else if (!PIX.headPatPoint) {
      const cv = el.pixelCanvas;
      const r = cv ? cv.getBoundingClientRect() : null;
      PIX.headPatPoint = r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height * 0.2 } : null;
    }
    const patLists = charLists();
    const line = pick(personaList('pat', patLists ? patLists.pixelHeadpat : CLAUDE_LISTS.pixelHeadpat));
    S.lastAction = Date.now();
    S.idleSince = Date.now();
    addBond(1);
    addMessage('moe', line);
    saveState();
    refreshStats();
    pixelSay(line, { duration: 2800 });
    if (window.desktop && typeof window.desktop.pixelTouch === 'function') {
      try { window.desktop.pixelTouch(); } catch (e) { /* ignore */ }
    }
  }

  function pixelFeedPlankton() {
    if (!PIX.active) return;
    if (!isMoe()) { pixelHeadpatAt(); return; }
    wake(false);
    cancelGreeting();
    stopPixelRead();
    PIX.sleeping = false;
    PIX.falling = false;
    PIX.walking = false;
    PIX.waveUntil = 0;
    stopPixelGreet();
    PIX.nomUntil = performance.now() + 1500;
    pixelReact('plankton', 1600);
    const line = pick(personaList('pixelPlankton', PIXEL_PLANKTON_LINES));
    S.fed = clamp(S.fed + 2, 0, 10);
    S.lastAction = Date.now();
    S.idleSince = Date.now();
    bump(el.statFed);
    addBond(1);
    addMessage('moe', line);
    saveState();
    refreshStats();
    pixelSay(line, { duration: 2600 });
    if (window.desktop && typeof window.desktop.pixelTouch === 'function') {
      try { window.desktop.pixelTouch(); } catch (e) { /* ignore */ }
    }
  }

  /** Run an interaction chosen from the pixel pet's right-click menu. */
  function pixelMenuAction(act, arg) {
    if (!PIX.active || !el.body.classList.contains('pixel')) return;
    const now = performance.now();
    stopPixelGreet();
    const touch = () => {
      if (window.desktop && typeof window.desktop.pixelTouch === 'function') {
        try { window.desktop.pixelTouch(); } catch (e) { /* ignore */ }
      }
    };
    if (act === 'boop') {
      const wasAsleep = PIX.sleeping;
      stopPixelRead();
      PIX.sleeping = false;
      PIX.waveUntil = now + 900;
      pixelReact('boop', 1300);
      const line = wasAsleep ? pick(personaList('pixelWake', PIXEL_WAKE_LINES)) : pickPixelLine();
      pixelSay(line, { duration: 2600 });
      touch();
      return;
    }
    if (act === 'feed') {
      if (!isMoe()) {
        const pt = PIX.menuPoint;
        pixelHeadpatAt(pt && pt.x, pt && pt.y);
      } else {
        pixelFeedPlankton();
      }
      return;
    }
    if (act === 'headpat') {
      const pt = PIX.menuPoint;
      pixelHeadpatAt(pt && pt.x, pt && pt.y);
      return;
    }
    if (act === 'read') {
      if (!isClaude()) return;
      if (PIX.held || PIX.falling) return;
      if (PIX.reading) {
        stopPixelRead();
        touch();
        return;
      }
      startPixelRead({ touch: true });
      return;
    }
    if (act === 'chat') {
      if (PIX.chatOpen) closePixelChat();
      else { stopPixelRead(); PIX.sleeping = false; openPixelChat(); touch(); }
      return;
    }
    if (act === 'sleep') {
      stopPixelRead();
      if (PIX.sleeping) {
        PIX.sleeping = false;
        PIX.waveUntil = now + 900;
        pixelSay(pick(personaList('pixelWake', PIXEL_WAKE_LINES)), { duration: 2400 });
        touch();
      } else if (window.desktop && typeof window.desktop.pixelNap === 'function') {
        try { window.desktop.pixelNap(0); } catch (e) { /* ignore */ }
      }
      return;
    }
    if (act === 'outfit') {
      if (!isMoe()) return;
      stopPixelRead();
      const O = OUTFITS.find((o) => o.id === arg) || OUTFITS[0];
      applyOutfit(O.id, { silent: true });
      PIX.sleeping = false;
      PIX.waveUntil = now + 1100;
      const line = O.lines[Math.floor(Math.random() * O.lines.length)];
      pixelSay(line, { duration: 2600 });
      touch();
      return;
    }
    if (act === 'personality') {
      stopPixelRead();
      const P = PERSONALITIES.find((p) => p.id === arg) || PERSONALITIES[0];
      PIX.sleeping = false;
      PIX.waveUntil = now + 1000;
      applyPersonality(P.id);
      touch();
      return;
    }
    if (act === 'character') {
      if (!CHARACTERS.some((c) => c.id === arg)) return;
      stopPixelRead();
      // applyCharacter handles the pixel bubble + wave when pixel mode is active
      applyCharacter(arg);
      touch();
      return;
    }
    if (act === 'mischief') {
      // right-click toggle for "annoy me for attention"
      applyMischief(arg === undefined ? !S.mischief : arg === true || arg === 'on');
      touch();
      return;
    }
    if (act === 'appAware') {
      // right-click toggle for "React to what I'm doing"
      applyAppAwareness(arg === undefined ? !S.appAwareness : arg === true || arg === 'on');
      touch();
      return;
    }
    if (act === 'bookshelf') {
      if (!isClaude()) return;
      pixelSetBookshelf(!S.bookshelf);
      touch();
      return;
    }
    if (act === 'book') {
      if (!isClaude() || !S.bookshelf) return;
      touch();
      if (window.desktop && typeof window.desktop.pixelPullBook === 'function') {
        // main walks her to the shelf first, then sends `pixel-pull`
        try { window.desktop.pixelPullBook(); } catch (e) { /* ignore */ }
      } else {
        startShelfPull({ touch: true });
      }
      return;
    }
    if (act === 'telescope') {
      if (!isGemini()) return;
      pixelSetTelescope(!S.telescope);
      touch();
      return;
    }
    if (act === 'look') {
      if (!isGemini() || !S.telescope) return;
      touch();
      if (window.desktop && typeof window.desktop.pixelTelescopeLook === 'function') {
        // main walks her to the telescope first, then sends `pixel-look`
        try { window.desktop.pixelTelescopeLook(); } catch (e) { /* ignore */ }
      } else {
        startTelescopeLook({ touch: true });
      }
      return;
    }
    if (act === 'pool') {
      if (!isMoe()) return;
      pixelSetPool(!S.pool);
      touch();
      return;
    }
    if (act === 'swim') {
      if (!isMoe() || !S.pool) return;
      wake(false);
      PIX.sleeping = false; PIX.nomUntil = 0; PIX.waveUntil = now + 1000;
      pixelSay(pixelPoolLine(), { duration: 2300 });
      touch();
      return;
    }
    if (act === 'annoy') {
      // tap the taskbar right now: open something (default) or close the
      // foreground app/tab. A real misbehavior only when the toggle is on.
      pixelMischiefNow(arg === 'close' ? 'close' : 'open', { force: arg === 'force' });
      return;
    }
  }

  /* ---- pixel mischief: she taps the taskbar to open a tab/app or close the
     foreground app/tab when she wants attention (opt-in toggle) ---- */
  function pixelMischiefNow(kind, opts = {}) {
    if (!PIX.active || !el.body.classList.contains('pixel')) return false;
    if (!opts.force && !S.mischief) return false;
    if (PIX.held || PIX.falling || PIX.chatOpen) return false;
    const now = performance.now();
    if (PIX.annoyUntil && now < PIX.annoyUntil) return false;
    const action = kind === 'close' ? 'close' : 'open';
    stopPixelRead();
    PIX.sleeping = false;
    PIX.walking = false;
    PIX.nomUntil = 0;
    PIX.waveUntil = 0;
    stopPixelGreet();
    PIX.headPatUntil = 0; PIX.headPatLeanX = 0; PIX.headPatLeanY = 0;
    PIX.reactUntil = 0; PIX.reactFace = null;
    if (PIX.pullUntil) { PIX.pullUntil = 0; PIX.pullStart = 0; if (S.bookshelf) PIX.pullAt = performance.now() + 18000 + Math.random() * 10000; }
    PIX.annoyStart = now;
    PIX.annoyUntil = now + 1900;
    if (window.desktop && typeof window.desktop.pixelHold === 'function') {
      try { window.desktop.pixelHold(2600); } catch (e) { /* ignore */ }
    }
    if (window.desktop && typeof window.desktop.pixelTouch === 'function') {
      try { window.desktop.pixelTouch(); } catch (e) { /* ignore */ }
    }
    S.lastAction = Date.now();
    S.idleSince = Date.now();
    const fallback = action === 'close' ? PIXEL_ANNOY_CLOSE : PIXEL_ANNOY_OPEN;
    const lists = charLists();
    const charPool = lists ? (action === 'close' ? (lists.pixelAnnoyClose || fallback) : (lists.pixelAnnoyOpen || fallback)) : fallback;
    pixelSay(pick(charPool), { duration: 2400 });
    // perform the taskbar tap after the cursor graphic has landed on the
    // taskbar and "clicked" (~600 ms into the 1.9 s animation)
    if (window.desktop && typeof window.desktop.pixelMischief === 'function') {
      try { window.desktop.pixelMischief(action, 600); } catch (e) { /* ignore */ }
    }
    return true;
  }

  function pixelAmbientSay() {
    if (!PIX.active) return;
    clearTimeout(PIX.sayTimer);
    let next = 13000 + Math.random() * 16000;
    if (PIX.duo) {
      next = 5000;
    } else if (PIX.sleeping) {
      if (!PIX.held && !PIX.falling && !PIX.chatOpen) pixelSay(pick(personaList('pixelSleep', PIXEL_SLEEP_LINES)), { duration: 1900 });
      next = 8000 + Math.random() * 7000;
    } else if (PIX.reading) {
      if (!PIX.held && !PIX.falling && !PIX.chatOpen) pixelSay(pixelReadLine(), { duration: 2200 });
      next = 8000 + Math.random() * 6000;
    } else if (isPixelSwimming(performance.now())) {
      if (!PIX.held && !PIX.falling && !PIX.chatOpen) {
        pixelSay(Math.random() < 0.6 ? pixelPoolLine() : pickPixelLine(), { duration: 2200 });
      }
      next = 9000 + Math.random() * 7000;
    } else if (!PIX.held && !PIX.falling && !PIX.chatOpen) {
      pixelSay(pickPixelLine());
    }
    // pixelSay() may already have queued an ambient timer; replace it so only
    // one chain runs (no stray timers talking over reactions later)
    clearTimeout(PIX.sayTimer);
    PIX.sayTimer = setTimeout(pixelAmbientSay, next);
  }

  function pixelFrame(now) {
    if (!PIX.active) return;
    PIX.raf = requestAnimationFrame(pixelFrame);
    const t = now - PIX.startedAt;
    const held = PIX.held, falling = PIX.falling && !PIX.held;
    const sleeping = PIX.sleeping && !held && !falling;
    const walking = PIX.walking && !held && !falling && !sleeping;
    const claude = isClaude();
    const gemini = isGemini();
    const moe = isMoe();
    const pulling = claude && !held && !falling && !sleeping && !PIX.chatOpen && !!PIX.pullUntil && now < PIX.pullUntil;
    if (PIX.pullUntil && now >= PIX.pullUntil) { PIX.pullUntil = 0; PIX.pullStart = 0; }
    if (!claude && PIX.pullUntil) { PIX.pullUntil = 0; PIX.pullStart = 0; }
    if (PIX.lookUntil && now >= PIX.lookUntil) { PIX.lookUntil = 0; PIX.lookStart = 0; }
    if (!gemini && PIX.lookUntil) { PIX.lookUntil = 0; PIX.lookStart = 0; }
    const looking = gemini && !held && !falling && !sleeping && !PIX.chatOpen && !!PIX.lookUntil && now < PIX.lookUntil;
    if (PIX.greetUntil && now >= PIX.greetUntil) stopPixelGreet();
    // With her bookshelf out, Claude periodically reaches up, pulls a new book
    // off the shelf, and settles down to read it. In the desktop app main owns
    // the shelf location and walks her over to it (sending `pixel-pull`), so
    // the local timer is only used by the browser preview.
    const greetingNow = !!(PIX.greetUntil && now < PIX.greetUntil);
    if (!(window.desktop && window.desktop.isDesktop) && !PIX.duo && claude && S.bookshelf && !pulling && !PIX.reading && !held && !falling && !sleeping && !PIX.chatOpen && !PIX.walking && !greetingNow &&
        now >= (PIX.pullAt || 0) && now >= PIX.talkUntil && now >= PIX.headPatUntil) {
      startShelfPull({ auto: true });
    }
    // Browser-preview timer for Gemini's telescope (main drives the walk and
    // look timing in the desktop app).
    if (!(window.desktop && window.desktop.isDesktop) && !PIX.duo && gemini && S.telescope && !looking && !held && !falling && !sleeping && !PIX.chatOpen && !PIX.walking && !greetingNow &&
        now >= (PIX.lookAt || 0) && now >= PIX.talkUntil && now >= PIX.headPatUntil) {
      startTelescopeLook({ auto: true });
    }
    // Claude occasionally sits down on her own for a reading break when idle,
    // and stands back up / stops reading as soon as anything else happens.
    if (claude) {
      if (PIX.reading && (PIX.duo || held || falling || sleeping || PIX.chatOpen || now < PIX.headPatUntil || now >= PIX.readUntil)) {
        stopPixelRead();
      } else if (!PIX.reading && !PIX.duo && !held && !falling && !sleeping && !PIX.chatOpen && !PIX.walking && !pulling && !greetingNow &&
                 !(PIX.launchWaveUntil && now < PIX.launchWaveUntil) &&
                 now >= PIX.readAt && now >= PIX.talkUntil && now >= PIX.headPatUntil) {
        startPixelRead({ auto: true });
      }
    } else if (PIX.reading) {
      stopPixelRead();
    }
    const reading = claude && PIX.reading && !held && !falling && !sleeping;
    const annoying = !held && !falling && !sleeping && !PIX.chatOpen && !!PIX.annoyUntil && now < PIX.annoyUntil;
    // startup greeting: both arms up for the happy double hop, then a big wave
    const greeting = !held && !falling && !sleeping && !PIX.chatOpen && !reading && !annoying && !pulling && !!PIX.greetUntil && now < PIX.greetUntil;
    const greetT = greeting ? Math.round(now - PIX.greetStart) : -1;
    if (S.mischief) pixelMischiefTick(now);
    // With her pool out, Moe stays put and paddles around in it (main's walker
    // is held so the whole little pool scene stays in one spot on the desktop).
    if (moe && S.pool) {
      if (now >= (PIX.poolHoldAt || 0)) {
        PIX.poolHoldAt = now + 5000;
        if (!PIX.chatOpen && window.desktop && typeof window.desktop.pixelHold === 'function') {
          try { window.desktop.pixelHold(7000); } catch (e) { /* ignore */ }
        }
      }
    }
    const swimming = moe && S.pool && !held && !falling && !sleeping && !PIX.chatOpen && !PIX.walking && !greeting &&
      !(PIX.nomUntil && now < PIX.nomUntil) && !annoying && !(PIX.headPatUntil && now < PIX.headPatUntil);
    const hanging = moe && held && PIX.hang && !falling;
    const tailHanging = moe && held && PIX.tailHang && !falling;
    const dangling = hanging || tailHanging;
    const up = held || falling;
    const pickedUp = up;
    const step = walking ? Math.floor(t / 110) % 4 : 0;
    const talking = now < PIX.talkUntil;
    const launchWaving = !greeting && now < PIX.launchWaveUntil;
    const waving = talking || now < PIX.waveUntil || launchWaving;
    // while she is in the air she looks down and glances around; while reading
    // she looks down at her book and her eyes drift left/right across the lines
    const gazeH = pickedUp ? [0, -1, 0, 1][Math.floor(t / 420) % 4]
      : (pulling ? -1 : (reading ? [0, 1, 0, -1][Math.floor((now - PIX.readStart) / 800) % 4] : 0));
    const atTelescope = gemini && !!S.telescope && (looking || !!PIX.atTelescope);
    PIX.flip = PIX.dir > 0 && !pulling && !atTelescope;   // mirrored when heading right, so the tail trails behind her (away from the walking direction)
    PIX.hangPose = hanging;
    PIX.tailHangPose = tailHanging;
    if (el.pixelPet) el.pixelPet.classList.toggle('tail-hang', tailHanging);
    PIX.lookDown = pickedUp;
    PIX.gazeH = gazeH;
    PIX.tailSway = tailHanging ? Math.round(Math.sin(t / 270) * 3.4) : 0;
    PIX.outfit = claude ? 'claude' : (gemini ? 'gemini' : (S.outfit || 'maid'));
    const nomming = now < PIX.nomUntil && moe;
    const patting = !moe && !held && !falling && !sleeping && now < PIX.headPatUntil;
    let headLeanX = 0, headLeanY = 0;
    if (patting) {
      const cv = el.pixelCanvas;
      const r = cv ? cv.getBoundingClientRect() : null;
      if (r && r.width && r.height && PIX.headPatPoint) {
        const sx = ((PIX.headPatPoint.x - r.left) / r.width) * PIXEL_ART.W;
        const sy = ((PIX.headPatPoint.y - r.top) / r.height) * PIXEL_ART.H;
        const hx = PIX.flip ? PIXEL_ART.W - 19 : 19;
        let dx = sx - hx, dy = sy - 21;
        if (PIX.flip) dx = -dx;
        const len = Math.hypot(dx, dy);
        if (len < 2.5) { dx = 0; dy = -1; } else { dx /= len; dy /= len; }
        const prog = clamp((now - PIX.headPatStart) / 140, 0, 1);
        // The whole sprite leans (up to 2 art px sideways and 2 up; never down,
        // so her feet stay inside the 38x48 canvas).
        headLeanX = Math.round(dx * 2.4 * prog);
        headLeanY = Math.min(0, Math.round(dy * 1.8 * prog));
        if (!headLeanX && !headLeanY && prog > 0.3) headLeanY = -1;
      }
    }
    PIX.headPatLeanX = patting ? headLeanX : 0;
    PIX.headPatLeanY = patting ? headLeanY : 0;
    // the canvas grows a few extra rows while she hangs upside-down from her tail
    const needRows = tailHanging ? PIXEL_ART.H + TAIL_HANG_EXTRA : PIXEL_ART.H;
    if (el.pixelCanvas && (el.pixelCanvas.height !== needRows || el.pixelCanvas.width !== PIXEL_ART.W)) sizePixelCanvas(needRows);
    const pose = {
      character: claude ? 'claude' : (gemini ? 'gemini' : 'moe'),
      outfit: claude ? 'claude' : (gemini ? 'gemini' : (S.outfit || 'maid')),
      personality: S.personality || 'deredere',
      face: (PIX.reactUntil && now < PIX.reactUntil) ? PIX.reactFace : null,
      headPat: patting, headLeanX: PIX.headPatLeanX, headLeanY: PIX.headPatLeanY,
      headPatT: patting ? (now - PIX.headPatStart) : 0,
      read: reading, readT: reading ? (now - PIX.readStart) : 0,
      shelf: claude && !!S.bookshelf && (pulling || !!PIX.atShelf),
      pull: pulling ? Math.max(0, Math.round(now - PIX.pullStart)) : -1,
      book: currentBook(),
      telescope: atTelescope,
      lookT: looking ? Math.max(0, Math.round(now - PIX.lookStart)) : -1,
      pool: moe && !!S.pool,
      swim: swimming,
      swimT: t,
      annoy: annoying ? Math.round(now - PIX.annoyStart) : -1,
      walk: walking, step,
      held: held, fall: falling, sleep: sleeping,
      hang: hanging,
      tailHang: tailHanging,
      tailExtra: tailHanging ? TAIL_HANG_EXTRA : 0,
      sway: dangling ? Math.round(Math.sin(t / 210)) : 0,
      tailSway: PIX.tailSway,
      lookDown: pickedUp,
      gazeH,
      zz: sleeping ? Math.floor(t / 620) % 3 : 0,
      flip: PIX.flip,
      greetT,
      armUp: (held || falling) ? (dangling ? null : 'both')
        : (greeting ? ((greetT < 1100 || (greetT >= 1620 && greetT < 2200)) ? 'both' : 'wave')
          : ((waving && !reading && !annoying && !pulling && !atTelescope) ? 'wave' : null)),
      // (Claude keeps her book hugged unless both hands are busy being held up)
      waveOff: (greeting || waving) ? (Math.floor((greeting ? greetT : t) / 150) % 2 ? 1 : -1) : 0,
      talk: talking && (Math.floor(t / 130) % 2 === 0),
      nom: nomming ? ((Math.floor(now / 140) % 4) + 1) : 0,
      blink: sleeping || now < PIX.blinkUntil,
      bob: sleeping ? ((t % 3200) > 2800 ? 1 : 0) : (walking ? (step % 2 === 1 ? 1 : 0) : ((t % 1900) > 1650 ? 1 : 0)),
      tail: (held || falling) ? (hanging ? 1 : -2) : (swimming ? [0, 1, 0, -1][Math.floor(t / 220) % 4] : (sleeping ? 1 : (walking ? [0, -1, 0, 1][step] : (talking ? [1, 0, -1, 0][Math.floor(t / 190) % 4] : (Math.floor(t / 650) % 4) - 1)))),
    };
    if (PIX.ctx) PIXEL_ART.draw(PIX.ctx, pose);
    PIX.armUp = pose.armUp || null;
    PIX.waveOff = pose.waveOff || 0;
    // remember where the tail actually sits this frame (wag + body bob/lift), so
    // a tail grab can shift the window to keep that exact spot under the cursor
    PIX.tailOffset = pose.tail || 0;
    PIX.bodyLift = (up ? -1 : (pose.bob ? 1 : 0)) + (sleeping ? 4 : 0);
    if (!pose.blink && now >= PIX.blinkAt) { PIX.blinkUntil = now + 110; PIX.blinkAt = now + 2400 + Math.random() * 3400; }
  }

  /** Size the pixel canvas on whole device pixels so every art pixel stays crisp.
      Art pixels are shown at ~3.33 CSS px (a little smaller than the old 4x),
      rounded to an integer number of device pixels for the current display scale. */
  function sizePixelCanvas(rows) {
    const cv = el.pixelCanvas;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    const n = Math.max(2, Math.round(10 * dpr / 3));   // device px per art pixel
    const hRows = rows || (PIX.tailHangPose ? PIXEL_ART.H + TAIL_HANG_EXTRA : PIXEL_ART.H);
    PIX.scale = n;
    cv.width = PIXEL_ART.W;
    cv.height = hRows;
    cv.style.width = (PIXEL_ART.W * n / dpr) + 'px';
    cv.style.height = (hRows * n / dpr) + 'px';
    // the bubble / chat box use this to sit right above her head
    document.documentElement.style.setProperty('--px-canvas-h', (hRows * n / dpr) + 'px');
    PIX.ctx = cv.getContext('2d');
    if (PIX.ctx) PIX.ctx.imageSmoothingEnabled = false;
  }

  function startPixelEngine() {
    if (!el.pixelCanvas) return;
    PIX.active = true;
    PIX.ctx = el.pixelCanvas.getContext('2d');
    sizePixelCanvas();
    PIX.startedAt = performance.now();
    PIX.launchWaveStart = PIX.startedAt;
    PIX.launchWaveUntil = PIX.startedAt + 2600;   // little hello wave when pixel mode launches
    PIX.greetStart = 0; PIX.greetUntil = 0;
    PIX.perched = false; PIX.perchTitle = ''; PIX.perchAt = 0; PIX.armUp = null; PIX.waveOff = 0;
    PIX.walking = false; PIX.held = false; PIX.falling = false; PIX.hover = false;
    PIX.sleeping = false; PIX.chatOpen = false; PIX.lastClickAt = 0;
    PIX.hang = false; PIX.hangPose = false; PIX.tailHang = false; PIX.tailHangPose = false; PIX.grab = ''; PIX.lookDown = false; PIX.gazeH = 0;
    PIX.talkUntil = 0; PIX.waveUntil = 0; PIX.nomUntil = 0; PIX.blinkUntil = 0; PIX.blinkAt = PIX.startedAt + 1700;
    PIX.headPatUntil = 0; PIX.headPatStart = 0; PIX.headPatPoint = null; PIX.headPatLeanX = 0; PIX.headPatLeanY = 0; PIX.menuPoint = null;
    PIX.reading = false; PIX.readUntil = 0; PIX.readStart = 0;
    PIX.readAt = PIX.startedAt + 11000 + Math.random() * 6000;
    PIX.annoyUntil = 0; PIX.annoyStart = 0;
    PIX.mischiefAt = PIX.startedAt + 22000 + Math.random() * 16000;
    PIX.pullUntil = 0; PIX.pullStart = 0; PIX.pullBook = 0;
    PIX.pullAt = PIX.startedAt + (S.bookshelf ? 5000 : 0);
    PIX.poolHoldAt = 0;
    PIX.atShelf = false; PIX.duo = false; PIX.duoTalking = false;
    PIX.reactUntil = 0; PIX.reactFace = null;
    PIX.lastAppReact = null;
    if (el.pixelBubble) el.pixelBubble.classList.remove('show');
    if (el.pixelPet) el.pixelPet.classList.remove('tail-hang');
    el.body.classList.remove('chat-open');
    if (el.pixelChat) el.pixelChat.hidden = true;
    cancelAnimationFrame(PIX.raf);
    PIX.raf = requestAnimationFrame(pixelFrame);
    clearTimeout(PIX.sayTimer); clearTimeout(PIX.clickTimer);
    PIX.sayTimer = setTimeout(pixelAmbientSay, 8000 + Math.random() * 7000);
  }

  function stopPixelEngine() {
    PIX.active = false;
    cancelAnimationFrame(PIX.raf); PIX.raf = 0;
    clearTimeout(PIX.sayTimer); clearTimeout(PIX.bubbleTimer); clearTimeout(PIX.clickTimer);
    hidePixelBubble();
    PIX.walking = false; PIX.held = false; PIX.falling = false; PIX.hover = false;
    PIX.sleeping = false; PIX.chatOpen = false; PIX.lastClickAt = 0;
    PIX.hang = false; PIX.hangPose = false; PIX.tailHang = false; PIX.tailHangPose = false; PIX.grab = ''; PIX.lookDown = false; PIX.gazeH = 0;
    PIX.nomUntil = 0;
    PIX.launchWaveStart = 0; PIX.launchWaveUntil = 0; PIX.greetStart = 0; PIX.greetUntil = 0;
    PIX.perched = false; PIX.perchTitle = ''; PIX.perchAt = 0; PIX.armUp = null; PIX.waveOff = 0;
    PIX.headPatUntil = 0; PIX.headPatStart = 0; PIX.headPatPoint = null; PIX.headPatLeanX = 0; PIX.headPatLeanY = 0; PIX.menuPoint = null;
    PIX.reading = false; PIX.readUntil = 0; PIX.readStart = 0; PIX.readAt = 0;
    PIX.annoyUntil = 0; PIX.annoyStart = 0;
    PIX.pullUntil = 0; PIX.pullStart = 0; PIX.pullAt = 0;
    PIX.poolHoldAt = 0;
    PIX.atShelf = false; PIX.duo = false; PIX.duoTalking = false;
    PIX.reactUntil = 0; PIX.reactFace = null;
    if (window.desktop && typeof window.desktop.pixelShelf === 'function') {
      try { window.desktop.pixelShelf(false); } catch (e) { /* ignore */ }
    }
    if (el.pixelPet) el.pixelPet.classList.remove('tail-hang');
    el.body.classList.remove('chat-open');
    if (el.pixelChat) el.pixelChat.hidden = true;
  }

  function applyPixel(on, opts = {}) {
    on = !!on;
    if (!on && IS_BUDDY) {
      if (window.desktop && typeof window.desktop.pixelLeave === 'function') {
        try { window.desktop.pixelLeave(); } catch (e) { /* ignore */ }
      }
      return;
    }
    const was = el.body.classList.contains('pixel');
    if (on === was) return;
    if (on) {
      if (el.settingsModal && !el.settingsModal.hidden) el.settingsModal.hidden = true;
      el.body.classList.remove('compact');
      el.body.classList.add('pixel');
      hideSpeech();
      startPixelEngine();
      if (window.desktop && typeof window.desktop.setPixel === 'function' && !opts.noBridge) {
        try { window.desktop.setPixel(true); } catch (e) { /* ignore */ }
      }
      syncPixelProps();
      if (!opts.silent) {
        setTimeout(() => {
          if (el.body.classList.contains('pixel')) pixelSay(`Pixel mode! Tiny ${charName()} will patrol the bottom of your screen — drag her around if you like! ✨`, { duration: 4200 });
        }, 350);
      }
    } else {
      el.body.classList.remove('pixel');
      PIX.chatOpen = false;
      stopPixelEngine();
      if (window.desktop && typeof window.desktop.setPixel === 'function' && !opts.noBridge) {
        try { window.desktop.setPixel(false); } catch (e) { /* ignore */ }
      }
      if (!opts.toCompact) applyCompact(false, { silent: true });
    }
    requestAnimationFrame(() => { positionSpeech(); updateHead(); });
  }

  /* ---- pixel-mode mini chat: double-click the sprite to open a little chat
     box right above her without leaving the tiny pixel pet mode ---- */
  function pixelChatTyping(on) {
    if (!el.pixelChatLog) return;
    const old = el.pixelChatLog.querySelector('.pixel-chat-msg.typing');
    if (old) old.remove();
    if (!on) return;
    const d = document.createElement('div');
    d.className = 'pixel-chat-msg moe typing';
    d.innerHTML = '<i></i><i></i><i></i>';
    el.pixelChatLog.appendChild(d);
    el.pixelChatLog.scrollTop = el.pixelChatLog.scrollHeight;
  }
  function pixelChatMirror(who, text) {
    if (!PIX.chatOpen || !el.pixelChatLog) return;
    pixelChatTyping(false);
    const d = document.createElement('div');
    d.className = 'pixel-chat-msg ' + (who === 'user' ? 'user' : 'moe');
    d.textContent = text;
    el.pixelChatLog.appendChild(d);
    while (el.pixelChatLog.children.length > 40) el.pixelChatLog.removeChild(el.pixelChatLog.firstChild);
    el.pixelChatLog.scrollTop = el.pixelChatLog.scrollHeight;
  }
  function syncPixelChatFromLog() {
    if (!el.pixelChatLog) return;
    el.pixelChatLog.innerHTML = '';
    const nodes = el.chatLog ? Array.from(el.chatLog.querySelectorAll('.msg:not(.typing)')).slice(-14) : [];
    for (const n of nodes) {
      const who = n.classList.contains('user') ? 'user' : 'moe';
      const txt = n.querySelector('.msg-text');
      const d = document.createElement('div');
      d.className = 'pixel-chat-msg ' + who;
      d.textContent = txt ? txt.textContent : n.textContent;
      el.pixelChatLog.appendChild(d);
    }
    if (document.getElementById('typingMsg')) pixelChatTyping(true);
    el.pixelChatLog.scrollTop = el.pixelChatLog.scrollHeight;
  }
  function openPixelChat() {
    if (!PIX.active || !el.body.classList.contains('pixel') || !el.pixelChat) return;
    if (PIX.chatOpen) { if (el.pixelChatInput) el.pixelChatInput.focus(); return; }
    stopPixelRead();
    PIX.chatOpen = true;
    PIX.sleeping = false;
    hidePixelBubble();
    el.body.classList.add('chat-open');
    el.pixelChat.hidden = false;
    syncPixelChatFromLog();
    if (window.desktop && typeof window.desktop.pixelTouch === 'function') {
      try { window.desktop.pixelTouch(); } catch (e) { /* ignore */ }
    }
    if (window.desktop && typeof window.desktop.pixelChat === 'function') {
      try { window.desktop.pixelChat(true); } catch (e) { /* ignore */ }
    }
    setTimeout(() => {
      if (PIX.chatOpen && el.pixelChatInput) { try { el.pixelChatInput.focus(); } catch (e) { /* ignore */ } }
    }, 90);
  }
  function closePixelChat(opts = {}) {
    if (!PIX.chatOpen) return;
    PIX.chatOpen = false;
    el.body.classList.remove('chat-open');
    if (el.pixelChat) el.pixelChat.hidden = true;
    if (el.pixelChatInput) { try { el.pixelChatInput.blur(); } catch (e) { /* ignore */ } el.pixelChatInput.value = ''; }
    PIX.hover = false;
    if (!opts.noBridge && window.desktop && typeof window.desktop.pixelChat === 'function') {
      try { window.desktop.pixelChat(false); } catch (e) { /* ignore */ }
    }
  }

  function pixelWalkTo(dir, dist, speed) {
    if (window.desktop && typeof window.desktop.pixelWalk === 'function') {
      try { window.desktop.pixelWalk(dir, dist, speed); } catch (e) { /* ignore */ }
    }
  }

  function isPixelHeadPoint(clientX, clientY) {
    const cv = el.pixelCanvas;
    if (!cv) return false;
    const r = cv.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const ax = ((clientX - r.left) / r.width) * PIXEL_ART.W;
    const ay = ((clientY - r.top) / r.height) * PIXEL_ART.H;
    const ax0 = PIX.flip ? PIXEL_ART.W - ax : ax;
    const nx = (ax0 - 19) / 15;
    const ny = (ay - 18.5) / 14.5;
    return (nx * nx + ny * ny) <= 1;
  }

  /** Dragging the pixel sprite: pick her up, drop her, click to boop. */
  function wirePixelPet() {
    const cv = el.pixelCanvas;
    if (!cv) return;
    // keep the art pixels crisp if the window moves to a display with another scale
    window.addEventListener('resize', () => { if (PIX.active) sizePixelCanvas(); });
    let press = null;
    cv.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !PIX.active) return;
      // did the user grab her by the ahoge (the loose strand on top of her
      // head) or by her whale tail? Both are special pick-up spots where she
      // ends up dangling from the grabbed part instead of held normally.
      const r = cv.getBoundingClientRect();
      let grab = '';
      let shiftX = 0;
      let shiftY = 0;
      if (r.width > 0 && r.height > 0) {
        const ax = ((e.clientX - r.left) / r.width) * PIXEL_ART.W;
        const ay = ((e.clientY - r.top) / r.height) * PIXEL_ART.H;
        const ax0 = PIX.flip ? PIXEL_ART.W - ax : ax;   // un-mirror to the unflipped art coords
        // the winter beanie and summer sun hat cover her ahoge, so there is
        // nothing to grab up there for those outfits; Claude has neither an
        // ahoge nor a whale tail (she is simply picked up normally)
        const hasAhoge = isMoe() && S.outfit !== 'winter' && S.outfit !== 'summer';
        const byAhoge = hasAhoge && ax0 >= 15.5 && ax0 <= 25.5 && ay >= -1 && ay <= 8.5;
        const byTail = isMoe() && ay >= 29.5 && ay <= 48 && (
          ay <= 37.5 ? (ax0 >= 30.5 && ax0 <= 38) : (ax0 >= 26 && ax0 <= 36.5)
        );
        grab = byAhoge ? 'ahoge' : (byTail ? 'tail' : '');
        if (grab === 'tail') {
          // The tail is drawn on her right at rows 32+ (plus its wag and her
          // body bob). She flips upside down when held by it and the tail is
          // redrawn centred at the top of the canvas (row 0, middle column),
          // on a canvas that temporarily grows TAIL_HANG_EXTRA rows taller
          // upward, so shift the window down by the tail's height plus those
          // extra rows and sideways by the grab's offset from the middle —
          // then the tail stays right under the cursor while her body swings
          // below it, with the longer tail clearly visible above her.
          shiftY = (32 + TAIL_HANG_EXTRA + (PIX.tailOffset || 0) + (PIX.bodyLift || 0)) * (r.height / PIXEL_ART.H);
          shiftX = e.clientX - (r.left + r.width / 2);
        }
      }
      press = { x: e.screenX, y: e.screenY, cx: e.clientX, cy: e.clientY, dragging: false, wasSleeping: PIX.sleeping, grab, shiftX, shiftY };
      PIX.grab = grab;
      PIX.hang = grab === 'ahoge';
      PIX.tailHang = false;   // flips once the drag actually starts (see pointermove)
      PIX.headPatUntil = 0; PIX.headPatLeanX = 0; PIX.headPatLeanY = 0;
      stopPixelRead();
      stopPixelGreet();
      PIX.launchWaveUntil = 0;
      PIX.annoyUntil = 0; PIX.annoyStart = 0;
      PIX.pullUntil = 0; PIX.pullStart = 0;
      PIX.reactUntil = 0; PIX.reactFace = null;
      try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      PIX.held = true; PIX.walking = false; PIX.falling = false;
      hidePixelBubble();
      if (window.desktop && typeof window.desktop.pixelHold === 'function') {
        try { window.desktop.pixelHold(700); } catch (err) { /* ignore */ }
      }
      // any touch wakes her up and restarts the 40 s nap timer
      if (window.desktop && typeof window.desktop.pixelTouch === 'function') {
        try { window.desktop.pixelTouch(); } catch (err) { /* ignore */ }
      }
    });
    cv.addEventListener('pointermove', (e) => {
      if (!press) return;
      const dx = e.screenX - press.x, dy = e.screenY - press.y;
      if (!press.dragging && !PIX.chatOpen && Math.sqrt(dx * dx + dy * dy) > 4) {
        press.dragging = true;
        clearTimeout(PIX.clickTimer);
        if (press.grab === 'tail') PIX.tailHang = true;
        if (window.desktop && window.desktop.dragStart) window.desktop.dragStart(press.shiftX || 0, press.shiftY);
        // she always has a little something to say when she is picked up
        PIX.waveUntil = 0;
        pixelSay(press.grab === 'ahoge' ? pick(PIXEL_AHOGE_LINES) : (press.grab === 'tail' ? pick(PIXEL_TAIL_LINES) : pick(personaList('pixelPickup', PIXEL_PICKUP_LINES))), { duration: 2400 });
      }
      if (press.dragging && window.desktop && window.desktop.dragMove) window.desktop.dragMove();
    });
    const finish = (e) => {
      if (!press) return;
      const wasDrag = press.dragging;
      const wasAsleep = press.wasSleeping;
      const clickX = e && Number.isFinite(e.clientX) ? e.clientX : press.cx;
      const clickY = e && Number.isFinite(e.clientY) ? e.clientY : press.cy;
      const wasHead = !isMoe() && !wasDrag && isPixelHeadPoint(clickX, clickY);
      press = null;
      PIX.grab = '';
      PIX.hang = false;
      PIX.tailHang = false;
      if (wasDrag) {
        PIX.held = false; PIX.falling = true;
        if (window.desktop && window.desktop.dragEnd) window.desktop.dragEnd();
        // main sends `pixel-land` when she lands (on the taskbar or on a window
        // tab); this timer is only a browser-preview safety net
        setTimeout(() => { PIX.falling = false; }, 2600);
      } else {
        PIX.held = false;
        PIX.waveUntil = performance.now() + 900;
        const now = performance.now();
        const isDouble = now - PIX.lastClickAt < 420;
        PIX.lastClickAt = now;
        clearTimeout(PIX.clickTimer);
        if (isDouble) {
          // double left click: open (or close) the little chat box above her
          PIX.lastClickAt = 0;
          if (wasAsleep) PIX.sleeping = false;
          if (PIX.chatOpen) closePixelChat(); else openPixelChat();
        } else {
          // a single click boops her — wait a moment in case a second click follows.
          // For Claude, a single click on her head is a headpat instead: she
          // leans her head toward the cursor with happy eyes and a blush.
          PIX.clickTimer = setTimeout(() => {
            if (wasHead) { pixelHeadpatAt(clickX, clickY); return; }
            const line = wasAsleep ? pick(personaList('pixelWake', PIXEL_WAKE_LINES)) : pickPixelLine();
            PIX.waveUntil = performance.now() + 900;
            pixelReact('boop', 1300);
            pixelSay(line, { duration: 2600 });
          }, 230);
        }
      }
    };
    // right-click opens a native menu of every pixel-pet interaction: boop,
    // feed plankton (Moe) / headpat (Claude), chat, nap/wake, outfits,
    // personality and window actions
    cv.addEventListener('contextmenu', (e) => {
      if (!PIX.active) return;
      e.preventDefault();
      if (PIX.held || PIX.falling) return;
      PIX.menuPoint = { x: e.clientX, y: e.clientY };
      if (window.desktop && typeof window.desktop.pixelMenu === 'function') {
        try {
          window.desktop.pixelMenu({
            character: S.character,
            name: charName(),
            outfit: S.outfit,
            personality: S.personality,
            sleeping: !!PIX.sleeping,
            chatOpen: !!PIX.chatOpen,
            reading: !!PIX.reading,
            mischief: !!S.mischief,
            appAwareness: S.appAwareness !== false,
            bookshelf: !!S.bookshelf,
            pool: !!S.pool,
            telescope: !!S.telescope,
            characters: CHARACTERS.map((c) => ({ id: c.id, name: c.title, emoji: c.emoji })),
            outfits: character().outfit ? OUTFITS.map((o) => ({ id: o.id, name: o.name, emoji: o.emoji })) : [],
            personalities: PERSONALITIES.map((p) => ({ id: p.id, name: p.name, emoji: p.emoji })),
          });
        } catch (err) { /* ignore */ }
      }
    });
    cv.addEventListener('pointerup', finish);
    cv.addEventListener('pointercancel', () => {
      if (press && press.dragging && window.desktop && window.desktop.dragEnd) window.desktop.dragEnd();
      press = null; PIX.held = false; PIX.falling = false; PIX.hang = false; PIX.tailHang = false; PIX.grab = '';
    });
    // Only the sprite itself catches the mouse in pixel mode; the transparent
    // space around her stays click-through to the desktop. While the mini chat
    // is open the whole window is interactive instead (main handles that).
    document.addEventListener('mousemove', (e) => {
      if (!PIX.active || !el.body.classList.contains('pixel')) return;
      if (PIX.headPatUntil && performance.now() < PIX.headPatUntil && !isMoe()) {
        PIX.headPatPoint = { x: e.clientX, y: e.clientY };
      }
      if (PIX.held || PIX.falling || PIX.chatOpen) return;
      const r = cv.getBoundingClientRect();
      const inside = r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (inside !== PIX.hover) {
        PIX.hover = inside;
        if (window.desktop && typeof window.desktop.setPixelInteractive === 'function') {
          try { window.desktop.setPixelInteractive(inside); } catch (err) { /* ignore */ }
        }
      }
    }, { passive: true });
  }

  /* =========================================================================
     EVENT WIRING
     ========================================================================= */
  function wireEvents() {
    // action buttons
    el.actionBtns.forEach((b) => b.addEventListener('click', () => doAction(b.dataset.act)));

    // focus card
    el.btnFocusStop.addEventListener('click', () => {
      if (S.focus.active) stopFocus();
      else hideFocusCard();
    });

    // chips
    el.chips.addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      sendUserText(chip.dataset.say);
      el.chatInput.focus();
    });

    // composer
    el.composer.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = el.chatInput.value;
      el.chatInput.value = '';
      sendUserText(v);
    });

    // pixel-mode mini chat (opened with a double click on the sprite)
    if (el.pixelChatForm) {
      el.pixelChatForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = el.pixelChatInput ? el.pixelChatInput.value : '';
        if (el.pixelChatInput) el.pixelChatInput.value = '';
        if (window.desktop && typeof window.desktop.pixelTouch === 'function') {
          try { window.desktop.pixelTouch(); } catch (err) { /* ignore */ }
        }
        sendUserText(v);
        if (el.pixelChatInput) el.pixelChatInput.focus();
      });
    }
    if (el.pixelChatClose) el.pixelChatClose.addEventListener('click', () => closePixelChat());

    // titlebar
    el.btnSound.addEventListener('click', () => { applySound(!S.sound); if (S.sound) sfx.play('click'); });
    el.btnTheme.addEventListener('click', () => { applyTheme(S.theme === 'day' ? 'night' : 'day'); sfx.play('click'); });
    if (el.btnPixel) el.btnPixel.addEventListener('click', () => applyPixel(!el.body.classList.contains('pixel')));
    el.btnCompact.addEventListener('click', () => applyCompact(!el.body.classList.contains('compact')));

    // settings
    el.btnSettings.addEventListener('click', openSettings);
    el.btnSettingsClose.addEventListener('click', closeSettings);
    el.btnSettingsDone.addEventListener('click', closeSettings);
    el.settingsModal.addEventListener('click', (e) => { if (e.target === el.settingsModal) closeSettings(); });
    if (el.btnCloseX) el.btnCloseX.addEventListener('click', closeClosePrompt);
    if (el.btnCloseCancel) el.btnCloseCancel.addEventListener('click', closeClosePrompt);
    if (el.btnCloseTray) el.btnCloseTray.addEventListener('click', () => closePromptAction('tray'));
    if (el.btnCloseQuit) el.btnCloseQuit.addEventListener('click', () => closePromptAction('quit'));
    if (el.closeModal) el.closeModal.addEventListener('click', (e) => { if (e.target === el.closeModal) closeClosePrompt(); });
    el.btnReset.addEventListener('click', () => { if (window.confirm(`Reset ${charName()}? This clears your bond level, snacks and chat history.`)) resetAll(); });
    if (el.charGrid) {
      el.charGrid.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-v]');
        if (!b) return;
        if (b.dataset.v === S.character) { sfx.play('click'); return; }
        applyCharacter(b.dataset.v);
      });
    }

    el.segTheme.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { applyTheme(b.dataset.v); sfx.play('click'); } });
    el.segSize.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { applySize(b.dataset.v); sfx.play('pop'); } });
    el.segSound.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { applySound(b.dataset.v === 'on'); if (S.sound) sfx.play('sparkle'); } });
    el.segTop.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (!(window.desktop && typeof window.desktop.setAlwaysOnTop === 'function')) {
        toast('Always-on-top is available in the desktop app (DeepSeek Moe.bat)');
        return;
      }
      applyAlwaysOnTop(b.dataset.v === 'on');
      sfx.play('click');
    });
    el.segCompact.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { S.startCompact = b.dataset.v === 'on'; syncSeg(el.segCompact, b.dataset.v); saveState(); sfx.play('click'); } });
    if (el.segStartup) el.segStartup.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      setLaunchAtStartup(b.dataset.v === 'on');
      sfx.play('click');
    });
    if (el.segMischief) el.segMischief.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { applyMischief(b.dataset.v === 'on'); sfx.play('click'); } });
    if (el.segAppAware) el.segAppAware.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { applyAppAwareness(b.dataset.v === 'on'); sfx.play('click'); } });
    if (el.personaGrid) {
      el.personaGrid.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-v]');
        if (!b) return;
        if (b.dataset.v === S.personality) { sfx.play('click'); return; }
        applyPersonality(b.dataset.v);
      });
    }
    if (el.outfitGrid) {
      el.outfitGrid.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-v]');
        if (!b) return;
        if (b.dataset.v === S.outfit) { sfx.play('click'); return; }
        applyOutfit(b.dataset.v);
      });
    }
    el.setName.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); closeSettings(); } });
    el.setName.addEventListener('change', () => {
      const v = el.setName.value.trim().slice(0, 20);
      if (v && v !== S.name) setUserName(v, true);
    });

    // ---- optional DeepSeek AI settings
    if (el.aiPresets) {
      el.aiPresets.addEventListener('click', async (e) => {
        const b = e.target.closest('.ai-chip'); if (!b) return;
        const p = AI_PROVIDERS[b.dataset.provider]; if (!p) return;
        await setAi({ model: p.model, baseUrl: p.baseUrl });
        sfx.play('click');
        if (b.dataset.provider === 'ollama') {
          setAiStatus('Local Ollama selected — no key needed. Press “Test connection”.', 'busy');
        } else if (!AI.hasKey) {
          setAiStatus('Now paste your key for this provider, then press “Test connection”.', 'busy');
          if (el.aiKey) el.aiKey.focus();
        } else {
          setAiStatus('Provider switched — press “Test connection” to check the saved key.', 'busy');
        }
      });
    }
    el.segAi.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (!AI.available) { toast('AI chat is available in the desktop app.'); return; }
      await setAi({ enabled: b.dataset.v === 'on' });
      sfx.play('click');
      if (AI.enabled && !AI.hasKey && AI.needsKey !== false) setAiStatus('Pick a provider above, paste its API key, then press “Test connection”.', 'busy');
      else setAiStatus('', '');
    });
    el.btnAiKeyEye.addEventListener('click', () => {
      el.aiKey.type = el.aiKey.type === 'password' ? 'text' : 'password';
    });
    el.aiKey.addEventListener('change', () => { saveAiKeyFromInput(); });
    el.aiKey.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); saveAiKeyFromInput(); }
    });
    el.aiModel.addEventListener('change', () => { if (el.aiModel.value.trim()) setAi({ model: el.aiModel.value }); sfx.play('click'); });
    el.aiModel.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (el.aiModel.value.trim()) setAi({ model: el.aiModel.value }); }
    });
    el.aiBase.addEventListener('change', () => { setAi({ baseUrl: el.aiBase.value }); });
    if (el.btnAiModels) {
      el.btnAiModels.addEventListener('click', async () => {
        if (!AI.available) { setAiStatus('Only available in the desktop app.', 'bad'); return; }
        await saveAiKeyFromInput();
        if (el.aiBase.value.trim() && el.aiBase.value.trim() !== AI.baseUrl) await setAi({ baseUrl: el.aiBase.value });
        if (!AI.hasKey && AI.needsKey !== false) { setAiStatus('Enter your API key first.', 'bad'); return; }
        el.btnAiModels.disabled = true;
        setAiStatus('Fetching the model list from ' + aiProviderHost() + '…', 'busy');
        const res = await aiFetchModels();
        el.btnAiModels.disabled = false;
        if (!res || !res.ok) { setAiStatus('✗ ' + aiErrorText(res || { code: 'empty' }), 'bad'); return; }
        let msg = '✓ ' + aiProviderHost() + ' offers ' + res.models.length + ' models';
        if (res.models.includes(AI.model)) {
          msg += ' — “' + AI.model + '” is still on the list.';
        } else {
          const old = AI.model;
          const pick = pickAiModel(res.models, old);
          if (pick) {
            await setAi({ model: pick });
            if (el.aiModel) el.aiModel.value = pick;
            msg += ' — “' + old + '” is gone, so ' + charName() + ' switched to “' + pick + '”.';
          }
        }
        setAiStatus(msg + ' Open the Model box to pick another.', 'ok');
        sfx.play('click');
      });
    }
    el.btnAiTest.addEventListener('click', async () => {
      if (!AI.available) { setAiStatus('Only available in the desktop app.', 'bad'); return; }
      await saveAiKeyFromInput();
      if (el.aiModel.value.trim() && el.aiModel.value.trim() !== AI.model) await setAi({ model: el.aiModel.value });
      if (el.aiBase.value.trim() && el.aiBase.value.trim() !== AI.baseUrl) await setAi({ baseUrl: el.aiBase.value });
      if (!AI.hasKey && AI.needsKey !== false) { setAiStatus('Enter your API key first.', 'bad'); return; }
      let res = await runAiTest();
      // Retired model name? Ask the provider what it offers today and retry once.
      if (aiModelGone(res)) {
        const old = AI.model;
        setAiStatus('“' + old + '” is no longer offered — fetching the current model list…', 'busy');
        const list = await aiFetchModels();
        if (list && list.ok) {
          const pick = pickAiModel(list.models, old);
          if (pick && pick !== old) {
            await setAi({ model: pick });
            if (el.aiModel) el.aiModel.value = pick;
            setAiStatus('Switched to “' + pick + '”, testing again…', 'busy');
            res = await runAiTest();
          }
        }
      }
      if (res && res.ok) {
        const peek = String(res.content || '').replace(/\s+/g, ' ').slice(0, 48);
        setAiStatus('✓ Connected — ' + (res.model || AI.model) + ' replied: “' + peek + '”', 'ok');
        sfx.play('sparkle');
      } else {
        setAiStatus('✗ ' + aiErrorText(res), 'bad');
      }
    });

    // pointer tracking for head follow
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', resetHead);
    window.addEventListener('blur', resetHead);

    // any interaction wakes a sleeping Moe
    document.addEventListener('pointerdown', (e) => {
      S.idleSince = Date.now();
      if (S.sleeping && !e.target.closest('.modal')) wake(true);
    }, { capture: true, passive: true });

    // keyboard
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable);
      if (e.key === 'Escape') {
        if (el.closeModal && !el.closeModal.hidden) { closeClosePrompt(); return; }
        if (!el.settingsModal.hidden) { closeSettings(); return; }
        if (el.body.classList.contains('pixel')) {
          if (PIX.chatOpen) { closePixelChat(); return; }
          if (IS_BUDDY) {
            if (window.desktop && typeof window.desktop.pixelLeave === 'function') { try { window.desktop.pixelLeave(); } catch (e) { /* ignore */ } }
            return;
          }
          applyPixel(false); return;
        }
        if (el.body.classList.contains('compact')) { applyCompact(false); return; }
        if (typing) e.target.blur();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const map = { p: 'pat', h: 'hug', b: 'boop', s: 'snack', k: 'plankton', g: 'play', f: 'focus' };
      if (map[k]) { e.preventDefault(); doAction(map[k]); return; }
      if (k === 'x') { applyPixel(!el.body.classList.contains('pixel')); return; }
      if (k === 'c') { applyCompact(!el.body.classList.contains('compact')); return; }
      if (k === 't') { applyTheme(S.theme === 'day' ? 'night' : 'day'); return; }
      if (k === 'm') { applySound(!S.sound); return; }
      if (k === 'w') { wake(true); return; }
    });

    // keep things positioned on resize
    window.addEventListener('resize', () => {
      positionSpeech();
      updateHead();
    });

    // save on exit
    window.addEventListener('beforeunload', saveState);
    window.addEventListener('pagehide', saveState);
    document.addEventListener('visibilitychange', () => { if (document.hidden) saveState(); });

    // right-click the Focus button to change the session length
    const focusBtn = el.actionBtns.find((b) => b.dataset.act === 'focus');
    if (focusBtn) {
      focusBtn.title = `Start a focus session (${S.focusDur} min) · right-click to change length`;
      focusBtn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const opts = [15, 25, 45, 60];
        S.focusDur = opts[(opts.indexOf(S.focusDur) + 1) % opts.length];
        focusBtn.title = `Start a focus session (${S.focusDur} min) · right-click to change length`;
        saveState();
        toast(`⏳ Focus session length: ${S.focusDur} minutes`);
        sfx.play('click');
      });
    }

    // compact-mode expand button (only visible in compact mode)
    const expand = document.createElement('button');
    expand.className = 'expand-btn';
    expand.id = 'btnExpand';
    expand.title = 'Open chat & full panel (Esc)';
    expand.setAttribute('aria-label', 'Open chat and full panel');
    expand.innerHTML = '<span aria-hidden="true">💬</span><span>Chat</span>';
    expand.addEventListener('click', () => applyCompact(false));
    $('.stage-col').appendChild(expand);
  }

  /* =========================================================================
     BOOT
     ========================================================================= */
  async function boot() {
    grabDom();
    loadState();
    if (IS_BUDDY) {
      // second pixel companion window: show the other character, but keep
      // persisting the primary window's chosen character in shared storage
      PRIMARY_SAVED_CHAR = S.character;
      S.character = BUDDY_CHAR;
      S.personality = (S.personalities && S.personalities[BUDDY_CHAR]) || defaultPersonalityFor(BUDDY_CHAR);
    }

    // move the character SVG into the stage host
    el.stageHost.appendChild(el.moeSvg);

    // initial character state
    el.char.dataset.eyes = 'normal';
    el.char.dataset.mouth = 'open';
    el.char.dataset.blush = 'soft';
    if (S.energy <= 0) { S.sleeping = true; applyState('sleep'); playMotion('sleep', 0); startZzz(); }
    else applyState('idle');

    // apply saved settings
    applyTheme(S.theme);
    applySize(S.size);
    applySound(S.sound);
    applyAlwaysOnTop(S.alwaysOnTop);
    applyMischief(S.mischief);
    applyAppAwareness(S.appAwareness);
    applyPersonality(S.personality, { silent: true });
    applyOutfit(S.outfit, { silent: true });
    applyCharacter(S.character, { silent: true });
    el.setName.value = S.name === 'friend' ? '' : S.name;

    // wire everything up
    wireEvents();
    setupDesktop();
    wireCharacterDrag();
    wirePixelPet();
    loadAiConfig();

    // restore chat or greet (the buddy window stays quiet and shares storage)
    if (!IS_BUDDY) {
      const restored = restoreChat();
      if (!restored) greetUser(true);
      else if (!S.sleeping) {
        setTimeout(() => { playMotion('wave', 1500); sfx.play('pop'); }, 500);
      }
    }

    // Start in the mode the user chose (pixel pet / compact / full panel). The
    // desktop shell keeps the saved window mode; the full panel is the fallback
    // when the page is opened directly in a browser.
    let modeInfo = null;
    if (IS_BUDDY) {
      applyPixel(true, { silent: true, noBridge: true });
    } else {
      if (window.desktop && typeof window.desktop.getMode === 'function') {
        try { modeInfo = await window.desktop.getMode(); } catch (e) { modeInfo = null; }
      }
      if (modeInfo && modeInfo.pixel) {
        applyPixel(true, { silent: true, noBridge: true });
        if (modeInfo.startup) {
          // launched by Windows sign-in ("Launch at startup"): special greeting
          setTimeout(() => {
            if (PIX.active && el.body.classList.contains('pixel')) pixelStartupGreeting();
          }, 520);
        }
      } else {
        applyCompact(!!S.startCompact && !!window.desktop, { silent: true });
      }
    }

    // desktop bridge may want to know we're ready
    if (window.desktop && typeof window.desktop.ready === 'function') {
      try {
        window.desktop.ready({ compact: el.body.classList.contains('compact'), pixel: el.body.classList.contains('pixel'), alwaysOnTop: S.alwaysOnTop });
      } catch (e) { /* ignore */ }
    }

    refreshStats();
    S.lastDecay = Date.now();
    S.lastFedDecay = Date.now();
    if (!IS_BUDDY) {
      S.idleTimer = setInterval(idleTick, 1000);
      refreshLaunchAtStartup();
    }

    // expose a tiny API for the desktop shell / debugging
    window.Moe = {
      state: S,
      doAction, say, wake, fallAsleep, startFocus, stopFocus, applyCompact, applyPixel, applyTheme, applySize,
      aiActive, refreshAi: loadAiConfig, sendUserText, openIntent: parseOpenIntent,
      aiPickModel: pickAiModel, aiModelGone, aiProviders: () => AI_PROVIDERS,
      aiPrompt: () => aiSystemPrompt(),
      personalities: PERSONALITIES.map((p) => ({ id: p.id, name: p.name, emoji: p.emoji, blurb: p.blurb, face: p.face || null, reactions: p.reactions || null })),
      personalityPackage: (id) => {
        const pk = PERSONA_PACKS[id];
        return pk ? { greet: pk.greet, pat: pk.pat, idle: pk.idle, pixelIdle: pk.pixelIdle, switch: pk.switch } : null;
      },
      getPersonality: () => S.personality,
      setPersonality: (id) => applyPersonality(id, { silent: true }),
      characters: CHARACTERS.map((c) => ({ id: c.id, name: c.name, title: c.title, emoji: c.emoji, blurb: c.blurb })),
      getCharacter: () => S.character,
      setCharacter: (id) => applyCharacter(id, { silent: true }),
      outfitLines: (id) => { const O = OUTFITS.find((o) => o.id === id); return O ? O.lines.slice() : null; },
      outfits: OUTFITS.map((o) => ({ id: o.id, name: o.name, emoji: o.emoji, blurb: o.blurb })),
      getOutfit: () => S.outfit,
      setOutfit: (id) => applyOutfit(id, { silent: true }),
      openClosePrompt, closeClosePrompt, closePromptAction,
      pixelSay, pixelWalk: pixelWalkTo, pixelLines: PIXEL_LINES,
      pixelLaunchWave: () => startPixelLaunchWave(2600),
      pixelStartup: pixelStartupGreeting,
      pixelStartupLines: allPixelStartupLines(),
      pixelPerchLines: PIXEL_PERCH_LINES.concat(CLAUDE_LISTS.pixelPerch, GEMINI_LISTS.pixelPerch),
      getLaunchAtStartup: refreshLaunchAtStartup,
      setLaunchAtStartup,
      openPixelChat, closePixelChat, pixelSleepLines: PIXEL_SLEEP_LINES, pixelWakeLines: PIXEL_WAKE_LINES,
      pixelPickupLines: PIXEL_PICKUP_LINES, pixelAhogeLines: PIXEL_AHOGE_LINES, pixelTailLines: PIXEL_TAIL_LINES,
      pixelPlanktonLines: PIXEL_PLANKTON_LINES, pixelMenuAction,
      claudePixelHeadpatLines: CLAUDE_LISTS.pixelHeadpat,
      geminiPixelHeadpatLines: GEMINI_LISTS.pixelHeadpat,
      geminiPixelPickupLines: GEMINI_LISTS.pixelPickup,
      claudePixelReadLines: CLAUDE_LISTS.pixelRead,
      pixelAnnoyLines: {
        open: CLAUDE_LISTS.pixelAnnoyOpen.concat(GEMINI_LISTS.pixelAnnoyOpen, PIXEL_ANNOY_OPEN),
        close: CLAUDE_LISTS.pixelAnnoyClose.concat(GEMINI_LISTS.pixelAnnoyClose, PIXEL_ANNOY_CLOSE),
      },
      pixelMischiefNow,
      getMischief: () => !!S.mischief,
      setMischief: (on) => applyMischief(on),
      getAppAwareness: () => S.appAwareness !== false,
      setAppAwareness: (on) => applyAppAwareness(on),
      appReact: (info) => appReactNow(info || {}, { source: 'api' }),
      appReactLines: (companionId, category, personality) => appLinePool(companionId, category, personality).slice(),
      pixelJealous: (reason, rival) => pixelJealousReact(reason, rival),
      pixelJealousLines: (reason, rival) => personaList(jealousPoolKey(reason), []).map((l) => fillVars(l, { rival: rival || '{rival}' })).slice(),
      appReactCategories: () => ['aiOwn', 'aiRival', 'coding', 'game', 'video', 'social'],
      pixelBooks: CLAUDE_BOOKS.map((b) => ({ id: b.id, author: b.author, short: b.short })),
      pixelPoolLines: PIXEL_POOL_SPAWN_LINES.concat(PIXEL_POOL_LINES, PIXEL_POOL_PACK_LINES),
      pixelShelfLines: PIXEL_SHELF_LINES,
      pixelTelescopeLines: PIXEL_TELESCOPE_SPAWN_LINES.concat(PIXEL_TELESCOPE_LOOK_LINES, PIXEL_TELESCOPE_PACK_LINES, PIXEL_TELESCOPE_IDLE_LINES),
      pixelTelescopeLookLines: PIXEL_TELESCOPE_LOOK_LINES,
      pixelTelescopeSpawnLines: PIXEL_TELESCOPE_SPAWN_LINES,
      pixelTelescopePackLines: PIXEL_TELESCOPE_PACK_LINES,
      currentBook: () => currentBook().short,
      pixelSetBookshelf, pixelSetPool, pixelSetTelescope,
      pixelPullBook: () => {
        if (window.desktop && typeof window.desktop.pixelPullBook === 'function') {
          try { window.desktop.pixelPullBook(); } catch (e) { /* ignore */ }
        } else {
          startShelfPull({ touch: true });
        }
      },
      pixelTelescopeLook: () => {
        if (window.desktop && typeof window.desktop.pixelTelescopeLook === 'function') {
          try { window.desktop.pixelTelescopeLook(); } catch (e) { /* ignore */ }
        } else {
          startTelescopeLook({ touch: true });
        }
      },
      isBuddy: IS_BUDDY,
      headpatState: () => ({ active: performance.now() < HEADPAT.until, until: HEADPAT.until }),
      faceState: () => ({
        eyes: C.face.eyes, mouth: C.face.mouth, blush: C.face.blush, brows: C.face.brows,
        state: S.state, personality: S.personality,
        data: { eyes: el.char.dataset.eyes, mouth: el.char.dataset.mouth, blush: el.char.dataset.blush, brows: el.char.dataset.brows },
      }),
      claudeLines: CLAUDE_PACK,
      geminiLines: GEMINI_PACK,
      applyCharacter,
      pixelState: () => ({
        active: PIX.active, walking: PIX.walking, dir: PIX.dir, held: PIX.held, falling: PIX.falling,
        sleeping: PIX.sleeping, chatOpen: PIX.chatOpen, outfit: PIX.outfit || 'maid',
        character: S.character || 'moe', personality: S.personality || 'deredere',
        reaction: (PIX.reactUntil && performance.now() < PIX.reactUntil) ? PIX.reactFace : null,
        hang: !!PIX.hangPose, ahogeGrab: PIX.grab === 'ahoge', tailHang: !!PIX.tailHangPose, tailGrab: PIX.grab === 'tail', lookDown: !!PIX.lookDown, gazeH: PIX.gazeH || 0, tailSway: PIX.tailSway || 0,
        nom: !!(PIX.nomUntil && performance.now() < PIX.nomUntil),
        headPat: !!(PIX.headPatUntil && performance.now() < PIX.headPatUntil),
        headPatLeanX: PIX.headPatLeanX || 0, headPatLeanY: PIX.headPatLeanY || 0,
        reading: !!PIX.reading,
        readT: PIX.reading ? Math.round(performance.now() - PIX.readStart) : 0,
        readUntil: PIX.readUntil || 0,
        readAt: PIX.readAt || 0,
        annoy: !!(PIX.annoyUntil && performance.now() < PIX.annoyUntil),
        annoyT: (PIX.annoyUntil && performance.now() < PIX.annoyUntil) ? Math.round(performance.now() - PIX.annoyStart) : 0,
        mischief: !!S.mischief,
        appAwareness: S.appAwareness !== false,
        appReact: PIX.lastAppReact ? Object.assign({}, PIX.lastAppReact) : null,
        jealous: PIX.lastJealous ? Object.assign({}, PIX.lastJealous) : null,
        shelf: !!S.bookshelf,
        pull: !!(PIX.pullUntil && performance.now() < PIX.pullUntil),
        pullT: (PIX.pullUntil && performance.now() < PIX.pullUntil) ? Math.round(performance.now() - PIX.pullStart) : 0,
        book: currentBook().id, bookTitle: currentBook().short,
        bookIdx: Math.round(clamp(Number(S.book) || 0, 0, CLAUDE_BOOKS.length - 1)),
        pool: !!S.pool,
        swim: isPixelSwimming(performance.now()),
        swimT: isPixelSwimming(performance.now()) ? Math.round(performance.now() - PIX.startedAt) : 0,
        telescope: !!S.telescope,
        look: !!(PIX.lookUntil && performance.now() < PIX.lookUntil),
        lookT: (PIX.lookUntil && performance.now() < PIX.lookUntil) ? Math.round(performance.now() - PIX.lookStart) : 0,
        lookAt: PIX.lookAt || 0,
        atTelescope: !!PIX.atTelescope,
        prop: isClaude() ? (S.bookshelf ? 'bookshelf' : '')
          : (isMoe() && S.pool ? 'pool' : (isGemini() && S.telescope ? 'telescope' : '')),
        atShelf: !!PIX.atShelf, shelfDraw: !!(isClaude() && S.bookshelf && (PIX.pullUntil && performance.now() < PIX.pullUntil || PIX.atShelf)),
        telescopeDraw: !!(isGemini() && S.telescope && ((PIX.lookUntil && performance.now() < PIX.lookUntil) || PIX.atTelescope)),
        duo: !!PIX.duo, duoTalking: !!PIX.duoTalking, buddy: IS_BUDDY,
        launchWave: !!(PIX.active && PIX.launchWaveUntil && performance.now() < PIX.launchWaveUntil && !PIX.held && !PIX.falling),
        greeting: !!(PIX.active && PIX.greetUntil && performance.now() < PIX.greetUntil && !PIX.held && !PIX.falling),
        greetT: (PIX.greetUntil && performance.now() < PIX.greetUntil) ? Math.round(performance.now() - PIX.greetStart) : 0,
        greetState: (PIX.greetUntil && performance.now() < PIX.greetUntil) ? (PIX.greetStart || 0) : 0,
        armUp: PIX.armUp || null, waveOff: PIX.waveOff || 0,
        perched: !!PIX.perched, perchTitle: PIX.perchTitle || '',
        hover: PIX.hover, scale: PIX.scale, flip: !!PIX.flip,
        bubble: !!(el.pixelBubble && el.pixelBubble.classList.contains('show')),
        bubbleText: el.pixelBubble ? el.pixelBubble.textContent : '',
      }),
    };
  }

  /** Click-through overlay window that draws only a world-anchored prop
      (Claude's bookshelf) at the same pixel scale as the pet canvases. */
  function bootProp() {
    document.documentElement.classList.add('is-desktop');
    document.body.classList.add('prop');
    const cv = document.getElementById('pixelCanvas');
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    const n = Math.max(2, Math.round(10 * dpr / 3));
    cv.width = PIXEL_ART.W;
    cv.height = PIXEL_ART.H;
    cv.style.width = (PIXEL_ART.W * n / dpr) + 'px';
    cv.style.height = (PIXEL_ART.H * n / dpr) + 'px';
    cv.style.pointerEvents = 'none';
    const ctx = cv.getContext('2d');
    if (ctx) ctx.imageSmoothingEnabled = false;
    PIXEL_ART.drawProp(ctx, PROP_KIND);
  }

  if (PROP_KIND) bootProp();
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
