<img src="assets/icon.svg" width="84" height="84" alt="DeepSeek Moe icon">

# DeepSeek Moe 🐋

**A cute chibi anime companion who lives on your Windows desktop — now with three companions: Moe, Claude and Gemini.**

Moe is a desktop companion app (Electron, bundled into a self-contained portable exe): a tiny
blue-haired whale girl in a maid outfit (complete with whale-fin ears and a swishing whale tail)
who floats above your windows, reacts when you pat or feed her, chats with you offline, naps when
she's sleepy and runs 25-minute focus sessions by your side. Her character, animations, sounds and
icon are all original vector / synthesized assets — nothing is loaded from the internet. Fully
offline by default, with an **optional AI chat mode** you can switch on in Settings to let a
real model — DeepSeek, a free provider (OpenRouter, Google Gemini, Groq) or a local Ollama model —
talk through whichever companion is active using your own API key.

### ⬇️ Download & run (Windows 10/11, 64-bit)

**[Download the latest release](https://github.com/lekosaya/ai-desktop-girls/releases/latest)** —
no installer, no admin rights and no dependencies to install. Grab
`DeepSeek-Moe-v1.22.0-win32-x64.zip` (~140 MB), extract the whole folder anywhere and
double-click **`DeepSeek Moe.exe`**.

1. Windows may show *"Windows protected your PC"* the first time because the app isn't code-signed —
   click **More info → Run anyway**. (If you downloaded the ZIP in a browser, right-click the ZIP →
   Properties → tick **Unblock** → OK before extracting.)
2. On first launch she appears as a small floating compact pet. Click the **expand** button in her
   corner (or press `Esc`) to open the full panel with chat, outfits, personalities and settings.
   The tray icon (maybe under the `^` arrow) shows/hides her.
3. **No API key or internet connection is needed.** Online AI chat is optional: open
   **Settings → AI chat** and add your own key (DeepSeek, OpenRouter, Gemini, Groq, or local Ollama)
   if you want a real model to talk through her.

Keep the whole folder together. To uninstall, quit from the tray, delete the folder and
`%APPDATA%\DeepSeek Moe`. The same quick-start notes are in `README.txt` next to the exe.

**New in v1.9.0:** switch her to **Claude**, a warm orange-haired book lover in a ruffled ivory
dress with a big black ribbon bow and orange asterisk-flower ornament, who hugs an orange hardcover
book. Both companions share every mode — full panel, compact pet and pixel pet — with their own
voice, chat lines, AI persona and pixel sprite. **v1.10.0:** Claude has no plankton interaction —
instead, **left-click her head** in chat or pixel mode to give her a headpat: she leans
toward your cursor with happy closed eyes, a blush and little hearts (in pixel mode her whole
body leans in, keeping her neck natural). **v1.11.0:** each personality now has her own resting
facial expression — Tsundere gets a fake-annoyed "Hmph" (narrowed averted eyes, angled brows,
pouting mouth), Kuudere is cool and half-lidded with no blush, Dandere is blushing and worried
with a wavy mouth, Himedere has smug half-lidded eyes and an arched brow, and Yandere gets wide
heart-highlight eyes with a fang-y grin — in chat mode, for both Moe and Claude.
**v1.12.0:** interactions now get **personality-specific facial reactions** — for example a
Tsundere gets a fake-annoyed "Hmph!" glare and pout (and an "Annoyed" mood) when booped, melts
into a blushing flustered pout for pats and hugs, while Kuudere stays deadpan to a boop, Dandere
goes wavy-mouthed and mega-blushing, Himedere is haughtily indignant, and Yandere grins with heart
eyes — in both chat and pixel modes. Pixel mode now keeps the **classic chibi pixel eyes** for
every personality (only her mouth, blush and reactions vary there). Claude's chat headpat keeps her
whole head — face, front hair and long back hair — leaning together (so her hair never detaches),
with a hidden high-collar backing filling the gap behind her neck so it stays connected and never
looks stretched between her arms and body. **v1.12.2–1.12.3** refined that headpat (mostly a tilt
around her neck/collar pivot so her chin stays tucked in) and redrew her chat sleeves as one
continuous puffed shape attached to her torso with integrated ruffled cuffs. **v1.13.0:** pixel
Claude now **sits down and reads her book** — she settles onto the taskbar with an open orange
hardcover spread across her lap, looks down at the pages, turns a page every couple of seconds and
sometimes shares a quiet reading line. It happens on her own during quiet spells and can be
toggled any time from her pixel right-click menu (**Read her book 📖** / **Stop reading 📖**).
**v1.14.0:** Claude's pixel reading breaks now last longer (about 12–17 seconds on her own and
~15 seconds from the menu). And the pixel girls can now **annoy you for attention**: switch on
**Settings → Annoy me for attention 😜** (or tick it in her pixel right-click menu) and every so
often she stops and taps the taskbar with a little pixel cursor-and-click-burst animation,
and either opens an app or a browser tab — or closes the current foreground app/tab — to get your
attention. It is off by default, rate-limited, and never closes her own window.
**v1.15.0:** the pixel girls get **spawnable props** from their right-click menus. Claude can spawn
a little wooden **bookshelf** and reach up to pull out a new book from a small library — several
works by **Hegel** (*Phenomenology of Spirit*, *Science of Logic*, *Philosophy of Right*,
*Encyclopaedia*, *Philosophy of History*) plus Goethe's *Faust*, Woolf's *To the Lighthouse*,
Austen's *Pride and Prejudice*, Kant's *Critique of Pure Reason* and Plato's *The Republic*. Each
book has its own cover colour, she announces the title, and then sits down to read it. Moe can
spawn a little inflatable **pool** — she stays put and paddles around in the water with her tail
wagging, drifting ripples, pink ring sides and a bobbing rubber duck. Each prop is shown only with
its companion, stays out until you put it away, and is remembered between sessions.
**v1.16.0:** the **bookshelf now stays where it was spawned** until you put it away, and Claude
walks over to it whenever it is time to pull out a new book — her right-click *Pull a new book 📖*
also sends her trotting to the shelf. And the two companions can now **spawn together in pixel
mode**: right-click either girl → *Invite Claude to pixel mode 🐾* / *Invite Moe to pixel mode 🐾*
spawns the other one beside her as a second little pixel pet. When both are out they wander the
taskbar together, walk close and **talk to each other** in turn (one speaks while the other listens
and turns toward her), either on their own about every 38–60 s or any time from the *Chat with
Claude 👋* / *Chat with Moe 👋* menu item. *Send Claude home 🏠* / *Send Moe home 🏠* dismisses the
guest again. They have eight little scripted conversations about books, the pool, snacks and
desktop life.
**v1.17.0:** in pixel mode you can now **drag her onto the top edge of an open window or browser
tab** and she will stand on it — she walks along that window's top edge (staying inside it), rides
along when you move or resize the window, and floats down to the taskbar when you drop her
somewhere open or the window closes. Both companions now **wave hello whenever pixel mode starts**,
and there is a new **Launch at startup** setting (Settings → *Launch at startup*, or the tray menu)
that starts the app in pixel mode when you sign in to Windows; on a startup launch she plays a
special hop-and-wave **greeting animation** with a time-of-day line (and hearts and sparkles). It
is off by default, and the portable folder needs to stay where it is so Windows can find it.
**v1.18.0:** meet **Gemini**, a third companion! She has a short messy silver-white bob with
pale-blue tips, a small ahoge, big blue eyes behind thin black round glasses, a blue four-point
star hair clip, a white long-sleeved collared shirt with a navy-blue ribbon tie, and a blue
overall pinafore dress with white stripes at the hem and a tiny multicoloured "G" patch on the
bib. Like Claude, she has her own vector character, voice pack, AI persona, pixel sprite, menu
and signature look (no outfits, whale tail or plankton — left-click her head for a leaning
headpat in chat and pixel mode). She can be picked from the Settings Companion cards or the
pixel right-click Companion submenu, waves hello when pixel mode starts, plays her own startup
greeting, and can spawn alongside Moe or Claude in pixel duo mode with new pair conversations
(Moe ↔ Gemini and Claude ↔ Gemini).
**v1.18.1:** Gemini's chat-mode arms got a makeover — shorter, softly tapered hand-drawn
sleeves with buttoned cuffs replace the long round tubes, so her hands holding the overall
straps look more natural and human.
**v1.18.2:** Gemini's chat-mode sleeves are a touch **thicker** again — a fuller, softer arm
silhouette with wider buttoned cuffs while keeping the shorter, tapered shape.
**v1.18.3:** Gemini's sleeve **base at the shoulders is a little thicker** too, so the arms read
as soft shirt sleeves all the way from shoulder to buttoned cuff.
**v1.18.4:** Gemini's sleeves and hands now render **in front of her front hair locks** (while
staying inside the animated body), so the thicker shoulder base finally shows instead of being
hidden behind the bob — her arms visibly connect to her shoulders/body.
**v1.18.5:** her front hair locks layer over the sleeves again (as before), and the sleeves now
use **one uniform width for the whole arm** — from the shoulder base that connects to her body
all the way to the buttoned cuffs — instead of starting narrow and widening lower down.
**v1.19.0:** Gemini gets her own spawnable prop — a little **brass-and-blue star telescope** on a
tripod, fitting her constellation theme. Right-click her in pixel mode → *Spawn telescope 🔭* and
it appears in place on your taskbar; she walks over to it, leans in to the eyepiece and stargazes
for a few seconds while little stars twinkle around the lens and a shooting star crosses the sky,
with her own telescope lines. Like Claude's bookshelf it **stays fixed where it was spawned**
(click-through overlay window), she wanders back to it every so often for another look, and you
can ask her to *Look at the stars 🔭* or *Put telescope away 🔭* from her menu. The telescope is
remembered between sessions.
**v1.20.0:** the pixel companions now **notice what you open and react in character** — a local-only
app-awareness layer. Open her own AI app (Moe → DeepSeek / DeepSeek Harness, Claude → Claude / Claude
Code, Gemini → Gemini / Google AI Studio) and she gets excited; open another AI (Codex, ChatGPT,
DeepAI Code, or another companion's app) and she has something to say about your AI choice — in
**yandere** mode she gets sweetly jealous ("Why are you using Claude instead of me?"), while
tsundere, kuudere, dandere, himedere and deredere each have their own flavour. She also comments
when you open a coding tool or terminal ("what are you working on?"), a game, YouTube/Twitch/Netflix,
or Discord/Reddit and other social apps, and stays quiet during naps, chats, headpats, reading,
stargazing and duo conversations. Also in the pixel right-click menu and Settings →
**React to what I'm doing 🖥️**. It reads only the foreground app/window name locally (no screenshots,
no typing, no network, nothing stored) and can be switched off any time.
**v1.21.0:** app-awareness reactions **no longer have cooldowns** — she reacts right away whenever
your foreground app changes, even if it's the same app again or another app in the same category.
The only thing that still holds her back is being busy, especially the **nap blocker**: while she is
sleeping/quietly busy she keeps her reaction for when she wakes up. Each companion also has her own
**default personality** now — **Moe → Deredere**, **Claude → Yandere**, **Gemini → Dandere** — and
each companion **remembers her own personality choice separately**, so switching between the three
restores the dere you last picked for each one.

**v1.22.0:** you can now **ask your companion to
open a file, folder or app** right from chat (full panel or pixel mini chat), e.g. `open notepad`,
`can you open my downloads folder?`, `launch the calculator app`, `open Claude`, `open up Spotify`,
or `open C:/Users/you/notes.txt`. It works offline, with or without AI chat enabled, and resolves
common app names, **Windows AppsFolder apps** (packaged/Store apps like Claude, Spotify, Paint,
Settings, Snipping Tool and Terminal via `Get-StartApps` + `shell:AppsFolder`), app execution
aliases, Start Menu shortcuts, registered exe entries and per-user installs, plus existing
file/folder paths and standard folders (Desktop, Documents, Downloads, Pictures, Music, Videos,
Home) locally in the desktop shell — nothing is passed through a shell command line. Success and
failure both get an in-character reply. **Yandere jealousy:** a companion whose personality is
set to **Yandere** now gets jealous when you spawn another companion into pixel mode (she protests
in her speech bubble with an upset little frown + max blush — and a yandere guest reacts to the
companion already there too) and when you pick up a different companion (the yandere companion
left on the desktop frowns and protests while the one you grabbed keeps her own pickup lines).
When you send the other companion home and it's just her again, she cheers up with a happy cat
smile and a relieved line. Other personalities ignore it. Self-test expanded to **40 checks**
covering AppsFolder/alias/classic-exe app resolution and yandere jealousy. **v1.22.1-dev (compact dock fix):** in compact mode the last three dock buttons (Plankton, Play,
Focus) no longer spill their text labels and overlap each other — every compact dock button stays
a uniform 40px icon-only circle for all three companions, and the self-test now checks the dock
layout (icon-only, 40px, 19px icons, no overlap).

