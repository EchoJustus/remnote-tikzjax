declare module "virtual:engine-assets" {
	export const TEX_WASM_SIZE: number;
	export const CORE_DUMP_SIZE: number;
	export const CORE_DUMP_RUNS: readonly number[];
	export const CORE_LAYOUT: import("../engine-src/reset").MemoryLayout;
	export const ENGINE_ID: string;
	export const INVENTORY: import("../engine-src/protocol").EngineInventory;
}

declare module "virtual:engine" {
	export const WORKER_SOURCE: string;
	export const ENGINE_ASSETS: import("../engine-src/protocol").EngineAssets | null;
	export const ENGINE_ID: string;
	export const ENGINE_INVENTORY: import("../engine-src/protocol").EngineInventory | null;
}
