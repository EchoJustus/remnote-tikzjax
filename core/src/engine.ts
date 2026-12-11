import {
	clearAllCaches,
	computeCacheKey,
	getCachedArtifact,
	setCachedArtifact,
} from "./cache";
import { parseTikzInput } from "./directives";
import {
	applyNonWesternFontToSvg,
	type NonWesternFontPreset,
	resolveNonWesternFontStack,
} from "./fonts";
import { explain, type TexFailure } from "./hints";
import {
	attachCopyPngButton,
	type AttachCopyButtonOptions,
	invalidateFontRuleCache,
} from "./png-export";
import {
	applyInkBoundsTo,
	formatNumber,
	formatViewBox,
	type InkBounds,
	parseViewBox,
} from "./svg/geometry";
import { stampIds } from "./svg/ids";
import { visibleBox } from "./svg/measure";
import { PipelineError, runPipeline } from "./svg/pipeline";
import { parseSvg, serializeSvg } from "./svg/serialize";
import { buildStages } from "./svg/stages";
import { tidyTikzSource } from "./tidy";
import { type CachedArtifact, InterruptedError, TexError } from "./types";
import { sharedWorkerCoordinator } from "./worker-client";

let mountNonceCounter = 0;

export interface SvgPostProcessOptions {
	invertColorsInDarkMode?: boolean;
	darkModeBgCss?: string;
}

export interface RenderTikzOptions extends SvgPostProcessOptions {
	preamble?: string;
	showConsole?: boolean;
	enableCopyButton?: boolean;
	copyButtonOptions?: AttachCopyButtonOptions;
	timeoutMs?: number;
	/**
	 * Global non-Western (CJK / bridged Unicode) font preset (`"serif" | "sans" | "kai" | "inherit"`)
	 * or CSS `font-family` stack applied uniformly to rendered SVGs and exported PNGs.
	 */
	cjkFontFamily?: NonWesternFontPreset | string;
	/**
	 * Optional custom CSS `font-family` stack that overrides `cjkFontFamily` when non-empty
	 * (unless a diagram explicitly specifies `%!tikz cjk-font=...`).
	 */
	cjkFontCustom?: string;
}

export function loadTikzJaxInDocument(_doc: Document = document): void {
	// v2 executes TeX in an isolated WebAssembly Web Worker lazily on first compile;
	// no main-thread <script id="tikzjax"> injection or MutationObserver is required.
}

export function unloadTikzJaxFromDocument(doc: Document = document): void {
	invalidateFontRuleCache(doc);
}

export async function clearCachedTikzSvgs(): Promise<void> {
	await clearAllCaches();
	sharedWorkerCoordinator.resetSnapshots();
}

function tryMeasureSvgElement(svg: SVGSVGElement): InkBounds | null {
	try {
		const box = svg.querySelector("[clip-path]") === null ? svg.getBBox() : visibleBox(svg);
		if (!box) return null;
		if (!Number.isFinite(box.width) || !Number.isFinite(box.height)) return null;
		if (box.width <= 0 || box.height <= 0) return null;
		return { x: box.x, y: box.y, width: box.width, height: box.height };
	} catch {
		return null;
	}
}

async function measureInkWithFallback(
	svg: SVGSVGElement,
	ownerDoc: Document
): Promise<InkBounds | null> {
	try {
		if (ownerDoc.fonts?.ready) {
			await ownerDoc.fonts.ready;
		}
	} catch {
		// Ignore if document fonts API rejects
	}

	const direct = tryMeasureSvgElement(svg);
	if (direct) return direct;

	// If `svg` sits inside a `display: none` staging wrapper (e.g. clogem-press pre-reveal stage)
	// or a detached element, measure an offscreen visible clone so the 1-inch DVI frame shift is
	// always corrected before the diagram appears.
	const host = ownerDoc.body || ownerDoc.documentElement;
	if (!host) return null;

	const probeWrap = ownerDoc.createElement("div");
	probeWrap.style.cssText =
		"position:fixed;left:-99999px;top:-99999px;visibility:hidden;pointer-events:none;display:block;";
	const clone = svg.cloneNode(true) as SVGSVGElement;
	// Strip IDs inside the transient measurement clone so IDs never collide during the microtask
	clone.removeAttribute("id");
	clone.querySelectorAll("[id]").forEach((n) => {
		if (n.localName !== "clipPath") n.removeAttribute("id");
	});
	probeWrap.appendChild(clone);
	host.appendChild(probeWrap);
	try {
		return tryMeasureSvgElement(clone);
	} finally {
		probeWrap.remove();
	}
}

