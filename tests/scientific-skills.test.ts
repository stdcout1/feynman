import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import type { BeforeAgentStartEvent, ExtensionAPI } from "@earendil-works/pi-coding-agent";

import {
	getScientificSkillPath,
	getScientificSkillsInstallDir,
	readScientificSkillsCatalog,
	readScientificSkillsConfig,
	readScientificSkillsInstall,
	removeScientificSkills,
	SCIENTIFIC_SKILLS_DEFAULTS,
	setScientificSkillsEnabled,
	syncScientificSkills,
	type PinnedSparseCheckoutOptions,
} from "../metadata/scientific-skills.mjs";
import {
	registerScientificSkills,
	renderScientificSkillsSection,
	SCIENTIFIC_SKILLS_EVENT,
	SCIENTIFIC_SKILLS_SECTION,
} from "../extensions/research-tools/scientific-skills.js";
import { buildSkillIndex, selectSkills, taskTextFromInput } from "../extensions/research-tools/scientific-skills-select.js";
import { registerResearchTelemetry, type ResearchTelemetryClient } from "../extensions/research-tools/telemetry.js";
import { downloadScientificSkills, formatScientificSkillsStatus, handleSkillsCommand } from "../src/setup/scientific-skills.js";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const catalog = readScientificSkillsCatalog(appRoot);
const index = buildSkillIndex(catalog.skills);
const defaults = { maxSkills: SCIENTIFIC_SKILLS_DEFAULTS.maxSkills, minScore: SCIENTIFIC_SKILLS_DEFAULTS.minScore };
const select = (task: string, exclude: string[] = []) => selectSkills(index, task, { ...defaults, exclude: new Set(exclude) }).map((m) => m.name);

test("catalog is pinned to one upstream commit with attribution and license policy intact", () => {
	assert.match(catalog.source.commit, /^[0-9a-f]{40}$/);
	assert.equal(catalog.source.repository, "https://github.com/K-Dense-AI/scientific-agent-skills");
	assert.equal(catalog.source.license, "MIT");
	assert.equal(catalog.source.copyright, "Copyright (c) 2025 K-Dense Inc.");
	const notice = readFileSync(resolve(appRoot, catalog.source.licenseFile), "utf8");
	assert.ok(notice.includes(catalog.source.commit));
	assert.ok(notice.includes("Copyright (c) 2025 K-Dense Inc."));
	assert.ok(notice.includes("Permission is hereby granted, free of charge"));

	const names = catalog.skills.map((skill) => skill.name);
	assert.equal(new Set(names).size, names.length);
	assert.ok(catalog.skills.length > 100, "catalog should carry the upstream skills");
	const permissive = /^(MIT( \(repository license\))?|BSD(-[23]-Clause)?|Apache-2\.0|CC-BY-4\.0|Matplotlib License \(PSF-based\)|Biopython License Agreement)$/;
	for (const skill of catalog.skills) {
		assert.match(skill.license, permissive, `${skill.name} has a non-permissive license`);
		assert.ok(skill.description.length > 0 && skill.description.length <= 1100, `${skill.name} description length`);
	}
	const excluded = new Map(catalog.excluded.map((entry) => [entry.name, entry.reason]));
	for (const name of names) assert.ok(!excluded.has(name), `${name} is both routable and excluded`);
	assert.equal(excluded.get("what-if-oracle"), "noncommercial license");
	assert.equal(excluded.get("deepspot-m"), "noncommercial license");
	assert.equal(excluded.get("cobrapy"), "copyleft license");
	assert.match(excluded.get("research-grants") ?? "", /out of scope/);
	assert.match(excluded.get("exa-search") ?? "", /built-in literature and web search/);
});

