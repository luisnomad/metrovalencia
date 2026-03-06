import { MemoryCache } from "../cache/memory-cache";
import { getAlertsFromFgv } from "../adapters/fgv.adapter";
import { getWeatherWarnings } from "../adapters/aemet.adapter";
import { config } from "../config";
import type { ServiceAlert, WeatherAlert } from "@metrovlc/shared";

const alertsCache = new MemoryCache<ServiceAlert[]>();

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

export async function getAlertsSnapshot(): Promise<{ alerts: ServiceAlert[] }> {
  const cached = alertsCache.get("alerts");
  if (cached) {
    return { alerts: cached };
  }

  const [fgvAlerts, weatherAlerts] = await Promise.all([
    getAlertsFromFgv(),
    getWeatherWarnings(config.aemetApiKey),
  ]);

  const enrichedWeather = weatherAlerts.map(toServiceAlertFromWeather);
  const alerts = [...fgvAlerts, ...enrichedWeather];
  alertsCache.set("alerts", alerts, config.cacheMs.alerts);
  return { alerts };
}
