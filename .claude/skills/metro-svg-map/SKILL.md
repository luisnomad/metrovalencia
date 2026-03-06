---
name: metro-svg-map
description: Generate SVG transit maps with parallel multi-line corridors, station nodes, bezier junctions, and neon styling. Use when building metro/subway/transit map visualizations, drawing parallel colored lines through shared corridors, rendering station markers that span multiple tracks, creating transit network SVGs from GTFS data, or implementing any schematic transit diagram. Handles parallel line offsetting on straights and curves, station pill/node rendering across tracks, line splitting/merging at junctions with smooth bezier transitions, and neon/glow visual effects. Also use for any SVG that requires parallel paths with consistent spacing through curves.
---

# Metro SVG Map — Parallel Lines & Station Rendering

Skill for generating SVG transit maps that accurately render multiple metro/tram lines running in parallel through shared corridors, with station nodes spanning tracks and smooth bezier junctions where lines split or merge.

## Visual Language (from real Metrovalencia maps)

The official Metrovalencia map uses these visual conventions:

1. **Parallel lines in shared corridors** — When 2+ lines share track, they render as parallel colored stripes with consistent gap spacing, even through curves
2. **Station pills** — Stations are rounded rectangles ("pills") with black stroke and white fill, oriented perpendicular to the track direction, tall enough to span all parallel lines
3. **Junction curves** — Where lines split from a shared corridor, they peel away with smooth bezier curves maintaining the same stroke width
4. **Transfer indicators** — Major interchange stations show colored dots inside the pill matching each line's color
5. **Line colors** — Each line has a distinct color; lines maintain their left-to-right ordering within a corridor

## Core Concepts

### 1. Corridor Model

Don't draw individual lines independently. Model the network as **corridors** — segments where a set of lines travel together between two junction points.

```typescript
interface Corridor {
  id: string;
  lines: string[];           // line IDs sharing this corridor, ordered left-to-right
  path: Point[];             // centerline waypoints
  startJunction: string;     // junction/station ID
  endJunction: string;
}

interface Junction {
  id: string;
  position: Point;
  corridors: string[];       // connected corridor IDs
  type: 'station' | 'split' | 'merge' | 'terminus';
}
```

A corridor like "Ángel Guimerá → Xàtiva" might carry lines [L3, L5, L7, L9]. Each line gets offset from the corridor centerline.

### 2. Parallel Line Offsetting

For N lines in a corridor, compute offsets from the centerline:

```
Line spacing: GAP = 4px (adjust for zoom)
Total width: (N - 1) * GAP
Offsets from center: [ -(N-1)/2 * GAP, ..., (N-1)/2 * GAP ]
```

**On straight segments**, offset is simple perpendicular displacement.

**On curves**, use the normal vector at each point along the path to maintain consistent perpendicular spacing. This is critical — naive offsetting makes inner curves bunch up and outer curves spread.

#### Computing Parallel Offset Paths

```typescript
function offsetPath(points: Point[], offset: number): Point[] {
  const result: Point[] = [];
  
  for (let i = 0; i < points.length; i++) {
    // Compute tangent direction at this point
    let tangent: Point;
    
    if (i === 0) {
      tangent = normalize(subtract(points[1], points[0]));
    } else if (i === points.length - 1) {
      tangent = normalize(subtract(points[i], points[i - 1]));
    } else {
      // Average tangent from both segments for smooth corners
      const t1 = normalize(subtract(points[i], points[i - 1]));
      const t2 = normalize(subtract(points[i + 1], points[i]));
      tangent = normalize(add(t1, t2));
    }
    
    // Normal is perpendicular to tangent (rotate 90° CCW)
    const normal = { x: -tangent.y, y: tangent.x };
    
    // Offset point along normal
    result.push({
      x: points[i].x + normal.x * offset,
      y: points[i].y + normal.y * offset,
    });
  }
  
  return result;
}
```

#### For Bezier Curves

When the corridor path uses bezier curves (which it should for smooth rendering), offset each control point using the curve's normal at that parameter value:

```typescript
function offsetCubicBezier(
  p0: Point, p1: Point, p2: Point, p3: Point,
  offset: number,
  segments: number = 20
): Point[] {
  const result: Point[] = [];
  
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    
    // Point on curve
    const pt = cubicBezierPoint(p0, p1, p2, p3, t);
    
    // Tangent (first derivative)
    const tangent = cubicBezierTangent(p0, p1, p2, p3, t);
    const len = Math.sqrt(tangent.x ** 2 + tangent.y ** 2);
    
    // Normal (perpendicular to tangent)
    const normal = { x: -tangent.y / len, y: tangent.x / len };
    
    result.push({
      x: pt.x + normal.x * offset,
      y: pt.y + normal.y * offset,
    });
  }
  
  return result;
}

function cubicBezierPoint(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const mt = 1 - t;
  return {
    x: mt*mt*mt*p0.x + 3*mt*mt*t*p1.x + 3*mt*t*t*p2.x + t*t*t*p3.x,
    y: mt*mt*mt*p0.y + 3*mt*mt*t*p1.y + 3*mt*t*t*p2.y + t*t*t*p3.y,
  };
}

function cubicBezierTangent(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const mt = 1 - t;
  return {
    x: 3*mt*mt*(p1.x-p0.x) + 6*mt*t*(p2.x-p1.x) + 3*t*t*(p3.x-p2.x),
    y: 3*mt*mt*(p1.y-p0.y) + 6*mt*t*(p2.y-p1.y) + 3*t*t*(p3.y-p2.y),
  };
}
```

