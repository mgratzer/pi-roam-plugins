# Plugins for Pi Roam

Plugins for [Pi Roam](https://pi.dev/roam) that help with software development: pull requests, reviews, shipping. Each
one works by itself.

| Plugin | What it does |
| --- | --- |
| [Pull request](plugins/pull-request/README.md) | A session's pull requests under the message box: the number and whether it is failing, waiting for review, approved or merged |

## Install

You need Pi Roam 1.10 or a later 1.x. On the machine your Pi runs on, while it runs:

```sh
pi-roam plugin install git:github.com/mgratzer/pi-roam-plugins
```

This adds every plugin in the table, all of them off. Turn on the ones you want on the Plugins page, or here:

```sh
pi-roam plugin on mgratzer.pull-request
```

A plugin runs with the rights of your Pi, so look at its code first.

Update and remove with the same address:

```sh
pi-roam plugin update git:github.com/mgratzer/pi-roam-plugins
pi-roam plugin remove git:github.com/mgratzer/pi-roam-plugins
```

## Develop

```sh
npm ci --ignore-scripts
npm run verify
pi-roam plugin install "$PWD"
```

After an edit, `pi-roam apply` loads it. `AGENTS.md` has the rules.

## License

MIT
