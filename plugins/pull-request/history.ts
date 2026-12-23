// The pull requests a conversation opened before this plugin was there to notice them, found by reading its entries
// back, newest first. The worker notices every later one.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import type { Access } from "@earendil-works/pi-roam/v1/web";
import { pullRequestsInScript, pullRequestsRun } from "./commands.ts";

export type Reader = Access<typeof AgentConversation, "read">;
type EntryId = NonNullable<Parameters<Reader["entries"]>[0]["maxEntry"]>;

const PAGE = 100;
const MAX_ENTRIES = 2000;

type Part = {
	readonly type?: string;
	readonly text?: string;
	readonly id?: string;
	readonly arguments?: { readonly command?: unknown; readonly code?: unknown };
};
type Message = { readonly role?: string; readonly toolCallId?: string; readonly content?: string | readonly Part[] };
type Entry = { readonly id: number; readonly model?: readonly Message[] };

function opened(call: Part, output: string): readonly string[] {
	const { command, code } = call.arguments ?? {};
	if (typeof command === "string") return pullRequestsRun(command, output).urls;
	return typeof code === "string" ? pullRequestsInScript(code, output) : [];
}

/** Their addresses, the one opened first first. */
export async function findOpened(reader: Pick<Reader, "entries">, ctx: Context): Promise<readonly string[]> {
	const found = new Set<string>();
	/** Results naming a pull request, until their call comes: it is older. */
	const outputs = new Map<string, string>();
	let maxEntry: EntryId | undefined;
	for (let read = 0; read < MAX_ENTRIES; read += PAGE) {
		const page = await reader.entries(
			{ order: "descending", limit: PAGE, ...(maxEntry === undefined ? {} : { maxEntry }) },
			ctx,
		);
		// A page holds its entries oldest first, whichever end it was read from.
		const items = (page.items as readonly Entry[]).toSorted((a, b) => b.id - a.id);
		for (const { model = [] } of items) {
			for (const { role, toolCallId, content = "" } of model.toReversed()) {
				const parts = typeof content === "string" ? [{ type: "text", text: content }] : content;
				if (role === "toolResult" && toolCallId !== undefined) {
					const text = parts.map((part) => part.text ?? "").join("\n");
					if (text.includes("/pull/")) outputs.set(toolCallId, text);
				} else if (role === "assistant")
					for (const part of parts.toReversed() as readonly Part[]) {
						const output = part.type === "toolCall" ? outputs.get(part.id ?? "") : undefined;
						if (output !== undefined) for (const url of opened(part, output).toReversed()) found.add(url);
					}
			}
		}
		const oldest = items.at(-1)?.id;
		if (!page.more || oldest === undefined || oldest <= 1) break;
		maxEntry = (oldest - 1) as EntryId;
	}
	return [...found].reverse();
}
