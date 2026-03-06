import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import L from "leaflet";
import { useAppStore } from "../../stores/app-store";
import type {
  Line,
  LineVariant,
  Station,
  TrainPosition,
  Occupancy,
  ServiceAlert,
  Severity,
  StationDepartureResponse,
} from "@metrovlc/shared";
import { useSecondTick } from "../../hooks/use-second-tick";
import { getStationRelevantAlerts } from "../../lib/incidents";
import "leaflet/dist/leaflet.css";

type MetroMapProps = {
  lines: Line[];
  stations: Station[];
  trains: TrainPosition[];
  alerts: ServiceAlert[];
  selectedStationDepartures: StationDepartureResponse | null;
  selectedStationLoading: boolean;
};

type SvgPoint = {
  x: number;
  y: number;
};

type GeoPoint = {
  lat: number;
  lng: number;
};

type ViewportState = {
  width: number;
  height: number;
  zoom: number;
  revision: number;
};

type CorridorGroup = {
  fromStationId: string;
  toStationId: string;
  lineIds: string[];
};

type LineGeometry = {
  variantId: string;
  stations: string[];
  projectedShapePoints: SvgPoint[];
  renderedShapePoints: SvgPoint[];
  stationShapeIndexes: Map<string, number>;
};

const TILE_URL = "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png";
const INITIAL_CENTER: [number, number] = [39.4699, -0.3763];
const INITIAL_ZOOM = 12;
const PARALLEL_LINES_ZOOM = 13.9;
const PARALLEL_LINE_GAP_PX = 3.8;
const VALENCIA_METRO_DEFAULT_BOUNDS = L.latLngBounds(
  [39.405, -0.455],
  [39.505, -0.295],
);
const LINE_CLICK_DELAY_MS = 220;
const VIEWPORT_UPDATE_THROTTLE_MS = 120;

const pickLineId = (lineId: string) => lineId.trim();

const compareLineIds = (left: string, right: string) => {
  const leftPrefix = left.slice(0, 1);
  const rightPrefix = right.slice(0, 1);
  if (leftPrefix !== rightPrefix) {
    return leftPrefix.localeCompare(rightPrefix);
  }

  return Number(left.slice(1)) - Number(right.slice(1));
};

const occupancyColorClass = (occupancy: Occupancy) => {
  if (occupancy === "medium") return "medium-occupancy";
  if (occupancy === "high") return "high-occupancy";
  return "low-occupancy";
};

function projectPoint(map: L.Map, lat: number | string, lng: number | string): SvgPoint | null {
  const safeLat = Number(lat);
  const safeLng = Number(lng);
  if (!Number.isFinite(safeLat) || !Number.isFinite(safeLng)) return null;

  const point = map.latLngToContainerPoint([safeLat, safeLng]);
  return { x: Number(point.x.toFixed(1)), y: Number(point.y.toFixed(1)) };
}

function pointFromPolyline(points: SvgPoint[], ratio: number): SvgPoint {
  if (points.length === 0) {
    return { x: 0, y: 0 };
  }
  if (points.length === 1 || ratio <= 0) {
    return points[0];
  }
  if (ratio >= 1) {
    return points[points.length - 1];
  }

  const segments: number[] = [0];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const next = points[i];
    const length = Math.hypot(next.x - prev.x, next.y - prev.y);
    total += length;
    segments.push(total);
  }

  const target = total * ratio;
  for (let index = 1; index < segments.length; index += 1) {
    if (target <= segments[index]) {
      const prev = points[index - 1];
      const next = points[index];
      const span = segments[index] - segments[index - 1];
      const localRatio = span === 0 ? 0 : (target - segments[index - 1]) / span;
      return {
        x: prev.x + (next.x - prev.x) * localRatio,
        y: prev.y + (next.y - prev.y) * localRatio,
      };
    }
  }

  return points[points.length - 1];
}

function pointAndAngleFromPolyline(points: SvgPoint[], ratio: number): SvgPoint & { angle: number } {
  if (points.length === 0) {
    return { x: 0, y: 0, angle: 0 };
  }
  if (points.length === 1) {
    return { ...points[0], angle: 0 };
  }
  if (ratio <= 0) {
    const first = points[0];
    const next = points[1];
    return {
      ...first,
      angle: Math.atan2(next.y - first.y, next.x - first.x) * (180 / Math.PI),
    };
  }
  if (ratio >= 1) {
    const prev = points[points.length - 2];
    const last = points[points.length - 1];
    return {
      ...last,
      angle: Math.atan2(last.y - prev.y, last.x - prev.x) * (180 / Math.PI),
    };
  }

  const segments: number[] = [0];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const next = points[i];
    const length = Math.hypot(next.x - prev.x, next.y - prev.y);
    total += length;
    segments.push(total);
  }

  const target = total * ratio;
  for (let index = 1; index < segments.length; index += 1) {
    if (target <= segments[index]) {
      const prev = points[index - 1];
      const next = points[index];
      const span = segments[index] - segments[index - 1];
      const localRatio = span === 0 ? 0 : (target - segments[index - 1]) / span;
      return {
        x: prev.x + (next.x - prev.x) * localRatio,
        y: prev.y + (next.y - prev.y) * localRatio,
        angle: Math.atan2(next.y - prev.y, next.x - prev.x) * (180 / Math.PI),
      };
    }
  }

  const prev = points[points.length - 2];
  const last = points[points.length - 1];
  return {
    ...last,
    angle: Math.atan2(last.y - prev.y, last.x - prev.x) * (180 / Math.PI),
  };
}