### 3. Station Nodes

Stations are rendered as **pill shapes** (rounded rectangles) with:
- **White fill**, **black stroke** (2px)
- Oriented **perpendicular** to the track direction at the station point
- Height spans all parallel lines in the corridor plus padding
- Width is fixed (approx 6-8px)

```typescript
function renderStationPill(
  position: Point,
  trackAngle: number,     // radians, direction of travel
  lineCount: number,
  lineSpacing: number,
): SVGElement {
  const pillWidth = 8;
  const pillHeight = (lineCount - 1) * lineSpacing + 16; // span all lines + padding
  const cornerRadius = pillWidth / 2;
  
  // Pill is perpendicular to track
  const rotation = (trackAngle * 180 / Math.PI) + 90;
  
  return `<rect
    x="${position.x - pillWidth / 2}"
    y="${position.y - pillHeight / 2}"
    width="${pillWidth}"
    height="${pillHeight}"
    rx="${cornerRadius}"
    ry="${cornerRadius}"
    fill="white"
    stroke="black"
    stroke-width="2"
    transform="rotate(${rotation}, ${position.x}, ${position.y})"
  />`;
}
```

#### Transfer Station Indicators

For interchange stations (where lines from different corridors meet), add colored dots inside the pill:

```typescript
function renderTransferDots(
  position: Point,
  trackAngle: number,
  lines: { id: string; color: string }[],
  lineSpacing: number,
): string {
  const dotRadius = 3;
  const perpAngle = trackAngle + Math.PI / 2;
  
  return lines.map((line, i) => {
    const offset = (i - (lines.length - 1) / 2) * lineSpacing;
    const dx = Math.cos(perpAngle) * offset;
    const dy = Math.sin(perpAngle) * offset;
    
    return `<circle
      cx="${position.x + dx}"
      cy="${position.y + dy}"
      r="${dotRadius}"
      fill="${line.color}"
      stroke="black"
      stroke-width="1"
    />`;
  }).join('\n');
}
```

### 4. Junction Curves (Line Splitting/Merging)

When lines peel away from a shared corridor (like at Torrent where L1 and L2 split), use cubic bezier curves.

The key insight: **each line's split curve starts from its offset position in the shared corridor and curves to its offset position in the new corridor (or to a solo path).**

```typescript
function renderJunctionSplit(
  sharedEnd: Point,         // last point of shared corridor
  sharedAngle: number,      // direction of shared corridor at end
  branchStart: Point,       // first point of branching corridor
  branchAngle: number,      // direction of branch at start
  lineOffset: number,       // this line's perpendicular offset in shared corridor
  branchOffset: number,     // this line's offset in branch corridor
  lineColor: string,
  controlPointLength: number = 40,  // bezier handle length
): string {
  // Start point: offset from shared corridor end
  const startNormal = perpendicular(sharedAngle);
  const p0 = {
    x: sharedEnd.x + startNormal.x * lineOffset,
    y: sharedEnd.y + startNormal.y * lineOffset,
  };
  
  // End point: offset from branch corridor start
  const endNormal = perpendicular(branchAngle);
  const p3 = {
    x: branchStart.x + endNormal.x * branchOffset,
    y: branchStart.y + endNormal.y * branchOffset,
  };
  
  // Control points: extend along respective directions
  const p1 = {
    x: p0.x + Math.cos(sharedAngle) * controlPointLength,
    y: p0.y + Math.sin(sharedAngle) * controlPointLength,
  };
  const p2 = {
    x: p3.x - Math.cos(branchAngle) * controlPointLength,
    y: p3.y - Math.sin(branchAngle) * controlPointLength,
  };
  
  return `<path
    d="M ${p0.x} ${p0.y} C ${p1.x} ${p1.y}, ${p2.x} ${p2.y}, ${p3.x} ${p3.y}"
    stroke="${lineColor}"
    stroke-width="3"
    fill="none"
    stroke-linecap="round"
  />`;
}
```

### 5. Rendering Order

Draw elements in this order (back to front):

1. **Glow/shadow layer** — Duplicate of all line paths with blur filter (for neon effect)
2. **Line paths** — All corridor line strokes
3. **Junction curves** — Split/merge bezier transitions
4. **Station pills** — White pill shapes on top of lines
5. **Transfer dots** — Colored dots inside pills
6. **Labels** — Station names
7. **Train dots** — Animated position indicators (topmost layer)

