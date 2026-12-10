import { ENGINE_ASSETS, ENGINE_ID, ENGINE_INVENTORY, WORKER_SOURCE } from "virtual:engine";
import { buildInput, routeOf } from "../engine-src/document";
import type {
	ErrorMessage,
	OkMessage,
	RenderOptions,
	SavedRunMessage,
	WorkerResponse,
} from "../engine-src/protocol";
import { getCacheEpoch, getStoredPreambleRun, saveStoredPreambleRun } from "./cache";
import {
	type EngineCapabilities,
	type EngineInventory,
	InterruptedError,
	TexError,
} from "./types";

const SNAPSHOT_BUDGET_BYTES = 48 * 1024 * 1024;
const IDLE_TEARDOWN_MS = 180_000;
const BOOT_TIMEOUT_MS = 25_000;

export interface CompileWorkerResult {
	svg: string;
	log: string[];
	durationMs: number;
	firstError?: string;
	/** 1-based line inside `source` passed to the worker (<= 0 means preamble). */
	line?: number;
}

interface QueuedJob {
	source: string;
	options: RenderOptions;
	timeoutMs: number;
	showConsole: boolean;
	resolve: (res: CompileWorkerResult) => void;
	reject: (err: unknown) => void;
}

function toBlockLine(texLine: number | undefined, bodyLine: number | undefined): number | undefined {
	if (texLine === undefined || bodyLine === undefined) return texLine;
	return texLine - bodyLine + 1;
}

class TikzWorkerCoordinator {
	private worker: Worker | null = null;
	private readyPromise: Promise<Worker> | null = null;
	private nextId = 1;
	private busy = false;
	private queue: QueuedJob[] = [];
	private idleTimer: number | null = null;
	private activeJob: {
		id: number;
		job: QueuedJob;
		timer: number | null;
	} | null = null;
	private knownStoredRoutes = new Set<string>();

	readonly engineId: string = ENGINE_ID;
	readonly inventory: EngineInventory | null = ENGINE_INVENTORY;
	readonly capabilities: EngineCapabilities = {
		expl3: ENGINE_INVENTORY?.capabilities.expl3 ?? true,
		twoPass: ENGINE_INVENTORY?.capabilities.twoPass ?? true,
		packages: ENGINE_INVENTORY?.packages ?? {},
		files: new Set(ENGINE_INVENTORY?.files ?? []),
	};

	enqueue(
		source: string,
		options: RenderOptions,
		timeoutMs: number = 30_000,
		showConsole: boolean = false
	): Promise<CompileWorkerResult> {
		return new Promise<CompileWorkerResult>((resolve, reject) => {
			this.queue.push({ source, options, timeoutMs, showConsole, resolve, reject });
			this.pump();
		});
	}

	resetSnapshots(): void {
		this.knownStoredRoutes.clear();
		if (this.worker && !this.busy) {
			this.terminateWorker();
		}
	}

	dispose(): void {
		this.clearIdleTimer();
		const pending = this.queue.splice(0);
		for (const item of pending) {
			item.reject(new InterruptedError("TikZ engine unloaded"));
		}
		if (this.activeJob) {
			const current = this.activeJob;
			this.activeJob = null;
			if (current.timer !== null) clearTimeout(current.timer);
			current.job.reject(new InterruptedError("TikZ engine unloaded"));
		}
		this.terminateWorker();
	}

	private clearIdleTimer(): void {
		if (this.idleTimer !== null) {
			clearTimeout(this.idleTimer);
			this.idleTimer = null;
		}
	}

	private scheduleIdleTeardown(): void {
		this.clearIdleTimer();
		if (this.busy || this.queue.length > 0 || !this.worker) return;
		this.idleTimer = window.setTimeout(() => {
			this.idleTimer = null;
			if (!this.busy && this.queue.length === 0) {
				this.terminateWorker();
			}
		}, IDLE_TEARDOWN_MS);
	}

	private terminateWorker(): void {
		this.clearIdleTimer();
		const w = this.worker;
		this.worker = null;
		this.readyPromise = null;
		this.busy = false;
		if (w) {
			try {
				w.onmessage = null;
				w.onerror = null;
				w.terminate();
			} catch {
				// Ignore
			}
		}
	}

	private ensureBooted(): Promise<Worker> {
		if (this.readyPromise) return this.readyPromise;

		this.readyPromise = new Promise<Worker>((resolve, reject) => {
			if (typeof WebAssembly === "undefined") {
				this.readyPromise = null;
				reject(
					new TexError(
						"engine-unavailable",
						[],
						"This device runs no WebAssembly.",
						undefined,
						"This device runs no WebAssembly."
					)
				);
				return;
			}
			if (!WORKER_SOURCE || !ENGINE_ASSETS) {
				this.readyPromise = null;
				reject(
					new TexError(
						"engine-unavailable",
						[],
						"TikZ engine bundle payload is missing.",
						undefined,
						"TikZ engine bundle payload is missing."
					)
				);
				return;
			}

			let blobUrl: string | null = null;
			let bootTimer: number | null = null;
			let settled = false;

			const cleanupBoot = () => {
				if (bootTimer !== null) {
					clearTimeout(bootTimer);
					bootTimer = null;
				}
				if (blobUrl) {
					try {
						URL.revokeObjectURL(blobUrl);
					} catch {
						// Ignore
					}
					blobUrl = null;
				}
			};

			try {
				const blob = new Blob([WORKER_SOURCE], { type: "text/javascript" });
				blobUrl = URL.createObjectURL(blob);
				const worker = new Worker(blobUrl);
				this.worker = worker;

				bootTimer = window.setTimeout(() => {
					if (settled) return;
					settled = true;
					cleanupBoot();
					this.terminateWorker();
					reject(
						new TexError(
							"engine-unavailable",
							[],
							"TeX WebAssembly worker timed out while starting.",
							undefined,
							"TeX WebAssembly worker timed out while starting."
						)
					);
				}, BOOT_TIMEOUT_MS);

				worker.onmessage = (evt: MessageEvent<WorkerResponse>) => {
					const msg = evt.data;
					if (!msg || typeof msg !== "object") return;

					if (msg.type === "ready") {
						if (settled) return;
						settled = true;
						cleanupBoot();
						resolve(worker);
						return;
					}

					this.handleWorkerMessage(msg);
				};

				worker.onerror = (evt: ErrorEvent) => {
					const detail = evt?.message || "TeX WebAssembly worker crashed";
					if (!settled) {
						settled = true;
						cleanupBoot();
						this.terminateWorker();
						reject(new TexError("engine-unavailable", [], detail, undefined, detail));
						return;
					}
					this.failActiveJob(
						new TexError("engine-unavailable", [], detail, undefined, detail)
					);
				};

				worker.postMessage({ type: "boot", assets: ENGINE_ASSETS });
			} catch (err) {
				settled = true;
				cleanupBoot();
				this.terminateWorker();
				const detail = err instanceof Error ? err.message : String(err);
				reject(new TexError("engine-unavailable", [], detail, undefined, detail));
			}
		});

		return this.readyPromise;
	}

