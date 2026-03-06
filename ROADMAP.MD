# MetroVLC — Real-Time Metrovalencia Dashboard

## Development Prompt / Roadmap


I need you to build a full-stack real-time dashboard for Metrovalencia (Valencia metro/tram system). This is a substantial app — work through it phase by phase, confirming architecture before writing code.

Read every section of this doc before starting. Do NOT begin coding until you've read the full spec and created the project scaffold.


## PHASE 0: Project Setup & Architecture

### Stack
- **Backend:** Hono (TypeScript), running on Node
- **Frontend:** Vite + React + TypeScript
- **UI:** shadcn/ui + Radix UI primitives
- **Styling:** Tailwind CSS with custom theme tokens
- **Map base layer:** Leaflet (for the city map underlay) with a custom SVG overlay for the metro network
- **Monorepo:** Simple workspace structure: `packages/backend`, `packages/frontend`, `packages/shared`

### Directory structure
```
metrovlc/
├── packages/
│   ├── shared/          # Shared types, constants, line colors
│   │   └── src/
│   │       ├── types.ts         # All shared interfaces
│   │       ├── constants.ts     # Line colors, station IDs
│   │       └── index.ts
│   ├── backend/
│   │   └── src/
│   │       ├── index.ts         # Hono server entry
│   │       ├── routes/          # API route handlers
│   │       ├── services/        # Data fetching & transformation
│   │       │   ├── gtfs.service.ts
│   │       │   ├── realtime.service.ts
│   │       │   ├── alerts.service.ts
│   │       │   └── weather.service.ts
│   │       ├── adapters/        # ← DATA ABSTRACTION LAYER
│   │       │   ├── README.md    # Documents every field mapping
│   │       │   ├── fgv.adapter.ts      # FGV website API adapter
│   │       │   ├── gtfs.adapter.ts     # GTFS file parser adapter
│   │       │   └── aemet.adapter.ts    # Weather API adapter
│   │       ├── cache/           # In-memory cache with TTL
│   │       └── config.ts        # Env vars, API keys, polling intervals
│   └── frontend/
│       └── src/
│           ├── App.tsx
│           ├── components/
│           │   ├── map/         # SVG metro map components
│           │   ├── station/     # Station detail view
│           │   ├── incidents/   # Incident overlay/panel
│           │   ├── filters/     # Line/direction filters
│           │   └── ui/          # shadcn components
│           ├── hooks/           # Data fetching hooks
│           ├── stores/          # Zustand stores (or React context)
│           ├── lib/             # Utilities, SVG math, projections
│           └── styles/          # Global styles, theme, animations
├── data/
│   └── gtfs/                    # GTFS zip extracted here
│       ├── shapes.txt
│       ├── stops.txt
│       ├── routes.txt
│       ├── trips.txt
│       ├── stop_times.txt
│       └── ...
└── package.json                 # Workspace root
```

Initialize the project with this structure. Use pnpm workspaces.

---

## PHASE 1: Data Abstraction Layer (CRITICAL — build this FIRST)

This is the most important architectural decision. The backend exposes a clean, stable API contract to the frontend. If FGV changes their endpoints tomorrow, ONLY the adapter files change — nothing else.

### Adapter pattern

Each adapter file implements a standard interface and is responsible for:
1. Fetching raw data from the external source
2. Transforming it into our internal types (defined in `packages/shared/src/types.ts`)
3. Handling errors and returning null/empty gracefully

```typescript
// packages/shared/src/types.ts — DEFINE THESE FIRST

interface Station {
  id: string;
  name: string;
  lat: number;
  lng: number;
  lines: string[];        // e.g. ["L1", "L3", "L5"]
  accessible: boolean;
  isUnderground: boolean;
}

interface Line {
  id: string;             // e.g. "L1", "L5", "T4" (T for tram)
  name: string;
  color: string;          // hex
  type: 'metro' | 'tram';
  stations: string[];     // ordered station IDs
  shape: GeoPoint[];      // from shapes.txt
}

interface GeoPoint {
  lat: number;
  lng: number;
  sequence: number;
}

interface TrainPosition {
  lineId: string;
  direction: 'inbound' | 'outbound';
  currentStationId: string | null;
  nextStationId: string;
  etaSeconds: number;
  occupancy: 'low' | 'medium' | 'high' | null;
  progress: number;       // 0-1 between current and next station
}

interface StationDeparture {
  lineId: string;
  direction: string;      // destination name
  etaMinutes: number;
  occupancy: 'low' | 'medium' | 'high' | null;
  platform?: string;
}

interface ServiceAlert {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  description: string;
  affectedLines: string[];
  affectedStations: string[];
  startTime: string;      // ISO
  endTime?: string;
  source: 'fgv' | 'aemet' | 'social';
}

interface WeatherAlert {
  level: 'yellow' | 'orange' | 'red';
  phenomenon: string;     // 'rain', 'wind', 'flood'
  description: string;
  zone: string;
}
```

