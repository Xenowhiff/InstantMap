# InstantMap

Drop in a battle map, the grid lines up automatically, share a link, and everyone plays in their browser.

## [⬇ Download InstantMap for Windows](https://github.com/Xenowhiff/InstantMap/releases/latest/download/InstantMap.zip)

Only the GM needs to download it. Players just open the link the GM sends them, on a computer, tablet or phone.

## How to start a game (GM, Windows 10 or 11)

1. **Download** the zip with the link above.
2. **Unzip it**: right-click the file, choose **Extract All**, and open the new `InstantMap` folder. It won't work from inside the zip.
3. **Double-click `Start InstantMap`.** If Windows says it protected your PC, click **More info**, then **Run anyway**.
   The first start also downloads Cloudflare's free tunnel program (about 60 MB), which makes the link your players use. You don't need an account.
4. **Drop a battle map** into the browser page that opens, check the grid, and click **Looks good**.
5. **Paste the invite link** to your players. It is copied for you, and can take about 30 seconds to start working.

Keep the black InstantMap window and your browser tab open while you play. Closing either one ends the game for everyone.

The invite link changes every time you start InstantMap, so send players the new one each session.
To carry on where you left off, click **Resume last encounter**.

`HOW TO USE.txt` in the folder has these steps again, plus troubleshooting.

## Getting a new version

Download the zip again from the same link and use the new folder instead of the old one.
Your last encounter is stored in your browser, not in the folder. For a backup you can keep, use menu > Game > **Save to file**.
What changed in each version is on the [Releases page](https://github.com/Xenowhiff/InstantMap/releases).
(On that page, pick `InstantMap.zip`, not "Source code".)

## Controls

| | |
|---|---|
| Pan | drag empty map (touch: drag or two fingers) |
| Zoom | mouse wheel or pinch |
| Move token | drag it with the Move tool |
| Token menu (HP, status, size, hide) | right-click or long-press a token |
| Duplicate | Alt-drag a token, or use the token menu |
| Undo | Ctrl+Z or the toolbar button |
| Delete | select a token or area, press Delete |

## For developers

See [DEVELOPMENT.md](DEVELOPMENT.md) for the current state, plans, code map and how to run it locally.
