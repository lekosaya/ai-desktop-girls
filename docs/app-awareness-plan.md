# App awareness — design plan (shipped in v1.20.0; cooldowns removed in v1.21.0)

> **Status (v1.21.0):** phase 1 is implemented — local foreground watcher
> (`assets/app-watcher.ps1`), main classifier + own/rival logic, **no reaction
> cooldowns (v1.21.0 — only renderer quiet states like the nap/sleep blocker hold
> a reaction back)**,
> Settings toggle + pixel-menu checkbox ("React to what I'm doing 🖥️"), base line
> packs for all three companions × six categories plus personality overrides
> (including yandere rival-AI jealousy lines), duo follow-up support, and a
> synthetic smoke check (`app awareness`) with capture
> `docs/screenshot-pixel-app-react.png`. See the README developer notes for the
> exact APIs. Remaining ideas (phase 2/3) are listed in §6 below.

A deeper interaction layer for the pixel companions: instead of only reacting to pats,
snacks and the occasional taskbar mischief, the girls **notice what you open** and
comment in character. Everything stays local — no network, no screenshots, no typing
captured. Only the foreground window's process name and title are read, and never
written to disk or logs.

## 1. What the user sees

Examples (each has several variants per companion and per personality):

| You open | Moe (DeepSeek) | Claude | Gemini |
| --- | --- | --- | --- |
| DeepSeek app / DeepSeek Harness | "That's my home turf! What are we building today?" | "Oh, DeepSeek? A solid choice — say hi to Moe for me." | "DeepSeek, hm? I wonder what they're reasoning about over there." |
| Claude app | "Claude, huh? She's clever… don't replace me, okay?" | "Hey, that's my app! Let me peek at what you're making." | "Claude's visiting? Give her my regards." |
| Gemini app | "Gemini? Make sure you still come back and chat with me." | "Gemini's up — she's a star at this, literally." | "That's my app! Need a hand with whatever you're planning?" |
| Codex / ChatGPT | "Another AI assistant? I'm still your favourite, right?" | "Codex… I hope it's writing tests for me." | "Oh, another AI helper. The more the merrier, I suppose!" |
| VS Code / Cursor / JetBrains / terminal | "Ooh, what are you working on?" | "What are you building? I'd love to hear about it." | "A coding window! What's the project about?" |
| A game | "Ooh, a game! Can I watch from down here?" | "Gaming time? Don't forget to stretch now and then." | "What game is that? It looks fun!" |
| YouTube / Twitch / Netflix | "Ooh, what are we watching?" | "A video break? May I watch over your shoulder?" | "What are we watching? Put on something cozy!" |

**Yandere mode** is the sharpest: rival AI apps get jealous, possessive comments —
e.g. Moe seeing Claude: *"Why are you using Claude instead of me? …I'm right here, you
know."* — and even games/YouTube get a *"without me?"* flavour. **Tsundere** denies
interest (*"Hmph. It's not like I was watching what you opened."*); **Deredere** is warm
and curious; the other personalities keep their usual tone.

- Reactions use the existing pixel speech bubble (`pixelSay`), last ~3–4 s, and never
  interrupt a chat, a headpat, stargazing, a nap, or a duo conversation.
- In duo mode the owner of the app can speak first and the guest may chime in.
- Opening the companions' own app (e.g. Moe seeing DeepSeek) feels like home turf;
  a rival AI app triggers the "choice in AI usage" reaction, which is the core of
  the request.

## 2. Detection — local foreground-app watcher (main process)

New helper `assets/app-watcher.ps1` (started by `electron/main.js` only while pixel
mode is active and the feature is on; killed when leaving pixel mode / quitting):

- Polls every 2.5 s with Win32 `GetForegroundWindow`, `GetWindowThreadProcessId`,
  `GetWindowText` + `Get-Process` for process name / description.
- Prints one line per change: `<pid>\t<processName>\t<windowTitle>`.
- No screenshots, no key capture, no reading of window content, no network. Titles are
  only held in memory long enough to classify; ignored for privacy unless they match
  a small allow-list of sites (YouTube etc.).
- Skips its own process, `DeepSeek Moe`, Electron pet windows and empty/known shell
  windows (taskbar, Program Manager, Start menu).

Main parses the line and runs `classifyApp({ proc, title })` → `{ appId, category,
label, isOwn, isRival }`:

