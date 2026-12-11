import {
	AppEvents,
	BuiltInPowerupCodes,
	declareIndexPlugin,
	PluginRem,
	ReactRNPlugin,
	WidgetLocation,
} from "@remnote/plugin-sdk";
import {
	extractRawTextFromRichText,
	looksLikeTikzCode,
	SAMPLE_TIKZ,
	SETTING_CJK_FONT_CUSTOM,
	SETTING_CJK_FONT_PRESET,
	SETTING_INVERT_DARK,
	TIKZ_POWERUP,
} from "../constants";

const HOST_STYLE = `
[data-rem-container-tags~="tikzjax"],
[data-rem-container-tags~="tikz"] {
  border: 1px solid rgba(148, 163, 184, 0.35);
  border-radius: 6px;
  padding: 0.4rem 0.5rem;
  margin-top: 0.4rem;
  margin-bottom: 0.4rem;
}
`;

const pendingChecks = new Map<string, ReturnType<typeof setTimeout>>();
const inFlightRems = new Set<string>();

async function readRemSourceAndLanguage(
	plugin: ReactRNPlugin,
	rem: PluginRem
): Promise<{ source: string; language: string }> {
	const front = extractRawTextFromRichText(rem.text);
	let frontText = front.text;
	if (!frontText.trim() && front.hasComplexElements && rem.text) {
		frontText = (await plugin.richText.toString(rem.text)) || "";
	}

	const back = extractRawTextFromRichText(rem.backText);
	let backText = back.text;
	if (!backText.trim() && back.hasComplexElements && rem.backText) {
		backText = (await plugin.richText.toString(rem.backText)) || "";
	}

	let slotLang = "";
	try {
		if (await rem.hasPowerup(BuiltInPowerupCodes.Code)) {
			slotLang = (await rem.getPowerupProperty(BuiltInPowerupCodes.Code, "Language")) || "";
		}
	} catch {
		// Ignore slot lookup failure on transient Rems
	}

	const language = (slotLang || front.codeLanguage || back.codeLanguage || "").trim();
	const source = looksLikeTikzCode(frontText, language)
		? frontText
		: looksLikeTikzCode(backText, language)
			? backText
			: frontText || backText;

	return { source, language };
}

async function enableTikzOnRem(plugin: ReactRNPlugin, targetRem?: PluginRem): Promise<void> {
	const rem = targetRem ?? (await plugin.focus.getFocusedRem());
	if (!rem) return;

	await rem.addPowerup(TIKZ_POWERUP);

	const isCodeBlock = await rem.hasPowerup(BuiltInPowerupCodes.Code);
	if (!isCodeBlock) {
		await rem.addPowerup(BuiltInPowerupCodes.Code);
		try {
			await rem.setPowerupProperty(BuiltInPowerupCodes.Code, "Language", ["latex"]);
		} catch {
			// Ignore if RemNote version manages Code language slot differently
		}
	}

	const { source } = await readRemSourceAndLanguage(plugin, rem);
	if (!source.trim()) {
		await rem.setText([SAMPLE_TIKZ]);
	}
	console.info("[RemNote-TikZJax] Activated #TikZ powerup on Rem:", rem._id);
}

async function maybeAutoAttachTikzPowerup(plugin: ReactRNPlugin, remId: string): Promise<void> {
	if (!remId || inFlightRems.has(remId)) return;
	inFlightRems.add(remId);
	try {
		const rem = await plugin.rem.findOne(remId);
		if (!rem) return;
		if (await rem.hasPowerup(TIKZ_POWERUP)) return;

		const { source, language } = await readRemSourceAndLanguage(plugin, rem);
		if (!looksLikeTikzCode(source, language)) return;

		await rem.addPowerup(TIKZ_POWERUP);
		console.info("[RemNote-TikZJax] Auto-detected TikZ block and attached #TikZ powerup:", rem._id);
	} catch (err) {
		console.warn("[RemNote-TikZJax] Auto-detect check failed:", err);
	} finally {
		inFlightRems.delete(remId);
	}
}

function scheduleRemCheck(plugin: ReactRNPlugin, remId: string | undefined): void {
	if (!remId) return;
	const existing = pendingChecks.get(remId);
	if (existing) clearTimeout(existing);
	pendingChecks.set(
		remId,
		setTimeout(() => {
			pendingChecks.delete(remId);
			void maybeAutoAttachTikzPowerup(plugin, remId);
		}, 250)
	);
}

function extractRemIdFromEvent(eventPayload: unknown): string | undefined {
	if (typeof eventPayload === "string" && eventPayload) return eventPayload;
	if (eventPayload && typeof eventPayload === "object") {
		const obj = eventPayload as Record<string, unknown>;
		if (typeof obj.remId === "string" && obj.remId) return obj.remId;
		if (typeof obj._id === "string" && obj._id) return obj._id;
	}
	return undefined;
}

