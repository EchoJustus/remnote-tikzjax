import type { StoredRun } from "../engine-src/protocol";
import type { CachedArtifact } from "./types";

/**
 * Two-tier (Memory + IndexedDB) cache for compiled SVG artifacts and compressed
 * TeX preamble snapshots (`StoredRun`).
 *
 * Strictly NEVER touches `window.localStorage` (preserving strict zero-localStorage
 * guarantees in `clogem-press` and avoiding 5 MB synchronous storage stalls), and
 * gracefully degrades to in-memory Maps inside sandboxed iframes (such as RemNote
 * widgets without `allow-same-origin`).
 */

const DB_NAME = "TikzJaxV2";
const DB_VERSION = 1;
const STORE_ARTIFACTS = "artifacts";
const STORE_RUNS = "runs";
const MEMORY_MAX_ARTIFACTS = 250;
const MEMORY_MAX_RUNS = 16;

const memoryArtifacts = new Map<string, CachedArtifact>();
const memoryRuns = new Map<string, StoredRun>();

let dbPromise: Promise<IDBDatabase | null> | null = null;
let cacheEpoch = 1;

export function getCacheEpoch(): number {
	return cacheEpoch;
}

function openCacheDb(): Promise<IDBDatabase | null> {
	if (dbPromise) return dbPromise;

	dbPromise = new Promise<IDBDatabase | null>((resolve) => {
		try {
			if (typeof indexedDB === "undefined" || !indexedDB) {
				resolve(null);
				return;
			}
			const req = indexedDB.open(DB_NAME, DB_VERSION);
			req.onupgradeneeded = () => {
				const db = req.result;
				if (!db.objectStoreNames.contains(STORE_ARTIFACTS)) {
					db.createObjectStore(STORE_ARTIFACTS);
				}
				if (!db.objectStoreNames.contains(STORE_RUNS)) {
					db.createObjectStore(STORE_RUNS);
				}
			};
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => resolve(null);
			req.onblocked = () => resolve(null);
		} catch {
			resolve(null);
		}
	});

	return dbPromise;
}

export function computeCacheKey(
	engineId: string,
	bodySource: string,
	optionsJson: string,
	rawPipeline: boolean
): string {
	const input = `v2.1|${engineId.slice(0, 16)}|${rawPipeline ? "raw" : "std"}|${optionsJson}\n---\n${bodySource}`;
	let h1 = 0xdeadbeef;
	let h2 = 0x41c6ce57;
	for (let i = 0; i < input.length; i++) {
		const ch = input.charCodeAt(i);
		h1 = Math.imul(h1 ^ ch, 2654435761);
		h2 = Math.imul(h2 ^ ch, 1597334677);
	}
	h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
	h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
	return `tz2_${(h2 >>> 0).toString(16).padStart(8, "0")}${(h1 >>> 0).toString(16).padStart(8, "0")}_${input.length}`;
}

function rememberArtifactInMemory(key: string, artifact: CachedArtifact): void {
	if (memoryArtifacts.has(key)) {
		memoryArtifacts.delete(key);
	} else if (memoryArtifacts.size >= MEMORY_MAX_ARTIFACTS) {
		const oldest = memoryArtifacts.keys().next().value;
		if (oldest !== undefined) memoryArtifacts.delete(oldest);
	}
	memoryArtifacts.set(key, artifact);
}

export async function getCachedArtifact(key: string): Promise<CachedArtifact | null> {
	const memHit = memoryArtifacts.get(key);
	if (memHit) {
		rememberArtifactInMemory(key, memHit);
		return memHit;
	}

	const db = await openCacheDb();
	if (!db) return null;

	return new Promise<CachedArtifact | null>((resolve) => {
		try {
			const tx = db.transaction(STORE_ARTIFACTS, "readonly");
			const req = tx.objectStore(STORE_ARTIFACTS).get(key);
			req.onsuccess = () => {
				const val = req.result as CachedArtifact | undefined;
				if (val && typeof val.template === "string") {
					rememberArtifactInMemory(key, val);
					resolve(val);
				} else {
					resolve(null);
				}
			};
			req.onerror = () => resolve(null);
		} catch {
			resolve(null);
		}
	});
}

