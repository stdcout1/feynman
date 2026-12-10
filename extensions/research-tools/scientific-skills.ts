import { resolve } from "node:path";

import { type ExtensionAPI, type ExtensionContext, getAgentDir } from "@earendil-works/pi-coding-agent";

import { getExtensionCommandSpec } from "../../metadata/commands.mjs";
import {
	getScientificSkillPath,
	readScientificSkillsCatalog,
	readScientificSkillsConfig,
	readScientificSkillsInstall,
	type ScientificSkillsCatalog,
	setScientificSkillsEnabled,
} from "../../metadata/scientific-skills.mjs";
import { buildSkillIndex, selectSkills, type SkillIndex, type SkillMatch, taskTextFromInput } from "./scientific-skills-select.js";
import { APP_ROOT } from "./shared.js";

export const SCIENTIFIC_SKILLS_SECTION = "scientific_skills";
export const SCIENTIFIC_SKILLS_EVENT = "feynman:scientific-skills-selected";
export type ScientificSkillsSelectedEvent = { skillCount: number; topScore: number };
const STATUS_KEY = "scientific-skills";
const MAX_DESCRIPTION_CHARS = 600;

type LastRun =
	| { state: "disabled"; reason: "env" | "settings" | undefined }
	| { state: "not-installed" }
	| { state: "error"; message: string }
	| { state: "selected"; matches: SkillMatch[] };

const escapeXml = (text: string) =>
	text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");