async function onActivate(plugin: ReactRNPlugin) {
	await plugin.settings.registerBooleanSetting({
		id: SETTING_INVERT_DARK,
		title: "Adapt diagram colors in dark mode",
		description:
			"Adapt default black ink and white fills in TikZ diagrams when RemNote is in dark mode.",
		defaultValue: true,
	});

	await plugin.settings.registerDropdownSetting({
		id: SETTING_CJK_FONT_PRESET,
		title: "Default non-Western (CJK) font in TikZ diagrams",
		description:
			"Applied uniformly to both rendered SVGs and exported 3x HD PNGs (can also override per diagram via %!tikz cjk-font=serif|sans|kai).",
		defaultValue: "serif",
		options: [
			{
				key: "serif",
				label: "Serif / 宋体·明体 (LaTeX Academic Default)",
				value: "serif",
			},
			{
				key: "sans",
				label: "Sans-serif / 黑体·苹方·雅黑",
				value: "sans",
			},
			{
				key: "kai",
				label: "Kaiti / 楷体·霞鹜文楷",
				value: "kai",
			},
			{
				key: "inherit",
				label: "Follow Host / System Default",
				value: "inherit",
			},
		],
	});

	await plugin.settings.registerStringSetting({
		id: SETTING_CJK_FONT_CUSTOM,
		title: "Custom non-Western CSS font-family (optional)",
		description:
			'When non-empty, overrides the preset dropdown above for both SVGs and exported PNGs (e.g. "LXGW WenKai", "Source Han Serif SC", serif).',
		defaultValue: "",
	});

	await plugin.app.registerPowerup({
		name: "TikZ",
		code: TIKZ_POWERUP,
		description: "Render LaTeX & TikZ diagrams with native CJK compatibility",
		options: { slots: [] },
	});

	await plugin.app.registerWidget("tikz_renderer", WidgetLocation.UnderRemEditor, {
		dimensions: { height: "auto", width: "100%" },
		powerupFilter: TIKZ_POWERUP,
	});

	await plugin.app.registerWidget("tikz_renderer", WidgetLocation.FlashcardUnder, {
		dimensions: { height: "auto", width: "100%" },
		powerupFilter: TIKZ_POWERUP,
	});

	await plugin.app.registerCommand({
		id: "insert-tikz",
		name: "TikZ Diagram",
		quickCode: "tikz",
		keywords: "tikz latex diagram cjk chinese plot circuit chemfig graph math",
		description:
			"Turn the current Rem into a TikZ diagram block (supports Chinese/CJK & 44 LaTeX packages)",
		action: async () => {
			await enableTikzOnRem(plugin);
		},
	});

	try {
		await plugin.app.registerRemMenuItem({
			id: "render-tikz-menu",
			name: "Render TikZ Diagram",
			action: async (args?: { remId?: string }) => {
				const target = args?.remId ? await plugin.rem.findOne(args.remId) : undefined;
				await enableTikzOnRem(plugin, target);
			},
		});
	} catch {
		// Optional menu slot on older RemNote clients
	}

	const onRemActivity = (payload: unknown) => {
		const remId = extractRemIdFromEvent(payload);
		if (remId) {
			scheduleRemCheck(plugin, remId);
		} else {
			void plugin.focus.getFocusedRem().then((r) => scheduleRemCheck(plugin, r?._id));
		}
	};

	plugin.event.addListener(AppEvents.GlobalRemChanged, "tikz-global-rem-check", onRemActivity);
	plugin.event.addListener(AppEvents.FocusedRemChange, "tikz-focus-rem-check", onRemActivity);
	plugin.event.addListener(AppEvents.EditorTextEdited, "tikz-editor-text-check", onRemActivity);

	await plugin.app.registerCSS("tikzjax-host", HOST_STYLE);
	console.info("[RemNote-TikZJax] Index plugin activated (v2.0.2, powerup=tikzjax).");
}

async function onDeactivate(plugin: ReactRNPlugin) {
	for (const timer of pendingChecks.values()) {
		clearTimeout(timer);
	}
	pendingChecks.clear();
	plugin.event.removeListener(AppEvents.GlobalRemChanged, "tikz-global-rem-check");
	plugin.event.removeListener(AppEvents.FocusedRemChange, "tikz-focus-rem-check");
	plugin.event.removeListener(AppEvents.EditorTextEdited, "tikz-editor-text-check");
}

declareIndexPlugin(onActivate, onDeactivate);
