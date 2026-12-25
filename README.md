# InstantMap

Drop a battle map → the grid lines up automatically → share a link → everyone plays in the browser.
Peer-to-peer (no server, no accounts). See `PLAN.md` for the full spec.

## Run locally

```
node dev-server.js
```

Open http://localhost:3000 (you are the GM). Test as a player by opening the invite link in a **private/incognito window**:
two normal tabs in the same browser share the remembered player identity.

## Play with friends

Friends can't open `localhost`, so host the folder as static files, e.g. **GitHub Pages**:
create a repo → push this folder → Settings → Pages → Deploy from branch `main` / root.
Share `https://<you>.github.io/<repo>/#r=<room>` (the app copies the right link for you).

The GM's browser tab *is* the game server: keep it open. If it reloads, the game resumes from autosave
and players reconnect automatically.

## Controls

| | |
|---|---|
| Pan | drag empty map (touch: drag / two fingers) |
| Zoom | mouse wheel / pinch |
| Move token | drag it (Move tool) |
| Token menu | right-click / long-press a token |
| Duplicate | Alt-drag a token, or the token menu |
| Undo | Ctrl+Z or the toolbar button |
| Delete | select a token/area, press Delete |

## Grid self-test

`http://localhost:3000/?selftest` renders synthetic maps with known grids (faint, dashed, neon, thick,
covered by art, JPEG-compressed, gridless) and reports how many the detector aligns exactly.

## Code map

- `js/grid/detect.js` grid detection (printed lines, filename, gridless guesses), runs in a worker
- `js/grid/alignUI.js` the "Line up the grid" screen
- `js/state.js` game state, operations, permissions, undo
- `js/net.js` PeerJS host/player sync (hidden tokens never leave the GM)
- `js/view.js` canvas rendering · `js/tools.js` input & tools · `js/ui.js` screens, toolbar, drawer, menus
- `js/persist.js` save/load (PNG preview with the save JSON in an `iTXt` chunk, or plain JSON) + autosave · `js/main.js` boot & wiring
