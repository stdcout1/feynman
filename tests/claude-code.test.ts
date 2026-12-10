import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
	CLAUDE_CODE_EXECUTABLE_ENV,
	getClaudeBridgeConfigPath,
	getManagedClaudeCodePath,
	syncClaudeCodeExecutable,
} from "../src/pi/claude-code.js";

const skip = process.platform === "win32";

function setup(packages: unknown[] = ["npm:pi-claude-agent-sdk"]) {
	const root = mkdtempSync(join(tmpdir(), "feynman-claude-code-"));
	const agentDir = join(root, ".feynman", "agent");
	mkdirSync(agentDir, { recursive: true });
	writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ packages }));
	const claude = (name: string) => {
		const path = join(root, name, "bin", "claude");
		mkdirSync(join(root, name, "bin"), { recursive: true });
		writeFileSync(path, "#!/bin/sh\n", { mode: 0o755 });
		return path;
	};
	const configPath = getClaudeBridgeConfigPath(agentDir);
	const readConfig = () => JSON.parse(readFileSync(configPath, "utf8"));
	return { agentDir, claude, configPath, readConfig, linkPath: getManagedClaudeCodePath(agentDir) };
}

test("a Claude Code the Nix package provides is linked for claude-agent-sdk, retargeted on upgrade, and removed when gone", { skip }, () => {
	const { agentDir, claude, configPath, readConfig, linkPath } = setup();
	writeFileSync(configPath, JSON.stringify({ provider: { plan: "pro" } }));
	const first = claude("claude-code-2.1.341");

	assert.equal(syncClaudeCodeExecutable(agentDir, { [CLAUDE_CODE_EXECUTABLE_ENV]: first }), "linked");
	assert.deepEqual(readConfig(), { provider: { plan: "pro", pathToClaudeCodeExecutable: linkPath } });
	assert.equal(readlinkSync(linkPath), first);

	const upgraded = claude("claude-code-2.1.400");
	const before = readFileSync(configPath, "utf8");
	assert.equal(syncClaudeCodeExecutable(agentDir, { [CLAUDE_CODE_EXECUTABLE_ENV]: upgraded }), "linked");
	assert.equal(readlinkSync(linkPath), upgraded, "the link follows the new store path");
	assert.equal(readFileSync(configPath, "utf8"), before, "the bridge setting keeps naming the link");

	assert.equal(syncClaudeCodeExecutable(agentDir, {}), "removed");
	assert.deepEqual(readConfig(), { provider: { plan: "pro" } }, "other bridge settings stay");
	assert.ok(!existsSync(linkPath));
	assert.ok(!existsSync(join(linkPath, "..")));
	assert.equal(syncClaudeCodeExecutable(agentDir, {}), "unchanged");
});

test("a Claude Code executable the user chose is never changed", { skip }, () => {
	const { agentDir, claude, configPath, linkPath } = setup();
	const own = JSON.stringify({ provider: { pathToClaudeCodeExecutable: "/home/you/.nix-profile/bin/claude" } });
	writeFileSync(configPath, own);
	const provided = claude("claude-code");
	assert.equal(syncClaudeCodeExecutable(agentDir, { [CLAUDE_CODE_EXECUTABLE_ENV]: provided }), "user-setting");
	assert.equal(syncClaudeCodeExecutable(agentDir, {}), "user-setting");
	assert.equal(readFileSync(configPath, "utf8"), own);
	assert.ok(!existsSync(linkPath));
});

test("nothing is written without the claude-agent-sdk package, a provided executable, or a readable config", { skip }, () => {
	const withoutBridge = setup(["npm:@samfp/pi-memory"]);
	const provided = withoutBridge.claude("claude-code");
	assert.equal(syncClaudeCodeExecutable(withoutBridge.agentDir, { [CLAUDE_CODE_EXECUTABLE_ENV]: provided }), "unchanged");
	assert.ok(!existsSync(withoutBridge.configPath));
	assert.ok(!existsSync(withoutBridge.linkPath));

	const missing = setup();
	assert.equal(syncClaudeCodeExecutable(missing.agentDir, { [CLAUDE_CODE_EXECUTABLE_ENV]: "/nix/store/gone/bin/claude" }), "unchanged");
	assert.equal(syncClaudeCodeExecutable(missing.agentDir, { [CLAUDE_CODE_EXECUTABLE_ENV]: "  " }), "unchanged");
	assert.ok(!existsSync(missing.configPath));

	const broken = setup();
	writeFileSync(broken.configPath, "{ not json");
	assert.equal(syncClaudeCodeExecutable(broken.agentDir, { [CLAUDE_CODE_EXECUTABLE_ENV]: broken.claude("claude-code") }), "invalid-config");
	assert.equal(readFileSync(broken.configPath, "utf8"), "{ not json");
});

test("a pinned or object package entry counts, and a bridge file Feynman created alone is deleted when no longer needed", { skip }, () => {
	const { agentDir, claude, configPath, readConfig, linkPath } = setup([{ source: "npm:pi-claude-agent-sdk@0.12.1" }]);
	assert.equal(syncClaudeCodeExecutable(agentDir, { [CLAUDE_CODE_EXECUTABLE_ENV]: claude("claude-code") }), "linked");
	assert.deepEqual(readConfig(), { provider: { pathToClaudeCodeExecutable: linkPath } });
	assert.equal(syncClaudeCodeExecutable(agentDir, { [CLAUDE_CODE_EXECUTABLE_ENV]: "" }), "removed");
	assert.ok(!existsSync(configPath));
});
