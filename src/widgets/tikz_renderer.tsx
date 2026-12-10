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
import { loadTikzJaxInDocument, renderTikzBlock } from "@tikzjax-cjk/core";
import { SETTING_INVERT_DARK } from "./index";

export const TikzRendererWidget = () => {
	const plugin = usePlugin();
	const containerRef = useRef<HTMLDivElement | null>(null);
	const [revision, setRevision] = useState(0);
	const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		loadTikzJaxInDocument(document);
	}, []);

	const widgetContext = useRunAsync(
		() => plugin.widget.getWidgetContext<WidgetLocation.UnderRemEditor>(),
		[]
	);

	const invertDark = useTrackerPlugin(async (rp) => {
		const val = await rp.settings.getSetting<boolean>(SETTING_INVERT_DARK);
		return val === undefined ? true : Boolean(val);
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

			const rawText = (await plugin.richText.toString(rem.text || []))?.trim() || "";
			if (cancelled || !containerRef.current) return;

			containerRef.current.innerHTML = "";
			if (!rawText) return;

			// Strip fenced markdown markers if user pasted ```tikz ... ``` inside the Rem
			const stripped = rawText
				.replace(/^```(?:tikz|latex)?\s*/i, "")
				.replace(/\s*```$/, "")
				.trim();

			await renderTikzBlock(containerRef.current, stripped, {
				invertColorsInDarkMode: invertDark ?? true,
				darkModeBgCss: "var(--rn-clr-background-primary, #ffffff)",
				enableCopyButton: true,
				copyButtonOptions: {
					tooltip: "Copy / Download HD PNG",
					onNotice: (msg) => {
						void plugin.app.toast(msg);
					},
				},
			});
		})();

		return () => {
			cancelled = true;
		};
	}, [plugin, widgetContext?.remId, invertDark, revision]);

	return (
		<div
			style={{
				padding: "8px 4px",
				overflowX: "auto",
			}}
		>
			<div ref={containerRef} />
		</div>
	);
};

renderWidget(TikzRendererWidget);
