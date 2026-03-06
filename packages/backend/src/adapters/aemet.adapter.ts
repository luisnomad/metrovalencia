import type { WeatherCurrentConditions, WeatherAlert } from "@metrovlc/shared";

const AEMET_BASE_URL = "https://opendata.aemet.es/opendata/api";

type AemetWarningsResponse = {
  description?: string;
  phenomena?: string;
  level?: string;
  areaDesc?: string;
  validFrom?: string;
  validTo?: string;
  phenomenon?: string;
  message?: string;
};

export async function getCurrentWeather(_zone = "Valencia"): Promise<WeatherCurrentConditions> {
  // Placeholder until AEMET endpoint wiring is implemented.
  void _zone;
  return {};
}

export async function getWeatherWarnings(_apiKey?: string): Promise<WeatherAlert[]> {
  if (!_apiKey) return [];
  try {
    const raw = await fetch(`${AEMET_BASE_URL}/observacion/convencional/`);
    if (!raw.ok) return [];
    const data = (await raw.json()) as AemetWarningsResponse[];
    if (!Array.isArray(data)) return [];
    return data
      .filter((item) => ["yellow", "orange", "red"].some((level) => item.level?.toLowerCase().includes(level)))
      .map((item) => ({
        level: (item.level?.toLowerCase().includes("orange") ? "orange" : item.level?.toLowerCase().includes("red") ? "red" : "yellow") as WeatherAlert["level"],
        phenomenon: item.phenomenon ?? item.phenomena ?? "unknown",
        description: item.description ?? item.message ?? "",
        zone: item.areaDesc ?? "Valencia",
      }));
  } catch {
    return [];
  }
}
