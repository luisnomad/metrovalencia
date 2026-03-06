import { useEffect, useMemo, useRef, useState } from "react";
import type { Station } from "@metrovlc/shared";
import { useAppStore } from "../../stores/app-store";

type StationSearchProps = {
  stations: Station[];
};

const compareLineIds = (left: string, right: string) => {
  const leftPrefix = left.slice(0, 1);
  const rightPrefix = right.slice(0, 1);
  if (leftPrefix !== rightPrefix) {
    return leftPrefix.localeCompare(rightPrefix);
  }

  return Number(left.slice(1)) - Number(right.slice(1));
};

export function StationSearch({ stations }: StationSearchProps) {
  const selectedStationId = useAppStore((state) => state.selectedStationId);
  const selectStation = useAppStore((state) => state.selectStation);
  const requestStationFocus = useAppStore((state) => state.requestStationFocus);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const stationById = useMemo(() => {
    const map = new Map<string, Station>();
    stations.forEach((station) => map.set(station.id, station));
    return map;
  }, [stations]);

  useEffect(() => {
    const selectedStation = selectedStationId ? stationById.get(selectedStationId) ?? null : null;
    setQuery(selectedStation?.name ?? "");
  }, [selectedStationId, stationById]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, []);

  const normalizedQuery = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (normalizedQuery.length === 0) {
      return stations.slice(0, 8);
    }

    return stations
      .filter((station) => station.name.toLowerCase().includes(normalizedQuery))
      .sort((left, right) => {
        const leftStarts = left.name.toLowerCase().startsWith(normalizedQuery) ? 0 : 1;
        const rightStarts = right.name.toLowerCase().startsWith(normalizedQuery) ? 0 : 1;
        if (leftStarts !== rightStarts) return leftStarts - rightStarts;
        return left.name.localeCompare(right.name);
      })
      .slice(0, 8);
  }, [normalizedQuery, stations]);

  const selectResult = (station: Station) => {
    const preferredLineId = [...station.lines].sort(compareLineIds)[0] ?? null;
    selectStation(station.id, preferredLineId);
    requestStationFocus(station.id, preferredLineId);
    setOpen(false);
  };

  return (
    <div className="station-search" ref={containerRef}>
      <input
        type="search"
        className="station-search-input"
        value={query}
        placeholder="Search station"
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        aria-label="Search station"
      />
      {open && results.length > 0 ? (
        <div className="station-search-results" role="listbox" aria-label="Station results">
          {results.map((station) => (
            <button
              key={station.id}
              type="button"
              className={`station-search-option${selectedStationId === station.id ? " is-selected" : ""}`}
              onClick={() => selectResult(station)}
            >
              <span className="station-search-option-name">{station.name}</span>
              <span className="station-search-option-lines">{station.lines.join(" · ")}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
