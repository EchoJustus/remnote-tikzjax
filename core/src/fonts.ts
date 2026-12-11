export type NonWesternFontPreset = "serif" | "sans" | "kai" | "inherit";

export const NON_WESTERN_TEXT_CLASS = "tz-cjk-text";

export const NON_WESTERN_FONT_STACKS: Record<
	Exclude<NonWesternFontPreset, "inherit">,
	string
> = {
	serif:
		'"Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", "Noto Serif CJK TC", "PMingLiU", "Yu Mincho", "Noto Serif CJK JP", "NanumMyeongjo", serif',
	sans:
		'system-ui, -apple-system, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", "Noto Sans CJK SC", "Source Han Sans SC", "Malgun Gothic", sans-serif',
	kai:
		'"LXGW WenKai", "LXGW WenKai Screen", "Kaiti SC", "STKaiti", "KaiTi", "DFKai-SB", "BiauKai", serif',
};

function sanitizeFontStack(raw: string): string {
	return raw
		.replace(/[{}<>\\]/g, "")
		.replace(/;+\s*$/, "")
		.trim();
}

/**
 * Resolves a concrete CSS `font-family` stack for non-Western (CJK / Unicode bridged)
 * `<text>` nodes inside TikZ SVGs so both live DOM SVGs and standalone rasterized PNGs
 * render with the exact same typography (defaulting to LaTeX academic serif / Songti).
 */
export function resolveNonWesternFontStack(
	presetOrSpec?: string | null,
	hostEl?: Element | null,
	customOverride?: string | null
): string {
	const custom = sanitizeFontStack(customOverride ?? "");
	if (custom) return custom;

	const raw = sanitizeFontStack(presetOrSpec ?? "");
	const key = raw.toLowerCase();

	if (!key || key === "serif" || key === "song" || key === "songti") {
		return NON_WESTERN_FONT_STACKS.serif;
	}
	if (key === "sans" || key === "sans-serif" || key === "heiti") {
		return NON_WESTERN_FONT_STACKS.sans;
	}
	if (key === "kai" || key === "kaiti") {
		return NON_WESTERN_FONT_STACKS.kai;
	}
	if (key === "inherit" || key === "host" || key === "auto") {
		const doc = hostEl?.ownerDocument;
		const win = doc?.defaultView;
		if (win) {
			for (const target of [hostEl, doc?.body, doc?.documentElement]) {
				if (!target) continue;
				const computed = sanitizeFontStack(win.getComputedStyle(target).fontFamily || "");
				if (computed && computed.toLowerCase() !== "inherit") {
					return computed;
				}
			}
		}
		return NON_WESTERN_FONT_STACKS.serif;
	}

	return raw;
}

function upsertInlineFontFamily(existingStyle: string, fontFamily: string): string {
	const kept: string[] = [];
	for (const part of existingStyle.split(";")) {
		const trimmed = part.trim();
		if (!trimmed) continue;
		const colon = trimmed.indexOf(":");
		if (colon >= 0 && trimmed.slice(0, colon).trim().toLowerCase() === "font-family") {
			continue;
		}
		kept.push(trimmed);
	}
	kept.push(`font-family: ${fontFamily}`);
	return kept.join("; ");
}

/**
 * Stamps the resolved concrete non-Western `font-family` stack onto every bridged
 * non-Western `<text>` / `<tspan>` node inside `svgRoot`.
 */
export function applyNonWesternFontToSvg(svgRoot: Element, resolvedStack: string): void {
	const nodes = svgRoot.querySelectorAll(
		`.${NON_WESTERN_TEXT_CLASS}, [font-family="sans-serif"], [font-family="SANS-SERIF"]`
	);
	nodes.forEach((el) => {
		const cls = el.getAttribute("class") || "";
		if (!cls.split(/\s+/).includes(NON_WESTERN_TEXT_CLASS)) {
			el.setAttribute(
				"class",
				cls.trim() ? `${cls.trim()} ${NON_WESTERN_TEXT_CLASS}` : NON_WESTERN_TEXT_CLASS
			);
		}
		const prevStyle = el.getAttribute("style") || "";
		el.setAttribute("style", upsertInlineFontFamily(prevStyle, resolvedStack));
	});
}
