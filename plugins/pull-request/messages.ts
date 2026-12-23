// The texts people read, in English and German.

import { pullRequestPlugin } from "./plugin.ts";

export const messages = pullRequestPlugin.messages({
	en: {
		merged: "Merged",
		closed: "Closed",
		failing: "Failing",
		conflicts: "Conflicts",
		changes: "Changes requested",
		running: "Checks running",
		draft: "Draft",
		review: "Waiting for review",
		approved: "Approved",
		open: "Open",
		name: (number: number, status: string) => `Pull request #${number}: ${status}`,
		badge: (count: number, status: string) =>
			count === 1 ? `Pull request: ${status}` : `${count} pull requests: ${status}`,
		more: (count: number) => (count === 1 ? "1 more pull request" : `${count} more pull requests`),
		all: "Pull requests",
		checksFailing: (count: number) => `${count} failing`,
		checksRunning: (count: number) => `${count} running`,
		checksPassed: (count: number) => `${count} passed`,
	},
	de: {
		merged: "Gemergt",
		closed: "Geschlossen",
		failing: "Fehlgeschlagen",
		conflicts: "Konflikte",
		changes: "Änderungen angefordert",
		running: "Checks laufen",
		draft: "Entwurf",
		review: "Wartet auf Review",
		approved: "Genehmigt",
		open: "Offen",
		name: (number: number, status: string) => `Pull-Request #${number}: ${status}`,
		badge: (count: number, status: string) =>
			count === 1 ? `Pull-Request: ${status}` : `${count} Pull-Requests: ${status}`,
		more: (count: number) => (count === 1 ? "1 weiterer Pull-Request" : `${count} weitere Pull-Requests`),
		all: "Pull-Requests",
		checksFailing: (count: number) => `${count} fehlgeschlagen`,
		checksRunning: (count: number) => `${count} laufen`,
		checksPassed: (count: number) => `${count} bestanden`,
	},
});
