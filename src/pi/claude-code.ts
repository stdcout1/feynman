import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, resolve } from "node:path";

// The Claude Code extension runs each turn through a `claude` process, picked
// from PI_CLAUDE_CODE_COMMAND when set, else from PATH. The Nix package hands it
// a Claude Code built for Nix (the extension's own download needs a dynamic
// loader that NixOS only has with nix-ld) and ships the extension itself.
export const CLAUDE_CODE_EXTENSION = "@earendil-works/pi-claude-code";
export const CLAUDE_CODE_COMMAND_ENV = "PI_CLAUDE_CODE_COMMAND";
export const CLAUDE_CODE_MODEL_PROVIDER = "claude-code";
export const CLAUDE_CODE_LOGIN_HINT = "Claude Code manages its own login: run `claude auth login` in a terminal, then try again.";

export type ClaudeCodeLocations = { appRoot: string; feynmanAgentDir: string };

// npm stores a scoped dependency as `@scope/name`; Pi's own installs keep the
// version in the directory name (`@scope/name@1.2.3`), which stays unseen.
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

/** Where the extension is looked for: shipped with Feynman, then installed in the agent dir. */
export const claudeCodeExtensionModuleDirs = (options: ClaudeCodeLocations): string[] => [
	resolve(options.appRoot, "node_modules"),
	resolve(options.feynmanAgentDir, "npm", "node_modules"),
];

function resolveCommand(command: string, env: NodeJS.ProcessEnv): string | undefined {
	if (command.includes("/") || command.includes("\\")) return existsSync(command) ? command : undefined;
	return (env.PATH ?? env.Path ?? "")
		.split(delimiter)
		.filter(Boolean)
		.map((directory) => resolve(directory, command))
		.find((candidate) => existsSync(candidate));
}

export type ClaudeCodeLogin =
	/** `claude auth status` named a signed-in account. */
	| { state: "logged-in"; plan?: string }
	/** Claude Code is installed with no account signed in. */
	| { state: "logged-out"; detail?: string }
	/** No Claude Code executable was found. */
	| { state: "missing" }
	/** The status command failed or printed something unreadable. */
	| { state: "error"; detail: string };

// Feynman cannot see the extension's models before Pi loads it, so it asks
// Claude Code itself. Credentials stay Claude Code's; only the answer is read.
export async function claudeCodeLogin(env: NodeJS.ProcessEnv = process.env, timeoutMs = 20_000): Promise<ClaudeCodeLogin> {
	const executable = resolveCommand(env[CLAUDE_CODE_COMMAND_ENV]?.trim() || "claude", env);
	if (!executable) return { state: "missing" };
	const { output, code } = await new Promise<{ output: string; code: number }>((resolvePromise) => {
		execFile(executable, ["auth", "status"], { encoding: "utf8", timeout: timeoutMs }, (error, stdout, stderr) => {
			const exitCode = typeof (error as { code?: unknown } | null)?.code === "number" ? (error as { code: number }).code : error ? 1 : 0;
			resolvePromise({ output: `${stdout ?? ""}${stderr ?? ""}`.trim(), code: exitCode });
		});
	});
	let payload: { loggedIn?: unknown; subscriptionType?: unknown };
	try {
		payload = JSON.parse(output);
	} catch {
		return { state: "error", detail: code === 0 ? "unreadable `claude auth status` output" : `\`claude auth status\` exited with ${code}` };
	}
	if (payload.loggedIn !== true) return { state: "logged-out", detail: output };
	const plan = typeof payload.subscriptionType === "string" ? payload.subscriptionType : undefined;
	return plan ? { state: "logged-in", plan } : { state: "logged-in" };
}
