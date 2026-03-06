import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultLineColors } from "@metrovlc/shared";
import type { GeoPoint, Line, LineVariant, Station, NetworkSnapshot } from "@metrovlc/shared";

type CsvRow = Record<string, string>;
type LineType = Line["type"];

type CanonicalLineMeta = {
  id: string;
  name: string;
  color: string;
  type: LineType;
};

export type ScheduledDeparture = {
  stationId: string;
  lineId: string;
  destination: string;
  departureSeconds: number;
};

type ServiceCalendar = {
  startDate: string;
  endDate: string;
  weekdays: [boolean, boolean, boolean, boolean, boolean, boolean, boolean];
};

export type ScheduleDataset = {
  departuresByServiceId: Map<string, ScheduledDeparture[]>;
  recurringCalendarByServiceId: Map<string, ServiceCalendar>;
  additionsByDate: Map<string, Set<string>>;
  removalsByDate: Map<string, Set<string>>;
};

const TRAM_LINES = new Set(["4", "6", "8", "10"]);
const MIN_VARIANT_TRIP_SHARE = 0.2;
const MIN_VARIANT_TRIPS = 2;
const MIN_TOTAL_TRIPS_FOR_ABSOLUTE_THRESHOLD = 10;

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

const normalizeDateKey = (value: string) => value.replace(/[^0-9]/g, "").slice(0, 8);

const parseTimeToSeconds = (value: string): number | null => {
  const match = value.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})$/);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return null;
  }

  return hours * 3600 + minutes * 60 + seconds;
};

const compareLineIds = (left: string, right: string) => {
  const leftPrefix = left.slice(0, 1);
  const rightPrefix = right.slice(0, 1);
  if (leftPrefix !== rightPrefix) {
    return leftPrefix.localeCompare(rightPrefix);
  }

  return safeNumber(left.slice(1)) - safeNumber(right.slice(1));
};

const appendUniqueInOrder = (current: string[], next: string[]) => {
  const seen = new Set(current);
  const merged = [...current];

  next.forEach((item) => {
    if (seen.has(item)) return;
    seen.add(item);
    merged.push(item);
  });

  return merged;
};

const dedupeConsecutivePoints = (points: GeoPoint[]) => {
  return points.filter((point, index) => {
    const previous = points[index - 1];
    return !previous || previous.lat !== point.lat || previous.lng !== point.lng;
  });
};