| Category | Detection examples |
| --- | --- |
| `ai-own` / `ai-rival` | `DeepSeek`, `DeepSeek Harness` / `claude`, `Codex`, `ChatGPT`, `Gemini` apps, and browser tabs whose title names those products |
| `coding` | VS Code, Cursor, Windsurf, JetBrains IDEs, Visual Studio, Sublime, Notepad++, Windows Terminal, PowerShell/cmd, GitHub Desktop |
| `game` | Steam and a curated list of common game executables + full-screen game windows (configurable ignore/allow lists) |
| `video` | Browser titles matching YouTube, Twitch, Netflix, Disney+, Prime Video |
| `social` | Discord, Twitter/X, Reddit, TikTok, Instagram (optional, keep comments light) |
| `ignored` | Explorer, taskbar, Settings, this app, companions, system dialogs |

## 3. Reaction scheduling (main + renderer)

- **Transitions, no cooldowns (v1.21.0):** react whenever the foreground app *changes*
  to a new relevant app — immediate repeats of the same app and quick category flips
  are all allowed (v1.20.0's 45 s global / 180 s category+app cooldowns were removed).
- **Quiet conditions:** no reaction during the first 8 s after pixel mode opens /
  startup greeting, while held, falling, **napping (the one blocker kept with the
  cooldown removal)**, chatting (mini chat or duo chat), reading, pulling a book,
  stargazing, or mischief. Skip if the pet is hidden to tray
  or on another display than the foreground window? (default: still react, it's the
  same desktop).
- Main sends a new renderer command `pixel-react-app` with
  `{ category, appId, label, own, rival, kind }` (also exposed through preload for
  smoke). The renderer selects the line pack, applies personality flavour, sets a
  short curious/jealous face/react pose, and calls `pixelSay`.
- Duo: send to the primary first; 45 % chance the buddy replies 1.4 s later with a
  shorter second line if it is idle on the same surface.
- Setting **"React to what I'm doing 🖥️"** in Settings → Pixel pet (and a checkbox in
  the pixel right-click menu), persisted as `S.appAwareness`, on by default; the
  watcher stops immediately when toggled off. The UI states clearly: *local only —
  sees the name of the foreground app/window, never screenshots or typing*.

## 4. Content model

In `app.js`, new `APP_LINES` structure:

```js
APP_LINES[companionId] = {
  category: [base lines...],            // 'ai-own' | 'ai-rival' | 'coding' | 'game' | 'video' | 'social'
  ownApp: [lines naming the app...],    // e.g. Moe's DeepSeek lines
  rivalApp: [lines about another AI...],
  personality: { yandere: [...], tsundere: [...], ... } // optional overrides per category
}
```

- 6–10 base lines per companion × category (so repeats are rare), 4–6 per-personality
  variants where it matters most (rival AI + games/YouTube in yandere/tsundere).
- A small `{app}` placeholder lets lines name the app when a clear name exists
  ("VS Code again? What are we debugging today?"). For browser videos use "a video"
  rather than the exact title; only mention "YouTube" / "Twitch" when the site is
  recognised, never the specific video title.
- Expose `window.Moe.appAppLines(companionId)` / `appReactLines(category)` for smoke
  tests, plus `pixelAppReact(category, opts)` to trigger a reaction manually in tests.

## 5. Testing (no dependence on real user windows)

- Unit-style smoke in main: call `classifyApp` with synthetic `{proc, title}` pairs
  (DeepSeek, Claude, Codex, Gemini, VS Code, Terminal, a game exe, Chrome + YouTube,
  Explorer/own app) and verify categories, `own`/`rival` flags and ignored entries.
- Renderer smoke: send `pixel-react-app` for each companion × category with synthetic
  payloads; verify the bubble line is in the correct pool, yandere rival lines contain
  the jealous tone, immediate repeats/different apps are no longer blocked by
  cooldowns, quiet states suppress
  reactions, and the setting persists (`stored.appAwareness`).
- Optional manual probe mode (`--app-probe`) printing classified foreground changes to
  the console for the user to verify on their real desktop.
- Add one new screenshot capture: `34-pixel-app-react.png` (e.g. Moe commenting when
  DeepSeek opens) and a build check `'app awareness'`.

## 6. Rollout

1. **v1.20.0 phase 1:** helper + classifier + setting + base line packs + smoke.
2. **Phase 2:** per-personality overrides (full yandere jealousy set), duo chime-ins,
   optional ignore-list editor.
3. **Phase 3 (optional):** time-of-day aware comments, "you've been coding for 2 h"
   gentle nudge tied into the existing 40 s nap / focus timer, and let ordinary
   chat-mode companions mention recently seen apps.

## Open choices (defaults assumed)

- Default ON (local only, easy to switch off in Settings or pixel menu).
- Recognise only the categories above; browser titles only for the video/social/AI
  site allow-list (never used for generic browsing).
- Keep the comments short (one or two lines) so they feel like a companion noticing,
  not a notification stream.
