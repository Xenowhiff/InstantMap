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
- **Update button:** the GM's menu > Game > Update to latest version. It saves, fetches the new version, reloads, and goes straight back into the game. Connected players reload too, so the whole table runs the same version.
  - On the website, "latest" is whatever was last pushed. The button re-downloads every file past the browser's cache.
  - In a downloaded copy, "latest" is the newest release. The launcher downloads `InstantMap.zip` and replaces its own files. It refuses in a folder with `.git`, so it can't overwrite work here. Launcher changes apply the next time it starts.
  - The version number comes from the release tag: `git archive` writes it into `js/version.js` (see `.gitattributes`), so nothing needs editing by hand. Copies from 0.2 or earlier don't have the button and need one more manual download.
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
- **Walls, doors and line of sight:** the GM's Walls tool draws walls, rooms, doors and windows, and edits or erases them. Settings are in menu > Map > Walls and sight.
  - Walls and closed doors stop movement and sight. Windows stop movement only. With the Move tool, the GM clicks a door's round handle to open or close it.
  - Players can't move a unit where there is no way through; the GM's browser checks this too. Moving shows the shortest way around walls and counts its squares. The GM can move units through walls (amber label).
  - What players can't see can be shown (the default), dimmed or black. With dimmed or black, units out of sight are never sent to that player's browser. "Players share what they see" pools the party's sight. "Show me what the selected unit sees" is a preview for the GM only.
  - Target lines say "blocked" when a wall is in the way.
  - **Find walls** runs after a new map is aligned, or from the Walls tool. It looks for the color that forms long, thin bands and shows the result for the GM to add or skip. The GM can click the walls on the map to pick the color, or load a separate picture of only the walls.
  - **Universal VTT files** (`.dd2vtt`, `.uvtt`, `.df2vtt`) import with their own grid, walls and doors, so nothing has to be detected. Openings marked not closed become windows. Lights are ignored.
  - Stored as `walls` (`{ id: { x1, y1, x2, y2, kind, open } }`, in map pixels), changed only by the `editWalls` op. In save files too. A new map clears them.
- **Scenes:** one game can hold several maps. The GM prepares them out of sight and moves everyone between them, from menu > Scenes.
  - Adding a map, or a save file, makes a new scene that only the GM sees. While the GM works on it, players carry on in theirs.
  - **Map tabs:** the GM has a tab for every scene along the top, and + adds one. The players' map is green with a "Players" badge, and the open tab has a cyan outline. When those differ, a bar below offers "Set arrival spot" and "Bring players here". Players have no tabs.
  - "Bring players" moves every player and their units, with HP and status. Allies that a player controls go along too, and any other unit can with a tick in its right-click menu. Everything else (enemies, props, walls, drawings, areas, target lines) stays in its scene.
  - Players arrive at the scene's arrival spot, or in the middle of the map, on the same side of any walls. In a scene they have been in before, they stand where they left off, unless the GM has set a new arrival spot since.
  - Players are never sent the other scenes, scene names or arrival spots. The map picture is sent when they are moved, so a big map takes them a moment to load.
  - Players, their link, and settings such as line of sight are shared by all scenes. Undo is per scene, and starts over when players are moved.
  - "Replace map" on the Map tab (was "New map") swaps the map of the current scene. Opening a save file during a game asks whether to add it as a scene or replace the game. Starting a new game over one with several scenes asks first.
  - Stored: a scene is a full state object. In a save file the live scene is on top, as in older saves, and the others are in `scenes`. In the browser, `autosave` is the live scene and each other scene has its own key, `scene:<id>`. Older saves and autosaves open as a game with one scene.

Wall self-test on 25 December 2026, on 12 drawn floor plans with solid walls: 99% of wall length found, 98% of the result real. On Jake's painted maps it is much weaker: judged by eye, about half the walls on the two facility maps (Helix, precinct) with some false ones, and nothing usable on the sewer and city maps.

Grid self-test on 25 December 2026: 58 of 60 synthetic gridded maps aligned (97%), no false grids on 20 gridless ones. The spec's goal is 95%.

### Known limits

- The permanent link lives in the host's browser. Another browser or computer, or clearing site data, gives a new link. There is no way yet to move or replace a link.
- The prop library also belongs to one browser and address. Save files carry the props on the map, and "Add to library" in a prop's menu brings them into another browser's library.
- All players are always in the same scene. The party can't be split between maps.
- An app version from before scenes opens a newer save file, but only shows the scene the players were in.
- Line of sight hides units, but the map picture, props and wall positions are still in every player's browser, only covered up. A player who digs through the page could find them.
- Players don't keep a memory of places they have explored: out of sight is dimmed or black again.
- Big units need only a gap their middle fits through.
- Props don't block movement or sight. Draw a wall over one if it should.
- The GM's browser tab must stay open, and the launcher window too when running a downloaded copy.
- A player with an older cached page can meet a GM on a newer one for about 10 minutes after a push, so don't push just before or during a game. The GM's update button gets everyone onto the same version.
- Players connect directly to the GM's browser. There is no relay (TURN) server, so some strict work or school networks can't connect.
- The app needs two outside services at play time: `unpkg.com` (the PeerJS library) and PeerJS's public server (introduces players to the GM).
- The launcher is Windows only.
- The link and autosave belong to the browser and address. The website and a downloaded copy each have their own, and so does each launcher port (it uses the next free one if 3000 is busy). Save files are not affected.

## Planned

### Next

Nothing scheduled.

### Ideas, not scheduled

- Move a host's link to another browser, or replace it
- AI wall detection for painted maps. It needs a paid AI service and somewhere safe to keep its key, which a plain website doesn't have.
- Let players open doors
- Relay (TURN) server, if someone's network blocks direct connections

Left out of the first version in PLAN.md:

- Turn order / initiative
- Dice roller, character sheets and abilities
- Fog of war that remembers explored places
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
3. After touching grid detection, open http://localhost:3000/?selftest. After touching wall detection, open http://localhost:3000/?selftest=walls.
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
| `js/state.js` | Game state (one object per scene; `store.s` is on screen, `store.live` is where the players are), every operation that changes it, permissions, undo |
| `js/net.js` | Connections. The GM's browser is the host and has the final say. Hidden tokens are never sent to players. |
| `js/view.js` | Drawing the map, camera |
| `js/tools.js` | Mouse and touch input, tools |
| `js/ui.js`, `js/icons.js`, `css/style.css` | Screens, toolbar, drawer, menus, look |
| `js/scenes.js` | Moving players between scenes, adding scenes, map tabs, Scenes tab in the menu, the bar for a scene being prepared |
| `js/props.js` | Prop library, image import and clean-up, Props tab, prop menu |
| `js/walls/geom.js` | Movement around walls, line of sight. Used by the GM and players. |
| `js/walls/ui.js`, `js/walls/draw.js` | Walls tool, Map tab section, Find walls panel; drawing walls and the dark areas |
| `js/walls/detect.js` | Wall detection (runs in a worker). `js/walls/selftest.js` tests it. |
| `js/walls/uvtt.js` | Reads Universal VTT files |
| `js/update.js`, `js/version.js` | The GM's update button, and the version number of a downloaded copy |
| `js/persist.js` | Save files, autosave and the stored prop library |
| `js/grid/` | Grid detection (runs in a worker) and the alignment screen |
| `js/selftest.js` | Grid detection self-test |
| `launcher/start.ps1` | Local web server, opens the browser, installs updates |
| `dev-server.js` | Small server for development |
| `push.bat` | Push to GitHub and publish versions |