export async function setCachedArtifact(key: string, artifact: CachedArtifact): Promise<void> {
	rememberArtifactInMemory(key, artifact);

	const db = await openCacheDb();
	if (!db) return;

	await new Promise<void>((resolve) => {
		try {
			const tx = db.transaction(STORE_ARTIFACTS, "readwrite");
			tx.objectStore(STORE_ARTIFACTS).put(artifact, key);
			tx.oncomplete = () => resolve();
			tx.onerror = () => resolve();
			tx.onabort = () => resolve();
		} catch {
			resolve();
		}
	});
}

function cloneStoredRun(run: StoredRun): StoredRun {
	return {
		route: run.route,
		compressed: run.compressed,
		rawBytes: run.rawBytes,
		data: run.data.slice(0),
	};
}

export async function getStoredPreambleRun(
	engineId: string,
	route: string | undefined
): Promise<StoredRun | undefined> {
	if (!route) return undefined;
	const fullKey = `${engineId.slice(0, 16)}:${route}`;

	const mem = memoryRuns.get(fullKey);
	if (mem) return cloneStoredRun(mem);

	const db = await openCacheDb();
	if (!db) return undefined;

	return new Promise<StoredRun | undefined>((resolve) => {
		try {
			const tx = db.transaction(STORE_RUNS, "readonly");
			const req = tx.objectStore(STORE_RUNS).get(fullKey);
			req.onsuccess = () => {
				const val = req.result as StoredRun | undefined;
				if (val && val.data instanceof ArrayBuffer) {
					memoryRuns.set(fullKey, cloneStoredRun(val));
					resolve(cloneStoredRun(val));
				} else {
					resolve(undefined);
				}
			};
			req.onerror = () => resolve(undefined);
		} catch {
			resolve(undefined);
		}
	});
}

export async function saveStoredPreambleRun(
	engineId: string,
	epoch: number,
	run: StoredRun
): Promise<void> {
	if (epoch !== cacheEpoch) return;
	const fullKey = `${engineId.slice(0, 16)}:${run.route}`;
	const copy = cloneStoredRun(run);

	if (memoryRuns.has(fullKey)) {
		memoryRuns.delete(fullKey);
	} else if (memoryRuns.size >= MEMORY_MAX_RUNS) {
		const oldest = memoryRuns.keys().next().value;
		if (oldest !== undefined) memoryRuns.delete(oldest);
	}
	memoryRuns.set(fullKey, copy);

	const db = await openCacheDb();
	if (!db) return;

	await new Promise<void>((resolve) => {
		try {
			const tx = db.transaction(STORE_RUNS, "readwrite");
			tx.objectStore(STORE_RUNS).put(cloneStoredRun(copy), fullKey);
			tx.oncomplete = () => resolve();
			tx.onerror = () => resolve();
			tx.onabort = () => resolve();
		} catch {
			resolve();
		}
	});
}

export async function clearAllCaches(): Promise<void> {
	cacheEpoch++;
	memoryArtifacts.clear();
	memoryRuns.clear();

	const db = await openCacheDb();
	if (db) {
		await new Promise<void>((resolve) => {
			try {
				const tx = db.transaction([STORE_ARTIFACTS, STORE_RUNS], "readwrite");
				tx.objectStore(STORE_ARTIFACTS).clear();
				tx.objectStore(STORE_RUNS).clear();
				tx.oncomplete = () => resolve();
				tx.onerror = () => resolve();
				tx.onabort = () => resolve();
			} catch {
				resolve();
			}
		});
	}

	// Clean up legacy v1 TikzJax database if still present
	try {
		if (typeof indexedDB !== "undefined" && indexedDB) {
			indexedDB.deleteDatabase("TikzJax");
		}
	} catch {
		// Ignore
	}
}
