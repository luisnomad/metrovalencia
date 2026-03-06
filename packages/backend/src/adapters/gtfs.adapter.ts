import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultLineColors } from "@metrovlc/shared";
import type { GeoPoint, Line, Station, NetworkSnapshot } from "@metrovlc/shared";

type CsvRow = Record<string, string>;
type LineType = Line["type"];

type CanonicalLineMeta = {
  id: string;
  name: string;
  color: string;
  type: LineType;
};

const TRAM_LINES = new Set(["4", "6", "8", "10"]);

const parseCsv = (text: string): CsvRow[] => {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) return [];
  const headers = lines[0]!.split(",").map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const columns = line.split(",").map((c) => c.trim());
    const row: CsvRow = {};
    headers.forEach((header, index) => {
      row[header] = columns[index] ?? "";
    });
    return row;
  });
};

const safeNumber = (value: string): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const unique = <T>(items: T[]) => [...new Set(items)];

const compareLineIds = (left: string, right: string) => {
  const leftPrefix = left.slice(0, 1);
  const rightPrefix = right.slice(0, 1);
  if (leftPrefix !== rightPrefix) {
    return leftPrefix.localeCompare(rightPrefix);
  }

  return safeNumber(left.slice(1)) - safeNumber(right.slice(1));
};

const toCanonicalLineMeta = (row: CsvRow): CanonicalLineMeta | null => {
  const shortName = row.route_short_name?.trim();
  if (!shortName) return null;

  const type: LineType = TRAM_LINES.has(shortName) ? "tram" : "metro";
  const id = `${type === "tram" ? "T" : "L"}${shortName}`;
  const color = defaultLineColors[id] ?? (row.route_color ? `#${row.route_color.replace(/^#/, "")}` : "#9ca3af");

  return {
    id,
    name: `${type === "tram" ? "Tram" : "Metro"} ${shortName}`,
    color,
    type,
  };
};

const resolveGtfsDir = async (gtfsDir?: string): Promise<string> => {
  const explicitDir = gtfsDir ?? process.env.GTFS_DIR;
  if (explicitDir) return path.resolve(explicitDir);
  const dirname = path.dirname(fileURLToPath(import.meta.url));

  const candidates = [
    path.resolve(process.cwd(), "data/gtfs"),
    path.resolve(process.cwd(), "packages", "backend", "data", "gtfs"),
    path.resolve(dirname, "../../../../data/gtfs"),
  ];

  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // Ignore and try next candidate.
    }
  }

  throw new Error(
    `GTFS data directory not found. Checked: ${candidates.join(", ")}. Set GTFS_DIR to your data/gtfs folder.`,
  );
};

