# Pull request

Shows a session's pull requests under the message box: the number and whether it is failing, waiting for review, approved, merged and so on; and on the sidebar's sessions which have one. Read with the gh command on the session's machine.

## The indicator

![The indicator in each of its ten statuses: Open, Draft, Checks running, Failing, Conflicts, Waiting for review, Changes requested, Approved, Merged and Closed](docs/states.png)

`#123 Waiting for review`, in the row under the message box. A press opens the pull request on GitHub; the tooltip has
its title and its checks. On a phone it is the icon and the number. The first that fits shows:

| Status | When |
| --- | --- |
| Merged, Closed | it ended |
| Failing | a check failed |
| Conflicts | it can't merge into its base |
| Changes requested | a review asks for changes |
| Checks running | a check hasn't finished |
| Draft | it is a draft |
| Waiting for review | a review is required or was asked for |
| Approved | it is approved |
| Open | none of these |

## Several pull requests

![The indicator showing number 9 waiting for review and a red +2, its list open above it: number 9 waiting for review, number 8 failing, number 7 merged](docs/several.png)

With more than one, the indicator shows the one worked on now, then how many more there are. A press on `+2` lists all of
them. It turns the colour of the worst of the others when one is failing, has conflicts or needs changes.

The one worked on now is the open one of the branch checked out where the conversation works; else the newest open one;
else the newest.

## In the sidebar

![Two sessions of a project in the sidebar: one with a red pull request icon and the number 3 before its time, one without](docs/sidebar.png)

A session with pull requests has their icon at the end of its row, with their number when there are several. Its colour is
what matters most among them: a problem first (failing, conflicts, changes requested), then what is still going (checks
running, waiting for review, draft, open, approved), and merged or closed only once all of them are.

It shows what GitHub last told: while the page is visible, the open ones of the rows that show are read every 5 minutes.
A session older than the plugin gets its icon once it was opened. Roam has no slot for this on a session's row, so the
icon is drawn into it (`rail-badges.tsx`): a Pi Roam update may move or hide it.

## Which pull requests

- The one of the branch checked out where the conversation works. An open one is remembered, so it stays once it is merged
  or another branch is checked out.
- Those the session's agents opened with `gh pr create` on github.com, in another worktree too.
- In a session older than the plugin, those it opened before: the conversation's newest 2000 entries are searched once
  (not its subagents').

A session shows the 10 it remembered last.

They are read when the session shows, when the agent's turn ends, right after the agent's own `gh pr` commands, and while
the page is visible every minute (20 seconds while checks run, 5 minutes once all are over or when a read failed). A merged one is read once.

## What it needs

[GitHub CLI](https://cli.github.com), signed in (`gh auth login`) on the machine the session works on. Without it, and
for people who may not use that machine, nothing shows. The plugin keeps the pull requests' addresses per session and no token.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
# a real server and page, screenshots in test/screens/; after a change of the look, copy states.png and, cropped, several.png
# and sidebar.png to docs/
CHROMIUM_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npm run test:browser
```

`commands.ts` follows the rules of [pi-roam-threads](https://github.com/dbachelder/pi-roam-threads) (MIT) for finding a
pull request in a shell command.
