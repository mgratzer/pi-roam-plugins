// Which shell commands opened or changed a pull request.
import assert from "node:assert/strict";
import { it } from "node:test";
import { pullRequestsInScript, pullRequestsRun } from "../commands.ts";

const URL = "https://github.com/acme/notes/pull/7";

it("finds the pull request a command opened", () => {
	const output = `Creating pull request for x into main in acme/notes\n\n${URL}\n`;
	for (const script of [
		"gh pr create --fill",
		"cd ../wt && git push -u origin x && gh pr create --title a --body b",
		"GH_TOKEN=x gh pr create --fill",
		"gh pr create --body-file - <<'E'\nRun `gh pr list` or gh api first.\nE",
		"gh pr create --fill && gh pr view --json url -q .url",
		"url=$(gh pr create --fill)\necho $url",
	])
		assert.deepEqual(pullRequestsRun(script, output), { urls: [URL], changed: true }, script);
});

it("takes no address from anything else", () => {
	assert.deepEqual(pullRequestsRun("gh pr view 7 --json url", URL), { urls: [], changed: false });
	assert.deepEqual(pullRequestsRun(`echo ${URL}`, URL), { urls: [], changed: false });
	assert.deepEqual(pullRequestsRun("echo 'run gh pr create'", URL), { urls: [], changed: false });
	assert.deepEqual(pullRequestsRun("gh pr create --fill; gh pr list", URL).urls, []);
	assert.deepEqual(pullRequestsRun("gh pr create --fill", `see ${URL} for more`).urls, []);
});

it("knows a command that changed one", () => {
	assert.deepEqual(pullRequestsRun("gh pr merge 7 --squash", ""), { urls: [], changed: true });
	assert.deepEqual(pullRequestsRun("git push", ""), { urls: [], changed: false });
});

it("finds the one a code mode script opened", () => {
	const code = 'return await tools.bash({ command: "gh pr create --fill" })';
	assert.deepEqual(pullRequestsInScript(code, JSON.stringify({ output: `done\n${URL}\n` })), [URL]);
	assert.deepEqual(pullRequestsInScript('return "x"', URL), []);
	assert.deepEqual(pullRequestsInScript('sh("gh pr create"); sh("gh pr list")', URL), []);
});

it("finds every one a command opened, each once", () => {
	const other = URL.replace("/7", "/8");
	const { urls } = pullRequestsRun(
		"for b in a b; do gh pr create --head $b --fill; done",
		`${URL}\n${other}\n${URL}\n`,
	);
	assert.deepEqual(urls, [URL, other]);
});
