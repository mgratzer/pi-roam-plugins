// `SessionPullRequest { session }` on the server, and its memory: the pull requests each session opened or had. The
// memory is what keeps a merged one showing once the branch is gone, and finds those opened from other worktrees.
// A read runs `gh` on the machine for a caller who may use it there (Use for a person, Work for an agent).

import {
	type Admission,
	type AdmitSelf,
	allow,
	arr,
	bool,
	type Caller,
	type Ctx,
	defineFacet,
	deny,
	EpochMs,
	epochNow,
	epochPlus,
	eq,
	evolveTable,
	type FacetHost,
	forbidden,
	invalid,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	type Reference,
	SessionId,
	str,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import type { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { callerOfPrincipal, type ExecutionEnv, givesTo, placedFolder, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineKeep, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { placeReachNow } from "@earendil-works/pi-roam/v1/server/files";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { isPullRequestUrl } from "./commands.ts";
import { Known, type Read, Remembered, SessionPullRequest, Status } from "./contract.ts";
import { readPullRequest } from "./gh.ts";
import { pullRequestPlugin } from "./plugin.ts";
import { isOver } from "./status.ts";

/** A session's last change: its live row tells the pages to read again. Version 0.1 kept the one pull request here. */
export const KnownTable = pullRequestPlugin.table("known", {
	version: 1,
	columns: { session: SessionId, url: str(), seenAt: EpochMs },
	key: ["session"],
});

/** The pull requests a session opened or had on its branch. */
export const PullsTableV1 = pullRequestPlugin.table("pulls", {
	version: 1,
	columns: { session: SessionId, url: str(), addedAt: EpochMs },
	key: ["session", "url"],
	indexes: { by_time: ["session", "addedAt", "url"] },
});

/** Version 2: the status GitHub last told, "" before the first. */
const PullsTable = evolveTable(PullsTableV1, (t) => t.add("status", str({ default: "" })));

/** The conversations read back for pull requests they opened before the plugin was there. */
const SearchedTable = pullRequestPlugin.table("searched", {
	version: 1,
	columns: { session: SessionId, conversation: str() },
	key: ["session", "conversation"],
});

/** How many remembered ones a session shows, the last first: each is a call of `gh`. */
const MAX_PULLS = 10;

/** The memory. It checks no caller: `SessionPullRequest` does. */
export const Memory = pullRequestPlugin.local("memory", {
	version: 3,
	params: {},
	members: {
		known: queries(Known, { ofSession: obj({ session: SessionId }) }),
		pulls: queries(Remembered, { ofSession: obj({ session: SessionId }) }),
		/** The session's pull requests, the last remembered first, and whether `conversation` was searched. */
		of: method(obj({ session: SessionId, conversation: str() }), obj({ urls: arr(str()), searched: bool() })),
		remember: method(obj({ session: SessionId, urls: arr(str()) })),
		/** Keeps what GitHub told of the session's pull requests. */
		save: method(obj({ session: SessionId, told: arr(obj({ url: str(), status: Status })) })),
		searched: method(obj({ session: SessionId, conversation: str() })),
		/** Raises `seenAt`, so the pages showing the session read again. */
		touch: method(obj({ session: SessionId })),
		forget: method(obj({ session: SessionId })),
	},
});

export function serveMemory(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Memory, (_params, self) => {
		const known = self.table(KnownTable);
		const pulls = self.table(PullsTable);
		const searched = self.table(SearchedTable);
		const ofSession = ({ session }: { readonly session: SessionId }) =>
			query(PullsTable)
				.where((c) => eq(c.session, session))
				.orderBy((c) => c.addedAt, "desc");
		return {
			known: self.queries(
				known,
				{ map: ({ url, seenAt }) => ({ url, seenAt }) },
				{ ofSession: ({ session }) => query(KnownTable).where((c) => eq(c.session, session)) },
			),
			pulls: self.queries(
				pulls,
				{ map: ({ url, status }) => ({ url, ...(status === "" ? {} : { status: status as Status }) }) },
				{ ofSession },
			),
			of: ({ session, conversation }, ctx) =>
				self.tx(async (tx) => {
					const urls: string[] = [];
					for await (const { url } of tx.rows(pulls, ofSession({ session }))) urls.push(url);
					const last = await tx.get(known, { session });
					if (last !== undefined && !urls.includes(last.url)) urls.push(last.url);
					return { urls, searched: (await tx.get(searched, { session, conversation })) !== undefined };
				}, ctx),
			remember: ({ session, urls }, ctx) =>
				self.tx(async (tx) => {
					const now = epochNow();
					const last = await tx.get(known, { session });
					// The one version 0.1 kept is in `known` alone, whose row is about to change.
					const all = last === undefined ? [] : [{ url: last.url, addedAt: last.seenAt }];
					for (const [at, url] of urls.entries()) all.push({ url, addedAt: epochPlus(now, at) });
					for (const { url, addedAt } of all)
						if ((await tx.get(pulls, { session, url })) === undefined)
							tx.put(pulls, { session, url, addedAt, status: "" });
					const url = urls.at(-1);
					if (url !== undefined) tx.put(known, { session, url, seenAt: now });
					return null;
				}, ctx),
			save: ({ session, told }, ctx) =>
				self.tx(async (tx) => {
					for (const { url, status } of told) {
						const row = await tx.get(pulls, { session, url });
						if (row === undefined) tx.put(pulls, { session, url, addedAt: epochNow(), status });
						else if (row.status !== status) tx.update(pulls, { session, url }, { status });
					}
					return null;
				}, ctx),
			searched: ({ session, conversation }, ctx) =>
				self.tx(async (tx) => {
					tx.put(searched, { session, conversation });
					return null;
				}, ctx),
			touch: ({ session }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(known, { session })) !== undefined)
						tx.update(known, { session }, { seenAt: epochNow() });
					return null;
				}, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(known, (c) => eq(c.session, session));
					tx.deleteWhere(pulls, (c) => eq(c.session, session));
					tx.deleteWhere(searched, (c) => eq(c.session, session));
					return null;
				}, ctx),
		};
	});
}

