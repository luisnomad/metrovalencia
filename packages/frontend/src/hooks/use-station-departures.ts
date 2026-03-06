import { useEffect, useState } from "react";
import type { StationDepartureResponse } from "@metrovlc/shared";
import { fetchJson, isAbortError } from "../lib/fetch-json";
import { useToastStore } from "../stores/toast-store";

type StationState = {
  data: StationDepartureResponse | null;
  loading: boolean;
  error: string | null;
};

export function useStationDepartures(stationId: string | null): StationState {
  const [data, setData] = useState<StationDepartureResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enqueueToast = useToastStore((state) => state.enqueueToast);
  const intervalMs = 20000;

  useEffect(() => {
    if (!stationId) {
      setData(null);
      setError(null);
      return;
    }
    setLoading(true);
    let controller: AbortController | null = null;

    const fetchDepartures = () => {
      controller?.abort();
      controller = new AbortController();

      fetchJson<StationDepartureResponse>(`/api/station/${stationId}/departures`, controller.signal)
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
            id: `station-error:${stationId}`,
            message: "No se han podido cargar las proximas salidas de la estacion.",
            tone: "error",
          });
        });
    };

    fetchDepartures();
    const timer = setInterval(fetchDepartures, intervalMs);

    return () => {
      controller?.abort();
      clearInterval(timer);
    };
  }, [enqueueToast, stationId]);

  return { data, loading, error };
}
