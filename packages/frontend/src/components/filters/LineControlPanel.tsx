import { useEffect, useRef } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { Line, Station, TrainPosition } from "@metrovlc/shared";
import { useAppStore, type LineDestinationFilter } from "../../stores/app-store";

type LineControlPanelProps = {
  lines: Line[];
  stations: Station[];
  trains: TrainPosition[];
};

const BADGE_CLICK_DELAY_MS = 220;

function TrainIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="line-control-icon">
      <rect x="3" y="2.5" width="10" height="8" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5.2 10.5 L4 13 M10.8 10.5 L12 13" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M5.5 5.2 H10.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="6" cy="8.4" r="0.9" fill="currentColor" />
      <circle cx="10" cy="8.4" r="0.9" fill="currentColor" />
    </svg>
  );
}

function ZoomIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="line-control-icon">
      <circle cx="6.8" cy="6.8" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10.1 10.1 L13.3 13.3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function CycleIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="line-direction-icon">
      <path d="M3.1 5.2 C4.5 3.8 6.3 3.2 8.6 3.2 H10.8" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M9.3 1.8 L10.8 3.2 L9.3 4.7" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12.9 10.8 C11.5 12.2 9.7 12.8 7.4 12.8 H5.2" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M6.7 14.2 L5.2 12.8 L6.7 11.3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const compareLineIds = (left: string, right: string) => {
  const leftPrefix = left.slice(0, 1);
  const rightPrefix = right.slice(0, 1);
  if (leftPrefix !== rightPrefix) {
    return leftPrefix.localeCompare(rightPrefix);
  }

  return Number(left.slice(1)) - Number(right.slice(1));
};

const nextDestination = (current: LineDestinationFilter, destinations: string[]) => {
  if (destinations.length === 0) return "";
  if (current === "") return destinations[0];

  const currentIndex = destinations.indexOf(current);
  if (currentIndex === -1 || currentIndex === destinations.length - 1) {
    return "";
  }

  return destinations[currentIndex + 1];
};

const destinationLabel = (current: LineDestinationFilter, destinations: string[]) => {
  if (current) return current;
  if (destinations.length === 0) return "No trains";
  if (destinations.length === 1) return destinations[0];
  return destinations.join(" / ");
};