const buildVariantShape = (
  stationIds: string[],
  fullShape: GeoPoint[],
  stationMap: Map<string, Station>,
): GeoPoint[] => {
  const stationPolyline = stationIds
    .map((stationId, index) => {
      const station = stationMap.get(stationId);
      if (!station) return null;

      return {
        lat: station.lat,
        lng: station.lng,
        sequence: index,
      };
    })
    .filter((point): point is GeoPoint => point !== null);

  if (fullShape.length < 2 || stationPolyline.length < 2) {
    return stationPolyline;
  }

  const shapeIndices: number[] = [];
  let previousIndex = -1;

  stationIds.forEach((stationId) => {
    const station = stationMap.get(stationId);
    if (!station) return;

    let bestForwardIndex = -1;
    let bestForwardDistance = Number.POSITIVE_INFINITY;
    let bestAnyIndex = -1;
    let bestAnyDistance = Number.POSITIVE_INFINITY;

    fullShape.forEach((point, pointIndex) => {
      const distance = Math.hypot(point.lat - station.lat, point.lng - station.lng);
      if (distance < bestAnyDistance) {
        bestAnyDistance = distance;
        bestAnyIndex = pointIndex;
      }
      if (pointIndex >= previousIndex && distance < bestForwardDistance) {
        bestForwardDistance = distance;
        bestForwardIndex = pointIndex;
      }
    });

    const nextIndex = bestForwardIndex !== -1 ? bestForwardIndex : bestAnyIndex;
    if (nextIndex !== -1) {
      shapeIndices.push(nextIndex);
      previousIndex = nextIndex;
    }
  });

  if (shapeIndices.length < 2) {
    return stationPolyline;
  }

  const variantShape: GeoPoint[] = [];
  shapeIndices.forEach((shapeIndex, index) => {
    if (index === 0) {
      variantShape.push(fullShape[shapeIndex]!);
      return;
    }

    const previousShapeIndex = shapeIndices[index - 1]!;
    if (shapeIndex === previousShapeIndex) {
      variantShape.push(fullShape[shapeIndex]!);
      return;
    }

    const slice = shapeIndex > previousShapeIndex
      ? fullShape.slice(previousShapeIndex + 1, shapeIndex + 1)
      : [...fullShape.slice(shapeIndex, previousShapeIndex)].reverse();
    variantShape.push(...slice);
  });

  const normalizedShape = dedupeConsecutivePoints(
    variantShape.map((point, index) => ({
      lat: point.lat,
      lng: point.lng,
      sequence: index,
    })),
  );

  return normalizedShape.length >= 2 ? normalizedShape : stationPolyline;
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

function isServiceActiveOnDate(dateKey: string, weekday: number, calendar: ServiceCalendar | undefined) {
  if (!calendar) return false;
  return dateKey >= calendar.startDate && dateKey <= calendar.endDate && calendar.weekdays[weekday];
}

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
  const tripToHeadsign = new Map<string, string>();
  const routeToTrips = new Map<string, string[]>();
  for (const row of trips) {
    const tripId = row.trip_id;
    const routeId = row.route_id;
    const shapeId = row.shape_id;
    if (!tripId || !routeId || !shapeId) continue;
    tripToShape.set(tripId, shapeId);
    tripToHeadsign.set(tripId, row.trip_headsign?.trim() ?? "");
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
  const lineVariantTripCountByKey = new Map<string, Map<string, number>>();
  for (const [routeId, tripIds] of routeToTrips.entries()) {
    const lineMeta = routeIdToLine.get(routeId);
    if (!lineMeta) continue;
    const existingLine = lineMap.get(lineMeta.id);
    const variantTripCounts = lineVariantTripCountByKey.get(lineMeta.id) ?? new Map<string, number>();
    const variantsByKey = new Map<string, LineVariant>(
      (existingLine?.variants ?? []).map((variant) => [variant.stations.join(">"), variant]),
    );

    let longestShape = existingLine?.shape ?? [];

    tripIds.forEach((tripId) => {
      const stationSequence = tripStationIds.get(tripId) ?? [];
      const uniqueStations = unique(stationSequence);
      if (uniqueStations.length === 0) return;

      const shapeId = tripToShape.get(tripId) ?? "";
      const shape = shapeIdToPoints.get(shapeId) ?? [];
      const headsign = tripToHeadsign.get(tripId) ?? "";
      const variantKey = uniqueStations.join(">");
      const existingVariant = variantsByKey.get(variantKey);
      const variantShape = buildVariantShape(uniqueStations, shape, stationMap);
      variantTripCounts.set(variantKey, (variantTripCounts.get(variantKey) ?? 0) + 1);

      variantsByKey.set(variantKey, {
        id: existingVariant?.id ?? `${lineMeta.id}-${variantKey}`,
        stations: uniqueStations,
        shape: existingVariant && existingVariant.shape.length >= variantShape.length
          ? existingVariant.shape
          : variantShape,
        destinations: unique([...(existingVariant?.destinations ?? []), ...(headsign ? [headsign] : [])]).sort(),
      });

      if (shape.length > longestShape.length) {
        longestShape = shape;
      }
    });
    lineVariantTripCountByKey.set(lineMeta.id, variantTripCounts);

    const variantsWithCounts = [...variantsByKey.entries()].map(([key, variant]) => ({
      key,
      variant,
      tripCount: variantTripCounts.get(key) ?? 0,
    }));
    const maxTripCount = variantsWithCounts.reduce(
      (max, entry) => Math.max(max, entry.tripCount),
      0,
    );
    const minTripCount = maxTripCount >= MIN_TOTAL_TRIPS_FOR_ABSOLUTE_THRESHOLD
      ? Math.max(MIN_VARIANT_TRIPS, Math.ceil(maxTripCount * MIN_VARIANT_TRIP_SHARE))
      : 1;

    let retainedVariants = variantsWithCounts
      .filter((entry) => entry.tripCount >= minTripCount)
      .sort((left, right) => {
        if (left.tripCount !== right.tripCount) {
          return right.tripCount - left.tripCount;
        }
        if (left.variant.stations.length !== right.variant.stations.length) {
          return right.variant.stations.length - left.variant.stations.length;
        }
        if (left.variant.shape.length !== right.variant.shape.length) {
          return right.variant.shape.length - left.variant.shape.length;
        }
        return left.variant.id.localeCompare(right.variant.id);
      });

    if (retainedVariants.length === 0 && variantsWithCounts.length > 0) {
      retainedVariants = [...variantsWithCounts].sort((left, right) => {
        if (left.tripCount !== right.tripCount) {
          return right.tripCount - left.tripCount;
        }
        if (left.variant.stations.length !== right.variant.stations.length) {
          return right.variant.stations.length - left.variant.stations.length;
        }
        if (left.variant.shape.length !== right.variant.shape.length) {
          return right.variant.shape.length - left.variant.shape.length;
        }
        return left.variant.id.localeCompare(right.variant.id);
      }).slice(0, 1);
    }

    const filteredVariants = retainedVariants.map((entry) => entry.variant);
    let mergedStations: string[] = [];
    filteredVariants.forEach((variant) => {
      mergedStations = appendUniqueInOrder(mergedStations, variant.stations);
    });
    if (mergedStations.length === 0) {
      mergedStations = existingLine?.stations ?? [];
    }

    const primaryVariant = filteredVariants[0] ?? null;
    const lineShape = primaryVariant?.shape.length
      ? primaryVariant.shape
      : longestShape;

    for (const stationId of mergedStations) {
      const station = stationMap.get(stationId);
      if (station && !station.lines.includes(lineMeta.id)) {
        station.lines.push(lineMeta.id);
      }
    }

    lineMap.set(lineMeta.id, {
      id: lineMeta.id,
      name: lineMeta.name,
      color: lineMeta.color,
      type: lineMeta.type,
      stations: mergedStations,
      shape: lineShape,
      variants: filteredVariants.sort((left, right) => {
        if (left.stations.length !== right.stations.length) {
          return right.stations.length - left.stations.length;
        }

        if (left.shape.length !== right.shape.length) {
          return right.shape.length - left.shape.length;
        }

        return left.id.localeCompare(right.id);
      }),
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

export async function loadGtfsScheduleDataset(gtfsDir?: string): Promise<ScheduleDataset> {
  const resolvedGtfsDir = await resolveGtfsDir(gtfsDir);

  const [routesRaw, tripsRaw, stopTimesRaw, calendarRaw, calendarDatesRaw] = await Promise.all([
    fs.readFile(path.join(resolvedGtfsDir, "routes.txt"), "utf8"),
    fs.readFile(path.join(resolvedGtfsDir, "trips.txt"), "utf8"),
    fs.readFile(path.join(resolvedGtfsDir, "stop_times.txt"), "utf8"),
    fs.readFile(path.join(resolvedGtfsDir, "calendar.txt"), "utf8"),
    fs.readFile(path.join(resolvedGtfsDir, "calendar_dates.txt"), "utf8"),
  ]);

  const routes = parseCsv(routesRaw);
  const trips = parseCsv(tripsRaw);
  const stopTimes = parseCsv(stopTimesRaw);
  const calendarRows = parseCsv(calendarRaw);
  const calendarDateRows = parseCsv(calendarDatesRaw);

  const routeIdToLine = new Map<string, CanonicalLineMeta>();
  for (const row of routes) {
    const routeId = row.route_id;
    if (!routeId) continue;
    const canonicalLine = toCanonicalLineMeta(row);
    if (!canonicalLine) continue;
    routeIdToLine.set(routeId, canonicalLine);
  }

  const tripMetaById = new Map<string, { serviceId: string; lineId: string; destination: string }>();
  for (const row of trips) {
    const tripId = row.trip_id;
    const routeId = row.route_id;
    const serviceId = row.service_id;
    if (!tripId || !routeId || !serviceId) continue;

    const line = routeIdToLine.get(routeId);
    if (!line) continue;

    tripMetaById.set(tripId, {
      serviceId,
      lineId: line.id,
      destination: row.trip_headsign?.trim() || line.name,
    });
  }

  const departuresByServiceId = new Map<string, ScheduledDeparture[]>();
  for (const row of stopTimes) {
    const tripId = row.trip_id;
    const stationId = row.stop_id;
    if (!tripId || !stationId) continue;

    const tripMeta = tripMetaById.get(tripId);
    if (!tripMeta) continue;

    const departureSeconds = parseTimeToSeconds(row.departure_time || row.arrival_time);
    if (departureSeconds === null) continue;

    const departures = departuresByServiceId.get(tripMeta.serviceId) ?? [];
    departures.push({
      stationId,
      lineId: tripMeta.lineId,
      destination: tripMeta.destination,
      departureSeconds,
    });
    departuresByServiceId.set(tripMeta.serviceId, departures);
  }

  for (const departures of departuresByServiceId.values()) {
    departures.sort((left, right) => left.departureSeconds - right.departureSeconds);
  }

  const recurringCalendarByServiceId = new Map<string, ServiceCalendar>();
  for (const row of calendarRows) {
    const serviceId = row.service_id;
    const startDate = normalizeDateKey(row.start_date);
    const endDate = normalizeDateKey(row.end_date);
    if (!serviceId || !startDate || !endDate) continue;

    recurringCalendarByServiceId.set(serviceId, {
      startDate,
      endDate,
      weekdays: [
        row.sunday?.trim() === "1",
        row.monday?.trim() === "1",
        row.tuesday?.trim() === "1",
        row.wednesday?.trim() === "1",
        row.thursday?.trim() === "1",
        row.friday?.trim() === "1",
        row.saturday?.trim() === "1",
      ],
    });
  }

  const additionsByDate = new Map<string, Set<string>>();
  const removalsByDate = new Map<string, Set<string>>();
  for (const row of calendarDateRows) {
    const serviceId = row.service_id;
    const dateKey = normalizeDateKey(row.date);
    const exceptionType = row.exception_type?.trim();
    if (!serviceId || !dateKey || !exceptionType) continue;

    const target = exceptionType === "1" ? additionsByDate : exceptionType === "2" ? removalsByDate : null;
    if (!target) continue;

    const services = target.get(dateKey) ?? new Set<string>();
    services.add(serviceId);
    target.set(dateKey, services);
  }

  return {
    departuresByServiceId,
    recurringCalendarByServiceId,
    additionsByDate,
    removalsByDate,
  };
}

export function getActiveServiceIds(dataset: ScheduleDataset, date: Date): Set<string> {
  const dateKey = [
    date.getFullYear().toString().padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("");
  const weekday = date.getDay();
  const serviceIds = new Set<string>();

  for (const [serviceId, calendar] of dataset.recurringCalendarByServiceId.entries()) {
    if (isServiceActiveOnDate(dateKey, weekday, calendar)) {
      serviceIds.add(serviceId);
    }
  }

  dataset.additionsByDate.get(dateKey)?.forEach((serviceId) => serviceIds.add(serviceId));
  dataset.removalsByDate.get(dateKey)?.forEach((serviceId) => serviceIds.delete(serviceId));

  return serviceIds;
}
