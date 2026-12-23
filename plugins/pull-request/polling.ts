// When the page asks again: at once when `asked` changes, then after a pause that fits the last answer, and only while
// the page is visible (coming back asks at once when an answer is due).

import { type Context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import type { PullRequest, Read } from "./contract.ts";
import { isOver, ordered } from "./status.ts";

const SECOND = 1000;

/** How long an answer stands (`undefined`: the read was refused or failed); `pulls`: what shows after it. */
export function pauseAfter(read: Read | undefined, pulls: readonly PullRequest[]): number {
	if (read === undefined || read.kind === "unavailable") return 300 * SECOND;
	if (pulls.length > 0 && pulls.every(isOver)) return 300 * SECOND;
	return (pulls.some((pull) => !isOver(pull) && pull.checks.running > 0) ? 20 : 60) * SECOND;
}

/** What shows after `read`: its pull requests, and what `before` had of those it didn't read. */
export function shownAfter(read: Read | undefined, before: readonly PullRequest[]): readonly PullRequest[] {
	if (read?.kind !== "read") return before;
	const kept = before.filter(({ url }) => read.unread.includes(url) && !read.pulls.some((pull) => pull.url === url));
	return ordered([...read.pulls, ...kept], read.branch);
}

/** The pull requests `read` last found, in order; `read` gets those showing. */
export function usePolled(
	read: ((shown: readonly PullRequest[], ctx: Context) => Promise<Read>) | undefined,
	asked: string,
): readonly PullRequest[] {
	const action = useAction();
	const [pulls, setPulls] = useState<readonly PullRequest[]>([]);
	const ask = useEffectEvent(async (signal: AbortSignal): Promise<Read | undefined> => {
		if (read === undefined) return undefined;
		const result = await action.overlap((ctx) => read(pulls, withAbortSignal(signal, ctx)));
		return result.kind === "done" ? result.value : undefined;
	});
	const after = useEffectEvent((answer: Read | undefined) => shownAfter(answer, pulls));
	const ready = read !== undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `asked` changing is what asks at once.
	useEffect(() => {
		if (!ready) return;
		const stop = new AbortController();
		let timer: ReturnType<typeof setTimeout> | undefined;
		let asking = false;
		let due = 0;
		const next = async () => {
			if (asking || stop.signal.aborted || document.visibilityState === "hidden") return;
			clearTimeout(timer);
			const wait = due - Date.now();
			if (wait > 0) {
				timer = setTimeout(next, wait);
				return;
			}
			asking = true;
			const answer = await ask(stop.signal);
			asking = false;
			if (stop.signal.aborted) return;
			const shown = after(answer);
			setPulls(shown);
			const pause = pauseAfter(answer, shown);
			due = Date.now() + pause;
			timer = setTimeout(next, pause);
		};
		void next();
		document.addEventListener("visibilitychange", next);
		return () => {
			stop.abort();
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", next);
		};
	}, [ready, asked]);
	return pulls;
}
