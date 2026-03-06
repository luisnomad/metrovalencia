import { useEffect, useState } from "react";
import type { WeatherCurrentConditions, WeatherAlert } from "@metrovlc/shared";
import { fetchJson, isAbortError } from "../lib/fetch-json";
import { useToastStore } from "../stores/toast-store";

type WeatherState = {
  data: { current: WeatherCurrentConditions; alerts: WeatherAlert[] } | null;
  loading: boolean;
  error: string | null;
};

export function useWeather(): WeatherState {
  const [data, setData] = useState<{ current: WeatherCurrentConditions; alerts: WeatherAlert[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const enqueueToast = useToastStore((state) => state.enqueueToast);

  useEffect(() => {
    const controller = new AbortController();

    fetchJson<{ current: WeatherCurrentConditions; alerts: WeatherAlert[] }>("/api/weather", controller.signal)
      .then((payload) => {
        setData(payload);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (isAbortError(err)) return;
        setError(String(err));
        setLoading(false);
        enqueueToast({
          id: "weather-error",
          message: "No se ha podido cargar el estado meteorologico.",
          tone: "error",
        });
      });

    return () => {
      controller.abort();
    };
  }, [enqueueToast]);

  return { data, loading, error };
}
