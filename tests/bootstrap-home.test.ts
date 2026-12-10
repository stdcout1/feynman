import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { ensureFeynmanAgentDir } from "../src/bootstrap/home.js";

test("a keybindings copy that fails does not stop Feynman from starting", { skip: process.platform === "win32" }, (t) => {
	const home = mkdtempSync(join(tmpdir(), "feynman-home-"));
	const agentDir = join(home, "agent");
	mkdirSync(agentDir);
	t.after(() => {
		chmodSync(agentDir, 0o755);
		rmSync(home, { recursive: true, force: true });
	});
	// Windows reports EBUSY when another Feynman start holds the file; a
	// read-only agent dir makes the copy fail the same way here.
	chmodSync(agentDir, 0o555);
	assert.doesNotThrow(() => ensureFeynmanAgentDir(process.cwd(), home, agentDir));
	chmodSync(agentDir, 0o755);
	ensureFeynmanAgentDir(process.cwd(), home, agentDir);
	assert.ok(existsSync(join(agentDir, "keybindings.json")));
});

test("keybindings copied from a read-only install stay editable", { skip: process.platform === "win32" }, (t) => {
	const root = mkdtempSync(join(tmpdir(), "feynman-readonly-app-"));
	const appRoot = join(root, "app");
	const home = join(root, "home");
	const agentDir = join(home, "agent");
	const source = join(appRoot, ".feynman", "config", "keybindings.json");
	mkdirSync(join(appRoot, ".feynman", "config"), { recursive: true });
	mkdirSync(agentDir, { recursive: true });
	writeFileSync(source, "{}\n");
	// Nix store files are read-only; the copy must not inherit that.
	chmodSync(source, 0o444);
	t.after(() => {
		chmodSync(source, 0o644);
		rmSync(root, { recursive: true, force: true });
	});
	ensureFeynmanAgentDir(appRoot, home, agentDir);
	assert.equal(statSync(join(agentDir, "keybindings.json")).mode & 0o600, 0o600);
});
