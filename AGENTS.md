# pi-roam-plugins

Plugins for Pi Roam about the software development lifecycle; anything else gets a repository of its own. One npm workspace, a plugin and npm package per folder in `plugins/`. The repository's git address
installs all of them. How to write one: `docs/writing-plugins.md` in Pi Roam.

## A plugin

- Its folder holds `plugin.json`, `plugin.ts`, its facets, `package.json`, `README.md`, `CHANGELOG.md`, `LICENSE` and
  `test/`. Pi Roam finds a new folder by itself; add it to the table in `README.md`.
- Its name is `mgratzer.<something>` and never changes: Pi Roam keeps its data by that name.
- Its `plugin.json` says `"default": "off"`: installing or updating the repository never turns a plugin on by itself.
- `@earendil-works/pi-roam` is a peer and a dev dependency, never in `dependencies`.
- It imports nothing from another plugin here.
- `package.json` and `plugin.json` have the same version, with a heading for it in `CHANGELOG.md`.
- Once a version shipped, its stored data changes only with a new version and a migration.

## Check

`npm ci --ignore-scripts`, then `npm run verify`: checks and tests of every plugin, no login. One plugin:
`npm test -w plugins/pull-request`. People install from `main`, so it goes there only once this passes.

## What never goes in

Passwords, tokens, home folder paths and session ids: not in files, fixtures, pictures or commit
messages.