### adapters/README.md

Create a detailed README inside adapters/ documenting:
- For each adapter: the source URL, required headers, polling interval
- For each field mapping: which raw field maps to which internal field
- Example raw response → transformed output
- Known quirks or gotchas

Use the `metrovalencia-api-map.md` file in the project root as reference for FGV API endpoints. Copy it into the project.

### GTFS adapter (gtfs.adapter.ts)

Parses the static GTFS files from `data/gtfs/`:
- Parse `shapes.txt` → Line shapes (group by shape_id, sort by sequence)
- Parse `stops.txt` → Station list with coordinates
- Parse `routes.txt` → Line metadata and colors
- Parse `trips.txt` + `stop_times.txt` → Station ordering per line/direction
- Filter low-frequency short-turn variants so operational/depot trips do not redefine canonical line geometry (see `docs/gtfs-variant-filtering.md`)
- This runs ONCE at server startup, caching everything in memory

### FGV adapter (fgv.adapter.ts)

Handles the live API endpoints discovered during reverse engineering:
- Real-time ETAs per station
- Train occupancy levels
- Service alerts and incidents
- Polls every 30-60 seconds depending on endpoint

### AEMET adapter (aemet.adapter.ts)

Handles weather data:
- Current conditions for Valencia
- Active weather warnings
- Polls every 15 minutes

---

## PHASE 2: Backend API

Hono server exposing these endpoints to the frontend:

```
GET /api/network
  → { lines: Line[], stations: Station[] }
  → Static data, cached, rebuilds on GTFS update

GET /api/realtime
  → { trains: TrainPosition[], updatedAt: string }
  → Polled every 30s from FGV

GET /api/station/:stationId/departures
  → { departures: StationDeparture[], stationName: string }
  → On-demand, calls FGV adapter

GET /api/alerts
  → { alerts: ServiceAlert[] }
  → Aggregated from FGV alerts page + AEMET warnings

GET /api/weather
  → { current: {...}, alerts: WeatherAlert[] }
```

Use a simple in-memory cache with TTL for each endpoint. The backend polls FGV and AEMET on intervals and caches results; frontend requests always hit cache.

Add CORS for local dev. Add a health check endpoint.

---

## PHASE 3: SVG Metro Map (The Main Event)

This is the hero component. Build it in `components/map/`.

### Map architecture

Use Leaflet as the base layer showing the actual city of Valencia (use a dark/night tile style like CartoDB Dark Matter or Stadia Dark). On top of Leaflet, render a custom SVG overlay that contains:

1. **Line paths** — SVG `<path>` elements generated from shapes.txt coordinates, projected using Leaflet's `latLngToLayerPoint`. Each line gets its own neon color.
2. **Station nodes** — SVG `<circle>` elements at station coordinates with glow + pulse animations.
3. **Train dots** — Animated SVG `<circle>` elements that move along the line paths using `getPointAtLength()`.
4. **Tooltips** — On hover/click of a station node, show station name, connecting lines, and next train ETAs.

### Coordinate projection

The GTFS shapes.txt contains WGS84 lat/lng. Leaflet handles the projection. Use Leaflet's SVG overlay or a custom pane:

```
L.svg().addTo(map)
// then use D3 or manual SVG to draw into Leaflet's overlay pane
// use map.latLngToLayerPoint() for coordinate conversion
// re-render on map zoom/pan events
```

### Visual style — NEON FUTURISTIC

