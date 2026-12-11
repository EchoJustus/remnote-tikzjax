import { NON_WESTERN_FONT_STACKS, NON_WESTERN_TEXT_CLASS } from '../fonts';
import type { Stage } from './pipeline';

/**
 * SVG optimisation. See internal/DESIGN.md §7.3.
 *
 * Three modes, and the interesting one is `targeted`.
 *
 * The shipped plugin runs SVGO's `preset-default` over every diagram, on the main thread, for one
 * documented reason: it fixes misaligned text on mobile (upstream #6). That is a 2022 issue with
 * zero comments and no reproducer, and paying 8–270 ms per diagram plus 587 KB of bundle for it is
 * a poor trade if a 40-line transform does the same job. But we will not delete SVGO on a guess
 * either — `preset` stays the default until #6 is reproduced on a real device against a fixture.
 *
 * Both known regressions in the shipped configuration are fixed here:
 *   - `removeViewBox` is enabled by preset-default and strips the attribute the whole geometry
 *     correction depends on;
 *   - `cleanupNumericValues` converts pt→px whenever the string comes out shorter, so
 *     `width="113.386pt" height="56.693pt"` silently becomes `151.181`/`75.591` (×4/3) — and for
 *     `100.0pt`/`50.00000pt` it converts only the HEIGHT, breaking the aspect ratio (#12 #42 #50 #66).
 */

export type OptimizeMode = 'preset' | 'targeted' | 'off';

// -------------------------------------------------------------------------------------------
// The targeted transform

const TRANSFORM_CHAIN =
	/^\s*scale\(\s*-1\s*,?\s*1\s*\)\s*translate\(([^)]*)\)\s*scale\(\s*-1\s*,?\s*-1\s*\)\s*$/;

function hasInlineFontFamily(style: string): boolean {
	for (const decl of style.split(';')) {
		const colon = decl.indexOf(':');
		if (colon < 0) continue;
		if (decl.slice(0, colon).trim().toLowerCase() === 'font-family') {
			return true;
		}
	}
	return false;
}

/**
 * Promote SVG `font-family` presentation attributes into inline `style="font-family: ..."`
 * while keeping the attribute intact for font subsetting (`freezeSvg`), and tag bridged
 * non-Western (`font-family="sans-serif"`) text nodes with `.tz-cjk-text` so global or
 * per-diagram non-Western font configurations apply uniformly to both SVG and PNG export.
 *
 * Per CSS Cascading and Inheritance Level 4 §6.4, SVG presentation attributes are treated as
 * Presentational Hints and lose to ALL Author Origin rules — even zero-specificity selectors
 * such as `:where(:lang(zh-Hans)) { font-family: ... }`. Because v2 BaKoMa math fonts map glyphs
 * to Private Use Area codepoints (`U+F000..U+F0FF`), any host CSS rule matching `<text>` turns
 * math formulas into tofu boxes (`▯`) unless `font-family` is locked in inline `style`.
 */
export function lockFontFamilies(doc: Document): void {
	for (const el of Array.from(doc.querySelectorAll('[font-family]'))) {
		const family = (el.getAttribute('font-family') ?? '').trim();
		if (!family) continue;

		const isBridgedNonWestern = family.toLowerCase() === 'sans-serif';
		if (isBridgedNonWestern) {
			const prevClass = (el.getAttribute('class') ?? '').trim();
			if (!prevClass.split(/\s+/).includes(NON_WESTERN_TEXT_CLASS)) {
				el.setAttribute(
					'class',
					prevClass ? `${prevClass} ${NON_WESTERN_TEXT_CLASS}` : NON_WESTERN_TEXT_CLASS
				);
			}
		}

		const existingStyle = (el.getAttribute('style') ?? '').trim();
		if (existingStyle && hasInlineFontFamily(existingStyle)) continue;

		const resolved = isBridgedNonWestern ? NON_WESTERN_FONT_STACKS.serif : family;
		const nextStyle = existingStyle
			? `${existingStyle.replace(/;\s*$/, '')}; font-family: ${resolved}`
			: `font-family: ${resolved}`;
		el.setAttribute('style', nextStyle);
	}
}

