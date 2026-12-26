# InstantMap development

Where the app stands, what is planned, and how we work on it. Update this file with every meaningful change.

**Current version:** 0.1 (25 December 2026)
**Website:** https://xenowhiff.github.io/InstantMap/ (what GMs and players use)
**Repo:** https://github.com/Xenowhiff/InstantMap (public)
**Original design spec:** [PLAN.md](PLAN.md). Where that spec and this file disagree, this file is right.

## Status

### Working in 0.1

- **Maps:** import an image, automatic grid detection (printed lines, size in the filename, guesses for gridless maps), manual alignment screen
- **Tokens:** built-in icons, letters or your own art, sizes 1×1 to 4×4, HP, status markers, hidden tokens, duplicate, giving players control
- **Tools:** move with a distance label, draw, areas of effect (circle, cone, line, square), ping and laser, erase, undo
- **Multiplayer:** players join by link in a browser, reconnect automatically, GM can kick
- **Saving:** autosave in the GM's browser, save files as PNG pictures with the encounter stored inside (older JSON saves still load)
- **Launcher:** `Start InstantMap.bat` serves the app from your own PC

### Changed since 0.1

- **Website:** the app runs from GitHub Pages, so GMs and players only open a page. The Cloudflare tunnel is gone.
- **One permanent invite link per host**, stored in the host's browser (`im:host-room`). New maps, resumed games and loaded save files all keep it. The first run after 0.1 takes over the room of the last autosave.
- A host who opens their own invite link gets the GM screen.
- Players whose connection drops without warning now reconnect by themselves, after about 20 seconds.
- The downloaded copy is optional. Its invite links send players to the website.
- **Targeting lines:** with the Target tool, drag from one unit to another (or click one, then the other). An arrow in the first unit's color shows the distance, everyone sees it, and it follows both units as they move.
  - Each unit has one target at a time. Targeting again replaces it. Remove a line with Erase, the token menu, or menu > Game > Clear targets.
  - Distance is counted in squares from the nearest edges of the two units, and a diagonal counts as one square, the same as moving. Neighbours are 1 square apart.
  - Players can only target from units they control. Lines to or from hidden units are never sent to players.
  - Stored as `targets` (`{ fromTokenId: toTokenId }`) in the game state, so lines are in save files too.
- **Props:** the GM can put art on the map (furniture, cars, crates) from menu > Props. Only the GM can add or change props; players see them.
  - Import: drop any number of images, or a folder, on the Props tab. Images are shrunk to 1024 px on the longest side, empty edges are trimmed, and a plain or fake-checkerboard background is made transparent ("Remove plain backgrounds" turns that off). With the Props tab open, images dropped on the map become props instead of tokens.
  - A size in the file name ("table 3x2") sets how many squares long the prop is. Otherwise it starts at 2 squares, or at the size last given to it on a map.
  - On the map: drag to move (Shift snaps to half squares), corners resize in proportion, the round handle turns. Right-click to set an exact size, layer, lock, hide, duplicate or delete. Locked props let you drag the map through them. Hidden props and their images are never sent to players.
  - Props are drawn above the map and below the grid lines, drawings, areas and tokens. They sit at a spot on the map image, not in squares, so re-aligning the grid leaves them in place. A new map clears them.
  - The library is in the GM's browser (IndexedDB, keys `prop:<id>`). Game state has `props` (position, size, angle, layer `z`) and `assets` (each image once, however many copies). Both are in save files, and each player is sent an image only once.

Grid self-test on 25 December 2026: 58 of 60 synthetic gridded maps aligned (97%), no false grids on 20 gridless ones. The spec's goal is 95%.

### Known limits

- The permanent link lives in the host's browser. Another browser or computer, or clearing site data, gives a new link. There is no way yet to move or replace a link.
- The prop library also belongs to one browser and address. Save files carry the props on the map, and "Add to library" in a prop's menu brings them into another browser's library.
- The GM's browser tab must stay open, and the launcher window too when running a downloaded copy.
- A player with an older cached page can meet a GM on a newer one for about 10 minutes after a push, so don't push just before or during a game.
- Players connect directly to the GM's browser. There is no relay (TURN) server, so some strict work or school networks can't connect.
- The app needs two outside services at play time: `unpkg.com` (the PeerJS library) and PeerJS's public server (introduces players to the GM).
- The launcher is Windows only.
- The link and autosave belong to the browser and address. The website and a downloaded copy each have their own, and so does each launcher port (it uses the next free one if 3000 is busy). Save files are not affected.

## Planned

### Next

Nothing scheduled.

### Ideas, not scheduled

- Move a host's link to another browser, or replace it
- Relay (TURN) server, if someone's network blocks direct connections

Left out of the first version in PLAN.md:

- Turn order / initiative
- Dice roller, character sheets and abilities
- Line of sight and fog of war
- Multiple scenes
- Ruler tool (measuring between two spots rather than units), keyboard shortcuts for tools
- Chat, sound, hex grids
- AI map generation

## Decisions

| Date | Decision |
|---|---|
| 2026-12-25 | Own public GitHub repo, separate from other projects. 0.1 is the app as it was that day. |
| 2026-12-25 | People download `InstantMap.zip` from GitHub Releases. The zip holds only what a GM needs. |
| 2026-12-25 | Hosting: GitHub Pages from `main`, with one permanent link per host. The Cloudflare tunnel is dropped. |
| 2026-12-25 | Work happens in the folder on Jake's PC. Jake pushes with `push.bat`. |

## How we work

1. Make changes in the project folder.
2. Try them: `node dev-server.js`, then open http://localhost:3000. You are the GM. To test as a player on your unpushed code, open `http://localhost:3000/#r=<room>` in a private window, using the room at the end of your invite link. The copied invite link itself opens the live website.
3. After touching grid detection, open http://localhost:3000/?selftest.
4. Update this file, and `HOW TO USE.txt` and `README.md` if users will notice the change.
5. Double-click `push.bat`. It commits, pushes, then offers to publish a new version. Pushing to `main` updates the website for everyone within a few minutes.

### Publishing a version

At the end of `push.bat`, type a version number such as `0.2`, or press Enter to skip. It tags the commit, builds `InstantMap.zip` and publishes it. The README download link always points at the newest version, so nothing else needs changing except the version at the top of this file, which you update before pushing.

It needs the GitHub command line tool (`gh`), signed in. If a new top-level file or folder is needed to run the app, add it to the `git archive` line in `push.bat`, or it will be missing from the download.

### Keep out of the repo

The repo is public. Never commit passwords, tokens, tunnel credentials or private save files. `.gitignore` covers the usual ones. The launcher and dev server refuse to serve folders starting with a dot.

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
| `js/props.js` | Prop library, image import and clean-up, Props tab, prop menu |
| `js/persist.js` | Save files, autosave and the stored prop library |
| `js/grid/` | Grid detection (runs in a worker) and the alignment screen |
| `js/selftest.js` | Grid detection self-test |
| `launcher/start.ps1` | Local web server, opens the browser |
| `dev-server.js` | Small server for development |
| `push.bat` | Push to GitHub and publish versions |
