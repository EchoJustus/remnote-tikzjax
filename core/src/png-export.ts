import { freezeSvg } from "./svg/freeze";

const IMAGE_DOWN_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10l-3.1-3.1a2 2 0 0 0-2.814.014L6 21"/><path d="m14 19 3 3v-5.5"/><path d="m17 22 3-3"/><circle cx="9" cy="9" r="2"/></svg>`;

const LOADER_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>`;

type FontSheetEntry = {
	cssText: string;
	sheetHref: string | null;
};

const fontIndexCache = new WeakMap<Document, Map<string, FontSheetEntry>>();
const inlinedRuleCache = new WeakMap<Document, Map<string, string>>();

function collectFontRulesFromDoc(doc: Document, map: Map<string, FontSheetEntry>): void {
	for (const sheet of Array.from(doc.styleSheets)) {
		let rules: CSSRuleList | null = null;
		try {
			rules = sheet.cssRules;
		} catch {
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
					map.set(family, {
						cssText: fontRule.cssText,
						sheetHref: sheet.href || doc.baseURI || null,
					});
				}
			}
		}
	}
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
	const bytes = new Uint8Array(buf);
	let binary = "";
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(binary);
}

function detectFontMime(rawUrl: string, cssText: string): string {
	const clean = rawUrl.split("?")[0]?.split("#")[0]?.toLowerCase() ?? "";
	if (clean.endsWith(".woff2") || /format\(\s*['"]?woff2['"]?\s*\)/i.test(cssText)) {
		return "font/woff2";
	}
	if (clean.endsWith(".woff") || /format\(\s*['"]?woff['"]?\s*\)/i.test(cssText)) {
		return "font/woff";
	}
	return "font/truetype;charset=utf-8";
}

async function ensureRuleHasDataUri(entry: FontSheetEntry): Promise<string> {
	if (entry.cssText.includes("data:")) {
		return entry.cssText;
	}
	const urlMatch = entry.cssText.match(/url\(\s*(['"]?)([^'")]+)\1\s*\)/i);
	if (!urlMatch || !urlMatch[2] || typeof fetch !== "function") {
		return entry.cssText;
	}
	try {
		const resolved = entry.sheetHref
			? new URL(urlMatch[2], entry.sheetHref).href
			: urlMatch[2];
		const resp = await fetch(resolved);
		if (!resp.ok) return entry.cssText;
		const b64 = arrayBufferToBase64(await resp.arrayBuffer());
		const mime = detectFontMime(urlMatch[2], entry.cssText);
		const dataUrl = `url("data:${mime};base64,${b64}")`;
		return entry.cssText.replace(urlMatch[0], dataUrl);
	} catch {
		return entry.cssText;
	}
}

export async function getFontFaceCssForFamilies(
	families: Set<string>,
	ownerDoc: Document
): Promise<string> {
	if (families.size === 0) return "";

	let index = fontIndexCache.get(ownerDoc);
	if (!index || index.size === 0) {
		index = new Map<string, FontSheetEntry>();
		collectFontRulesFromDoc(ownerDoc, index);
		if (typeof document !== "undefined" && document !== ownerDoc) {
			try {
				collectFontRulesFromDoc(document, index);
			} catch {
				// Ignore cross-origin frame access errors
			}
		}
		if (index.size > 0) {
			fontIndexCache.set(ownerDoc, index);
		}
	}

	let resolvedMap = inlinedRuleCache.get(ownerDoc);
	if (!resolvedMap) {
		resolvedMap = new Map<string, string>();
		inlinedRuleCache.set(ownerDoc, resolvedMap);
	}

	let css = "";
	for (const family of Array.from(families)) {
		let ruleText = resolvedMap.get(family);
		if (!ruleText) {
			const entry = index.get(family);
			if (entry) {
				ruleText = await ensureRuleHasDataUri(entry);
				resolvedMap.set(family, ruleText);
			}
		}
		if (ruleText) css += ruleText + "\n";
	}
	return css;
}

export function invalidateFontRuleCache(doc?: Document): void {
	if (doc) {
		fontIndexCache.delete(doc);
		inlinedRuleCache.delete(doc);
	}
}

function collectUsedFontFamilies(svgEl: SVGSVGElement): Set<string> {
	const used = new Set<string>();
	const addList = (raw: string | null) => {
		if (!raw) return;
		for (const part of raw.split(",")) {
			const clean = part.replace(/['"]/g, "").trim();
			if (clean) used.add(clean);
		}
	};

	addList(svgEl.getAttribute("font-family"));
	svgEl.querySelectorAll("[font-family], [style]").forEach((node) => {
		addList(node.getAttribute("font-family"));
		const style = node.getAttribute("style");
		if (style && style.includes("font-family")) {
			const m = /font-family\s*:\s*([^;]+)/i.exec(style);
			if (m?.[1]) addList(m[1]);
		}
	});
	return used;
}

function resolveBackgroundColor(svgEl: SVGSVGElement): string {
	const doc = svgEl.ownerDocument;
	const win = doc.defaultView || window;

	let cursor: HTMLElement | null = svgEl.parentElement;
	while (cursor) {
		const bg = (win.getComputedStyle(cursor).backgroundColor || "").trim();
		if (bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") {
			return bg;
		}
		cursor = cursor.parentElement;
	}

	const candidates = [
		"--tikz-paper",
		"--tikz-bg",
		"--mainBg",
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

	const prefersDark =
		typeof win.matchMedia === "function" &&
		win.matchMedia("(prefers-color-scheme: dark)").matches;
	return prefersDark ? "#1e1e1e" : "#ffffff";
}

/**
 * Produces a standalone, XML-valid (`xmlns` + `xmlns:xlink`), theme-resolved, and
 * `@font-face`-inlined SVG string from a rendered TikZ `<svg>` element using `freezeSvg`.
 */
export async function exportTikzSvgStandalone(
	svgEl: SVGSVGElement,
	options: { opaque?: boolean } = {}
): Promise<{ svgString: string; bgColor: string; textColor: string }> {
	const ownerDoc = svgEl.ownerDocument;
	const win = ownerDoc.defaultView || window;
	const computed = win.getComputedStyle(svgEl);
	const textColor = (computed.color || "#000000").trim();
	const bgColor = resolveBackgroundColor(svgEl);

	const usedFamilies = collectUsedFontFamilies(svgEl);
	const fontCss = await getFontFaceCssForFamilies(usedFamilies, ownerDoc);
	const rawMarkup = new XMLSerializer().serializeToString(svgEl);

	const svgString = freezeSvg(rawMarkup, {
		ink: textColor,
		paper: bgColor,
		opaque: options.opaque ?? true,
		fontCss,
	});

	return { svgString, bgColor, textColor };
}

export interface CopyPngOptions {
	scale?: number;
	maxCanvasSide?: number;
	allowDownloadFallback?: boolean;
	downloadFilename?: string;
}

/**
 * Rasterizes a rendered TikZ SVG element into a 3x high-DPI PNG (resolving `.tz-paper-*`
 * classes, subtree `currentColor`, XML namespaces, and inlining referenced WOFF2/TTF
 * `@font-face` rules so neither Computer Modern math glyphs nor CJK text ever drop)
 * and copies it to the system clipboard (falling back to `.png` download in restricted sandboxes).
 */
export async function copyTikzSvgAsPng(
	svgEl: SVGSVGElement,
	options: CopyPngOptions = {}
): Promise<"clipboard" | "download"> {
	const ownerDoc = svgEl.ownerDocument;
	const win = ownerDoc.defaultView || window;

	const { svgString, bgColor } = await exportTikzSvgStandalone(svgEl, { opaque: true });

	const vb = svgEl.viewBox && svgEl.viewBox.baseVal;
	const rect = svgEl.getBoundingClientRect();
	const width =
		rect.width ||
		parseFloat(svgEl.getAttribute("width") || "") ||
		(vb && vb.width) ||
		300;
	const height =
		rect.height ||
		parseFloat(svgEl.getAttribute("height") || "") ||
		(vb && vb.height) ||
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
		} catch {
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
			if (isError) console.error("[TikZJax]", msg);
		});

	btn.addEventListener("click", async (e) => {
		e.preventDefault();
		e.stopPropagation();

		const svg = containerEl.querySelector(
			"svg:not(.tikz-copy-button svg)"
		) as SVGSVGElement | null;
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
			console.error("[TikZJax] Copy PNG failed:", err);
			notify(`Copy failed: ${detail}`, true);
		} finally {
			btn.classList.remove("tikz-copy-button--busy");
			btn.innerHTML = IMAGE_DOWN_ICON_SVG;
		}
	});

	containerEl.appendChild(btn);
	return btn;
}