	private handleWorkerMessage(msg: WorkerResponse): void {
		if (msg.type === "saved-run") {
			const saved = msg as SavedRunMessage;
			this.knownStoredRoutes.add(saved.run.route);
			void saveStoredPreambleRun(this.engineId, saved.epoch, saved.run);
			return;
		}

		if (msg.type === "log") {
			if (this.activeJob && this.activeJob.id === msg.id && this.activeJob.job.showConsole) {
				console.log(`[TikZJax] ${msg.line}`);
			}
			return;
		}

		if (msg.type === "ok") {
			const ok = msg as OkMessage;
			if (!this.activeJob || this.activeJob.id !== ok.id) return;
			const current = this.activeJob;
			this.activeJob = null;
			if (current.timer !== null) clearTimeout(current.timer);
			this.busy = false;

			current.job.resolve({
				svg: ok.svg,
				log: ok.log,
				durationMs: ok.durationMs,
				firstError: ok.firstError,
				line: toBlockLine(ok.line, ok.bodyLine),
			});
			this.pump();
			return;
		}

		if (msg.type === "error") {
			const errMsg = msg as ErrorMessage;
			if (!this.activeJob || this.activeJob.id !== errMsg.id) return;
			const current = this.activeJob;
			this.activeJob = null;
			if (current.timer !== null) clearTimeout(current.timer);
			this.busy = false;

			current.job.reject(
				new TexError(
					errMsg.kind,
					errMsg.log,
					errMsg.firstError,
					toBlockLine(errMsg.line, errMsg.bodyLine),
					errMsg.message
				)
			);
			this.pump();
		}
	}

	private failActiveJob(error: unknown): void {
		const current = this.activeJob;
		this.activeJob = null;
		if (current && current.timer !== null) {
			clearTimeout(current.timer);
		}
		this.terminateWorker();
		if (current) {
			current.job.reject(error);
		}
		this.pump();
	}

	private pump(): void {
		if (this.busy) return;
		const next = this.queue.shift();
		if (!next) {
			this.scheduleIdleTeardown();
			return;
		}

		this.clearIdleTimer();
		this.busy = true;
		void this.runJob(next);
	}

	private async runJob(job: QueuedJob): Promise<void> {
		let worker: Worker;
		try {
			worker = await this.ensureBooted();
		} catch (err) {
			this.busy = false;
			job.reject(err);
			this.pump();
			return;
		}

		const id = this.nextId++;
		const epoch = getCacheEpoch();
		const assembled = buildInput(job.source, job.options);
		const route = routeOf(assembled.text, job.options.captureLog !== false);
		const stored = await getStoredPreambleRun(this.engineId, route);
		const shouldPersist = Boolean(route && !this.knownStoredRoutes.has(route) && !stored);

		let timer: number | null = null;
		if (job.timeoutMs > 0) {
			timer = window.setTimeout(() => {
				if (!this.activeJob || this.activeJob.id !== id) return;
				this.failActiveJob(
					new TexError(
						"timeout",
						[],
						`Compilation timed out after ${Math.round(job.timeoutMs / 1000)}s.`,
						undefined,
						`Compilation timed out after ${Math.round(job.timeoutMs / 1000)}s.`
					)
				);
			}, job.timeoutMs);
		}

		this.activeJob = { id, job, timer };

		try {
			if (stored) {
				worker.postMessage(
					{
						type: "render",
						id,
						source: job.source,
						options: job.options,
						snapshots: SNAPSHOT_BUDGET_BYTES,
						stored,
						persist: shouldPersist,
						epoch,
					},
					[stored.data]
				);
			} else {
				worker.postMessage({
					type: "render",
					id,
					source: job.source,
					options: job.options,
					snapshots: SNAPSHOT_BUDGET_BYTES,
					persist: shouldPersist,
					epoch,
				});
			}
		} catch (err) {
			const detail = err instanceof Error ? err.message : String(err);
			this.failActiveJob(new TexError("engine-unavailable", [], detail, undefined, detail));
		}
	}
}

export const sharedWorkerCoordinator = new TikzWorkerCoordinator();

export function getEngineInventory(): EngineInventory | null {
	return sharedWorkerCoordinator.inventory;
}

export function restartTikzEngine(): void {
	sharedWorkerCoordinator.dispose();
}
