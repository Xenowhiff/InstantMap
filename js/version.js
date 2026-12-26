// Filled in by `git archive` when push.bat builds the download, for example "HEAD -> main, tag: v0.3".
// Everywhere else (the website, the project folder) it stays a placeholder and VERSION is null.
export const VERSION = /tag: v([\d.]+)/.exec('$Format:%D$')?.[1] ?? null;