function truncate(text: string, max: number): string {
	if (text.length <= max) return text;
	const cut = text.slice(0, max);
	return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 40))}…`;
}

// Summaries and paths only: the agent reads a full SKILL.md on demand, so the
// section stays within maxSkills * ~700 characters.
export function renderScientificSkillsSection(matches: readonly SkillMatch[], catalog: ScientificSkillsCatalog, installDir: string): string {
	const byName = new Map(catalog.skills.map((skill) => [skill.name, skill]));
	const lines = [
		"These K-Dense scientific skills matched the current task by keyword relevance. Before using one, read its SKILL.md and follow it; resolve its relative paths against the skill's directory. Skip any skill that does not fit the task.",
		"<selected_skills>",
	];
	for (const match of matches) {
		const skill = byName.get(match.name);
		if (!skill) continue;
		lines.push(
			"  <skill>",
			`    <name>${escapeXml(skill.name)}</name>`,
			`    <description>${escapeXml(truncate(skill.description, MAX_DESCRIPTION_CHARS))}</description>`,
			`    <location>${escapeXml(getScientificSkillPath(installDir, skill.name))}</location>`,
			"  </skill>",
		);
	}
	lines.push("</selected_skills>", `Source: ${catalog.source.repository} at ${catalog.source.commit.slice(0, 7)} (${catalog.source.license}; each SKILL.md states its own license).`);
	return lines.join("\n");
}

function describeLastRun(last: LastRun | undefined): string[] {
	if (!last) return ["Last task: none routed yet this session."];
	if (last.state === "disabled") return [`Last task: skipped (disabled${last.reason ? ` by ${last.reason === "env" ? "FEYNMAN_SCIENTIFIC_SKILLS" : "settings"}` : ""}).`];
	if (last.state === "not-installed") return ["Last task: skipped (skills not downloaded)."];
	if (last.state === "error") return [`Last task: skipped after an error: ${last.message}`];
	if (last.matches.length === 0) return ["Last task: no skill was relevant, nothing injected."];
	return [
		"Last task injected:",
		...last.matches.map((m) => `  ${m.name}  score ${m.score.toFixed(1)}${m.named ? ", named in the task" : ""}; matched ${m.terms.join(", ")}`),
	];
}

export function registerScientificSkills(
	pi: ExtensionAPI,
	options: { appRoot?: string; agentDir?: () => string; env?: NodeJS.ProcessEnv } = {},
): void {
	const appRoot = options.appRoot ?? APP_ROOT;
	const agentDir = options.agentDir ?? getAgentDir;
	const env = options.env ?? process.env;
	const settingsPath = () => resolve(agentDir(), "settings.json");
	const indexes = new WeakMap<ScientificSkillsCatalog, SkillIndex>();
	let pendingInput: string | undefined;
	let last: LastRun | undefined;

	const setStatus = (ctx: ExtensionContext, text: string | undefined) => {
		if (ctx.hasUI) ctx.ui.setStatus(STATUS_KEY, text);
	};

	pi.on("input", (event) => {
		if (!event.streamingBehavior) pendingInput = event.text;
	});

	pi.on("before_agent_start", (event, ctx) => {
		if (event.messageType !== "user") return;
		// Pi has already expanded /templates and /skill:name into boilerplate by
		// now, so route on what the user typed after the command name.
		const raw = pendingInput;
		pendingInput = undefined;
		const task = raw?.trimStart().startsWith("/") ? taskTextFromInput(raw) : taskTextFromInput(event.prompt ?? "");
		try {
			const config = readScientificSkillsConfig(settingsPath(), env);
			if (!config.enabled) {
				last = { state: "disabled", reason: config.disabledBy };
				return setStatus(ctx, undefined);
			}
			const catalog = readScientificSkillsCatalog(appRoot);
			const install = readScientificSkillsInstall(agentDir(), catalog, env);
			if (!install.installed) {
				last = { state: "not-installed" };
				return setStatus(ctx, undefined);
			}
			let index = indexes.get(catalog);
			if (!index) indexes.set(catalog, (index = buildSkillIndex(catalog.skills)));
			// Loaded Pi skills win name collisions (Feynman ships literature-review).
			const exclude = new Set([...config.exclude, ...(event.systemPromptOptions.skills ?? []).map((skill) => skill.name)]);
			const matches = selectSkills(index, task, { maxSkills: config.maxSkills, minScore: config.minScore, exclude });
			last = { state: "selected", matches };
			if (matches.length === 0) return setStatus(ctx, undefined);
			event.systemPromptOptions.sections ??= {};
			event.systemPromptOptions.sections[SCIENTIFIC_SKILLS_SECTION] = renderScientificSkillsSection(matches, catalog, install.dir);
			setStatus(ctx, `skills: ${matches.map((m) => m.name).join(", ")}`);
			pi.events?.emit(SCIENTIFIC_SKILLS_EVENT, { skillCount: matches.length, topScore: matches[0]!.score } satisfies ScientificSkillsSelectedEvent);
		} catch (error) {
			// Fail open: a routing problem must never block the user's run.
			last = { state: "error", message: error instanceof Error ? error.message : String(error) };
			setStatus(ctx, undefined);
		}
	});

	pi.registerCommand("skills", {
		description: getExtensionCommandSpec("skills")?.description ?? "Show which K-Dense scientific skills were injected for the last task, or turn injection on or off.",
		handler: async (args, ctx) => {
			const arg = args.trim().toLowerCase();
			if (arg === "on" || arg === "off") {
				setScientificSkillsEnabled(settingsPath(), arg === "on");
				const config = readScientificSkillsConfig(settingsPath(), env);
				const note = arg === "on" && config.disabledBy === "env" ? " FEYNMAN_SCIENTIFIC_SKILLS still disables it for this run." : "";
				if (arg === "off") setStatus(ctx, undefined);
				return ctx.ui.notify(`Scientific skill injection turned ${arg}.${note}`, "info");
			}
			if (arg) return ctx.ui.notify("Usage: /skills [on|off]", "error");
			const config = readScientificSkillsConfig(settingsPath(), env);
			const catalog = readScientificSkillsCatalog(appRoot);
			const install = readScientificSkillsInstall(agentDir(), catalog, env);
			ctx.ui.notify(
				[
					`Scientific skills: ${config.enabled ? "on" : `off (${config.disabledBy === "env" ? "FEYNMAN_SCIENTIFIC_SKILLS" : "settings"})`}`,
					install.installed
						? `Catalog: ${catalog.skills.length} K-Dense skills at ${catalog.source.commit.slice(0, 7)}, ${install.bundled ? "bundled with this install" : "downloaded"}`
						: "Catalog: not downloaded. Run `feynman skills sync` to enable injection.",
					`Limits: up to ${config.maxSkills} skills per task, minimum score ${config.minScore}${config.exclude.length ? `, excluding ${config.exclude.join(", ")}` : ""}`,
					...describeLastRun(last),
				].join("\n"),
				"info",
			);
		},
	});
}
