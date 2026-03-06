import https from "node:https";
import { URL } from "node:url";
import { config } from "../config";
import { fgvLineColors, stationIdNameMap } from "@metrovlc/shared";
import type {
  StationDeparture,
  ServiceAlert,
  WeatherAlert,
  Direction,
  Occupancy,
  Severity,
} from "@metrovlc/shared";

export type FgvAction = "info-estacion" | "cargar-alertas" | "planificar-ruta" | "horarios-ruta";

type RawFgvResponse = {
  html?: string;
  error?: boolean;
  result?: unknown;
  [key: string]: unknown;
};

export type StationRealtimeResponse = {
  stationName: string;
  departures: StationDeparture[];
};

const POST_HEADERS = {
  "Content-Type": "application/x-www-form-urlencoded",
};

const TRAM_LINES = new Set(["4", "6", "8", "10"]);
const FGV_SPANISH_ALERTS_URL = "https://www.metrovalencia.es/es/avisos-e-incidencias/";

function isTlsChainError(error: unknown): boolean {
  if (!(error instanceof Error) || !("cause" in error)) return false;
  const cause = error.cause as { code?: string } | undefined;
  return cause?.code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE";
}

async function postWithHttpsFallback(url: string, body: string, headers: Record<string, string>) {
  return new Promise<RawFgvResponse>((resolve, reject) => {
    const target = new URL(url);
    const request = https.request({
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port,
      path: `${target.pathname}${target.search}`,
      method: "POST",
      headers: {
        ...headers,
        "Content-Length": Buffer.byteLength(body).toString(),
      },
      rejectUnauthorized: false,
    }, (response) => {
      let payload = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        payload += chunk;
      });
      response.on("end", () => {
        if ((response.statusCode ?? 500) >= 400) {
          reject(new Error(`FGV HTTP ${response.statusCode} ${response.statusMessage}`));
          return;
        }

        try {
          resolve(JSON.parse(payload) as RawFgvResponse);
        } catch (error) {
          reject(error);
        }
      });
    });

    request.on("error", reject);
    request.write(body);
    request.end();
  });
}

async function getTextWithHttpsFallback(url: string) {
  return new Promise<string>((resolve, reject) => {
    const target = new URL(url);
    const request = https.request({
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port,
      path: `${target.pathname}${target.search}`,
      method: "GET",
      rejectUnauthorized: false,
    }, (response) => {
      let payload = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        payload += chunk;
      });
      response.on("end", () => {
        if ((response.statusCode ?? 500) >= 400) {
          reject(new Error(`FGV HTTP ${response.statusCode} ${response.statusMessage}`));
          return;
        }

        resolve(payload);
      });
    });

    request.on("error", reject);
    request.end();
  });
}

async function postFgv(action: FgvAction, payload: Record<string, string>) {
  const data = new URLSearchParams({
    action: config.fgvWpAction,
    data: new URLSearchParams({ action, ...payload }).toString(),
  });
  const body = data.toString();

  try {
    const response = await fetch(config.fgvApiBaseUrl, {
      method: "POST",
      headers: POST_HEADERS,
      body,
    });

    if (!response.ok) {
      throw new Error(`FGV HTTP ${response.status} ${response.statusText}`);
    }

    return (await response.json()) as RawFgvResponse;
  } catch (error) {
    if (!isTlsChainError(error)) {
      throw error;
    }

    // Metrovalencia currently serves an incomplete TLS chain in some Node environments.
    return postWithHttpsFallback(config.fgvApiBaseUrl, body, POST_HEADERS);
  }
}

function extractLineIdFromTrainId(trainId?: string): string {
  if (!trainId || trainId.length < 3) {
    return "unknown";
  }
  const prefix = trainId.slice(0, trainId.length - 2);
  const hasLeadingZero = /^\d$/.test(prefix);
  const normalized = hasLeadingZero ? `L${prefix}` : `L${prefix}`;
  return normalized;
}

function parseOccupancy(_value: string | null): Occupancy {
  return null;
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&aacute;/gi, "a")
    .replace(/&eacute;/gi, "e")
    .replace(/&iacute;/gi, "i")
    .replace(/&oacute;/gi, "o")
    .replace(/&uacute;/gi, "u")
    .replace(/&ntilde;/gi, "n")
    .replace(/&uuml;/gi, "u")
    .trim();
}

function stripTags(value: string): string {
  return decodeHtmlEntities(value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
}

function normalizeLineId(rawLineLabel: string): string {
  const numeric = rawLineLabel.replace(/[^0-9]/g, "");
  if (!numeric) return "unknown";
  return `${TRAM_LINES.has(numeric) ? "T" : "L"}${numeric}`;
}

function parseHtmlStationLine(lineHtml: string): StationDeparture | null {
  const lineMatch = lineHtml.match(/alt="Línea\s*([^"]+)"/i);
  const destinationMatch = lineHtml.match(/<div class="nombre-estacion">([^<]+)<\/div>/i);
  const etaMatch = lineHtml.match(/<span class="minutos[^"]*">([^<]+)<\/span>/i);

  if (!lineMatch || !destinationMatch || !etaMatch) {
    return null;
  }

  const lineId = normalizeLineId(lineMatch[1] ?? "");
  if (lineId === "unknown") {
    return null;
  }

  return {
    lineId,
    direction: decodeHtmlEntities(destinationMatch[1] ?? "Unknown"),
    etaMinutes: Number((etaMatch[1] ?? "0").replace(/[^0-9]/g, "")) || 0,
    occupancy: parseOccupancy(null),
  };
}

