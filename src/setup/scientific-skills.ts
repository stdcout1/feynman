import { resolve } from "node:path";

import {
	readScientificSkillsCatalog,
	readScientificSkillsConfig,
	readScientificSkillsInstall,
	removeScientificSkills,
	setScientificSkillsEnabled,
	syncScientificSkills,
} from "../../metadata/scientific-skills.mjs";
import { printInfo, printSuccess } from "../ui/terminal.js";

export type ScientificSkillsPaths = { appRoot: string; agentDir: string };

const settingsPathFor = (agentDir: string) => resolve(agentDir, "settings.json");

export function getScientificSkillsStatus(paths: ScientificSkillsPaths, env: NodeJS.ProcessEnv = process.env) {
	const catalog = readScientificSkillsCatalog(paths.appRoot);
	const install = readScientificSkillsInstall(paths.agentDir, catalog, env);
	const config = readScientificSkillsConfig(settingsPathFor(paths.agentDir), env);
	return { catalog, install, config };
}

export function formatScientificSkillsStatus(paths: ScientificSkillsPaths, env: NodeJS.ProcessEnv = process.env): string {
	const { catalog, install, config } = getScientificSkillsStatus(paths, env);
	const commit = catalog.source.commit.slice(0, 7);
	const state = config.enabled ? "on" : `off (${config.disabledBy === "env" ? "FEYNMAN_SCIENTIFIC_SKILLS" : "settings"})`;
	if (!install.installed) return `${state}, not downloaded (run \`feynman skills sync\` for ${catalog.skills.length} K-Dense skills at ${commit})`;
	return `${state}, ${install.skillCount} K-Dense skills at ${commit}${install.bundled ? " (bundled with this install)" : ""}`;
}

export async function downloadScientificSkills(paths: ScientificSkillsPaths, env: NodeJS.ProcessEnv = process.env): Promise<string> {
	const catalog = readScientificSkillsCatalog(paths.appRoot);
	const result = await syncScientificSkills({ agentDir: paths.agentDir, catalog, env });
	const commit = catalog.source.commit.slice(0, 7);
	if (result.bundled) return `Scientific skills come with this install: ${result.skillCount} K-Dense skills at ${commit} in ${result.dir}. Nothing to download.`;
	return result.alreadyInstalled
		? `Scientific skills already downloaded: ${result.skillCount} K-Dense skills at ${commit}.`
		: `Downloaded ${result.skillCount} K-Dense scientific skills at ${commit} to ${result.dir}.`;
}

export async function handleSkillsCommand(sub: string | undefined, paths: ScientificSkillsPaths, env: NodeJS.ProcessEnv = process.env): Promise<void> {
	if (!sub || sub === "status") {
		const { catalog, install, config } = getScientificSkillsStatus(paths, env);
		printInfo(`Scientific skills: ${formatScientificSkillsStatus(paths, env)}`);
		printInfo(`Source: ${catalog.source.repository} at ${catalog.source.commit} (${catalog.source.license}, ${catalog.source.copyright})`);
		printInfo(`Routable: ${catalog.skills.length}; excluded by license or scope: ${catalog.excluded.length}`);
		printInfo(`Limits: up to ${config.maxSkills} skills per task, minimum score ${config.minScore}`);
		if (install.installed) printInfo(`Location: ${install.dir}`);
		return;
	}
	if (sub === "sync" || sub === "install") return printSuccess(await downloadScientificSkills(paths, env));
	if (sub === "remove") {
		// Only the agent-dir download is removed; a bundled copy is read-only.
		const removed = removeScientificSkills(paths.agentDir);
		const { install } = getScientificSkillsStatus(paths, env);
		if (install.bundled) {
			return printInfo(`${removed ? "Removed the downloaded scientific skills. " : ""}The copy in ${install.dir} comes with this install and stays; turn injection off with \`feynman skills off\`.`);
		}
		return printInfo(removed ? "Removed the downloaded scientific skills." : "No scientific skills were downloaded.");
	}
	if (sub === "on" || sub === "off") {
		setScientificSkillsEnabled(settingsPathFor(paths.agentDir), sub === "on");
		return printInfo(`Scientific skill injection turned ${sub}.`);
	}
	throw new Error(`Unknown skills command: ${sub}\nUse: feynman skills status, sync, remove, on, or off.`);
}
