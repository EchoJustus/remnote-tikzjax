export type {
	CachedArtifact,
	ColorMode,
	Diagnostic,
	EngineCapabilities,
	EngineInventory,
	RenderOptions,
	RenderTimings,
	TexErrorKind,
} from "./types";
export { InterruptedError, TexError } from "./types";

export {
	isNativeUnicode,
	NATIVE_UNICODE_RANGES,
} from "../engine-src/native-unicode";

export type { ParsedTikzDirectives } from "./directives";
export { parseTikzInput } from "./directives";

export { tidyTikzSource } from "./tidy";

export type { NonWesternFontPreset } from "./fonts";
export {
	applyNonWesternFontToSvg,
	NON_WESTERN_FONT_STACKS,
	NON_WESTERN_TEXT_CLASS,
	resolveNonWesternFontStack,
} from "./fonts";

export type { FreezeOptions } from "./svg/freeze";
export { freezeSvg } from "./svg/freeze";

export type { AttachCopyButtonOptions, CopyPngOptions } from "./png-export";
export {
	attachCopyPngButton,
	copyTikzSvgAsPng,
	exportTikzSvgStandalone,
	getFontFaceCssForFamilies,
	invalidateFontRuleCache,
} from "./png-export";

export { getEngineInventory, restartTikzEngine } from "./worker-client";

export type { RenderTikzOptions, SvgPostProcessOptions } from "./engine";
export {
	clearCachedTikzSvgs,
	compileTikzToHtml,
	loadTikzJaxInDocument,
	renderTikzBlock,
	unloadTikzJaxFromDocument,
} from "./engine";
