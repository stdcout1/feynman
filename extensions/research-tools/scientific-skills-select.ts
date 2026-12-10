// Deterministic task -> skill relevance for the K-Dense scientific skills catalog.
// BM25F over each skill's name, title, keywords, and description, plus gates
// (named skill, or two matched terms and minScore, then a relative cutoff)
// that keep generic research prompts from selecting anything.

export type CatalogSkill = { name: string; title?: string; description: string; keywords?: string[] };
export type SkillMatch = { name: string; score: number; terms: string[]; named: boolean };
export type SelectOptions = { maxSkills: number; minScore: number; exclude?: ReadonlySet<string> };

type IndexedSkill = { skill: CatalogSkill; tf: Map<string, number>; length: number; nameTerms: Set<string>; namePhrase: string[] };
export type SkillIndex = { skills: IndexedSkill[]; idf: Map<string, number>; averageLength: number };

const FIELD_WEIGHTS = { name: 3, title: 2, keywords: 2, description: 1 } as const;
const K1 = 1.2;
const B = 0.75;
// Pasted text (abstracts, logs) only routes on its beginning, which bounds
// per-prompt work and stops long text from matching everything weakly.
const MAX_TASK_CHARS = 8000;
const MAX_QUERY_TERMS = 200;
// Secondary matches must score at least this fraction of the best match.
const RELATIVE_CUTOFF = 0.5;
// Names that are also ordinary words never select their skill by themselves,
// and their name terms do not count toward the two-term minimum.
const AMBIGUOUS_NAMES = new Set(["aeon", "arbor", "bids", "modal", "paperclip", "tamarind", "tellurium", "transformers"]);

// Function words, chat filler, and words every research request contains.
// Catalog-common words need no entry: their inverse document frequency is low.
const STOPWORDS = new Set([
	"a", "about", "after", "again", "against", "all", "also", "am", "an", "and", "any", "are", "as", "at", "be", "because", "been",
	"before", "being", "between", "both", "but", "by", "can", "could", "did", "do", "does", "doing", "done", "each", "else", "etc",
	"few", "for", "from", "further", "get", "give", "go", "going", "got", "had", "has", "have", "having", "he", "her", "here", "him",
	"his", "how", "i", "if", "in", "into", "is", "it", "its", "just", "know", "let", "lets", "like", "look", "make", "may", "me",
	"might", "more", "most", "much", "must", "my", "need", "no", "nor", "not", "now", "of", "off", "on", "once", "one", "only", "or",
	"other", "our", "out", "over", "own", "please", "same", "she", "should", "show", "so", "some", "such", "take", "tell", "than",
	"thank", "thanks", "that", "the", "their", "them", "then", "there", "these", "they", "thing", "this", "those", "through", "to",
	"too", "try", "under", "until", "up", "us", "use", "used", "using", "very", "via", "want", "was", "way", "we", "well", "were",
	"what", "when", "where", "which", "while", "who", "whom", "why", "will", "with", "would", "yes", "yet", "you", "your",
	"help", "find", "write", "explain", "summarize", "summarise", "summary", "overview", "compare", "comparison", "describe",
	"paper", "papers", "article", "articles", "research", "study", "studies", "literature", "work", "recent", "latest", "new",
	"current", "approach", "approaches", "method", "methods", "result", "results", "evidence", "question", "questions", "topic",
]);

function stem(token: string): string {
	let word = token;
	if (word.length > 4 && word.endsWith("ies")) word = `${word.slice(0, -3)}y`;
	else if (word.length > 3 && word.endsWith("s") && !/(ss|us|is)$/.test(word)) word = word.slice(0, -1);
	if (word.length > 5 && word.endsWith("ing")) word = word.slice(0, -3);
	else if (word.length > 4 && word.endsWith("ed")) word = word.slice(0, -2);
	if (word.length > 4 && word.endsWith("e")) word = word.slice(0, -1);
	return word;
}

