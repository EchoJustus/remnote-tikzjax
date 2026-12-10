import { DEFAULT_DARK_BG_VAR } from "./svg-post";

const IMAGE_DOWN_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10l-3.1-3.1a2 2 0 0 0-2.814.014L6 21"/><path d="m14 19 3 3v-5.5"/><path d="m17 22 3-3"/><circle cx="9" cy="9" r="2"/></svg>`;

const LOADER_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>`;

const fontIndexCache = new WeakMap<Document, Map<string, string>>();

function collectFontRulesFromDoc(doc: Document, map: Map<string, string>): void {
	for (const sheet of Array.from(doc.styleSheets)) {
		let rules: CSSRuleList | null = null;
		try {
			rules = sheet.cssRules;
		} catch (_e) {
			continue;
		}
		if (!rules) continue;

		for (const rule of Array.from(rules)) {
			if (rule.type === CSSRule.FONT_FACE_RULE) {
				const fontRule = rule as CSSFontFaceRule;
				const family = fontRule.style
					.getPropertyValue("font-family")
					.replace(/['"]/g, "")
					.trim();
				if (family && !map.has(family)) {
					map.set(family, fontRule.cssText);
				}
			}
		}
	}
}

export function getFontFaceCssForFamilies(
	families: Set<string>,
	ownerDoc: Document
): string {
	if (families.size === 0) return "";

	let index = fontIndexCache.get(ownerDoc);
	if (!index || index.size === 0) {
		index = new Map<string, string>();
		collectFontRulesFromDoc(ownerDoc, index);
		if (typeof document !== "undefined" && document !== ownerDoc) {
			try {
				collectFontRulesFromDoc(document, index);
			} catch (_e) {
				// Ignore cross-origin frame access errors
			}
		}
		if (index.size > 0) {
			fontIndexCache.set(ownerDoc, index);
		}
	}

	let css = "";
	families.forEach((family) => {
		const ruleText = index!.get(family);
		if (ruleText) css += ruleText + "\n";
	});
	return css;
}

export function invalidateFontRuleCache(doc?: Document): void {
	if (doc) {
		fontIndexCache.delete(doc);
	}
}

function resolveBackgroundColor(svgEl: SVGSVGElement): string {
	const doc = svgEl.ownerDocument;
	const win = doc.defaultView || window;
	const candidates = [
		"--tikz-bg",
		"--background-primary",
		"--ls-primary-background-color",
		"--rn-clr-background-primary",
	];

	for (const target of [doc.body, doc.documentElement].filter(Boolean) as Element[]) {
		const style = win.getComputedStyle(target);
		for (const prop of candidates) {
			const val = (style.getPropertyValue(prop) || "").trim();
			if (val && val !== "transparent" && val !== "rgba(0, 0, 0, 0)") {
				return val;
			}
		}
	}

	let cursor: HTMLElement | null = svgEl.parentElement;
	while (cursor) {
		const bg = (win.getComputedStyle(cursor).backgroundColor || "").trim();
		if (bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") {
			return bg;
		}
		cursor = cursor.parentElement;
	}

	const prefersDark =
		typeof win.matchMedia === "function" &&
		win.matchMedia("(prefers-color-scheme: dark)").matches;
	return prefersDark ? "#1e1e1e" : "#ffffff";
}

export interface CopyPngOptions {
	scale?: number;
	maxCanvasSide?: number;
	allowDownloadFallback?: boolean;
	downloadFilename?: string;
}

/**
 * Rasterizes a rendered TikZ SVG element into a high-DPI PNG (inlining used @font-face
 * rules and resolving theme colors so isolated image decoding preserves math & CJK glyphs)
 * and copies it to the system clipboard. Falls back to triggering a `.png` download if
 * sandboxed iframe clipboard permissions block `navigator.clipboard.write`.
 */
export async function copyTikzSvgAsPng(
	svgEl: SVGSVGElement,
	options: CopyPngOptions = {}
): Promise<"clipboard" | "download"> {
	const ownerDoc = svgEl.ownerDocument;
	const win = ownerDoc.defaultView || window;
	const clone = svgEl.cloneNode(true) as SVGSVGElement;

	const usedFamilies = new Set<string>();
	svgEl.querySelectorAll("[font-family]").forEach((node) => {
		const fam = node.getAttribute("font-family");
		if (fam) usedFamilies.add(fam.replace(/['"]/g, "").trim());
	});

	const fontCss = getFontFaceCssForFamilies(usedFamilies, ownerDoc);
	if (fontCss) {
		const styleEl = ownerDoc.createElementNS("http://www.w3.org/2000/svg", "style");
		styleEl.textContent = fontCss;
		clone.insertBefore(styleEl, clone.firstChild);
	}

	const computed = win.getComputedStyle(svgEl);
	const textColor = (computed.color || "#000000").trim();
	const bgColor = resolveBackgroundColor(svgEl);

	let svgString = new XMLSerializer().serializeToString(clone);
	svgString = svgString
		.split("currentColor")
		.join(textColor)
		.split(DEFAULT_DARK_BG_VAR)
		.join(bgColor)
		.replace(/var\(--background-primary\)/g, bgColor)
		.replace(/var\(--ls-primary-background-color\)/g, bgColor)
		.replace(/var\(--rn-clr-background-primary\)/g, bgColor);

	const vb = svgEl.viewBox && svgEl.viewBox.baseVal;
	const rect = svgEl.getBoundingClientRect();
	const width =
		parseFloat(svgEl.getAttribute("width") || "") ||
		(vb && vb.width) ||
		rect.width ||
		300;
	const height =
		parseFloat(svgEl.getAttribute("height") || "") ||
		(vb && vb.height) ||
		rect.height ||
		150;

	let scale = options.scale ?? 3;
	const maxSide = options.maxCanvasSide ?? 8192;
	const longest = Math.max(width, height);
	if (longest * scale > maxSide) {
		scale = maxSide / longest;
	}

	const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
	const url = URL.createObjectURL(svgBlob);

	let pngBlob: Blob;
	try {
		const img = new Image();
		img.width = width;
		img.height = height;
		img.src = url;

		try {
			await img.decode();
		} catch (_e) {
			await new Promise<void>((resolve, reject) => {
				img.onload = () => resolve();
				img.onerror = () => reject(new Error("Failed to decode SVG image"));
			});
		}

		await new Promise((resolve) => setTimeout(resolve, 30));

		const canvas = ownerDoc.createElement("canvas");
		canvas.width = Math.max(1, Math.ceil(width * scale));
		canvas.height = Math.max(1, Math.ceil(height * scale));

		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("Cannot create 2D canvas context");

		ctx.fillStyle = bgColor;
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.setTransform(scale, 0, 0, scale, 0, 0);
		ctx.drawImage(img, 0, 0, width, height);

		pngBlob = await new Promise<Blob>((resolve, reject) => {
			canvas.toBlob((blob) => {
				if (blob) resolve(blob);
				else reject(new Error("PNG encoding failed"));
			}, "image/png");
		});
	} finally {
		URL.revokeObjectURL(url);
	}

	const clipboards = [
		win.navigator?.clipboard,
		typeof navigator !== "undefined" ? navigator.clipboard : undefined,
	].filter(Boolean) as Clipboard[];

	let lastErr: unknown = null;
	const ClipboardItemCtor =
		(win as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem ||
		(typeof ClipboardItem !== "undefined" ? ClipboardItem : undefined);

	if (ClipboardItemCtor) {
		for (const cb of clipboards) {
			if (typeof cb.write !== "function") continue;
			try {
				await cb.write([
					new ClipboardItemCtor({
						"image/png": Promise.resolve(pngBlob) as unknown as Blob,
					}),
				]);
				return "clipboard";
			} catch (err) {
				lastErr = err;
			}
		}
	}

	if (options.allowDownloadFallback !== false) {
		const dlUrl = URL.createObjectURL(pngBlob);
		try {
			const link = ownerDoc.createElement("a");
			link.href = dlUrl;
			link.download = options.downloadFilename || "tikz-diagram.png";
			ownerDoc.body.appendChild(link);
			link.click();
			link.remove();
			return "download";
		} finally {
			setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
		}
	}

	throw lastErr instanceof Error
		? lastErr
		: new Error("Clipboard write unavailable in this environment");
}

export interface AttachCopyButtonOptions extends CopyPngOptions {
	onNotice?: (message: string, isError?: boolean) => void;
	tooltip?: string;
}

export function attachCopyPngButton(
	containerEl: HTMLElement,
	options: AttachCopyButtonOptions = {}
): HTMLElement {
	const ownerDoc = containerEl.ownerDocument;
	const existing = containerEl.querySelector(":scope > .tikz-copy-button") as HTMLElement | null;
	if (existing) return existing;

	const btn = ownerDoc.createElement("button");
	btn.type = "button";
	btn.className = "tikz-copy-button";
	const label = options.tooltip || "Copy as PNG";
	btn.setAttribute("aria-label", label);
	btn.setAttribute("title", label);
	btn.innerHTML = IMAGE_DOWN_ICON_SVG;

	const notify =
		options.onNotice ||
		((msg: string, isError?: boolean) => {
			if (isError) console.error("[TikZJax CJK]", msg);
		});

	btn.addEventListener("click", async (e) => {
		e.preventDefault();
		e.stopPropagation();

		const svg = containerEl.querySelector("svg") as SVGSVGElement | null;
		if (!svg) {
			notify("Diagram is still rendering, please try again in a moment.", true);
			return;
		}

		btn.innerHTML = LOADER_ICON_SVG;
		btn.classList.add("tikz-copy-button--busy");
		try {
			const mode = await copyTikzSvgAsPng(svg, options);
			if (mode === "clipboard") {
				notify("Copied PNG to clipboard");
			} else {
				notify("Clipboard restricted by sandbox — downloaded PNG instead");
			}
		} catch (err) {
			const detail = err instanceof Error ? err.message : String(err);
			console.error("[TikZJax CJK] Copy PNG failed:", err);
			notify(`Copy failed: ${detail}`, true);
		} finally {
			btn.classList.remove("tikz-copy-button--busy");
			btn.innerHTML = IMAGE_DOWN_ICON_SVG;
		}
	});

	containerEl.appendChild(btn);
	return btn;
}
