import type { ColorMode, RenderOptions } from "./types";

export interface ParsedTikzDirectives {
	bodySource: string;
	renderOptions: RenderOptions;
	/** Number of leading lines stripped/hoisted before `bodySource` so error line numbers map back to raw input. */
	lineOffset: number;
	presentation: {
		scale?: number;
		width?: string;
		maxWidth?: string;
		align?: "left" | "center" | "right";
		colors?: ColorMode;
		cjkFont?: string;
	};
	nocache: boolean;
	raw: boolean;
}

const DOCUMENT_START_RE = /(?:^|\n)\s*\\begin\s*\{document\}/;

const PREAMBLE_LINE_RE =
	/^\s*\\(?:usepackage|usetikzlibrary|usepgfplotslibrary|pgfplotsset|tikzset|definecolor|colorlet|newcommand|renewcommand|providecommand|DeclareMathOperator|DeclareUnicodeCharacter|makeatletter|makeatother)\b/;

function countOpenBraces(line: string): number {
	let depth = 0;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === "\\") {
			i++;
			continue;
		}
		if (ch === "%") break;
		if (ch === "{") depth++;
		else if (ch === "}") depth--;
	}
	return depth;
}

function parsePackagesSpec(spec: string, into: Record<string, string>): void {
	// Supports `pgfplots, circuitikz[siunitx]`
	const items = spec
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
	for (const item of items) {
		const m = /^([A-Za-z0-9_-]+)(?:\[([^\]]*)\])?$/.exec(item);
		if (m && m[1]) {
			into[m[1]] = m[2] ?? "";
		}
	}
}

/**
 * Parses leading `%!tikz ...` directives (compatible with `tikzjax-next` authoring) and
 * automatically hoists top-level preamble commands (`\usepackage`, `\usetikzlibrary`, etc.)
 * when the block omits `\begin{document}...\end{document}`, so both concise and full
 * standalone blocks compile natively without `! LaTeX Error: Can be used only in preamble`.
 */
export function parseTikzInput(
	rawSource: string,
	extraPreamble?: string
): ParsedTikzDirectives {
	const normalized = rawSource.replace(/\r\n/g, "\n").replace(/&nbsp;/g, " ");
	const lines = normalized.split("\n");

	const texPackages: Record<string, string> = {};
	const tikzLibList: string[] = [];
	const preambleParts: string[] = [];
	let twoPass = false;
	let nocache = false;
	let raw = false;
	let border: string | null = null;
	const presentation: ParsedTikzDirectives["presentation"] = {};

	let idx = 0;
	while (idx < lines.length) {
		const trimmed = (lines[idx] ?? "").trim();
		if (trimmed === "") {
			idx++;
			continue;
		}
		const dirMatch = /^%!\s*tikz\b(.*)$/i.exec(trimmed);
		if (!dirMatch) break;

		const segments = (dirMatch[1] ?? "")
			.split("|")
			.flatMap((part) => (part.includes("=") ? [part.trim()] : part.trim().split(/\s+/)))
			.filter(Boolean);

		for (const seg of segments) {
			const eq = seg.indexOf("=");
			const key = (eq >= 0 ? seg.slice(0, eq) : seg).trim().toLowerCase();
			const val = eq >= 0 ? seg.slice(eq + 1).trim() : "";

			if (key === "twopass" || key === "two-pass") {
				twoPass = val === "" || val === "true" || val === "1";
			} else if (key === "nocache") {
				nocache = val === "" || val === "true" || val === "1";
			} else if (key === "raw") {
				raw = val === "" || val === "true" || val === "1";
			} else if ((key === "packages" || key === "package") && val) {
				parsePackagesSpec(val, texPackages);
			} else if ((key === "libraries" || key === "library") && val) {
				tikzLibList.push(val);
			} else if (key === "border" && val) {
				border = val;
			} else if (key === "scale" && val) {
				const n = Number(val);
				if (Number.isFinite(n) && n > 0) presentation.scale = n;
			} else if (key === "width" && val) {
				presentation.width = /^\d+(\.\d+)?$/.test(val) ? `${val}px` : val;
			} else if ((key === "max-width" || key === "maxwidth") && val) {
				presentation.maxWidth = /^\d+(\.\d+)?$/.test(val) ? `${val}px` : val;
			} else if (key === "align" && (val === "left" || val === "center" || val === "right")) {
				presentation.align = val;
			} else if (
				key === "colors" &&
				(val === "adapt" || val === "preserve" || val === "paper" || val === "invert")
			) {
				presentation.colors = val;
			} else if (
				(key === "cjk-font" || key === "cjkfont" || key === "non-western-font") &&
				val
			) {
				presentation.cjkFont = val.replace(/^['"]|['"]$/g, "").trim();
			}
		}
		idx++;
	}

	let lineOffset = idx;
	let remainingLines = lines.slice(idx);
	let remainingText = remainingLines.join("\n");

	if (border) {
		preambleParts.push(`\\standaloneconfig{border={${border}}}`);
	}
	if (extraPreamble) {
		preambleParts.push(extraPreamble);
	}

	// If the author omitted `\begin{document}`, hoist leading `\usepackage` / `\usetikzlibrary`
	// / `\pgfplotsset` / `\tikzset` declarations above `\begin{document}` automatically.
	if (!DOCUMENT_START_RE.test(remainingText)) {
		const hoisted: string[] = [];
		let pIdx = 0;
		let braceBalance = 0;

		while (pIdx < remainingLines.length) {
			const line = remainingLines[pIdx] ?? "";
			const trimmed = line.trim();

			if (braceBalance > 0) {
				hoisted.push(line);
				braceBalance += countOpenBraces(line);
				if (braceBalance < 0) braceBalance = 0;
				pIdx++;
				continue;
			}

			if (trimmed === "" || trimmed.startsWith("%")) {
				// Only consume blank/comment lines if followed by more preamble lines; check lazily
				let lookahead = pIdx + 1;
				while (
					lookahead < remainingLines.length &&
					((remainingLines[lookahead] ?? "").trim() === "" ||
						(remainingLines[lookahead] ?? "").trim().startsWith("%"))
				) {
					lookahead++;
				}
				if (
					lookahead < remainingLines.length &&
					PREAMBLE_LINE_RE.test(remainingLines[lookahead] ?? "")
				) {
					while (pIdx < lookahead) {
						hoisted.push(remainingLines[pIdx] ?? "");
						pIdx++;
					}
					continue;
				}
				break;
			}

			if (PREAMBLE_LINE_RE.test(line)) {
				hoisted.push(line);
				braceBalance += countOpenBraces(line);
				if (braceBalance < 0) braceBalance = 0;
				pIdx++;
				continue;
			}

			break;
		}

		if (hoisted.length > 0) {
			preambleParts.push(hoisted.join("\n"));
			lineOffset += pIdx;
			remainingLines = remainingLines.slice(pIdx);
			remainingText = remainingLines.join("\n");
		}
	}

	const renderOptions: RenderOptions = {
		wrap: "auto",
		captureLog: true,
	};
	if (Object.keys(texPackages).length > 0) {
		renderOptions.texPackages = texPackages;
	}
	if (tikzLibList.length > 0) {
		renderOptions.tikzLibraries = tikzLibList.join(",");
	}
	if (preambleParts.length > 0) {
		renderOptions.addToPreamble = preambleParts.join("\n");
	}
	if (twoPass) {
		renderOptions.twoPass = true;
	}

	return {
		bodySource: remainingText,
		renderOptions,
		lineOffset,
		presentation,
		nocache,
		raw,
	};
}
