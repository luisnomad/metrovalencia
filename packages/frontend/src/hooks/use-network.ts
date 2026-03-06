import { useEffect, useState } from "react";
import type { Line, Station, NetworkSnapshot } from "@metrovlc/shared";
import { API_URL } from "../lib/api";

type NetworkState = {
  data: NetworkSnapshot | null;
  loading: boolean;
  error: string | null;
};

export function useNetwork(): NetworkState {
  const [data, setData] = useState<NetworkSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`${API_URL}/api/network`)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        return response.json();
      })
      .then((payload: { lines: Line[]; stations: Station[] }) => {
        if (!active) return;
        setData({
          lines: Array.isArray(payload.lines) ? payload.lines : [],
          stations: Array.isArray(payload.stations) ? payload.stations : [],
        });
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
