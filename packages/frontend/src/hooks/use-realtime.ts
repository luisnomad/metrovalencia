import { useEffect, useState } from "react";
import type { RealtimeSnapshot } from "@metrovlc/shared";
import { API_URL } from "../lib/api";

type RealtimeState = {
  data: RealtimeSnapshot | null;
  loading: boolean;
  error: string | null;
};

export function useRealtime(stationIds: string[] = [], enabled = true): RealtimeState {
  const [data, setData] = useState<RealtimeSnapshot | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const stationIdsQuery = stationIds.join(",");
  const intervalMs = 30000;

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      setError(null);
      return;
    }

    let active = true;
    const params = stationIdsQuery ? `?stations=${encodeURIComponent(stationIdsQuery)}` : "";
    setLoading(true);
    setError(null);

    const fetchSnapshot = () => {
      fetch(`${API_URL}/api/realtime${params}`)
        .then((response) => response.json())
        .then((payload) => {
          if (!active) return;
          setData(payload as RealtimeSnapshot);
          setLoading(false);
        })
        .catch((err) => {
          if (!active) return;
          setError(String(err));
          setLoading(false);
        });
    };

    fetchSnapshot();
    const timer = setInterval(fetchSnapshot, intervalMs);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [enabled, stationIdsQuery]);

  return { data, loading, error };
}
