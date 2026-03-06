import { getActiveServiceIds, loadGtfsScheduleDataset, loadGtfsStatic } from "../adapters/gtfs.adapter";
import { config } from "../config";
import { MemoryCache } from "../cache/memory-cache";
import type { NetworkSnapshot } from "@metrovlc/shared";
import type { ScheduleDataset } from "../adapters/gtfs.adapter";

const networkCache = new MemoryCache<NetworkSnapshot>();
const scheduleDatasetCache = new MemoryCache<ScheduleDataset>();
const scheduleIndexCache = new MemoryCache<Map<string, number[]>>();

const normalizeName = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase();

const dateKeyForCache = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const buildScheduleLookupKey = (stationId: string, lineId: string, destination: string) =>
  `${stationId}::${lineId}::${normalizeName(destination)}`;

export async function getNetworkSnapshot(forceReload = false): Promise<NetworkSnapshot> {
  if (!forceReload) {
    const cached = networkCache.get("network");
    if (cached) return cached;
  }

  const snapshot = await loadGtfsStatic();
  networkCache.set("network", snapshot, config.cacheMs.network);
  return snapshot;
}

export async function getScheduleDataset(forceReload = false): Promise<ScheduleDataset> {
  if (!forceReload) {
    const cached = scheduleDatasetCache.get("schedule-dataset");
    if (cached) return cached;
  }

  const dataset = await loadGtfsScheduleDataset();
  scheduleDatasetCache.set("schedule-dataset", dataset, config.cacheMs.network);
  return dataset;
}

export async function getScheduleIndexForDate(date = new Date()): Promise<Map<string, number[]>> {
  const cacheKey = `schedule-index:${dateKeyForCache(date)}`;
  const cached = scheduleIndexCache.get(cacheKey);
  if (cached) return cached;

  const dataset = await getScheduleDataset();
  const activeServiceIds = getActiveServiceIds(dataset, date);
  const index = new Map<string, number[]>();

  activeServiceIds.forEach((serviceId) => {
    const departures = dataset.departuresByServiceId.get(serviceId) ?? [];
    departures.forEach((departure) => {
      const key = buildScheduleLookupKey(departure.stationId, departure.lineId, departure.destination);
      const times = index.get(key) ?? [];
      times.push(departure.departureSeconds);
      index.set(key, times);
    });
  });

  index.forEach((times) => times.sort((left, right) => left - right));
  scheduleIndexCache.set(cacheKey, index, 6 * 60 * 60 * 1000);
  return index;
}
