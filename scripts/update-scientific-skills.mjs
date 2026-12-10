// Regenerates metadata/scientific-skills.json and its license notice from one
// pinned commit of K-Dense-AI/scientific-agent-skills.
// Usage: node scripts/update-scientific-skills.mjs [<40-char commit sha>]
// Without a sha it re-derives the catalog from the commit already pinned there.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import YAML from "yaml";

import { fetchPinnedSparseCheckout, getScientificSkillsCatalogPath } from "../metadata/scientific-skills.mjs";

const appRoot = resolve(import.meta.dirname, "..");
const catalogPath = getScientificSkillsCatalogPath(appRoot);
const licensePath = resolve(appRoot, "metadata", "scientific-skills.LICENSE.md");
const repository = "https://github.com/K-Dense-AI/scientific-agent-skills";

// Only skills whose declared license lets their name and description ship in
// MIT-licensed Feynman are routed. Every license string upstream uses must be
// listed here, so a new one fails the update until someone classifies it.
const PERMISSIVE_LICENSES = new Map([
	["MIT", "MIT"],
	["MIT license", "MIT"],
	["MIT License", "MIT"],
	["This skill is provided under the MIT License. IDC data itself has individual licensing (mostly CC-BY, some CC-NC) that must be respected when using the data.", "MIT"],
	["https://github.com/pola-rs/polars/blob/main/LICENSE", "MIT"],
	["BSD-3-Clause", "BSD-3-Clause"],
	["BSD-3-Clause license", "BSD-3-Clause"],
	["3-clause BSD license", "BSD-3-Clause"],
	["3 clause BSD license", "BSD-3-Clause"],
	["https://github.com/sympy/sympy/blob/master/LICENSE", "BSD-3-Clause"],
	["BSD-2-Clause license", "BSD-2-Clause"],
	["BSD license", "BSD"],
	["Apache-2.0", "Apache-2.0"],
	["Apache-2.0 license", "Apache-2.0"],
	["Apache License, Version 2.0", "Apache-2.0"],
	["CC-BY-4.0", "CC-BY-4.0"],
	["https://creativecommons.org/licenses/by/4.0/", "CC-BY-4.0"],
	["https://github.com/matplotlib/matplotlib/tree/main/LICENSE", "Matplotlib License (PSF-based)"],
	["Biopython License Agreement", "Biopython License Agreement"],
]);
const RESTRICTED_LICENSES = new Map([
	["CC BY-NC-SA 4.0", "noncommercial license"],
	["PolyForm-Noncommercial-1.0.0", "noncommercial license"],
	["Proprietary (API key required)", "proprietary license"],
	["GPLv3 license", "copyleft license"],
	["GPL-2.0 license", "copyleft license"],
	["GPL-3.0-or-later", "copyleft license"],
	["Unknown", "license declared unknown"],
]);
// Feature scope (AGENTS.md): funding, sales, admin, and harness workflows are
// adjacent lanes, and Feynman's own discovery tools (alphaXiv, web search,
// PubMed/OpenAlex/Semantic Scholar/arXiv) own literature and web search, so
// these skills are never injected automatically.
const NOT_ROUTED = new Map([
	["research-grants", "out of scope: funding and proposal workflow"],
	["market-research-reports", "out of scope: market sizing and sales research"],
	["fictiv", "out of scope: manufacturing quotes and checkout"],
	["iso-standards-readiness", "out of scope: certification and compliance administration"],
	["treatment-plans", "out of scope: clinical care documentation"],
	["autoskill", "out of scope: mines screen-recording history"],
	["generate-image", "out of scope: general image generation"],
	["pi-agent", "out of scope: configures the Pi harness that Feynman manages"],
	...["bgpt-paper-search", "exa-search", "paper-lookup", "paperclip", "paperzilla", "parallel-web", "research-lookup"].map((name) => [
		name,
		"duplicates Feynman's built-in literature and web search",
	]),
]);

function git(args, cwd) {
	const result = spawnSync("git", args, { cwd, encoding: "utf8" });
	if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
	return result.stdout.trim();
}

function oneLine(text) {
	return String(text).replace(/\s+/g, " ").trim();
}