function buildProcessedTemplate(rawSvg: string, rawMode: boolean): CachedArtifact {
	const parsedDoc = parseSvg(rawSvg);
	const stages = buildStages({ optimize: "targeted" });
	const result = runPipeline(parsedDoc, stages, { raw: rawMode });
	const template = serializeSvg(result.doc);
	const vb = parseViewBox(result.doc.documentElement?.getAttribute("viewBox"));

	return {
		v: 2,
		template,
		viewBox: null,
		w: vb?.width ?? 0,
		h: vb?.height ?? 0,
		engineId: sharedWorkerCoordinator.engineId,
		createdAt: Date.now(),
		warn: result.warnings.length > 0 ? result.warnings.join("; ") : undefined,
	};
}

function renderErrorCard(
	containerEl: HTMLElement,
	rawSource: string,
	failure: TexFailure
): void {
	const ownerDoc = containerEl.ownerDocument;
	const diag = explain(failure, sharedWorkerCoordinator.capabilities);

	const card = ownerDoc.createElement("div");
	card.className = "tikzjax-error tikzjax-cjk-error";

	const headline = ownerDoc.createElement("div");
	headline.className = "tikzjax-error-message";
	const linePrefix = diag.line && diag.line > 0 ? `Line ${diag.line}: ` : "";
	headline.textContent = `${linePrefix}${diag.message}`;
	card.appendChild(headline);

	if (diag.hint) {
		const hintEl = ownerDoc.createElement("div");
		hintEl.className = "tikzjax-error-hint";
		hintEl.textContent = diag.hint;
		card.appendChild(hintEl);
	}

	if (diag.line && diag.line > 0) {
		const rawLines = rawSource.replace(/\r\n/g, "\n").split("\n");
		const culprit = rawLines[diag.line - 1];
		if (culprit !== undefined && culprit.trim() !== "") {
			const codeEl = ownerDoc.createElement("pre");
			codeEl.className = "tikzjax-error-source";
			codeEl.textContent = `${diag.line} | ${culprit}`;
			card.appendChild(codeEl);
		}
	}

	if (failure.log && failure.log.length > 0) {
		const details = ownerDoc.createElement("details");
		details.className = "tikzjax-error-log";
		const summary = ownerDoc.createElement("summary");
		summary.textContent = "Show TeX transcript";
		const pre = ownerDoc.createElement("pre");
		pre.textContent = failure.log.join("\n");
		details.appendChild(summary);
		details.appendChild(pre);
		card.appendChild(details);
	}

	containerEl.innerHTML = "";
	containerEl.appendChild(card);
}

/**
 * Renders a `tikz` source block inside `containerEl` using the v2 WebAssembly TeX Worker,
 * native `\DeclareUnicodeCharacter` CJK/Unicode layout, theme-neutral `.tz-paper-*` /
 * `currentColor` SVG pipeline, ink-bounds frame correction, IndexedDB caching, and optional
 * floating 3x HD PNG export button.
 */
