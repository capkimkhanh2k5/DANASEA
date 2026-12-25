import { apiClient } from './apiClient';
import type {
  WeatherInfoDto,
  MarineSafetySummary,
  AdvanceBookingSafetyResponse,
} from '../types/weather';

const MAN_THAI_LAT = 16.089035780716284;
const MAN_THAI_LNG = 108.24959555394304;

// Cache memory keyed by rounded lat/lng to prevent cross-location cache collisions (5-minute TTL)
const weatherCache = new Map<string, { data: WeatherInfoDto; timestamp: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000;

export const weatherService = {
  /**
   * Fetch current live weather and marine condition at Danang Coast (Son Tra / Man Thai)
   */
  async getCurrentWeather(
    lat: number = MAN_THAI_LAT,
    lng: number = MAN_THAI_LNG,
    forceRefresh: boolean = false
  ): Promise<WeatherInfoDto> {
    const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)}`;
    const now = Date.now();
    const cached = weatherCache.get(cacheKey);
    if (!forceRefresh && cached && now - cached.timestamp < CACHE_TTL_MS) {
      if (import.meta.env.DEV) {
        console.log('[weatherService] Cache hit:', cacheKey, cached.data);
      }
      return cached.data;
    }

    if (import.meta.env.DEV) {
      console.groupCollapsed('%c[Weather API] Lấy dữ liệu thời tiết biển thời gian thực...', 'color: #00646f; font-weight: bold;');
      console.log('[Bước 1/3] GET /api/weather/current', { lat, lng });
    }

    try {
      const response = await apiClient.get<WeatherInfoDto>('/weather/current', {
        params: { lat, lng },
      });

      if (import.meta.env.DEV) {
        console.log('[Bước 2/3] Response:', response.data);
      }
      weatherCache.set(cacheKey, { data: response.data, timestamp: now });

      if (import.meta.env.DEV) {
        console.log('[Bước 3/3] Cached (TTL: 5m):', cacheKey);
        console.groupEnd();
      }
      return response.data;
    } catch (err) {
      if (import.meta.env.DEV) {
        console.groupEnd();
        console.error('[weatherService] Lỗi khi tải dữ liệu thời tiết biển:', err);
      }
      throw err;
    }
  },

  /**
   * Evaluate marine safety level matching Backend WeatherRuleEngine baseline
   */
  evaluateSafety(data: WeatherInfoDto): MarineSafetySummary {
    const wave = data.marine?.waveHeight ?? 0;
    const wind = data.weather?.windSpeed ?? 0;
    const gust = data.weather?.windGust ?? 0;
    const code = data.weather?.weatherCode ?? 0;

    // Severe thunderstorm WMO codes (95, 96, 99)
    const isFatalThunderstorm = [95, 96, 99].includes(code);

    if (isFatalThunderstorm || wave > 1.2 || wind > 28 || gust > 38) {
      return {
        level: 'RED',
        statusLabel: 'Biển động',
        statusLabelEn: 'Rough Sea',
      };
    }

    if (wave > 0.7 || wind > 18) {
      return {
        level: 'YELLOW',
        statusLabel: 'Cần lưu ý',
        statusLabelEn: 'Caution',
      };
    }

    return {
      level: 'GREEN',
      statusLabel: 'Biển êm',
      statusLabelEn: 'Calm Sea',
    };
  },

  /**
   * Check forecast marine safety for an upcoming slot or booking date
   * GET /api/weather/advance-safety-check
   */
  async checkAdvanceSafety(params: {
    slotId?: string;
    bookingDate?: string;
    startTime?: string;
    endTime?: string;
    latitude?: number;
    longitude?: number;
    categoryId?: string;
    categorySlug?: string;
  }): Promise<AdvanceBookingSafetyResponse> {
    const response = await apiClient.get<AdvanceBookingSafetyResponse>(
      '/weather/advance-safety-check',
      { params }
    );
    return response.data;
  },
};
