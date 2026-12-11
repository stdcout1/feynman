import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { CLAUDE_CODE_EXTENSION, claudeCodeExtensionAvailable, resolveClaudeCodeExtensionPath } from "../src/pi/claude-code.js";

function setup(t: test.TestContext) {
	const root = mkdtempSync(join(tmpdir(), "feynman-claude-code-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const moduleDir = join(root, "node_modules");
	mkdirSync(moduleDir, { recursive: true });
	const install = (dir: string) => {
		const packageDir = join(moduleDir, ...dir.split("/"));
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(join(packageDir, "package.json"), "{}");
		return packageDir;
	};
	return { install, moduleDir };
}

test("resolveClaudeCodeExtensionPath finds a scoped extension in a module directory", (t) => {
	const { install, moduleDir } = setup(t);
	assert.equal(resolveClaudeCodeExtensionPath([moduleDir]), undefined);
	assert.equal(claudeCodeExtensionAvailable([moduleDir]), false);

	const packageDir = install(CLAUDE_CODE_EXTENSION);
	assert.equal(resolveClaudeCodeExtensionPath([moduleDir]), packageDir);
	assert.equal(claudeCodeExtensionAvailable([moduleDir]), true);
});

test("resolveClaudeCodeExtensionPath searches every module directory in order", (t) => {
	const first = setup(t);
	const second = setup(t);
	const packageDir = second.install(CLAUDE_CODE_EXTENSION);
	assert.equal(resolveClaudeCodeExtensionPath([first.moduleDir, second.moduleDir]), packageDir);
});
