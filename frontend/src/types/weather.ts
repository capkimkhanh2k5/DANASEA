export interface WeatherData {
  sourceFetchedAt?: string;
  time?: string;
  temperature: number;
  precipitation?: number;
  windSpeed: number;
  windGust?: number;
  windDirection?: number;
  visibility?: number;
  cloudCover?: number;
  weatherCode?: number;
  precipitationProbability?: number;
  uvIndex?: number;
  relativeHumidity?: number;
  dewPoint?: number;
  surfacePressure?: number;
}

export interface MarineData {
  sourceFetchedAt?: string;
  time?: string;
  waveHeight: number;
  waveDirection?: number;
  wavePeriod?: number;
  swellHeight?: number;
  swellDirection?: number;
  swellPeriod?: number;
  oceanCurrentVelocity?: number;
  oceanCurrentDirection?: number;
  seaLevelHeight?: number;
  seaSurfaceTemperature?: number;
}

export interface WeatherInfoDto {
  latitude: number;
  longitude: number;
  weather: WeatherData;
  marine?: MarineData;
  fetchedAt?: string;
  source?: string;
  stale?: boolean;
  dataCoverage?: string;
  estimatedMarine?: boolean;
}

export type MarineSafetyLevel = 'GREEN' | 'YELLOW' | 'RED';

export interface MarineSafetySummary {
  level: MarineSafetyLevel;
  statusLabel: string;
  statusLabelEn: string;
}

export interface AdvanceBookingSafetyResponse {
  fetchedAt?: string;
  source?: string;
  stale?: boolean;
  safe?: boolean;
  isSafe?: boolean;
  alertLevel: 'GREEN' | 'YELLOW' | 'RED' | string;
  safetyStatus?: string;
  provisional?: boolean;
  isProvisional?: boolean;
  marineCutoffExceeded?: boolean;
  slotId?: string | null;
  serviceId?: string | null;
  categorySlug?: string | null;
  categoryName?: string | null;
  bookingDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  daysInAdvance?: number;
  daysAhead?: number;
  peakWaveHeightM?: number | null;
  peakWindSpeedKmh?: number | null;
  peakWindGustKmh?: number | null;
  peakOceanCurrentMs?: number | null;
  minVisibilityM?: number | null;
  severeWeatherCode?: number | null;
  totalPrecipitationMm?: number | null;
  warningMessage?: string | null;
  summaryMessage?: string | null;
  advisoryDetails?: string[] | null;
  details?: string[] | null;
  advisoryNotes?: string[] | null;
  dataCoverage?: string | null;
  dataCoverageNote?: string | null;
  estimatedMarine?: boolean;
  confidenceLevel?: string | null;
}
