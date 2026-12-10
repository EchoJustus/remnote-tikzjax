import { optimize } from "../assets/svgo.browser.js";
import { restoreCjkInSvg } from "./cjk";

export const DEFAULT_DARK_BG_VAR =
	"var(--tikz-bg, var(--background-primary, var(--ls-primary-background-color, var(--rn-clr-background-primary, #ffffff))))";

export interface SvgPostProcessOptions {
	invertColorsInDarkMode?: boolean;
	darkModeBgCss?: string;
}

/**
 * Replaces explicit black/white strokes and fills in TikZ SVG output so axes, arrows,
 * and backgrounds adapt automatically to host dark themes.
 */
export function colorSvgInDarkMode(
	svg: string,
	bgCssExpr: string = DEFAULT_DARK_BG_VAR
): string {
	return svg
		.replace(/("#000"|"black")/g, `"currentColor"`)
		.replace(/("#fff"|"white")/g, `"${bgCssExpr}"`);
}

/**
 * Optimizes SVG via SVGO (`cleanupIDs: false` avoids ID collisions across multiple diagrams).
 */
export function optimizeSvg(svg: string): string {
	const result = optimize(svg, {
		plugins: [
			{
				name: "preset-default",
				params: {
					overrides: {
						cleanupIDs: false,
					},
				},
			},
		],
	}) as { data?: string };

	return result.data ?? svg;
}

/**
 * Deterministic post-processing pipeline:
 * 1. Dark-mode color adaptation (on pure ASCII SVG)
 * 2. SVGO structural optimization (fixes misaligned text nodes on mobile)
 * 3. CJK placeholder restoration
 */
export function postProcessTikzSvg(
	rawSvgOuterHtml: string,
	cjkMap: string[],
	options: SvgPostProcessOptions = {}
): string {
	let svg = rawSvgOuterHtml;

	if (options.invertColorsInDarkMode !== false) {
		svg = colorSvgInDarkMode(svg, options.darkModeBgCss ?? DEFAULT_DARK_BG_VAR);
	}

	svg = optimizeSvg(svg);

	if (cjkMap.length > 0) {
		svg = restoreCjkInSvg(svg, cjkMap).svgContent;
	}

	return svg;
}
