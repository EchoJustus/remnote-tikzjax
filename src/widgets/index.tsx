import {
	declareIndexPlugin,
	ReactRNPlugin,
	WidgetLocation,
} from "@remnote/plugin-sdk";

export const TIKZ_POWERUP = "tikz_cjk";
export const SETTING_INVERT_DARK = "invert_colors_in_dark_mode";

const SAMPLE_TIKZ = [
	"\\begin{document}",
	"  \\begin{tikzpicture}[>=stealth, node distance=2.8cm]",
	"    \\node[draw, rounded corners] (a) {记忆编码};",
	"    \\node[draw, rounded corners, right of=a] (b) {间隔重复 $\\Delta t$};",
	"    \\draw[->] (a) -- (b);",
	"  \\end{tikzpicture}",
	"\\end{document}",
].join("\n");

const HOST_STYLE = `
[data-rem-container-tags~="tikz"] {
  border: 1px solid rgba(148, 163, 184, 0.35);
  border-radius: 6px;
  padding: 0.4rem 0.5rem;
  margin-top: 0.4rem;
  margin-bottom: 0.4rem;
}
`;

async function onActivate(plugin: ReactRNPlugin) {
	await plugin.settings.registerBooleanSetting({
		id: SETTING_INVERT_DARK,
		title: "Invert dark colors in dark mode",
		description:
			"Adapt black/white strokes and fills in TikZ diagrams when RemNote is in dark mode.",
		defaultValue: true,
	});

	await plugin.app.registerPowerup({
		name: "TikZ",
		code: TIKZ_POWERUP,
		description: "Render LaTeX & TikZ diagrams with CJK support",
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
		id: "insert-tikz-cjk",
		name: "TikZ Diagram (CJK)",
		description: "Turn the current Rem into a CJK-compatible TikZ diagram block",
		action: async () => {
			const rem = await plugin.focus.getFocusedRem();
			if (!rem) return;
			await rem.addPowerup(TIKZ_POWERUP);
			const currentText = await plugin.richText.toString(rem.text || []);
			if (!currentText || !currentText.trim()) {
				const codeRichText = await plugin.richText
					.code(SAMPLE_TIKZ, "latex")
					.value();
				await rem.setText(codeRichText);
			}
		},
	});

	await plugin.app.registerCSS("tikzjax-cjk-host", HOST_STYLE);
}

async function onDeactivate(_plugin: ReactRNPlugin) {}

declareIndexPlugin(onActivate, onDeactivate);
