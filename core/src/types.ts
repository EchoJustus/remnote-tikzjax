import type {
	EngineInventory,
	RenderOptions,
	RenderTimings,
	TexErrorKind,
} from "../engine-src/protocol";

export type { EngineInventory, RenderOptions, RenderTimings, TexErrorKind };

export type ColorMode = "adapt" | "preserve" | "paper" | "invert";

export class TexError extends Error {
	readonly kind: TexErrorKind;
	readonly log: string[];
	readonly firstError: string | undefined;
	readonly line: number | undefined;

	constructor(
		kind: TexErrorKind,
		log: string[],
		firstError?: string,
		line?: number,
		message?: string
	) {
		super(message ?? firstError ?? kind);
		this.name = "TexError";
		this.kind = kind;
		this.log = log;
		this.firstError = firstError;
		this.line = line;
	}
}

export class InterruptedError extends Error {
	constructor(reason: string) {
		super(reason);
		this.name = "InterruptedError";
	}
}

export interface EngineCapabilities {
	expl3: boolean;
	twoPass: boolean;
	packages: Record<string, string>;
	files: ReadonlySet<string>;
}

export interface Diagnostic {
	kind: TexErrorKind | "warning";
	message: string;
	line?: number | undefined;
	hint?: string | undefined;
}

export interface CachedArtifact {
	v: number;
	template: string;
	viewBox: string | null;
	w: number;
	h: number;
	engineId: string;
	createdAt: number;
	warn?: string | undefined;
}