/**
 * Collapse dvi2html's text-group transform into a single matrix, drop `alignment-baseline`,
 * and lock `font-family` in inline `style` against host stylesheet overrides.
 *
 * `alignment-baseline` is not valid on `<text>` per the SVG spec (it applies to `<tspan>` and
 * friends), and it is precisely where WebKit and Blink disagree — the most plausible mechanism
 * behind #6's misaligned mobile text. Removing it is the fix; collapsing the transform chain is
 * the cheap byte win that comes with walking the tree anyway.
 *
 * Implemented as arithmetic on the transform ATTRIBUTE STRING, deliberately, not via
 * `SVGTransformList.consolidate()`: neither jsdom nor happy-dom implements `consolidate`, so a
 * DOM-based version could not be tested in Node at all — and an untestable transform on the hot
 * path is how you ship a subtly wrong diagram to everyone.
 */
export function targetedTransform(doc: Document): void {
	for (const text of Array.from(doc.getElementsByTagName('text'))) {
		text.removeAttribute('alignment-baseline');
	}

	lockFontFamilies(doc);

	for (const el of Array.from(doc.querySelectorAll('[transform]'))) {
		const value = el.getAttribute('transform');
		if (value === null) continue;

		const m = TRANSFORM_CHAIN.exec(value);
		if (!m) continue;

		const parts = (m[1] ?? '')
			.split(/[\s,]+/)
			.filter(Boolean)
			.map(Number);
		const [a = 0, b = 0] = parts;
		if (!Number.isFinite(a) || !Number.isFinite(b)) continue;

		// scale(-1,1) · translate(a,b) · scale(-1,-1)  ==  matrix(1, 0, 0, -1, -a, b)
		el.setAttribute('transform', `matrix(1 0 0 -1 ${trim(-a)} ${trim(b)})`);
	}
}

/** Drops the trailing zeros JSON-ish number formatting leaves behind, without losing precision. */
function trim(n: number): string {
	return String(Number(n.toFixed(6)));
}

// -------------------------------------------------------------------------------------------
// SVGO

/**
 * Overrides for SVGO's `preset-default`. Every one of these is a live regression in the shipped
 * plugin, not a preference.
 *
 * `cleanupIds` is spelled with a lowercase `d` in SVGO 3+; it was `cleanupIDs` in v2. The shipped
 * plugin passes `cleanupIDs: false` against a vendored v2, which is correct there and becomes a
 * SILENT NO-OP on any upgrade — re-minifying ids to `a`, `b`, `c` and reintroducing #12 across
 * every diagram in a note. A unit test asserts ids are unchanged after optimize(), which is the
 * guard against that rename landmine in either direction.
 */
export const SVGO_OVERRIDES = {
	cleanupIds: false,
	removeViewBox: false,
	removeTitle: false,
	removeDesc: false,
	cleanupNumericValues: { convertToPx: false },
	convertPathData: { floatPrecision: 5 },
} as const;

export interface SvgoLike {
	optimize(svg: string, config: unknown): { data?: string; error?: string };
}

/**
 * SVGO operates on a string, not a DOM, so it cannot be a `Stage` over the parsed document. It is
 * applied by the caller around the DOM stages instead; this wraps the call so the failure shapes
 * are handled in one place.
 *
 * SVGO v2 returns `{ error }` with NO `.data` on a parse failure. The shipped plugin reads `.data`
 * behind a `@ts-ignore`, so a failed optimisation writes the literal string `"undefined"` into the
 * note.
 */
export function optimizeString(svgo: SvgoLike, svg: string): string {
	const result = svgo.optimize(svg, {
		plugins: [{ name: 'preset-default', params: { overrides: SVGO_OVERRIDES } }],
	});
	if (typeof result.data !== 'string' || result.data.length === 0) {
		throw new Error(`SVGO returned no output${result.error ? `: ${result.error}` : ''}`);
	}
	return result.data;
}

/** The targeted transform as a pipeline stage. Skippable: a failure degrades, it does not block. */
export function targetedStage(): Stage {
	return {
		name: 'optimize',
		run: targetedTransform,
	};
}
