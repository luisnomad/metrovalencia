import type { WeatherCurrentConditions, WeatherAlert } from "@metrovlc/shared";
import { getCurrentWeather, getWeatherWarnings } from "../adapters/aemet.adapter";
import { config } from "../config";
import { MemoryCache } from "../cache/memory-cache";

const cache = new MemoryCache<{ current: WeatherCurrentConditions; alerts: WeatherAlert[] }>();

export async function getWeatherSnapshot(): Promise<{ current: WeatherCurrentConditions; alerts: WeatherAlert[] }> {
  const cached = cache.get("weather");
  if (cached) return cached;

  const [current, alerts] = await Promise.all([
    getCurrentWeather("Valencia"),
    getWeatherWarnings(config.aemetApiKey),
  ]);

  const payload = { current, alerts };
  cache.set("weather", payload, config.cacheMs.weather);
  return payload;
}
