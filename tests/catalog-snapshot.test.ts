import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { shouldRunInteractiveSetup } from "../src/cli.js";
import { buildModelStatusSnapshotFromRecords, getSupportedModelRecords, isProClassModelSpec } from "../src/model/catalog.js";
import { chooseClaudeCodeModelSpec, configureClaudeCode, runModelLogin, runModelSetup, setDefaultModelSpec } from "../src/model/commands.js";
import { readPresetModelProviders } from "../src/pi/packages.js";
import { SetupCancelledError } from "../src/setup/prompts.js";

test("buildModelStatusSnapshotFromRecords returns empty guidance when model is set and valid", () => {
	const snapshot = buildModelStatusSnapshotFromRecords(
		[{ provider: "anthropic", id: "claude-opus-4-6" }],
		[{ provider: "anthropic", id: "claude-opus-4-6" }],
		"anthropic/claude-opus-4-6",
	);

	assert.equal(snapshot.currentValid, true);
	assert.equal(snapshot.current, "anthropic/claude-opus-4-6");
	assert.equal(snapshot.guidance.length, 0);
});

test("buildModelStatusSnapshotFromRecords keeps a default on an installed package's model provider", () => {
	const anthropic = [{ provider: "anthropic", id: "claude-opus-5-5" }];
	const bridge = buildModelStatusSnapshotFromRecords(anthropic, anthropic, "claude-code/claude-opus-5-5", new Set(["claude-code"]));

	assert.equal(bridge.currentValid, true);
	assert.equal(bridge.guidance.length, 0);
	assert.equal(buildModelStatusSnapshotFromRecords(anthropic, anthropic, "claude-code/claude-opus-5-5").currentValid, false);
	assert.equal(buildModelStatusSnapshotFromRecords(anthropic, anthropic, "claude-code/claude-x-pro", new Set(["claude-code"])).currentValid, false);
});

