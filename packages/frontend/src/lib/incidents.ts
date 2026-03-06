import type { ServiceAlert, Station } from "@metrovlc/shared";

export function getStationRelevantAlerts(
  station: Station | null,
  alerts: ServiceAlert[],
  lineId?: string | null,
): ServiceAlert[] {
  if (!station) return [];

  const scopedLines = lineId && station.lines.includes(lineId) ? [lineId] : station.lines;
  const stationLineSet = new Set(scopedLines);

  return alerts.filter((alert) => {
    if (alert.affectedStations.includes(station.id)) {
      return true;
    }

    return alert.affectedLines.some((lineId) => stationLineSet.has(lineId));
  });
}