function parseStationRealtimeResponse(stationId: string, html: string): StationRealtimeResponse {
  const stationNameMatch = html.match(/detalle-estacion--titular[^>]*>([^<]+)</i);
  const stationName = decodeHtmlEntities(stationNameMatch?.[1] ?? stationIdNameMap[stationId] ?? stationId);
  const rows = html
    .split('<div class="info-estacion w100 item--proximos">')
    .slice(1)
    .map((row) => parseHtmlStationLine(row))
    .filter((entry): entry is StationDeparture => entry !== null);

  return {
    stationName,
    departures: rows,
  };
}

function inferAlertSeverity(title: string, description: string): Severity {
  const content = `${title} ${description}`.toLowerCase();

  if (/(interrup|interrumpid|supresi|suspendid|sin servicio|servicio interrumpido)/.test(content)) {
    return "critical";
  }

  if (/(cierre|aver[ií]a|incidenc|obras|acceso|mantenimiento|reorganizaci[oó]n|retras)/.test(content)) {
    return "warning";
  }

  return "info";
}

function extractAlertLines(sectionHtml: string): string[] {
  return [...sectionHtml.matchAll(/alt="L[ií]nea\s*([^"]+)"/gi)]
    .map((match) => normalizeLineId(match[1] ?? ""))
    .filter((lineId) => lineId !== "unknown");
}

function parseSpanishAlertsPage(html: string): ServiceAlert[] {
  const sections = html.split('<section class="linea--aviso-accesibilidad">').slice(1);

  return sections.flatMap((sectionHtml, index) => {
    const stationMatch = sectionHtml.match(/data-estacion="(\d+)"[^>]*>([^<]+)</i);
    const detailMatch = sectionHtml.match(/<div class="nombre-estacion c-gris-d">([\s\S]*?)<\/div>/i);
    if (!stationMatch || !detailMatch) {
      return [];
    }

    const stationId = stationMatch[1] ?? "";
    const stationName = stripTags(stationMatch[2] ?? stationId);
    const lines = [...new Set(extractAlertLines(sectionHtml))];
    const detailHtml = detailMatch[1] ?? "";
    const titleMatch = detailHtml.match(/<span class="c-negro fw--600">\s*([\s\S]*?)\s*<\/span>/i);
    const title = stripTags(titleMatch?.[1] ?? "").replace(/\s+/g, " ").trim();
    const description = stripTags(detailHtml.replace(/<span class="c-negro fw--600">[\s\S]*?<\/span>/i, ""))
      .replace(/\s+/g, " ")
      .trim();
    const fallbackTitle = title || description || `Aviso en ${stationName}`;
    const fallbackDescription = description || fallbackTitle;

    return [{
      id: `fgv:es:${stationId}:${index}:${fallbackTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      severity: inferAlertSeverity(fallbackTitle, fallbackDescription),
      title: fallbackTitle,
      description: fallbackDescription,
      affectedLines: lines,
      affectedStations: stationId ? [stationId] : [],
      startTime: new Date().toISOString(),
      source: "fgv" as const,
    }];
  });
}

export async function getStationRealtime(stationId: string): Promise<StationRealtimeResponse> {
  try {
    const raw = await postFgv("info-estacion", { id: stationId });
    const html = raw.html ?? "";
    return parseStationRealtimeResponse(stationId, html);
  } catch {
    return {
      stationName: stationIdNameMap[stationId] ?? stationId,
      departures: [],
    };
  }
}

export async function getStationDepartures(stationId: string): Promise<StationDeparture[]> {
  const realtime = await getStationRealtime(stationId);
  return realtime.departures;
}

export async function getAlertsFromFgv(): Promise<ServiceAlert[]> {
  try {
    const html = await fetch(FGV_SPANISH_ALERTS_URL)
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`FGV alerts HTTP ${response.status} ${response.statusText}`);
        }

        return response.text();
      })
      .catch(async (error) => {
        if (!isTlsChainError(error)) {
          throw error;
        }

        return getTextWithHttpsFallback(FGV_SPANISH_ALERTS_URL);
      });

    return parseSpanishAlertsPage(html);
  } catch {
    return [];
  }
}

export function mapWeatherWarningLevel(level: string): WeatherAlert["level"] | null {
  const normalized = level.toLowerCase();
  if (normalized.includes("rojo") || normalized.includes("red")) return "red";
  if (normalized.includes("naranja") || normalized.includes("orange")) return "orange";
  if (normalized.includes("amari") || normalized.includes("yellow")) return "yellow";
  return null;
}

export const knownFgvLineColor = (lineId: string) =>
  fgvLineColors[lineId.replace(/^[LT]/i, "")] ?? "#9ca3af";

export function toDirection(value: string): Direction {
  const lowered = value.toLowerCase();
  if (lowered.includes("inbound") || lowered.includes("ida")) return "inbound";
  if (lowered.includes("outbound") || lowered.includes("vuelta")) return "outbound";
  return "outbound";
}