![DeepSeek Moe — full panel](docs/screenshot-panel.png)

| Claude — headpat in chat | Claude — pixel pet mode | Claude — pixel headpat |
| --- | --- | --- |
| ![Claude — full panel](docs/screenshot-character-claude.png) | ![Claude — pixel pet](docs/screenshot-pixel-claude.png) | ![Claude — pixel headpat](docs/screenshot-pixel-claude-headpat.png) |

| Claude reading in pixel mode | Mischief — tapping the taskbar for attention |
| --- | --- |
| ![Claude reading in pixel mode](docs/screenshot-pixel-claude-reading.png) | ![Pixel mischief](docs/screenshot-pixel-mischief.png) |

| Claude's spawnable bookshelf | Moe's spawnable paddling pool |
| --- | --- |
| ![Claude's pixel bookshelf](docs/screenshot-pixel-bookshelf.png) | ![Moe's pixel pool](docs/screenshot-pixel-pool.png) |

| Moe and Claude chatting in pixel mode | Moe standing on an open window |
| --- | --- |
| ![Moe and Claude duo pixel chat](docs/screenshot-pixel-duo.png) | ![Moe standing on a window tab](docs/screenshot-pixel-perch.png) |

| Startup greeting — Moe | Startup greeting — Claude | Launch at startup setting |
| --- | --- | --- |
| ![Moe startup greeting](docs/screenshot-pixel-greeting.png) | ![Claude startup greeting](docs/screenshot-pixel-claude-greeting.png) | ![Launch at startup setting](docs/screenshot-settings-startup.png) |

| Gemini — full panel | Gemini — pixel pet mode | Gemini — pixel headpat |
| --- | --- | --- |
| ![Gemini — full panel](docs/screenshot-character-gemini.png) | ![Gemini — pixel pet](docs/screenshot-pixel-gemini.png) | ![Gemini — pixel headpat](docs/screenshot-pixel-gemini-headpat.png) |