function nearestPointIndex(points: GeoPoint[], target: GeoPoint): number {
  let bestIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    const distance = Math.hypot(point.lat - target.lat, point.lng - target.lng);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  }

  return bestIndex;
}

function slicePolyline(points: SvgPoint[], startIndex: number, endIndex: number): SvgPoint[] {
  if (points.length === 0) return [];

  const safeStart = Math.max(0, Math.min(points.length - 1, startIndex));
  const safeEnd = Math.max(0, Math.min(points.length - 1, endIndex));

  if (safeStart === safeEnd) {
    return [points[safeStart]];
  }

  if (safeStart < safeEnd) {
    return points.slice(safeStart, safeEnd + 1);
  }

  return [...points.slice(safeEnd, safeStart + 1)].reverse();
}

function segmentKey(fromStationId: string, toStationId: string): string {
  return [fromStationId, toStationId].sort().join("::");
}

function getLineVariants(line: Line): Array<Pick<LineVariant, "id" | "stations" | "shape">> {
  if (!line.variants || line.variants.length === 0) {
    return [{
      id: `${line.id}-main`,
      stations: line.stations,
      shape: line.shape,
    }];
  }

  const [primary] = [...line.variants].sort((left, right) => {
    if (left.stations.length !== right.stations.length) {
      return right.stations.length - left.stations.length;
    }
    if (left.shape.length !== right.shape.length) {
      return right.shape.length - left.shape.length;
    }
    return left.id.localeCompare(right.id);
  });

  if (!primary) {
    return [{
      id: `${line.id}-main`,
      stations: line.stations,
      shape: line.shape,
    }];
  }

  return [{
    id: primary.id,
    stations: primary.stations,
    shape: primary.shape,
  }];
}

function buildCorridorGroups(lines: Line[]): Map<string, CorridorGroup> {
  const corridors = new Map<string, CorridorGroup>();

  lines.forEach((line) => {
    getLineVariants(line).forEach((variant) => {
      for (let index = 1; index < variant.stations.length; index += 1) {
        const fromStationId = variant.stations[index - 1];
        const toStationId = variant.stations[index];
        const key = segmentKey(fromStationId, toStationId);
        const existing = corridors.get(key);

        if (!existing) {
          corridors.set(key, {
            fromStationId,
            toStationId,
            lineIds: [line.id],
          });
          continue;
        }

        if (!existing.lineIds.includes(line.id)) {
          existing.lineIds.push(line.id);
        }
      }
    });
  });

  corridors.forEach((corridor) => {
    corridor.lineIds.sort(compareLineIds);
  });

  return corridors;
}

function pointIndicesBetween(startIndex: number, endIndex: number): number[] {
  if (startIndex === endIndex) return [startIndex];

  const step = startIndex < endIndex ? 1 : -1;
  const indices: number[] = [];

  for (let index = startIndex; index !== endIndex + step; index += step) {
    indices.push(index);
  }

  return indices;
}

function applyParallelOffsets(
  line: Line,
  geometry: LineGeometry,
  corridors: Map<string, CorridorGroup>,
): SvgPoint[] {
  if (geometry.projectedShapePoints.length < 2) {
    return geometry.projectedShapePoints;
  }

  const deltaX = new Array(geometry.projectedShapePoints.length).fill(0);
  const deltaY = new Array(geometry.projectedShapePoints.length).fill(0);
  const counts = new Array(geometry.projectedShapePoints.length).fill(0);

  for (let stationIndex = 1; stationIndex < geometry.stations.length; stationIndex += 1) {
    const fromStationId = geometry.stations[stationIndex - 1];
    const toStationId = geometry.stations[stationIndex];
    const corridor = corridors.get(segmentKey(fromStationId, toStationId));
    if (!corridor || corridor.lineIds.length < 2) continue;

    const slot = corridor.lineIds.indexOf(line.id);
    if (slot === -1) continue;

    const fromShapeIndex = geometry.stationShapeIndexes.get(fromStationId);
    const toShapeIndex = geometry.stationShapeIndexes.get(toStationId);
    if (fromShapeIndex === undefined || toShapeIndex === undefined || fromShapeIndex === toShapeIndex) {
      continue;
    }

    const slotOffset = (slot - (corridor.lineIds.length - 1) / 2) * PARALLEL_LINE_GAP_PX;
    if (slotOffset === 0) continue;

    const segmentOffset = slotOffset;
    const indices = pointIndicesBetween(fromShapeIndex, toShapeIndex);

    indices.forEach((pointIndex, pointOffsetIndex) => {
      const prev = geometry.projectedShapePoints[indices[Math.max(0, pointOffsetIndex - 1)]];
      const next = geometry.projectedShapePoints[indices[Math.min(indices.length - 1, pointOffsetIndex + 1)]];

      const tangentX = next.x - prev.x;
      const tangentY = next.y - prev.y;
      const tangentLength = Math.hypot(tangentX, tangentY);
      if (tangentLength === 0) return;

      const normalX = -tangentY / tangentLength;
      const normalY = tangentX / tangentLength;

      deltaX[pointIndex] += normalX * segmentOffset;
      deltaY[pointIndex] += normalY * segmentOffset;
      counts[pointIndex] += 1;
    });
  }

  return geometry.projectedShapePoints.map((point, index) => {
    if (counts[index] === 0) return point;

    return {
      x: Number((point.x + deltaX[index] / counts[index]).toFixed(1)),
      y: Number((point.y + deltaY[index] / counts[index]).toFixed(1)),
    };
  });
}

