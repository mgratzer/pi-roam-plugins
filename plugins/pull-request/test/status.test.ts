// The status a pull request shows, from what `gh pr view --json` prints.
import assert from "node:assert/strict";
import { it } from "node:test";
import { ordered, pullRequestOf, summaryOf, worstOf } from "../status.ts";

const view = (over: object) =>
	pullRequestOf(
		JSON.stringify({
			number: 7,
			title: "Add notes",
			url: "https://github.com/acme/notes/pull/7",
			state: "OPEN",
			isDraft: false,
			mergeable: "MERGEABLE",
			reviewDecision: "",
			reviewRequests: [],
			latestReviews: [],
			statusCheckRollup: [],
			...over,
		}),
	);
const passed = { status: "COMPLETED", conclusion: "SUCCESS" };
const failed = { status: "COMPLETED", conclusion: "FAILURE" };
const running = { status: "IN_PROGRESS", conclusion: "" };

const CASES: readonly (readonly [string, object, string])[] = [
	["nothing going on", {}, "open"],
	["merged, whatever its checks", { state: "MERGED", statusCheckRollup: [failed] }, "merged"],
	["closed", { state: "CLOSED" }, "closed"],
	["a failed check among running ones", { statusCheckRollup: [passed, running, failed] }, "failing"],
	["a failed commit status", { statusCheckRollup: [{ state: "ERROR" }] }, "failing"],
	["a failing draft", { isDraft: true, statusCheckRollup: [failed] }, "failing"],
	["conflicts", { mergeable: "CONFLICTING", reviewDecision: "APPROVED" }, "conflicts"],
	["changes requested", { reviewDecision: "CHANGES_REQUESTED", statusCheckRollup: [running] }, "changes"],
	["checks running", { reviewDecision: "REVIEW_REQUIRED", statusCheckRollup: [passed, running] }, "running"],
	["a pending commit status", { statusCheckRollup: [{ state: "PENDING" }] }, "running"],
	["a draft", { isDraft: true, reviewDecision: "REVIEW_REQUIRED" }, "draft"],
	["a required review", { reviewDecision: "REVIEW_REQUIRED", statusCheckRollup: [passed] }, "review"],
	["a review asked for, none required", { reviewRequests: [{ login: "ann" }] }, "review"],
	["approved", { reviewDecision: "APPROVED" }, "approved"],
	["approved where none is required", { latestReviews: [{ state: "APPROVED" }] }, "approved"],
	["only commented on", { latestReviews: [{ state: "COMMENTED" }] }, "open"],
];
for (const [name, over, status] of CASES) it(`${name}: ${status}`, () => assert.equal(view(over)?.status, status));

it("counts the checks, skipped ones as passed", () => {
	const skipped = { status: "COMPLETED", conclusion: "SKIPPED" };
	assert.deepEqual(view({ statusCheckRollup: [passed, skipped, running, failed] })?.checks, {
		failing: 1,
		running: 1,
		passed: 2,
	});
});

it("takes nothing that is no pull request", () => {
	assert.equal(pullRequestOf("oops"), undefined);
	assert.equal(pullRequestOf("null"), undefined);
	assert.equal(view({ url: "javascript:alert(1)" }), undefined);
});

it("puts the branch's first, then the open ones, then those that are over, the newest first", () => {
	const pull = (number: number, over: object = {}) =>
		view({ number, url: `https://github.com/acme/notes/pull/${number}`, createdAt: `2026-01-0${number}`, ...over })!;
	const all = [pull(1), pull(2), pull(3), pull(4, { state: "MERGED" }), pull(5, { state: "CLOSED" })];
	const numbers = (branch?: number) =>
		ordered(all, `https://github.com/acme/notes/pull/${branch}`).map(({ number }) => number);
	assert.deepEqual(numbers(), [3, 2, 1, 5, 4]);
	assert.deepEqual(numbers(1), [1, 3, 2, 5, 4]);
});

it("names the worst of several that needs someone", () => {
	const conflicts = view({ mergeable: "CONFLICTING" })!;
	assert.equal(worstOf([view({})!, conflicts, view({ statusCheckRollup: [failed] })!]), "failing");
	assert.equal(worstOf([view({})!, conflicts]), "conflicts");
	assert.equal(worstOf([view({})!, view({ state: "MERGED" })!]), undefined);
});

it("sums several up: a problem first, over only when all are", () => {
	assert.equal(summaryOf(["merged", "open", "conflicts"]), "conflicts");
	assert.equal(summaryOf(["merged", "approved", "review"]), "review");
	assert.equal(summaryOf(["merged", "approved"]), "approved");
	assert.equal(summaryOf(["closed", "merged"]), "merged");
	assert.equal(summaryOf([]), undefined);
});
