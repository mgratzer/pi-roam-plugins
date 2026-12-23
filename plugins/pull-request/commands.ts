// What a shell command did to pull requests. Pure. The rules follow dbachelder/pi-roam-threads (MIT).

const URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/;

/** Where a shell starts a command, past `NAME=value` and the usual wrappers. */
const START = String.raw`(?:^|[;&|({\n]|\b(?:do|then|else)\s)\s*(?:(?:\w+=\S*|env|time|nohup|timeout\s+\S+)\s+)*`;
const command = (verbs: string) => new RegExp(`${START}gh\\s+pr\\s+(?:${verbs})\\b`);

const OPENS = command("create");
const CHANGES = command("edit|ready|merge|close|reopen|review|update-branch");
/** These may print other pull requests' addresses. Only as commands: a description may well name them. */
const LISTS = new RegExp(`${START}gh\\s+(?:pr\\s+(?:list|status)|search\\s+prs|api)\\b`);

export function isPullRequestUrl(text: string): boolean {
	return URL.test(text);
}

/** The pull requests `script` opened (`gh pr create` prints each address on a line), and whether it changed one. */
export function pullRequestsRun(
	script: string,
	output: string,
): { readonly urls: readonly string[]; readonly changed: boolean } {
	const opens = OPENS.test(script);
	const lines = opens && !LISTS.test(script) ? output.split("\n").map((line) => line.trim()) : [];
	return { urls: [...new Set(lines.filter(isPullRequestUrl))], changed: opens || CHANGES.test(script) };
}

/** Those a code mode script opened: its commands are strings in `code`, its output anything it returned. */
export function pullRequestsInScript(code: string, output: string): readonly string[] {
	if (!/\bgh\s+pr\s+create\b/.test(code) || /\bgh\s+(?:pr\s+(?:list|status)|search\s+prs|api)\b/.test(code)) return [];
	return [...new Set(output.match(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g) ?? [])];
}
