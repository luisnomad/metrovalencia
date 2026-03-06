import { loadGtfsStatic } from "../adapters/gtfs.adapter";
import { config } from "../config";
import { MemoryCache } from "../cache/memory-cache";
import type { NetworkSnapshot } from "@metrovlc/shared";

const networkCache = new MemoryCache<NetworkSnapshot>();

export async function getNetworkSnapshot(forceReload = false): Promise<NetworkSnapshot> {
  if (!forceReload) {
    const cached = networkCache.get("network");
    if (cached) return cached;
  }

  const snapshot = await loadGtfsStatic();
  networkCache.set("network", snapshot, config.cacheMs.network);
  return snapshot;
}