export async function renderTikzBlock(
	containerEl: HTMLElement,
	rawSource: string,
	options: RenderTikzOptions = {}
): Promise<SVGSVGElement | null> {
	const ownerDoc = containerEl.ownerDocument;
	containerEl.classList.add("tikzjax-container", "tikzjax-cjk-container");

	if (options.darkModeBgCss) {
		containerEl.style.setProperty("--tikz-bg", options.darkModeBgCss);
	}

	const tidied = tidyTikzSource(rawSource);
	if (!tidied) {
		renderErrorCard(containerEl, rawSource, {
			kind: "empty-source",
			message: "Empty TikZ block",
		});
		return null;
	}

	const parsed = parseTikzInput(tidied, options.preamble);
	if (!parsed.bodySource.trim()) {
		renderErrorCard(containerEl, rawSource, {
			kind: "empty-source",
			message: "Empty TikZ block",
		});
		return null;
	}

	const optionsJson = JSON.stringify(parsed.renderOptions);
	const cacheKey = computeCacheKey(
		sharedWorkerCoordinator.engineId,
		parsed.bodySource,
		optionsJson,
		parsed.raw
	);

	let artifact: CachedArtifact | null = parsed.nocache
		? null
		: await getCachedArtifact(cacheKey);

	if (!artifact) {
		try {
			const compiled = await sharedWorkerCoordinator.enqueue(
				parsed.bodySource,
				parsed.renderOptions,
				options.timeoutMs ?? 30_000,
				options.showConsole === true
			);
			artifact = buildProcessedTemplate(compiled.svg, parsed.raw);
			if (!parsed.nocache) {
				void setCachedArtifact(cacheKey, artifact);
			}
		} catch (err) {
			if (err instanceof InterruptedError) {
				return null;
			}
			if (err instanceof TexError) {
				const mappedLine =
					err.line !== undefined && err.line > 0
						? err.line + parsed.lineOffset
						: err.line;
				renderErrorCard(containerEl, tidied, {
					kind: err.kind,
					message: err.message,
					firstError: err.firstError,
					line: mappedLine,
					log: err.log,
				});
				return null;
			}
			if (err instanceof PipelineError) {
				renderErrorCard(containerEl, tidied, {
					kind: "pipeline",
					message: err.message,
				});
				return null;
			}
			const detail = err instanceof Error ? err.message : String(err);
			renderErrorCard(containerEl, tidied, {
				kind: "tex-error",
				message: detail,
			});
			return null;
		}
	}

	// Apply color mode & presentation directives
	const effectiveColorMode =
		parsed.presentation.colors ??
		(options.invertColorsInDarkMode === false ? "preserve" : "adapt");

	containerEl.classList.remove("is-preserve", "is-paper", "is-invert");
	if (effectiveColorMode !== "adapt") {
		containerEl.classList.add(`is-${effectiveColorMode}`);
	}

	if (parsed.presentation.align) {
		containerEl.setAttribute("data-align", parsed.presentation.align);
	}
	if (parsed.presentation.width) {
		containerEl.style.width = parsed.presentation.width;
	}
	if (parsed.presentation.maxWidth) {
		containerEl.style.maxWidth = parsed.presentation.maxWidth;
	}

	const nonce = String(++mountNonceCounter);
	const stampedMarkup = stampIds(artifact.template, nonce);
	const fragment = ownerDoc.createRange().createContextualFragment(stampedMarkup);
	const svg = fragment.querySelector("svg") as SVGSVGElement | null;
	if (!svg) {
		renderErrorCard(containerEl, tidied, {
			kind: "empty-output",
			message: "Rendered markup contained no <svg> element.",
		});
		return null;
	}

	svg.setAttribute("role", "img");
	if (!svg.hasAttribute("aria-label")) {
		svg.setAttribute("aria-label", "TikZ diagram");
	}
	if (effectiveColorMode === "preserve") {
		// Also pin direct inline color/fill fallback so standalone SVGs extracted via innerHTML
		// (e.g. Logseq macro slots) honour preserve mode without needing an outer class.
		svg.style.color = "#000000";
	}

	const resolvedCjkFont = resolveNonWesternFontStack(
		parsed.presentation.cjkFont ?? options.cjkFontFamily,
		containerEl,
		parsed.presentation.cjkFont ? undefined : options.cjkFontCustom
	);
	applyNonWesternFontToSvg(svg, resolvedCjkFont);
	svg.setAttribute("data-cjk-font", resolvedCjkFont);

	containerEl.innerHTML = "";
	containerEl.appendChild(svg);

	// Apply cached or newly measured ink bounding box (correcting dvi2html's -72pt 1-inch shift)
	const cachedBox = parseViewBox(artifact.viewBox);
	if (cachedBox) {
		try {
			applyInkBoundsTo(svg, cachedBox);
		} catch {
			// Keep default frame if degenerate
		}
	} else {
		const measured = await measureInkWithFallback(svg, ownerDoc);
		if (measured) {
			try {
				applyInkBoundsTo(svg, measured);
				const updated: CachedArtifact = {
					...artifact,
					viewBox: formatViewBox(measured),
					w: measured.width,
					h: measured.height,
				};
				artifact = updated;
				if (!parsed.nocache) {
					void setCachedArtifact(cacheKey, updated);
				}
			} catch {
				// Keep default frame if degenerate
			}
		}
	}

	if (parsed.presentation.scale && parsed.presentation.scale !== 1) {
		const baseWidth =
			artifact.w > 0
				? artifact.w
				: (parseViewBox(svg.getAttribute("viewBox"))?.width ?? 0);
		if (baseWidth > 0) {
			svg.style.width = `${formatNumber(baseWidth * parsed.presentation.scale)}pt`;
			svg.style.height = "auto";
		}
	}

	if (options.enableCopyButton !== false) {
		attachCopyPngButton(containerEl, options.copyButtonOptions);
	}

	return svg;
}

/**
 * Compiles TikZ source inside an offscreen container in `workDoc` (e.g. Logseq's
 * background plugin iframe) and returns the finished SVG/error HTML string ready
 * to be injected into another document/slot.
 */
export async function compileTikzToHtml(
	workDoc: Document,
	rawSource: string,
	options: RenderTikzOptions = {}
): Promise<string> {
	const staging = workDoc.createElement("div");
	staging.style.cssText =
		"position:fixed;left:-99999px;top:-99999px;visibility:hidden;pointer-events:none;";
	(workDoc.body || workDoc.documentElement).appendChild(staging);

	try {
		await renderTikzBlock(staging, rawSource, {
			...options,
			enableCopyButton: false,
		});
		return staging.innerHTML;
	} finally {
		staging.remove();
	}
}
