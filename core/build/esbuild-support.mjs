/**
 * Shared esbuild helpers for bundling `@tikzjax/core` across Obsidian, Logseq, RemNote,
 * and `clogem-press` — works identically inside the `core-tikzjax-pro` monorepo (`../core`)
 * and inside standalone public repositories (`./core`).
 */
import fs from "node:fs";
import path from "node:path";
import { buildWorker, engineIsBuilt } from "./engine-assets.mjs";

export function resolveCoreDir(pkgDir) {
	const standalone = path.resolve(pkgDir, "core");
	if (fs.existsSync(standalone)) return standalone;
	return path.resolve(pkgDir, "../core");
}

let cachedWorkerBuildPromise = null;
let cachedWorkerKey = "";

export function getBuiltEngineWorker(coreDir, { minify = true } = {}) {
	const key = `${path.resolve(coreDir)}::${minify ? "1" : "0"}`;
	if (!cachedWorkerBuildPromise || cachedWorkerKey !== key) {
		if (!engineIsBuilt(coreDir)) {
			throw new Error(
				`Missing prebuilt TeX engine assets under ${path.join(coreDir, "engine-out")}`
			);
		}
		cachedWorkerKey = key;
		cachedWorkerBuildPromise = buildWorker(coreDir, { minify }).then((res) => {
			const mb = (n) => `${(n / 1048576).toFixed(2)} MB`;
			console.log(
				`  [tikzjax-engine] worker ${mb(res.source.length)} + payload ` +
					`(wasm ${mb(res.stats.wasmGz)} + dump ${mb(res.stats.dumpGz)} gz, ` +
					`${res.stats.texFiles} tex files) ENGINE_ID ${res.engineId.slice(0, 12)}…`
			);
			return res;
		});
	}
	return cachedWorkerBuildPromise;
}

export function createVirtualEnginePlugin(coreDir, { minify = true } = {}) {
	return {
		name: "virtual-tikzjax-engine",
		setup(build) {
			build.onResolve({ filter: /^virtual:engine$/ }, () => ({
				path: "virtual:engine",
				namespace: "virtual-tikzjax-engine",
			}));
			build.onLoad({ filter: /^virtual:engine$/, namespace: "virtual-tikzjax-engine" }, async () => {
				const { source, assets, engineId, inventory } = await getBuiltEngineWorker(
					coreDir,
					{ minify }
				);
				return {
					contents:
						`export const WORKER_SOURCE = ${JSON.stringify(source)};\n` +
						`export const ENGINE_ASSETS = ${JSON.stringify(assets)};\n` +
						`export const ENGINE_ID = ${JSON.stringify(engineId)};\n` +
						`export const ENGINE_INVENTORY = ${JSON.stringify(inventory)};\n`,
					loader: "js",
				};
			});
		},
	};
}

const inlineFaceRule = (family, woff2Buf) =>
	`@font-face{font-family:${family};src:url(data:font/woff2;base64,${woff2Buf.toString("base64")}) format('woff2');font-display:block}`;

export function buildCombinedStylesCss(coreDir, banner = "") {
	const uiCss = fs
		.readFileSync(path.join(coreDir, "assets", "ui.css"), "utf8")
		.replace(/\r\n/g, "\n");
	const fontsDir = path.join(coreDir, "engine-out", "dist", "fonts");
	const faces = [];

	if (fs.existsSync(fontsDir)) {
		for (const file of fs.readdirSync(fontsDir).sort()) {
			if (!file.endsWith(".woff2")) continue;
			const family = file.slice(0, -".woff2".length);
			faces.push(inlineFaceRule(family, fs.readFileSync(path.join(fontsDir, file))));
		}
	}

	return `${banner}${uiCss}\n/* ${faces.length} WOFF2 TeX faces */\n${faces.join("\n")}\n`;
}

export function buildExternalizedStylesCss(coreDir, fontsOutDir, banner = "") {
	fs.mkdirSync(fontsOutDir, { recursive: true });
	const uiCss = fs
		.readFileSync(path.join(coreDir, "assets", "ui.css"), "utf8")
		.replace(/\r\n/g, "\n");
	const fontsSrcDir = path.join(coreDir, "engine-out", "dist", "fonts");
	const fontRelPaths = [];
	const rules = [];

	if (fs.existsSync(fontsSrcDir)) {
		for (const file of fs.readdirSync(fontsSrcDir).sort()) {
			if (!file.endsWith(".woff2")) continue;
			const family = file.slice(0, -".woff2".length);
			const relPath = `fonts/${file}`;
			fs.copyFileSync(path.join(fontsSrcDir, file), path.join(fontsOutDir, file));
			fontRelPaths.push(relPath);
			rules.push(
				`@font-face { font-family: "${family}"; src: url("${relPath}") format("woff2"); font-display: block; }`
			);
		}
	}

	return {
		css: `${banner}${rules.join("\n")}\n\n${uiCss}\n`,
		fontRelPaths,
	};
}
