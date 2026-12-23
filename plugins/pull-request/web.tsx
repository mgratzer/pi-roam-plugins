// The plugin on the page: the indicator in every session's composer footer, the badges on the
// sidebar's sessions, and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { PullRequestIndicator } from "./chip.tsx";
import { messages } from "./messages.ts";
import { pullRequestPlugin } from "./plugin.ts";
import { RailBadges } from "./rail-badges.tsx";

export default defineFacet((_host, self) => {
	composerPart(self, {
		slot: "footer",
		part: pullRequestPlugin.id("indicator"),
		component: PullRequestIndicator,
	});
	self.contribute(CodingRailSections, [
		{ slot: "body", part: pullRequestPlugin.id("badges"), order: 99, component: RailBadges },
	]);
	self.contribute(Translations, messages.translations);
});
