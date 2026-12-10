// Shared by the CLI (`feynman skills`, setup, status) and the research-tools
// extension that injects K-Dense scientific skills into the agent's context.
//
// The catalog (metadata/scientific-skills.json) is generated from one pinned
// upstream commit by scripts/update-scientific-skills.mjs. Skill bodies are not
// vendored: `feynman skills sync` fetches the routable skill directories at that
// same commit into <agentDir>/scientific-skills/<commit>/. A read-only copy
// prepared at build time (the Nix package) can stand in for that download via
// FEYNMAN_SCIENTIFIC_SKILLS_DIR.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export const SCIENTIFIC_SKILLS_SETTINGS_KEY = "scientificSkills";
export const SCIENTIFIC_SKILLS_DEFAULTS = Object.freeze({ enabled: true, maxSkills: 3, minScore: 10 });
export const SCIENTIFIC_SKILLS_MAX_SKILLS_LIMIT = 5;
export const SCIENTIFIC_SKILLS_DIR_ENV = "FEYNMAN_SCIENTIFIC_SKILLS_DIR";

const DISABLED_VALUES = new Set(["0", "false", "no", "off", "disabled"]);
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COMMIT = /^[0-9a-f]{40}$/;
const INSTALL_MARKER = ".feynman-scientific-skills.json";
const GIT_TIMEOUT_MS = 300_000;
const catalogCache = new Map();

export function getScientificSkillsCatalogPath(appRoot) {
	return resolve(appRoot, "metadata", "scientific-skills.json");
}

export function readScientificSkillsCatalog(appRoot) {
	const path = getScientificSkillsCatalogPath(appRoot);
	const cached = catalogCache.get(path);
	if (cached) return cached;
	const catalog = JSON.parse(readFileSync(path, "utf8"));
	if (!catalog?.source || !COMMIT.test(catalog.source.commit ?? "") || !Array.isArray(catalog.skills)) {
		throw new Error(`Invalid scientific skills catalog at ${path}`);
	}
	for (const skill of catalog.skills) {
		if (!SKILL_NAME.test(skill?.name ?? "") || typeof skill.description !== "string") {
			throw new Error(`Invalid scientific skill entry in ${path}: ${JSON.stringify(skill?.name)}`);
		}
	}
	catalogCache.set(path, catalog);
	return catalog;
}

export function getScientificSkillsRoot(agentDir) {
	return resolve(agentDir, "scientific-skills");
}

export function getScientificSkillsInstallDir(agentDir, commit) {
	if (!COMMIT.test(commit)) throw new Error(`Invalid scientific skills commit: ${commit}`);
	return join(getScientificSkillsRoot(agentDir), commit);
}

export function getScientificSkillPath(installDir, name) {
	if (!SKILL_NAME.test(name)) throw new Error(`Invalid scientific skill name: ${name}`);
	return join(installDir, "skills", name, "SKILL.md");
}

function readInstallMarker(dir) {
	try {
		return JSON.parse(readFileSync(join(dir, INSTALL_MARKER), "utf8"));
	} catch {
		return undefined;
	}
}

// A completed sync writes the marker last, so a marker for the pinned commit
// means every routable skill directory is on disk. A bundled copy named by
// FEYNMAN_SCIENTIFIC_SKILLS_DIR carries the same marker; it is used only when
// it matches the pinned commit, and sync and remove never write to it.
export function readScientificSkillsInstall(agentDir, catalog, env = process.env) {
	let otherCommits = [];
	try {
		otherCommits = readdirSync(getScientificSkillsRoot(agentDir)).filter((entry) => COMMIT.test(entry) && entry !== catalog.source.commit);
	} catch {}
	const bundledDir = env[SCIENTIFIC_SKILLS_DIR_ENV]?.trim();
	if (bundledDir) {
		const marker = readInstallMarker(bundledDir);
		if (marker?.commit === catalog.source.commit) {
			return { installed: true, bundled: true, dir: resolve(bundledDir), skillCount: marker.skillCount, otherCommits };
		}
	}
	const dir = getScientificSkillsInstallDir(agentDir, catalog.source.commit);
	const marker = readInstallMarker(dir);
	const installed = marker?.commit === catalog.source.commit;
	return { installed, bundled: false, dir, skillCount: installed ? marker.skillCount : 0, otherCommits };
}