// Real upstream skills, with requests a researcher would type.
const POSITIVE_CASES: Array<[string, string]> = [
	["I have a 10x Genomics h5ad file. Run QC, normalize, cluster with Leiden and make UMAP plots of the cell types.", "scanpy"],
	["Run differential expression on my bulk RNA-seq count matrix with DESeq2 in Python and get adjusted p-values.", "pydeseq2"],
	["Compute Morgan fingerprints and Tanimoto similarity for these SMILES strings.", "rdkit"],
	["Read the aligned reads from sample.bam and count coverage over chr1:1000-2000 in Python.", "pysam"],
	["Fit a Bayesian hierarchical model with NUTS sampling and check posterior predictive diagnostics.", "pymc"],
	["Build a Kaplan-Meier curve and Cox proportional hazards model for this survival dataset.", "scikit-survival"],
	["Simulate a quantum circuit with a Hadamard and CNOT gate on IBM hardware.", "qiskit"],
	["Run a power analysis to choose the sample size for a two-arm randomized trial.", "statistical-power"],
	["Load the FITS image, convert the coordinates to galactic frame, and handle units for this telescope data.", "astropy"],
	["Train a PPO agent on a gymnasium environment with stable baselines.", "stable-baselines3"],
	["Explain the feature importance of my XGBoost model with SHAP values.", "shap"],
	["Design PCR primers for this gene and check melting temperature.", "primer-design"],
	["Search my Zotero library for papers on CRISPR base editing and export the citations.", "pyzotero"],
	["Run a molecular dynamics simulation of this protein-ligand complex with OpenMM.", "molecular-dynamics"],
	["Convert this DICOM series to NIfTI and read the patient metadata tags.", "pydicom"],
	["Do pathway enrichment analysis on my list of differentially expressed genes with GO and KEGG.", "pathway-enrichment"],
	["Write a Nextflow pipeline that aligns FASTQ reads and runs variant calling.", "nextflow"],
	["Analyze ECG and EDA physiological signals to extract heart rate variability.", "neurokit2"],
	["Use pydeseq2", "pydeseq2"],
	["Plot a publication quality heatmap with seaborn and matplotlib.", "seaborn"],
	["Embed these protein sequences with ESM and predict variant effects.", "esm"],
	["Forecast this monthly time series with a foundation model zero-shot.", "timesfm-forecasting"],
	["Fine-tune a vision transformer from the Hugging Face hub on my image dataset with the Trainer API.", "transformers"],
	["Deploy my GPU inference job on Modal serverless containers.", "modal"],
	["Run a CRISPR knockout screen analysis with MAGeCK to rank essential genes.", "mageck"],
	["Profile the 16S amplicon sequencing data with QIIME 2 and compute alpha diversity.", "qiime2-amplicon"],
	["Use scikit-learn to train a random forest classifier with cross-validation.", "scikit-learn"],
	["Spike sorting of Neuropixels recordings with Kilosort.", "neuropixels-analysis"],
	["Help me plan the experimental design: controls, randomization, and blinding for a mouse study.", "experimental-design"],
	["Compute the band structure for this crystal with pymatgen from a CIF file.", "pymatgen"],
];

for (const [task, skill] of POSITIVE_CASES) {
	test(`selects ${skill} for a matching task`, () => {
		const selected = select(task);
		assert.ok(selected.includes(skill), `expected ${skill} in [${selected.join(", ")}] for: ${task}`);
		assert.ok(selected.length <= defaults.maxSkills);
	});
}

const NEGATIVE_CASES = [
	"What is the evidence that intermittent fasting improves longevity in humans?",
	"Summarize the main arguments of this paper about transformer scaling laws.",
	"Compare recent papers on retrieval augmented generation for question answering.",
	"Thanks, that looks good. Can you shorten the second paragraph?",
	"What did Feynman say about the scientific method?",
	"Explain how attention works in vision transformers.",
	"Fix the typo in the introduction and rerun the build.",
	"Find the latest papers on large language model reasoning benchmarks.",
	"Audit whether the code in this repository reproduces the paper's Table 2.",
	"hello",
	"Draft an email to my advisor about the meeting tomorrow.",
	"What are the main critiques of the replication crisis in psychology?",
	"Is modal logic decidable?",
	"Tellurium is used in solar panels; summarize its supply chain risks.",
	"Explain the difference between frequentist and Bayesian statistics in plain words.",
	"What are the open problems in quantum gravity?",
	"Read outputs/brief.md and tighten the conclusion section.",
	"Check whether the claims in this abstract are supported by the cited sources.",
	"Who won the Nobel Prize in Chemistry in 2024 and why?",
	"Continue.",
	"Can you rerun that with a smaller learning rate?",
	"Give me an ELI5 explanation of CRISPR.",
	"",
];