/** The machine at `at` and its folder, for a caller who may run programs there. */
async function reached(
	things: Reference<typeof Things>,
	keep: MachineKeep,
	session: SessionId,
	caller: Caller,
	at: LocationInput,
	ctx: Ctx,
): Promise<{ readonly env: ExecutionEnv; readonly folder: string }> {
	const reach = await placeReachNow(things, { workspace: session, machine: at.machine }, caller, ctx);
	if (reach.kind === "none") throw forbidden(reach.denial.text, { message: reach.denial.message });
	if (reach.kind !== "use") throw forbidden("pull-request: running gh needs Use on the machine");
	const host = await reachMachine(things, keep, session, at.machine, ctx);
	if (host === undefined) throw invalid("args", `pull-request: machine ${at.machine} can't be reached`);
	const placed = await placedFolder(host.env, at.folder, ctx);
	if (!placed.ok) throw invalid("args", `pull-request: ${at.folder}: ${placed.error.message}`);
	return { env: host.env, folder: placed.value };
}

const NOT_HERE: Admission<never> = deny("pull-request: not present in this session");
const PRESENT: Admission<Record<string, never>> = allow({});

/** Anyone present in the session: the people who see it, and its own agents. */
function admitPresent(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const answers = givesTo(self, session, callerOfPrincipal(principal));
	return self.derive([answers], ([given]) => (Object.hasOwn(given, session) ? PRESENT : NOT_HERE));
}

/** When a session's pull requests were last asked for, by any page: many show the same list. */
const refreshedAt = new Map<SessionId, number>();
const REFRESH_MS = 60_000;

export default defineFacet((host, self) => {
	serveMemory(host);
	host.serve(
		SessionPullRequest,
		({ session }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const memory = self.get(Memory, {});
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			return {
				known: self.list("known", [[memory.known.ofSession, { session }]]).value,
				pulls: self.list("pulls", [[memory.pulls.ofSession, { session }]]).value,
				read: async ({ at, conversation, merged }, ctx): Promise<Read> => {
					const { env, folder } = await reached(things, keep.value, session, caller, at, ctx);
					const branch = await readPullRequest(env, folder, undefined, ctx);
					if (branch.kind === "unavailable") return branch;
					const { urls, searched } = await memory.of({ session, conversation }, ctx);
					const here = branch.kind === "found" ? branch.pull : undefined;
					const open = here !== undefined && !isOver(here) ? here.url : undefined;
					if (open !== undefined && !urls.includes(open)) await memory.remember({ session, urls: [open] }, ctx);
					// One that is over, on a branch name used again, counts only where the session has nothing else.
					const counts =
						here !== undefined && (open !== undefined || urls.length === 0 || urls.includes(here.url));
					const pulls = counts ? [here] : [];
					const others = urls.filter((url) => url !== here?.url).slice(0, MAX_PULLS);
					const due = others.filter((url) => !merged.includes(url));
					const unread = others.filter((url) => merged.includes(url));
					const reads = await Promise.all(due.map((url) => readPullRequest(env, folder, url, ctx)));
					const told = here !== undefined && (open !== undefined || urls.includes(here.url)) ? [here] : [];
					for (const [index, read] of reads.entries()) {
						if (read.kind === "found") {
							pulls.push(read.pull);
							// Under the address it is remembered by: a renamed repository answers with another.
							told.push({ ...read.pull, url: due[index]! });
						} else if (read.kind === "unavailable") unread.push(due[index]!);
					}
					await memory.save({ session, told: told.map(({ url, status }) => ({ url, status })) }, ctx);
					refreshedAt.set(session, Date.now());
					return { kind: "read", pulls, ...(open === undefined ? {} : { branch: open }), unread, searched };
				},
				refresh: async ({ at }, ctx) => {
					if (Date.now() - (refreshedAt.get(session) ?? 0) < REFRESH_MS) return null;
					const { env, folder } = await reached(things, keep.value, session, caller, at, ctx);
					refreshedAt.set(session, Date.now());
					const { items } = await memory.pulls.ofSession.page({ session }, MAX_PULLS, ctx);
					const due = items.filter(({ status }) => status === undefined || !isOver({ status }));
					const reads = await Promise.all(due.map(({ url }) => readPullRequest(env, folder, url, ctx)));
					const told = reads.flatMap((read, index) =>
						read.kind === "found" ? [{ url: due[index]!.url, status: read.pull.status }] : [],
					);
					await memory.save({ session, told }, ctx);
					return null;
				},
				noticed: async ({ urls, searched }, ctx) => {
					// The addresses are the caller's text and later arguments of `gh`: only whole GitHub ones are kept.
					const known = urls.filter(isPullRequestUrl);
					if (searched !== undefined) await memory.searched({ session, conversation: searched }, ctx);
					if (known.length > 0) await memory.remember({ session, urls: known }, ctx);
					else if (searched === undefined) await memory.touch({ session }, ctx);
					return null;
				},
			};
		},
		{ admit: admitPresent },
	);
	self.contribute(SessionRemoved, async (session, ctx) => {
		refreshedAt.delete(session);
		await (await ctx.get(Memory, {})).forget({ session }, ctx);
	});
});
