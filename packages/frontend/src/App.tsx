import { useEffect, useMemo, useState } from "react";
import { MetroMap } from "./components/map/MetroMap";
import { LineControlPanel } from "./components/filters/LineControlPanel";
import { StationPanel } from "./components/station/StationPanel";
import { IncidentPanel } from "./components/incidents/IncidentPanel";
import { StationSearch } from "./components/ui/StationSearch";
import { ToastViewport } from "./components/ui/ToastViewport";
import { useNetwork } from "./hooks/use-network";
import { useAlerts } from "./hooks/use-alerts";
import { useRealtime } from "./hooks/use-realtime";
import { useStationDepartures } from "./hooks/use-station-departures";
import { useAppStore } from "./stores/app-store";
import { getStationRelevantAlerts } from "./lib/incidents";

export function App() {
  const { data: network, loading: loadingNetwork, error: networkError } = useNetwork();
  const { data: alerts, error: alertsError } = useAlerts();
  const stationIds = network?.stations?.map((station) => station.id) ?? [];
  const lineTrainVisibility = useAppStore((state) => state.lineTrainVisibility);
  const initializeLineTrainVisibility = useAppStore((state) => state.initializeLineTrainVisibility);
  const selectedStationId = useAppStore((state) => state.selectedStationId);
  const selectedStationLineId = useAppStore((state) => state.selectedStationLineId);
  const incidentsVisible = useAppStore((state) => state.incidentsVisible);
  const setIncidentsVisible = useAppStore((state) => state.setIncidentsVisible);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);

  const lineIds = useMemo(
    () => network?.lines?.map((line) => line.id) ?? [],
    [network?.lines],
  );
  const hasVisibleTrains = useMemo(
    () => lineIds.some((lineId) => lineTrainVisibility[lineId] ?? false),
    [lineIds, lineTrainVisibility],
  );
  const { data: realtime, error: realtimeError } = useRealtime(stationIds, hasVisibleTrains);
  const {
    data: selectedStationDepartures,
    loading: selectedStationDeparturesLoading,
    error: selectedStationDeparturesError,
  } = useStationDepartures(selectedStationId);

  useEffect(() => {
    if (lineIds.length === 0) return;
    initializeLineTrainVisibility(lineIds, false);
  }, [initializeLineTrainVisibility, lineIds]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const selectedStation = useMemo(
    () => network?.stations.find((station) => station.id === selectedStationId) ?? null,
    [network?.stations, selectedStationId],
  );
  const selectedStationAlerts = useMemo(
    () => incidentsVisible ? getStationRelevantAlerts(selectedStation, alerts?.alerts ?? [], selectedStationLineId) : [],
    [alerts?.alerts, incidentsVisible, selectedStation, selectedStationLineId],
  );
  const appOffline = !isOnline || (!!networkError && !network);
  const statusLabel = loadingNetwork && !network
    ? "Cargando red..."
    : appOffline
      ? "OFFLINE"
      : "LIVE";
  const statusClassName = `status-chip${appOffline ? " is-offline" : loadingNetwork && !network ? " is-loading" : ""}`;

  return (
    <main className="app-shell">
      <ToastViewport />
      {networkError ? <div className="text-xs text-amber-100 border border-amber-400/40 bg-amber-400/20 p-2 rounded mb-2">
        Error de red: {networkError}
      </div> : null}
      <aside className="station-panel">
        <LineControlPanel
          lines={network?.lines ?? []}
          stations={network?.stations ?? []}
          trains={realtime?.trains ?? []}
        />
        <div className="sidebar-footer">
          <StationPanel
            snapshot={selectedStationDepartures}
            loading={selectedStationDeparturesLoading}
            error={selectedStationDeparturesError}
          />
          <IncidentPanel
            alerts={selectedStationAlerts}
            totalAlerts={alerts?.alerts?.length ?? 0}
            selectedStationName={selectedStation?.name ?? null}
            incidentsVisible={incidentsVisible}
            onToggleVisible={() => setIncidentsVisible(!incidentsVisible)}
          />
        </div>
      </aside>
      <section className="app-main">
        <div className="topbar">
          <div className="topbar-brand">
            <h1 style={{ letterSpacing: "0.1em", textTransform: "uppercase" }}>MetroVLC</h1>
            <span className={statusClassName}>{statusLabel}</span>
          </div>
          <div className="topbar-actions">
            <span className="topbar-meta">
              {network?.lines?.length ?? 0} lines · {network?.stations?.length ?? 0} stations
            </span>
            <StationSearch stations={network?.stations ?? []} />
          </div>
        </div>
        {!appOffline && (realtimeError || alertsError) ? (
          <div className="topbar-warning">
            {realtimeError ? "Tiempo real degradado." : null}
            {realtimeError && alertsError ? " " : null}
            {alertsError ? "Avisos degradados." : null}
          </div>
        ) : null}
        <section className="metro-map">
          <MetroMap
            lines={network?.lines ?? []}
            stations={network?.stations ?? []}
            trains={realtime?.trains ?? []}
            alerts={alerts?.alerts ?? []}
            selectedStationDepartures={selectedStationDepartures}
            selectedStationLoading={selectedStationDeparturesLoading}
          />
        </section>
      </section>
    </main>
  );
}