**Color palette:**
- Background: Deep black/dark navy (#0a0e17)
- Primary neon: Cyan-green (#00ffc8)
- Secondary: Electric blue (#00b4ff)
- Warning: Amber (#ffaa00)
- Critical: Red (#ff3366)
- Line colors: Each metro line gets its official FGV color, rendered as neon glow

**Map tiles:** Use CartoDB Dark Matter (`https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png`) — it's free, dark, and minimal. The city streets provide context without competing with the neon overlay.

**Station nodes:**
```css
.station-node {
  fill: var(--neon-green);
  filter: drop-shadow(0 0 6px var(--neon-green)) drop-shadow(0 0 12px var(--neon-green));
  animation: pulse 2s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { r: 4; opacity: 1; }
  50% { r: 6; opacity: 0.7; }
}
```

**Line paths:**
```css
.line-path {
  fill: none;
  stroke-width: 3;
  stroke-linecap: round;
  filter: drop-shadow(0 0 4px var(--line-color));
}
.line-path.muted {
  opacity: 0.15;
  filter: none;
}
```

**Train dots:**
```css
.train-dot {
  r: 5;
  filter: drop-shadow(0 0 8px var(--line-color));
  transition: all 0.5s ease;
}
.train-dot.high-occupancy { fill: var(--critical-red); }
.train-dot.medium-occupancy { fill: var(--warning-amber); }
.train-dot.low-occupancy { fill: var(--neon-green); }
```

### Train animation

To animate trains between stations:
1. Get the SVG `<path>` element for the line
2. Calculate total path length with `path.getTotalLength()`
3. For each train, calculate position as percentage along path based on: which segment (station A → B) and how far along (from ETA data)
4. Use `path.getPointAtLength(percentage * totalLength)` to get x,y
5. Animate with requestAnimationFrame, smoothly interpolating between poll updates

### Filtering

The filter bar (top of screen, using shadcn Select/ToggleGroup) allows:
- Filter by line: L1, L2, L3, L5, L7, L9, T4, T6, T8, T10
- Filter by direction: inbound/outbound
- When a line is filtered out: its path goes to `.muted` class (15% opacity, no glow), its stations that aren't shared with active lines also mute, its trains disappear
- Transitions between filter states should animate smoothly (300ms ease)

### Zoom

Leaflet handles zoom natively. The SVG overlay re-renders on zoom events. At higher zoom levels, show more station detail (name labels appear, connection indicators). At low zoom, show only the network shape and moving trains.

---

## PHASE 4: Station Watcher View

Accessible by clicking a station on the map OR via a sidebar/modal selector.

### Design: Metro Departure Board Aesthetic

Think of the physical departure boards in metro stations — LED/LCD pixel displays with scrolling text.

**Font:** Use a pixel/LED font. Import "DotGothic16" from Google Fonts, or "Press Start 2P", or a custom pixel font. For a more refined look, use "Share Tech Mono" or "JetBrains Mono" with letter-spacing.

**Layout:**
```
┌─────────────────────────────────────────────┐
│  COLÓN                          ● LIVE      │
├─────────────────────────────────────────────┤
│  LINE   DESTINATION        ETA    OCCUPANCY │
│  ─────  ───────────        ───    ───────── │
│  L3     Rafelbunyol        2min   ▓▓░░ LOW  │
│  L5     Aeroport           4min   ▓▓▓░ MED  │
│  L3     Aeroport           8min   ▓▓░░ LOW  │
│  L9     Riba-roja          11min  ▓▓▓▓ HIGH │
│  L5     Marítim            14min  ▓▓░░ LOW  │
├─────────────────────────────────────────────┤
│  ⚠ L1/L2: Delays due to signaling issues   │
│    Est. recovery: 15:30                     │
└─────────────────────────────────────────────┘
```

**Animations:**
- New departures slide in from the bottom
- When ETA reaches 0, the row flashes and slides out to the left (train departing)
- ETA counters tick down in real-time between API polls (client-side countdown)
- Occupancy bars animate fill level
- Station name has a subtle scan-line effect (CSS repeating-linear-gradient overlay with animation)
- Alert ticker at the bottom scrolls horizontally like an LED marquee

**Scrolling alert ticker:**
```css
.alert-ticker {
  overflow: hidden;
  white-space: nowrap;
}
.alert-ticker-content {
  display: inline-block;
  animation: scroll-left 20s linear infinite;
}
@keyframes scroll-left {
  0% { transform: translateX(100%); }
  100% { transform: translateX(-100%); }
}
```

---

## PHASE 5: Incident Mode

### Data sources for incidents

From the FGV adapter:
- Service alerts from the alerts/incidents page
- Abnormal ETAs (if a train's ETA is significantly higher than scheduled, flag it)

From AEMET adapter:
- Active weather warnings for Valencia zone

### Incident overlay on map

When there are active incidents:
- A persistent banner appears at top: "⚠ X active incidents" with severity color
- Affected line segments pulse red/amber
- Affected stations get a warning ring animation
- A collapsible incident panel (right sidebar) lists all active alerts with detail

### Incident detection logic (backend)

In `services/realtime.service.ts`:
```
- Compare real-time ETAs against GTFS scheduled times
- If delay > threshold (e.g., 5 min), generate a synthetic "delay" alert
- Combine with explicit FGV alerts
- Combine with AEMET weather warnings above "yellow" level
- Deduplicate and rank by severity
```

---

## PHASE 6: Polish & Details

### Global layout

```
┌──────────────────────────────────────────────────────────┐
│  MetroVLC                    [Filters] [Station] [Alerts]│
├──────────────────────────────────────────────────────────┤
│                                                          │
│                                                          │
│                    MAP VIEW                               │
│              (Leaflet + SVG overlay)                      │
│                                                          │
│                                                          │
│                                           ┌─────────────┤
│                                           │ STATION VIEW ││
│                                           │ (when open)  ││
│                                           └─────────────┤
├──────────────────────────────────────────────────────────┤
│  ⚡ Alert ticker (if incidents active)                    │
└──────────────────────────────────────────────────────────┘
```

### Responsive behavior
- Desktop: Map full width, station view as right drawer
- Tablet: Map full width, station view as bottom sheet
- Mobile: Map full screen, station view as full overlay

### Performance considerations
- SVG overlay should use requestAnimationFrame for train animations
- Don't re-render the entire SVG on every data update — only move train dots
- Use React.memo aggressively on station nodes and line paths
- Debounce Leaflet moveend/zoomend events (150ms)
- Backend cache means frontend never waits for upstream API calls

### Typography
- Headings: "Orbitron" (Google Fonts) — futuristic, geometric, transit-board feel
- Body/UI: "Share Tech Mono" for data displays, "Inter" for general UI text
- Station board: "DotGothic16" or "Press Start 2P" for that authentic LED look

### Loading states
- Initial load: Animated metro line drawing itself across the screen (SVG path dasharray animation)
- Data refresh: Subtle pulse on the "LIVE" indicator dot
- Station view loading: Skeleton with scan-line sweep animation

---

## IMPLEMENTATION ORDER

Build in this exact order. Test each phase before moving to the next.

1. **Project scaffold** — pnpm workspace, all directories, configs, dev scripts
2. **Shared types** — All TypeScript interfaces in packages/shared
3. **GTFS adapter** — Parse shapes.txt, stops.txt, routes.txt → verify data looks correct by logging station count, line count, shape point count
4. **Backend /api/network** — Serve static network data, confirm with curl
5. **Frontend scaffold** — Vite + React + Tailwind + shadcn setup, basic layout shell
6. **Map component** — Leaflet base + SVG overlay with line paths and station dots (static, no real-time yet). THIS IS THE MILESTONE — get the metro network rendering on a dark city map with neon glow.
7. **FGV realtime adapter** — Connect to live API, transform data
8. **Backend /api/realtime + /api/station/:id** — Serve real-time data
9. **Train animations** — Moving dots on the map consuming real-time data
10. **Station watcher view** — The departure board component
11. **Filters** — Line and direction filtering with muted state
12. **Alerts adapter + incident mode** — Alert aggregation, incident overlay
13. **Weather integration** — AEMET data, weather warning correlation
14. **Polish** — Loading states, responsive, animations, error handling

---

## FILES TO REFERENCE

The project should include these files (copy them in):
- `metrovalencia-api-map.md` — All discovered FGV API endpoints, headers, response schemas
- `data/gtfs/*.txt` — The extracted GTFS feed files

## ENVIRONMENT VARIABLES

```env
FGV_API_BASE_URL=       # from metrovalencia-api-map.md
AEMET_API_KEY=           # from opendata.aemet.es registration
NAP_API_KEY=             # for GTFS updates (optional, we have the files)
PORT=3001
FRONTEND_URL=http://localhost:5173
```

Remember: The data abstraction layer is the foundation. If it's solid, everything else is straightforward. If it's brittle, the whole app is brittle. Build adapters first, test them, then build up.
