import { create } from "zustand";

export type LineDestinationFilter = string;
export type LineSelectionMode = "all" | "custom";

const compareLineIds = (left: string, right: string) => {
  const leftPrefix = left.slice(0, 1);
  const rightPrefix = right.slice(0, 1);
  if (leftPrefix !== rightPrefix) {
    return leftPrefix.localeCompare(rightPrefix);
  }

  return Number(left.slice(1)) - Number(right.slice(1));
};

type AppState = {
  lineSelectionMode: LineSelectionMode;
  selectedLines: string[];
  lineTrainVisibility: Record<string, boolean>;
  lineDestinationFilters: Record<string, LineDestinationFilter>;
  incidentsVisible: boolean;
  selectedStationId: string | null;
  selectedStationLineId: string | null;
  focusedStationId: string | null;
  focusedStationLineId: string | null;
  focusedLineId: string | null;
  hoveredLineId: string | null;
  focusRequestVersion: number;
  stationFocusRequestVersion: number;
  setLineSelectionMode: (mode: LineSelectionMode) => void;
  initializeLineTrainVisibility: (ids: string[], defaultVisible?: boolean) => void;
  setSelectedLines: (ids: string[]) => void;
  setSoloLine: (lineId: string) => void;
  toggleLineActive: (lineId: string, orderedLineIds: string[]) => void;
  setLineTrainVisibility: (lineId: string, visible: boolean) => void;
  setSoloLineTrainVisibility: (lineId: string, orderedLineIds: string[]) => void;
  setAllLineTrainVisibility: (visibility: Record<string, boolean>) => void;
  setLineDestinationFilter: (lineId: string, destination: LineDestinationFilter) => void;
  setIncidentsVisible: (visible: boolean) => void;
  selectStation: (stationId: string | null, lineId?: string | null) => void;
  clearSelectedStation: () => void;
  setSelectedStationId: (id: string | null) => void;
  setHoveredLineId: (id: string | null) => void;
  requestLineFocus: (lineId: string) => void;
  requestStationFocus: (stationId: string, lineId?: string | null) => void;
};

export const useAppStore = create<AppState>((set) => ({
  lineSelectionMode: "all",
  selectedLines: [],
  lineTrainVisibility: {},
  lineDestinationFilters: {},
  incidentsVisible: true,
  selectedStationId: null,
  selectedStationLineId: null,
  focusedStationId: null,
  focusedStationLineId: null,
  focusedLineId: null,
  hoveredLineId: null,
  focusRequestVersion: 0,
  stationFocusRequestVersion: 0,
  setLineSelectionMode: (lineSelectionMode) => set({ lineSelectionMode }),
  initializeLineTrainVisibility: (ids, defaultVisible = false) => set((state) => {
    const nextVisibility = { ...state.lineTrainVisibility };
    let changed = false;

    ids.forEach((id) => {
      if (nextVisibility[id] === undefined) {
        nextVisibility[id] = defaultVisible;
        changed = true;
      }
    });

    return changed ? { lineTrainVisibility: nextVisibility } : state;
  }),
  setSelectedLines: (ids) => set({ selectedLines: ids }),
  setSoloLine: (lineId) => set({
    lineSelectionMode: "custom",
    selectedLines: [lineId],
  }),
  toggleLineActive: (lineId, orderedLineIds) => set((state) => {
    const active = state.lineSelectionMode === "all" || state.selectedLines.includes(lineId);

    if (state.lineSelectionMode === "all") {
      return {
        lineSelectionMode: "custom",
        selectedLines: active
          ? orderedLineIds.filter((id) => id !== lineId)
          : orderedLineIds,
      };
    }

    if (active) {
      const next = state.selectedLines.filter((id) => id !== lineId);
      if (next.length === orderedLineIds.length) {
        return {
          lineSelectionMode: "all",
          selectedLines: [],
        };
      }

      return { selectedLines: next };
    }

    const next = Array.from(new Set([...state.selectedLines, lineId])).sort(compareLineIds);
    if (next.length === orderedLineIds.length) {
      return {
        lineSelectionMode: "all",
        selectedLines: [],
      };
    }

    return { selectedLines: next };
  }),
  setLineTrainVisibility: (lineId, visible) => set((state) => ({
    lineTrainVisibility: { ...state.lineTrainVisibility, [lineId]: visible },
  })),
  setSoloLineTrainVisibility: (lineId, orderedLineIds) => set({
    lineTrainVisibility: Object.fromEntries(
      orderedLineIds.map((id) => [id, id === lineId]),
    ),
  }),
  setAllLineTrainVisibility: (lineTrainVisibility) => set({ lineTrainVisibility }),
  setLineDestinationFilter: (lineId, destination) => set((state) => ({
    lineDestinationFilters: { ...state.lineDestinationFilters, [lineId]: destination },
  })),
  setIncidentsVisible: (incidentsVisible) => set({ incidentsVisible }),
  selectStation: (selectedStationId, selectedStationLineId = null) => set({
    selectedStationId,
    selectedStationLineId,
  }),
  clearSelectedStation: () => set({
    selectedStationId: null,
    selectedStationLineId: null,
  }),
  setSelectedStationId: (selectedStationId) => set((state) => ({
    selectedStationId,
    selectedStationLineId: selectedStationId ? state.selectedStationLineId : null,
  })),
  setHoveredLineId: (hoveredLineId) => set({ hoveredLineId }),
  requestLineFocus: (focusedLineId) => set((state) => ({
    focusedLineId,
    focusRequestVersion: state.focusRequestVersion + 1,
  })),
  requestStationFocus: (focusedStationId, focusedStationLineId = null) => set((state) => ({
    focusedStationId,
    focusedStationLineId,
    stationFocusRequestVersion: state.stationFocusRequestVersion + 1,
  })),
}));