function readSkill(skillsDir, dir) {
	const raw = readFileSync(join(skillsDir, dir, "SKILL.md"), "utf8").replace(/^\uFEFF/, "");
	const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
	if (!match) throw new Error(`skills/${dir}/SKILL.md has no frontmatter`);
	const frontmatter = YAML.parse(match[1]);
	if (frontmatter.name !== dir) throw new Error(`skills/${dir}/SKILL.md declares name ${JSON.stringify(frontmatter.name)}`);
	const title = /^#\s+(.+)$/m.exec(match[2])?.[1];
	const keywords = frontmatter.metadata?.["trigger-keywords"];
	return {
		name: dir,
		description: oneLine(frontmatter.description ?? ""),
		title: title ? oneLine(title) : undefined,
		keywords: Array.isArray(keywords) ? keywords.map(oneLine) : typeof keywords === "string" ? keywords.split(",").map(oneLine).filter(Boolean) : undefined,
		license: frontmatter.license === undefined ? undefined : oneLine(frontmatter.license),
		author: frontmatter.metadata?.["skill-author"] ? oneLine(frontmatter.metadata["skill-author"]) : undefined,
	};
}

const existing = JSON.parse(readFileSync(catalogPath, "utf8"));
const commit = process.argv[2] ?? existing.source.commit;
const workDir = mkdtempSync(join(tmpdir(), "feynman-scientific-skills-"));
try {
	await fetchPinnedSparseCheckout({ repository, commit, patterns: ["/LICENSE.md", "/skills/"], targetDir: workDir });
	const committedAt = git(["show", "-s", "--format=%cI", "FETCH_HEAD"], workDir);
	const upstreamLicense = readFileSync(join(workDir, "LICENSE.md"), "utf8");
	const copyright = upstreamLicense.split("\n").find((line) => line.startsWith("Copyright"))?.trim();
	if (!/^MIT License/.test(upstreamLicense) || !copyright) throw new Error("Upstream LICENSE.md is no longer the MIT license; review before updating.");

	const skillsDir = join(workDir, "skills");
	const skills = [];
	const excluded = [];
	for (const dir of readdirSync(skillsDir).sort()) {
		const skill = readSkill(skillsDir, dir);
		const spdx = skill.license === undefined ? "MIT" : PERMISSIVE_LICENSES.get(skill.license);
		const restricted = skill.license === undefined ? undefined : RESTRICTED_LICENSES.get(skill.license);
		if (spdx === undefined && restricted === undefined) throw new Error(`Unclassified license for ${dir}: ${JSON.stringify(skill.license)}`);
		if (restricted) {
			excluded.push({ name: dir, reason: restricted, license: skill.license });
			continue;
		}
		if (NOT_ROUTED.has(dir)) {
			excluded.push({ name: dir, reason: NOT_ROUTED.get(dir) });
			continue;
		}
		if (!skill.description) throw new Error(`skills/${dir}/SKILL.md has no description`);
		skills.push({
			name: dir,
			...(skill.title ? { title: skill.title } : {}),
			description: skill.description,
			...(skill.keywords?.length ? { keywords: skill.keywords } : {}),
			license: skill.license === undefined ? "MIT (repository license)" : spdx,
			...(skill.author ? { author: skill.author } : {}),
		});
	}

	const catalog = {
		source: {
			name: "K-Dense scientific agent skills",
			repository,
			commit,
			committedAt,
			license: "MIT",
			copyright,
			licenseFile: "metadata/scientific-skills.LICENSE.md",
		},
		skills,
		excluded,
	};
	// One skill per line keeps catalog diffs reviewable when the pin moves.
	const lines = [
		"{",
		`"source": ${JSON.stringify(catalog.source)},`,
		'"skills": [',
		skills.map((skill) => JSON.stringify(skill)).join(",\n"),
		"],",
		'"excluded": [',
		excluded.map((entry) => JSON.stringify(entry)).join(",\n"),
		"]",
		"}",
	];
	writeFileSync(catalogPath, `${lines.join("\n")}\n`);
	writeFileSync(
		licensePath,
		[
			"# K-Dense scientific agent skills license",
			"",
			`Feynman's scientific skills catalog (\`metadata/scientific-skills.json\`: skill names, titles, and descriptions) is derived from [K-Dense-AI/scientific-agent-skills](${repository}) at commit \`${commit}\`. \`feynman skills sync\` downloads the skill directories themselves from that commit. Both are covered by the upstream license below. Each catalog entry also records the skill's own declared license and author.`,
			"",
			"```text",
			upstreamLicense.trim(),
			"```",
			"",
		].join("\n"),
	);
	console.log(`[feynman] scientific skills catalog: ${skills.length} routable, ${excluded.length} excluded, commit ${commit}`);
} finally {
	rmSync(workDir, { recursive: true, force: true });
}
