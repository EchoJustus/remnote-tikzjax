/**
 * CJK & non-ASCII text preprocessing and SVG placeholder restoration.
 *
 * Native TikZJax bundles a basic Web2C LaTeX + Computer Modern setup without CJK fonts,
 * so non-ASCII glyphs would either fail compilation or be dropped.
 * We measure mixed half-width / full-width character runs, reserve accurate horizontal
 * space via `\makebox[<width>em][l]{OBSData<id>DataObs}`, and restore the original
 * Unicode text into the generated SVG once TikZJax finishes layout.
 */

export interface CjkPreprocessResult {
	preprocessedSource: string;
	cjkMap: string[];
}

const NON_ASCII_NON_WS_REGEX = /[^\x00-\x7F\s]+/g;

export function escapeXmlText(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;");
}

export function computeEmWidth(text: string): number {
	let emWidth = 0;
	for (let i = 0; i < text.length; i++) {
		const codePoint = text.charCodeAt(i);
		emWidth += codePoint > 255 ? 1 : 0.5;
	}
	return emWidth;
}

export function preprocessCjkForTikz(source: string): CjkPreprocessResult {
	const cjkMap: string[] = [];

	const preprocessedSource = source.replace(NON_ASCII_NON_WS_REGEX, (match) => {
		const id = cjkMap.length;
		cjkMap.push(match);
		const emWidth = computeEmWidth(match);
		return `\\makebox[${emWidth}em][l]{OBSData${id}DataObs}`;
	});

	return { preprocessedSource, cjkMap };
}

export function restoreCjkInSvg(
	svgContent: string,
	cjkMap: string[]
): { svgContent: string; hasReplaced: boolean } {
	if (cjkMap.length === 0) {
		return { svgContent, hasReplaced: false };
	}

	let next = svgContent;
	let hasReplaced = false;

	for (let index = 0; index < cjkMap.length; index++) {
		const placeholder = `OBSData${index}DataObs`;
		if (next.includes(placeholder)) {
			next = next.split(placeholder).join(escapeXmlText(cjkMap[index]));
			hasReplaced = true;
		}
	}

	return { svgContent: next, hasReplaced };
}
