# Metrovalencia API Endpoint Map

> Reverse-engineered from metrovalencia.es on 2026-03-06.
> All endpoints are **unauthenticated** — no API keys, cookies, or tokens required.

---

## Architecture Overview

Metrovalencia runs on **WordPress** with a custom theme. All API calls go through two PHP endpoints that act as a single unified gateway:

| Endpoint | URL | Notes |
|----------|-----|-------|
| **Primary** | `https://www.metrovalencia.es/wp-admin/admin-ajax.php` | Standard WP ajax handler. Works for ALL actions. |
| **Secondary** | `https://www.metrovalencia.es/wp-content/themes/metrovalencia/functions/ajax-no-wp.php` | Custom handler. Works for schedule/planner actions. |

Both accept the same request format. **Use the primary endpoint** (`admin-ajax.php`) for everything.

### Request Format

All requests use:
- **Method:** `POST`
- **Content-Type:** `application/x-www-form-urlencoded`
- **Body:** `action=formularios_ajax&data=<url-encoded-action-params>`

The `data` parameter is a URL-encoded query string with `action=<action-name>` plus action-specific parameters.

### Minimum Required Headers

```
Content-Type: application/x-www-form-urlencoded
```

That's it. No `User-Agent`, no `Referer`, no cookies, no auth tokens needed.

---

## 1. Real-Time Station Arrivals (`info-estacion`)

**The most valuable endpoint.** Returns live next-train arrival times for any station.

### Request

```bash
curl -s -X POST 'https://www.metrovalencia.es/wp-admin/admin-ajax.php' \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  -d 'action=formularios_ajax&data=action%3Dinfo-estacion%26id%3D70'
```

### Parameters

| Param | Value | Description |
|-------|-------|-------------|
| `action` | `info-estacion` | Fixed action name |
| `id` | Station ID (integer) | See station ID table below |

### Response

```json
{
  "html": "<div>...rendered HTML with real-time data...</div>",
  "error": false
}
```

The `html` field contains server-rendered HTML. Parse it to extract structured arrival data:

```
Station: Colón
  Line 5 → Marítim: 2 min
  Line 3 → Aeroport: 3 min
  Line 7 → Torrent Avinguda: 3 min
  Line 3 → Rafelbunyol: 7 min
```

#### Parsing the HTML

Arrivals are in `.item--proximos` elements:
- **Line:** `.linea img[alt]` → e.g. "Línea 5"
- **Destination:** `.nombre-estacion` text content
- **ETA:** `.minutos` text content → e.g. "2 min"

The page header mentions "porcentaje de ocupación" (occupancy percentage) but this field was empty in current responses — may be activated during peak hours or for certain stations.

#### Lines served per station are visible in `.linea` span elements at the top of the response.

---

## 2. Route Schedules (`horarios-ruta`)

Returns all departures between two stations within a time window.

### Request

```bash
curl -s -X POST 'https://www.metrovalencia.es/wp-admin/admin-ajax.php' \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  -d 'action=formularios_ajax&data=action%3Dhorarios-ruta%26origen%3D70%26destino%3D182%26dia%3D2026-03-06%26horaDesde%3D08%253A00%26horaHasta%3D12%253A00'
```

Note: `%253A` is double-encoded `:` (i.e. `%3A` URL-encoded again). The `data` value is `action=horarios-ruta&origen=70&destino=182&dia=2026-03-06&horaDesde=08%3A00&horaHasta=12%3A00`.

### Parameters

| Param | Value | Description |
|-------|-------|-------------|
| `action` | `horarios-ruta` | Fixed action name |
| `origen` | Station ID | Origin station |
| `destino` | Station ID | Destination station |
| `dia` | `YYYY-MM-DD` | Travel date |
| `horaDesde` | `HH:MM` | Start of time window |
| `horaHasta` | `HH:MM` | End of time window |

### Response Schema

