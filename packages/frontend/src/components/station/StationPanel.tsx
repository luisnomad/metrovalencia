import { useAppStore } from "../../stores/app-store";
import { useSecondTick } from "../../hooks/use-second-tick";
import { useEffect, useMemo, useState } from "react";
import type { StationDepartureResponse } from "@metrovlc/shared";

type LiveDeparture = {
  lineId: string;
  direction: string;
  etaSeconds: number;
  occupancy: string | null;
  platform?: string;
  stationKey: string;
};

type StationPanelProps = {
  snapshot: StationDepartureResponse | null;
  loading: boolean;
  error: string | null;
};

export function StationPanel({ snapshot, loading, error }: StationPanelProps) {
  const selectedStationId = useAppStore((state) => state.selectedStationId);
  const now = useSecondTick(Boolean(selectedStationId && snapshot?.departures?.length));
  const [countdownOrigin, setCountdownOrigin] = useState(() => Date.now());

  useEffect(() => {
    if (!snapshot) return;
    setCountdownOrigin(Date.now());
  }, [snapshot]);

  const rows = useMemo(() => {
    if (!snapshot?.departures?.length) return [];
    return snapshot.departures.map((dep, index) => {
      const key = `${dep.lineId}-${dep.direction}-${index}`;
      const etaMs = dep.etaMinutes * 60_000 - (now - countdownOrigin);
      return {
        ...dep,
        stationKey: key,
        etaSeconds: Math.max(0, Math.floor(etaMs / 1000)),
      } as LiveDeparture;
    });
  }, [countdownOrigin, now, snapshot]);

  const sortedDepartures = useMemo(
    () => [...rows].sort((left, right) => left.etaSeconds - right.etaSeconds),
    [rows],
  );

  if (!selectedStationId) {
    return <div className="text-sm">Select a station from the map to view departures.</div>;
  }

  return (
    <div>
      <h2 style={{ fontSize: "1rem", marginBottom: "0.5rem" }}>{snapshot?.stationName ?? "Station"} departures</h2>
      {loading ? (
        <div className="text-xs opacity-70">Loading...</div>
      ) : error ? (
        <div className="text-xs opacity-70">Departures are temporarily unavailable.</div>
      ) : (
        <div className="space-y-2">
          {sortedDepartures.length ? (
            sortedDepartures.map((dep) => {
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
