export type LineType = "metro" | "tram";

export type Direction = "inbound" | "outbound";

export type Occupancy = "low" | "medium" | "high" | null;

export type Severity = "info" | "warning" | "critical";

export type WeatherLevel = "yellow" | "orange" | "red";

export type AlertSource = "fgv" | "aemet" | "social";

export interface GeoPoint {
  lat: number;
  lng: number;
  sequence: number;
}

export interface Station {
  id: string;
  name: string;
  lat: number;
  lng: number;
  lines: string[];
  accessible: boolean;
  isUnderground: boolean;
}

export interface LineVariant {
  id: string;
  stations: string[];
  shape: GeoPoint[];
  destinations: string[];
}

export interface Line {
  id: string;
  name: string;
  color: string;
  type: LineType;
  stations: string[];
  shape: GeoPoint[];
  variants?: LineVariant[];
}

export interface NetworkSnapshot {
  lines: Line[];
  stations: Station[];
}

export interface TrainPosition {
  lineId: string;
  direction: Direction;
  destination: string;
  currentStationId: string | null;
  nextStationId: string;
  etaSeconds: number;
  occupancy: Occupancy;
  progress: number;
  timestamp: string;
}

export interface StationDeparture {
  lineId: string;
  direction: string;
  etaMinutes: number;
  occupancy: Occupancy;
  platform?: string;
}

export interface ServiceAlert {
  id: string;
  severity: Severity;
  title: string;
  description: string;
  affectedLines: string[];
  affectedStations: string[];
  startTime: string;
  endTime?: string;
  source: AlertSource;
}

export interface WeatherAlert {
  level: WeatherLevel;
  phenomenon: string;
  description: string;
  zone: string;
}

export interface WeatherCurrentConditions {
  temperatureC?: number;
  windSpeedKmh?: number;
  precipitationMm?: number;
  description?: string;
  updatedAt?: string;
}

export interface RealtimeSnapshot {
  trains: TrainPosition[];
  updatedAt: string;
}

export interface StationDepartureResponse {
  stationName: string;
  departures: StationDeparture[];
}

export interface ApiError {
  endpoint: string;
  code: string;
  message: string;
  when: string;
}

export interface StationIdNameMap {
  [id: string]: string;
}