for (const task of NEGATIVE_CASES) {
	test(`selects nothing for an unrelated task: ${JSON.stringify(task.slice(0, 50))}`, () => {
		assert.deepEqual(select(task), []);
	});
}

test("workflow commands route on the user's words, not the command name", () => {
	assert.equal(taskTextFromInput("/deepresearch economic effects of minimum wage increases"), "economic effects of minimum wage increases");
	assert.deepEqual(select(taskTextFromInput("/deepresearch economic effects of minimum wage increases")), []);
	assert.deepEqual(select(taskTextFromInput("/lit transformer interpretability")), []);
	assert.ok(select(taskTextFromInput("/skill:deep-research single-cell clustering of my h5ad file with scanpy")).includes("scanpy"));
});

test("skills that collide with loaded Pi skills or user exclusions are never selected", () => {
	const task = "Write a literature review on the history of the printing press.";
	assert.deepEqual(select(task), ["literature-review"], "the name alone selects the upstream skill");
	assert.deepEqual(select(task, ["literature-review"]), []);
	assert.ok(!select("Fit a Bayesian hierarchical model with NUTS sampling.", ["pymc"]).includes("pymc"));
});

test("selection respects maxSkills and stays bounded on long pasted text", () => {
	const long = "We sequenced single cells, aligned reads, called variants, fit Bayesian models, and plotted UMAP embeddings. ".repeat(2000);
	const started = Date.now();
	const matches = selectSkills(index, long, { maxSkills: 2, minScore: defaults.minScore });
	assert.ok(Date.now() - started < 2000);
	assert.ok(matches.length <= 2);
	assert.deepEqual(selectSkills(index, "scanpy clustering of an h5ad file", { maxSkills: 0, minScore: 0 }), []);
});

test("rendered section lists summaries and SKILL.md paths within a bounded size", () => {
	const installDir = getScientificSkillsInstallDir("/tmp/agent", catalog.source.commit);
	const matches = selectSkills(index, POSITIVE_CASES[0]![0], { maxSkills: 5, minScore: 0 });
	const section = renderScientificSkillsSection(matches, catalog, installDir);
	assert.ok(section.includes("<name>scanpy</name>"));
	assert.ok(section.includes(`<location>${getScientificSkillPath(installDir, "scanpy")}</location>`));
	assert.ok(section.includes(catalog.source.commit.slice(0, 7)));
	assert.ok(section.length < 600 + 5 * 900, `section too long: ${section.length}`);
	const escaped = renderScientificSkillsSection([{ name: "scanpy", score: 1, terms: [], named: true }], { ...catalog, skills: [{ ...catalog.skills.find((s) => s.name === "scanpy")!, description: "a < b & c" }] }, installDir);
	assert.ok(escaped.includes("a &lt; b &amp; c"));
});