function words(text: string): string[] {
	return text.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

export function tokenize(text: string): string[] {
	const tokens: string[] = [];
	for (const raw of words(text)) {
		if (raw.length < 2 || /^\d+$/.test(raw) || STOPWORDS.has(raw)) continue;
		const token = stem(raw);
		if (!STOPWORDS.has(token)) tokens.push(token);
	}
	return tokens;
}

// Stemmed words with stopwords kept, so "literature review" still matches the
// literature-review name as a phrase although "literature" is a stopword.
const phraseTokens = (text: string): string[] => words(text).map(stem);

function containsPhrase(haystack: readonly string[], phrase: readonly string[]): boolean {
	outer: for (let i = 0; i + phrase.length <= haystack.length; i += 1) {
		for (let j = 0; j < phrase.length; j += 1) if (haystack[i + j] !== phrase[j]) continue outer;
		return true;
	}
	return false;
}

export function buildSkillIndex(skills: readonly CatalogSkill[]): SkillIndex {
	const indexed = skills.map((skill) => {
		const tf = new Map<string, number>();
		let length = 0;
		const add = (text: string | undefined, weight: number) => {
			for (const term of tokenize(text ?? "")) {
				tf.set(term, (tf.get(term) ?? 0) + weight);
				length += weight;
			}
		};
		add(skill.name.replaceAll("-", " "), FIELD_WEIGHTS.name);
		add(skill.title, FIELD_WEIGHTS.title);
		add(skill.keywords?.join(" "), FIELD_WEIGHTS.keywords);
		add(skill.description, FIELD_WEIGHTS.description);
		const name = skill.name.replaceAll("-", " ");
		return { skill, tf, length, nameTerms: new Set(tokenize(name)), namePhrase: phraseTokens(name) };
	});
	const documentFrequency = new Map<string, number>();
	for (const { tf } of indexed) for (const term of tf.keys()) documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
	const n = indexed.length;
	const idf = new Map<string, number>();
	for (const [term, df] of documentFrequency) idf.set(term, Math.log(1 + (n - df + 0.5) / (df + 0.5)));
	const averageLength = indexed.reduce((sum, entry) => sum + entry.length, 0) / Math.max(1, n);
	return { skills: indexed, idf, averageLength };
}

// Pi prompt templates and skill commands expand into long boilerplate, so
// routing reads only the user's own words after a leading /command.
export function taskTextFromInput(text: string): string {
	return text.trimStart().replace(/^\/[\w:.-]+\s*/, "");
}

// A skill qualifies when the task names it (its full name as a phrase), or
// when at least two task terms match it and its BM25F score reaches minScore.
// Named skills rank first; other matches must also reach half the best score.
export function selectSkills(index: SkillIndex, task: string, options: SelectOptions): SkillMatch[] {
	const text = task.slice(0, MAX_TASK_CHARS);
	const queryTerms = [...new Set(tokenize(text))].slice(0, MAX_QUERY_TERMS);
	if (queryTerms.length === 0 || options.maxSkills < 1) return [];
	const taskPhrase = phraseTokens(text);
	const candidates: SkillMatch[] = [];
	for (const entry of index.skills) {
		if (options.exclude?.has(entry.skill.name)) continue;
		let score = 0;
		const terms: string[] = [];
		const norm = K1 * (1 - B + (B * entry.length) / index.averageLength);
		for (const term of queryTerms) {
			const tf = entry.tf.get(term);
			if (!tf) continue;
			score += (index.idf.get(term) ?? 0) * ((tf * (K1 + 1)) / (tf + norm));
			terms.push(term);
		}
		if (terms.length === 0) continue;
		const ambiguous = AMBIGUOUS_NAMES.has(entry.skill.name);
		const named = !ambiguous && containsPhrase(taskPhrase, entry.namePhrase);
		const counted = ambiguous ? terms.filter((term) => !entry.nameTerms.has(term)).length : terms.length;
		if (!named && (counted < 2 || score < options.minScore)) continue;
		candidates.push({ name: entry.skill.name, score, terms, named });
	}
	candidates.sort((a, b) => Number(b.named) - Number(a.named) || b.score - a.score || a.name.localeCompare(b.name));
	const best = Math.max(0, ...candidates.map((match) => match.score));
	return candidates.filter((match) => match.named || match.score >= best * RELATIVE_CUTOFF).slice(0, options.maxSkills);
}
