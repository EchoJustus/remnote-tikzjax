export type { CjkPreprocessResult } from "./cjk";
export {
	computeEmWidth,
	escapeXmlText,
	preprocessCjkForTikz,
	restoreCjkInSvg,
} from "./cjk";

export { tidyTikzSource } from "./tidy";

export type { SvgPostProcessOptions } from "./svg-post";
export {
	DEFAULT_DARK_BG_VAR,
	colorSvgInDarkMode,
	optimizeSvg,
	postProcessTikzSvg,
} from "./svg-post";

export type { AttachCopyButtonOptions, CopyPngOptions } from "./png-export";
export {
	attachCopyPngButton,
	copyTikzSvgAsPng,
	getFontFaceCssForFamilies,
	invalidateFontRuleCache,
} from "./png-export";

export type { RenderTikzOptions } from "./engine";
export {
	clearCachedTikzSvgs,
	compileTikzToHtml,
	loadTikzJaxInDocument,
	renderTikzBlock,
	unloadTikzJaxFromDocument,
} from "./engine";
