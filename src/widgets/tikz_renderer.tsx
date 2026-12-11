import {
	AppEvents,
	renderWidget,
	useAPIEventListener,
	usePlugin,
	useRunAsync,
	useTrackerPlugin,
	WidgetLocation,
} from "@remnote/plugin-sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadTikzJaxInDocument, renderTikzBlock } from "@tikzjax/core";
import {
	extractRawTextFromRichText,
	looksLikeTikzCode,
	SETTING_CJK_FONT_CUSTOM,
	SETTING_CJK_FONT_PRESET,
	SETTING_INVERT_DARK,
	stripTikzCodeFence,
} from "../constants";

export const TikzRendererWidget = () => {
	const plugin = usePlugin();
	const containerRef = useRef<HTMLDivElement | null>(null);
	const [revision, setRevision] = useState(0);
	const [isCompiling, setIsCompiling] = useState(false);
	const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		loadTikzJaxInDocument(document);
		console.info("[RemNote-TikZJax] TikzRendererWidget mounted.");
		return () => {
			if (debounceRef.current) {
				clearTimeout(debounceRef.current);
			}
		};
	}, []);

	const widgetContext = useRunAsync(
		() =>
			plugin.widget.getWidgetContext<
				WidgetLocation.UnderRemEditor | WidgetLocation.FlashcardUnder
			>(),
		[]
	);

	const invertDark = useTrackerPlugin(async (rp) => {
		const val = await rp.settings.getSetting<boolean>(SETTING_INVERT_DARK);
		return val === undefined ? true : Boolean(val);
	}, []);

	const cjkFontPreset = useTrackerPlugin(async (rp) => {
		const val = await rp.settings.getSetting<string>(SETTING_CJK_FONT_PRESET);
		return typeof val === "string" && val.trim() ? val.trim() : "serif";
	}, []);

	const cjkFontCustom = useTrackerPlugin(async (rp) => {
		const val = await rp.settings.getSetting<string>(SETTING_CJK_FONT_CUSTOM);
		return typeof val === "string" ? val.trim() : "";
	}, []);

	const triggerDebouncedRender = useCallback(() => {
		if (debounceRef.current) {
			clearTimeout(debounceRef.current);
		}
		debounceRef.current = setTimeout(() => {
			setRevision((r) => r + 1);
		}, 450);
	}, []);

	useAPIEventListener(
		AppEvents.RemChanged,
		widgetContext?.remId,
		triggerDebouncedRender
	);

	useEffect(() => {
		let cancelled = false;
		const remId = widgetContext?.remId;
		const mountEl = containerRef.current;
		if (!remId || !mountEl) return;

		(async () => {
			const rem = await plugin.rem.findOne(remId);
			if (cancelled || !rem) return;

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

			const chosenRaw = looksLikeTikzCode(frontText, front.codeLanguage)
				? frontText
				: looksLikeTikzCode(backText, back.codeLanguage)
					? backText
					: frontText || backText;

			const stripped = stripTikzCodeFence(chosenRaw);
			if (cancelled || !containerRef.current) return;

			if (!stripped) {
				containerRef.current.innerHTML = "";
				setIsCompiling(false);
				return;
			}

			setIsCompiling(true);
			try {
				const svg = await renderTikzBlock(containerRef.current, stripped, {
					invertColorsInDarkMode: invertDark ?? true,
					darkModeBgCss: "var(--rn-clr-background-primary, #ffffff)",
					cjkFontFamily: cjkFontPreset ?? "serif",
					cjkFontCustom: cjkFontCustom ?? "",
					enableCopyButton: true,
					copyButtonOptions: {
						tooltip: "Copy / Download 3x HD PNG",
						copiedNotice: "Copied 3x HD PNG to clipboard",
						downloadedNotice: "Downloaded 3x HD PNG",
						onNotice: (msg) => {
							void plugin.app.toast(msg);
						},
					},
				});
				if (!cancelled) {
					console.info(
						`[RemNote-TikZJax] Rendered ${svg ? "<svg>" : "diagnostic card"} for Rem:`,
						remId
					);
					requestAnimationFrame(() => {
						window.dispatchEvent(new Event("resize"));
					});
				}
			} catch (err) {
				console.error("[RemNote-TikZJax] Render error:", err);
			} finally {
				if (!cancelled) {
					setIsCompiling(false);
				}
			}
		})();

		return () => {
			cancelled = true;
		};
	}, [plugin, widgetContext?.remId, invertDark, cjkFontPreset, cjkFontCustom, revision]);

	return (
		<div
			className="remnote-tikzjax-widget"
			style={{
				padding: "8px 4px",
				overflowX: "auto",
				width: "100%",
				boxSizing: "border-box",
			}}
		>
			{isCompiling && (
				<div
					style={{
						fontSize: "12px",
						opacity: 0.65,
						padding: "2px 4px",
						userSelect: "none",
					}}
				>
					Compiling TikZ…
				</div>
			)}
			<div ref={containerRef} />
		</div>
	);
};

renderWidget(TikzRendererWidget);