```json
{
  "origen": {
    "estacionId": 70,
    "nombre": "Colón"
  },
  "destino": {
    "estacionId": 182,
    "nombre": "Aeroport"
  },
  "fecha": "06/03/2026",
  "salida": "09:09:00",
  "llegada": "09:32:00",
  "zonas": "AB+",
  "duracion": 1380,
  "distancia": 8999,
  "huellaCarbono": 1.2868570000000001,
  "accesibilidad": 100,
  "transbordos": [
    {
      "inicio": "70",
      "estInicio": "Colón",
      "fin": "182",
      "estFin": "Aeroport",
      "tren": "5036",
      "trenPos": 2839,
      "tripId": 4828031,
      "salida": 1772784540,
      "llegada": 1772785920,
      "viaOrigen": "2",
      "viaDestino": "2",
      "Hsalida": "06/03/2026 09:09:00",
      "Hllegada": "06/03/2026 09:32:00",
      "horaActual": "06/03/2026 09:00:00"
    }
  ],
  "transbordosPreferentes": 0,
  "horarios": [
    {
      "inicio": { "estacionId": 70, "nombre": "Colón" },
      "fin": { "estacionId": 182, "nombre": "Aeroport" },
      "duracion": 1380,
      "trenes": [
        { "destino": "Aeroport", "linea": 5, "id": "5028" },
        { "destino": "Aeroport", "linea": 3, "id": "3024" }
      ],
      "destinos": "Aeroport",
      "horas": [
        ["08:09:00", "5028", "08:09:00"],
        ["08:14:00", "3024", "08:14:00"],
        ["08:24:00", "5030", "08:24:00"]
      ],
      "mensaje": null
    }
  ],
  "avisos": null,
  "mensaje": null,
  "result": [
    {
      "duracion": 23,
      "origen": "Colón",
      "destino": "Aeroport",
      "dia": "06/03/2026",
      "hora_inicio": "08:00",
      "hora_fin": "12:00",
      "zonas": "AB+",
      "lineas": [],
      "pasos": [
        {
          "origen": "Colón",
          "destino": "Aeroport",
          "trenes_con_destino": "Aeroport",
          "duracion": 1380,
          "horarios": {
            "08": ["08:09", "08:14", "08:24", "08:29", "08:39", "08:44", "08:54", "08:59"],
            "09": ["09:09", "09:14", "09:24", "09:29", "09:39", "09:44", "09:54", "09:59"],
            "10": ["10:09", "10:14", "10:24", "10:29", "10:39", "10:44", "10:54", "10:59"],
            "11": ["11:09", "11:14", "11:24", "11:29", "11:39", "11:44", "11:54", "11:59"]
          }
        }
      ]
    }
  ],
  "html": "<div>...rendered HTML...</div>"
}
```

### Key Fields

| Field | Description |
|-------|-------------|
| `duracion` | Trip duration in **seconds** (top-level) |
| `distancia` | Distance in **meters** |
| `huellaCarbono` | CO₂ footprint (units TBD, likely kg) |
| `accesibilidad` | Accessibility percentage (100 = fully accessible) |
| `zonas` | Fare zones (e.g. "AB+", "AB") |
| `transbordos[].tren` | Train number (e.g. "5036" = Line 5, train 036) |
| `transbordos[].tripId` | GTFS trip ID |
| `transbordos[].salida/llegada` | Unix timestamps |
| `transbordos[].viaOrigen/viaDestino` | Platform numbers |
| `horarios[].horas` | Array of `[departure_time, train_id, arrival_time]` |
| `result[].pasos[].horarios` | Departures grouped by hour |

---

## 3. Route Planner (`planificar-ruta`)

Returns detailed step-by-step route with coordinates, transfers, and intermediate stations.

### Request

```bash
curl -s -X POST 'https://www.metrovalencia.es/wp-admin/admin-ajax.php' \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  -d 'action=formularios_ajax&data=action%3Dplanificar-ruta%26origen%3D70%26destino%3D39%26dia%3D2026-03-06%26hora%3D10%253A00'
```

### Parameters

| Param | Value | Description |
|-------|-------|-------------|
| `action` | `planificar-ruta` | Fixed action name |
| `origen` | Station ID | Origin station |
| `destino` | Station ID | Destination station |
| `dia` | `YYYY-MM-DD` | Travel date |
| `hora` | `HH:MM` | Desired departure time |

### Response Schema

