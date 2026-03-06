# GTFS to Corridors — Conversion Algorithm

## Overview

Transit GTFS data models routes as individual trips, but for SVG map rendering we need
to know which lines share track segments. This document describes how to convert GTFS
shapes and stop sequences into the corridor model used by the metro-svg-map skill.

## Step 1: Parse GTFS Files

Load these files from this folder:
```
shapes.txt    → shape_id, shape_pt_lat, shape_pt_lon, shape_pt_sequence
routes.txt    → route_id, route_short_name, route_color, route_type
trips.txt     → trip_id, route_id, shape_id, direction_id
stops.txt     → stop_id, stop_name, stop_lat, stop_lon
stop_times.txt → trip_id, stop_id, stop_sequence, arrival_time, departure_time
```

## Step 2: Build Route → Shape Mapping

```typescript
// Group trips by route + direction to get canonical shape per route/direction
const routeShapes: Map<string, string[]> = new Map();
// key: `${route_id}_${direction_id}`, value: shape_id(s)

for (const trip of trips) {
  const key = `${trip.route_id}_${trip.direction_id}`;
  if (!routeShapes.has(key)) routeShapes.set(key, []);
  routeShapes.get(key)!.push(trip.shape_id);
}

// Pick canonical shape per route/direction (most common shape_id)
```

## Step 3: Build Shape Polylines

```typescript
interface ShapePolyline {
  shapeId: string;
  points: { lat: number; lng: number; seq: number }[];
}

// Parse shapes.txt, group by shape_id, sort by shape_pt_sequence
const shapePolylines: Map<string, ShapePolyline> = new Map();
```

## Step 4: Simplify Paths

Raw GTFS shapes often have hundreds of points per line. Simplify using Douglas-Peucker:

```typescript
function douglasPeucker(points: Point[], tolerance: number): Point[] {
  if (points.length <= 2) return points;
  
  // Find point with maximum distance from line between first and last
  let maxDist = 0;
  let maxIdx = 0;
  
  const start = points[0];
  const end = points[points.length - 1];
  
  for (let i = 1; i < points.length - 1; i++) {
    const dist = perpendicularDistance(points[i], start, end);
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }
  
  if (maxDist > tolerance) {
    const left = douglasPeucker(points.slice(0, maxIdx + 1), tolerance);
    const right = douglasPeucker(points.slice(maxIdx), tolerance);
    return [...left.slice(0, -1), ...right];
  }
  
  return [start, end];
}

// Tolerance for metro-scale maps: ~0.00005° (about 5 meters)
// Adjust based on desired detail level
```

## Step 5: Identify Shared Segments (Corridor Detection)

This is the core algorithm. Two route shapes "share a segment" when their polylines
run close to each other for a sequence of points.

### Approach: Point-to-Segment Proximity

```typescript
const PROXIMITY_THRESHOLD = 0.0003; // ~30 meters, adjust for your network

interface SharedSegment {
  lines: string[];          // route IDs sharing this segment
  startPoint: Point;
  endPoint: Point;
  centerline: Point[];      // averaged centerline
}

function findSharedSegments(
  shapes: Map<string, ShapePolyline>,
  routeToShape: Map<string, string>,
): SharedSegment[] {
  
  const segments: SharedSegment[] = [];
  const routeIds = Array.from(routeToShape.keys());
  
  // For each pair of routes, check if their shapes overlap
  for (let i = 0; i < routeIds.length; i++) {
    for (let j = i + 1; j < routeIds.length; j++) {
      const shapeA = shapes.get(routeToShape.get(routeIds[i])!);
      const shapeB = shapes.get(routeToShape.get(routeIds[j])!);
      
      if (!shapeA || !shapeB) continue;
      
      // Find runs of consecutive points where shapeA and shapeB
      // are within PROXIMITY_THRESHOLD of each other
      const overlaps = findOverlappingRuns(shapeA.points, shapeB.points);
      
      for (const overlap of overlaps) {
        // Check if this overlap extends an existing segment
        // or starts a new one
        mergeIntoSegments(segments, routeIds[i], routeIds[j], overlap);
      }
    }
  }
  
  return segments;
}
```

### Alternative: Stop-Sequence Based (Simpler, Often Sufficient)

If shapes.txt is missing or unreliable, use stop sequences to infer shared corridors:

```typescript
function findSharedCorridorsFromStops(
  stopSequences: Map<string, string[]>, // route_id → ordered stop_ids
): Corridor[] {
  
  const corridors: Corridor[] = [];
  const routeIds = Array.from(stopSequences.keys());
  
  for (let i = 0; i < routeIds.length; i++) {
    for (let j = i + 1; j < routeIds.length; j++) {
      const stopsA = stopSequences.get(routeIds[i])!;
      const stopsB = stopSequences.get(routeIds[j])!;
      
      // Find longest common subsequence of stop IDs
      const shared = longestCommonSubsequence(stopsA, stopsB);
      
      if (shared.length >= 2) {
        // These routes share a corridor through these stops
        corridors.push({
          id: `corridor_${corridors.length}`,
          lines: [routeIds[i], routeIds[j]],
          stops: shared,
          // Centerline = straight lines between stop coordinates
        });
      }
    }
  }
  
  // Merge corridors that share the same stop sequence
  return mergeCorridors(corridors);
}
```