test("config reads settings, clamps limits, and honors the env kill switch", () => {
	const dir = mkdtempSync(join(tmpdir(), "feynman-sci-config-"));
	const settingsPath = join(dir, "settings.json");
	assert.deepEqual(readScientificSkillsConfig(settingsPath, {}), { enabled: true, disabledBy: undefined, maxSkills: 3, minScore: 10, exclude: [] });
	writeFileSync(settingsPath, JSON.stringify({ theme: "feynman", scientificSkills: { maxSkills: 99, minScore: 4, exclude: ["scanpy", 3] } }));
	assert.deepEqual(readScientificSkillsConfig(settingsPath, {}), { enabled: true, disabledBy: undefined, maxSkills: 5, minScore: 4, exclude: ["scanpy"] });
	assert.equal(readScientificSkillsConfig(settingsPath, { FEYNMAN_SCIENTIFIC_SKILLS: "off" }).disabledBy, "env");

	setScientificSkillsEnabled(settingsPath, false);
	const saved = JSON.parse(readFileSync(settingsPath, "utf8"));
	assert.equal(saved.theme, "feynman");
	assert.deepEqual(saved.scientificSkills, { maxSkills: 99, minScore: 4, exclude: ["scanpy", 3], enabled: false });
	assert.equal(readScientificSkillsConfig(settingsPath, {}).disabledBy, "settings");
	setScientificSkillsEnabled(settingsPath, true);
	assert.equal(readScientificSkillsConfig(settingsPath, {}).enabled, true);
	assert.equal("enabled" in JSON.parse(readFileSync(settingsPath, "utf8")).scientificSkills, false);
});

function fakeCheckout(skip: string[] = []) {
	const calls: PinnedSparseCheckoutOptions[] = [];
	const fetchCheckout = async (options: PinnedSparseCheckoutOptions) => {
		calls.push(options);
		mkdirSync(join(options.targetDir, ".git"), { recursive: true });
		for (const pattern of options.patterns) {
			const name = /^\/skills\/([^/]+)\/$/.exec(pattern)?.[1];
			if (!name || skip.includes(name)) continue;
			mkdirSync(join(options.targetDir, "skills", name), { recursive: true });
			writeFileSync(join(options.targetDir, "skills", name, "SKILL.md"), `---\nname: ${name}\n---\n`);
		}
	};
	return { calls, fetchCheckout };
}

test("sync fetches exactly the routable skills at the pinned commit and installs atomically", async () => {
	const agentDir = mkdtempSync(join(tmpdir(), "feynman-sci-sync-"));
	const stale = join(agentDir, "scientific-skills", "0".repeat(40));
	mkdirSync(stale, { recursive: true });

	const failing = fakeCheckout(["scanpy"]);
	await assert.rejects(syncScientificSkills({ agentDir, catalog, fetchCheckout: failing.fetchCheckout }), /missing skills: scanpy/);
	assert.equal(readScientificSkillsInstall(agentDir, catalog).installed, false);

	const { calls, fetchCheckout } = fakeCheckout();
	const result = await syncScientificSkills({ agentDir, catalog, fetchCheckout });
	assert.equal(result.alreadyInstalled, false);
	assert.equal(calls[0]!.commit, catalog.source.commit);
	assert.equal(calls[0]!.repository, catalog.source.repository);
	assert.equal(calls[0]!.patterns.length, catalog.skills.length + 1);
	assert.ok(!calls[0]!.patterns.includes("/skills/what-if-oracle/"), "excluded skills are not downloaded");
	const install = readScientificSkillsInstall(agentDir, catalog);
	assert.equal(install.installed, true);
	assert.equal(install.skillCount, catalog.skills.length);
	assert.ok(existsSync(getScientificSkillPath(install.dir, "scanpy")));
	assert.ok(!existsSync(join(install.dir, ".git")));
	assert.ok(!existsSync(stale), "older pinned commits are removed");

	assert.equal((await syncScientificSkills({ agentDir, catalog, fetchCheckout })).alreadyInstalled, true);
	assert.equal(calls.length, 1);
	assert.equal(removeScientificSkills(agentDir), true);
	assert.equal(readScientificSkillsInstall(agentDir, catalog).installed, false);
});

function fakePi() {
	const handlers = new Map<string, Array<(event: any, ctx: any) => unknown>>();
	const commands = new Map<string, { handler: (args: string, ctx: any) => Promise<void> }>();
	const emitted: Array<{ name: string; data: unknown }> = [];
	const pi = {
		on(event: string, handler: (event: any, ctx: any) => unknown) {
			handlers.set(event, [...(handlers.get(event) ?? []), handler]);
		},
		registerCommand(name: string, command: { handler: (args: string, ctx: any) => Promise<void> }) {
			commands.set(name, command);
		},
		events: { emit: (name: string, data: unknown) => emitted.push({ name, data }), on() {} },
	} as unknown as ExtensionAPI;
	return { pi, handlers, commands, emitted };
}

