import {
	declareIndexPlugin,
	ReactRNPlugin,
	WidgetLocation,
} from "@remnote/plugin-sdk";

export const TIKZ_POWERUP = "tikz";
export const SETTING_INVERT_DARK = "invert_colors_in_dark_mode";

const SAMPLE_TIKZ = [
	"\\begin{tikzpicture}[>=stealth, node distance=3cm]",
	"  \\node[draw, rounded corners] (编码) {记忆编码};",
	"  \\node[draw, rounded corners, right of=编码] (复习) {间隔重复 $\\Delta t$};",
	"  \\draw[->] (编码) -- (复习);",
	"\\end{tikzpicture}",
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
		title: "Adapt diagram colors in dark mode",
		description:
			"Adapt default black ink and white fills in TikZ diagrams when RemNote is in dark mode.",
		defaultValue: true,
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
		description: "Turn the current Rem into a TikZ diagram block (supports Chinese/CJK & 44 LaTeX packages)",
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

	await plugin.app.registerCSS("tikzjax-host", HOST_STYLE);
}

async function onDeactivate(_plugin: ReactRNPlugin) {}

declareIndexPlugin(onActivate, onDeactivate);
