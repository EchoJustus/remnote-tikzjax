import * as localForage from "localforage";
import tikzjaxJs from "inline:../assets/tikzjax.js";
import { preprocessCjkForTikz } from "./cjk";
import { tidyTikzSource } from "./tidy";
import { postProcessTikzSvg, SvgPostProcessOptions } from "./svg-post";
import { attachCopyPngButton, AttachCopyButtonOptions, invalidateFontRuleCache } from "./png-export";

const TIKZJAX_SCRIPT_ID = "tikzjax";

/**
 * Sandboxed iframes without `allow-same-origin` (e.g. RemNote default widgets) throw
 * `SecurityError` when accessing `window.localStorage` / `window.indexedDB`, which
 * would cause bundled localForage `getItem()` inside `tikzjax.js` to reject.
 * Installing an in-memory `Storage` fallback keeps TikZJax running smoothly.
 */
function ensureStorageAccessible(win: Window): void {
	let blocked = false;
	try {
		const ls = win.localStorage;
		if (!ls) blocked = true;
		else ls.getItem("__tikzjax_cjk_probe__");
	} catch (_e) {
		blocked = true;
	}

	if (!blocked) return;

	const store = new Map<string, string>();
	const memoryStorage: Storage = {
		get length() {
			return store.size;
		},
		clear() {
			store.clear();
		},
		getItem(key: string) {
			return store.has(key) ? store.get(key)! : null;
		},
		key(index: number) {
			return Array.from(store.keys())[index] ?? null;
		},
		removeItem(key: string) {
			store.delete(key);
		},
		setItem(key: string, value: string) {
			store.set(String(key), String(value));
		},
	};

	try {
		Object.defineProperty(win, "localStorage", {
			configurable: true,
			value: memoryStorage,
		});
	} catch (_e) {
		// Ignore if host locks Window descriptor
	}
}

export function loadTikzJaxInDocument(doc: Document = document): void {
	if (doc.getElementById(TIKZJAX_SCRIPT_ID)) return;

	const win = doc.defaultView || window;
	ensureStorageAccessible(win);

	const scriptEl = doc.createElement("script");
	scriptEl.id = TIKZJAX_SCRIPT_ID;
	scriptEl.type = "text/javascript";
	scriptEl.textContent = tikzjaxJs;
	(doc.body || doc.documentElement).appendChild(scriptEl);
}

export function unloadTikzJaxFromDocument(doc: Document = document): void {
	const scriptEl = doc.getElementById(TIKZJAX_SCRIPT_ID);
	if (scriptEl) {
		scriptEl.remove();
	}
	invalidateFontRuleCache(doc);
}

export async function clearCachedTikzSvgs(): Promise<void> {
	try {
		localForage.config({ name: "TikzJax", storeName: "svgImages" });
		await localForage.clear();
	} catch (err) {
		// Fallback to direct IndexedDB deletion if localForage isn't available in context
		if (typeof indexedDB !== "undefined") {
			await new Promise<void>((resolve, reject) => {
				const req = indexedDB.deleteDatabase("TikzJax");
				req.onsuccess = () => resolve();
				req.onerror = () => reject(req.error || err);
				req.onblocked = () => resolve();
			});
			return;
		}
		throw err;
	}
}

export interface RenderTikzOptions extends SvgPostProcessOptions {
	showConsole?: boolean;
	enableCopyButton?: boolean;
	copyButtonOptions?: AttachCopyButtonOptions;
	timeoutMs?: number;
}

/**
 * Renders a `tikz` source block inside `containerEl` (whose `ownerDocument` has
 * TikZJax loaded), deterministically post-processes dark-mode colors, SVGO, and CJK
 * text restoration, and optionally mounts the floating Copy-as-PNG button.
 */
export function renderTikzBlock(
	containerEl: HTMLElement,
	rawSource: string,
	options: RenderTikzOptions = {}
): Promise<SVGSVGElement | null> {
	const ownerDoc = containerEl.ownerDocument;
	loadTikzJaxInDocument(ownerDoc);

	containerEl.classList.add("tikzjax-cjk-container");

	const { preprocessedSource, cjkMap } = preprocessCjkForTikz(rawSource);
	const tidiedSource = tidyTikzSource(preprocessedSource);

	return new Promise<SVGSVGElement | null>((resolve) => {
		let settled = false;
		let observer: MutationObserver | null = null;
		let timer: ReturnType<typeof setTimeout> | null = null;

		const cleanup = () => {
			containerEl.removeEventListener("tikzjax-load-finished", onLoadFinished as EventListener);
			if (observer) {
				observer.disconnect();
				observer = null;
			}
			if (timer) {
				clearTimeout(timer);
				timer = null;
			}
		};

		const finalizeSvg = (svgNode: Element) => {
			if (settled) return;
			settled = true;
			cleanup();

			const processedHtml = postProcessTikzSvg(svgNode.outerHTML, cjkMap, options);
			const fragment = ownerDoc.createRange().createContextualFragment(processedHtml);
			const nextSvg = fragment.firstElementChild as SVGSVGElement | null;
			if (nextSvg) {
				svgNode.replaceWith(nextSvg);
			}

			if (options.enableCopyButton !== false) {
				attachCopyPngButton(containerEl, options.copyButtonOptions);
			}

			resolve((containerEl.querySelector("svg") as SVGSVGElement | null) ?? nextSvg);
		};

		const onLoadFinished = (evt: Event) => {
			const target = evt.target as Element | null;
			const svg =
				target && target.tagName.toLowerCase() === "svg"
					? target
					: containerEl.querySelector("svg");
			if (svg && !svg.classList.contains("tikzjax-loader")) {
				finalizeSvg(svg);
			}
		};

		containerEl.addEventListener("tikzjax-load-finished", onLoadFinished as EventListener);

		// Watch for TeX compile failure fallback (<img src="//invalid.site/img-not-found.png"/>)
		observer = new MutationObserver(() => {
			if (settled) return;
			const errImg = containerEl.querySelector("img");
			if (errImg) {
				settled = true;
				cleanup();
				const errBox = ownerDoc.createElement("div");
				errBox.className = "tikzjax-cjk-error";
				errBox.style.cssText =
					"padding:8px 12px;border-radius:6px;border:1px solid rgba(220,38,38,0.4);color:#dc2626;font-size:13px;font-family:monospace;";
				errBox.textContent = "TikZ compilation error — check syntax or \\begin{document}...\\end{document}.";
				errImg.replaceWith(errBox);
				resolve(null);
			}
		});
		observer.observe(containerEl, { childList: true, subtree: true });

		const timeoutMs = options.timeoutMs ?? 60000;
		if (timeoutMs > 0) {
			timer = setTimeout(() => {
				if (!settled) {
					settled = true;
					cleanup();
					resolve(containerEl.querySelector("svg") as SVGSVGElement | null);
				}
			}, timeoutMs);
		}

		const script = ownerDoc.createElement("script");
		script.setAttribute("type", "text/tikz");
		if (options.showConsole !== false) {
			script.setAttribute("data-show-console", "true");
		}
		script.textContent = tidiedSource;
		// Defer appending <script type="text/tikz"> to the next macrotask so that if the
		// caller just inserted `containerEl` into the DOM in this turn, TikZJax's body
		// MutationObserver flushes `containerEl` first and does not match `script` twice
		// (once via `containerEl.getElementsByTagName("script")` and once via `addedNodes`).
		setTimeout(() => {
			if (!settled) {
				containerEl.appendChild(script);
			}
		}, 0);
	});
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
	loadTikzJaxInDocument(workDoc);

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
