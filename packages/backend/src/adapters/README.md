# Metrovalencia Adapter Layer

This package contains all external integrations. Everything internal in
`packages/backend` must consume these adapters, never call external endpoints directly.

## Shared transport details

- Base endpoint:
  - `https://www.metrovalencia.es/wp-admin/admin-ajax.php`
- Method:
  - `POST`
- Content-Type:
  - `application/x-www-form-urlencoded`
- Body shape:
  - `action=formularios_ajax&data=<url-encoded-action-payload>`
- Action payload:
  - `action=<action-name>`
  - plus action-specific parameters

No auth headers are required today.
In some Node environments the Metrovalencia TLS chain may fail verification even though `curl`
works. If that happens, the adapter should retry with a narrowly scoped HTTPS fallback for this host.

## fgv.adapter.ts

### `info-estacion`
- Purpose: live station arrivals/departures
- Raw params:
  - `action=info-estacion`
  - `id=<stationId>`
- Response fields:
  - `html` string (rendered)
  - `.item--proximos` blocks in HTML contain:
    - `.linea img[alt]` → e.g. `Línea 5`
    - `.nombre-estacion` → destination/station label
    - `.minutos` → ETA text
- Mapping:
  - Line name -> internal `StationDeparture.lineId` with `L` prefix
  - destination text -> `StationDeparture.direction`
  - minute text -> numeric `StationDeparture.etaMinutes`
- Quirks:
  - Occupancy field appears in template but often empty in responses.

### Endpoint used in current map
- Action: `info-estacion`
- Raw example:
  - `%26` encoded payload from docs:
  - `action%3Dinfo-estacion%26id%3D70`
- Poll recommendation:
  - every 30s

### `cargar-posts` / `eventos` (not consumed by core app yet)
- For alerts/news/news events if needed.

### Service alerts / incidents
- There is no dedicated JSON endpoint.
- Scrape from:
  - `https://www.metrovalencia.es/es/avisos-e-incidencias/`
  - `https://www.metrovalencia.es/ca/avisos-i-incidencies/`
  - `https://www.metrovalencia.es/en/archive-alerts/`
- Parse `.linea--aviso-accesibilidad` and `.detalle-aviso`.

## gtfs.adapter.ts

### Source
- Static GTFS files from `data/gtfs/*.txt` (local files).

### Inputs
- `shapes.txt`: map to `Line.shape` (`GeoPoint[]` ordered by `shape_pt_sequence`)
- `stops.txt`: map to `Station[]`
- `routes.txt`: map to `Line.name`, `Line.color`, `Line.type`
- `trips.txt`: map route -> trip -> shape and station ordering
- `stop_times.txt`: map trip -> station order

### Output
- `{ lines: Line[], stations: Station[] }`
- Loaded once at startup and cached in memory.

### Quirks
- Some GTFS files may contain duplicates; dedupe station IDs per line.
- Route IDs may be numeric and may need `L` prefix in frontend.

## aemet.adapter.ts

### Purpose
- Current weather + active warnings for Valencia area.

### Polling
- Every 15 minutes is default.

### Mapping
- Warning level words in response normalized to `{yellow|orange|red}`.
- A warning maps to:
  - `WeatherAlert.level`
  - `WeatherAlert.phenomenon`
  - `WeatherAlert.zone`

## Field Mapping summary

### `StationDeparture`
- `lineId`: extracted from `Línea 5` -> `L5`
- `direction`: destination station name from `.nombre-estacion`
- `etaMinutes`: parsed from `.minutos`
- `occupancy`: parsed from occupancy token if present; otherwise `null`
- `platform`: optional parsed platform value if available

### `TrainPosition`
- Derivation for now is approximate from station departures.
- Later replacement point:
  - dedicated movement endpoint + per-train interpolation.

### `ServiceAlert`
- `id`: deterministic hash from raw alert payload
- `severity`: `warning` / `critical` from keyword rules, fallback `info`
- `source`: `fgv` for scraped incidents, `aemet` for weather-originated alerts
