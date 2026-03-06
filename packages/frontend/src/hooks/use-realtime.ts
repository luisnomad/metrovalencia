import { useEffect, useState } from "react";
import type { RealtimeSnapshot } from "@metrovlc/shared";
import { fetchJson, isAbortError } from "../lib/fetch-json";
import { useToastStore } from "../stores/toast-store";

type RealtimeState = {
  data: RealtimeSnapshot | null;
  loading: boolean;
  error: string | null;
};

export function useRealtime(stationIds: string[] = [], enabled = true): RealtimeState {
  const [data, setData] = useState<RealtimeSnapshot | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const enqueueToast = useToastStore((state) => state.enqueueToast);
  const stationIdsQuery = stationIds.join(",");
  const intervalMs = 30000;

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      setError(null);
      return;
    }

    const params = stationIdsQuery ? `?stations=${encodeURIComponent(stationIdsQuery)}` : "";
    setLoading(true);
    setError(null);
    let controller: AbortController | null = null;

    const fetchSnapshot = () => {
      controller?.abort();
      controller = new AbortController();

      fetchJson<RealtimeSnapshot>(`/api/realtime${params}`, controller.signal)
        .then((payload) => {
          setData(payload as RealtimeSnapshot);
          setError(null);
          setLoading(false);
        })
        .catch((err) => {
          if (isAbortError(err)) return;
          setError(String(err));
          setLoading(false);
          enqueueToast({
            id: "realtime-error",
            message: "No se ha podido actualizar el tiempo real.",
            tone: "error",
          });
        });
    };

    fetchSnapshot();
    const timer = setInterval(fetchSnapshot, intervalMs);

    return () => {
      controller?.abort();
      clearInterval(timer);
    };
  }, [enabled, enqueueToast, stationIdsQuery]);

  return { data, loading, error };
}
