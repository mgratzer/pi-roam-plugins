// The pull requests a conversation opened, read back page by page.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { findOpened, type Reader } from "../history.ts";

const url = (number: number) => `https://github.com/acme/notes/pull/${number}`;
const call = (id: string, command: string) => ({
	role: "assistant",
	content: [{ type: "toolCall", id, name: "bash", arguments: { command } }],
});
const result = (toolCallId: string, text: string) => ({
	role: "toolResult",
	toolCallId,
	content: [{ type: "text", text }],
});

/** A conversation as `entries` answers it: the newest up to `maxEntry`, each page oldest first. */
function conversation(...messages: readonly object[]) {
	const all = messages.map((message, at) => ({ id: at + 1, model: [message] }));
	const pages: number[] = [];
	const entries = async ({ maxEntry = all.length, limit }: { maxEntry?: number; limit: number }) => {
		const upTo = all.filter(({ id }) => id <= maxEntry);
		pages.push(maxEntry);
		return { items: upTo.slice(-limit), more: upTo.length > limit };
	};
	return { reader: { entries } as unknown as Pick<Reader, "entries">, pages };
}
const talk = (count: number) => Array.from({ length: count }, () => ({ role: "user", content: "and?" }));

it("finds those opened, the first first", async () => {
	const { reader } = conversation(
		call("a", "gh pr create --fill"),
		result("a", url(1)),
		call("b", "gh pr create --fill"),
		result("b", `${url(2)}\n`),
		call("c", "gh pr view 3"),
		result("c", url(3)),
	);
	assert.deepEqual(await findOpened(reader, context), [url(1), url(2)]);
});

it("reads on across pages, a call and its result on two of them", async () => {
	const { reader, pages } = conversation(
		...talk(120),
		call("a", "gh pr create --fill"),
		result("a", url(1)),
		...talk(99),
	);
	assert.deepEqual(await findOpened(reader, context), [url(1)]);
	assert.deepEqual(pages, [221, 121, 21]);
});

it("finds nothing where none was opened", async () => {
	const { reader } = conversation(...talk(250), result("x", url(9)));
	assert.deepEqual(await findOpened(reader, context), []);
});