function pointsToPath(points: SvgPoint[]): string | null {
  if (points.length < 2) return null;

  return points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ");
}

function buildNetworkBounds(lines: Line[], stations: Station[]): L.LatLngBounds | null {
  const latLngs: L.LatLngTuple[] = [];

  lines.forEach((line) => {
    getLineVariants(line).forEach((variant) => {
      variant.shape.forEach((point) => {
        if (Number.isFinite(point.lat) && Number.isFinite(point.lng)) {
          latLngs.push([point.lat, point.lng]);
        }
      });
    });
  });

  stations.forEach((station) => {
    if (Number.isFinite(station.lat) && Number.isFinite(station.lng)) {
      latLngs.push([station.lat, station.lng]);
    }
  });

  if (latLngs.length === 0) return null;
  return L.latLngBounds(latLngs);
}

function severityRank(severity: Severity) {
  if (severity === "critical") return 3;
  if (severity === "warning") return 2;
  return 1;
}

function mergeSeverity(current: Severity | null, next: Severity): Severity {
  if (!current) return next;
  return severityRank(next) > severityRank(current) ? next : current;
}

function suppressPointerEvent(
  event: ReactMouseEvent<SVGElement> | ReactKeyboardEvent<SVGElement> | ReactPointerEvent<SVGElement>,
) {
  event.preventDefault();
  event.stopPropagation();

  const nativeEvent = "nativeEvent" in event ? event.nativeEvent : null;
  nativeEvent?.stopImmediatePropagation?.();
}

function pickVariantForStation(line: Line, stationId: string) {
  const variants = getLineVariants(line)
    .filter((variant) => variant.stations.includes(stationId))
    .sort((left, right) => left.stations.length - right.stations.length);

  return variants[0] ?? null;
}

function pickGeometryForStationPair(
  geometries: LineGeometry[],
  fromStationId: string,
  toStationId: string,
): LineGeometry | null {
  let best: LineGeometry | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  geometries.forEach((geometry) => {
    const fromIndex = geometry.stationShapeIndexes.get(fromStationId);
    const toIndex = geometry.stationShapeIndexes.get(toStationId);
    if (fromIndex === undefined || toIndex === undefined || fromIndex === toIndex) {
      return;
    }

    const score = Math.abs(toIndex - fromIndex);
    if (score < bestScore) {
      best = geometry;
      bestScore = score;
    }
  });

  return best;
}