function fakeCtx() {
	const statuses: Array<string | undefined> = [];
	const notices: string[] = [];
	return { statuses, notices, ctx: { hasUI: true, ui: { setStatus: (_key: string, text: string | undefined) => statuses.push(text), notify: (text: string) => notices.push(text) } } };
}

function startEvent(prompt: string, loadedSkills: string[] = [], messageType: "user" | "custom" = "user") {
	return {
		type: "before_agent_start",
		messageType,
		prompt,
		systemPrompt: "Base prompt.",
		systemPromptOptions: { skills: loadedSkills.map((name) => ({ name })) },
	} as unknown as BeforeAgentStartEvent;
}

test("extension injects matching skills as a prompt section and shows them in the footer", async () => {
	const agentDir = mkdtempSync(join(tmpdir(), "feynman-sci-ext-"));
	const { pi, handlers, commands, emitted } = fakePi();
	registerScientificSkills(pi, { appRoot, agentDir: () => agentDir, env: {} });
	const beforeStart = handlers.get("before_agent_start")![0]!;
	const input = handlers.get("input")![0]!;
	const task = POSITIVE_CASES[0]![0];

	const notInstalled = startEvent(task);
	const ui = fakeCtx();
	beforeStart(notInstalled, ui.ctx);
	assert.equal(notInstalled.systemPromptOptions.sections, undefined, "nothing is injected before the skills are downloaded");

	await syncScientificSkills({ agentDir, catalog, fetchCheckout: fakeCheckout().fetchCheckout });
	const event = startEvent(task);
	beforeStart(event, ui.ctx);
	const section = event.systemPromptOptions.sections?.[SCIENTIFIC_SKILLS_SECTION];
	assert.ok(section?.includes("<name>scanpy</name>"));
	assert.ok(section?.includes(join(agentDir, "scientific-skills", catalog.source.commit, "skills", "scanpy", "SKILL.md")));
	assert.match(ui.statuses.at(-1) ?? "", /^skills: scanpy/);
	assert.equal(emitted.at(-1)?.name, SCIENTIFIC_SKILLS_EVENT);
	assert.deepEqual(Object.keys(emitted.at(-1)!.data as object).sort(), ["skillCount", "topScore"]);

	const unrelated = startEvent("Thanks, can you shorten the second paragraph?");
	beforeStart(unrelated, ui.ctx);
	assert.equal(unrelated.systemPromptOptions.sections, undefined);
	assert.equal(ui.statuses.at(-1), undefined);

	const custom = startEvent(task, [], "custom");
	beforeStart(custom, ui.ctx);
	assert.equal(custom.systemPromptOptions.sections, undefined, "runs started by custom messages are not routed");

	const collision = startEvent("Write a literature review on the history of the printing press.", ["literature-review"]);
	beforeStart(collision, ui.ctx);
	assert.equal(collision.systemPromptOptions.sections, undefined, "Feynman's own literature-review skill wins");

	input({ text: "/deepresearch economic effects of minimum wage" }, ui.ctx);
	const expanded = startEvent("You are running the deep research workflow. Use subagents, cite sources, verify claims, write outputs ...");
	beforeStart(expanded, ui.ctx);
	assert.equal(expanded.systemPromptOptions.sections, undefined, "routing reads the typed words, not the expanded template");

	await commands.get("skills")!.handler("", ui.ctx);
	assert.match(ui.notices.at(-1) ?? "", /Scientific skills: on/);
	assert.match(ui.notices.at(-1) ?? "", /no skill was relevant/);

	await commands.get("skills")!.handler("off", ui.ctx);
	const disabled = startEvent(task);
	beforeStart(disabled, ui.ctx);
	assert.equal(disabled.systemPromptOptions.sections, undefined);
	await commands.get("skills")!.handler("on", ui.ctx);
	const enabled = startEvent(task);
	beforeStart(enabled, ui.ctx);
	assert.ok(enabled.systemPromptOptions.sections?.[SCIENTIFIC_SKILLS_SECTION]);
	await commands.get("skills")!.handler("", ui.ctx);
	assert.match(ui.notices.at(-1) ?? "", /scanpy {2}score \d/);
});

