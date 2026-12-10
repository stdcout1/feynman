import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readlinkSync, renameSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

// The optional claude-agent-sdk package (pi-claude-agent-sdk) runs the Claude
// Code CLI that the Agent SDK downloads, unless provider.pathToClaudeCodeExecutable
// in <agentDir>/claude-bridge.json names another one; neither package reads an
// environment variable for it. The downloaded CLI needs a standard Linux
// dynamic loader, which NixOS has only with nix-ld, so the Nix package sets
// FEYNMAN_CLAUDE_CODE_EXECUTABLE to a Claude Code built for Nix. Feynman points
// the bridge setting at a link it owns and retargets the link on each launch,
// so upgrades and garbage collection never leave a dead store path in the
// file. A value the user set is never changed.
export const CLAUDE_CODE_EXECUTABLE_ENV = "FEYNMAN_CLAUDE_CODE_EXECUTABLE";
const BRIDGE_PACKAGE = "pi-claude-agent-sdk";

export const getManagedClaudeCodePath = (agentDir: string): string => resolve(dirname(agentDir), "claude-code", "claude");
export const getClaudeBridgeConfigPath = (agentDir: string): string => resolve(agentDir, "claude-bridge.json");

export type ClaudeCodeExecutableResult =
	/** The bridge runs the provided Claude Code through Feynman's link. */
	| "linked"
	/** The user set pathToClaudeCodeExecutable; left alone. */
	| "user-setting"
	/** No Claude Code is provided any more, so Feynman's setting and link were removed. */
	| "removed"
	| "unchanged"
	/** claude-bridge.json is not a JSON object; left alone. */
	| "invalid-config";

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject => typeof value === "object" && value !== null && !Array.isArray(value);

// undefined when the file is missing, null when it is unreadable or not an object.
function readJsonObject(path: string): JsonObject | undefined | null {
	if (!existsSync(path)) return undefined;
	try {
		const parsed: unknown = JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
		return isObject(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

function isBridgeInstalled(agentDir: string): boolean {
	const packages = readJsonObject(resolve(agentDir, "settings.json"))?.packages;
	return Array.isArray(packages) && packages.some((entry) => {
		const source = isObject(entry) ? entry.source : entry;
		return typeof source === "string" && source.includes(BRIDGE_PACKAGE);
	});
}

function writeJsonAtomically(path: string, value: JsonObject): void {
	const tempPath = join(dirname(path), `.${randomUUID()}.tmp`);
	try {
		writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
		renameSync(tempPath, path);
	} catch (error) {
		rmSync(tempPath, { force: true });
		throw error;
	}
}

function pointLink(linkPath: string, target: string): void {
	try {
		if (readlinkSync(linkPath) === target) return;
	} catch {}
	mkdirSync(dirname(linkPath), { recursive: true });
	const tempPath = join(dirname(linkPath), `.${randomUUID()}.tmp`);
	symlinkSync(target, tempPath);
	try {
		renameSync(tempPath, linkPath);
	} catch (error) {
		rmSync(tempPath, { force: true });
		throw error;
	}
}

export function syncClaudeCodeExecutable(agentDir: string, env: NodeJS.ProcessEnv = process.env): ClaudeCodeExecutableResult {
	const configPath = getClaudeBridgeConfigPath(agentDir);
	const linkPath = getManagedClaudeCodePath(agentDir);
	const config = readJsonObject(configPath);
	if (config === null || (config?.provider !== undefined && !isObject(config.provider))) return "invalid-config";
	const provider = (config?.provider ?? {}) as JsonObject;
	const current = provider.pathToClaudeCodeExecutable;
	const managed = current === linkPath;
	if (current !== undefined && !managed) return "user-setting";

	const provided = env[CLAUDE_CODE_EXECUTABLE_ENV]?.trim();
	if (!provided) {
		if (!managed) return "unchanged";
		const { pathToClaudeCodeExecutable: _, ...rest } = provider;
		const next: JsonObject = { ...config };
		if (Object.keys(rest).length > 0) next.provider = rest;
		else delete next.provider;
		if (Object.keys(next).length > 0) writeJsonAtomically(configPath, next);
		else rmSync(configPath, { force: true });
		rmSync(linkPath, { force: true });
		try {
			rmdirSync(dirname(linkPath));
		} catch {}
		return "removed";
	}

	const executable = resolve(provided);
	// Nothing is written for users without the package; it is set up on the
	// first launch after `feynman packages install claude-agent-sdk`.
	if (!existsSync(executable) || (!managed && !isBridgeInstalled(agentDir))) return "unchanged";
	pointLink(linkPath, executable);
	if (!managed) {
		mkdirSync(agentDir, { recursive: true });
		writeJsonAtomically(configPath, { ...config, provider: { ...provider, pathToClaudeCodeExecutable: linkPath } });
	}
	return "linked";
}