export function MetroMap({
  lines,
  stations,
  trains,
  alerts,
  selectedStationDepartures,
  selectedStationLoading,
}: MetroMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const pendingFrameRef = useRef<number | null>(null);
  const lineClickTimeoutRef = useRef<number | null>(null);
  const hasFittedNetworkRef = useRef(false);
  const lastViewportUpdateRef = useRef(0);

  const lineSelectionMode = useAppStore((state) => state.lineSelectionMode);
  const selectedLines = useAppStore((state) => state.selectedLines);
  const lineTrainVisibility = useAppStore((state) => state.lineTrainVisibility);
  const lineDestinationFilters = useAppStore((state) => state.lineDestinationFilters);
  const incidentsVisible = useAppStore((state) => state.incidentsVisible);
  const selectedStationId = useAppStore((state) => state.selectedStationId);
  const selectedStationLineId = useAppStore((state) => state.selectedStationLineId);
  const focusedStationId = useAppStore((state) => state.focusedStationId);
  const focusedStationLineId = useAppStore((state) => state.focusedStationLineId);
  const focusedLineId = useAppStore((state) => state.focusedLineId);
  const hoveredLineId = useAppStore((state) => state.hoveredLineId);
  const focusRequestVersion = useAppStore((state) => state.focusRequestVersion);
  const stationFocusRequestVersion = useAppStore((state) => state.stationFocusRequestVersion);
  const selectStation = useAppStore((state) => state.selectStation);
  const clearSelectedStation = useAppStore((state) => state.clearSelectedStation);
  const setHoveredLineId = useAppStore((state) => state.setHoveredLineId);
  const toggleLineActive = useAppStore((state) => state.toggleLineActive);
  const requestLineFocus = useAppStore((state) => state.requestLineFocus);

  const linesById = useMemo(() => {
    const map = new Map<string, Line>();
    lines.forEach((line) => map.set(line.id, line));
    return map;
  }, [lines]);

  const stationById = useMemo(() => {
    const map = new Map<string, Station>();
    stations.forEach((station) => map.set(station.id, station));
    return map;
  }, [stations]);

  const orderedLineIds = useMemo(
    () => [...lines].sort((left, right) => compareLineIds(left.id, right.id)).map((line) => line.id),
    [lines],
  );

  const [initError, setInitError] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [hoveredStationId, setHoveredStationId] = useState<string | null>(null);
  const [stationCountdownOrigin, setStationCountdownOrigin] = useState(() => Date.now());
  const trainClock = useSecondTick(trains.length > 0 || Boolean(selectedStationId));
  const [viewport, setViewport] = useState<ViewportState>({
    width: 0,
    height: 0,
    zoom: INITIAL_ZOOM,
    revision: 0,
  });
  const networkBounds = useMemo(() => buildNetworkBounds(lines, stations), [lines, stations]);

  const scheduleViewportUpdate = (force = false) => {
    const now = performance.now();
    if (!force && now - lastViewportUpdateRef.current < VIEWPORT_UPDATE_THROTTLE_MS) return;
    lastViewportUpdateRef.current = now;
    if (pendingFrameRef.current !== null) return;

    pendingFrameRef.current = requestAnimationFrame(() => {
      pendingFrameRef.current = null;
      const map = mapRef.current;
      if (!map) return;

      const size = map.getSize();
      const zoom = map.getZoom();
      setViewport((current) => ({
        width: size.x,
        height: size.y,
        zoom,
        revision: current.revision + 1,
      }));
    });
  };

  const getLinePoints = (map: L.Map, line: Line) => {
    const baseVariant = getLineVariants(line)[0];
    const shapePoints = baseVariant.shape
      .map((point) => projectPoint(map, point.lat, point.lng))
      .filter((point): point is SvgPoint => point !== null);

    if (shapePoints.length >= 2) return shapePoints;

    return baseVariant.stations
      .map((stationId) => stationById.get(stationId))
      .filter((station): station is Station => station !== undefined)
      .map((station) => projectPoint(map, station.lat, station.lng))
      .filter((point): point is SvgPoint => point !== null);
  };

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || !networkBounds) return;

    const boundedNetwork = networkBounds.pad(0.03);
    map.setMaxBounds(boundedNetwork);
    map.options.maxBoundsViscosity = 1;

    const minZoom = map.getBoundsZoom(boundedNetwork, false, L.point(24, 24));
    map.setMinZoom(minZoom);

    if (!hasFittedNetworkRef.current) {
      hasFittedNetworkRef.current = true;
      map.fitBounds(VALENCIA_METRO_DEFAULT_BOUNDS, { padding: [20, 20], maxZoom: 13.4 });
      scheduleViewportUpdate(true);
    }
  }, [mapReady, networkBounds]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || !focusedLineId) return;

    const line = linesById.get(focusedLineId);
    if (!line) return;

    const latLngs: L.LatLngTuple[] = [];
    getLineVariants(line).forEach((variant) => {
      variant.shape.forEach((point) => {
        if (Number.isFinite(point.lat) && Number.isFinite(point.lng)) {
          latLngs.push([point.lat, point.lng]);
        }
      });
    });
    if (latLngs.length === 0) {
      line.stations
        .map((stationId) => stationById.get(stationId))
        .filter((station): station is Station => station !== undefined)
        .forEach((station) => {
          latLngs.push([station.lat, station.lng]);
        });
    }
    if (latLngs.length === 0) return;

    const bounds = L.latLngBounds(latLngs);
    const size = map.getSize();
    const horizontalPadding = Math.max(8, Math.round(size.x * 0.012));
    const verticalPadding = Math.max(10, Math.round(size.y * 0.018));

    map.fitBounds(bounds, {
      paddingTopLeft: [horizontalPadding, verticalPadding],
      paddingBottomRight: [horizontalPadding, verticalPadding],
      maxZoom: 15.8,
    });
    scheduleViewportUpdate(true);
  }, [focusRequestVersion, focusedLineId, linesById, mapReady, stationById]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || !focusedStationId) return;

    const station = stationById.get(focusedStationId);
    if (!station) return;

    const preferredLineId = focusedStationLineId
      && station.lines.includes(focusedStationLineId)
      ? focusedStationLineId
      : selectedStationLineId && station.lines.includes(selectedStationLineId)
        ? selectedStationLineId
        : [...station.lines].sort(compareLineIds)[0] ?? null;

    const focusPoints: L.LatLngTuple[] = [[station.lat, station.lng]];
    if (preferredLineId) {
      const line = linesById.get(preferredLineId);
      if (line) {
        const variant = pickVariantForStation(line, focusedStationId);
        const stationIndex = variant?.stations.indexOf(focusedStationId) ?? -1;
        for (let offset = -1; offset <= 1; offset += 1) {
          const adjacentId = stationIndex >= 0 ? variant?.stations[stationIndex + offset] : undefined;
          if (!adjacentId || adjacentId === focusedStationId) continue;
          const adjacentStation = stationById.get(adjacentId);
          if (adjacentStation) {
            focusPoints.push([adjacentStation.lat, adjacentStation.lng]);
          }
        }
      }
    }

    const size = map.getSize();
    const paddingTopLeft: L.PointTuple = [
      Math.max(72, Math.round(size.x * 0.07)),
      Math.max(72, Math.round(size.y * 0.07)),
    ];
    const paddingBottomRight: L.PointTuple = [
      Math.max(220, Math.round(size.x * 0.18)),
      Math.max(170, Math.round(size.y * 0.16)),
    ];

    if (focusPoints.length === 1) {
      map.setView(focusPoints[0], Math.max(map.getZoom(), 16));
    } else {
      map.fitBounds(L.latLngBounds(focusPoints), {
        paddingTopLeft,
        paddingBottomRight,
        maxZoom: 16.2,
      });
    }
    scheduleViewportUpdate(true);
  }, [
    focusedStationId,
    focusedStationLineId,
    linesById,
    mapReady,
    selectedStationLineId,
    stationById,
    stationFocusRequestVersion,
  ]);

  useEffect(() => {
    if (!selectedStationDepartures) return;
    setStationCountdownOrigin(Date.now());
  }, [selectedStationDepartures]);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    let map: L.Map;
    try {
      map = L.map(mapContainerRef.current, {
        center: INITIAL_CENTER,
        zoom: INITIAL_ZOOM,
        zoomControl: true,
        attributionControl: false,
        maxBoundsViscosity: 1,
        zoomSnap: 0.25,
        zoomDelta: 0.5,
        wheelPxPerZoomLevel: 120,
      });
      mapRef.current = map;

      L.tileLayer(TILE_URL, {
        attribution: "&copy; CARTO",
        maxZoom: 19,
      }).addTo(map);

      map.invalidateSize();

      requestAnimationFrame(() => {
        map.invalidateSize();
        scheduleViewportUpdate(true);
      });

      map.whenReady(() => {
        setMapReady(true);
        scheduleViewportUpdate(true);
      });
    } catch (error) {
      setInitError(error instanceof Error ? error.message : "Unable to initialize map.");
      return;
    }

    const onViewChange = () => scheduleViewportUpdate(false);
    const onViewSettled = () => scheduleViewportUpdate(true);
    const onMapClick = () => {
      clearSelectedStation();
      setHoveredStationId(null);
    };

    map.on("move", onViewChange);
    map.on("moveend", onViewSettled);
    map.on("zoom", onViewChange);
    map.on("zoomend", onViewSettled);
    map.on("resize", onViewSettled);
    map.on("click", onMapClick);

    return () => {
      map.off("move", onViewChange);
      map.off("moveend", onViewSettled);
      map.off("zoom", onViewChange);
      map.off("zoomend", onViewSettled);
      map.off("resize", onViewSettled);
      map.off("click", onMapClick);
      if (pendingFrameRef.current !== null) {
        cancelAnimationFrame(pendingFrameRef.current);
        pendingFrameRef.current = null;
      }
      if (lineClickTimeoutRef.current !== null) {
        window.clearTimeout(lineClickTimeoutRef.current);
        lineClickTimeoutRef.current = null;
      }
      map.remove();
      mapRef.current = null;
    };
  }, [clearSelectedStation]);

  const projectedBase = useMemo(() => {
    const map = mapRef.current;
    if (!mapReady || !map || viewport.width === 0 || viewport.height === 0) {
      return { linePaths: [], projectedStations: [], lineGeometryById: new Map<string, LineGeometry[]>() };
    }

    const isLineActive = (lineId: string) =>
      lineSelectionMode === "all" || selectedLines.includes(lineId);

    const corridorGroups = buildCorridorGroups(lines);
    const lineGeometryById = new Map<string, LineGeometry[]>();
    const alertSeverityByLineId = new Map<string, Severity>();
    const alertSeverityByStationId = new Map<string, Severity>();

    if (incidentsVisible) {
      alerts.forEach((alert) => {
        alert.affectedLines.forEach((lineId) => {
          alertSeverityByLineId.set(
            lineId,
            mergeSeverity(alertSeverityByLineId.get(lineId) ?? null, alert.severity),
          );
        });

        alert.affectedStations.forEach((stationId) => {
          alertSeverityByStationId.set(
            stationId,
            mergeSeverity(alertSeverityByStationId.get(stationId) ?? null, alert.severity),
          );
        });
      });
    }

    lines.forEach((line) => {
      const variants = getLineVariants(line).map((variant) => {
        const projectedShapePoints = variant.shape
          .map((point) => projectPoint(map, point.lat, point.lng))
          .filter((point): point is SvgPoint => point !== null);

        const stationShapeIndexes = new Map<string, number>();
        if (variant.shape.length > 0) {
          variant.stations.forEach((stationId) => {
            const station = stationById.get(stationId);
            if (!station) return;

            stationShapeIndexes.set(
              stationId,
              nearestPointIndex(variant.shape, { lat: station.lat, lng: station.lng }),
            );
          });
        }

        const geometry: LineGeometry = {
          variantId: variant.id,
          stations: variant.stations,
          projectedShapePoints,
          renderedShapePoints: projectedShapePoints,
          stationShapeIndexes,
        };

        if (viewport.zoom >= PARALLEL_LINES_ZOOM) {
          geometry.renderedShapePoints = applyParallelOffsets(line, geometry, corridorGroups);
        }

        return geometry;
      });

      lineGeometryById.set(line.id, variants);
    });

    const linePaths = lines.flatMap((line) => {
      const geometries: LineGeometry[] = lineGeometryById.get(line.id) ?? [];
      const paths = geometries
        .map((geometry) => {
          const points = geometry.renderedShapePoints.length >= 2
            ? geometry.renderedShapePoints
            : getLinePoints(map, line);
          const path = pointsToPath(points);
          if (!path) return null;

          return {
            id: `${line.id}:${geometry.variantId}`,
            lineId: line.id,
            color: line.color,
            d: path,
            muted: !isLineActive(line.id),
            alertSeverity: alertSeverityByLineId.get(line.id) ?? null,
          };
        })
        .filter((path): path is NonNullable<typeof path> => path !== null);

      return paths;
    });

    const projectedStations = stations.flatMap((station) => {
      const point = projectPoint(map, station.lat, station.lng);
      if (!point) return [];

      return [{
        id: station.id,
        name: station.name,
        lines: station.lines,
        x: point.x,
        y: point.y,
        isHub: station.lines.length > 1,
        muted: !station.lines.some((lineId) => isLineActive(lineId)),
        selected: station.id === selectedStationId,
        alertSeverity: alertSeverityByStationId.get(station.id) ?? null,
        showLabel: station.id === selectedStationId
          || viewport.zoom >= 12.75 && station.lines.length > 1
          || viewport.zoom >= 14.2,
      }];
    });

    return { linePaths, projectedStations, lineGeometryById };
  }, [
    alerts,
    lineSelectionMode,
    incidentsVisible,
    lines,
    mapReady,
    selectedLines,
    selectedStationId,
    stations,
    viewport.height,
    viewport.revision,
    viewport.width,
    viewport.zoom,
  ]);

  const projectedTrains = useMemo(() => {
    const map = mapRef.current;
    if (!mapReady || !map || viewport.width === 0 || viewport.height === 0) {
      return [];
    }

    const isLineActive = (lineId: string) =>
      lineSelectionMode === "all" || selectedLines.includes(lineId);

    return trains
      .filter((train) => (lineTrainVisibility[train.lineId] ?? false))
      .filter((train) => isLineActive(train.lineId))
      .filter((train) => {
        const destinationFilter = lineDestinationFilters[train.lineId] ?? "";
        return destinationFilter === "" || train.destination === destinationFilter;
      })
      .flatMap((train, index) => {
        const line = linesById.get(pickLineId(train.lineId));
        if (!line) return [];
        const geometries: LineGeometry[] = projectedBase.lineGeometryById.get(line.id) ?? [];

        const timestampMs = Date.parse(train.timestamp);
        const elapsedSeconds = Number.isFinite(timestampMs) ? Math.max(0, (trainClock - timestampMs) / 1000) : 0;
        const progress = Math.min(0.995, Math.max(0, train.progress + elapsedSeconds / Math.max(train.etaSeconds, 1)));
        const fromStation = train.currentStationId ? stationById.get(train.currentStationId) ?? null : null;
        const toStation = stationById.get(train.nextStationId) ?? null;

        let point: (SvgPoint & { angle: number }) | null = null;
        if (
          fromStation
          && toStation
          && fromStation.id !== toStation.id
          && geometries.length > 0
        ) {
          const geometry: LineGeometry | null = pickGeometryForStationPair(geometries, fromStation.id, toStation.id);
          const fromShapeIndex = geometry?.stationShapeIndexes.get(fromStation.id);
          const toShapeIndex = geometry?.stationShapeIndexes.get(toStation.id);

          if (geometry && fromShapeIndex !== undefined && toShapeIndex !== undefined) {
            const segmentPoints = slicePolyline(
              geometry.renderedShapePoints,
              fromShapeIndex,
              toShapeIndex,
            );

            if (segmentPoints.length >= 2) {
              point = pointAndAngleFromPolyline(segmentPoints, progress);
            }
          }
        }

        if (!point) {
          const points = geometries[0] && geometries[0].renderedShapePoints.length >= 2
            ? geometries[0].renderedShapePoints
            : getLinePoints(map, line);
          if (points.length < 2) return [];
          point = pointAndAngleFromPolyline(points, progress);
        }

        return [{
          key: `${train.lineId}-${train.currentStationId ?? "current"}-${train.nextStationId}-${index}`,
          lineId: line.id,
          color: line.color,
          x: point.x,
          y: point.y,
          angle: point.angle,
          occupancy: train.occupancy,
        }];
      });
  }, [
    lineDestinationFilters,
    lineSelectionMode,
    lineTrainVisibility,
    linesById,
    mapReady,
    projectedBase.lineGeometryById,
    selectedLines,
    stationById,
    trainClock,
    trains,
    viewport.height,
    viewport.width,
  ]);

  const selectedStationOverlay = useMemo(() => {
    if (!selectedStationId) return null;
    return projectedBase.projectedStations.find((station) => station.id === selectedStationId) ?? null;
  }, [projectedBase.projectedStations, selectedStationId]);

  const hoveredStationOverlay = useMemo(() => {
    if (!hoveredStationId || hoveredStationId === selectedStationId) return null;
    return projectedBase.projectedStations.find((station) => station.id === hoveredStationId) ?? null;
  }, [hoveredStationId, projectedBase.projectedStations, selectedStationId]);
  const selectedStationAlerts = useMemo(
    () => incidentsVisible
      ? getStationRelevantAlerts(
        selectedStationId ? stationById.get(selectedStationId) ?? null : null,
        alerts,
        selectedStationLineId,
      ).slice(0, 2)
      : [],
    [alerts, incidentsVisible, selectedStationId, selectedStationLineId, stationById],
  );
  const hoveredStationAlerts = useMemo(
    () => incidentsVisible
      ? getStationRelevantAlerts(
        hoveredStationId ? stationById.get(hoveredStationId) ?? null : null,
        alerts,
        hoveredStationId && hoveredLineId && (stationById.get(hoveredStationId)?.lines.includes(hoveredLineId) ?? false)
          ? hoveredLineId
          : null,
      ).slice(0, 2)
      : [],
    [alerts, hoveredLineId, hoveredStationId, incidentsVisible, stationById],
  );

  const selectedDeparturesPreview = useMemo(() => {
    if (!selectedStationDepartures?.departures?.length) return [];
    return [...selectedStationDepartures.departures]
      .map((departure) => ({
        ...departure,
        etaSeconds: Math.max(
          0,
          Math.floor((departure.etaMinutes * 60_000 - (trainClock - stationCountdownOrigin)) / 1000),
        ),
      }))
      .sort((left, right) => left.etaSeconds - right.etaSeconds)
      .slice(0, 3);
  }, [selectedStationDepartures, stationCountdownOrigin, trainClock]);

  const handleStationSelection = (
    event: ReactMouseEvent<SVGElement> | ReactKeyboardEvent<SVGElement>,
    stationId: string,
  ) => {
    suppressPointerEvent(event);
    const station = stationById.get(stationId);
    const selectedLineId = station
      ? (
        hoveredLineId && station.lines.includes(hoveredLineId)
          ? hoveredLineId
          : focusedLineId && station.lines.includes(focusedLineId)
            ? focusedLineId
            : [...station.lines].sort(compareLineIds)[0] ?? null
      )
      : null;
    selectStation(stationId, selectedLineId);
  };

  const handleLineClick = (event: ReactMouseEvent<SVGPathElement>, lineId: string) => {
    event.stopPropagation();
    if (lineClickTimeoutRef.current !== null) {
      window.clearTimeout(lineClickTimeoutRef.current);
    }

    lineClickTimeoutRef.current = window.setTimeout(() => {
      toggleLineActive(lineId, orderedLineIds);
      lineClickTimeoutRef.current = null;
    }, LINE_CLICK_DELAY_MS);
  };

  const handleLineDoubleClick = (event: ReactMouseEvent<SVGPathElement>, lineId: string) => {
    event.stopPropagation();
    if (lineClickTimeoutRef.current !== null) {
      window.clearTimeout(lineClickTimeoutRef.current);
      lineClickTimeoutRef.current = null;
    }

    requestLineFocus(lineId);
  };

  return (
    <div className="relative h-full w-full">
      {initError ? <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 text-sm text-cyan-100">Map init error: {initError}</div> : null}
      <div
        ref={mapContainerRef}
        className="absolute inset-0 h-full w-full"
        style={{ width: "100%", height: "100%", zIndex: 1 }}
      />
      {viewport.width > 0 && viewport.height > 0 ? (
        <svg
          className="metro-overlay absolute inset-0 h-full w-full pointer-events-none"
          viewBox={`0 0 ${viewport.width} ${viewport.height}`}
          style={{ width: "100%", height: "100%" }}
        >
          <g id="lines">
            {projectedBase.linePaths.map((line) => (
              <path
                key={line.id}
                d={line.d}
                className={`line-path${line.muted ? " muted" : ""}${hoveredLineId === line.lineId ? " is-hovered" : ""}${line.alertSeverity ? ` is-alert is-alert-${line.alertSeverity}` : ""}`}
                data-line-id={line.lineId}
                stroke={line.color}
                style={{ pointerEvents: "auto", cursor: "pointer" }}
                onMouseEnter={() => setHoveredLineId(line.lineId)}
                onMouseLeave={() => setHoveredLineId(null)}
                onFocus={() => setHoveredLineId(line.lineId)}
                onBlur={() => setHoveredLineId(null)}
                onClick={(event) => handleLineClick(event, line.lineId)}
                onDoubleClick={(event) => handleLineDoubleClick(event, line.lineId)}
              />
            ))}
          </g>
          <g id="stations">
            {projectedBase.projectedStations.map((station) => (
              <g key={station.id}>
                {station.isHub && viewport.zoom >= 12.6 ? (
                  <circle
                    cx={station.x}
                    cy={station.y}
                    r={station.selected ? 9 : 7}
                    className={`station-hub${station.muted ? " muted" : ""}${station.selected ? " selected" : ""}`}
                  />
                ) : null}
                {station.alertSeverity ? (
                  <circle
                    cx={station.x}
                    cy={station.y}
                    r={station.selected ? 8.5 : 7.2}
                    className={`station-alert-halo is-alert-${station.alertSeverity}${station.muted ? " muted" : ""}`}
                    style={{ pointerEvents: "none" }}
                  />
                ) : null}
                <circle
                  cx={station.x}
                  cy={station.y}
                  r={station.selected ? 14 : 12}
                  className="station-hit-area"
                  data-station-id={station.id}
                  role="button"
                  tabIndex={0}
                  aria-label={station.name}
                  style={{ cursor: "pointer", pointerEvents: "auto" }}
                  onPointerDown={suppressPointerEvent}
                  onDoubleClick={suppressPointerEvent}
                  onClick={(event) => handleStationSelection(event, station.id)}
                  onMouseEnter={() => setHoveredStationId(station.id)}
                  onMouseLeave={() => setHoveredStationId((current) => current === station.id ? null : current)}
                  onFocus={() => setHoveredStationId(station.id)}
                  onBlur={() => setHoveredStationId((current) => current === station.id ? null : current)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      handleStationSelection(event, station.id);
                    }
                  }}
                >
                  <title>{`${station.name}${station.lines.length ? ` (${station.lines.join(", ")})` : ""}`}</title>
                </circle>
                <circle
                  cx={station.x}
                  cy={station.y}
                  r={station.selected ? 5 : station.muted ? 3 : 4}
                  className={`station-node${station.muted ? " muted" : ""}${station.selected ? " selected" : ""}`}
                  style={{ pointerEvents: "none" }}
                />
                {station.showLabel ? (
                  <text
                    x={station.x + 8}
                    y={station.y - 8}
                    className={`station-label${station.muted ? " muted" : ""}${station.selected ? " selected" : ""}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${station.name} station`}
                    style={{ cursor: "pointer", pointerEvents: "auto" }}
                    onPointerDown={suppressPointerEvent}
                    onDoubleClick={suppressPointerEvent}
                    onClick={(event) => handleStationSelection(event, station.id)}
                    onMouseEnter={() => setHoveredStationId(station.id)}
                    onMouseLeave={() => setHoveredStationId((current) => current === station.id ? null : current)}
                    onFocus={() => setHoveredStationId(station.id)}
                    onBlur={() => setHoveredStationId((current) => current === station.id ? null : current)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        handleStationSelection(event, station.id);
                      }
                    }}
                  >
                    {station.name}
                  </text>
                ) : null}
              </g>
            ))}
          </g>
          <g id="trains">
            {projectedTrains.map((train) => (
              <g
                key={train.key}
                className={`train-marker ${occupancyColorClass(train.occupancy)}`}
                data-line-id={train.lineId}
                transform={`translate(${train.x} ${train.y}) rotate(${train.angle})`}
                style={{ ["--train-color" as string]: train.color }}
              >
                <rect
                  x={-6.9}
                  y={-4.05}
                  width={10.35}
                  height={8.05}
                  rx={2.5}
                  className="train-marker-body"
                />
                <path
                  d="M 2.3 -5.2 L 8.05 0 L 2.3 5.2 Z"
                  className="train-marker-head"
                />
              </g>
            ))}
          </g>
        </svg>
      ) : null}
      <div className="absolute left-3 top-3 rounded bg-black/40 px-2 py-1 text-xs border border-cyan-500/35">
        Lines: {lines.length} · Stations: {stations.length} · Trains: {projectedTrains.length}
      </div>
      {hoveredStationOverlay ? (
        <div
          className="map-tooltip"
          style={{
            left: Math.min(Math.max(hoveredStationOverlay.x + 16, 12), Math.max(12, viewport.width - 220)),
            top: Math.min(Math.max(hoveredStationOverlay.y - 78, 12), Math.max(12, viewport.height - 120)),
          }}
        >
          <div className="map-tooltip-title">{hoveredStationOverlay.name}</div>
          <div className="map-tooltip-lines">{hoveredStationOverlay.lines.join(" · ")}</div>
          {hoveredStationAlerts.length > 0 ? (
            <div className="map-tooltip-alerts">{hoveredStationAlerts[0]?.title}</div>
          ) : null}
          <div className="map-tooltip-hint">Click for live departures</div>
        </div>
      ) : null}
      {selectedStationOverlay ? (
        <div
          className="map-station-card"
          style={{
            left: Math.min(Math.max(selectedStationOverlay.x + 18, 12), Math.max(12, viewport.width - 260)),
            top: Math.min(Math.max(selectedStationOverlay.y + 12, 12), Math.max(12, viewport.height - 180)),
          }}
        >
          <div className="map-station-card-header">
            <span>{selectedStationOverlay.name}</span>
          </div>
          <div className="map-station-card-lines">{selectedStationOverlay.lines.join(" · ")}</div>
          <div className="map-station-card-list">
            {selectedStationLoading ? <div className="map-station-card-empty">Loading departures...</div> : null}
            {!selectedStationLoading && selectedDeparturesPreview.length === 0 ? (
              <div className="map-station-card-empty">No live departures available.</div>
            ) : null}
            {!selectedStationLoading && selectedDeparturesPreview.map((departure, index) => (
              <div key={`${departure.lineId}-${departure.direction}-${index}`} className="map-station-card-row">
                <span>{departure.lineId}</span>
                <span>{departure.direction}</span>
                <span>
                  {departure.etaSeconds <= 0
                    ? "DEPARTING"
                    : `${Math.floor(departure.etaSeconds / 60)}:${String(departure.etaSeconds % 60).padStart(2, "0")}`}
                </span>
              </div>
            ))}
          </div>
          {selectedStationAlerts.length > 0 ? (
            <div className="map-station-card-alerts">
              {selectedStationAlerts.map((alert) => (
                <div key={alert.id} className={`map-station-card-alert is-${alert.severity}`}>
                  <span className="map-station-card-alert-title">{alert.title}</span>
                  <span className="map-station-card-alert-description">{alert.description}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {stations.length === 0 ? <div className="absolute right-3 top-3 text-xs bg-black/40 px-2 py-1 border border-cyan-500/30">No network loaded yet</div> : null}
    </div>
  );
}