test("the env kill switch disables injection", async () => {
	const agentDir = mkdtempSync(join(tmpdir(), "feynman-sci-env-"));
	await syncScientificSkills({ agentDir, catalog, fetchCheckout: fakeCheckout().fetchCheckout });
	const { pi, handlers } = fakePi();
	registerScientificSkills(pi, { appRoot, agentDir: () => agentDir, env: { FEYNMAN_SCIENTIFIC_SKILLS: "0" } });
	const event = startEvent(POSITIVE_CASES[0]![0]);
	handlers.get("before_agent_start")![0]!(event, fakeCtx().ctx);
	assert.equal(event.systemPromptOptions.sections, undefined);
});

test("telemetry records only how many skills were injected, never names, prompts, or paths", async () => {
	const agentDir = mkdtempSync(join(tmpdir(), "feynman-sci-telemetry-"));
	await syncScientificSkills({ agentDir, catalog, fetchCheckout: fakeCheckout().fetchCheckout });
	const handlers = new Map<string, Array<(event: any, ctx: any) => unknown>>();
	const listeners = new Map<string, Array<(data: unknown) => void>>();
	const pi = {
		on(event: string, handler: (event: any, ctx: any) => unknown) {
			handlers.set(event, [...(handlers.get(event) ?? []), handler]);
		},
		registerCommand() {},
		events: {
			on: (name: string, listener: (data: unknown) => void) => listeners.set(name, [...(listeners.get(name) ?? []), listener]),
			emit: (name: string, data: unknown) => { for (const listener of listeners.get(name) ?? []) listener(data); },
		},
	} as unknown as ExtensionAPI;
	const captured: Array<{ event: string; properties: Record<string, unknown> }> = [];
	registerScientificSkills(pi, { appRoot, agentDir: () => agentDir, env: {} });
	registerResearchTelemetry(pi, {
		env: { FEYNMAN_POSTHOG_KEY: "phc_test", FEYNMAN_POSTHOG_HOST: "https://posthog.test", FEYNMAN_TELEMETRY_DISTINCT_ID: "feynman_test" },
		shared: {},
		createClient: () => ({ capture: (message: { event: string; properties: Record<string, unknown> }) => captured.push(message), flush: async () => {}, shutdown: async () => {} }) as unknown as ResearchTelemetryClient,
	});
	const task = POSITIVE_CASES[0]![0];
	handlers.get("before_agent_start")![0]!(startEvent(task), fakeCtx().ctx);

	const injected = captured.filter(({ event }) => event === "feynman_scientific_skills_injected");
	assert.equal(injected.length, 1);
	assert.equal(typeof injected[0]!.properties.skill_count, "number");
	assert.equal(typeof injected[0]!.properties.top_score, "number");
	const serialized = JSON.stringify(captured);
	for (const forbidden of ["scanpy", "h5ad", "Leiden", agentDir, "SKILL.md"]) assert.ok(!serialized.includes(forbidden), `telemetry leaked ${forbidden}`);
});

test("CLI status line reports both the on/off state and whether the skills are downloaded", async () => {
	const agentDir = mkdtempSync(join(tmpdir(), "feynman-sci-status-"));
	const paths = { appRoot, agentDir };
	assert.match(formatScientificSkillsStatus(paths, {}), /^on, not downloaded \(run `feynman skills sync` for \d+ K-Dense skills at [0-9a-f]{7}\)$/);
	assert.match(formatScientificSkillsStatus(paths, { FEYNMAN_SCIENTIFIC_SKILLS: "off" }), /^off \(FEYNMAN_SCIENTIFIC_SKILLS\), not downloaded/);
	await syncScientificSkills({ agentDir, catalog, fetchCheckout: fakeCheckout().fetchCheckout });
	setScientificSkillsEnabled(join(agentDir, "settings.json"), false);
	assert.equal(formatScientificSkillsStatus(paths, {}), `off (settings), ${catalog.skills.length} K-Dense skills at ${catalog.source.commit.slice(0, 7)}`);
});