export async function loadGtfsStatic(gtfsDir?: string): Promise<NetworkSnapshot> {
  const resolvedGtfsDir = await resolveGtfsDir(gtfsDir);

  const [stopsRaw, routesRaw, tripsRaw, stopTimesRaw, shapesRaw] = await Promise.all([
    fs.readFile(path.join(resolvedGtfsDir, "stops.txt"), "utf8"),
    fs.readFile(path.join(resolvedGtfsDir, "routes.txt"), "utf8"),
    fs.readFile(path.join(resolvedGtfsDir, "trips.txt"), "utf8"),
    fs.readFile(path.join(resolvedGtfsDir, "stop_times.txt"), "utf8"),
    fs.readFile(path.join(resolvedGtfsDir, "shapes.txt"), "utf8"),
  ]);

  const stops = parseCsv(stopsRaw);
  const routes = parseCsv(routesRaw);
  const trips = parseCsv(tripsRaw);
  const stopTimes = parseCsv(stopTimesRaw);
  const shapes = parseCsv(shapesRaw);

  const stationMap = new Map<string, Station>();
  for (const row of stops) {
    const id = row.stop_id;
    if (!id) continue;
    stationMap.set(id, {
      id,
      name: row.stop_name ?? id,
      lat: safeNumber(row.stop_lat),
      lng: safeNumber(row.stop_lon),
      lines: [],
      accessible: true,
      isUnderground: false,
    });
  }

  const routeIdToLine = new Map<string, CanonicalLineMeta>();
  for (const row of routes) {
    const id = row.route_id;
    if (!id) continue;
    const canonicalLine = toCanonicalLineMeta(row);
    if (!canonicalLine) continue;
    routeIdToLine.set(id, canonicalLine);
  }

  const shapeIdToPoints = new Map<string, GeoPoint[]>();
  for (const row of shapes) {
    const shapeId = row.shape_id;
    if (!shapeId) continue;
    const sequence = safeNumber(row.shape_pt_sequence);
    const list = shapeIdToPoints.get(shapeId) ?? [];
    list.push({
      lat: safeNumber(row.shape_pt_lat),
      lng: safeNumber(row.shape_pt_lon),
      sequence,
    });
    shapeIdToPoints.set(shapeId, list);
  }
  for (const list of shapeIdToPoints.values()) {
    list.sort((a, b) => a.sequence - b.sequence);
  }

  const tripToShape = new Map<string, string>();
  const routeToTrips = new Map<string, string[]>();
  for (const row of trips) {
    const tripId = row.trip_id;
    const routeId = row.route_id;
    const shapeId = row.shape_id;
    if (!tripId || !routeId || !shapeId) continue;
    tripToShape.set(tripId, shapeId);
    if (!routeToTrips.has(routeId)) routeToTrips.set(routeId, []);
    routeToTrips.get(routeId)?.push(tripId);
  }

  const tripStations = new Map<string, Array<{ stopId: string; sequence: number }>>();
  for (const row of stopTimes) {
    const tripId = row.trip_id;
    const stopId = row.stop_id;
    if (!tripId || !stopId) continue;
    const sequence = safeNumber(row.stop_sequence);
    if (!tripStations.has(tripId)) tripStations.set(tripId, []);
    tripStations.get(tripId)?.push({ stopId, sequence });
  }

  const tripStationIds = new Map<string, string[]>();
  for (const [tripId, stopsForTrip] of tripStations.entries()) {
    const orderedStops = [...stopsForTrip]
      .sort((left, right) => left.sequence - right.sequence)
      .map((entry) => entry.stopId);
    tripStationIds.set(tripId, unique(orderedStops));
  }

  const lineMap = new Map<string, Line>();
  for (const [routeId, tripIds] of routeToTrips.entries()) {
    const lineMeta = routeIdToLine.get(routeId);
    if (!lineMeta) continue;
    const tripId = tripIds.reduce<string | undefined>((bestTripId, candidateTripId) => {
      if (!bestTripId) return candidateTripId;

      const bestStations = tripStationIds.get(bestTripId) ?? [];
      const candidateStations = tripStationIds.get(candidateTripId) ?? [];
      if (candidateStations.length !== bestStations.length) {
        return candidateStations.length > bestStations.length ? candidateTripId : bestTripId;
      }

      const bestShape = shapeIdToPoints.get(tripToShape.get(bestTripId) ?? "") ?? [];
      const candidateShape = shapeIdToPoints.get(tripToShape.get(candidateTripId) ?? "") ?? [];
      return candidateShape.length > bestShape.length ? candidateTripId : bestTripId;
    }, undefined);
    const shapeId = tripId ? tripToShape.get(tripId) : undefined;
    const stationSequence = tripId ? tripStationIds.get(tripId) ?? [] : [];
    const uniqueStations = unique(stationSequence);
    for (const stationId of uniqueStations) {
      const station = stationMap.get(stationId);
      if (station && !station.lines.includes(lineMeta.id)) {
        station.lines.push(lineMeta.id);
      }
    }

    const shape = shapeIdToPoints.get(shapeId ?? "") ?? [];
    const existingLine = lineMap.get(lineMeta.id);

    lineMap.set(lineMeta.id, {
      id: lineMeta.id,
      name: lineMeta.name,
      color: lineMeta.color,
      type: lineMeta.type,
      stations: existingLine && existingLine.stations.length >= uniqueStations.length
        ? existingLine.stations
        : uniqueStations,
      shape: existingLine && existingLine.shape.length >= shape.length
        ? existingLine.shape
        : shape,
    });
  }

  for (const station of stationMap.values()) {
    station.lines.sort(compareLineIds);
  }

  return {
    stations: [...stationMap.values()],
    lines: [...lineMap.values()].sort((left, right) => compareLineIds(left.id, right.id)),
  };
}
