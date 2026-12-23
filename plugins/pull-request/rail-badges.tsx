// The pull requests on the sidebar's sessions: an icon in the colour of what matters most among them, and how many.
// Roam's row looks take one entry per kind and the coding app has the sessions', so there is no slot for this: a
// section of the sidebar that draws nothing itself watches for its session rows and draws into the end of each
// (`data-coding-row`, `data-coding-item-of`: look at them again after a Pi Roam update; without them no badge shows).

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./chip.module.css";
import { SessionPullRequest } from "./contract.ts";
import { messages } from "./messages.ts";
import { isOver, summaryOf } from "./status.ts";

/** Where the badges draw: a spot per row, with a key of its own (a session may have two rows). */
type Spots = ReadonlyMap<Element, { readonly session: SessionId; readonly key: string }>;

export function RailBadges() {
	const watcher = useRef<HTMLSpanElement>(null);
	const [spots, setSpots] = useState<Spots>(new Map());
	useLayoutEffect(() => {
		const rail = watcher.current?.closest("[data-coding-rail]");
		if (!rail) return;
		return watchRows(rail, setSpots);
	}, []);
	return (
		<>
			<span className={styles.watcher} ref={watcher} />
			{[...spots].map(([spot, { session, key }]) => createPortal(<Badge session={session} />, spot, key))}
		</>
	);
}

/** Tells `changed` the spots in `rail`'s session rows, those seen so far, until the answer is called. */
function watchRows(rail: Element, changed: (spots: Spots) => void): () => void {
	const spots = new Map<Element, { readonly session: SessionId; readonly key: string }>();
	let count = 0;
	const made = new WeakMap<Element, Element>();
	const seen = new IntersectionObserver((entries) => {
		let added = false;
		for (const { isIntersecting, target } of entries) {
			const end = target.nextElementSibling;
			const session = target.getAttribute("data-coding-row");
			if (!isIntersecting || end === null || session === null) continue;
			seen.unobserve(target);
			const spot = document.createElement("span");
			spot.style.display = "contents";
			end.prepend(spot);
			made.set(target, spot);
			count += 1;
			spots.set(spot, { session: session as SessionId, key: String(count) });
			added = true;
		}
		if (added) changed(new Map(spots));
	});
	let scheduled = 0;
	const scan = () => {
		scheduled = 0;
		let gone = false;
		for (const spot of spots.keys())
			if (!spot.isConnected) {
				spots.delete(spot);
				gone = true;
			}
		for (const link of rail.querySelectorAll("a[data-coding-row]")) {
			const place = link.closest("[data-coding-item-of]")?.getAttribute("data-coding-item-of") === "place";
			if (!place && made.get(link)?.isConnected !== true) seen.observe(link);
		}
		if (gone) changed(new Map(spots));
	};
	const changes = new MutationObserver(() => {
		scheduled ||= requestAnimationFrame(scan);
	});
	changes.observe(rail, { childList: true, subtree: true });
	scan();
	return () => {
		changes.disconnect();
		seen.disconnect();
		cancelAnimationFrame(scheduled);
		for (const spot of spots.keys()) spot.remove();
	};
}

const PULLS = ["pulls"] as const;

function Badge({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const hold = useHeld(SessionPullRequest, { session }, PULLS);
	if (hold.kind !== "ready") return null;
	const { rows } = hold.held.data.pulls;
	const statuses = rows.flatMap(({ status }) => (status === undefined ? [] : [status]));
	const status = summaryOf(statuses);
	const going = rows.some(({ status }) => status === undefined || !isOver({ status }));
	return (
		<>
			{going ? <Refresher session={session} /> : null}
			{status === undefined ? null : (
				<span
					aria-label={t("badge", statuses.length, t(status))}
					className={styles.badge}
					data-pull-request-badge={statuses.length}
					data-status={status}
					role="img"
				>
					<PullRequestIcon />
					{statuses.length > 1 ? <span>{statuses.length}</span> : null}
				</span>
			)}
		</>
	);
}

/** Two branches, one leading into the other: Roam's icons have none for a pull request. */
function PullRequestIcon() {
	return (
		<svg aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 16 16">
			<circle cx="4" cy="3.5" r="1.75" />
			<circle cx="4" cy="12.5" r="1.75" />
			<circle cx="12" cy="12.5" r="1.75" />
			<path
				d="M4 5.25v5.5M12 10.75V6.5a3 3 0 0 0-3-3H7.5M9.5 1.5l-2 2 2 2"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

const REFRESH_MS = 5 * 60_000;

/** Keeps a session's open pull requests fresh while its row shows and the page is visible; draws nothing. */
function Refresher({ session }: { readonly session: SessionId }) {
	const hold = useHeld(SessionPullRequest, { session }, PULLS);
	const object = hold.kind === "ready" ? hold.held.plain : undefined;
	const where = useConversationLocation(session, undefined);
	const at = where.kind === "ready" ? where.chosen : null;
	const action = useAction();
	const refresh = useEffectEvent(() => {
		if (object === undefined || at === null || document.visibilityState === "hidden") return;
		// A refusal (no Use of the machine) leaves what is known.
		void action.overlap((ctx) => object.refresh({ at }, ctx));
	});
	const ready = object !== undefined && at !== null;
	useEffect(() => {
		if (!ready) return;
		refresh();
		const timer = setInterval(refresh, REFRESH_MS);
		document.addEventListener("visibilitychange", refresh);
		return () => {
			clearInterval(timer);
			document.removeEventListener("visibilitychange", refresh);
		};
	}, [ready]);
	return null;
}
