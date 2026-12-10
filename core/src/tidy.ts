/**
 * Normalizes TikZ source text before passing it to TikZJax:
 * - Removes HTML `&nbsp;` entities and Unicode non-breaking spaces (`\u00A0`)
 *   commonly inserted when pasting across rich-text note editors
 * - Trims leading/trailing whitespace per line and strips blank lines
 */
export function tidyTikzSource(tikzSource: string): string {
	const cleaned = tikzSource
		.split("&nbsp;")
		.join(" ")
		.replace(/\u00A0/g, " ");

	return cleaned
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line.length > 0)
		.join("\n");
}