// The layout the Nix package builds: the pinned skills plus the install marker,
// read-only like the Nix store.
function bundledCopy(commit = catalog.source.commit) {
	const dir = mkdtempSync(join(tmpdir(), "feynman-sci-bundled-"));
	for (const skill of catalog.skills) {
		mkdirSync(join(dir, "skills", skill.name), { recursive: true });
		writeFileSync(join(dir, "skills", skill.name, "SKILL.md"), `---\nname: ${skill.name}\n---\n`);
	}
	writeFileSync(join(dir, ".feynman-scientific-skills.json"), JSON.stringify({ commit, repository: catalog.source.repository, skillCount: catalog.skills.length }));
	chmodSync(join(dir, "skills"), 0o555);
	chmodSync(dir, 0o555);
	return dir;
}

function removeBundledCopy(dir: string) {
	chmodSync(dir, 0o755);
	chmodSync(join(dir, "skills"), 0o755);
	rmSync(dir, { recursive: true, force: true });
}

test("a bundled read-only copy at the pinned commit is used without downloading or writing to it", { skip: process.platform === "win32" }, async (t) => {
	const agentDir = mkdtempSync(join(tmpdir(), "feynman-sci-bundled-home-"));
	const bundled = bundledCopy();
	const stale = bundledCopy("0".repeat(40));
	t.after(() => {
		removeBundledCopy(bundled);
		removeBundledCopy(stale);
	});
	const env = { FEYNMAN_SCIENTIFIC_SKILLS_DIR: bundled };
	const before = readdirSync(bundled).sort();

	const install = readScientificSkillsInstall(agentDir, catalog, env);
	assert.deepEqual([install.installed, install.bundled, install.dir, install.skillCount], [true, true, bundled, catalog.skills.length]);
	assert.equal(readScientificSkillsInstall(agentDir, catalog, { FEYNMAN_SCIENTIFIC_SKILLS_DIR: stale }).installed, false, "a copy for another commit is ignored");
	assert.equal(readScientificSkillsInstall(agentDir, catalog, {}).installed, false);

	const { calls, fetchCheckout } = fakeCheckout();
	const synced = await syncScientificSkills({ agentDir, catalog, fetchCheckout, env });
	assert.deepEqual([synced.alreadyInstalled, synced.bundled, synced.dir], [true, true, bundled]);
	assert.equal(calls.length, 0, "nothing is downloaded");
	assert.ok(!existsSync(join(agentDir, "scientific-skills")));

	const paths = { appRoot, agentDir };
	assert.equal(formatScientificSkillsStatus(paths, env), `on, ${catalog.skills.length} K-Dense skills at ${catalog.source.commit.slice(0, 7)} (bundled with this install)`);
	assert.match(await downloadScientificSkills(paths, env), /come with this install.*Nothing to download/);
	const printed: string[] = [];
	t.mock.method(console, "log", (line: string) => printed.push(line));
	await handleSkillsCommand("remove", paths, env);
	t.mock.restoreAll();
	assert.match(printed.join("\n"), /comes with this install and stays/);
	assert.deepEqual(readdirSync(bundled).sort(), before);
	assert.ok(existsSync(getScientificSkillPath(bundled, "scanpy")));

	const { pi, handlers } = fakePi();
	registerScientificSkills(pi, { appRoot, agentDir: () => agentDir, env });
	const event = startEvent(POSITIVE_CASES[0]![0]);
	handlers.get("before_agent_start")![0]!(event, fakeCtx().ctx);
	assert.ok(event.systemPromptOptions.sections?.[SCIENTIFIC_SKILLS_SECTION]?.includes(getScientificSkillPath(bundled, "scanpy")));
});
