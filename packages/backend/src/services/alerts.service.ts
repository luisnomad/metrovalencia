import { MemoryCache } from "../cache/memory-cache";
import { getAlertsFromFgv } from "../adapters/fgv.adapter";
import { getWeatherWarnings } from "../adapters/aemet.adapter";
import { config } from "../config";
import type { ServiceAlert, WeatherAlert } from "@metrovlc/shared";
import { getRealtimeSnapshot } from "./realtime.service";
import { buildScheduleLookupKey, getNetworkSnapshot, getScheduleIndexForDate } from "./gtfs.service";

const alertsCache = new MemoryCache<ServiceAlert[]>();
const SYNTHETIC_DELAY_THRESHOLD_SECONDS = 5 * 60;
const CRITICAL_DELAY_THRESHOLD_SECONDS = 12 * 60;
const SCHEDULE_GRACE_WINDOW_SECONDS = 15 * 60;

function toServiceAlertFromWeather(warning: WeatherAlert): ServiceAlert {
  return {
    id: `aemet:${warning.level}:${warning.phenomenon}`,
    severity: warning.level === "red" ? "critical" : warning.level === "orange" ? "warning" : "info",
    title: `${warning.level.toUpperCase()} weather warning`,
    description: warning.description,
    affectedLines: [],
    affectedStations: [],
    startTime: new Date().toISOString(),
    source: "aemet",
  };
}

function severityRank(severity: ServiceAlert["severity"]) {
  if (severity === "critical") return 3;
  if (severity === "warning") return 2;
  return 1;
}

function normalizeAlerts(alerts: ServiceAlert[]): ServiceAlert[] {
  const byKey = new Map<string, ServiceAlert>();

  alerts.forEach((alert) => {
    const key = [
      alert.source,
      alert.title.trim().toLowerCase(),
      alert.description.trim().toLowerCase(),
      [...alert.affectedLines].sort().join(","),
      [...alert.affectedStations].sort().join(","),
    ].join("::");
    const existing = byKey.get(key);
    if (!existing || severityRank(alert.severity) > severityRank(existing.severity)) {
      byKey.set(key, alert);
    }
  });

  return [...byKey.values()].sort((left, right) => {
    const severityDelta = severityRank(right.severity) - severityRank(left.severity);
    if (severityDelta !== 0) return severityDelta;
    return left.title.localeCompare(right.title, "es");
  });
}

function secondsSinceMidnight(date: Date) {
  return date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
}

function findComparableScheduledEta(nowSeconds: number, departures: number[]): number | null {
  if (departures.length === 0) return null;

  let left = 0;
  let right = departures.length;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (departures[middle] < nowSeconds) {
      left = middle + 1;
    } else {
      right = middle;
    }
  }

  const upcoming = departures[left];
  const previous = left > 0 ? departures[left - 1] : null;

  if (upcoming !== undefined) {
    return Math.max(0, upcoming - nowSeconds);
  }

  if (previous !== null && nowSeconds - previous <= SCHEDULE_GRACE_WINDOW_SECONDS) {
    return 0;
  }

  return null;
}

async function getSyntheticDelayAlerts(): Promise<ServiceAlert[]> {
  const now = new Date();
  const [network, realtimeSnapshot, scheduleIndex] = await Promise.all([
    getNetworkSnapshot(),
    getRealtimeSnapshot([]),
    getScheduleIndexForDate(now),
  ]);

  const stationNameById = new Map(network.stations.map((station) => [station.id, station.name]));
  const nowSeconds = secondsSinceMidnight(now);
  const alertsByKey = new Map<string, ServiceAlert>();

  realtimeSnapshot.trains.forEach((train) => {
    const stationId = train.nextStationId;
    const scheduleKey = buildScheduleLookupKey(stationId, train.lineId, train.destination);
    const scheduledDepartures = scheduleIndex.get(scheduleKey);
    if (!scheduledDepartures || scheduledDepartures.length === 0) return;

    const scheduledEtaSeconds = findComparableScheduledEta(nowSeconds, scheduledDepartures);
    if (scheduledEtaSeconds === null) return;

    const delaySeconds = train.etaSeconds - scheduledEtaSeconds;
    if (delaySeconds < SYNTHETIC_DELAY_THRESHOLD_SECONDS) return;

    const stationName = stationNameById.get(stationId) ?? stationId;
    const key = `${train.lineId}:${stationId}`;
    const severity = delaySeconds >= CRITICAL_DELAY_THRESHOLD_SECONDS ? "critical" : "warning";
    const title = `${train.lineId}: retraso detectado en ${stationName}`;
    const description = `Tren hacia ${train.destination} con ${Math.round(delaySeconds / 60)} min de retraso estimado.`;
    const existing = alertsByKey.get(key);

    if (!existing || (existing.severity === "warning" && severity === "critical")) {
      alertsByKey.set(key, {
        id: `synthetic-delay:${key}`,
        severity,
        title,
        description,
        affectedLines: [train.lineId],
        affectedStations: [stationId],
        startTime: now.toISOString(),
        source: "fgv",
      });
    }
  });

  return [...alertsByKey.values()];
}

export async function getAlertsSnapshot(): Promise<{ alerts: ServiceAlert[] }> {
  const cached = alertsCache.get("alerts");
  if (cached) {
    return { alerts: cached };
  }

  const [fgvAlerts, syntheticDelayAlerts, weatherAlerts] = await Promise.all([
    getAlertsFromFgv(),
    getSyntheticDelayAlerts(),
    getWeatherWarnings(config.aemetApiKey),
  ]);

  const enrichedWeather = weatherAlerts.map(toServiceAlertFromWeather);
  const alerts = normalizeAlerts([...fgvAlerts, ...syntheticDelayAlerts, ...enrichedWeather]);
  alertsCache.set("alerts", alerts, config.cacheMs.alerts);
  return { alerts };
}
