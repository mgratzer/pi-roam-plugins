// The plugin's contract: `SessionPullRequest { session }`, which reads the session's pull requests with `gh` on the
// machine its conversation works on, and hears from the session's agents which ones they opened.

import {
	arr,
	bool,
	EpochMs,
	int,
	listOf,
	lit,
	method,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { pullRequestPlugin } from "./plugin.ts";

/** The one thing to know about a pull request now (`statusOf` has the order). */
export const Status = oneOf(
	"merged",
	"closed",
	"failing",
	"conflicts",
	"changes",
	"running",
	"draft",
	"review",
	"approved",
	"open",
);
export type Status = Static<typeof Status>;

export const Checks = obj({ failing: int({ min: 0 }), running: int({ min: 0 }), passed: int({ min: 0 }) });
export type Checks = Static<typeof Checks>;

/** A pull request; `createdAt` is GitHub's ISO time, which sorts as text. */
export const PullRequest = obj({
	number: int({ min: 1 }),
	title: str(),
	url: str(),
	status: Status,
	checks: Checks,
	createdAt: str(),
});
export type PullRequest = Static<typeof PullRequest>;

/**
 * What a read found: the session's pull requests, or no answer (`gh` missing or signed out, GitHub out of reach).
 * `branch`: the address of the open one of the branch checked out. `unread`: addresses not read this time, merged ones
 * the caller has already or failed ones: what the caller knew of them stands. `searched`: whether the conversation was
 * read back for pull requests it opened (`noticed`).
 */
export const Read = union([
	obj({
		kind: lit("read"),
		pulls: arr(PullRequest),
		branch: opt(str()),
		unread: arr(str()),
		searched: bool(),
	}),
	obj({ kind: lit("unavailable"), why: str() }),
]);
export type Read = Static<typeof Read>;

/** The session's memory changed: `seenAt` rises when its agents opened or changed a pull request. */
export const Known = obj({ url: str(), seenAt: EpochMs });
export type Known = Static<typeof Known>;

/** A pull request of the session as GitHub last told it; without `status`: not asked yet. */
export const Remembered = obj({ url: str(), status: opt(Status) });
export type Remembered = Static<typeof Remembered>;

const Urls = arr(str({ max: 300 }), { max: 100 });

export const SessionPullRequest = pullRequestPlugin.remote("session", {
	version: 3,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { known: listOf(Known), pulls: listOf(Remembered) },
	methods: {
		/** Asks GitHub for the pull requests of the session: the branch's at `at`, and those it opened or had before. */
		read: method(obj({ at: LocationInput, conversation: ConversationKey, merged: Urls }), Read),
		/** Agents of the session opened `urls`, oldest first, or changed one (none). `searched`: found reading that one back. */
		noticed: method(obj({ urls: Urls, searched: opt(ConversationKey) })),
		/** Asks GitHub again for those of `pulls` that aren't over, at most once a minute, whoever asks. */
		refresh: method(obj({ at: LocationInput })),
	},
});
