export type ScientificSkillsSource = {
	name: string;
	repository: string;
	commit: string;
	committedAt: string;
	license: string;
	copyright: string;
	licenseFile: string;
};

export type ScientificSkillEntry = {
	name: string;
	title?: string;
	description: string;
	keywords?: string[];
	license: string;
	author?: string;
};

export type ScientificSkillsCatalog = {
	source: ScientificSkillsSource;
	skills: ScientificSkillEntry[];
	excluded: Array<{ name: string; reason: string; license?: string }>;
};

export type ScientificSkillsConfig = {
	enabled: boolean;
	disabledBy?: "env" | "settings";
	maxSkills: number;
	minScore: number;
	exclude: string[];
};

export type ScientificSkillsInstall = {
	installed: boolean;
	/** True when the install is a read-only copy named by FEYNMAN_SCIENTIFIC_SKILLS_DIR. */
	bundled: boolean;
	dir: string;
	skillCount: number;
	otherCommits: string[];
};

export type PinnedSparseCheckoutOptions = {
	repository: string;
	commit: string;
	patterns: string[];
	targetDir: string;
	git?: string;
	timeoutMs?: number;
};

export declare const SCIENTIFIC_SKILLS_SETTINGS_KEY: "scientificSkills";
export declare const SCIENTIFIC_SKILLS_DEFAULTS: Readonly<{ enabled: boolean; maxSkills: number; minScore: number }>;
export declare const SCIENTIFIC_SKILLS_MAX_SKILLS_LIMIT: number;
export declare const SCIENTIFIC_SKILLS_DIR_ENV: "FEYNMAN_SCIENTIFIC_SKILLS_DIR";

export declare function getScientificSkillsCatalogPath(appRoot: string): string;
export declare function readScientificSkillsCatalog(appRoot: string): ScientificSkillsCatalog;
export declare function getScientificSkillsRoot(agentDir: string): string;
export declare function getScientificSkillsInstallDir(agentDir: string, commit: string): string;
export declare function getScientificSkillPath(installDir: string, name: string): string;
export declare function readScientificSkillsInstall(agentDir: string, catalog: ScientificSkillsCatalog, env?: NodeJS.ProcessEnv): ScientificSkillsInstall;
export declare function readScientificSkillsConfig(settingsPath: string, env?: NodeJS.ProcessEnv): ScientificSkillsConfig;
export declare function setScientificSkillsEnabled(settingsPath: string, enabled: boolean): void;
export declare function fetchPinnedSparseCheckout(options: PinnedSparseCheckoutOptions): Promise<void>;
export declare function syncScientificSkills(options: {
	agentDir: string;
	catalog: ScientificSkillsCatalog;
	git?: string;
	fetchCheckout?: (options: PinnedSparseCheckoutOptions) => Promise<void>;
	env?: NodeJS.ProcessEnv;
}): Promise<{ dir: string; skillCount: number; alreadyInstalled: boolean; bundled: boolean }>;
export declare function removeScientificSkills(agentDir: string): boolean;
