import type { ServiceAlert } from "@metrovlc/shared";

type IncidentPanelProps = {
  alerts: ServiceAlert[];
  totalAlerts: number;
  selectedStationName: string | null;
  incidentsVisible: boolean;
  onToggleVisible: () => void;
};

export function IncidentPanel({
  alerts,
  totalAlerts,
  selectedStationName,
  incidentsVisible,
  onToggleVisible,
}: IncidentPanelProps) {
  const title = selectedStationName ? `Incidents for ${selectedStationName}` : "Incidents";
  const summary = !incidentsVisible
    ? "Incidents hidden."
    : selectedStationName
      ? alerts.length > 0
        ? `${alerts.length} active incident${alerts.length === 1 ? "" : "s"} for this station context.`
        : `No active incidents for ${selectedStationName}.`
      : `${totalAlerts} active incidents across the network. Select a station to inspect them.`;

  return (
    <section className={`incident-panel incident-panel-compact${incidentsVisible ? " is-visible" : ""}`}>
      <div className="incident-panel-header">
        <h3>{title}</h3>
        <div className="incident-panel-actions">
          <span className="incident-count-pill">{totalAlerts}</span>
          <button
            type="button"
            className={`incident-toggle-button${incidentsVisible ? " is-active" : ""}`}
            onClick={onToggleVisible}
          >
            {incidentsVisible ? "Hide" : "Show"}
          </button>
        </div>
      </div>
      <div className="incident-summary">{summary}</div>
      <div className="incident-rail" role="list" aria-label={title}>
        {incidentsVisible && selectedStationName && alerts.length > 0 ? (
          alerts.map((alert) => (
            <article
              key={alert.id}
              className={`incident-rail-item is-${alert.severity}`}
              role="listitem"
              title={`${alert.title} - ${alert.description}`}
            >
              <span className="incident-rail-item-title">{alert.title}</span>
              <span className="incident-rail-item-description">{alert.description}</span>
            </article>
          ))
        ) : (
          <div className="incident-rail-empty">{selectedStationName ? "No incidents in view." : "Station incidents will appear here."}</div>
        )}
      </div>
    </section>
  );
}
