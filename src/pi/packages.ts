import { runPi } from "./launch.js";
import { buildPiEnv, type PiRuntimeOptions } from "./runtime.js";
import { openGlobalSettings } from "./settings.js";

type OptionalPackagePreset = {
	description: string;
	source: string;
	// Pi provider the package registers when Pi loads it. Feynman's own model
	// catalog loads no extensions, so while the package is installed Feynman
	// accepts this provider's models and leaves validating them to Pi.
	modelProvider?: string;
};

export const OPTIONAL_PACKAGE_PRESETS = {
	memory: {
		description: "Research-session preference and correction memory.",
		source: "npm:@samfp/pi-memory",
	},
	hindsight: {
		description: "Hindsight-backed research continuity memory.",
		source: "npm:@luxusai/pi-hindsight",
	},
	"claude-agent-sdk": {
		description: "Claude subscription models (claude-bridge/...) run through Claude Code's Agent SDK.",
		source: "npm:pi-claude-agent-sdk",
		modelProvider: "claude-bridge",
	},
} satisfies Record<string, OptionalPackagePreset>;

export type OptionalPackagePresetName = keyof typeof OPTIONAL_PACKAGE_PRESETS;

export function normalizeOptionalPackagePresetName(name: string): OptionalPackagePresetName | undefined {
	const normalized = name.trim().toLowerCase();
	return normalized in OPTIONAL_PACKAGE_PRESETS ? (normalized as OptionalPackagePresetName) : undefined;
}

export function listOptionalPackagePresets(): (OptionalPackagePreset & { name: OptionalPackagePresetName })[] {
	return (Object.keys(OPTIONAL_PACKAGE_PRESETS) as OptionalPackagePresetName[])
		.map((name) => ({ name, ...OPTIONAL_PACKAGE_PRESETS[name] }));
}

export function resolvePackageSource(name: string): string {
	const preset = normalizeOptionalPackagePresetName(name);
	return preset ? OPTIONAL_PACKAGE_PRESETS[preset].source : name.trim();
}

export async function readConfiguredPackageSources(settingsPath: string): Promise<Set<string>> {
	const { settings } = await openGlobalSettings(settingsPath);
	return new Set(settings.getPackages().map((entry) => (typeof entry === "string" ? entry : entry.source)));
}

export function getPresetModelProviders(configuredSources: ReadonlySet<string>): Set<string> {
	return new Set(listOptionalPackagePresets().flatMap((p) => (p.modelProvider && configuredSources.has(p.source) ? [p.modelProvider] : [])));
}

export const readPresetModelProviders = async (settingsPath: string): Promise<Set<string>> =>
	getPresetModelProviders(await readConfiguredPackageSources(settingsPath));

// Package installs and updates go through Pi's own package manager so they
// land in <agentDir>/npm exactly as `pi install` / `pi update` would.
export async function installPiPackage(options: PiRuntimeOptions, source: string): Promise<number> {
	return runPi(options, ["install", source], buildPiEnv(options));
}

export async function removePiPackage(options: PiRuntimeOptions, source: string): Promise<number> {
	return runPi(options, ["remove", source], buildPiEnv(options));
}

export async function updatePiPackages(options: PiRuntimeOptions, source?: string): Promise<number> {
	return runPi(options, source ? ["update", source] : ["update", "--extensions"], buildPiEnv(options));
}
