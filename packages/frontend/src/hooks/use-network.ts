import { useEffect, useState } from "react";
import type { NetworkSnapshot } from "@metrovlc/shared";
import { fetchJson, isAbortError } from "../lib/fetch-json";
import { useToastStore } from "../stores/toast-store";

type NetworkState = {
  data: NetworkSnapshot | null;
  loading: boolean;
  error: string | null;
};

export function useNetwork(): NetworkState {
  const [data, setData] = useState<NetworkSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const enqueueToast = useToastStore((state) => state.enqueueToast);

  useEffect(() => {
    const controller = new AbortController();

    fetchJson<NetworkSnapshot>("/api/network", controller.signal)
      .then((payload) => {
        setData({
          lines: Array.isArray(payload.lines) ? payload.lines : [],
          stations: Array.isArray(payload.stations) ? payload.stations : [],
        });
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (isAbortError(err)) return;
        const message = String(err);
        setError(message);
        setLoading(false);
        enqueueToast({
          id: "network-error",
          message: "No se ha podido cargar la red.",
          tone: "error",
        });
      });

    return () => {
      controller.abort();
    };
  }, [enqueueToast]);

  return { data, loading, error };
}
