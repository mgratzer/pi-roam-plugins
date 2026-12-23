// The indicator on page stand-ins, against a `SessionPullRequest` the test plays.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { At } from "../chip.tsx";
import { type Known, type PullRequest, type Read, SessionPullRequest } from "../contract.ts";
import { pauseAfter, shownAfter } from "../polling.ts";

const session = ids.session("s1");
const at: Location = { machine: "m1" as Location["machine"], folder: ids.folder("/home/ann/notes") };
const url = (number: number) => `https://github.com/acme/notes/pull/${number}`;
const pull = (number: number, over: Partial<PullRequest> = {}): PullRequest => ({
	number,
	title: `Change ${number}`,
	url: url(number),
	status: "open",
	checks: { failing: 0, running: 0, passed: 0 },
	createdAt: `2026-01-0${number}`,
	...over,
});
const read = (pulls: readonly PullRequest[], unread: readonly string[] = []): Read => ({
	kind: "read",
	pulls: [...pulls],
	unread: [...unread],
	searched: true,
});
const OFFLINE: Read = { kind: "unavailable", why: "offline" };

let page: PageStandIns | undefined;
afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The indicator, its reads answered by the last of `first` and `notice`, which plays an agent's `gh pr …`. */
async function open(first: Read) {
	const answer = { now: first, reads: 0, merged: [] as readonly string[] };
	const known = standInValue<{ rows: Known[]; moreAfter: boolean }>({ rows: [], moreAfter: false });
	page = await pageStandIns(
		{
			serve: [
				{
					serve: (host) =>
						host.serve(
							SessionPullRequest,
							(_params, _principal, _admitted, self) => ({
								known: known.watch(self),
								pulls: constant({ rows: [], moreAfter: false }),
								refresh: async () => null,
								read: async ({ merged }) => {
									answer.reads += 1;
									answer.merged = merged;
									return answer.now;
								},
								noticed: async () => null,
							}),
							{ admit: () => constant(allow({})) },
						),
				},
			],
			builtIns: ["things"],
		},
		context,
	);
	page.render(<At at={at} conversation={ids.conversation("1")} session={session} />);
	let seenAt = 0;
	const notice = async (next: Read) => {
		const before = answer.reads;
		answer.now = next;
		seenAt += 1;
		known.set({ rows: [{ url: url(7), seenAt: seenAt as EpochMs }], moreAfter: false });
		await waitFor(() => assert.ok(answer.reads > before));
	};
	return { page, notice, answer };
}

it("shows the number and the status, and links to the pull request", async () => {
	const { page } = await open(read([pull(7, { status: "failing", checks: { failing: 1, running: 0, passed: 3 } })]));
	const link = await page.screen.findByRole("link", { name: "Pull request #7: Failing" });
	assert.equal(link.getAttribute("href"), url(7));
	assert.equal(link.textContent, "#7Failing");
	assert.equal(link.title, "Change 7 · 1 failing · 3 passed");
	assert.ok(page.screen.queryByRole("button") === null, "one has no list");
	assert.deepEqual(page.errors, []);
});

it("follows what the agent does, and keeps the last answer while GitHub is out of reach", async () => {
	const { page, notice } = await open(read([]));
	await notice(read([pull(7, { status: "review" })]));
	await page.screen.findByRole("link", { name: "Pull request #7: Waiting for review" });
	await notice(OFFLINE);
	await page.screen.findByRole("link", { name: "Pull request #7: Waiting for review" });
	await notice(read([pull(7, { status: "merged" })]));
	await page.screen.findByRole("link", { name: "Pull request #7: Merged" });
	await notice(read([]));
	await waitFor(() => assert.ok(page.screen.queryByRole("link") === null));
	assert.deepEqual(page.errors, []);
});

it("counts the others, in the colour of the worst, and lists all on a press", async () => {
	const others = [pull(5, { status: "failing" }), pull(3, { status: "merged" })];
	const { page, notice, answer } = await open(read([...others, pull(7)]));
	await page.screen.findByRole("link", { name: "Pull request #7: Open" });
	const more = page.screen.getByRole("button", { name: "2 more pull requests" });
	assert.equal(more.textContent, "+2");
	assert.equal(more.dataset.status, "failing");
	await page.user.click(more);
	await page.screen.findByText("Change 3");
	const rows = [...document.querySelectorAll<HTMLAnchorElement>("[data-pull-request-row]")];
	assert.deepEqual(
		rows.map((row) => [row.textContent, row.href]),
		[
			["#7Change 7Open", url(7)],
			["#5Change 5Failing", url(5)],
			["#3Change 3Merged", url(3)],
		],
	);
	// A merged one is final: it isn't asked for again, and stays.
	await notice(read([pull(7), pull(5, { status: "approved" })], [url(3)]));
	assert.deepEqual(answer.merged, [url(3)]);
	await waitFor(() => assert.equal(page.screen.getByRole("button", { name: /2 more/ }).dataset.status, undefined));
	assert.deepEqual(page.errors, []);
});

it("tells repositories apart where there are several", async () => {
	const { page } = await open(read([pull(7), pull(4, { url: "https://github.com/acme/site/pull/4" })]));
	await page.user.click(await page.screen.findByRole("button", { name: "1 more pull request" }));
	await page.screen.findByText("site#4");
	await page.screen.findByText("notes#7");
});

it("keeps what it knew of one that couldn't be read, and drops one that is gone", () => {
	const before = [pull(7), pull(5), pull(3)];
	const after = shownAfter(read([pull(7, { status: "approved" })], [url(5)]), before);
	assert.deepEqual(
		after.map(({ number, status }) => [number, status]),
		[
			[7, "approved"],
			[5, "open"],
		],
	);
	assert.equal(shownAfter(OFFLINE, before), before);
});

it("asks sooner while checks run, later once all are over", () => {
	const pause = (...pulls: readonly PullRequest[]) => pauseAfter(read(pulls), pulls);
	const running = pull(1, { status: "running", checks: { failing: 0, running: 1, passed: 0 } });
	const merged = pull(2, { status: "merged" });
	assert.ok(pause(merged, running) < pause(merged, pull(3)));
	assert.ok(pause(merged, pull(3)) < pause(merged));
});