```json
{
  "error": false,
  "mensaje": "Resultados planificador",
  "data": [
    {
      "origen": "Colón",
      "destino": "Bétera",
      "fecha": "06/03/2026",
      "hora_inicio": "10:09",
      "hora_fin": "11:04",
      "duracion": 55,
      "zonas": "AB",
      "lineas": [9, 1],
      "pasos": [
        {
          "origen": "Colón",
          "destino": "Xàtiva",
          "estacionIdOrigen": 70,
          "estacionIdDestino": 71,
          "coord_origen": { "lat": 39.4701461792, "lng": -0.3709277809 },
          "coord_destino": { "lat": 39.4671859741, "lng": -0.3773750067 },
          "tren_con_destino": "Riba-roja de Túria",
          "linea": 9,
          "linea_color": "B8804F",
          "num_paradas": 2,
          "estaciones": [
            {
              "nombre": "Colón",
              "hora": "10:09",
              "estacionId": 70,
              "mensaje": "",
              "coord": { "lat": 39.4701461792, "lng": -0.3709277809 }
            },
            {
              "nombre": "Xàtiva",
              "hora": "10:11",
              "estacionId": 71,
              "mensaje": "",
              "coord": { "lat": 39.4671859741, "lng": -0.3773750067 }
            }
          ]
        },
        {
          "origen": "Àngel Guimerà",
          "destino": "Bétera",
          "linea": 1,
          "linea_color": "FEC601",
          "num_paradas": 14,
          "estaciones": [
            { "nombre": "Àngel Guimerà", "hora": "10:15", "estacionId": 25, "coord": { "...": "..." } },
            "...(intermediate stations)...",
            { "nombre": "Bétera", "hora": "11:04", "estacionId": 39, "coord": { "...": "..." } }
          ]
        }
      ]
    }
  ],
  "html": "<div>...rendered HTML...</div>"
}
```

### Key Fields

| Field | Description |
|-------|-------------|
| `data[].duracion` | Total trip duration in **minutes** |
| `data[].lineas` | Array of line numbers used |
| `data[].pasos` | Each leg of the journey |
| `pasos[].linea_color` | Hex color for the line (no `#` prefix) |
| `pasos[].estaciones` | All intermediate stops with times and GPS coordinates |
| `pasos[].coord_origen/coord_destino` | GPS coordinates for mapping |

---

## 4. Load Posts / News (`cargar-posts`)

Paginated endpoint for news articles and service updates.

### Request

```bash
curl -s -X POST 'https://www.metrovalencia.es/wp-admin/admin-ajax.php' \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  -d 'action=formularios_ajax&data=action%3Dcargar-posts%26paged%3D1'
```

### Parameters

| Param | Value | Description |
|-------|-------|-------------|
| `action` | `cargar-posts` | Fixed action name |
| `paged` | Page number (integer) | Pagination, starts at 1 |

Additional query parameters can be passed (category filters, etc.) but were not fully mapped.

### Response

```json
{
  "html": "<article>...rendered news articles...</article>",
  "max_num_pages": 168,
  "error": false
}
```

The `html` field contains WordPress post cards with titles, thumbnails, excerpts, and links. `max_num_pages` indicates total available pages.

---

## 5. Events Calendar (`eventos`)

Returns events within a date range.

### Request

```bash
curl -s -X POST 'https://www.metrovalencia.es/wp-admin/admin-ajax.php' \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  -d 'action=formularios_ajax&data=action%3Deventos%26desde%3D2026-03-01%26hasta%3D2026-03-31'
```

### Parameters

| Param | Value | Description |
|-------|-------|-------------|
| `action` | `eventos` | Fixed action name |
| `desde` | `YYYY-MM-DD` | Start date |
| `hasta` | `YYYY-MM-DD` | End date |

### Response

```json
{
  "html": "<section>...event listings...</section>",
  "error": false
}
```

Returns HTML content rendered into `.js-resultado-agenda`.

---

## 6. Favorites (`favoritos`)

Manage saved routes (requires user session/cookies).

### Request

```
action=favoritos&origen=<id>&destino=<id>&tipo=<type>&tarea=<1|2>
```

| Param | Description |
|-------|-------------|
| `tarea=1` | Add to favorites |
| `tarea=2` | Remove from favorites |
| `tipo` | Route type identifier |

**Note:** This endpoint requires an authenticated user session (cookies). Not usable for anonymous polling.

---

## 7. Service Alerts / Incidents

