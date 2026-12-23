// The session's worker: after an agent's shell command (a script's nested ones too) that opened or changed a pull
// request, it tells the server. It changes nothing the agents see.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { chord, defineExtension, hook, ToolTask, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { pullRequestsRun } from "./commands.ts";
import { SessionPullRequest } from "./contract.ts";
import { pullRequestPlugin } from "./plugin.ts";

const SHELLS: ReadonlySet<string> = new Set(["bash", "powershell"]);

type Texts = string | readonly { readonly type: string; readonly text?: string }[];

/** A shell call's whole output; a failed call may have only what the model reads. */
function outputOf({ structuredOutput, output = "" }: { structuredOutput?: unknown; output?: Texts }): string {
	const { output: whole } = (structuredOutput ?? {}) as { readonly output?: unknown };
	if (typeof whole === "string") return whole;
	return typeof output === "string" ? output : output.map(({ text }) => text ?? "").join("\n");
}

export default defineFacet((host) => {
	contribute(host, pullRequestPlugin.id("agent"), (part) => {
		const { session } = part.registry(WorkerRuntime).value;
		part.contribute(HarnessPlugins, [
			defineExtension({
				name: pullRequestPlugin.id("noticed"),
				hooks: [
					hook(ToolTask, {
						afterTool: async (call, result, _api, context) => {
							const script = call.arguments.command;
							if (!SHELLS.has(call.name) || typeof script !== "string") return undefined;
							const { urls, changed } = pullRequestsRun(script, outputOf(result));
							if (!changed) return undefined;
							try {
								await chord(
									async (ctx) =>
										(await ctx.get(SessionPullRequest, { session })).noticed(
											{ urls: urls.slice(0, 100) },
											ctx,
										),
									context,
								);
							} catch (error) {
								// The indicator never fails an agent's command: the page's next read catches up.
								context.abortSignal?.throwIfAborted();
								console.warn(`pull-request: ${String(error)}`);
							}
							return undefined;
						},
					}),
				],
			}),
		]);
	});
});