export function LineControlPanel({ lines, stations, trains }: LineControlPanelProps) {
  const lineSelectionMode = useAppStore((state) => state.lineSelectionMode);
  const selectedLines = useAppStore((state) => state.selectedLines);
  const lineTrainVisibility = useAppStore((state) => state.lineTrainVisibility);
  const lineDestinationFilters = useAppStore((state) => state.lineDestinationFilters);
  const selectedStationId = useAppStore((state) => state.selectedStationId);
  const selectedStationLineId = useAppStore((state) => state.selectedStationLineId);
  const hoveredLineId = useAppStore((state) => state.hoveredLineId);
  const setLineSelectionMode = useAppStore((state) => state.setLineSelectionMode);
  const setSelectedLines = useAppStore((state) => state.setSelectedLines);
  const setSoloLine = useAppStore((state) => state.setSoloLine);
  const toggleLineActive = useAppStore((state) => state.toggleLineActive);
  const setLineTrainVisibility = useAppStore((state) => state.setLineTrainVisibility);
  const setSoloLineTrainVisibility = useAppStore((state) => state.setSoloLineTrainVisibility);
  const setAllLineTrainVisibility = useAppStore((state) => state.setAllLineTrainVisibility);
  const setLineDestinationFilter = useAppStore((state) => state.setLineDestinationFilter);
  const selectStation = useAppStore((state) => state.selectStation);
  const setHoveredLineId = useAppStore((state) => state.setHoveredLineId);
  const requestLineFocus = useAppStore((state) => state.requestLineFocus);
  const requestStationFocus = useAppStore((state) => state.requestStationFocus);
  const badgeClickTimeoutRef = useRef<number | null>(null);
  const trainClickTimeoutRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (badgeClickTimeoutRef.current !== null) {
      window.clearTimeout(badgeClickTimeoutRef.current);
      badgeClickTimeoutRef.current = null;
    }
    if (trainClickTimeoutRef.current !== null) {
      window.clearTimeout(trainClickTimeoutRef.current);
      trainClickTimeoutRef.current = null;
    }
  }, []);

  const orderedLines = [...lines].sort((left, right) => compareLineIds(left.id, right.id));
  const stationById = stations.reduce<Record<string, Station>>((accumulator, station) => {
    accumulator[station.id] = station;
    return accumulator;
  }, {});
  const destinationsByLine = trains.reduce<Record<string, string[]>>((accumulator, train) => {
    const current = accumulator[train.lineId] ?? [];
    if (!current.includes(train.destination)) {
      current.push(train.destination);
      current.sort((left, right) => left.localeCompare(right));
      accumulator[train.lineId] = current;
    }
    return accumulator;
  }, {});
  const stationsByLine = orderedLines.reduce<Record<string, Station[]>>((accumulator, line) => {
    accumulator[line.id] = line.stations
      .map((stationId) => stationById[stationId])
      .filter((station): station is Station => station !== undefined);
    return accumulator;
  }, {});

  const isLineActive = (lineId: string) =>
    lineSelectionMode === "all" || selectedLines.includes(lineId);

  const allLinesEnabled = lineSelectionMode === "all";
  const allTrainsEnabled = orderedLines.every((line) => lineTrainVisibility[line.id] ?? true);

  const toggleAllLines = () => {
    if (allLinesEnabled) {
      setLineSelectionMode("custom");
      setSelectedLines([]);
      return;
    }

    setLineSelectionMode("all");
    setSelectedLines([]);
  };

  const toggleAllTrains = () => {
    const nextVisibility = Object.fromEntries(
      orderedLines.map((line) => [line.id, !allTrainsEnabled]),
    );
    setAllLineTrainVisibility(nextVisibility);
  };

  const handleBadgeClick = (event: ReactMouseEvent<HTMLButtonElement>, lineId: string) => {
    event.preventDefault();

    if (badgeClickTimeoutRef.current !== null) {
      window.clearTimeout(badgeClickTimeoutRef.current);
    }

    badgeClickTimeoutRef.current = window.setTimeout(() => {
      toggleLineActive(lineId, orderedLines.map((item) => item.id));
      badgeClickTimeoutRef.current = null;
    }, BADGE_CLICK_DELAY_MS);
  };

  const handleBadgeDoubleClick = (event: ReactMouseEvent<HTMLButtonElement>, lineId: string) => {
    event.preventDefault();

    if (badgeClickTimeoutRef.current !== null) {
      window.clearTimeout(badgeClickTimeoutRef.current);
      badgeClickTimeoutRef.current = null;
    }

    setSoloLine(lineId);
  };

  const handleTrainClick = (
    event: ReactMouseEvent<HTMLButtonElement>,
    lineId: string,
    trainsVisible: boolean,
  ) => {
    event.preventDefault();

    if (trainClickTimeoutRef.current !== null) {
      window.clearTimeout(trainClickTimeoutRef.current);
    }

    trainClickTimeoutRef.current = window.setTimeout(() => {
      setLineTrainVisibility(lineId, !trainsVisible);
      trainClickTimeoutRef.current = null;
    }, BADGE_CLICK_DELAY_MS);
  };

  const handleTrainDoubleClick = (event: ReactMouseEvent<HTMLButtonElement>, lineId: string) => {
    event.preventDefault();

    if (trainClickTimeoutRef.current !== null) {
      window.clearTimeout(trainClickTimeoutRef.current);
      trainClickTimeoutRef.current = null;
    }

    setSoloLineTrainVisibility(lineId, orderedLines.map((item) => item.id));
  };

  return (
    <section className="line-control-panel">
      <div className="line-control-panel-header">
        <h3>Lines</h3>
        <span>{orderedLines.length} available</span>
      </div>
      <div className="line-control-toolbar">
        <button
          type="button"
          className={`line-control-toolbar-button${allLinesEnabled ? " is-active" : ""}`}
          onClick={toggleAllLines}
        >
          {allLinesEnabled ? "All lines on" : "All lines off"}
        </button>
        <button
          type="button"
          className={`line-control-toolbar-button${allTrainsEnabled ? " is-active" : ""}`}
          onClick={toggleAllTrains}
        >
          {allTrainsEnabled ? "All trains on" : "All trains off"}
        </button>
      </div>
      <div className="line-control-list">
        {orderedLines.map((line) => {
          const active = isLineActive(line.id);
          const trainsVisible = lineTrainVisibility[line.id] ?? false;
          const destinations = destinationsByLine[line.id] ?? [];
          const destinationFilter = lineDestinationFilters[line.id] ?? "";
          const lineStations = stationsByLine[line.id] ?? [];
          const selectedStationValue = selectedStationLineId === line.id ? selectedStationId ?? "" : "";

          return (
            <div key={line.id} className={`line-control-row${active ? "" : " is-muted"}${hoveredLineId === line.id ? " is-hovered" : ""}`}>
              <button
                type="button"
                className={`line-active-toggle${active ? " is-active" : ""}`}
                onClick={(event) => handleBadgeClick(event, line.id)}
                onDoubleClick={(event) => handleBadgeDoubleClick(event, line.id)}
                onMouseEnter={() => setHoveredLineId(line.id)}
                onMouseLeave={() => setHoveredLineId(null)}
                onFocus={() => setHoveredLineId(line.id)}
                onBlur={() => setHoveredLineId(null)}
              >
                <span className="line-chip" style={{ backgroundColor: line.color }} aria-hidden="true" />
                <span>{line.id}</span>
              </button>
              <button
                type="button"
                className={`line-destination-button${destinationFilter ? " is-active" : ""}`}
                onClick={() => setLineDestinationFilter(line.id, nextDestination(destinationFilter, destinations))}
                title={destinationLabel(destinationFilter, destinations)}
                aria-label={`${line.id} destination filter`}
              >
                <span className="line-destination-label">
                  <CycleIcon />
                  <span>Direction</span>
                </span>
                <span className="line-destination-value">{destinationLabel(destinationFilter, destinations)}</span>
              </button>
              <select
                className="line-station-select"
                value={selectedStationValue}
                onChange={(event) => {
                  const stationId = event.target.value;
                  if (!stationId) {
                    selectStation(null, null);
                    return;
                  }
                  selectStation(stationId, line.id);
                  requestStationFocus(stationId, line.id);
                }}
                onFocus={() => setHoveredLineId(line.id)}
                onBlur={() => setHoveredLineId(null)}
                aria-label={`${line.id} station selector`}
              >
                <option value="">Select station</option>
                {lineStations.map((station) => (
                  <option key={station.id} value={station.id}>
                    {station.name}
                  </option>
                ))}
              </select>
              <div className="line-control-actions">
                <button
                  type="button"
                  className={`line-control-button line-control-icon-button${trainsVisible ? " is-active" : " is-inactive"}`}
                  onClick={(event) => handleTrainClick(event, line.id, trainsVisible)}
                  onDoubleClick={(event) => handleTrainDoubleClick(event, line.id)}
                  aria-label={`${trainsVisible ? "Hide" : "Show"} ${line.id} trains`}
                  title={trainsVisible ? "Trains on" : "Trains off"}
                >
                  <TrainIcon />
                </button>
                <button
                  type="button"
                  className="line-control-button line-control-icon-button"
                  onClick={() => requestLineFocus(line.id)}
                  aria-label={`Zoom to ${line.id}`}
                  title="Zoom to line"
                >
                  <ZoomIcon />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
