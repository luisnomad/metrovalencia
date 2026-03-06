import { useEffect, useState } from "react";
import type { ServiceAlert } from "@metrovlc/shared";
import { fetchJson, isAbortError } from "../lib/fetch-json";
import { useToastStore } from "../stores/toast-store";

type AlertsState = {
  data: { alerts: ServiceAlert[] } | null;
  loading: boolean;
  error: string | null;
};

export function useAlerts(): AlertsState {
  const [data, setData] = useState<{ alerts: ServiceAlert[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const enqueueToast = useToastStore((state) => state.enqueueToast);

  useEffect(() => {
    const controller = new AbortController();

    fetchJson<{ alerts: ServiceAlert[] }>("/api/alerts", controller.signal)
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
          id: "alerts-error",
          message: "No se han podido cargar los avisos.",
          tone: "error",
        });
      });

    return () => {
      controller.abort();
    };
  }, [enqueueToast]);

  return { data, loading, error };
}
