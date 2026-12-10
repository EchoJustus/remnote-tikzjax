import archiver from "archiver";
import esbuild from "esbuild";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const prod = process.argv[2] === "production";
const SANDBOX_SUFFIX = "-sandbox";

const coreDir = fs.existsSync(path.resolve(__dirname, "core"))
	? path.resolve(__dirname, "core")
	: path.resolve(__dirname, "../core");

const { buildCombinedStylesCss, createVirtualEnginePlugin } = await import(
	pathToFileURL(path.join(coreDir, "build/esbuild-support.mjs")).href
);

const banner = `/*
 * RemNote TikZJax — GPL-3.0-or-later (see LICENSE & NOTICE).
 * Source: https://github.com/EchoJustus/remnote-tikzjax
 */
`;

function discoverWidgets() {
	const widgetsDir = path.join(__dirname, "src/widgets");
	return fs
		.readdirSync(widgetsDir)
		.filter((f) => /\.(tsx|ts)$/.test(f))
		.map((f) => ({
			name: f.replace(/\.(tsx|ts)$/, ""),
			entry: path.join(widgetsDir, f),
		}));
}

function validateRemNoteManifest(manifestPath) {
	const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
	const requiredStrings = ["id", "name", "author", "repoUrl"];
	for (const key of requiredStrings) {
		if (typeof m[key] !== "string" || !m[key].trim()) {
			throw new Error(`Invalid RemNote manifest.json: missing string "${key}"`);
		}
	}
	if (m.manifestVersion !== 1) {
		throw new Error("Invalid RemNote manifest.json: manifestVersion must be 1");
	}
	if (
		!m.version ||
		typeof m.version.major !== "number" ||
		typeof m.version.minor !== "number" ||
		typeof m.version.patch !== "number"
	) {
		throw new Error("Invalid RemNote manifest.json: version.{major,minor,patch} required");
	}
	if (typeof m.enableOnMobile !== "boolean" || typeof m.requestNative !== "boolean") {
		throw new Error(
			"Invalid RemNote manifest.json: enableOnMobile & requestNative booleans required"
		);
	}
	if (!Array.isArray(m.requiredScopes)) {
		throw new Error("Invalid RemNote manifest.json: requiredScopes array required");
	}
}

function emitStaticFiles(outDir) {
	fs.mkdirSync(outDir, { recursive: true });
	fs.writeFileSync(
		path.join(outDir, "styles.css"),
		buildCombinedStylesCss(coreDir, banner),
		"utf8"
	);

	const publicDir = path.join(__dirname, "public");
	validateRemNoteManifest(path.join(publicDir, "manifest.json"));
	for (const file of fs.readdirSync(publicDir)) {
		fs.copyFileSync(path.join(publicDir, file), path.join(outDir, file));
	}

	const readmePath = path.join(__dirname, "README.md");
	if (fs.existsSync(readmePath)) {
		fs.copyFileSync(readmePath, path.join(outDir, "README.md"));
	}

	const indexHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <link rel="stylesheet" href="styles.css" />
</head>
<body style="margin:0;padding:0;">
  <script type="text/javascript">
    const urlSearchParams = new URLSearchParams(window.location.search);
    const queryParams = Object.fromEntries(urlSearchParams.entries());
    const widgetName = queryParams["widgetName"];
    if (widgetName === undefined) {
      document.body.innerHTML += "Widget ID not specified.";
    } else {
      const s = document.createElement("script");
      s.type = "module";
      s.src = widgetName + "${SANDBOX_SUFFIX}.js";
      document.body.appendChild(s);
    }
  </script>
</body>
</html>
`;
	fs.writeFileSync(path.join(outDir, "index.html"), indexHtml, "utf8");
}

function createPluginZip(outDir, zipPath) {
	return new Promise((resolve, reject) => {
		const output = fs.createWriteStream(zipPath);
		const archive = archiver("zip", { zlib: { level: 9 } });
		output.on("close", resolve);
		archive.on("error", reject);
		archive.pipe(output);
		archive.directory(outDir, false);
		void archive.finalize();
	});
}

const outDir = path.join(__dirname, "dist");
const widgets = discoverWidgets();
const enginePlugin = createVirtualEnginePlugin(coreDir, { minify: prod });

async function buildWidgetsOnce() {
	emitStaticFiles(outDir);

	for (const w of widgets) {
		await esbuild.build({
			banner: { js: banner },
			entryPoints: [w.entry],
			bundle: true,
			format: "esm",
			platform: "browser",
			target: "es2022",
			jsx: "automatic",
			minify: prod,
			sourcemap: prod ? false : "inline",
			legalComments: "none",
			outfile: path.join(outDir, `${w.name}${SANDBOX_SUFFIX}.js`),
			plugins: [enginePlugin],
			define: {
				"process.env.NODE_ENV": JSON.stringify(prod ? "production" : "development"),
			},
		});

		await esbuild.build({
			banner: { js: `${banner}const IMPORT_META = {};` },
			entryPoints: [w.entry],
			bundle: true,
			format: "iife",
			platform: "browser",
			target: "es2022",
			jsx: "automatic",
			minify: prod,
			legalComments: "none",
			outfile: path.join(outDir, `${w.name}.js`),
			plugins: [enginePlugin],
			define: {
				"process.env.NODE_ENV": JSON.stringify(prod ? "production" : "development"),
			},
		});
	}
}

if (prod) {
	await buildWidgetsOnce();
	await createPluginZip(outDir, path.join(__dirname, "Plugin.zip"));
	console.log("Built RemNote dist/ and Plugin.zip successfully.");
} else {
	await buildWidgetsOnce();
	const port = Number(process.env.PORT || 8080);
	const mimeTypes = {
		".html": "text/html; charset=utf-8",
		".js": "application/javascript; charset=utf-8",
		".css": "text/css; charset=utf-8",
		".json": "application/json; charset=utf-8",
		".svg": "image/svg+xml",
		".woff2": "font/woff2",
	};

	http
		.createServer((req, res) => {
			res.setHeader("Access-Control-Allow-Origin", "*");
			res.setHeader("Access-Control-Allow-Headers", "baggage, sentry-trace, *");
			if (req.method === "OPTIONS") {
				res.writeHead(204);
				res.end();
				return;
			}
			const urlPath = new URL(req.url || "/", `http://localhost:${port}`).pathname;
			const relPath = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
			const filePath = path.join(outDir, relPath);
			if (
				!filePath.startsWith(outDir) ||
				!fs.existsSync(filePath) ||
				fs.statSync(filePath).isDirectory()
			) {
				res.writeHead(404);
				res.end("Not found");
				return;
			}
			const ext = path.extname(filePath);
			res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
			fs.createReadStream(filePath).pipe(res);
		})
		.listen(port, () => {
			console.log(`Serving RemNote TikZJax dev plugin on http://localhost:${port}`);
		});
}