### 6. SVG Filters for Neon Glow

```svg
<defs>
  <filter id="neon-glow" x="-50%" y="-50%" width="200%" height="200%">
    <feGaussianBlur in="SourceGraphic" stdDeviation="4" result="blur1"/>
    <feGaussianBlur in="SourceGraphic" stdDeviation="8" result="blur2"/>
    <feMerge>
      <feMergeNode in="blur2"/>
      <feMergeNode in="blur1"/>
      <feMergeNode in="SourceGraphic"/>
    </feMerge>
  </filter>
  
  <filter id="station-glow" x="-50%" y="-50%" width="200%" height="200%">
    <feGaussianBlur in="SourceGraphic" stdDeviation="3" result="glow"/>
    <feMerge>
      <feMergeNode in="glow"/>
      <feMergeNode in="SourceGraphic"/>
    </feMerge>
  </filter>
  
  <!-- Per-line color glow (create one per line color) -->
  <filter id="glow-L1">
    <feFlood flood-color="#F0A030" flood-opacity="0.6" result="color"/>
    <feComposite in="color" in2="SourceGraphic" operator="in" result="colored"/>
    <feGaussianBlur in="colored" stdDeviation="6" result="blur"/>
    <feMerge>
      <feMergeNode in="blur"/>
      <feMergeNode in="SourceGraphic"/>
    </feMerge>
  </filter>
</defs>
```

### 7. Muted/Filtered State

When a line is filtered out, apply these styles:

```css
.line-path.muted {
  opacity: 0.12;
  filter: none;  /* remove glow */
}
.station-pill.muted {
  opacity: 0.15;
  filter: none;
}
/* Stations shared between active and muted lines stay visible */
.station-pill.partial-active {
  opacity: 1;
  filter: url(#station-glow);
}
```

### 8. Pulse Animation for Station Nodes

```css
@keyframes station-pulse {
  0%, 100% {
    filter: drop-shadow(0 0 4px var(--glow-color));
    opacity: 1;
  }
  50% {
    filter: drop-shadow(0 0 10px var(--glow-color)) 
            drop-shadow(0 0 20px var(--glow-color));
    opacity: 0.85;
  }
}

.station-pill.active {
  animation: station-pulse 3s ease-in-out infinite;
}
```

## Building from GTFS Data

### Converting shapes.txt to Corridors

Read `references/gtfs-to-corridors.md` for the full algorithm to:

1. Parse shapes.txt grouped by shape_id
2. Identify shared segments between different route shapes
3. Cluster shapes into corridors with line assignments
4. Compute corridor centerlines
5. Identify junction points where corridors split/merge
6. Simplify paths with Douglas-Peucker (tolerance ~0.0001° for metro scale)

### Converting stops.txt to Station Positions

1. Parse stop_lat, stop_lon for each stop
2. Match stops to their corridor(s) via stop_times.txt → trips.txt → routes.txt
3. Project stop position onto nearest point on corridor centerline
4. Compute track angle at that point for pill orientation

## Metrovalencia Line Colors

```typescript
const LINE_COLORS: Record<string, string> = {
  'L1': '#F0A030',   // Orange/amber
  'L2': '#C4207A',   // Magenta/pink  
  'L3': '#E23028',   // Red
  'L4': '#1E6EB0',   // Blue (tram)
  'L5': '#68A028',   // Green
  'L6': '#7CC8E8',   // Light blue (tram)
  'L7': '#D8802A',   // Dark orange
  'L8': '#7CC8E8',   // Light blue (tram, same as L6)
  'L9': '#A85CA8',   // Purple
  'L10': '#B8C830',  // Yellow-green (tram)
};
```

## Neon Variant Colors (for dark backgrounds)

```typescript
const NEON_COLORS: Record<string, string> = {
  'L1': '#FFB84D',
  'L2': '#FF3D96',
  'L3': '#FF4040',
  'L4': '#3DA5FF',
  'L5': '#7FFF3D',
  'L6': '#7DDFFF',
  'L7': '#FFA040',
  'L8': '#7DDFFF',
  'L9': '#D070FF',
  'L10': '#E0FF50',
};
```

## Common Pitfalls

1. **Don't offset by translating paths** — Use perpendicular normals at each point. Simple x/y offset breaks on curves.
2. **Handle corridor direction consistency** — All lines in a corridor must agree on which direction is "left" for offset ordering. Normalize corridor direction (e.g., always west-to-east or south-to-north).
3. **Degenerate normals at sharp corners** — When two segments meet at a sharp angle, the averaged normal can be very long. Clamp the miter length or use a bevel join.
4. **Station pill rotation** — Calculate angle from the corridor path at the station point, not from the raw lat/lng bearing. The SVG coordinate system may be flipped.
5. **Z-ordering in corridors** — Lines should maintain consistent ordering (e.g., L1 always leftmost) throughout a corridor. Don't let them cross.
6. **Bezier control point length** — For junction splits, control point length should be proportional to the distance between start and end. ~30-40% of the total distance works well.