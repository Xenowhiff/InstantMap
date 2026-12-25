# InstantMap — v1 Build Spec

> A dead-simple browser VTT: drop in any battle map image → grid lines up automatically → share a link → friends join and move tokens. Easier than every existing VTT.

---

## 1. Vision (summary)

- **Instant playable maps:** GM drops in any battle map image (gridded or gridless, from any creator) → the grid is detected and aligned automatically → playable in seconds.
- **Grid alignment is the core feature.** It must work on whatever random map gets imported, with multiple automatic methods and a fast manual fallback.
- **Instant multiplayer:** GM shares a link; players join in the browser. No accounts, no installs, no server.
- **v1 interactions:** tokens (players move their own; GM moves all), GM-placed enemies/NPCs, AoE templates, freehand drawing, pings, hidden tokens.
- **Flavor:** the group is playing a cyberpunk game → built-in token icons and UI accents lean cyberpunk/neon.
- **Principles:** lightweight, zero-learning-curve controls, tiny codebase, no running costs.
- **Later (not v1):** AI map generation (dropped from v1), turn order/initiative, abilities/dice, line-of-sight & fog painting, multiple scenes.

---

## 2. Decisions

| Area | Decision |
|---|---|
| Map source | **Image import only.** No AI generation in v1. |
| Grid alignment | Auto-detect printed lines → read size from filename → guess for gridless maps → manual "drag over a square". Always finish with a quick-adjust step. |
| Grid overlay after align | **Hidden by default when the map has its own grid** (snap to theirs); shown by default on gridless maps. Toggle + opacity always available. |
| Units | **Configurable by GM per map:** distance per square + unit (ft/m). Default **5 ft**. Diagonals count as 1 square. |
| Networking | **Peer-to-peer** (PeerJS/WebRTC). GM's browser is the authoritative host. No backend. |
| Persistence | **JSON save/load** of entire encounter (images embedded) + **autosave** in GM's browser. |
| Joining | Link → name + color + optional token image → Join. |
| Reconnect | Auto-rejoin as same player (localStorage remembers identity). |
| Permissions | Players move only their own token; **GM can grant control** of extra tokens. GM moves anything. |
| Hidden info | **Hidden tokens** (GM sees faded, players don't see). No fog in v1. |
| Token art | Built-in generic tokens (colored disc + icon/letter, cyberpunk-flavored icon set) + drag-drop image upload (auto circle-crop). |
| Token info | Name label, sizes (1×1, 2×2, 3×3, 4×4), HP bar (GM-edited; GM toggles player visibility of enemy HP), status markers. |
| AoE | Circle, cone (53°), line (length × width), square. Labels use the map's unit. Players **and** GM can place; GM deletes any, players delete own. |
| Drawing | Freehand pen (preset colors, 3 widths), eraser (per-stroke), clear all (GM), ping/laser. Everyone can draw/ping; players erase only own. |
| Measurement | Distance label (e.g. "30 ft" / "12 m") shown while dragging a token. No separate ruler. |
| Map switch | Keep player tokens (lined up at map edge); clear enemies, AoE, drawings. |
| Layout | Full-screen map, floating bottom toolbar, slide-out GM drawer (top-right ≡). |
| Navigation | Drag empty space = pan; wheel/pinch = zoom. Drag token = move token. No modes. |
| Devices | Desktop-first; players fully usable on phone/tablet (touch pan/zoom/move). |
| UI theme | Dark, minimal, translucent rounded panels, neon cyan/magenta accents. |
| QoL | Undo (Ctrl+Z), right-click/long-press token menu, duplicate tokens (auto-numbered). |
| Start screen | One big **Import a map** drop zone + small "Load save" link (+ "Resume last encounter" if autosave exists). |
| Stack | **Vanilla JS (ES modules) + HTML Canvas, no build step.** PeerJS via CDN. |
| Hosting | Develop locally; pure static files, **GitHub Pages-ready** (§12). |
| Validation | Build the whole tool in one pass (no separate prototype); grid quality judged in the real app. |

---

## 3. Architecture

```
┌──────────────────── GM browser (host, authoritative) ─────────────────────┐
│  State store ── Undo stack ── Autosave (IndexedDB)                         │
│  Importer + grid detector (runs in a Web Worker)                           │
│  Renderer (canvas layers)    UI (toolbar, drawer, menus)                   │
│  net.js: PeerJS host, peer id = room id                                   │
└──────────────┬───────────────────────┬────────────────────────────────────┘
               │ WebRTC data channels   │
      ┌────────▼───────┐       ┌───────▼────────┐
      │ Player browser │  ...  │ Player browser │   (same app, player mode)
      └────────────────┘       └────────────────┘
```

- **Star topology.** Players send *intents* to GM; GM checks permissions, applies to state, broadcasts *patches* to all.
- **Optimistic local moves:** a player's own drag renders immediately; GM's broadcast is the truth (snaps back if rejected).
- Map image syncs once per player as a data URL (PeerJS reliable mode chunks large payloads). Re-encode to JPEG/WebP ~0.9 quality if the original is > 8 MB.
- **Room link:** `https://<host>/#r=<roomId>`. GM's PeerJS id = `instantmap-<roomId>` (6 random lowercase letters/digits). URL with `#r=` → player mode; without → GM start screen.
- PeerJS public broker for signaling; Google public STUN servers in config.
- If GM tab closes, players see "GM disconnected — reconnecting…" and retry every 3 s. GM reload restores autosave with the **same roomId**, so players reconnect automatically.

---

## 4. File structure

```
InstantMap/
├─ index.html              # single page; loads js/main.js as module
├─ css/style.css
├─ js/
│  ├─ main.js              # boot: route GM vs player, wire modules
│  ├─ state.js             # store, actions, permission checks, undo
│  ├─ net.js               # PeerJS host/client, message protocol
│  ├─ persist.js           # save/load JSON file, IndexedDB autosave
│  ├─ grid/
│  │  ├─ detect.worker.js  # image analysis (runs off main thread)
│  │  ├─ detectLines.js    # printed-grid detection
│  │  ├─ fromFilename.js   # "30x20" parsing
│  │  ├─ guessGridless.js  # common-cell-size divisibility
│  │  └─ alignUI.js        # alignment screen: overlay, adjust controls, manual box
│  ├─ view.js              # camera (pan/zoom), canvas layers, hit-testing, input
│  ├─ tools/               # move.js draw.js aoe.js ping.js erase.js
│  └─ ui/                  # start.js join.js toolbar.js drawer.js tokenMenu.js dialogs.js icons.js
└─ PLAN.md
```

Only dependency: PeerJS (`https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js`). ES modules need HTTP, not `file://` — run with `npx serve .` or `python -m http.server 8080`.

---

## 5. Data model

```js
State = {
  version: 1,
  roomId: "k3x9qa",
  map: {
    image: "data:image/...",          // the imported map
    name: "Neon_Alley_30x20",
    imgW, imgH,                       // natural pixel size
    grid: {
      originX, originY,               // image px of a grid line intersection (fractional)
      cellW, cellH,                   // image px per cell (fractional; equal unless unlocked)
      method: "lines"|"filename"|"gridless"|"manual",
      confidence: 0..1,
      visible: false, opacity: 0.35, color: "#00e5ff"
    },
    scale: { perCell: 5, unit: "ft" } // GM-configurable
  },
  tokens:  { [id]: Token },
  shapes:  { [id]: AoE },
  strokes: { [id]: Stroke },
  players: { [playerId]: { name, color, tokenId, online } },
  settings: { showEnemyHp: false }
}

Token  = { id, name, col, row, size: 1|2|3|4, color, icon|null, image: dataURL|null,
           kind: "pc"|"npc"|"enemy", owner, controllers: [playerId],
           hp: {cur, max}|null, status: [], hidden: false }
AoE    = { id, type: "circle"|"cone"|"line"|"square", x, y, size, width?, angle?, color, owner }
Stroke = { id, points: [x, y, ...], color, width, owner }   // image-px coordinates
```

All world coordinates are **image pixels**; cells are derived from `grid`. Changing alignment later keeps tokens on their cells.

---

## 6. Grid alignment (core feature)

### 6.1 Import flow
1. GM drops an image (PNG/JPG/WebP/AVIF) on the start screen or the drawer.
2. Image loads; detection runs in a Web Worker on a downscaled copy (longest side ≤ 2048 px); results are scaled back up to full resolution.
3. The **Align screen** opens with the best result already applied: our grid drawn over the map in bright cyan, a status line ("Grid found — 70.2 px per square, 30 × 20 squares, high confidence"), and **Looks good →** as the primary button.
4. **High confidence → still shown, but one click.** Never auto-skip the check; it costs a second and catches the rare miss.
5. Low confidence/no result → the screen says so plainly and highlights the manual tool.

### 6.2 Method order
Run all automatic methods, score them, and pick the best:

**A. Printed grid lines (`detectLines.js`)**
- Grayscale → horizontal and vertical gradient magnitude (|dx| for vertical lines, |dy| for horizontal).
- Build column and row profiles (sum per column/row). Detrend with a moving-average high-pass so big art features don't dominate.
- Also try a **dark-line profile** and a **light-line profile** (grids can be darker or lighter than the art; neon maps often have glowing light grids).
- Find the period with autocorrelation over plausible lags (cell count 8–120 across), then refine to **0.05 px** precision with comb scoring (average profile value at `phase + k·period` against the rest). Fit phase at the same time.
- **Harmonic check:** test period/2, period/3 and 2×period; choose the smallest period whose comb score stays strong (avoids snapping to every 2nd line, or to texture between lines).
- X and Y solved separately, then reconciled: if within 1.5 % treat as square (average); otherwise keep separate cellW/cellH (stretched exports exist).
- Confidence = comb peak vs. median of other candidate scores, combined with X/Y agreement.
- Robust to faint grids, grids partly covered by art, dashed/dotted grids and JPEG artifacts.

**B. Filename (`fromFilename.js`)**
- Regex for `NNxMM`, `NN x MM`, `NN×MM` and bracketed variants (`[25x40]`, `(25x40)`), also `_gridless_` / `_grid_` hints.
- Accept only if `imgW/N` ≈ `imgH/M` within 3 % (also try swapped orientation). Origin = 0,0. High confidence when it agrees.
- If both A and B succeed and agree, confidence → near 1.

**C. Gridless guess (`guessGridless.js`)**
- For common creator sizes **50, 70, 72, 100, 128, 140, 150, 200, 256, 280, 300 px**, check whether width and height both divide to near-integers (within 1 %) and the cell count is 10–80 across.
- Also handle maps that were downscaled: test whether `imgW / n` gives the same integer-ish cell size on both axes for n in 10–80.
- Rank candidates and offer the top 3 as one-click chips ("30 × 20", "24 × 16", "40 × 27"). Origin = 0,0. Medium confidence at most.

**D. Manual (`alignUI.js`) — always available**
- **Box tool:** drag a box over one square, or over several squares with an "N squares wide" stepper for precision (3×3 strongly encouraged in hint text). The box edges get a zoom loupe for pixel accuracy.
- Sets cell size from box width/N and origin from the box corner.

### 6.3 Quick-adjust controls (Align screen)
- **Square size:** slider + numeric field (0.1 px steps) + −/+ buttons.
- **"Squares across"** numeric field (sets size = imgW / n; height follows).
- **Offset:** drag the grid directly over the map, or use arrow-key/on-screen nudges (1 px; Shift = 0.1 px).
- **Lock square** toggle (unlocking exposes separate width/height).
- **Scale:** "1 square = [5] [ft ▾]".
- **Show grid in game:** defaults off when method = lines, on otherwise.
- Zoom/pan work as in-game so the GM can inspect corners; a **"check corners"** button flips the view between the four map corners at high zoom, where drift is obvious.
- **Re-align** is available later from the GM drawer (Map tab) without losing tokens.

### 6.4 Quality bar
- Correct on ≥ 90 % of real gridded maps without touching anything; the rest fixable in under 10 s.
- Grid lines must still match the printed grid at the **far corner** of a 40×30 map (no drift), which needs fractional cell sizes.
- Detection finishes in < 1 s for a 4K image on a mid-range laptop.
- A built-in **self-test** (dev only, `?selftest`) generates synthetic maps (random noise art + grids of known size, offset, line color, opacity, dashes, JPEG compression) and reports detection accuracy in the console.

---

## 7. Rendering

- Canvas layers, bottom to top: map image → grid overlay → drawings → AoE → tokens → pings/UI. Redraw only when something changes, or every frame only while dragging or pinging.
- Map image drawn at native resolution, scaled by the camera. Zoom range 0.1×–8×.
- Tokens: circular with a colored ring (owner color), name label, HP bar, status icons around the rim. Hidden tokens shown to the GM at 40 % with an eye-slash badge.

---

## 8. UI / UX spec

### 8.1 Screens
- **GM start:** centered drop zone, "Drop a battle map here (or click to choose)". Small links: *Load save file*, *Resume last encounter* (if autosave exists).
- **Align screen:** see §6.3. Primary button: **Looks good →**.
- **On entering game:** invite link auto-copied; toast "Invite link copied — send it to your players."
- **Player join:** name, 8 color swatches, optional token image drop, **Join**. Returning players skip straight in.

### 8.2 In-game layout
- Full-screen canvas.
- **Bottom floating toolbar** (everyone): ✋ Move · ✏️ Draw (color/width pop-up) · ⭕ AoE (circle/cone/line/square pop-up) · 📍 Ping · 🧽 Erase. Active tool highlighted, tooltips on hover.
- **Top-right ≡ GM drawer**, tabs:
  - **Map:** import new map, re-align grid, grid show/opacity/color, scale (per-square + unit).
  - **Tokens:** generic token palette — enemy (red), NPC (yellow), ally (green), neutral (grey) × icons: gunner, blade, netrunner, drone, cyborg, gang tag, corpo, cop, vehicle, skull, letters A–Z. Plus an image drop zone. **Drag onto the map** to place.
  - **Players:** online list, copy invite link, kick.
  - **Game:** save file, load file, show enemy HP to players, clear drawings, clear AoE.
- **Top-left:** map name + connection indicator.
- Players see only the toolbar + a small ≡ for their own name/color/image and Leave.

### 8.3 Interaction rules
- Drag empty map → pan. Wheel/pinch → zoom toward cursor.
- Drag token → live distance label in the map's unit; snaps to grid on release. Tokens you can't move simply don't pick up.
- Right-click/long-press token → Rename, Size, HP, Status, Hide/Show (GM), Give control to… (GM), Duplicate, Delete.
- Duplicate: menu item or Alt-drag; names auto-number ("Ganger 2").
- AoE: pick shape → press at origin, drag to size/aim; label like "6 m radius". Select with the Move tool; Delete key or the × removes it.
- Ping: click → pulsing ring in your color, visible to all. Hold and move → fading laser trail.
- Undo (Ctrl+Z) undoes **your own** last actions.

### 8.4 Visual style
- Panels `rgba(14,16,22,0.85)` + backdrop blur, 12 px radius, 1 px border, soft shadow.
- Accents: neon cyan `#00e5ff` (primary), magenta `#ff2bd6` (secondary/danger). System UI font; numbers in a mono font.
- Inline SVG icons. Touch targets ≥ 40 px.

---

## 9. Network protocol (PeerJS, JSON messages)

| Direction | Type | Payload |
|---|---|---|
| P→GM | `hello` | playerId, name, color, image? |
| GM→P | `welcome` | full State (hidden tokens removed) |
| P→GM | `intent` | `{op: "moveToken"\|"addShape"\|"addStroke"\|"erase"\|"updateToken"\|…, …}` |
| GM→all | `patch` | `{op, data}` applied by all clients |
| any | `ping` | ephemeral, not stored |
| GM→all | `map` | new map image + grid (on import or re-align) |

- GM filters hidden tokens per recipient; un-hiding sends an add patch.
- Strokes stream in throttled batches (~30 Hz); token drags broadcast at ~20 Hz so others see the movement.

---

## 10. Persistence

- **Save:** GM drawer → downloads `instantmap-<map-name>-<date>.json` (full State incl. image + grid + roomId).
- **Load:** drop the file on the start screen or drawer → restores everything and broadcasts to players.
- **Autosave:** debounced 2 s to IndexedDB in the GM's browser. On reload: "Resume last encounter?" Restoring reuses the roomId so players reconnect automatically.

---

## 11. Limits & defaults

- Imported image: longest side capped at 8192 px (downscaled if larger; grid scales with it).
- Token images downscaled to 256×256 on upload.
- Soft limit of 8 players.
- Players see enemy names by default (GM can rename to "???").

---

## 12. Running & deploying

- **Local:** `npx serve .` → open `http://localhost:3000` as GM. Test player mode by opening the invite link in another tab or a private window.
- **GitHub Pages:** create a repo → push → Settings → Pages → Deploy from branch `main` / root → share `https://<user>.github.io/<repo>/#r=<room>`. Use only relative paths so the app works from a subfolder.

---

## 13. Acceptance criteria (v1 is done when…)

1. Dropping a typical **gridded** map aligns the grid automatically; after "Looks good" the overlay matches the printed grid at all four corners with no drift.
2. A **gridless** map named like `Alley_30x20.jpg` aligns exactly from the filename.
3. A gridless map with no size in the name shows sensible size suggestions; picking one or boxing a 3×3 area aligns it in < 10 s.
4. Faint, dashed, light-on-dark (neon) and JPEG-compressed grids are detected (`?selftest` passes ≥ 95 % of synthetic cases).
5. A player opens the link in another browser, enters name/color → their token appears; they drag it and the GM sees it move live with a distance label.
6. GM drags enemy tokens from the drawer, hides one and reveals it later; players never received it while it was hidden.
7. Everyone can place all four AoE shapes, draw, erase their own strokes and ping.
8. Token menu: size, HP, status, duplicate, delete and give control all work.
9. Ctrl+Z undoes your own last action.
10. Save → close everything → load file → identical encounter. GM refresh → resume autosave → players reconnect automatically.
11. Changing the scale to "2 m" updates distance and AoE labels.
12. A player on a phone can join, pan, zoom and move their token by touch.
13. No console errors in current Chrome, Edge, Firefox and Safari.

---

## 14. Out of scope for v1

AI map generation · initiative/turn tracker · dice roller · character sheets/abilities · line-of-sight & fog painting · multiple scenes · ruler tool · chat · sound · hex grids · keyboard tool shortcuts.