function createAgentDir(t: test.TestContext): { authPath: string; settingsPath: string } {
	const root = mkdtempSync(join(tmpdir(), "feynman-preset-provider-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const authPath = join(root, "auth.json");
	writeFileSync(authPath, JSON.stringify({ anthropic: { type: "api_key", key: "anthropic-test-key" } }) + "\n");
	return { authPath, settingsPath: join(root, "settings.json") };
}

test("shouldRunInteractiveSetup keeps a default on an installed package's model provider", async (t) => {
	const { authPath } = createAgentDir(t);

	assert.equal(await shouldRunInteractiveSetup(undefined, "claude-code/claude-opus-5-5", true, authPath), true);
	assert.equal(await shouldRunInteractiveSetup(undefined, "claude-code/claude-opus-5-5", true, authPath, new Set(["claude-code"])), false);
});

test("setDefaultModelSpec points installed package model providers at /model and --model", async (t) => {
	const { authPath, settingsPath } = createAgentDir(t);

	writeFileSync(settingsPath, JSON.stringify({ packages: ["git:github.com/earendil-works/pi-claude-code"] }));
	await assert.rejects(
		setDefaultModelSpec(settingsPath, authPath, "claude-code/claude-opus-5-5"),
		/installed Pi package.*\/model inside Feynman.*--model claude-code\/claude-opus-5-5/,
	);
	writeFileSync(settingsPath, JSON.stringify({ packages: [] }));
	await assert.rejects(setDefaultModelSpec(settingsPath, authPath, "claude-code/claude-opus-5-5"), /Unknown model: claude-code\/claude-opus-5-5/);
});

test("chooseClaudeCodeModelSpec picks the recommended Anthropic model under claude-code", () => {
	const records = [
		{ provider: "openai", id: "gpt-6.1" },
		{ provider: "anthropic", id: "claude-sonnet-5-5" },
		{ provider: "anthropic", id: "claude-opus-5-5" },
		{ provider: "anthropic", id: "claude-opus-5-5-20261101" },
		{ provider: "anthropic", id: "claude-fable-5-2" },
		{ provider: "opencode", id: "claude-opus-6" },
	];

	assert.equal(chooseClaudeCodeModelSpec(records), "claude-code/claude-opus-5-5");
	assert.equal(chooseClaudeCodeModelSpec([{ provider: "anthropic", id: "claude-opus-4-5-20251101" }]), undefined);
	assert.equal(chooseClaudeCodeModelSpec([{ provider: "openai", id: "gpt-6.1" }]), undefined);
});

test("configureClaudeCode records the bundled extension's default model so setup can finish", async (t) => {
	const { authPath, settingsPath } = createAgentDir(t);
	const moduleDir = join(settingsPath, "..", "node_modules");
	mkdirSync(join(moduleDir, "@earendil-works", "pi-claude-code"), { recursive: true });
	writeFileSync(join(moduleDir, "@earendil-works", "pi-claude-code", "package.json"), "{}");
	const piOptions = { appRoot: join(settingsPath, ".."), workingDir: process.cwd(), sessionDir: join(settingsPath, "..", "sessions"), feynmanAgentDir: join(settingsPath, "..") };
	const log = t.mock.method(console, "log", () => {});

	assert.equal(await configureClaudeCode(settingsPath, authPath, piOptions, async () => ({ state: "logged-in", plan: "max" })), true);
	const output = log.mock.calls.map((call) => String(call.arguments[0])).join("\n");
	assert.match(output, /Claude Code is ready \(max plan\)/);
	assert.deepEqual(
		JSON.parse(readFileSync(settingsPath, "utf8")),
		{ defaultProvider: "claude-code", defaultModel: "claude-opus-5-5" },
	);
	assert.equal(await shouldRunInteractiveSetup(undefined, "claude-code/claude-opus-5-5", true, authPath, await readPresetModelProviders(settingsPath, piOptions.appRoot)), false);
});

test("configureClaudeCode leaves the default alone when Claude Code is logged out", async (t) => {
	const { authPath, settingsPath } = createAgentDir(t);
	const moduleDir = join(settingsPath, "..", "node_modules");
	mkdirSync(join(moduleDir, "@earendil-works", "pi-claude-code"), { recursive: true });
	writeFileSync(join(moduleDir, "@earendil-works", "pi-claude-code", "package.json"), "{}");
	const piOptions = { appRoot: join(settingsPath, ".."), workingDir: process.cwd(), sessionDir: join(settingsPath, "..", "sessions"), feynmanAgentDir: join(settingsPath, "..") };
	t.mock.method(console, "log", () => {});

	assert.equal(await configureClaudeCode(settingsPath, authPath, piOptions, async () => ({ state: "logged-out" })), false);
	assert.equal(existsSync(settingsPath), false);
});

// Regression: the setup menu looped forever because a claude-code default was
// neither Pi-visible nor counted as configured, so every pass reconfigured.
test("runModelSetup finishes once a loaded extension backs the default model", async (t) => {
	const { authPath, settingsPath } = createAgentDir(t);
	writeFileSync(authPath, "{}\n");
	const moduleDir = join(settingsPath, "..", "node_modules");
	mkdirSync(join(moduleDir, "@earendil-works", "pi-claude-code"), { recursive: true });
	writeFileSync(join(moduleDir, "@earendil-works", "pi-claude-code", "package.json"), "{}");
	const piOptions = { appRoot: join(settingsPath, ".."), workingDir: process.cwd(), sessionDir: join(settingsPath, "..", "sessions"), feynmanAgentDir: join(settingsPath, "..") };
	const log = t.mock.method(console, "log", () => {});
	let prompts = 0;

	await runModelSetup(settingsPath, authPath, piOptions, async () => ({ state: "logged-in" }), async () => (prompts += 1, 2));

	assert.equal(prompts, 1);
	assert.equal(JSON.parse(readFileSync(settingsPath, "utf8")).defaultProvider, "claude-code");
	assert.match(log.mock.calls.map((call) => String(call.arguments[0])).join("\n"), /Model: claude-code\/claude-opus-5-5|default model is claude-code\/claude-opus-5-5/);
});

test("runModelSetup keeps prompting when Claude Code cannot answer yet", async (t) => {
	const { authPath, settingsPath } = createAgentDir(t);
	writeFileSync(authPath, "{}\n");
	const moduleDir = join(settingsPath, "..", "node_modules");
	mkdirSync(join(moduleDir, "@earendil-works", "pi-claude-code"), { recursive: true });
	writeFileSync(join(moduleDir, "@earendil-works", "pi-claude-code", "package.json"), "{}");
	const piOptions = { appRoot: join(settingsPath, ".."), workingDir: process.cwd(), sessionDir: join(settingsPath, "..", "sessions"), feynmanAgentDir: join(settingsPath, "..") };
	t.mock.method(console, "log", () => {});
	let prompts = 0;

	await assert.rejects(
		runModelSetup(settingsPath, authPath, piOptions, async () => ({ state: "logged-out" }), async () => (prompts += 1, 3)),
		SetupCancelledError,
	);
	assert.equal(prompts, 1);
	assert.equal(existsSync(settingsPath), false);
});

test("feynman model login claude-code reaches the claude-code setup", async (t) => {
	const { authPath, settingsPath } = createAgentDir(t);
	const moduleDir = join(settingsPath, "..", "node_modules");
	mkdirSync(join(moduleDir, "@earendil-works", "pi-claude-code"), { recursive: true });
	writeFileSync(join(moduleDir, "@earendil-works", "pi-claude-code", "package.json"), "{}");
	const piOptions = { appRoot: join(settingsPath, ".."), workingDir: process.cwd(), sessionDir: join(settingsPath, "..", "sessions"), feynmanAgentDir: join(settingsPath, "..") };
	const log = t.mock.method(console, "log", () => {});

	assert.equal(await runModelLogin(settingsPath, authPath, piOptions, " Claude-Code "), true);
	assert.match(log.mock.calls.map((call) => String(call.arguments[0])).join("\n"), /Claude Code is ready/);
});

test("buildModelStatusSnapshotFromRecords emits guidance when no models are available", () => {
	const snapshot = buildModelStatusSnapshotFromRecords([], [], undefined);

	assert.equal(snapshot.currentValid, false);
	assert.equal(snapshot.current, undefined);
	assert.equal(snapshot.recommended, undefined);
	assert.ok(snapshot.guidance.some((line) => line.includes("No authenticated Pi models")));
	assert.ok(snapshot.guidance.some((line) => line.includes("feynman model login <provider>")));
	assert.ok(snapshot.guidance.some((line) => line.includes("feynman model list")));
	assert.ok(snapshot.guidance.every((line) => !line.includes("feynman setup model")));
});

test("buildModelStatusSnapshotFromRecords emits guidance when no default model is set", () => {
	const snapshot = buildModelStatusSnapshotFromRecords(
		[{ provider: "openai", id: "gpt-5.5" }],
		[{ provider: "openai", id: "gpt-5.5" }],
		undefined,
	);

	assert.equal(snapshot.currentValid, false);
	assert.equal(snapshot.current, undefined);
	assert.ok(snapshot.guidance.some((line) => line.includes("No default research model")));
	assert.ok(snapshot.guidance.some((line) => line.includes("feynman model set <provider/model>")));
	assert.ok(snapshot.guidance.some((line) => line.includes("feynman model list")));
	assert.ok(snapshot.guidance.every((line) => !line.includes("feynman setup model")));
});

test("buildModelStatusSnapshotFromRecords does not suggest setup model for Pro-only auth", () => {
	const snapshot = buildModelStatusSnapshotFromRecords(
		[{ provider: "test-provider", id: "sample-pro-model" }],
		[{ provider: "test-provider", id: "sample-pro-model" }],
		undefined,
	);

	assert.equal(snapshot.currentValid, false);
	assert.ok(snapshot.guidance.some((line) => line.includes("Pro-class models are disabled")));
	assert.ok(snapshot.guidance.some((line) => line.includes("feynman model list")));
	assert.ok(snapshot.guidance.every((line) => !line.includes("feynman setup model")));
});

test("buildModelStatusSnapshotFromRecords excludes Pro-class provider and model strings from recommendations", () => {
	const snapshot = buildModelStatusSnapshotFromRecords(
		[
			{ provider: "test-pro-provider", id: "sample-model" },
			{ provider: "test-provider", id: "sample-pro-model" },
			{ provider: "openai", id: "gpt-5.5" },
		],
		[
			{ provider: "test-pro-provider", id: "sample-model" },
			{ provider: "test-provider", id: "sample-pro-model" },
			{ provider: "openai", id: "gpt-5.5" },
		],
		undefined,
	);

	assert.deepEqual(snapshot.availableModels, ["openai/gpt-5.5"]);
	assert.equal(snapshot.recommended, "openai/gpt-5.5");
});

test("DeepSeek V4 Pro IDs remain available while genuine premium Pro models stay blocked", () => {
	for (const spec of [
		"deepseek/deepseek-v4-pro",
		"baseten/deepseek-ai/DeepSeek-V4-Pro",
		"fireworks/accounts/fireworks/models/deepseek-v4-pro",
		"openrouter/deepseek/deepseek-v4-pro",
	]) {
		assert.equal(isProClassModelSpec(spec), false, spec);
	}
	assert.equal(isProClassModelSpec("google/gemini-3.1-pro"), true);
	assert.equal(isProClassModelSpec("openai/o1-pro"), true);
	assert.equal(isProClassModelSpec("vendor/not-deepseek-v4-pro"), true);
	const previousBypass = process.env.FEYNMAN_ALLOW_PRO_MODELS;
	try {
		process.env.FEYNMAN_ALLOW_PRO_MODELS = "google/gemini-3.1-pro";
		assert.equal(isProClassModelSpec("google/gemini-3.1-pro"), true);
	} finally {
		if (previousBypass === undefined) delete process.env.FEYNMAN_ALLOW_PRO_MODELS;
		else process.env.FEYNMAN_ALLOW_PRO_MODELS = previousBypass;
	}

	const snapshot = buildModelStatusSnapshotFromRecords(
		[
			{ provider: "nebius", id: "deepseek-ai/DeepSeek-V4-Pro" },
			{ provider: "google", id: "gemini-3.1-pro" },
		],
		[
			{ provider: "nebius", id: "deepseek-ai/DeepSeek-V4-Pro" },
			{ provider: "google", id: "gemini-3.1-pro" },
		],
		undefined,
	);

	assert.deepEqual(snapshot.availableModels, ["nebius/deepseek-ai/DeepSeek-V4-Pro"]);
	assert.equal(snapshot.recommended, "nebius/deepseek-ai/DeepSeek-V4-Pro");
});

test("buildModelStatusSnapshotFromRecords marks provider as configured only when it has available models", () => {
	const snapshot = buildModelStatusSnapshotFromRecords(
		[
			{ provider: "anthropic", id: "claude-opus-4-6" },
			{ provider: "openai", id: "gpt-5.5" },
		],
		[{ provider: "openai", id: "gpt-5.5" }],
		"openai/gpt-5.5",
	);

	const anthropicProvider = snapshot.providers.find((provider) => provider.id === "anthropic");
	const openaiProvider = snapshot.providers.find((provider) => provider.id === "openai");

	assert.ok(anthropicProvider);
	assert.equal(anthropicProvider!.configured, false);
	assert.equal(anthropicProvider!.supportedModels, 1);
	assert.equal(anthropicProvider!.availableModels, 0);

	assert.ok(openaiProvider);
	assert.equal(openaiProvider!.configured, true);
	assert.equal(openaiProvider!.supportedModels, 1);
	assert.equal(openaiProvider!.availableModels, 1);
});

test("buildModelStatusSnapshotFromRecords marks provider as current when selected model belongs to it", () => {
	const snapshot = buildModelStatusSnapshotFromRecords(
		[
			{ provider: "anthropic", id: "claude-opus-4-6" },
			{ provider: "openai", id: "gpt-5.5" },
		],
		[
			{ provider: "anthropic", id: "claude-opus-4-6" },
			{ provider: "openai", id: "gpt-5.5" },
		],
		"anthropic/claude-opus-4-6",
	);

	const anthropicProvider = snapshot.providers.find((provider) => provider.id === "anthropic");
	const openaiProvider = snapshot.providers.find((provider) => provider.id === "openai");

	assert.equal(anthropicProvider!.current, true);
	assert.equal(openaiProvider!.current, false);
});

test("buildModelStatusSnapshotFromRecords returns available models sorted by research preference", () => {
	const snapshot = buildModelStatusSnapshotFromRecords(
		[
			{ provider: "openai", id: "gpt-5.5" },
			{ provider: "anthropic", id: "claude-opus-4-6" },
			{ provider: "anthropic", id: "claude-opus-4-7" },
			{ provider: "anthropic", id: "claude-opus-4-8" },
		],
		[
			{ provider: "openai", id: "gpt-5.5" },
			{ provider: "anthropic", id: "claude-opus-4-6" },
			{ provider: "anthropic", id: "claude-opus-4-7" },
			{ provider: "anthropic", id: "claude-opus-4-8" },
		],
		undefined,
	);

	assert.equal(snapshot.availableModels[0], "anthropic/claude-opus-4-8");
	assert.equal(snapshot.availableModels[1], "anthropic/claude-opus-4-7");
	assert.equal(snapshot.availableModels[2], "anthropic/claude-opus-4-6");
	assert.equal(snapshot.availableModels[3], "openai/gpt-5.5");
	assert.equal(snapshot.availableModels.length, 4);
	assert.equal(snapshot.recommended, "anthropic/claude-opus-4-8");
});

test("buildModelStatusSnapshotFromRecords prefers current OpenCode Zen models over older Zen fallbacks", () => {
	const snapshot = buildModelStatusSnapshotFromRecords(
		[
			{ provider: "opencode", id: "gpt-5.5" },
			{ provider: "opencode", id: "claude-opus-4-6" },
			{ provider: "opencode", id: "claude-opus-4-8" },
			{ provider: "opencode", id: "kimi-k2.6" },
		],
		[
			{ provider: "opencode", id: "gpt-5.5" },
			{ provider: "opencode", id: "claude-opus-4-6" },
			{ provider: "opencode", id: "claude-opus-4-8" },
			{ provider: "opencode", id: "kimi-k2.6" },
		],
		undefined,
	);

	assert.equal(snapshot.availableModels[0], "opencode/claude-opus-4-8");
	assert.equal(snapshot.availableModels[1], "opencode/claude-opus-4-6");
	assert.equal(snapshot.availableModels[2], "opencode/gpt-5.5");
	assert.equal(snapshot.availableModels[3], "opencode/kimi-k2.6");
	assert.equal(snapshot.recommended, "opencode/claude-opus-4-8");
});

test("buildModelStatusSnapshotFromRecords prefers the newest OpenRouter OpenAI GPT fallback", () => {
	const snapshot = buildModelStatusSnapshotFromRecords(
		[
			{ provider: "openrouter", id: "openai/gpt-5.4" },
			{ provider: "openrouter", id: "openai/gpt-5.5" },
			{ provider: "openrouter", id: "openai/gpt-5.3-codex" },
		],
		[
			{ provider: "openrouter", id: "openai/gpt-5.4" },
			{ provider: "openrouter", id: "openai/gpt-5.5" },
			{ provider: "openrouter", id: "openai/gpt-5.3-codex" },
		],
		undefined,
	);

	assert.equal(snapshot.availableModels[0], "openrouter/openai/gpt-5.5");
	assert.equal(snapshot.availableModels[1], "openrouter/openai/gpt-5.4");
	assert.equal(snapshot.availableModels[2], "openrouter/openai/gpt-5.3-codex");
	assert.equal(snapshot.recommended, "openrouter/openai/gpt-5.5");
	assert.match(snapshot.recommendationReason ?? "", /newest OpenRouter OpenAI GPT fallback/);
});

test("buildModelStatusSnapshotFromRecords prefers the OpenCode Go default lineup", () => {
	const snapshot = buildModelStatusSnapshotFromRecords(
		[
			{ provider: "opencode-go", id: "glm-5" },
			{ provider: "opencode-go", id: "glm-5.1" },
			{ provider: "opencode-go", id: "kimi-k2.7-code" },
			{ provider: "opencode-go", id: "minimax-m2.7" },
		],
		[
			{ provider: "opencode-go", id: "glm-5" },
			{ provider: "opencode-go", id: "glm-5.1" },
			{ provider: "opencode-go", id: "kimi-k2.7-code" },
			{ provider: "opencode-go", id: "minimax-m2.7" },
		],
		undefined,
	);

	assert.equal(snapshot.availableModels[0], "opencode-go/kimi-k2.7-code");
	assert.equal(snapshot.availableModels[1], "opencode-go/glm-5.1");
	assert.equal(snapshot.availableModels[2], "opencode-go/minimax-m2.7");
	assert.equal(snapshot.availableModels[3], "opencode-go/glm-5");
	assert.equal(snapshot.recommended, "opencode-go/kimi-k2.7-code");
});

test("buildModelStatusSnapshotFromRecords sorts OpenCode providers with first-class providers", () => {
	const snapshot = buildModelStatusSnapshotFromRecords(
		[
			{ provider: "xai", id: "grok-4" },
			{ provider: "opencode-go", id: "kimi-k2.6" },
			{ provider: "opencode", id: "gpt-5.5" },
			{ provider: "google", id: "gemini-3-flash" },
		],
		[],
		undefined,
	);

	assert.deepEqual(snapshot.providers.map((provider) => provider.id), [
		"opencode",
		"opencode-go",
		"google",
		"xai",
	]);
});

test("buildModelStatusSnapshotFromRecords prefers MiniMax M3 over M3.1 Flash and M2.7", () => {
	const snapshot = buildModelStatusSnapshotFromRecords(
		[
			{ provider: "minimax", id: "MiniMax-M2.7" },
			{ provider: "minimax", id: "MiniMax-M3" },
			{ provider: "minimax", id: "MiniMax-M3.1-Flash" },
		],
		[
			{ provider: "minimax", id: "MiniMax-M2.7" },
			{ provider: "minimax", id: "MiniMax-M3" },
			{ provider: "minimax", id: "MiniMax-M3.1-Flash" },
		],
		undefined,
	);

	assert.equal(snapshot.availableModels[0], "minimax/MiniMax-M3");
	assert.equal(snapshot.availableModels[1], "minimax/MiniMax-M3.1-Flash");
	assert.equal(snapshot.availableModels[2], "minimax/MiniMax-M2.7");
	assert.equal(snapshot.recommended, "minimax/MiniMax-M3");
});

test("buildModelStatusSnapshotFromRecords sets currentValid false when current model is not in available list", () => {
	const snapshot = buildModelStatusSnapshotFromRecords(
		[{ provider: "anthropic", id: "claude-opus-4-6" }],
		[],
		"anthropic/claude-opus-4-6",
	);

	assert.equal(snapshot.currentValid, false);
	assert.equal(snapshot.current, "anthropic/claude-opus-4-6");
});
