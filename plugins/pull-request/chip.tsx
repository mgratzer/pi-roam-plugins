// The indicator in the row under the message box: the pull request's number and its status, a link to it on GitHub,
// and with several of them how many more there are, a press listing all.
// Nothing without a pull request, or before a session exists.

import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	CallSplitIcon,
	CheckIcon,
	CloseIcon,
	EditIcon,
	ErrorIcon,
	HistoryIcon,
	Popover,
	TaskAltIcon,
	useHeld,
	useMessages,
	usePopup,
	VisibilityIcon,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useEffect, useRef, useState } from "react";
import styles from "./chip.module.css";
import { type PullRequest, type Read, SessionPullRequest, type Status } from "./contract.ts";
import { findOpened } from "./history.ts";
import { messages } from "./messages.ts";
import { usePolled } from "./polling.ts";
import { worstOf } from "./status.ts";

const ICONS: Readonly<Record<Status, ComponentType>> = {
	merged: TaskAltIcon,
	closed: CloseIcon,
	failing: ErrorIcon,
	conflicts: WarningIcon,
	changes: EditIcon,
	running: HistoryIcon,
	draft: EditIcon,
	review: VisibilityIcon,
	approved: CheckIcon,
	open: CallSplitIcon,
};

export function PullRequestIndicator({ where }: ComposerButtonProps) {
	if (where.session === undefined) return null;
	return <InSession conversation={where.conversation} session={where.session} />;
}

function InSession({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
}) {
	const where = useConversationLocation(session, conversation);
	if (where.kind !== "ready" || where.chosen === null) return null;
	const { machine, folder } = where.chosen;
	return <At at={where.chosen} conversation={where.key} key={`${machine}\n${folder}`} session={session} />;
}

const KNOWN = ["known"] as const;
const NOTHING = [] as const;

export function At({
	session,
	conversation,
	at,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly at: Location;
}) {
	const hold = useHeld(SessionPullRequest, { session }, KNOWN);
	const turns = useTurnEnds(session, conversation);
	const object = hold.kind === "ready" ? hold.held.plain : undefined;
	const seenAt = hold.kind === "ready" ? (hold.held.data.known.rows[0]?.seenAt ?? 0) : 0;
	const feed = useHeld(AgentConversation, { session, conversation }, NOTHING);
	const reader = feed.kind === "ready" ? feed.held.can.read : undefined;
	const read = async (shown: readonly PullRequest[], ctx: Context): Promise<Read> => {
		const merged = shown.filter(({ status }) => status === "merged").map(({ url }) => url);
		const ask = () => object!.read({ at, conversation, merged }, ctx);
		const answer = await ask();
		if (answer.kind !== "read" || answer.searched || reader === undefined) return answer;
		// Once per conversation: what it opened before the plugin was there.
		const urls = await findOpened(reader, ctx);
		await object!.noticed({ urls: urls.slice(-100), searched: conversation }, ctx);
		return urls.length === 0 ? answer : ask();
	};
	const ready = object !== undefined && feed.kind !== "loading";
	const [current, ...others] = usePolled(ready ? read : undefined, `${turns} ${seenAt}`);
	if (current === undefined) return null;
	return (
		<span className={others.length > 0 ? `${styles.row} ${styles.joined}` : styles.row}>
			<Chip pull={current} />
			{others.length > 0 ? <Others current={current} others={others} /> : null}
		</span>
	);
}

function StatusIcon({ status }: { readonly status: Status }) {
	const Icon = ICONS[status];
	return (
		<span aria-hidden="true" className={styles.icon}>
			<Icon />
		</span>
	);
}

/** What a pointer resting on a pull request reads: its title and its checks. */
function useDetail({ title, checks }: PullRequest): string {
	const { t } = useMessages(messages);
	return [
		title,
		checks.failing > 0 ? t("checksFailing", checks.failing) : "",
		checks.running > 0 ? t("checksRunning", checks.running) : "",
		checks.passed > 0 ? t("checksPassed", checks.passed) : "",
	]
		.filter(Boolean)
		.join(" · ");
}

function Chip({ pull }: { readonly pull: PullRequest }) {
	const { t } = useMessages(messages);
	const { number, url, status } = pull;
	return (
		<a
			aria-label={t("name", number, t(status))}
			className={styles.chip}
			data-pull-request={status}
			data-status={status}
			href={url}
			rel="noopener noreferrer"
			target="_blank"
			title={useDetail(pull)}
		>
			<StatusIcon status={status} />
			<span>#{number}</span>
			<span className={styles.status}>{t(status)}</span>
		</a>
	);
}

/** `+2`, in the colour of the worst of the others when one needs someone; it opens the list of all. */
function Others({ current, others }: { readonly current: PullRequest; readonly others: readonly PullRequest[] }) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const all = [current, ...others];
	const severalRepositories = new Set(all.map(({ url }) => repositoryOf(url))).size > 1;
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				aria-label={t("more", others.length)}
				className={`${styles.chip} ${styles.more}`}
				data-pull-requests-more={others.length}
				data-status={worstOf(others)}
			>
				+{others.length}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="start" side="top" sideOffset={4}>
					<Popover.Popup>
						<Popover.Title>{t("all")}</Popover.Title>
						<ul className={styles.list}>
							{all.map((pull) => (
								<li key={pull.url}>
									<Row pull={pull} repository={severalRepositories ? repositoryOf(pull.url) : ""} />
								</li>
							))}
						</ul>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** `notes` of `https://github.com/acme/notes/pull/7`. */
function repositoryOf(url: string): string {
	return url.split("/").at(-3) ?? "";
}

function Row({ pull, repository }: { readonly pull: PullRequest; readonly repository: string }) {
	const { t } = useMessages(messages);
	const { number, title, url, status } = pull;
	return (
		<a
			className={styles.item}
			data-pull-request-row={number}
			data-status={status}
			href={url}
			rel="noopener noreferrer"
			target="_blank"
			title={useDetail(pull)}
		>
			<StatusIcon status={status} />
			<span className={styles.number}>
				{repository}#{number}
			</span>
			<span className={styles.title}>{title}</span>
			<span className={styles.state}>{t(status)}</span>
		</a>
	);
}

const CONVERSATIONS = ["conversations"] as const;

/** How many of the conversation's turns ended since the caller mounted: each may have pushed or opened something. */
function useTurnEnds(session: SessionId, conversation: ConversationKey): number {
	const agent = useSessionAgent(session, CONVERSATIONS);
	const rows = agent.kind === "ready" ? agent.held.data.conversations.rows : undefined;
	const busy = rows?.find((row) => row.conversation === conversation)?.run.kind === "busy";
	const [ends, setEnds] = useState(0);
	const was = useRef(busy);
	useEffect(() => {
		if (was.current && !busy) setEnds((count) => count + 1);
		was.current = busy;
	}, [busy]);
	return ends;
}
