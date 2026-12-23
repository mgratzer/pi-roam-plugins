// The indicator on a real server and page. The session works on `main`, which has no pull request; its agent opens one
// with `gh pr create` (as from another worktree), checks fail, and it is merged. `gh` is a stand-in script. Needs a
// Chromium: `CHROMIUM_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npm run test:browser`.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { Memory } from "../server.ts";

const PULL = "https://github.com/acme/notes/pull";
const SCREENS = new URL("./screens/", import.meta.url).pathname;

describe("the indicator", { skip: process.env.CHROMIUM_BIN === undefined }, () => {
	let page: OpenedPage;
	let root: string;
	let pi: WorkspaceId;
	let home: WorkspaceId;
	let session: SessionId;

	/** What the stand-in `gh` says of a pull request, 7 unless `over` names another. */
	const github = (over: { readonly number?: number; readonly [field: string]: unknown }) => {
		const { number = 7 } = over;
		const view = { number, title: "Add notes", url: `${PULL}/${number}`, state: "OPEN", isDraft: false, ...over };
		return writeFile(join(root, `${number}.json`), JSON.stringify(view));
	};

	const say = async (text: string) =>
		(await page.server.client(page.as, context)).root(async (ctx) => {
			const listed = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
			const [row] = (await until(listed.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
			const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
			const main = (await until(agent.main, (key) => key !== null, within("its conversation", ctx)))!;
			const feed = await ctx.get(AgentConversation, { session, conversation: main });
			await withTicks(feed, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
		}, context);

	before(async () => {
		root = await mkdtemp(join(tmpdir(), "pull-request-"));
		const bin = join(root, "bin");
		const folder = ids.folder(join(root, "notes"));
		await mkdir(bin);
		await mkdir(SCREENS, { recursive: true });
		await writeFile(
			join(bin, "gh"),
			`#!/bin/sh
case "$*" in
	"pr create --fill") echo "${PULL}/7" ;;
	"pr create"*) echo "${PULL}/8"; echo "${PULL}/9" ;;
	"pr merge"*) echo merged ;;
	"pr view ${PULL}/"*) cat "${root}/\${3##*/}.json" ;;
	*) echo 'no pull requests found for branch "main"' >&2; exit 1 ;;
esac
`,
		);
		await chmod(join(bin, "gh"), 0o755);
		process.env.PATH = `${bin}:${process.env.PATH}`;
		execFileSync("git", ["init", "-q", folder]);
		await github({ statusCheckRollup: [{ status: "COMPLETED", conclusion: "FAILURE" }] });
		// As Pi Roam installs it, without node_modules: plugins never lie inside one another.
		const source = new URL("..", import.meta.url).pathname;
		const copy = join(root, "plugin");
		await cp(source, copy, {
			recursive: true,
			filter: (path) => !/^(node_modules|\.git|test)(\/|$)/.test(path.slice(source.length)),
		});
		page = await openPage(
			{
				plugins: [TEST_MODEL_PROVIDER, copy],
				as: (server, ctx) => owner(server, ctx),
				viewport: { width: 1200, height: 800, phone: false },
			},
			context,
		);
		const by = { kind: "person", person: page.as.person } as const;
		const t = page.server;
		pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		home = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			return (await makeWorkspace(things, Project, { workspace: pi, name: "Notes", input: { folder }, by }, ctx))
				.workspace;
		}, context);
		const gh = (args: string) => callAnswer("bash", { command: `PATH="${bin}:$PATH" gh pr ${args}` });
		const script = [gh("create --fill"), "Opened.", gh("merge 7"), "Merged.", gh("create --more"), "Opened two."];
		const provider = await testModelProvider(t, { workspace: home, by: page.as, script }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		session = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const input = { workspace: home, name: "Add notes", input: { model }, by };
			return sessionOf((await makeWorkspace(things, SessionWorkspace, input, ctx)).workspace);
		}, context);
	});

	after(async () => {
		await page?.close(context);
		await rm(root, { recursive: true, force: true });
	});

	it("follows a pull request its agent opened, to the merge", async () => {
		await page.open(`/w/${pi}/${home}/${session}?app=pi.coding.app`);
		const { browser } = page;
		await browser.wait(`document.querySelector("[data-composer-footer]")`);
		assert.equal(await browser.evaluate(`document.querySelector("[data-pull-request]") === null`), true);
		await say("open a pull request");
		await browser.wait(`document.querySelector('[data-pull-request="failing"]')`);
		assert.match(await browser.text("[data-pull-request]"), /#7\s*Failing/);
		await browser.screenshot(join(SCREENS, "failing.png"));
		// As a session whose agent opened it before the plugin was installed: found in the conversation again.
		await page.server.host.root(async (ctx) => (await ctx.get(Memory, {})).forget({ session }, ctx), context);
		await page.open(`/w/${pi}/${home}/${session}?app=pi.coding.app&again`);
		await browser.wait(`document.querySelector('[data-pull-request="failing"]')`);
		await github({ state: "MERGED" });
		await say("merge it");
		await browser.wait(`document.querySelector('[data-pull-request="merged"]')`);
		await browser.screenshot(join(SCREENS, "merged.png"));
	});

	it("draws every status, together the README's picture", async () => {
		const { browser } = page;
		const done = (conclusion: string) => ({ status: "COMPLETED", conclusion });
		const states: readonly (readonly [string, Parameters<typeof github>[0]])[] = [
			["open", {}],
			["draft", { isDraft: true }],
			["running", { statusCheckRollup: [{ status: "IN_PROGRESS" }] }],
			["failing", { statusCheckRollup: [done("FAILURE")] }],
			["conflicts", { mergeable: "CONFLICTING" }],
			["review", { reviewDecision: "REVIEW_REQUIRED" }],
			["changes", { reviewDecision: "CHANGES_REQUESTED" }],
			["approved", { reviewDecision: "APPROVED" }],
			["merged", { state: "MERGED" }],
			["closed", { state: "CLOSED" }],
		];
		const chips: string[] = [];
		await browser.colorScheme("dark");
		for (const [status, view] of states) {
			await github(view);
			await page.open(`/w/${pi}/${home}/${session}?app=pi.coding.app&status=${status}`);
			await browser.wait(`document.querySelector('[data-pull-request="${status}"]')`);
			chips.push(await browser.evaluate(`document.querySelector("[data-pull-request]").outerHTML`));
		}
		// The chips as the page drew them, on its own background, two columns read downwards, twice the size.
		await browser.evaluate(`{
			const sheet = document.createElement("div");
			sheet.id = "sheet";
			sheet.style.cssText = "position:fixed;inset:0;z-index:99999;zoom:2;display:grid;grid-auto-flow:column;" +
				"grid-template:repeat(5,auto)/1fr 1fr;place-content:center;justify-items:start;gap:4px 24px;padding:16px;" +
				"background:" + getComputedStyle(document.body).backgroundColor;
			sheet.innerHTML = ${JSON.stringify(chips.join(""))};
			document.body.append(sheet);
		}`);
		await browser.size({ width: 800, height: 360, phone: false });
		assert.equal(await browser.evaluate(`document.querySelectorAll("#sheet [data-pull-request]").length`), 10);
		await browser.screenshot(join(SCREENS, "states.png"));
	});

	it("shows one of several, and lists all", async () => {
		const { browser } = page;
		await browser.size({ width: 1200, height: 800, phone: false });
		const failed = [{ status: "COMPLETED", conclusion: "FAILURE" }];
		await github({ state: "MERGED", createdAt: "2026-01-01" });
		await github({ number: 8, title: "Search notes", createdAt: "2026-01-02", statusCheckRollup: failed });
		await github({ number: 9, title: "Tag notes", createdAt: "2026-01-03", reviewDecision: "REVIEW_REQUIRED" });
		await page.open(`/w/${pi}/${home}/${session}?app=pi.coding.app&several`);
		await browser.wait(`document.querySelector('[data-pull-request="merged"]')`);
		await say("open two more");
		await browser.wait(`document.querySelector('[data-pull-requests-more="2"][data-status="failing"]')`);
		assert.match(await browser.text("[data-pull-request]"), /#9\s*Waiting for review/);
		// The session's row in the sidebar: how many, in the colour of the failing one.
		await browser.wait(`document.querySelector('[data-pull-request-badge="3"][data-status="failing"]')`);
		assert.equal(
			await browser.evaluate(
				`document.querySelector("[data-pull-request-badge]").closest("[data-coding-item]").textContent.includes("Add notes")`,
			),
			true,
		);
		await browser.click("[data-pull-requests-more]");
		await browser.wait(`document.querySelectorAll("[data-pull-request-row]").length === 3`);
		assert.deepEqual(
			await browser.evaluate(
				`[...document.querySelectorAll("[data-pull-request-row]")].map((row) => row.dataset.pullRequestRow)`,
			),
			["9", "8", "7"],
		);
		await browser.wait(`document.getAnimations().every((each) => each.playState !== "running")`);
		await browser.evaluate("document.activeElement?.blur()");
		await browser.screenshot(join(SCREENS, "several.png"));
	});

	it("shows in the sidebar from another session too, and only on sessions that have one", async () => {
		const { browser } = page;
		const by = { kind: "person", person: page.as.person } as const;
		await page.server.host.root(async (ctx) => {
			const input = { workspace: home, name: "Plan the next release", input: {}, by };
			await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, input, ctx);
		}, context);
		await page.open(`/w/${pi}/${home}?app=pi.coding.app`);
		await browser.wait(`document.querySelector('[data-pull-request-badge="3"]')`);
		assert.equal(await browser.evaluate(`document.querySelectorAll("[data-pull-request-badge]").length`), 1);
		assert.equal(await browser.evaluate(`document.querySelectorAll("a[data-coding-row]").length`), 3);
		await browser.wait(`document.getAnimations().every((each) => each.playState !== "running")`);
		await browser.screenshot(join(SCREENS, "sidebar.png"));
	});
});