function readSettingsObject(settingsPath) {
	try {
		const parsed = JSON.parse(readFileSync(settingsPath, "utf8").replace(/^\uFEFF/, ""));
		return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
}

function clampInteger(value, min, max, fallback) {
	return Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

// Settings live under `scientificSkills` in <agentDir>/settings.json. The
// FEYNMAN_SCIENTIFIC_SKILLS env var turns the feature off for one run.
export function readScientificSkillsConfig(settingsPath, env = process.env) {
	const raw = readSettingsObject(settingsPath)?.[SCIENTIFIC_SKILLS_SETTINGS_KEY];
	const settings = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
	const envValue = env.FEYNMAN_SCIENTIFIC_SKILLS?.trim().toLowerCase();
	const disabledByEnv = envValue !== undefined && DISABLED_VALUES.has(envValue);
	const disabledBySettings = settings.enabled === false;
	const minScore = typeof settings.minScore === "number" && Number.isFinite(settings.minScore) && settings.minScore >= 0
		? settings.minScore
		: SCIENTIFIC_SKILLS_DEFAULTS.minScore;
	return {
		enabled: !disabledByEnv && !disabledBySettings,
		disabledBy: disabledByEnv ? "env" : disabledBySettings ? "settings" : undefined,
		maxSkills: clampInteger(settings.maxSkills, 1, SCIENTIFIC_SKILLS_MAX_SKILLS_LIMIT, SCIENTIFIC_SKILLS_DEFAULTS.maxSkills),
		minScore,
		exclude: Array.isArray(settings.exclude) ? settings.exclude.filter((name) => typeof name === "string") : [],
	};
}

export function setScientificSkillsEnabled(settingsPath, enabled) {
	let settings = {};
	if (existsSync(settingsPath)) {
		settings = readSettingsObject(settingsPath);
		if (!settings) throw new Error(`Invalid Feynman settings at ${settingsPath}: expected a JSON object. The file was not changed.`);
	}
	const current = settings[SCIENTIFIC_SKILLS_SETTINGS_KEY];
	const next = { ...(current && typeof current === "object" && !Array.isArray(current) ? current : {}) };
	if (enabled) delete next.enabled;
	else next.enabled = false;
	if (Object.keys(next).length > 0) settings[SCIENTIFIC_SKILLS_SETTINGS_KEY] = next;
	else delete settings[SCIENTIFIC_SKILLS_SETTINGS_KEY];
	writeFileAtomically(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);
}

function writeFileAtomically(path, content) {
	mkdirSync(dirname(path), { recursive: true });
	const tempPath = join(dirname(path), `.${randomUUID()}.tmp`);
	try {
		writeFileSync(tempPath, content, "utf8");
		renameSync(tempPath, path);
	} catch (error) {
		rmSync(tempPath, { force: true });
		throw error;
	}
}

function runGit(git, args, cwd, timeoutMs) {
	return new Promise((resolvePromise, reject) => {
		const child = spawn(git, args, {
			cwd,
			stdio: ["ignore", "ignore", "pipe"],
			env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
		});
		let stderr = "";
		child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-4000); });
		const timer = setTimeout(() => child.kill(), timeoutMs);
		child.on("error", (error) => {
			clearTimeout(timer);
			reject(error.code === "ENOENT" ? new Error("git is required to download the scientific skills. Install git and try again.") : error);
		});
		child.on("exit", (code, signal) => {
			clearTimeout(timer);
			if (code === 0) resolvePromise();
			else reject(new Error(`git ${args[0]} failed (${signal ?? `exit ${code}`}): ${stderr.trim()}`));
		});
	});
}

// Shallow, blob-filtered fetch of exactly one commit, checked out sparsely so
// only `patterns` (gitignore-style, non-cone) reach the disk. The sparse file
// is written directly instead of via `git sparse-checkout set --no-cone`,
// which older git releases (such as Ubuntu 22.04's 2.34) do not accept.
export async function fetchPinnedSparseCheckout({ repository, commit, patterns, targetDir, git = "git", timeoutMs = GIT_TIMEOUT_MS }) {
	if (!COMMIT.test(commit)) throw new Error(`Invalid commit: ${commit}`);
	mkdirSync(targetDir, { recursive: true });
	await runGit(git, ["init", "-q"], targetDir, timeoutMs);
	for (const args of [
		["config", "core.sparseCheckout", "true"],
		["config", "core.sparseCheckoutCone", "false"],
		["remote", "add", "origin", repository],
	]) await runGit(git, args, targetDir, timeoutMs);
	mkdirSync(join(targetDir, ".git", "info"), { recursive: true });
	writeFileSync(join(targetDir, ".git", "info", "sparse-checkout"), `${patterns.join("\n")}\n`);
	await runGit(git, ["-c", "protocol.version=2", "fetch", "-q", "--depth=1", "--filter=blob:none", "--no-tags", "origin", commit], targetDir, timeoutMs);
	await runGit(git, ["-c", "advice.detachedHead=false", "checkout", "-q", "FETCH_HEAD"], targetDir, timeoutMs);
}

export async function syncScientificSkills({ agentDir, catalog, git, fetchCheckout = fetchPinnedSparseCheckout, env = process.env }) {
	const current = readScientificSkillsInstall(agentDir, catalog, env);
	const root = getScientificSkillsRoot(agentDir);
	if (current.installed) {
		removeOtherCommits(root, current.otherCommits);
		return { dir: current.dir, skillCount: current.skillCount, alreadyInstalled: true, bundled: current.bundled };
	}
	const names = catalog.skills.map((skill) => skill.name);
	const tempDir = join(root, `.tmp-${randomUUID()}`);
	try {
		await fetchCheckout({
			repository: catalog.source.repository,
			commit: catalog.source.commit,
			patterns: ["/LICENSE.md", ...names.map((name) => `/skills/${name}/`)],
			targetDir: tempDir,
			git,
		});
		const missing = names.filter((name) => !existsSync(getScientificSkillPath(tempDir, name)));
		if (missing.length > 0) throw new Error(`Upstream commit ${catalog.source.commit} is missing skills: ${missing.join(", ")}`);
		rmSync(join(tempDir, ".git"), { recursive: true, force: true });
		writeFileSync(join(tempDir, INSTALL_MARKER), `${JSON.stringify({ commit: catalog.source.commit, repository: catalog.source.repository, skillCount: names.length }, null, 2)}\n`);
		rmSync(current.dir, { recursive: true, force: true });
		renameSync(tempDir, current.dir);
	} catch (error) {
		rmSync(tempDir, { recursive: true, force: true });
		throw error;
	}
	removeOtherCommits(root, current.otherCommits);
	return { dir: current.dir, skillCount: names.length, alreadyInstalled: false, bundled: false };
}

function removeOtherCommits(root, commits) {
	for (const commit of commits) rmSync(join(root, commit), { recursive: true, force: true });
}

export function removeScientificSkills(agentDir) {
	const root = getScientificSkillsRoot(agentDir);
	if (!existsSync(root)) return false;
	rmSync(root, { recursive: true, force: true });
	return true;
}
