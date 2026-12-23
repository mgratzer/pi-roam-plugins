// `gh pr view --json`'s answer as the chip's pull request. Pure.

import type { Checks, PullRequest, Status } from "./contract.ts";

export const FIELDS =
	"number,title,url,state,isDraft,mergeable,createdAt,reviewDecision,reviewRequests,latestReviews,statusCheckRollup";

/** A check run (`status`, `conclusion`) or an older commit status (`state`). */
type Check = { readonly status?: string; readonly conclusion?: string; readonly state?: string };

type View = {
	readonly number: number;
	readonly title: string;
	readonly url: string;
	readonly state: string;
	readonly isDraft?: boolean;
	readonly mergeable?: string;
	readonly createdAt?: string;
	readonly reviewDecision?: string;
	readonly reviewRequests?: readonly unknown[] | null;
	readonly latestReviews?: readonly { readonly state?: string }[] | null;
	readonly statusCheckRollup?: readonly Check[] | null;
};

const PASSED: ReadonlySet<string> = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);
const WAITING: ReadonlySet<string> = new Set(["PENDING", "EXPECTED"]);

function countChecks(all: readonly Check[]): Checks {
	const count = { failing: 0, running: 0, passed: 0 };
	for (const { status, conclusion, state } of all) {
		const done = state ?? conclusion ?? "";
		if ((state === undefined && status !== "COMPLETED") || WAITING.has(done)) count.running += 1;
		else if (PASSED.has(done)) count.passed += 1;
		else count.failing += 1;
	}
	return count;
}

/**
 * What to show: an end first, then what blocks (failing checks, conflicts, requested changes), then what it waits for.
 * GitHub gives no `reviewDecision` where the branch needs no review, so the reviews and requests themselves decide.
 */
export function statusOf(view: View, checks: Checks): Status {
	if (view.state === "MERGED") return "merged";
	if (view.state === "CLOSED") return "closed";
	if (checks.failing > 0) return "failing";
	if (view.mergeable === "CONFLICTING") return "conflicts";
	const reviews = (view.latestReviews ?? []).map(({ state }) => state);
	const decision = view.reviewDecision ?? "";
	if (decision === "CHANGES_REQUESTED" || (decision === "" && reviews.includes("CHANGES_REQUESTED"))) return "changes";
	if (checks.running > 0) return "running";
	if (view.isDraft === true) return "draft";
	if (decision === "REVIEW_REQUIRED") return "review";
	if (decision === "APPROVED") return "approved";
	if ((view.reviewRequests ?? []).length > 0) return "review";
	return reviews.includes("APPROVED") ? "approved" : "open";
}

/** `gh`'s printed JSON; `undefined` when it is no pull request. */
export function pullRequestOf(json: string): PullRequest | undefined {
	let view: View;
	try {
		view = JSON.parse(json) as View;
	} catch {
		return undefined;
	}
	if (typeof view?.number !== "number" || !/^https?:\/\//.test(view.url ?? "")) return undefined;
	const checks = countChecks(view.statusCheckRollup ?? []);
	return {
		number: view.number,
		title: view.title,
		url: view.url,
		status: statusOf(view, checks),
		checks,
		createdAt: view.createdAt ?? "",
	};
}

export function isOver({ status }: Pick<PullRequest, "status">): boolean {
	return status === "merged" || status === "closed";
}

/** The one worked on first: the branch's, then the open ones, then those that are over, each newest first. */
export function ordered(pulls: readonly PullRequest[], branch: string | undefined): readonly PullRequest[] {
	const rank = (pull: PullRequest) => (pull.url === branch ? 0 : isOver(pull) ? 2 : 1);
	return pulls.toSorted((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt) || b.number - a.number);
}

const BLOCKED: readonly Status[] = ["failing", "conflicts", "changes"];

/** The worst thing among `pulls` that needs someone, if any. */
export function worstOf(pulls: readonly PullRequest[]): Status | undefined {
	return BLOCKED.find((status) => pulls.some((pull) => pull.status === status));
}

const GOING: readonly Status[] = ["running", "review", "draft", "open", "approved", "merged", "closed"];

/** The one status for several: what needs someone first, then what is still going, over only when all are. */
export function summaryOf(statuses: readonly Status[]): Status | undefined {
	return [...BLOCKED, ...GOING].find((status) => statuses.includes(status));
}
