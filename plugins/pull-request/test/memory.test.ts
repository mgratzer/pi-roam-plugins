// The memory on a store file: what version 0.1 kept (one pull request per session, in `known`) is still there.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	epochNow,
	type Facet,
	type Host,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	SessionId,
	sqliteBackend,
	str,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { pullRequestPlugin } from "../plugin.ts";
import { KnownTable, Memory, PullsTableV1, serveMemory } from "../server.ts";

const session = ids.session("s1");
const url = (number: number) => `https://github.com/acme/notes/pull/${number}`;

/** Version 0.1's memory, as far as it wrote. */
const OldMemory = pullRequestPlugin.local("memory", {
	version: 1,
	params: {},
	members: { remember: method(obj({ session: SessionId, url: str() })) },
});
const old = defineFacet((host) => {
	host.serve(OldMemory, (_params, self) => {
		const known = self.table(KnownTable);
		return {
			remember: ({ session, url }, ctx) =>
				self.tx(async (tx) => {
					tx.put(known, { session, url, seenAt: epochNow() });
					return null;
				}, ctx),
		};
	});
});
/** Version 0.2's, whose pull requests had no status. */
const OldPulls = pullRequestPlugin.local("memory", {
	version: 2,
	params: {},
	members: { remember: method(obj({ session: SessionId, url: str() })) },
});
const old2 = defineFacet((host) => {
	host.serve(OldPulls, (_params, self) => {
		const pulls = self.table(PullsTableV1);
		return {
			remember: ({ session, url }, ctx) =>
				self.tx(async (tx) => {
					tx.put(pulls, { session, url, addedAt: epochNow() });
					return null;
				}, ctx),
		};
	});
});
const now = defineFacet((host) => serveMemory(host));

let folder: string;
beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "pull-request-memory-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

async function on(facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(join(folder, "store.db"))), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "pull-request", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

it("keeps the one version 0.1 remembered, also once more come", async () => {
	await on(old, async (host) => {
		await (await host.get(OldMemory, {}, context)).remember({ session, url: url(1) }, context);
	});
	await on(now, async (host) => {
		const memory = await host.get(Memory, {}, context);
		const of = () => memory.of({ session, conversation: "1" }, context);
		assert.deepEqual(await of(), { urls: [url(1)], searched: false });
		await memory.remember({ session, urls: [url(2), url(3)] }, context);
		assert.deepEqual(await of(), { urls: [url(3), url(2), url(1)], searched: false });
	});
});

it("remembers each once, which conversations were searched, and forgets a session whole", async () => {
	await on(now, async (host) => {
		const memory = await host.get(Memory, {}, context);
		await memory.remember({ session, urls: [url(1), url(2)] }, context);
		await memory.remember({ session, urls: [url(1)] }, context);
		await memory.searched({ session, conversation: "1" }, context);
		assert.deepEqual(await memory.of({ session, conversation: "1" }, context), {
			urls: [url(2), url(1)],
			searched: true,
		});
		assert.equal((await memory.of({ session, conversation: "2" }, context)).searched, false);
		await memory.forget({ session }, context);
		assert.deepEqual(await memory.of({ session, conversation: "1" }, context), { urls: [], searched: false });
	});
});

it("keeps those version 0.2 remembered, and takes their statuses", async () => {
	await on(old2, async (host) => {
		await (await host.get(OldPulls, {}, context)).remember({ session, url: url(1) }, context);
	});
	await on(now, async (host) => {
		const memory = await host.get(Memory, {}, context);
		const pulls = async () => (await memory.pulls.ofSession.page({ session }, 10, context)).items;
		assert.deepEqual(await pulls(), [{ url: url(1) }]);
		await memory.save({ session, told: [{ url: url(1), status: "merged" }] }, context);
		assert.deepEqual(await pulls(), [{ url: url(1), status: "merged" }]);
	});
});
