import { useEffect, useState } from "react";
import type { ServiceAlert } from "@metrovlc/shared";
import { API_URL } from "../lib/api";

type AlertsState = {
  data: { alerts: ServiceAlert[] } | null;
  loading: boolean;
  error: string | null;
};

export function useAlerts(): AlertsState {
  const [data, setData] = useState<{ alerts: ServiceAlert[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`${API_URL}/api/alerts`)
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
