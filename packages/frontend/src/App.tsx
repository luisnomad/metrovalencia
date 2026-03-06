import { useEffect, useMemo } from "react";
import { MetroMap } from "./components/map/MetroMap";
import { LineControlPanel } from "./components/filters/LineControlPanel";
import { StationPanel } from "./components/station/StationPanel";
import { IncidentPanel } from "./components/incidents/IncidentPanel";
import { StationSearch } from "./components/ui/StationSearch";
import { useNetwork } from "./hooks/use-network";
import { useAlerts } from "./hooks/use-alerts";
import { useRealtime } from "./hooks/use-realtime";
import { useAppStore } from "./stores/app-store";

export function App() {
  const { data: network, loading: loadingNetwork, error: networkError } = useNetwork();
  const { data: alerts } = useAlerts();
  const stationIds = network?.stations?.map((station) => station.id) ?? [];
  const lineTrainVisibility = useAppStore((state) => state.lineTrainVisibility);
  const initializeLineTrainVisibility = useAppStore((state) => state.initializeLineTrainVisibility);

  const lineIds = useMemo(
    () => network?.lines?.map((line) => line.id) ?? [],
    [network?.lines],
  );
  const hasVisibleTrains = useMemo(
    () => lineIds.some((lineId) => lineTrainVisibility[lineId] ?? false),
    [lineIds, lineTrainVisibility],
  );
  const { data: realtime } = useRealtime(stationIds, hasVisibleTrains);

  useEffect(() => {
    if (lineIds.length === 0) return;
    initializeLineTrainVisibility(lineIds, false);
  }, [initializeLineTrainVisibility, lineIds]);

  const hasIncidents = useMemo(
    () => (alerts?.alerts?.length ?? 0) > 0,
    [alerts],
  );

  return (
    <main className="app-shell">
      {hasIncidents ? <div className="incident-banner">⚠ {alerts!.alerts.length} active incidents</div> : null}
      {networkError ? <div className="text-xs text-amber-100 border border-amber-400/40 bg-amber-400/20 p-2 rounded mb-2">
        Network error: {networkError}
      </div> : null}
      <aside className="station-panel">
        <LineControlPanel
          lines={network?.lines ?? []}
          stations={network?.stations ?? []}
          trains={realtime?.trains ?? []}
        />
        <div className="sidebar-footer">
          <StationPanel />
          <IncidentPanel alerts={alerts?.alerts ?? []} />
          <div className="alert-ticker text-xs opacity-80 border border-cyan-400/20 bg-black/20 p-2">
            <div className="alert-ticker-content">
              {(alerts?.alerts ?? []).length === 0
                ? "No active alerts."
                : (alerts?.alerts ?? []).map((alert) => `${alert.title} · ${alert.description}`).join("   •   ")}
            </div>
          </div>
        </div>
      </aside>
      <section className="app-main">
        <div className="topbar">
          <div className="topbar-brand">
            <h1 style={{ letterSpacing: "0.1em", textTransform: "uppercase" }}>MetroVLC</h1>
            <span className="status-chip">{loadingNetwork ? "Loading network..." : "LIVE"}</span>
          </div>
          <div className="topbar-actions">
            <span className="topbar-meta">
              {network?.lines?.length ?? 0} lines · {network?.stations?.length ?? 0} stations
            </span>
            <StationSearch stations={network?.stations ?? []} />
          </div>
        </div>
        <section className="metro-map">
          <MetroMap
            lines={network?.lines ?? []}
            stations={network?.stations ?? []}
            trains={realtime?.trains ?? []}
          />
        </section>
      </section>
    </main>
  );
}