| Gemini startup greeting | Moe and Gemini chatting in pixel mode | Gemini stargazing at her telescope |
| --- | --- | --- |
| ![Gemini startup greeting](docs/screenshot-pixel-gemini-greeting.png) | ![Moe and Gemini duo pixel chat](docs/screenshot-pixel-duo-gemini.png) | ![Gemini's pixel telescope](docs/screenshot-pixel-gemini-telescope.png) |

| Moe reacting to DeepSeek opening (app awareness) |
| --- |
| ![Moe reacting to DeepSeek](docs/screenshot-pixel-app-react.png) |

| Floating on your desktop | Midnight theme | Pixel pet (walks the bottom of your desktop) |
| --- | --- | --- |
| ![Compact mode](docs/screenshot-compact.png) | ![Night theme](docs/screenshot-night.png) | ![Pixel pet mode](docs/screenshot-pixel.png) |

| Pixel pet napping after 40 s | Pixel pet mini chat (double-click her) | Close prompt (tray or quit?) |
| --- | --- | --- |
| ![Pixel pet nap](docs/screenshot-pixel-nap.png) | ![Pixel pet chat](docs/screenshot-pixel-chat.png) | ![Close prompt](docs/screenshot-close-prompt.png) |

| Personality picker (Settings) |
| --- |
| ![Personality menu](docs/screenshot-personality.png) |

| Cozy Winter outfit | Summer Breeze outfit | Magical Girl outfit |
| --- | --- | --- |
| ![Winter outfit](docs/screenshot-outfit-winter.png) | ![Summer outfit](docs/screenshot-outfit-summer.png) | ![Magical girl outfit](docs/screenshot-outfit-magic.png) |

| Pixel pet in her Cozy Winter outfit |
| --- |
| ![Pixel pet in winter outfit](docs/screenshot-pixel-winter.png) |

| Picked up by her tail | Pixel pet eating plankton |
| --- | --- |
| ![Pixel pet dangling from her tail](docs/screenshot-pixel-tail.png) | ![Pixel pet eating plankton](docs/screenshot-pixel-feed.png) |

---

## Run it

**Ready to go (no install needed):** double-click

```
dist\DeepSeek Moe-win32-x64\DeepSeek Moe.exe
```

or double-click **`Start DeepSeek Moe.bat`** in the project root, which starts the built app (and
builds it automatically if `dist\` is missing or was cleaned).

Moe starts as a small floating companion in the bottom-right corner of your screen and puts a blue
whale icon in the system tray.

> Windows 10/11 (x64). Built with Electron 45 (Chromium) — self-contained, no runtime to install.

---

## What she does

| | |
| --- | --- |
| 🧡 **Three companions** — in **Settings → Companion** (or the pixel pet's right-click **Companion** submenu) choose **🐋 DeepSeek Moe** (blue-haired whale maid with fin ears, ahoge and a swishing whale tail), **🧡 Claude** (sunset-orange wavy hair with centre-parted bangs, amber eyes, a cream & orange ruffled Victorian-style dress with corset lacing, a black collar ribbon with orange asterisk brooch, a big black hair bow with a 12-petal orange asterisk flower, golden beads and tassels, and an orange hardcover book with a cream asterisk emblem) or **✨ Gemini** (a cheerful silver-haired helper with a short messy white bob and pale-blue tips, a small ahoge, big blue eyes behind thin black round glasses, a blue four-point star hair clip, a white long-sleeved collared shirt with a navy-blue ribbon tie, and a blue overall pinafore dress with white stripes at the hem and a tiny multicoloured "G" patch on the bib). Switching is instant and remembered: it swaps the whole vector character, labels, placeholders, window/tray title, chat voice, AI persona, color theme and pixel sprite. Claude's and Gemini's signature looks are fixed, so the Outfit menu is replaced by a note while they are selected (Moe's chosen outfit is kept). Neither of them has a plankton interaction: the dock's Plankton button is hidden and their pixel menu replaces *Feed plankton* with *Headpat her*; left-click her head (chat/panel/compact or pixel) to give her a headpat and watch her lean into your hand. | 💬 **Offline chat** — a hand-written personality with ~20 intents: greetings, jokes, whale facts / bookish facts, compliments, motivation, comfort, time/date, and she remembers your name — all spoken in the active companion's voice and in whichever personality you picked. You can also ask her to **open an app, file or folder** (`open notepad`, `open my downloads folder`, `open C:/Users/you/notes.txt`) and she opens it locally for you. |
| 🐋 **Floating desktop pet** — frameless, transparent, draggable and always-on-top by default. Empty transparent areas are click-through, so she never gets in the way of your desktop. | |
| 🤚 **Petting & reactions** — click Moe (or use the dock) to pat, hug, boop, share a snack, feed her plankton or play. She blushes, bounces, wags her ahoge, waves her whale tail and giggles with synthesized sound effects. For **Claude** and **Gemini**, left-clicking her **head** gives her a headpat instead: her head tilts and leans toward your cursor with happy closed eyes, a blush, floating hearts and a special headpat line (their docks have no Plankton button, and saying "plankton" in chat gets a polite "headpat instead!" refusal). | ⏳ **Focus sessions** — a built-in pomodoro timer (15 / 25 / 45 / 60 min, right-click the Focus button to change). She studies along with you, then throws a little celebration. |
| 😴 **Living idle behaviour** — she blinks, breathes, sways her hair and ears, gives her whale tail a happy swish every few seconds (faster when she's pleased, slow while napping), follows your cursor with her head and eyes, hums to herself, gets hungry and sleepy over time, and dozes off with floating 💤 when you're away. | 🎨 **Make her yours** — Day / Night theme, three sizes, custom name for you, sound toggle, "always on top" and "start in compact mode" options. |
| 🎭 **Personality menu** — in **Settings → Personality** pick which kind of *dere* each companion is: **Deredere** (Moe's default: sweet, sunny, openly affectionate classic Moe), **Tsundere** (prickly outside, soft inside, "b-baka!"), **Kuudere** (cool, calm, deadpan and quietly caring), **Dandere** (shy, stammering, easily flustered), **Himedere** (a princess who expects praise and headpats) or **Yandere** (Claude's default: sweetly, comically obsessive). Gemini's default is **Dandere** (shy, stammering, easily flustered). Each companion remembers her own choice independently — switch back and she keeps the personality you picked for her — and it switches her voice everywhere: offline chat replies, the dock buttons (pat/hug/boop/snack/plankton/play — for Claude plankton is replaced by headpat), idle murmurs, the greeting, pixel-pet babble/pickup/wake/sleep lines, plankton lines for Moe and headpat lines for Claude, and the AI system prompt when AI chat is on. **She also wears each dere's own resting facial expression and interaction reactions** (Tsundere's fake-annoyed "Hmph" pout with narrowed averted eyes and angled brows — including an annoyed glare when booped and a mega-blushing flustered pout for pats/hugs — Kuudere's cool half-lidded deadpan with no blush, Dandere's worried brows, huge blush and wavy mouth, Himedere's smug half-lidded eyes, arched brow and cat-smirk, Yandere's heart-highlight eyes and fang-y grin) in chat mode, while big emotional reactions (happy, loved, excited, wince, sleep) still show the shared expressions. On the pixel pet the **classic chibi pixel eyes always stay the same**; personality and reactions change her mouth and blush (plus her body motion), and smiling/closing her eyes for a headpat. Switching plays an in-character line so you hear the new voice straight away. | 🚪 **Close prompt** — clicking the ✕ in the title bar (or pressing Alt+F4 / the taskbar close button) asks whether to **leave Moe running in the background** (she hides in the system tray and keeps going) or to **close her completely**, with Cancel / `Esc` to back out. In pixel-pet mode Alt+F4 shows the same choice as a native dialog. |
| 📊 **Bond, snacks & energy** — a tiny tamagotchi layer: pats and playtime raise your bond level; snacks and plankton keep her full; naps restore energy. Mood drives her facial expression. | 🐾 **Pixel pet mode** — a tiny pixel-art chibi (drawn live on a 38 × 48 pixel canvas, whole-device-pixel scaling) who walks along the bottom of your desktop, stops now and then to say something in a mini speech bubble, and can be picked up and dragged anywhere: she says one of her pickup lines when you lift her, her eyes look down and glance around while she's in the air, and when you drop her she floats back down to the bottom. Grab her **by her ahoge** (the loose strand on top of her head) and she instead dangles from it — the ahoge stretches, her body hangs below and sways, her legs dangle — with her own set of ahoge complaints. Grab her **by her whale tail** and she flips upside down instead: her tail is centred above her as the handle — a little longer than her normal tail and clearly visible from the fluke under the cursor down to her feet — and her whole body hangs below it feet-up, swinging from side to side like a pendulum while she protests with a handful of tail lines. After 40 s without interaction she sits down and naps right there (closed eyes, floating `z z`, occasional sleepy bubble); a click or drag wakes her. **Double-click her** to open a little chat box right above her head — type and she answers in the box and her speech bubble without leaving pixel mode. **Right-click her** for a menu of every pixel interaction: boop her, feed her plankton (Moe: she munches with little teal specks drifting toward her mouth), chat, let her nap or wake her up, pick an outfit or personality, open the full panel, or hide her to the tray. Switch on **Settings → Annoy me for attention 😜** (or tick it in that menu) and she will also occasionally stop, tap the taskbar with a little cursor-click animation and open an app or browser tab — or close the current foreground app/tab — to get your attention (off by default; *Tap the taskbar now 👆* in that menu triggers it immediately). With Claude you can also *Spawn bookshelf 📚* — a little wooden shelf beside her that she reaches up to and pulls new books from (Hegel, Goethe, Woolf, Austen, Kant, Plato…), each with its own cover colour and title line before she sits down to read it. With Moe you can *Spawn pool 🏊* — an inflatable paddling pool she stays in and swims around, with ripples, her tail wagging and a rubber duck (props stay out until put away and are remembered between sessions). Only the sprite itself catches the mouse — the space around her is click-through. When **Claude** is the active companion the pixel pet is drawn as her own orange-haired sprite (amber eyes, cream & orange dress, black bow + orange asterisk flower, hugging her book, with wave poses); her tail/ahoge grabs are disabled since she has neither, so she is simply picked up and set down with her own pickup lines. Her pixel menu swaps *Feed plankton* for *Headpat her*, and **left-clicking her head** (rather than her body) gives her a headpat: her whole body (book, dress, hair and head together) leans toward the cursor, her eyes close happily, she blushes with tiny floating pixel hearts and says a headpat line; double-clicking her head still opens the mini chat, and clicking her body still boops her. There is no plankton eating or nom pose for Claude. |
| 🧥 **Outfit menu** — in **Settings → Outfit** dress Moe up: **Classic Maid** (the default navy dress, white apron and frilly headdress), **Cozy Winter** (a warm cream duffle jacket with fluffy fur trim and wooden toggles, coral scarf and a big blue pompom beanie that covers her ahoge), **Summer Breeze** (a wide straw sun hat with a sky-blue ribbon and a white & sky-blue sundress — the hat hides her ahoge too) or **Magical Girl** (a pink starry dress with a golden star tiara and wing clips, a big back bow, a pink brooch bow and a star wand that waves with her arm). Switching outfits swaps just her clothes — hair, fin ears, tail and expressions stay — plays an outfit line, is remembered in your local save and is mentioned to the AI chat model. The **pixel pet wears the chosen outfit too** (mini beanie + coat, sun hat + sundress, magical dress + wand); **right-click the pixel pet** to pick her outfit (and personality) right there from the pixel menu. The outfit picker is Moe-only: Claude wears her signature cream & orange dress and Gemini her white shirt, blue overall dress, glasses and star clip in every mode. | 🖥️ **Real desktop integration** — system tray menu, hide-to-tray, three window modes (pixel pet / floating pet / full panel), window position remembered per mode, single instance, everything stored locally. |
| ✨ **Optional AI chat (any OpenAI-compatible API)** — in **Settings → AI chat**, switch it on, pick a **Quick setup** provider (DeepSeek, OpenRouter free models, Google Gemini free tier, Groq free tier, or local Ollama), paste the key and press *Test connection*. Ordinary chat messages are then answered by that model (the active companion's persona prompt — including the personality you picked — your name and recent chat history go along with them) and shown in her speech bubble. Switching between Moe, Claude and Gemini swaps the system prompt too, so the model answers as the active companion when she is on screen. Off by default; local commands (focus timer, nap, pat, name memory, …) still run locally, and if the API is unreachable she falls back to her offline replies with a short explanation. | 🔐 **Your key stays with the shell** — the API key is kept in `ai-config.json` in the app's data folder and never handed to the page (the UI only shows a masked hint). Model name and base URL are free text, so any OpenAI-compatible provider works; local servers (`localhost` / `127.0.0.1`, e.g. Ollama) need no key. |

### Three modes

* **Compact (floating) mode** — a 400 × 540 transparent window with just Moe, a small glass dock and a
  **💬 Chat** button. This is how she starts.
* **Full panel** — a 1140 × 780 window with the character stage on the left and chat, quick replies and
  stats on the right. Press `Esc` or the `◀` button to fold back into compact mode.
* **Pixel pet** — a tiny pixel-art companion (a 144 × 236 transparent window, most of it speech-bubble space; Moe, Claude or Gemini, whichever is active)
  who lives on the bottom edge of your desktop, just above the taskbar. She strolls left and right at
  random, pauses, turns around, blinks, wags her big whale tail (which trails behind her as she walks)
  and occasionally stops to say something in her little pixel speech bubble. Click her body for a boop
  and a line (for Claude and Gemini, left-click her **head** for a leaning headpat instead, with hearts and
  happy closed eyes); drag her anywhere — she says one of her pickup lines when you lift her, her eyes look down
  and glance around while she's in the air, and when you drop her, she falls gently back down to the
  bottom of whichever display she landed on. Grab her **by her ahoge** (the loose strand on top of her
  head) and she hangs from it instead: the ahoge stretches up to your cursor, her body dangles and
  sways below it with her legs hanging loose, and she complains about her hair being grabbed. Grab her **by her whale tail** and she flips upside down instead: the tail is moved to the middle of her as the handle — slightly longer than normal so it stays clearly visible above her body — and her whole body hangs below it feet-up and sways side to side like a pendulum, with her own set of tail complaints. She can
  even walk across monitors if you drag her to another screen. After walking for 40 seconds without any interaction she stops and takes a nap right where
  she is at the bottom of the screen (she sits down, closes her eyes and little `z z` pixels drift up
  beside her head, with the odd sleepy bubble). A click, a drag or chatting wakes her up and restarts
  the 40-second timer. **Double-click her** and a little chat box opens right above her head so you
  can talk to her without launching her chat mode: the window temporarily grows upward (she stays
  put on the desktop), the chat log, input and send button appear above her, and her replies show in
  the box and in her speech bubble. Close the box with `✕` or `Esc` (a double-click also toggles it)
  and the window shrinks back to the tiny pet. Only her sprite catches mouse clicks; the transparent
  area around her stays click-through (the whole box is interactive while the chat is open).
  Drag her onto the **top edge of an open window or browser tab** and drop her there to have her
  stand on it: she strolls along the tab, rides along when you move or resize the window, and
  floats back down to the taskbar if you drop her over empty desktop or the window closes. Every
  time pixel mode starts they **wave hello**, and when the app is launched with the
  **Launch at startup** setting she plays a bigger hop-and-wave greeting with a time-of-day line,
  hearts and sparkles. Turn startup launch on in **Settings → Launch at startup** or from the tray
  menu (it starts the app in pixel mode when you sign in to Windows).
  Open it with the 🐾 button in the title bar, the tray menu, or the `X` key; `Esc` (or the tray's
  *Open full panel & chat*) brings back the panel.

You can drag the window by the title bar in full mode, or by grabbing Moe herself in any mode.

### Controls

| Action | Mouse | Keyboard |
| --- | --- | --- |
| Pat / Hug / Boop | Dock buttons, or click Moe | `P` / `H` / `B` |
| Snack / Play | Dock buttons | `S` / `G` |
| Feed plankton (Moe) | Dock button, or say "plankton" / "feed her" in chat | `K` |
| Headpat (Claude, Gemini) | Left-click her **head** in panel/compact mode or on the pixel pet, or say "pat" / "headpat" in chat; pixel right-click → *Headpat her* | `P` / `K` |
| Read her book (Claude, pixel) | Right-click the pixel pet → *Read her book 📖* / *Stop reading 📖* (she also sits down to read on her own when idle; a click or drag stands her back up) | – |
| Annoy me for attention (pixel) | Settings → **Annoy me for attention 😜**, or right-click the pixel pet → checkbox / *Tap the taskbar now 👆* | – |
| Spawn bookshelf (Claude, pixel) | Right-click the pixel pet → *Spawn bookshelf 📚* / *Put bookshelf away 📚*; *Pull a new book 📖* walks her to the shelf and pulls one immediately | – |
| Spawn pool (Moe, pixel) | Right-click the pixel pet → *Spawn pool 🏊* / *Drain pool 🏊*; *Go for a swim 🏊* makes her splash and say a pool line | – |
| Spawn telescope (Gemini, pixel) | Right-click the pixel pet → *Spawn telescope 🔭* / *Put telescope away 🔭*; *Look at the stars 🔭* walks her to it and starts a stargazing look | – |
| React to what I'm doing (app awareness, pixel) | Settings → **React to what I'm doing 🖥️**, or right-click the pixel pet → checkbox. On by default; comments in character on the foreground app/game/video site (own AI, rival AI, coding, game, YouTube, social). Local only — reads just the foreground process/title, never screenshots or typing | – |
| Pixel duo — invite / send home | Right-click the pixel pet → *Invite Claude/Gemini/Moe to pixel mode 🐾*, then *Send Claude/Gemini/Moe home 🏠* to dismiss the guest | – |
| Pixel duo — chat | Right-click → *Chat with Claude/Gemini/Moe 👋*; when both are spawned they also chat on their own every ~38–60 s | – |
| Yandere jealousy (pixel) | With a companion set to **Yandere**: spawn another companion in, or pick up a different companion — she frowns and gets jealous in her bubble; send the other companion home and she's happy it's just her again | – |
| Stand on a window (pixel) | Drag the pixel pet onto the top edge / tab of an open window and drop her there; she rides along when it moves and hops down when it closes or you drop her on open desktop | – |
| Launch at startup (pixel mode) | Settings → **Launch at startup**, or tray menu → *Launch at startup (pixel mode)* | – |
| Focus timer on/off | Focus button (right-click to change length) | `F` |
| Chat | "💬 Chat" button or tray menu | – |
| Compact ↔ full panel | `◀` / `Esc` | `C` |
| Pixel pet ↔ panel | 🐾 title-bar button, or tray menu | `X` to toggle, `Esc` back to panel |
| Pixel pet chat box | Double-click the sprite (or `✕` / `Esc` to close) | `Esc` closes the box |
| Day / Night theme | ☀️/🌙 title-bar button | `T` |
| Sound on/off | 🔊 title-bar button | `M` |
| Wake her up | Click anywhere | `W` |
| Hide to tray | `✕` in the title bar → *Leave running in the background* | – |
| Close completely | `✕` in the title bar → *Close completely*, or tray menu | `Alt+F4` opens the same prompt |
| Quit | Tray menu → *Quit DeepSeek Moe* / *Quit Claude* / *Quit Gemini* | – |
| Switch companion | Settings → **Companion**, or right-click the pixel pet → **Companion** | – |

The tray menu also offers *Say something*, *Start a focus session*, *Nap time*, *Always on top*,
*Compact mode* and *Pixel pet (walks on the desktop)*. Its labels and tooltip follow the active
companion (DeepSeek Moe, Claude or Gemini).

### Things to say to her

`hi moe` · `my name is Alex` · `how are you?` · `tell me a joke` · `tell me something` ·
`i love you` · `cheer me up` · `i'm tired…` · `i'm sad` · `you're so cute` · `sing` · `dance` ·
`it's dark in here` → she reacts · `pat` / `headpat` / `hug` / `boop` / `snack` / `play` · `plankton` (Moe feeds; Claude and Gemini politely decline) ·
`start a focus session` · `stop the focus session` · `take a nap` · `wake up` ·
`open notepad` · `launch the calculator app` · `can you open my downloads folder?` ·
`open C:/Users/you/notes.txt` · `what time is it?` · `what can you do?`

She also reacts to the time of day (morning / afternoon / evening / late night), and her mood depends
on how full and rested she is.

### Optional: let a real AI talk through her (free options included)

AI chat works with **any OpenAI-compatible API** — you pick a provider preset, paste its key, and the
model, base URL and key are saved locally to `ai-config.json` (the key field is cleared again).

1. Open **⚙ Settings → AI chat** and switch it to **On**.
2. Click one of the **Quick setup** chips:
   - **DeepSeek** — the official API (`https://api.deepseek.com`, model `deepseek-chat`). Paid; needs credit.
   - **OpenRouter · free** — `https://openrouter.ai/api/v1` with a free model such as
     `deepseek/deepseek-chat-v3-0324:free`. Free key from <https://openrouter.ai/keys>, no card.
     Any model ending in `:free` on <https://openrouter.ai/models> works (rate-limited).
   - **Gemini · free tier** — Google AI Studio's OpenAI-compatible endpoint
     (`https://generativelanguage.googleapis.com/v1beta/openai`, model `gemini-3.5-flash-lite`).
     Free key from <https://aistudio.google.com/apikey>, no card (rate-limited).
   - **Groq · free tier** — `https://api.groq.com/openai/v1` (e.g. `llama-3.3-70b-versatile`).
     Free key from <https://console.groq.com/keys>, no card (rate-limited).
   - **Ollama · local** — a model running on your own PC (`http://localhost:11434/v1`, no key needed;
     install from <https://ollama.com>, then `ollama pull llama3.2`). Completely free and offline.
3. Paste the key into the **API key** field, press **Test connection**. A ✓ message shows the
   model's reply. Providers retire model names now and then: if that happens, **Test connection**
   fetches the provider's current model list, switches to the best replacement and tests again;
   **Fetch models** lists the models your provider offers right now (OpenAI-style `/models`, or
   Gemini's native list) and offers them in the Model box.
4. Close Settings. A **✨ AI chat** pill appears next to her mood, and the footer reminds you of the
   host that chat messages go to.

The **Model** field accepts any model name your provider offers; the **API base URL** field accepts any
OpenAI-compatible base URL. Free tiers are rate-limited and their model names change over time.

With AI chat on, ordinary messages in the composer are sent to the configured provider (together with
your name, her mood and the last ~16 chat messages) and the answer is what the active companion says
(Moe, or Claude/Gemini with their own personas). Things like
`start a focus session`, `take a nap`, `pat`, `call me Alex`, the dock buttons, the tray, the timer
and idle chatter all stay local and keep working without internet. Switching AI **Off** returns her to
the built-in offline brain.

---

## Project layout

```
index.html               App UI + hand-built SVG chibi character (all poses/expressions in one inline SVG)
styles.css               Themes, layout, CSS character animation rig, responsive + compact mode + pixel pet overlay
app.js                   Character controller, particles, offline chat "brain", optional DeepSeek AI chat, focus timer, stats, settings, pixel-art sprite (PIXEL_ART) and pixel pet engine
electron/main.js         Desktop shell: transparent always-on-top window, tray, compact + pixel pet modes (walking, drag & drop), drag IPC, DeepSeek API proxy, self-test
electron/preload.js      Minimal contextBridge API (no Node.js exposed to the page; AI key never crosses it)
assets/
  icon.svg / .png / .ico Original chibi app & tray icon (rendered from the SVG)
  sounds/*.wav           Synthesized sound effects (pop, giggle, heart, nom, chime, …)
  window-helper.ps1      Hidden window-probe helper (topmost window at the cursor + live rects) for standing on windows
  annoy.html             Cute local "Pay attention to me!" page opened by pixel mischief
scripts/
  build-portable.ps1     Zero-dependency Windows build: fetches Electron, assembles dist\, stamps icon, self-tests
  icon-app/              Tiny Electron app that rasterises assets/icon.svg → icon.png + multi-size icon.ico
tools/
  Generate-Sounds.ps1    Re-generates assets/sounds/*.wav with a tiny software synth
docs/                    Screenshots captured from the real packaged app
dist/                    Build output (git-ignored; created by the build script)
```

### How it works

* **Renderer** – plain HTML/CSS/JS with no framework and no network requests. The character is an
  inline SVG with grouped parts (head, irises, hair, ears, ahoge, whale tail, arm, mouth shapes, eye
  sets). The back hair (crown + both long locks) is one continuous path and the front hair pieces
  share a single view-box gradient, so there are no seams in the hair. CSS
  keyframes drive breathing, swaying, blinking, ear twitches, the tail swish and one-shot motions (`bounce`, `sway`,
  `squish`, `wave`, `nom`, …); JavaScript swaps facial expressions, steers the head/eyes toward the
  cursor and spawns DOM particles (hearts, sparkles, notes, 💤).
* **Companion characters** – three characters live in the same SVG: Moe (`class="char-moe"` parts:
  back/front hair, fin ears, whale tail, body/outfits, ahoge, headdress, side bow), Claude
  (`class="char-claude"` parts: `#claudeHairBack`, `#claudeBody` with cape, ruffled ivory dress,
  continuous puffed ivory sleeves with orange stripes that hug the bodice edge (no gap at the
  torso) and flow into integrated ruffled wrist-cuff fold lines, corset lacing, black collar bow
  with orange asterisk brooch and the orange hardcover book, and
  `#claudeHairFront` with centre-parted wavy bangs, long side locks and `#claudeHairOrnament` — black
  ribbon bow, golden beads/tassels and a 12-petal orange asterisk flower) and Gemini
  (`class="char-gemini"` parts: `#geminiHairBack`, `#geminiBody` with her white collared shirt,
  navy ribbon tie, blue overall pinafore bib and skirt with white hem stripes, ruffled white hem,
  long white sleeves with hands gripping the straps and a multicoloured "G" patch, plus
  `#geminiHairFront` with wispy silver bangs, pale-blue tips, a small ahoge and `#geminiStarClip` —
  her blue four-point star — and `#geminiGlasses` with thin black round frames). `#char[data-character]`
  in `styles.css` reveals the active character and hides the others; `html[data-character="claude"]`
  and `html[data-character="gemini"]` swap the theme accents (face lines, iris gradient, blush,
  drop shadow). The shared face, eye and mouth animation rig is reused. In `app.js`, `CHARACTERS`
  lists the three companions (name, title, emoji, heart, prompt, blurb and whether they support
  Moe's outfits); `CLAUDE_PACK` / `GEMINI_PACK` and `CLAUDE_LISTS` / `GEMINI_LISTS` provide their
  offline dialogue, and `localizeCharacter()` rewrites any remaining Moe-specific mentions so
  personality packs, dock lines, AI prompts and pixel lines all speak as the active companion
  (their own `noPlankton` refusal lines are picked verbatim so they can mention plankton).
  `applyCharacter(id)` updates `#char`/`html` datasets, the Settings cards, titles, placeholders,
  chat voice and the pixel sprite, persists `character` in `localStorage`, tells the main process
  (`moe:set-character`) so the tray/tooltip/menus follow, and speaks a switch line (in the panel, or
  as a pixel bubble). `resetAll` / *Reset* resets to Moe. Claude's and Gemini's looks are fixed, so
  `applyOutfit()` is a no-op while either is active and Settings shows a companion-specific note
  instead of the outfit cards; Moe's selected outfit is preserved.
* **Pixel Claude** – `PIXEL_ART.draw()` checks `pose.character === 'claude'` and draws
  `drawClaude()` instead: long dark-orange back hair, cream dress with orange trim and ruffled hem,
  amber eyes, curtain bangs with an orange asterisk flower + black ribbon + gold bead, and her
  orange book hugged in front (arms rise when held/waving, book stays). She reuses the
  walk/held/wave/blink/nap/flip poses (no plankton nom pose), but the ahoge and tail hit boxes are
  disabled in pixel mode. Left-clicking her head runs `pixelHeadpatAt` instead of boop: her **entire
  sprite** (long back hair, dress, arms, book, neck and head) leans toward the cursor together
  (up to 2 art px sideways and 2 px up — never down, so her feet stay inside the 38 × 48 canvas;
  the ground shadow stays anchored and the neck stays fixed between the shoulders and head so it
  never stretches), while she gets happy closed-eye `^^` arcs, a blush, a cat mouth, two bobbing
  pink pixel hearts and a gentle idle-bob/headpat pose (`pose.headPat`, `headLeanX`, `headLeanY`,
  `headPatT`). `pixelState()` reports `headPat`, `headPatLeanX` and `headPatLeanY` (the whole-body
  lean offset).
  `PIXEL.outfit` reports `'claude'` and `pixelState()` includes `character`.
* **Pixel Gemini** – `PIXEL_ART.draw()` checks `pose.character === 'gemini'` and draws
  `drawGemini()`: a 38 × 48 pixel sprite with a short messy silver-white bob and pale-blue dipped
  tips, a small ahoge, big blue eyes behind thin black round glasses, a blue star clip on her
  bangs, a white spotted collar and shirt, a navy ribbon tie, a blue overall dress with white
  stripes and a white ruffled hem, a tiny multicoloured "G" pixel patch on the bib, and both hands
  holding the straps. Like Claude she has no whale tail, fin ears or grabbable ahoge and is picked
  up normally; her pixel menu offers Boop, Headpat her, Chat, Nap, Annoy, Personality and
  Companion (no Feed plankton, Outfit, Read, Bookshelf or Pool). Left-clicking her head runs
  `pixelHeadpatAt` with the same whole-body lean, happy closed eyes, blush, hearts and her
  `GEMINI_LISTS.pixelHeadpat` lines. `PIXEL.outfit` reports `'gemini'`, and her `GEMINI_LISTS`
  also provide idle, nap/wake, pickup, perch, mischief and startup greeting pools.
* **Pixel duo with three companions** – main's `inviteBuddy()` can spawn any other companion as a
  buddy pixel window (`?buddy=moe|claude|gemini`); `duoTalksFor(pair)` selects the scripted
  four-line conversations by pair (Moe ↔ Claude, Moe ↔ Gemini, Claude ↔ Gemini), and the primary
  menu labels *Invite / Chat with / Send … home* follow whichever companion is the active buddy.
  **Sitting & reading (v1.13.0):** when Claude is idle she occasionally sits down on the taskbar
  for a reading break (`PIX.reading`, starting ~11–17 s after entering pixel mode and repeating
  15–27 s after a break ends; a break lasts 11.5–17 s on her own and 14.5 s from the menu): her body lowers 3 px with no standing legs, her long side locks settle
  around the sitting silhouette, an **open orange hardcover book** (`claudeOpenBook`) spreads
  across her lap with cream pages, tiny text lines, dark orange cover edges and a spine crease,
  her puffed cream sleeves and hands hold the page edges, her eyes look down and drift across the
  lines (`gazeH` ±1 px) while she blinks and breathes, and every 2.4 s a little white page lifts
  from the right page and flutters over the spine to the left (`readT`, 4-frame turn). While
  reading she says `CLAUDE_LISTS.pixelRead` lines (exposed as `claudePixelReadLines`), does not
  walk (main's `pixelHold` holds her in place for the reading duration), and any click, drag,
  headpat, boop, chat, nap, menu action or companion switch stops reading and stands her back up.
  `pixelState()` reports `reading`, `readT`, `readUntil` and `readAt`; her pixel right-click menu
  gains **Read her book 📖** / **Stop reading 📖** (`act: 'read'` in `pixelMenuAction`).
* **Pixel mischief — “Annoy me for attention” (v1.14.0):** an opt-in toggle (`S.mischief`, stored as
  `mischief` and off by default) set from a **Settings** On/Off row (`#setMischief`, wired like the
  other `.seg` toggles through `applyMischief`) or from the checkbox in her pixel right-click menu
  (`pixelMenuAction('mischief')`). The renderer mirrors it to main over `moe:set-mischief`
  (`desktop.setMischief`). Every 34–60 s while idle in pixel mode (and not sleeping, reading,
  chatting, held, falling or already busy), `pixelMischiefTick` calls `pixelMischiefNow`, which
  runs a 1.9 s taskbar-tap animation: a little white pixel cursor arrow (`drawMischiefOverlay` in
  `PIXEL_ART`) slides down to the bottom of the canvas, taps the taskbar with a click burst and a
  tiny hop, she looks down at it and says one of the open/close mischief lines, and ~600 ms in the
  renderer sends `moe:pixel-mischief` (`desktop.pixelMischief(kind, delay)`). Main then performs
  the action (`performMischief`): **open** launches a random app found via the Start Menu / app
  paths (`msedge`, `chrome`, `firefox`, `notepad`, `calc`, `mspaint`, `explorer`, `wt`, …) or opens
  a random site in the default browser, or — as a safe fallback / cute extra — her own local
  **Pay attention to me!** page (`assets/annoy.html`); **close** asks the foreground app's main
  window to close gracefully through a small PowerShell WinForms helper (`CloseMainWindow()`),
  skipping the shell, system windows and our own process. If her own pet window is in front,
  closing falls back to opening instead. An 8 s cooldown and the renderer's 34–60 s timer
  keep it endearing rather than constant; touching, dragging, chatting, sleeping or turning the
  toggle off cancels any pending action. In `--smoke` mode the action is simulated and recorded in
  `mischiefHistory` (it never opens or closes real windows), and `pixelState()` reports `annoy`,
  `annoyT` and `mischief`; the pixel menu also gains the checkbox **Annoy me for attention 😜** and
  **Tap the taskbar now 👆** (`act: 'annoy'`, opens something immediately).
* **Pixel props — spawnable bookshelf, pool & telescope (v1.15.0 → v1.19.0):** per-companion props
  from the pixel menu, persisted as `S.bookshelf` / `S.pool` / `S.telescope` (plus `S.book`, the
  index of Claude's current book) and mirrored to the menu payload (`bookshelf`, `pool`,
  `telescope`).
  - **Claude's bookshelf:** `CLAUDE_BOOKS` lists ten books (five Hegel works, *Faust*, *To the
    Lighthouse*, *Pride and Prejudice*, *Critique of Pure Reason*, *The Republic*) with short title,
    author and cover palette (`book`, `bookLt`, `bookDk`, `pageLine`). `pixelSetBookshelf(on)`
    toggles `S.bookshelf`; `startShelfPull()` picks a different book, sets a 1.9 s pull window
    (`PIX.pullUntil`/`PIX.pullStart`, `pixelState().pull`/`pullT`), says a title line
    (`bookPullLine`), and schedules a reading break right afterwards. `PIXEL_ART` draws the wooden
    shelf (`drawClaudeShelf`, 9 × 25 art px on the left with coloured spines and a little gold
    star), shifts Claude 2 px right (`tx`) to make room, and plays `drawShelfPull` (reach → tug a
    tiny book out with sparkles → hug it in with a heart). Her hugged and open books use
    `currentBook()`'s cover palette, and reading / ambient lines (`pixelReadLine`) sometimes name
    the book. With the shelf out she repeats the pull every 24–40 s and reads the book she picked.
    Menu items: **Spawn bookshelf 📚** / **Put bookshelf away 📚**, and **Pull a new book 📖**
    (`act: 'bookshelf'` / `'book'`).
  - **Moe's pool:** `pixelSetPool(on)` toggles `S.pool`; while it is on, the renderer keeps main's
    walker held (`pixelHold` every 5 s) so the scene stays in one spot, and `isPixelSwimming()` is
    true whenever she is not held, falling, sleeping, chatting, walking, nomming or busy with a
    headpat or mischief. `PIXEL_ART` draws the inflatable pool behind her (`drawPoolBack`), sits her
    lower in the water without legs while paddling both arms and wagging her tail above the surface,
    then overlays the front water with drifting ripple highlights, inflatable pink ring sides and a
    bobbing rubber duck (`drawPoolFront`). Pool lines (`PIXEL_POOL_LINES`, with the spawn / pack
    lines, exposed together as `pixelPoolLines`) are used for the spawn / swim / ambient chatter.
    Menu items: **Spawn pool 🏊**
    / **Drain pool 🏊**, and **Go for a swim 🏊** (`act: 'pool'` / `'swim'`).
  - **Gemini's telescope (v1.19.0):** `pixelSetTelescope(on)` toggles `S.telescope` and
    `startTelescopeLook()` plays a ~2.9 s stargazing window (`PIX.lookUntil`/`lookStart`,
    `pixelState().look`/`lookT`). `PIXEL_ART.drawGeminiTelescope` draws the star-blue refractor
    on a tripod (x = 29), shifts Gemini 4 px left and swaps her right arm up to the eyepiece while
    `pose.telescope` is set, and `drawTelescopeSparkles` adds twinkling stars + a periodic
    shooting star. Main opens a second click-through overlay (`telescopeWin`,
    `index.html?prop=telescope`) at `state.telescopeX`; she walks to it at 64 px/s
    (`telescopeLookJourney`, `walkGoal: 'telescope'`), gets `pixel-look` (`petReachedTelescope`),
    and repeats every 24–40 s. Menu items: **Spawn telescope 🔭** / **Put telescope away 🔭** and
    **Look at the stars 🔭** (`act: 'telescope'` / `'look'`, `moe:pixel-telescope-look`).
    Line pools: `PIXEL_TELESCOPE_SPAWN_LINES`, `PIXEL_TELESCOPE_PACK_LINES`,
    `PIXEL_TELESCOPE_LOOK_LINES`, `PIXEL_TELESCOPE_IDLE_LINES` (exposed through
    `window.Moe.pixelTelescope*Lines` for smoke tests).
  - `pixelState()` adds `shelf`, `pull`, `pullT`, `book`, `bookTitle`, `bookIdx`, `pool`, `swim`,
    `swimT`, `telescope`, `look`, `lookT`, `lookAt`, `atTelescope`, `telescopeDraw` and `prop`
    (`'bookshelf'` / `'pool'` / `'telescope'` / `''`).
* **App awareness (v1.20.0):**
  - **Local foreground watcher:** `assets/app-watcher.ps1` is a hidden PowerShell helper started by
    main only while `winState.pixel` is true and the setting is on. Every ~2 s it reads only the
    foreground window's process name, description and title via Win32 `GetForegroundWindow` /
    `GetWindowThreadProcessId` / `GetWindowText` and prints a JSON line when that changes. No
    screenshots, keystrokes, window content, network calls or disk writes; main kills it when pixel
    mode ends or the setting is turned off (`ensureAppWatcher` / `stopAppWatcher`; skipped in
    `--smoke`, where synthetic events are fed straight to the classifier).
  - **Classifier (`electron/main.js`):** `classifyApp(proc, title, desc)` returns `null` for ignored
    apps (own `DeepSeek Moe` / Electron windows, Explorer, shell, taskbar, etc.) or
    `{ category, appId, label, aiId? }`:
    - `video` / `social` — browser tab titles matched against a small allow-list (YouTube, Twitch,
      Netflix, Disney+, Prime Video, Hulu, Crunchyroll, Vimeo / Twitter-X, Reddit, TikTok,
      Instagram, Facebook, Bluesky, Tumblr) plus Discord; generic page titles are never classified.
    - `ai` — DeepSeek (label *DeepSeek* / *DeepSeek Harness*), Claude (*Claude* / *Claude Code*),
      Gemini (*Gemini* / *Google AI Studio*), Codex, ChatGPT, and DeepAI Code. AI title matching is
      skipped for coding IDEs so `claude.js - ... - Visual Studio Code` stays `coding`.
    - `coding` — VS Code/Cursor/Windsurf/JetBrains/Visual Studio/Sublime/Notepad++/terminals/Git
      Bash/GitHub Desktop/Postman/Docker Desktop/Vim etc. (by process name or description).
    - `game` — curated game executables plus well-known game title patterns.
    `appInfoForPet(pet, info)` adds `own` (her own AI app: Moe→DeepSeek, Claude→Claude,
    Gemini→Gemini), `rival` (any other AI app) and `companion`.
  - **Delivery (no cooldowns, v1.21.0):** `maybeReactToApp(info)` has **no global, category or
    per-app cooldown** — every foreground change is sent as `pixel-react-app` via `petSend` to the
    primary pixel pet (and, in duo mode, a follow-up to the buddy 1.5 s later). The renderer's
    quiet-state guard (most importantly the **nap/sleep blocker**) is what holds a reaction back
    while she is napping, reading, chatting, held, etc. `appWatchState` records the last checked
    app / reaction for the smoke test. `moe:app-watch` (preload `desktop.appWatch`) sets
    `appWatchEnabled`; the reaction command is sent outbound to the renderer.
  - **Renderer:** `APP_LINES` holds per-companion (`moe`, `claude`, `gemini`) line packs for
    `aiOwn`, `aiRival`, `coding`, `game`, `video`, `social`, each with base deredere lines and
    personality overrides (`persona.yandere/rival` includes "Why are you using {app} instead of
    me?" lines, plus tsundere/kuudere/dandere/himedere variants). `appReactNow(info)` replaces
    `{app}` with the label, picks the companion/personality pool (`appLinePool`), sets a matching
    pixel reaction face, calls `pixelSay` for ~3.2 s and stores `PIX.lastAppReact`. It stays quiet
    while inactive/disabled/sleeping/held/chatting/duo/reading/pulling/stargazing/headpat/eating/
    mischief/greeting. Main's `pixel-react-app` command calls `appReactNow(..., {source:'main'})`.
    Settings (`S.appAwareness`, default on, persisted) and the pixel menu checkbox call
    `applyAppAwareness`, which also syncs `desktop.appWatch`.
  - **APIs:** `window.Moe.appReact(info)`, `appReactLines(companion, key, personality)`,
    `getAppAwareness()`, `setAppAwareness(on)`; `pixelState()` adds `appAwareness` and `appReact`
    (last reaction record); menu payload adds `appAwareness`; `act: 'appAware'`.
* **World-anchored bookshelf & pixel duo (v1.16.0):**
  - **Fixed bookshelf:** the shelf is no longer painted into Claude's pet canvas while she is away.
    Instead main opens a click-through transparent overlay window (`shelfWin`, 144 × 236,
    `index.html?prop=shelf`, always-on-top, mouse-ignored, focusable: false) at the shelf's world x
    on the taskbar line, showing only the wooden shelf via `PIXEL_ART.drawProp('shelf')` /
    `body.prop` CSS. `openShelfFor(pet)` stores `state.shelfX` and schedules the next automatic
    pull (`pullAt`); `closeShelfFor(pet)` destroys the overlay and clears the props. Claude walks to
    the shelf (`shelfPullJourney`, `walkGoal: 'shelf'`, 64 px/s), snaps to it, gets the
    `pixel-pull` command (`petReachedShelf`), and draws the pull animation at the shelf before
    walking off again; while away `PIXEL.atShelf` is false and no shelf is drawn on her canvas.
    `requestShelfPull(pet)` (menu *Pull a new book 📖* via `moe:pixel-pull-book`) walks her over on
    demand. `keepPetAboveShelf()` keeps both pet windows above the overlay; the overlay bounds follow
    the primary display's taskbar line. Props are still mirrored via `moe:pixel-props` so the pool
    (Moe's, drawn under her) and the shelf (Claude's, a separate window) work at the same time.
    Main's shelf timer is checked before random-stroll timers and briefly pauses wandering just
    before a pull is due, so a fresh stroll cannot postpone the walk to the shelf. When Claude
    stands up from reading early, the renderer sends `moe:pixel-hold-clear` (preload
    `pixelHoldClear`) so the walker resumes immediately instead of waiting out the old reading
    hold.
  - **Two pixel companions:** the pixel engine in main was refactored from one global `PIXEL` state
    to per-pet state (`newPixelState()`), with `primaryPet` wrapping the main window and
    `buddyPet` wrapping a second frameless transparent `BrowserWindow` (`inviteBuddy`). Helpers take
    a `pet` and resolve the right window/state (`petActive`, `petOfEvent`, `petSend`,
    `movePixelWin`, `pixelNotifyWalk`, `pixelGround`, `wakePixel`, `pixelTouch`,
    `restorePixelBounds`, `setPixelChat`, `startPixelLoop`/`stopPixelLoop`, `pixelTick`). The guest
    window loads `index.html?buddy=<other id>`; the renderer boots in buddy mode (sets its
    character to the guest without overwriting the saved primary character, no greet/chat/idle
    panel, skips panel bridge, `applyPixel(true)` directly) and exposes `window.Moe.isBuddy`.
    Menu items for the primary are populated dynamically: *Invite Claude/Moe to pixel mode 🐾*,
    *Chat with Claude/Moe 👋*, *Send Claude/Moe home 🏠*; the buddy's own menu offers only
    *Send <primary> home 🏠*. Dismissing the primary, compacting, hiding to tray or switching the
    companion all call `dismissBuddy()` and `closeShelfFor(null)`.
  - **Duo conversations:** `DUO_TALKS` in main holds eight four-line scripts alternating Moe and
    Claude. A 200 ms `duoTick()` approaches (`approachUntil`, `walkGoal: 'duo'`) until the two pets
    are within 168 px (enlarging gaps > 170 px by walking both to a 150 px gap), sends
    `pixel-talk {text, duration, dir}` to the speaker and `pixel-listen {dir}` to the listener
    (listener clears her bubble and faces the speaker; speaker faces the listener, stops reading,
    shows the bubble), waits for the line duration + 240 ms, then swaps. Conversations end after
    four lines and record `DUO.last`/`DUO.history`; automatic chats are scheduled 38–60 s apart
    (`DUO.nextAt`, 45 s initial delay in smoke), manual chats start from the menu. Both renderers
    handle `pixel-duo {active}`, `pixel-talk`, `pixel-listen`, `pixel-face`; during a chat the
    renderer suppresses ambient chatter, reading and mischief. `pixelState()` adds `duo` (and the
    buddy reports `buddy: true`), `window.Moe.pixelPullBook()` triggers the shelf walk, and
    `window.desktop.pixelLeave()` lets a buddy ask main to dismiss itself on Esc.
* **Standing on windows, launch wave & startup greeting (v1.17.0):**
  - **Window perch:** `assets/window-helper.ps1` is a tiny hidden PowerShell process (started on
    demand in pixel mode, stopped when pixel mode/compact/tray-hide/quit) that answers line commands
    on stdin in JSON: `AT <x> <y> <excludePid>` finds the topmost visible, uncloaked, non-minimised
    window containing the physical-pixel point (using `DwmGetWindowAttribute` extended frame bounds,
    skipping shell/tool/tiny/untitled windows and our own pid), and `RECTS <hwnd,...>` returns their
    current rects. Main converts physical ↔ DIP with `screen.screenToDipPoint` / `dipToScreenPoint`.
    On pixel drop (`moe:drag-end`) `findWindowAtCursor()` asks `AT` at the cursor and rejects windows
    that are too narrow or flush with the top of their display (maximised/fullscreen); otherwise
    `attachSurface()` snaps her feet to `top - H`, clamps x inside the window, and sends
    `pixel-perch {on, title}` (the renderer plays a 1 s wave and says one of the new perch lines).
    Per-pet state gains `surface = {hwnd, fake, left, top, right, bottom, title, cls}`; `pixelGround()`
    returns the window's top edge while perched (so `pixelTick` walks within it, falls land on it and
    she stays on it), `duoPair()` only pairs companions on the same surface, and the bookshelf overlay
    still lives on the desktop floor (`desktopGround`). A 220 ms `pollPerchedWindows()` sends `RECTS`
    while she stands on a real window: `applySurfaceRect()` carries her along as it moves/resizes and
    `clearSurface()` starts her fall to the desktop when the window closes/minimises/maximises;
    picking her up, opening the mini chat or hitting a menu cancels the surface. The renderer shows
    the window title briefly and handles `pixel-fall` / `pixel-perch`. In `--smoke` mode a synthetic
    `moe:pixel-perch-test` hook (`window.desktop.pixelPerchTest`) exercises the same attach/walk/
    follow/fall path against a fake top-of-screen window without touching real windows.
  - **Launch at startup:** `winState.launchAtStartup` is saved in `window-state.json`; main exposes
    `moe:get-launch-startup` / `moe:set-launch-startup`, backed by Electron's
    `app.getLoginItemSettings` / `app.setLoginItemSettings` with `path: process.execPath` and
    `args: ['--startup']` (or `[app.getAppPath(), '--startup']` in source mode). Launching with
    `--startup` sets `startupLaunch`, forces pixel mode (not compact) on boot and reports
    `startup: true` from `moe:get-mode`; Settings has a **Launch at startup** On/Off row (`#setStartup`)
    and the tray menu has a *Launch at startup (pixel mode)* checkbox. In `--smoke` mode the OS login
    item is simulated and the setting is still persisted/restored.
  - **Waving & greeting:** every entry into pixel mode sets `PIX.launchWaveUntil` (+2.6 s) and
    `pixelFrame()` raises one arm (`armUp: 'wave'`, `waveOff` flips every 150 ms so the hand waves
    side to side) for a 2.6 s hello. A startup launch (and `moe:pixel-greet` / `pixelStartupGreeting()`)
    instead runs a 3.4 s greeting: she stops walking/reading/chattering, says a time-of-day line
    (`PIXEL_STARTUP_PARTS` / `CLAUDE_LISTS.pixelStartup` / `GEMINI_LISTS.pixelStartup`), both arms
    alternate raised ('both' while hopping, 'wave' while settling), and `drawGreetOverlay()`
    sprinkles stars, rising hearts and side rays around her (gold/pink for Moe, gold/blush for
    Claude, gold/blue for Gemini). `greetHopAt()` adds a double hop on
    the 38 × 48 canvas without changing the hit boxes. `pixelState()` reports `launchWave`,
    `greeting`, `greetT`, `greetState`, `armUp`, `waveOff`, `perched` and `perchTitle`.
* **Personalities** – `PERSONALITIES` in `app.js` lists the six dere types (id, name, emoji, blurb
  and the paragraph used for the optional AI chat system prompt). They apply to all companions:
  for Claude and Gemini, every pack line is run through `localizeCharacter()`, their deredere
  pools are `CLAUDE_PACK` / `CLAUDE_LISTS` and `GEMINI_PACK` / `GEMINI_LISTS`, and the AI prompt
  is rewritten to the active companion's name, look and theme. Deredere uses the built-in default
  line pools (`REPLIES`, `ACTIONS[].lines`, `CMD_LINES`, `IDLE_LINES`, `PIXEL_LINES`); each other type
  has a `PERSONA_PACKS[id]` pack that overrides chat intents, command replies, action lines
  (`pat`/`hug`/`boop`/`snack`/`plankton`/`play`), idle chatter (`idle`) and pixel-pet lines (`pixelIdle`,
  `pixelPickup`, `pixelSleep`, `pixelWake`, `pixelPlankton` for Moe, and `pat` lines reused as
  Claude's headpat lines via `headpatLine()` / `personaList('pat', …)`) plus a `flavor` line appended to neutral content (jokes,
  facts, songs, weather, time, date, question fallbacks). Every line goes through `lineFrom(key)` /
  `personaList(key, base)`, which look up the current personality's pack first; a `switch` line is
  said when you pick a new personality. The choice is stored as `personality` in
  `localStorage` (`deepseek-moe:v1`) and validated on load. Since v1.21.0 the saved `personalities`
  map holds one choice per companion, with signature defaults `moe → deredere`,
  `claude → yandere`, `gemini → dandere` (`PERSONALITY_DEFAULTS` / `defaultPersonalityFor`).
  `applyCharacter()` restores that companion's saved pick (or her default the first time), the
  old single `personality` value is migrated for the current companion, and *Reset Moe* restores
  the defaults. `window.Moe` exposes `personalities`, `personalityPackage`, `getPersonality`,
  `setPersonality`, `aiPrompt` and `faceState` for debugging and the self-test.
* **Personality facial expressions** – every `PERSONALITIES` entry has a `face` config
  (`eyes` / `mouth` / `blush` / `brows`) that is layered over `BASE_FACE` for calm base states
  (`idle`, `focused`, `hungry`) in `applyState()`, while transient moods (`happy`, `loved`,
  `excited`, `sleep`, `wince`, `think`) keep their shared universal expression unless a
  personality reaction overrides it for that interaction (see the next bullet). The SVG face in
  `index.html` gained three extra eye sets — `#tsunEyes` (narrowed, inner corners dipped, irises
  glancing aside), `#coolEyes` (calm half-lidded) and `#yandereEyes` (wide eyes with pink heart
  highlights) — plus new mouths (`mouth-pout`, `mouth-neutral`, `mouth-wavy`, `mouth-smug`,
  `mouth-grin` with a little fang) and a `#brows` layer with five sets (`angry`, `worried`,
  `calm`, `arched`, `soft`). CSS reveals the active set through `#char[data-eyes]`,
  `[data-mouth]`, `[data-blush]` (including `none` for Kuudere's no-blush look) and
  `[data-brows]`; Claude's dark-brown line colour and amber iris gradient overrides also cover the
  new `.face-eyes` and brow paths. Configs: Deredere keeps the classic bright face; Tsundere gets
  `tsun` eyes + `pout` + `soft` blush + `angry` brows ("Hmph!"); Kuudere gets `cool` eyes +
  `neutral` + `none` blush + `calm` brows; Dandere gets normal glossy eyes + `wavy` + `max` blush
  + `worried` brows; Himedere gets `cool` eyes + `smug` + `soft` blush + `arched` brows; Yandere
  gets `yandere` eyes + `grin` + `max` blush + `soft` brows. `applyPersonality()` refreshes the
  face on silent switches too, and `faceState()` reports the current config/dataset for tests.
  In pixel mode `pose.personality` drives matching 38 × 48 expressions in both `drawHead()` (Moe)
  and `claudeHead()` (Claude), but **pixel eyes always stay the classic big chibi eyes** (the
  personality eye sets are chat-mode only): only mouths and blushes differ — Tsundere's tiny pout,
  Kuudere's short flat mouth and no blush, Dandere's wavy mouth and 2 × 2 blush, Himedere's
  raised-corner smirk, Yandere's wide open grin with a white fang and max blush. `pixelMouth()` and
  `pixelBlush()` also render the same mouth/blush tokens for temporary `pose.face` reactions (boop,
  feed, Claude headpat) so interactions show the personality's reaction in pixel mode too. Blinking,
  talking, nibbling, being held and Claude's happy closed-eyes headpat expression still take
  priority.
* **Personality reactions** – every personality (except default Deredere, which keeps the shared
  reactions) has a `reactions` map keyed by action (`pat`, `headpat`, `hug`, `boop`, `snack`,
  `plankton`, `play`) and chat mood (`chat_loved`, `chat_happy`, `chat_excited`). Each entry holds
  partial `face` fields layered over `BASE_FACE` for the flash, and optionally a `mood` override
  (Tsundere/Himedere boop → `annoyed`, which has its own `BASE_FACE` entry and `MOOD_INFO` pill).
  `doAction()` calls `flashReaction(name, a.mood, a.moodMs)`, and offline chat replies use
  `playReplyAct(act)` → `flashReaction('chat_' + mood, mood, 1900)`; `flashMood(name, ms, face)`
  applies the override then restores the base/personality resting face on timeout. Examples:
  Tsundere boop = `tsun` eyes + `pout` + `angry` brows + annoyed mood, Tsundere pat/hug =
  `tsun`/`pout`/`max` blush/`angry` (flustered), Kuudere pat = `cool` eyes + `smile` + soft blush
  + `calm` brows, Kuudere boop = unchanged deadpan `cool`/`neutral`/`none`/`calm`, Dandere boop =
  shiny normal eyes + `wavy` + `max` + `worried`, Himedere boop = `cool` + `pout` + `arched` brows
  + annoyed mood, Yandere boop = `yandere` + `grin` + `max` + `soft`. In pixel mode `pixelReact()`
  stores `{mouth, blush}` + `reactUntil` in `PIX`, `pixelFrame` passes it as `pose.face`, and
  `pixelState().reaction` reports it for tests. `window.Moe.personalities` also exposes each
  `reactions` map.
* **Outfits** – every outfit is a group of extra SVG garment paths in `index.html` marked
  `class="outfit outfit-<id>"` (coat/scarf, sundress, magical dress + tiara + wand, and their sleeves),
  while the original maid garment groups are marked `.o-maid`. CSS in `styles.css` hides all `.outfit`
  groups and the maid layers by default and reveals the active one through `#char[data-outfit]`, so
  switching outfits is purely a `data-` attribute change (the tail, hair, ears, ahoge and face stay
  live and animated). `OUTFITS` in `app.js` lists the four looks (id, name, emoji, blurb, the
  description added to the AI system prompt and a couple of outfit lines); `applyOutfit(id)` updates
  the attribute, the Settings cards and `localStorage` (`outfit`, validated on load, default `maid`).
  The winter beanie and summer sun hat are drawn without her ahoge (CSS hides `.ahoge` for
  those two outfits, and in pixel mode the pixel hats cover the top of her head and the ahoge
  grab spot is disabled). `window.Moe` exposes `outfits`, `getOutfit`, `setOutfit` and
  `outfitLines`.
* **Pixel outfits** – `PIXEL_ART.draw(ctx, pose)` takes `pose.outfit` and draws the matching
  garments and headwear on the 38 × 48 canvas: maid (white lace headdress + apron), winter (blue
  pompom beanie + cream coat with fur hem, toggles and coral scarf), summer (tall straw sun hat
  with sky-blue ribbon + white/sky sundress) and magical girl (golden tiara with star gem + pink
  dress, gold belt/trim and a star wand in her hand that moves with her arm). Sleeve colours
  follow the outfit and bare arms get little wrist bands/cuffs. In pixel mode the **right-click
  menu** has an Outfit submenu (radio items, current one checked) that swaps the outfit with an
  in-character line; `pixelState().outfit` reports what she is wearing.
* **Feeding plankton (Moe)** – a `plankton` action alongside snack: the full-panel dock has a
  **Plankton 🦐** button (also the `K` key, the chat phrase "plankton"/"krill"/"feed her", or the
  pixel pet's right-click menu). It raises fullness and bond like a snack, plays the `nom` motion
  with a burst of 🦐/🫧 particles in the full panel, adds a plankton line to chat (with
  personality-specific lines in each `PERSONA_PACKS` entry) and triggers the AI prompt's mention
  of feeding. In pixel mode it wakes her, says one of the pixel plankton lines in her bubble, and
  draws a `nom` pose for ~1.5 s: her mouth opens and closes in a chew while little teal
  `plank`/`plankDk` specks drift toward her face. The action grid uses a 12-column layout so Moe's
  seven buttons form two balanced rows: Pat / Hug / Boop / Snack on top and Plankton / Play / Focus
  below. **Claude has no plankton interaction**: her dock hides the Plankton button (six buttons),
  her pixel menu shows *Headpat her* in its place, there is no feeding or `nom` pose for her, and
  typing "plankton"/"krill"/"feed me" in chat makes her gently decline with one of her
  `CLAUDE_PACK.noPlankton` lines (without raising fullness).
* **Claude headpat** – left-clicking Claude's **head** gives her a headpat instead of a boop.
  In panel/compact mode a press that ends on her face/hair (`isHeadPoint`, an ellipse over her
  head) runs the `headpat` action: she blushes with a happy mood, squishes with a heart burst, adds
  a headpat line, gains a little bond, and **leans her head toward the cursor** for ~1.9 s —
  `setHeadpatLean` maps the vector from her face centre to the click point onto `--pat-x`/
  `--pat-y`/`--pat-r` CSS variables applied to **both** `#head` and `#claudeHairBack` with the
  same springy transition, while pointer movement keeps the lean following the cursor — her face,
  front hair, crown and long back hair lean together as one head, so the hair never looks detached.
  The lean is mostly a tilt around the neck/collar pivot at 210 276 (rotation up to ±7.5°) with
  only a tiny translation (±10 px sideways, ±4 px vertical), keeping her chin tucked into her
  collar so no stretched-neck column opens up between her chin and bow. A cream high-collar
  backing path `<path d="M176 242…">` hidden behind her chin/collar in `#claudeBody` catches any
  remaining sliver so the neck stays connected. Outside headpats `updateHead()` gives `#head` and
  `#claudeHairBack` the **same** pointer-following transform (translate ±5/±3.5 px, rotate ±3.2°
  around the neck at 210 276, 0.45 s transition), while the idle `hair-sway` animation lives on an
  inner `.claude-hair-sway` group so both transforms compose — keeping her face, bangs, crown and
  back hair turning as one head at hard left/right. `resetHead()` clears both, and the sleep pose
  rule tilts `#head` and `#claudeHairBack` together. `#char[data-headpat="on"]` enables the 0.22 s
  headpat transform on both elements and the style is cleared by `stopVectorHeadpat()` on
  character switch.
  Headpats also use the personality reaction face when one exists (e.g. Tsundere pouts and blushes
  while leaning in; Claude's pixel headpat keeps her happy closed eyes but uses the reaction
  mouth/blush). Clicking elsewhere still boops her, and "pat" / "headpat" in chat triggers the same
  leaning headpat (with her own `CLAUDE_PACK.headpat` lines when the personality has no pat pool).
  In pixel mode, **left-clicking her pixel head** (`isPixelHeadPoint`, an ellipse on the top of
  the 38 × 48 sprite, mirrored when she faces left) or choosing *Headpat her* from the right-click
  menu runs `pixelHeadpatAt`: she wakes, loses her walk/nap pose, says one of
  `CLAUDE_LISTS.pixelHeadpat` (or the personality's `pat` lines) in her bubble, gains bond, and
  for ~1.9 s `pixelFrame` draws her with happy closed-eye `^^` arcs, a blush, a cat mouth and two
  bobbing pink pixel hearts while her **whole body leans toward the cursor** (the entire back
  hair + body + head group is translated together by up to 2 art px sideways and 2 px up,
  mirrored correctly for her facing direction; her feet never leave the canvas, the ground shadow
  stays put, and the neck stays a normal fixed 2 × 3 rect so there is no stretched-neck look).
  Clicking her body still boops her, and double-clicking (including on her head) still opens the
  mini chat.
* **Pixel pet** – `PIXEL_ART` in `app.js` draws a 38 × 48 pixel chibi (palette, shape helpers, an
  ahoge curling up from the centre of her headdress, a chunky whale tail with a two-lobed fluke,
  walk/held/wave/blink/nap poses) onto a `<canvas>` with `image-rendering: pixelated`. Each art pixel is
  drawn on a whole number of device pixels (≈3.33 CSS px — 5 device px per art pixel at 150% display
  scaling, 3 at 100%), so she stays crisp on any display and is a little smaller than the first
  version. The canvas lives in an otherwise hidden page (`body.pixel`); the main process shrinks the
  window to 144 × 236, puts it on the bottom edge of the display and runs the stroll loop: every
  2–4 s she either walks 40–220 px in one direction at 34–56 px/s (the renderer gets `pixel-walk`
  commands so she animates and faces the right way — mirrored while heading right so her tail trails
  behind her) or pauses/turns. A small timer in the renderer makes her say one of ~16 pixel-pet lines
  every 13–29 s in the speech bubble and pauses the stroll while she talks. Dragging uses the same
  `moe:drag-*` IPC in free-move mode: picking her up says one of 6 pickup lines (one of 5 ahoge
  lines if the press landed on her ahoge, one of 6 tail lines if it landed on her tail), her eyes
  shift one row down and glance left/right/centre while she's held or falling, and on drop gravity in
  the main loop floats her back to the bottom (`pixel-land`). If the pointer went down on the ahoge
  (a hit box on the top rows of the canvas, mirrored when her sprite is flipped) she switches to the
  hanging pose: the ahoge is redrawn stretched up to row 0 (its gripped tip stays under the cursor),
  her body and head shift down two pixels and sway side to side with a short dangling leg pose, and
  her tail droops. A hit box over her whale tail (the right-hand fluke and peduncle, mirrored when
  flipped) switches to the tail-hanging pose instead: while she dangles, the canvas temporarily
  grows `TAIL_HANG_EXTRA` = 10 extra rows taller upward (its bottom edge is anchored, so the top
  rises into the empty bubble space; it snaps back to 38 × 48 on drop) and the tail is redrawn
  centred at the top of the taller canvas (fluke at row 0, middle column) with its peduncle
  lengthened to 7 + 10 rows so it is clearly visible above her feet, while her whole upside-down
  body is drawn shifted down by those 10 rows — feet up in the air, apron/skirt/hair upside down
  and the ahoge pointing down — swinging side to side like a pendulum (`tailSway`, ±3 px, while the
  fluke stays anchored under the cursor). A `tail-hang` class on the pet wrapper swaps the speech
  bubble to a compact top-aligned style so it never covers the visible tail. Because the tail moves
  to the centre of the canvas and the canvas grows upward, the drag start carries both an offset
  down (`shiftY`, the tail's height plus the 10 extra rows at the moment of the grab including its
  wag and her body bob) and sideways (`shiftX`, the grab's offset from the canvas centre): main
  moves the window by that offset, so the tail's fluke stays right under the cursor while her body
  sways beneath it instead of appearing to be held by her hair or drifting off to one side. (Near
  the bottom edge her hanging head can dip below the taskbar until you lift her.) While she is not hovered or
  dragged the window is `setIgnoreMouseEvents(true, { forward: true })`, so only the sprite is
  clickable.
* **Pixel pet nap & mini chat** – the main loop keeps a 40 s `sleepAt` timer that every interaction
  resets (`moe:pixel-touch`, drags, opening or sending from the chat box). When it runs out she stops
  wherever she is, snaps to the ground and sends `pixel-sleep`; the renderer draws a sitting nap pose
  (body shifted down, legs tucked, eyes closed, breathing bob, `z z` pixels drifting up) and swaps her
  ambient lines for sleepy ones. Clicking or dragging wakes her with a wake-up line. A double
  left-click (two clicks within ~420 ms) toggles the mini chat: `moe:pixel-chat` grows the window
  upward to 320 × 408 around her centre (keeping her feet on the same ground line), makes the whole
  window interactive, focuses the input, and mirrors the shared chat history + typing indicator into
  the little box above her; messages go through the same `sendUserText` pipeline (offline brain or
  the optional AI chat), so both the box and her bubble answer. Closing restores the exact 144 × 236
  pet window and click-through. Chatting pauses the stroll and the nap timer.
* **Pixel right-click menu** – right-clicking the sprite sends `moe:pixel-menu` with her current
  character, outfit, personality, reading flag and the outfit/personality/companion options. Main
  builds a native Electron `Menu` listing every pixel interaction — **Boop her**, **Feed plankton**
  (Moe), **Headpat her 🤚** (Claude / Gemini), **Read her book 📖** / **Stop reading 📖**
  (Claude), **Chat with Moe / Claude / Gemini** (or Close chat), **Let her nap** / **Wake her up**,
  the **Annoy me for attention 😜** checkbox (and **Tap the taskbar now 👆**), an **Outfit**
  radio submenu (Moe only), a **Personality** radio submenu, a **Companion** radio submenu
  (🐋 DeepSeek Moe / 🧡 Claude / ✨ Gemini), **Open full panel & chat** and **Hide to tray** — and
  each click sends a `pixel-action` message back to the renderer's `pixelMenuAction(act, arg)`
  (boop / feed / headpat / read / chat / sleep / outfit / personality / character), so menu
  choices behave exactly like the direct gestures. In `--smoke` mode the menu isn't popped up; the
  self-test inspects the built template and invokes its click handlers (including switching to
  Claude and Gemini, exercising their Headpat her and Read her book items, and switching back
  through the Companion submenu).
* **Main process** – creates a frameless `transparent` `BrowserWindow`, keeps it above other windows
  (toggleable), remembers its position per mode (`window-state.json`), toggles between the pixel /
  compact / full sizes over IPC, and owns the tray icon/menu and the pixel walker/gravity loop. A
  second launch focuses the existing window. Closing the window (Alt+F4 / taskbar) is intercepted:
  the renderer is asked to open the same "background or close completely?" prompt as the title-bar ✕
  (in pixel-pet mode a native dialog asks instead, since the 144 × 236 window is too small for the
  prompt). The main process keeps `currentCharacter` in sync via `moe:set-character`, so tray
  labels, tooltip, the close dialog and the pixel menu all name the active companion and title. Choosing *Leave running in the background* hides the window to the tray; *Close
  completely* quits the app.
  It also owns the optional AI chat: `moe:ai-get / moe:ai-set / moe:ai-chat` IPC handlers read
  `ai-config.json` and POST to `<baseUrl>/chat/completions` with the stored key, so the key never
  enters the renderer. Any OpenAI-compatible provider works (DeepSeek, OpenRouter, Gemini, Groq,
  local Ollama); local base URLs (`localhost` / `127.0.0.1`) don't need a key at all.
* **Privacy** – the renderer is sandboxed from Node (`contextIsolation: true`, `nodeIntegration:
  false`) and navigation and pop-ups are blocked. The app makes **no outbound requests unless you
  turn on AI chat** (in that mode only the chat messages, plus your name, her mood and recent
  history as context, are sent to the API endpoint you configured) or the opt-in taskbar mischief
  feature (which opens apps / web pages in your browser). Settings, bond level and chat history
  live in `%APPDATA%\DeepSeek Moe` (`window-state.json`, `ai-config.json`, and Chromium's local
  storage); delete that folder (or use *Settings → Reset Moe*) to start fresh.

---

## Build from source

### Option A — no tooling required (what was used to produce `dist\`)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-portable.ps1
```

The script:

1. downloads Electron 45.8.2 (win32-x64, ~158 MB) into `%LOCALAPPDATA%\DeepSeekMoeBuild` — cached for later builds;
2. renders `assets/icon.svg` to `icon.png` + multi-size `icon.ico` with Electron;
3. assembles `dist\DeepSeek Moe-win32-x64\` with the app in `resources\app`, trims unused locales and
   renames `electron.exe` to `DeepSeek Moe.exe`;
4. stamps the exe icon and version info with `rcedit`;
5. launches the packaged app in self-test mode (`--smoke`): it pats Moe, chats, opens Settings to
   check the new **Companion** picker (three cards, Moe selected by default; picking Claude swaps
   the whole SVG character — Moe's hair/body/tail/ahoge hidden, Claude's hair/body shown — updates
   the brand, title, placeholders and color theme, persists `character`, plays Claude's switch
   line, answers pats from `CLAUDE_PACK`, hides the outfit cards with her note, hides her
   Plankton button, builds an AI prompt that starts "You are Claude" and mentions headpats, checks
   that a hard look right gives `#head` and `#claudeHairBack` the same transform (with the sway
   animation on the inner group so it can't override it), left-clicks her
   head in the panel (her head leans toward the cursor with translation bounded to ±10/±4 px so
   her chin stays tucked in the collar, happy state, `CLAUDE_PACK.headpat` line,
   bond up, fullness unchanged, and her back hair has the same headpat transform as her head so
   it leans with her instead of detaching), checks that "plankton" in chat makes her decline
   without feeding and that saying "headpat" makes her lean; then picks **Gemini** from the cards
   and repeats the whole check — her hair/body/glasses/star clip shown while Moe's and Claude's
   layers hide, her iris gradient and face line colour, placeholders/title, `GEMINI_PACK` switch
   and pat lines, "You are Gemini" prompt mentioning silver hair, overalls, glasses and headpats
   (no plankton), a Tsundere prompt in Gemini's voice, the same head-track on `#geminiHairBack`
   and the bounding-box headpat lean with her back hair moving with her head — then switches back
   to Moe and confirms her Plankton button, prompt, cleared headpat state and hidden Claude/Gemini
   layers are restored), checks the
   Personality menu (six cards, Deredere selected for Moe by default, the default map is Moe
   deredere / Claude yandere / Gemini dandere, switching to Claude and Gemini applies their own
   defaults and per-companion memory restores each one's pick, clicking Tsundere persists
   the choice, plays a switch line, answers a greeting in tsundere voice and changes the AI prompt,
   checks the resting `data-eyes`/`data-mouth`/`data-blush`/`data-brows` face for every personality
   — Tsundere's `tsun`/`pout`/`angry`, Kuudere's `cool`/`neutral`/`none`/`calm`, etc. — and that
   Deredere restores the classic `normal`/`open`/`soft`/no-brow face, a pat under Kuudere uses her
   line and triggers her cool-smile reaction face, then exercises the personality interaction
   reactions — Tsundere boop = `annoyed` mood with `tsun`/`pout`/`angry` face, Tsundere pat =
   blushing flustered pout (`max` blush), Dandere boop = `wavy`/`max`/`worried`, Himedere boop =
   `annoyed` mood with `cool`/`pout`/`arched` brows, Yandere boop = `yandere`/`grin`/`max`/`soft`
   — then back to Deredere), checks the Outfit menu (four cards
   with Classic Maid selected by default; picking Cozy Winter, Summer Breeze and Magical Girl swaps
   the SVG garment layers and headwear, persists the choice, plays an outfit line and updates the
   AI prompt — and confirms the winter/summer hats hide her ahoge — before switching back to the
   maid outfit; in pixel mode it also checks that the pixel sprite changes for each outfit),
   checks the new plankton feeding (seven dock buttons laid out in the grid, the Plankton button
   raises fullness, bond and chat messages with a plankton line and particles, and typing "have
   some plankton" feeds her too), exercises the
   DeepSeek AI chat path against a throw-away local mock endpoint (no internet needed), runs a
   (shortened) focus session, switches to compact mode, enters pixel pet mode (checks the 38 × 48
   canvas scaled on whole device pixels, that she starts on the ground, walks on command with her
   tail behind her, speaks, cycles every personality on the pixel sprite (capturing the Tsundere
   pixel face — classic eyes, pout mouth), can be dragged, dropped from a height and lands back on the ground at
   the exact 144 × 236 size, grabs her by the tail (the canvas grows to 38 × 58 for the longer
   tail handle while her body hangs upside down and sways, the window shifts so the fluke stays
   under the cursor, the bubble shows a compact tail line, and everything snaps back to 38 × 48
   after the drop), right-clicks her to check the pixel menu opens with all items, four outfits,
   six personalities, all three companions and the right radio checks, exercises the menu's Feed
   plankton and Outfit items end-to-end (nom + line + bubble + pixel mode still on, outfit
   changes/persists with its line), checks a Tsundere pixel boop reaction (`reactFace` =
   `pout` + `soft` blush, classic eyes unchanged), then uses the Companion submenu to switch the pixel pet to
   Claude (her sprite is redrawn in orange with the `claude` outfit, the switch line shows in her
   bubble, her menu drops the Outfit submenu and says "Chat with Claude"), checks a Yandere pixel
   Claude face (captured to `docs/`; classic eyes with grin + max blush), left-clicks Claude's
   pixel head (her whole body leans toward the cursor, `headPat` is active, fullness unchanged, no
   nom pose, happy blush + hearts drawn, bubble shows one of her pixel headpat lines and bond
   rises),
   opens her menu to check it offers *Headpat her* instead of *Feed plankton* and invokes that item
   end-to-end; switches the pixel pet to **Gemini** through the Companion submenu (her silver, blue
   and dark-glasses pixel palette, `gemini` outfit and `GEMINI_PACK` switch bubble), checks her
   menu has Headpat her and no Feed/Outfit/Read/Bookshelf/Pool items and all three companions,
   invokes Headpat her with `GEMINI_LISTS.pixelHeadpat`, spawns her telescope from the menu
   (the click-through overlay appears at her position with the telescope pixels, she walks to it
   and stargazes with stars + a look line, the overlay stays fixed when she walks away, the menu
   flips to *Put telescope away* + *Look at the stars*, and putting it away closes the overlay and
   clears the flag); checks **app awareness** with synthetic foreground apps only (default-on
   setting + Settings segmented control + persistence, pixel-menu checkbox toggling and stopping the
   main watcher, reactions for own AI DeepSeek, rival AI Claude as yandere with an "instead of me"
   line and the companion's name substituted, VS Code coding, a game, YouTube and Discord, all three
   companions' six line packs plus yandere rival pools, sleeping and disabled suppression, main's
   classifier for DeepSeek/Harness/Claude/Claude Code/Gemini/Google AI Studio/Codex/ChatGPT/DeepAI
   Code/VS Code/terminal/games/YouTube/Twitch/Discord/Reddit/ignored apps, own-vs-rival ownership
   per companion, the real main→renderer `pixel-react-app` path with capture
   `34-pixel-app-react.png`, and no-cooldown rapid reactions — the same app twice in a row and an
   immediate different app both react), and then switches back to Claude; invokes
   the Claude-only *Read her book 📖* item (her sitting reading pose draws the
   open book pages, the canvas animates over time as the page turns, the reading line shows in her
   bubble, the menu flips to *Stop reading 📖*, and a click stands her back up to the *Read her
   book* label) and spawns her bookshelf from the *Spawn bookshelf 📚* menu item (a separate
   click-through overlay window appears at her position on the taskbar showing the wooden shelf,
   which stays fixed while Claude walks away and back; she pulls out a different book from the
   ten-book library with a pull animation and a title line, the menu offers *Put bookshelf away* +
   *Pull a new book*, and putting it away closes the overlay window and clears the persisted flag),
   switches back to Moe through the same submenu, turns on *Annoy me for attention*
   (the setting and localStorage save, the right-click menu shows the checked item, her pixel
   taskbar-tap animation draws with a mischief line in her bubble, main's simulated open action is
   recorded, and turning it off blocks further mischief), spawns Moe's pool from *Spawn pool 🏊*
   (water/pink-ring/duck pixels drawn, she stays put and paddles — animation frames differ, a pool
   line shows, the menu offers *Go for a swim* + *Drain pool*, and draining clears the persisted
   flag), exercises the **pixel duo**: invites Claude from the menu (a second buddy pixel window
   appears with Claude's sprite, orange pixels and a 144 × 236 viewport, independent from Moe's
   window, and the primary menu gains *Chat with Claude* + *Send Claude home*), starts a chat and
   waits for all four spoken turns (each bubble matches the scripted line, the listener's bubble is
   hidden and she turns toward the speaker, captures `26-pixel-duo-moe.png` /
   `27-pixel-duo-claude.png`, both renderers report `duo: false` afterwards), then clicks *Send
   Claude home* (buddy window closes, primary stays in pixel mode and Moe's character survives),
   then invites **Gemini** for a second duo check (buddy window shows Gemini's silver/blue sprite
   and `gemini` outfit, primary menu says *Chat with Gemini* / *Send Gemini home*, all four
   Moe↔Gemini lines are spoken, and sending her home closes her window),
   naps in place when the nap timer fires and wakes on click with a wake-up
   line, and that double-clicking her opens the mini chat box above her — window grown upward around
   her, input focused, a message sent and answered in the box without leaving pixel mode — and
   closes back to the exact pet window; the panel is restored afterwards), checks **standing on a
   window** (a synthetic open tab at the top of the screen — she drops onto it, lands with her feet
   on its top edge, walks onto it and stops at both edges, waves hello on landing with a perch line,
   rides along when the tab moves, and falls back to the taskbar when the tab closes), checks the
   **pixel launch wave and startup greeting** for Moe, Claude and Gemini (launch wave arm pose, then
   a startup greeting with hop/wave poses, a time-of-day line, sparkles and hearts, ending cleanly),
   checks the **Launch at startup** Settings row (on/off segmented control, toast, persisted
   `launchAtStartup`), toggles the night theme,
   checks the Settings AI buttons aren't clipped, exercises the ✕ close prompt (tray vs quit options,
   Cancel / ✕ / Esc, Alt+F4 routing, the background option hiding to the tray and showing again),
   checks the **open file or app** flow (`open notepad` / path / folder / AppsFolder app resolution
   such as Paint, Settings, Terminal, Claude and Spotify through the desktop bridge and chat replies,
   with all launches simulated in `--smoke`), checks **yandere jealousy** in pixel mode (a yandere
   companion protests with a possessive line, bubble, upset frown and max blush when a buddy is
   spawned in and when that buddy is picked up, beams with a happy cat smile when the buddy is sent
   home, non-yandere companions ignore it, and a yandere buddy reacts when the primary companion is
   picked up), hides/shows to the tray and verifies all 40 checks,
   saving captures to `docs/`.

Options: `-ElectronVersion 45.8.2`, `-OutDir <path>`, `-SkipSmoke`.

### Sharing the portable build with a friend

The easiest way to share is the GitHub **Release** (see the **Download & run** section above):
the `DeepSeek-Moe-v1.22.0-win32-x64.zip` asset can be downloaded directly from the latest
release page. Or copy the whole `dist\DeepSeek Moe-win32-x64` folder — Windows 10/11 64-bit, no
installer, no admin rights and no dependencies to install. The friend extracts it anywhere and runs
`DeepSeek Moe.exe`; `README.txt` next to the exe has the same quick-start notes:

* The exe is unsigned, so Windows SmartScreen shows *"Windows protected your PC"* the first
  time — click **More info → Run anyway** (ticking *Unblock* in the ZIP's file properties before
  extracting avoids the download-blocked extra click).
* On first launch she opens as the small floating compact pet; the expand button in the corner
  (or Esc) opens the full panel, and the tray icon shows/hides her.
* AI chat is off by default — offline chat, outfits, pixel mode, props and duo mode all work
  with no internet or API key. If they want online AI, they add their own key in Settings →
  AI chat.
* Nothing is installed into Windows: to remove it, quit from the tray, delete the folder and
  `%APPDATA%\DeepSeek Moe`.

### Option B — Node.js developers

```bash
npm install          # installs Electron + electron-builder
npm start            # run from source
npm run smoke        # automated UI/window self-test
npm run icon         # re-render icons from assets/icon.svg
npm run dist         # optional single-file portable exe via electron-builder → dist-installer/
```

### Regenerating assets

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\Generate-Sounds.ps1   # rewrite assets\sounds\*.wav
```

The icon and all in-app art are edited in `assets/icon.svg` and the inline SVG at the top of
`index.html`.

---

## Customising the companions

* **Companions** – add another character by giving its SVG groups `class="char-<id>"`, adding an
  entry to `CHARACTERS` in `app.js`, a card to `#setChar` in Settings and a `draw<Id>()` branch in
  `PIXEL_ART`; `#char[data-character]` and `applyCharacter()` handle the rest.
* **Colours / themes** – CSS variables at the top of `styles.css` (`html[data-theme="day"]` and
  `html[data-theme="night"]`). The character palettes live in the `<defs>` gradients of `index.html`
  (`claudeHairGrad`, `claudeIrisGrad`, `claudeBookGrad`, …).
* **Personality & dialogue** – the `REPLIES` and `IDLE_LINES` tables plus the `brain()` rules in
  `app.js`; add an entry and a regex to teach her new tricks. For DeepSeek AI mode, her persona and
  formatting rules live in `aiSystemPrompt()` in `app.js` (edit it to change how the model talks).
* **Outfits** – add garment paths inside `index.html` (mark them `class="outfit outfit-<newid>"`,
  or mark an existing maid-only piece `.o-maid`), add a card to `#setOutfit` in the Settings modal and
  an entry to `OUTFITS` in `app.js`; the `#char[data-outfit]` attribute handles the rest.
* **Focus length** – right-click the Focus button in the app, or change the default in `app.js`
  (`focusDur: 25`).
* **Window sizes** – `SIZES` in `electron/main.js`.
* **AI defaults** – `AI_DEFAULTS` in `electron/main.js` (default model and API base URL), or change
  them per-user in Settings.

---

## Notes

* Fan-made, non-commercial project. Moe is an original chibi character inspired by the supplied
  reference illustration (blue hair, whale-fin ears, maid headdress, cyan bow), Claude is an
  original chibi character inspired by a second supplied reference (sunset-orange wavy hair, amber
  eyes, cream & orange ruffled dress, black ribbon bow with orange asterisk flower, orange book),
  and Gemini is an original chibi character inspired by a third supplied reference (short messy
  white-silver bob with pale-blue tips, blue eyes, round black glasses, blue star hair clip, white
  collared shirt, navy ribbon tie, blue overall dress with white stripes and a small multicoloured
  "G" patch); the artwork in this repository was drawn from scratch as vectors. “DeepSeek” and its
  whale mascot belong to their respective owners, as does “Claude” / Anthropic and “Gemini” /
  Google; this app is not affiliated with any of them.
* Uses [Electron](https://www.electronjs.org/) (MIT). Electron's license files are included in the
  portable build.