**No dedicated API endpoint.** Alerts are **server-rendered directly in the HTML** at:
- Spanish: `https://www.metrovalencia.es/es/avisos-e-incidencias/`
- Valencian: `https://www.metrovalencia.es/ca/avisos-i-incidencies/`
- English: `https://www.metrovalencia.es/en/archive-alerts/`

Scrape the page HTML to extract current alerts. Current format includes:
- Station name
- Alert type (e.g. "Avería en ascensor" = elevator malfunction)
- Description (e.g. "Acceso Paseo Ciudadela y andén destino Aeroport")

The alerts are wrapped in `.linea--aviso-accesibilidad` sections with `.detalle-aviso` items.

---

## Station ID Mapping

Complete mapping of all 137 stations:

| ID | Station Name |
|----|-------------|
| 1 | Castelló |
| 2 | Alberic |
| 5 | L'Alcúdia |
| 6 | Benimodo |
| 7 | Carlet |
| 8 | Ausiàs March |
| 9 | Alginet |
| 10 | Font Almaguer |
| 11 | Espioca |
| 12 | Omet |
| 13 | Picassent |
| 14 | Sant Ramon |
| 15 | Realón |
| 16 | Col·legi El Vedat |
| 17 | Torrent |
| 18 | Picanya |
| 19 | Paiporta |
| 20 | València Sud |
| 21 | Safranar |
| 22 | Patraix |
| 23 | Jesús |
| 24 | Pl. Espanya |
| 25 | Àngel Guimerà |
| 26 | Túria |
| 27 | Campanar |
| 28 | Beniferri |
| 29 | Empalme |
| 30 | Burjassot |
| 31 | Burjassot - Godella |
| 32 | Godella |
| 33 | Rocafort |
| 36 | Seminari - CEU |
| 38 | Horta Vella |
| 39 | Bétera |
| 40 | Cantereria |
| 41 | Benimàmet |
| 43 | Campament |
| 44 | Paterna |
| 45 | Fuente del Jarro |
| 46 | La Canyada |
| 48 | El Clot |
| 50 | L'Eliana |
| 51 | La Pobla de Vallbona |
| 52 | Fondo de Benaguasil |
| 53 | Benaguasil |
| 55 | Palau de Congressos |
| 56 | Alboraia Peris Aragó |
| 57 | Almàssera |
| 59 | Foios |
| 60 | Albalat dels Sorells |
| 62 | Massalfassar |
| 63 | Museros |
| 64 | Rafelbunyol |
| 65 | Entrepins |
| 67 | Benimaclet |
| 68 | Facultats - Manuel Broseta |
| 69 | Alameda |
| 70 | Colón |
| 71 | Xàtiva |
| 73 | Av. del Cid |
| 74 | Nou d'Octubre |
| 75 | Mislata |
| 76 | Mislata - Almassil |
| 77 | Santa Rita |
| 78 | Sant Isidre |
| 79 | Alboraia Palmaret |
| 80 | Florista |
| 81 | Garbí |
| 82 | Benicalap |
| 83 | Trànsits |
| 85 | Reus |
| 86 | Sagunt |
| 87 | Pont de Fusta |
| 88 | Trinitat |
| 90 | Vicente Zaragozá |
| 91 | Universitat Politècnica |
| 93 | Tarongers - Ernest Lluch |
| 94 | Beteró |
| 95 | La Cadena |
| 96 | Platja Malva-rosa |
| 97 | Platja les Arenes |
| 98 | Dr. Lluch |
| 99 | Cabanyal |
| 100 | Fira València |
| 102 | Vicent Andrés Estellés |
| 103 | Campus |
| 104 | Sant Joan |
| 107 | Torrent Avinguda |
| 108 | Bailén |
| 110 | À Punt |
| 111 | Parc Científic |
| 112 | Tomás y Valiente |
| 119 | Gallipont - Torre del Virrei |
| 120 | Aragó |
| 121 | Amistat |
| 122 | Ayora |
| 124 | Francesc Cubells |
| 125 | Grau - La Marina |
| 127 | Canyamelar |
| 128 | Alfauir |
| 129 | Orriols |
| 130 | Estadi Ciutat de València |
| 131 | Sant Miquel dels Reis |
| 132 | Tossal del Rei |
| 177 | Faitanar |
| 178 | Quart de Poblet |
| 179 | Salt de l'Aigua |
| 181 | Roses |
| 182 | Aeroport |
| 186 | Riba-roja de Túria |
| 188 | València la Vella |
| 190 | Alacant |
| 191 | Russafa |
| 192 | Amado Granell - Montolivet |
| 193 | Quatre Carreres |
| 194 | Ciutat Arts i Ciències - Justícia |
| 196 | La Granja |
| 197 | Les Carolines - Fira |
| 198 | Font del Barranc |
| 199 | Lloma Llarga - Terramelar |
| 200 | Manises |
| 201 | Marina Reial Joan Carles I |
| 202 | Machado |
| 203 | Maritim - Serreria |
| 204 | Natzaret |
| 205 | Palmerets |
| 206 | Torrent Avinguda 2 |
| 207 | La Presa |
| 208 | Mas del Rosari |
| 209 | Campos Crespo |

