declare module "inline:*" {
	const content: string;
	export default content;
}

declare module "*/svgo.browser" {
	export function optimize(svg: string, config?: Record<string, unknown>): { data: string };
}

declare module "*/svgo.browser.js" {
	export function optimize(svg: string, config?: Record<string, unknown>): { data: string };
}
