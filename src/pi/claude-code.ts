import { existsSync } from "node:fs";
import { resolve } from "node:path";

// The Claude Code extension runs each turn through a `claude` process, picked
// from PI_CLAUDE_CODE_COMMAND when set, else from PATH. The Nix package hands it
// a Claude Code built for Nix (the extension's own download needs a dynamic
// loader that NixOS only has with nix-ld) and ships the extension itself.
export const CLAUDE_CODE_EXTENSION = "@earendil-works/pi-claude-code";
export const CLAUDE_CODE_COMMAND_ENV = "PI_CLAUDE_CODE_COMMAND";
export const CLAUDE_CODE_MODEL_PROVIDER = "claude-code";

// npm stores a scoped dependency as `@scope/name`; Pi's own installs keep the
// version in the directory name (`@scope/name@1.2.3`).
export function resolveClaudeCodeExtensionPath(moduleDirs: readonly string[]): string | undefined {
	const [scope, name] = CLAUDE_CODE_EXTENSION.split("/");
	for (const moduleDir of moduleDirs) {
		const packageDir = resolve(moduleDir, scope!, name!);
		if (existsSync(resolve(packageDir, "package.json"))) return packageDir;
	}
	return undefined;
}

export const claudeCodeExtensionAvailable = (moduleDirs: readonly string[]): boolean =>
	resolveClaudeCodeExtensionPath(moduleDirs) !== undefined;
