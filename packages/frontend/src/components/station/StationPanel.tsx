import { useAppStore } from "../../stores/app-store";
import { useStationDepartures } from "../../hooks/use-station-departures";
import { useEffect, useMemo, useState } from "react";

type LiveDeparture = {
  lineId: string;
  direction: string;
  etaSeconds: number;
  occupancy: string | null;
  platform?: string;
  stationKey: string;
};

export function StationPanel() {
  const selectedStationId = useAppStore((state) => state.selectedStationId);
  const { data, loading } = useStationDepartures(selectedStationId);
  const [now, setNow] = useState(() => Date.now());
  const [countdownOrigin, setCountdownOrigin] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!data) return;
    setCountdownOrigin(Date.now());
  }, [data]);

  const rows = useMemo(() => {
    if (!data?.departures?.length) return [];
    return data.departures.map((dep, index) => {
      const key = `${dep.lineId}-${dep.direction}-${index}`;
      const etaMs = dep.etaMinutes * 60_000 - (now - countdownOrigin);
      return {
        ...dep,
        stationKey: key,
        etaSeconds: Math.max(0, Math.floor(etaMs / 1000)),
      } as LiveDeparture;
    });
  }, [countdownOrigin, data, now]);

  const departures = useMemo(
    () => [...rows].sort((left, right) => left.etaSeconds - right.etaSeconds),
    [rows],
  );

  if (!selectedStationId) {
    return <div className="text-sm">Select a station from the map to view departures.</div>;
  }

  return (
    <div>
      <h2 style={{ fontSize: "1rem", marginBottom: "0.5rem" }}>{data?.stationName ?? "Station"} departures</h2>
      {loading ? (
        <div className="text-xs opacity-70">Loading...</div>
      ) : (
        <div className="space-y-2">
          {departures.length ? (
            departures.map((dep) => {
              const mins = Math.floor(dep.etaSeconds / 60);
              const secs = String(dep.etaSeconds % 60).padStart(2, "0");
              const departing = dep.etaSeconds <= 0;
              const occupancyBar =
                dep.occupancy === "high"
                  ? "▓▓▓▓"
                  : dep.occupancy === "medium"
                    ? "▓▓▓░"
                    : "▓▓░░";
              return (
                <div
                  key={dep.stationKey}
                  className={`flex justify-between text-sm transition-all ${departing ? "opacity-50" : ""}`}
                >
                  <span>{dep.lineId}</span>
                  <span>{dep.direction}</span>
                  <span>{departing ? "DEPARTING" : `${mins}:${secs}`}</span>
                  <span>{occupancyBar}</span>
                </div>
              );
            })
          ) : (
            <div className="text-xs opacity-70">No departures available.</div>
          )}
        </div>
      )}
    </div>
  );
}
