// `gh pr view` on a session's machine: the branch's pull request at a folder, or the one at an address. No shell, no
// prompt, bounded in time and output. The machine's own `gh` sign-in is used; nothing is stored.

import { type Context, withCancel } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { PullRequest } from "./contract.ts";
import { FIELDS, pullRequestOf } from "./status.ts";

const TIMEOUT_SECONDS = 20;
const OUTPUT_MAX = 2 * 1024 * 1024;

/** Where `gh` is when the server's PATH has none: Homebrew's on Apple silicon and Intel. */
const GH = ["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"];

const ENV: Record<string, string> = {
	GH_PROMPT_DISABLED: "1",
	GH_NO_UPDATE_NOTIFIER: "1",
	GH_SPINNER_DISABLED: "1",
	GIT_TERMINAL_PROMPT: "0",
	GIT_OPTIONAL_LOCKS: "0",
	NO_COLOR: "1",
	// The repository's configuration is not trusted to name a program to run.
	GIT_CONFIG_COUNT: "1",
	GIT_CONFIG_KEY_0: "core.fsmonitor",
	GIT_CONFIG_VALUE_0: "",
};

/** `gh`'s words for a folder without a pull request, as against a failure to ask. */
const NONE = /no pull requests found|not a git repository|no git remotes|none of the git remotes|not on any branch/i;

/** One pull request read: found, none there, or no answer. */
export type One =
	| { readonly kind: "found"; readonly pull: PullRequest }
	| { readonly kind: "none" }
	| { readonly kind: "unavailable"; readonly why: string };

export async function readPullRequest(
	env: ExecutionEnv,
	folder: string,
	url: string | undefined,
	context: Context,
): Promise<One> {
	for (const gh of GH) {
		const cancel = withCancel(context);
		let stdout = "";
		let stderr = "";
		const ran = await env.exec(
			[gh, "pr", "view", ...(url === undefined ? [] : [url]), "--json", FIELDS],
			{
				cwd: folder,
				timeout: TIMEOUT_SECONDS,
				env: ENV,
				onOutput: (text, _context, { stream }) => {
					if (stream === "stderr") stderr = (stderr + text).slice(0, 4096);
					else stdout += text;
					if (stdout.length > OUTPUT_MAX) cancel.cancel(new Error("pull-request: gh printed too much"));
				},
			},
			cancel.context,
		);
		context.abortSignal?.throwIfAborted();
		if (!ran.ok) {
			if (ran.error.code === "spawn_error") continue;
			return { kind: "unavailable", why: ran.error.message };
		}
		if (ran.value.exitCode !== 0) {
			if (NONE.test(stderr)) return { kind: "none" };
			return { kind: "unavailable", why: stderr.trim().split("\n")[0] || `gh exited with ${ran.value.exitCode}` };
		}
		const pull = pullRequestOf(stdout);
		return pull === undefined ? { kind: "unavailable", why: "gh answered no pull request" } : { kind: "found", pull };
	}
	return { kind: "unavailable", why: "gh is not installed on this machine" };
}
