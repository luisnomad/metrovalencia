import { useEffect, useState } from "react";
import type { StationDepartureResponse } from "@metrovlc/shared";
import { API_URL } from "../lib/api";

type StationState = {
  data: StationDepartureResponse | null;
  loading: boolean;
  error: string | null;
};

export function useStationDepartures(stationId: string | null): StationState {
  const [data, setData] = useState<StationDepartureResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const intervalMs = 20000;

  useEffect(() => {
    if (!stationId) {
      setData(null);
      setError(null);
      return;
    }
    let active = true;
    setLoading(true);

    const fetchDepartures = () => {
      fetch(`${API_URL}/api/station/${stationId}/departures`)
        .then((response) => response.json())
        .then((payload) => {
          if (!active) return;
          setData(payload);
          setError(null);
          setLoading(false);
        })
        .catch((err) => {
          if (!active) return;
          setError(String(err));
          setLoading(false);
        });
    };

    fetchDepartures();
    const timer = setInterval(fetchDepartures, intervalMs);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [stationId]);

  return { data, loading, error };
}