## Step 6: Build Corridor Centerlines

For each corridor, compute the centerline by averaging the contributing shape polylines:

```typescript
function computeCenterline(
  corridorShapes: ShapePolyline[],  // all shapes in this corridor
  startStop: Point,
  endStop: Point,
): Point[] {
  // 1. Clip each shape to the corridor extent (between start/end stops)
  // 2. Resample all clipped shapes to equal number of points
  // 3. Average corresponding points
  // 4. Simplify result
  
  const clipped = corridorShapes.map(s => clipToExtent(s, startStop, endStop));
  const resampled = clipped.map(s => resampleToCount(s, 50));
  
  const centerline: Point[] = [];
  for (let i = 0; i < 50; i++) {
    const avgLat = resampled.reduce((sum, s) => sum + s[i].lat, 0) / resampled.length;
    const avgLng = resampled.reduce((sum, s) => sum + s[i].lng, 0) / resampled.length;
    centerline.push({ lat: avgLat, lng: avgLng });
  }
  
  return douglasPeucker(centerline, 0.00003);
}
```

## Step 7: Identify Junctions

Junctions are points where corridors start, end, split, or merge:

```typescript
function identifyJunctions(corridors: Corridor[], stations: Station[]): Junction[] {
  const junctions: Junction[] = [];
  
  // Every corridor start/end is a potential junction
  for (const corridor of corridors) {
    const startStation = findNearestStation(corridor.centerline[0], stations);
    const endStation = findNearestStation(
      corridor.centerline[corridor.centerline.length - 1], stations
    );
    
    addOrMergeJunction(junctions, startStation, corridor.id);
    addOrMergeJunction(junctions, endStation, corridor.id);
  }
  
  // Classify junctions
  for (const junction of junctions) {
    if (junction.corridors.length === 1) {
      junction.type = 'terminus';
    } else if (junction.corridors.length === 2) {
      junction.type = 'station'; // through station
    } else {
      junction.type = 'split'; // 3+ corridors = branching point
    }
  }
  
  return junctions;
}
```

## Step 8: Compute Line Ordering Within Corridors

Lines within a corridor must maintain consistent left-to-right ordering. Use a deterministic rule:

```typescript
function orderLinesInCorridor(lineIds: string[]): string[] {
  // Sort by line number for consistency
  // L1, L2, L3... with trams (T4, T6...) after metros
  return lineIds.sort((a, b) => {
    const numA = parseInt(a.replace(/\D/g, ''));
    const numB = parseInt(b.replace(/\D/g, ''));
    const typeA = a.startsWith('T') ? 1 : 0;
    const typeB = b.startsWith('T') ? 1 : 0;
    if (typeA !== typeB) return typeA - typeB;
    return numA - numB;
  });
}
```

## Step 9: Assign Stations to Corridors

```typescript
function assignStationsToCorridor(
  corridor: Corridor,
  stations: Station[],
  stopSequences: Map<string, string[]>,
): StationPlacement[] {
  
  const placements: StationPlacement[] = [];
  
  // Get all stops that any line in this corridor passes through
  // in the corridor's extent
  for (const lineId of corridor.lines) {
    const stops = stopSequences.get(lineId) || [];
    for (const stopId of stops) {
      const station = stations.find(s => s.id === stopId);
      if (!station) continue;
      
      // Project station onto corridor centerline
      const projection = projectPointOnPolyline(
        { lat: station.lat, lng: station.lng },
        corridor.centerline
      );
      
      if (projection.distance < PROXIMITY_THRESHOLD) {
        placements.push({
          stationId: stopId,
          corridorId: corridor.id,
          position: projection.point,
          parameter: projection.t,       // 0-1 along corridor
          trackAngle: projection.angle,  // direction of corridor at this point
        });
      }
    }
  }
  
  // Deduplicate (same station may appear for multiple lines)
  return deduplicateByStationId(placements);
}
```

## Output Format

The final output should be a JSON structure ready for the SVG renderer:

```typescript
interface MetroNetwork {
  corridors: {
    id: string;
    lines: { id: string; color: string; order: number }[];
    centerline: Point[];        // simplified polyline
    stations: {
      id: string;
      name: string;
      position: Point;          // on centerline
      trackAngle: number;       // radians
      isTransfer: boolean;      // serves lines from other corridors too
    }[];
  }[];
  
  junctions: {
    id: string;
    position: Point;
    type: 'station' | 'split' | 'merge' | 'terminus';
    corridorIds: string[];
    // For splits/merges: bezier control data
    transitions?: {
      fromCorridorId: string;
      toCorridorId: string;
      lineId: string;
      controlPoints: [Point, Point, Point, Point]; // cubic bezier
    }[];
  }[];
  
  lines: {
    id: string;
    name: string;
    color: string;
    type: 'metro' | 'tram';
    termini: [string, string];  // terminus station names
  }[];
  
  stations: {
    id: string;
    name: string;
    lat: number;
    lng: number;
    lines: string[];
    isTransfer: boolean;
    isUnderground: boolean;
    accessible: boolean;
  }[];
}
```