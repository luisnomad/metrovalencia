import type { ServiceAlert } from "@metrovlc/shared";

type IncidentPanelProps = {
  alerts: ServiceAlert[];
};

function severityClass(severity: ServiceAlert["severity"]) {
  if (severity === "critical") return "border-red-400/40 bg-red-400/15 text-red-100";
  if (severity === "warning") return "border-amber-300/45 bg-amber-300/15 text-amber-100";
  return "border-cyan-300/35 bg-cyan-300/10 text-cyan-100";
}

export function IncidentPanel({ alerts }: IncidentPanelProps) {
  if (alerts.length === 0) {
    return <div className="incident-panel-empty text-xs opacity-70">No active incidents.</div>;
  }

  return (
    <section className="incident-panel">
      <h3 className="mb-2 text-sm font-semibold">Active alerts</h3>
      <ul className="space-y-2 text-xs">
        {alerts.map((alert) => (
          <li key={alert.id} className={`rounded border p-2 ${severityClass(alert.severity)}`}>
            <p className="font-semibold">
              {alert.source.toUpperCase()} · {alert.title}
            </p>
            <p className="opacity-80">{alert.description}</p>
            {alert.affectedLines.length > 0 ? <p>Lines: {alert.affectedLines.join(", ")}</p> : null}
            {alert.affectedStations.length > 0 ? <p>Stations: {alert.affectedStations.join(", ")}</p> : null}
            <p className="text-[10px] opacity-75">{new Date(alert.startTime).toLocaleTimeString()}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
