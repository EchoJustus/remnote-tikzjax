// RemNote enforces: "Plugin powerup codes must have descriptive plain-text names of at least 5 characters."
export const TIKZ_POWERUP = "tikzjax";
export const SETTING_INVERT_DARK = "invert_colors_in_dark_mode";
export const SETTING_CJK_FONT_PRESET = "non_western_font_preset";
export const SETTING_CJK_FONT_CUSTOM = "non_western_font_custom";

export const SAMPLE_TIKZ = [
	"\\begin{tikzpicture}[>=stealth, node distance=3cm]",
	"  \\node[draw, rounded corners] (编码) {记忆编码};",
	"  \\node[draw, rounded corners, right of=编码] (复习) {间隔重复 $\\Delta t$};",
	"  \\draw[->] (编码) -- (复习);",
	"\\end{tikzpicture}",
].join("\n");

const TIKZ_SOURCE_PATTERN =
	/(?:\\begin\s*\{\s*(?:tikzpicture|circuitikz|tikzcd|forest|pgfplots|axis|semilogxaxis|semilogyaxis|loglogaxis)\s*\}|\\usetikzlibrary\b|\\tikz\s*[\[{]|\\chemfig\s*[\[{]|^\s*%!tikz\b|^\s*```tikz\b)/im;

export function looksLikeTikzCode(source: string, codeLanguage?: string | null): boolean {
	const trimmed = (source || "").trim();
	if (!trimmed) return false;
	const lang = (codeLanguage || "").trim().toLowerCase();
	if (lang === "tikz") return true;
	return TIKZ_SOURCE_PATTERN.test(trimmed);
}

export function stripTikzCodeFence(rawText: string): string {
	return (rawText || "")
		.trim()
		.replace(/^```(?:tikz|latex|tex)?[ \t]*\r?\n?/i, "")
		.replace(/\r?\n?```\s*$/, "")
		.trim();
}

export interface ExtractedRemSource {
	text: string;
	codeLanguage?: string;
	hasComplexElements: boolean;
}

/**
 * Extracts raw unescaped LaTeX/TikZ source directly from a RemNote `RichTextInterface` array
 * without Markdown formatting escaping backslashes or inline code spans, while reconstructing
 * inline `$...$` / `$$...$$` elements if the user typed math inside a non-code Rem.
 */
export function extractRawTextFromRichText(richText: unknown): ExtractedRemSource {
	if (!Array.isArray(richText)) {
		return { text: "", hasComplexElements: false };
	}

	let text = "";
	let codeLanguage: string | undefined;
	let hasComplexElements = false;

	for (const item of richText) {
		if (typeof item === "string") {
			text += item;
			continue;
		}
		if (!item || typeof item !== "object") {
			continue;
		}
		const record = item as Record<string, unknown>;
		const kind = record.i;
		if (kind === "m" || kind === "o") {
			if (typeof record.text === "string") {
				text += record.text;
			}
			if (!codeLanguage && typeof record.language === "string" && record.language.trim()) {
				codeLanguage = record.language.trim();
			}
			continue;
		}
		if (kind === "x" && typeof record.text === "string") {
			text += record.block ? `$$${record.text}$$` : `$${record.text}$`;
			continue;
		}
		hasComplexElements = true;
	}

	return { text, codeLanguage, hasComplexElements };
}
