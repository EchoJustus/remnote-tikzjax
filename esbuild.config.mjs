import archiver from "archiver";
import esbuild from "esbuild";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const prod = process.argv[2] === "production";
const SANDBOX_SUFFIX = "-sandbox";

function resolveCoreDir() {
	const standalone = path.resolve(__dirname, "core");
	if (fs.existsSync(standalone)) return standalone;
	return path.resolve(__dirname, "../core");
}

const inlineTextPlugin = {
	name: "inline-text",
	setup(build) {
		build.onResolve({ filter: /^inline:/ }, (args) => ({
			path: path.resolve(args.resolveDir, args.path.slice("inline:".length)),
			namespace: "inline-text",
		}));
		build.onLoad({ filter: /.*/, namespace: "inline-text" }, async (args) => ({
			contents: await fs.promises.readFile(args.path, "utf8"),
			loader: "text",
		}));
	},
};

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
		throw new Error("Invalid RemNote manifest.json: enableOnMobile & requestNative booleans required");
	}
	if (!Array.isArray(m.requiredScopes)) {
		throw new Error("Invalid RemNote manifest.json: requiredScopes array required");
	}
}

function emitStaticFiles(outDir) {
	fs.mkdirSync(outDir, { recursive: true });
	const coreAssets = path.join(resolveCoreDir(), "assets");
	const fontsCss = fs.readFileSync(path.join(coreAssets, "fonts.css"), "utf8");
	const uiCss = fs.readFileSync(path.join(coreAssets, "ui.css"), "utf8");
	fs.writeFileSync(path.join(outDir, "styles.css"), `${fontsCss}\n\n${uiCss}\n`, "utf8");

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

async function buildWidgetsOnce() {
	emitStaticFiles(outDir);

	for (const w of widgets) {
		await esbuild.build({
			entryPoints: [w.entry],
			bundle: true,
			format: "esm",
			target: "es2020",
			jsx: "automatic",
			minify: prod,
			sourcemap: prod ? false : "inline",
			outfile: path.join(outDir, `${w.name}${SANDBOX_SUFFIX}.js`),
			plugins: [inlineTextPlugin],
			define: {
				"process.env.NODE_ENV": JSON.stringify(prod ? "production" : "development"),
			},
		});

		await esbuild.build({
			entryPoints: [w.entry],
			bundle: true,
			format: "iife",
			target: "es2020",
			jsx: "automatic",
			minify: prod,
			banner: { js: "const IMPORT_META = {};" },
			outfile: path.join(outDir, `${w.name}.js`),
			plugins: [inlineTextPlugin],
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
			if (!filePath.startsWith(outDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
				res.writeHead(404);
				res.end("Not found");
				return;
			}
			const ext = path.extname(filePath);
			res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
			fs.createReadStream(filePath).pipe(res);
		})
		.listen(port, () => {
			console.log(`RemNote plugin dev server listening at http://localhost:${port}`);
		});
}