---

## Line Colors

Extracted from the planner responses:

| Line | Color (Hex) |
|------|-------------|
| 1 | `#FEC601` |
| 3 | *(use line icon)* |
| 5 | `#008F71` |
| 9 | `#B8804F` |

Line icons are available at:
```
https://www.metrovalencia.es/wp-content/themes/metrovalencia/images/lineas/icono--linea-{N}.svg
```
Where `{N}` is the line number (1-10).

---

## Train Number Convention

Train IDs follow the format `LLTT` where:
- `LL` = Line number (e.g. `50` = Line 5, `30` = Line 3)
- `TT` = Sequential train number

Examples: `5028` = Line 5 train 28, `3024` = Line 3 train 24.

---

## Rate Limiting & Anti-Scraping

- **No rate limiting observed** during testing.
- **No CAPTCHA** on API endpoints (reCAPTCHA exists on user-facing forms only).
- **No IP blocking** detected.
- **No required cookies or tokens.**

Recommended: Add 2-3 second delays between requests to be respectful.

---

## Global Configuration Variables

Available in the page's JavaScript context:

```javascript
window.wp_ajax_vars = {
  ajaxurl: "https://www.metrovalencia.es/wp-admin/admin-ajax.php",
  ajaxNoWpUrl: "https://www.metrovalencia.es/wp-content/themes/metrovalencia/functions/ajax-no-wp.php",
  wpaction: "formularios_ajax",
  currentLang: "es"  // "ca" for Valencian, "en" for English
};

window.ajax_var = {
  fgv_site: "V",  // "V" = Valencia (Metrovalencia), "A" = Alicante (TRAM)
  theme_url: "https://www.metrovalencia.es/wp-content/themes/metrovalencia"
};
```

---

## Quick Reference: curl Commands

### Real-time arrivals for a station
```bash
curl -s -X POST 'https://www.metrovalencia.es/wp-admin/admin-ajax.php' \
  -d 'action=formularios_ajax&data=action%3Dinfo-estacion%26id%3D70'
```

### Route schedules between two stations
```bash
curl -s -X POST 'https://www.metrovalencia.es/wp-admin/admin-ajax.php' \
  -d 'action=formularios_ajax&data=action%3Dhorarios-ruta%26origen%3D70%26destino%3D182%26dia%3D2026-03-06%26horaDesde%3D08%253A00%26horaHasta%3D12%253A00'
```

### Route planner with step-by-step directions
```bash
curl -s -X POST 'https://www.metrovalencia.es/wp-admin/admin-ajax.php' \
  -d 'action=formularios_ajax&data=action%3Dplanificar-ruta%26origen%3D70%26destino%3D39%26dia%3D2026-03-06%26hora%3D10%253A00'
```

### Paginated news/posts
```bash
curl -s -X POST 'https://www.metrovalencia.es/wp-admin/admin-ajax.php' \
  -d 'action=formularios_ajax&data=action%3Dcargar-posts%26paged%3D1'
```

### Service alerts (scrape HTML)
```bash
curl -s 'https://www.metrovalencia.es/es/avisos-e-incidencias/'
```

---

## Endpoints NOT Available

| Feature | Status |
|---------|--------|
| Station schedule (`horarios-estacion`) | Returns "No tiene permiso" — requires authentication |
| Occupancy levels | Field exists in HTML template but was empty in all tested responses |
| GTFS feed | Not found on the website (may exist elsewhere) |
| WebSocket / real-time push | Not found — polling `info-estacion` is the only option |
