import { config } from "../config";
import { stationIdNameMap } from "@metrovlc/shared";
import { MemoryCache } from "../cache/memory-cache";
import { getStationRealtime } from "../adapters/fgv.adapter";
import type { RealtimeSnapshot, StationDeparture, StationDepartureResponse, TrainPosition, NetworkSnapshot, Direction, Line, LineVariant, Station } from "@metrovlc/shared";
import { getNetworkSnapshot } from "./gtfs.service";

const realtimeCache = new MemoryCache<RealtimeSnapshot>();
const stationDepartureCache = new MemoryCache<StationDepartureResponse>();

const normalizeStationName = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase();

const inferApproachProgress = (etaSeconds: number) => {
  const capped = Math.min(Math.max(etaSeconds, 0), 6 * 60);
  const remainingRatio = capped / (6 * 60);
  return Number((0.15 + (1 - remainingRatio) * 0.78).toFixed(3));
};

function getLineVariants(line: Line): Array<Pick<LineVariant, "stations">> {
  if (line.variants && line.variants.length > 0) {
    return line.variants;
  }

  return [{ stations: line.stations }];
}

function buildStationLookup(network: NetworkSnapshot) {
  const stationById = new Map<string, Station>();
  const idsByNormalizedName = new Map<string, string[]>();

  for (const station of network.stations) {
    stationById.set(station.id, station);
    const key = normalizeStationName(station.name);
    idsByNormalizedName.set(key, [...(idsByNormalizedName.get(key) ?? []), station.id]);
  }

  return { stationById, idsByNormalizedName };
}

function resolveDestinationStationId(
  destinationName: string,
  line: Line,
  idsByNormalizedName: Map<string, string[]>,
  stationById: Map<string, Station>,
): string | null {
  const normalizedDestination = normalizeStationName(destinationName);
  const exactMatches = idsByNormalizedName.get(normalizedDestination) ?? [];
  const lineStationSet = new Set(line.stations);

  const exactOnLine = exactMatches.find((stationId) => lineStationSet.has(stationId));
  if (exactOnLine) return exactOnLine;

  const partialMatch = line.stations.find((stationId) => {
    const station = stationById.get(stationId);
    if (!station) return false;
    const normalizedStation = normalizeStationName(station.name);
    return normalizedStation.includes(normalizedDestination) || normalizedDestination.includes(normalizedStation);
  });

  return partialMatch ?? null;
}

function pickVariantForRealtime(line: Line, stationId: string, destinationStationId: string | null) {
  const candidates = getLineVariants(line)
    .filter((variant) => variant.stations.includes(stationId))
    .sort((left, right) => left.stations.length - right.stations.length);

  if (candidates.length === 0) return null;
  if (!destinationStationId) return candidates[0];

  const exactCandidate = candidates.find((variant) => {
    const stationIndex = variant.stations.indexOf(stationId);
    const destinationIndex = variant.stations.indexOf(destinationStationId);
    return stationIndex !== -1 && destinationIndex !== -1 && stationIndex !== destinationIndex;
  });

  return exactCandidate ?? candidates.find((variant) => variant.stations.includes(destinationStationId)) ?? candidates[0];
}

function buildApproximateTrainPositions(network: NetworkSnapshot, stationRealtime: Array<{ stationId: string; departures: StationDeparture[] }>): TrainPosition[] {
  const linesById = new Map<string, Line>(network.lines.map((line) => [line.id, line]));
  const { stationById, idsByNormalizedName } = buildStationLookup(network);
  const trains: TrainPosition[] = [];
  const now = new Date().toISOString();

  stationRealtime.forEach(({ stationId, departures }) => {
    departures.forEach((departure) => {
      const line = linesById.get(departure.lineId);
      if (!line) return;

      const destinationStationId = resolveDestinationStationId(departure.direction, line, idsByNormalizedName, stationById);
      const variant = pickVariantForRealtime(line, stationId, destinationStationId);
      if (!variant) return;

      const stationIndex = variant.stations.indexOf(stationId);
      if (stationIndex === -1) return;

      const destinationIndex = destinationStationId ? variant.stations.indexOf(destinationStationId) : -1;
      const direction: Direction = destinationIndex !== -1 && destinationIndex < stationIndex ? "inbound" : "outbound";

      const approachIndex = direction === "outbound" ? stationIndex - 1 : stationIndex + 1;
      const fallbackForwardIndex = direction === "outbound" ? stationIndex + 1 : stationIndex - 1;
      const currentStationId = variant.stations[approachIndex] ?? null;
      const nextStationId = variant.stations[stationIndex] ?? variant.stations[fallbackForwardIndex] ?? stationId;
      const progress = inferApproachProgress(departure.etaMinutes * 60);

      trains.push({
        lineId: departure.lineId,
        direction,
        destination: departure.direction,
        currentStationId,
        nextStationId,
        etaSeconds: departure.etaMinutes * 60,
        occupancy: departure.occupancy,
        progress,
        timestamp: now,
      });
    });
  });

  return trains;
}

export async function getRealtimeSnapshot(stationIds: string[]): Promise<RealtimeSnapshot> {
  const cached = realtimeCache.get("realtime");
  if (cached) return cached;

  const network = await getNetworkSnapshot();
  const sourceStations = stationIds.length > 0 ? stationIds : network.stations.map((station) => station.id);
  const stationRealtime = await Promise.all(
    sourceStations.map(async (stationId) => {
      const realtime = await getStationRealtime(stationId);
      return {
        stationId,
        departures: realtime.departures,
      };
    }),
  );
  const trains = buildApproximateTrainPositions(network, stationRealtime);
  const snapshot: RealtimeSnapshot = {
    trains,
    updatedAt: new Date().toISOString(),
  };

  realtimeCache.set("realtime", snapshot, config.cacheMs.realtime);
  return snapshot;
}

export async function getStationDeparturesSnapshot(stationId: string): Promise<{
  stationName: string;
  departures: StationDeparture[];
}> {
  const cached = stationDepartureCache.get(`station:${stationId}`);
  if (cached) {
    return cached;
  }

  const realtime = await getStationRealtime(stationId);
  const payload: StationDepartureResponse = {
    stationName: realtime.stationName || stationIdNameMap[stationId] || stationId,
    departures: realtime.departures,
  };

  stationDepartureCache.set(`station:${stationId}`, payload, config.cacheMs.station);
  return payload;
}
