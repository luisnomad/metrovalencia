import { useEffect, useState } from "react";
import type { WeatherCurrentConditions, WeatherAlert } from "@metrovlc/shared";
import { API_URL } from "../lib/api";

type WeatherState = {
  data: { current: WeatherCurrentConditions; alerts: WeatherAlert[] } | null;
  loading: boolean;
  error: string | null;
};

export function useWeather(): WeatherState {
  const [data, setData] = useState<{ current: WeatherCurrentConditions; alerts: WeatherAlert[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`${API_URL}/api/weather`)
      .then((response) => response.json())
      .then((payload) => {
        if (!active) return;
        setData(payload);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(String(err));
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return { data, loading, error };
}
