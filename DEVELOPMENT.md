# InstantMap development

Where the app stands, what is planned, and how we work on it. Update this file with every meaningful change.

**Current version:** 0.1 (25 December 2026)
**Repo:** https://github.com/Xenowhiff/InstantMap (public)
**Original design spec:** [PLAN.md](PLAN.md). Where that spec and this file disagree, this file is right.

## Status

### Working in 0.1

- **Maps:** import an image, automatic grid detection (printed lines, size in the filename, guesses for gridless maps), manual alignment screen
- **Tokens:** built-in icons, letters or your own art, sizes 1×1 to 4×4, HP, status markers, hidden tokens, duplicate, giving players control
- **Tools:** move with a distance label, draw, areas of effect (circle, cone, line, square), ping and laser, erase, undo
- **Multiplayer:** players join by link in a browser, reconnect automatically, GM can kick
- **Saving:** autosave in the GM's browser, save files as PNG pictures with the encounter stored inside (older JSON saves still load)
- **Launcher:** `Start InstantMap.bat` serves the app and creates a Cloudflare link, with nothing to install

Grid self-test on 25 December 2026: 58 of 60 synthetic gridded maps aligned (97%), no false grids on 20 gridless ones. The spec's goal is 95%.

### Known limits

- The invite link changes every session, takes up to about 30 seconds to work, and relies on Cloudflare's free quick tunnels.
- The GM's launcher window and browser tab must both stay open.
- Players connect directly to the GM's browser. There is no relay (TURN) server, so some strict work or school networks can't connect.
- The app needs two outside services at play time: `unpkg.com` (the PeerJS library) and PeerJS's public server (introduces players to the GM).
- The launcher is Windows only.
- Autosave belongs to the browser and port. If port 3000 is busy, the launcher uses the next free one and the earlier autosave won't be offered. Save files are not affected.

## Planned

### Next

- [ ] **Easier hosting.** Replace the Cloudflare tunnel with something cleaner, so players can connect and play with as little fuss as possible. Options are being discussed; nothing is decided.

### Ideas, not scheduled

Left out of the first version in PLAN.md:

- Turn order / initiative
- Dice roller, character sheets and abilities
- Line of sight and fog of war
- Multiple scenes
- Ruler tool, keyboard shortcuts for tools
- Chat, sound, hex grids
- AI map generation

## Decisions

| Date | Decision |
|---|---|
| 2026-12-25 | Own public GitHub repo, separate from other projects. 0.1 is the app as it was that day. |
| 2026-12-25 | People download `InstantMap.zip` from GitHub Releases. The zip holds only what a GM needs. |
| 2026-12-25 | Work happens in the folder on Jake's PC. Jake pushes with `push.bat`. |

## How we work

1. Make changes in the project folder.
2. Try them: `node dev-server.js`, then open http://localhost:3000. You are the GM. Open the invite link in a private window to test as a player, because two normal tabs share one player identity.
   `Start InstantMap.bat` tests the real thing, tunnel included.
3. After touching grid detection, open http://localhost:3000/?selftest.
4. Update this file, and `HOW TO USE.txt` and `README.md` if users will notice the change.
5. Double-click `push.bat`. It commits, pushes, then offers to publish a new version.

### Publishing a version

At the end of `push.bat`, type a version number such as `0.2`, or press Enter to skip. It tags the commit, builds `InstantMap.zip` and publishes it. The README download link always points at the newest version, so nothing else needs changing except the version at the top of this file, which you update before pushing.

It needs the GitHub command line tool (`gh`), signed in. If a new top-level file or folder is needed to run the app, add it to the `git archive` line in `push.bat`, or it will be missing from the download.

### Keep out of the repo

The repo is public. Never commit passwords, tokens, tunnel credentials or private save files. `.gitignore` covers the usual ones. The launcher and dev server refuse to serve folders starting with a dot, so `.git` isn't exposed through the invite link.

## Code map

Plain JavaScript modules and a canvas. No build step and no packages to install.

| Path | What it does |
|---|---|
| `index.html`, `js/main.js` | Start-up. A link with `#r=<room>` opens player mode, anything else is the GM. |
| `js/state.js` | Game state, every operation that changes it, permissions, undo |
| `js/net.js` | Connections. The GM's browser is the host and has the final say. Hidden tokens are never sent to players. |
| `js/view.js` | Drawing the map, camera |
| `js/tools.js` | Mouse and touch input, tools |
| `js/ui.js`, `js/icons.js`, `css/style.css` | Screens, toolbar, drawer, menus, look |
| `js/persist.js` | Save files and autosave |
| `js/grid/` | Grid detection (runs in a worker) and the alignment screen |
| `js/selftest.js` | Grid detection self-test |
| `launcher/start.ps1` | Local web server, Cloudflare tunnel, opens the browser |
| `dev-server.js` | Small server for development |
| `push.bat` | Push to GitHub and publish versions |
