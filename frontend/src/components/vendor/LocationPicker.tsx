import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MapPin, Navigation, Loader2 } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { toast } from '../../store/useToastStore';

interface GeoapifyResult {
  formatted: string;
  street?: string;
  name?: string;
  city?: string;
  district?: string;
  suburb?: string;
  lat: number;
  lon: number;
}

interface LocationPickerProps {
  address: string;
  onAddressChange: (address: string) => void;
  locationName: string;
  onLocationNameChange: (name: string) => void;
  latitude: number | null;
  longitude: number | null;
  onCoordinatesChange: (lat: number | null, lon: number | null) => void;
}

const GEOAPIFY_API_KEY =
  (import.meta as { env?: Record<string, string> }).env?.VITE_GEOAPIFY_API_KEY || '';

// Custom SVG Pin Icon for Leaflet
const createCustomPinIcon = () =>
  L.divIcon({
    className: 'danasea-leaflet-pin',
    html: `<div style="transform: translate(-17px, -42px); cursor: pointer;">
      <svg width="34" height="42" viewBox="0 0 24 24" fill="#0284c7" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="filter: drop-shadow(0 4px 6px rgba(0,0,0,0.3));">
        <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0Z"/>
        <circle cx="12" cy="10" r="3" fill="#ffffff" stroke="none"/>
      </svg>
    </div>`,
    iconSize: [34, 42],
    iconAnchor: [17, 42],
  });

export const LocationPicker: React.FC<LocationPickerProps> = ({
  address,
  onAddressChange,
  locationName,
  onLocationNameChange,
  latitude,
  longitude,
  onCoordinatesChange,
}) => {
  const [suggestions, setSuggestions] = useState<GeoapifyResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const locationNameRef = useRef(locationName);
  useEffect(() => {
    locationNameRef.current = locationName;
  }, [locationName]);
  const [isLocating, setIsLocating] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Leaflet map refs
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markerInstanceRef = useRef<L.Marker | null>(null);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Reverse geocode via Geoapify to update address when pin is moved on map
  const reverseGeocode = useCallback(
    async (lat: number, lon: number) => {
      if (!GEOAPIFY_API_KEY) return;
      try {
        const res = await fetch(
          `https://api.geoapify.com/v1/geocode/reverse?lat=${lat}&lon=${lon}&format=json&apiKey=${GEOAPIFY_API_KEY}`
        );
        if (res.ok) {
          const data = await res.json();
          if (data.results && data.results.length > 0) {
            const first = data.results[0];
            if (first.formatted) {
              onAddressChange(first.formatted);
            }
            if (!locationNameRef.current.trim() && (first.name || first.street)) {
              onLocationNameChange(first.name || first.street);
            }
          }
        }
      } catch (err) {
        console.warn('[LocationPicker] Reverse geocode error:', err);
      }
    },
    [onAddressChange, onLocationNameChange]
  );

  // Initialize Leaflet Map
  useEffect(() => {
    if (!mapContainerRef.current) return;
    if (mapInstanceRef.current) return;

    const initialLat = latitude != null && !isNaN(latitude) ? latitude : 16.0544;
    const initialLon = longitude != null && !isNaN(longitude) ? longitude : 108.2022;
    const initialZoom = latitude != null && longitude != null ? 15 : 12;

    const map = L.map(mapContainerRef.current, {
      center: [initialLat, initialLon],
      zoom: initialZoom,
      zoomControl: true,
      scrollWheelZoom: true,
    });

    // OpenStreetMap standard tile layer
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);

    const pinIcon = createCustomPinIcon();
    const marker = L.marker([initialLat, initialLon], {
      icon: pinIcon,
      draggable: true,
    }).addTo(map);

    // Click map to reposition pin
    map.on('click', (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      marker.setLatLng([lat, lng]);
      onCoordinatesChange(lat, lng);
      reverseGeocode(lat, lng);
    });

    // Drag pin to reposition
    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      onCoordinatesChange(pos.lat, pos.lng);
      reverseGeocode(pos.lat, pos.lng);
    });

    mapInstanceRef.current = map;
    markerInstanceRef.current = marker;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      markerInstanceRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external coordinates changes into map and marker
  useEffect(() => {
    if (!mapInstanceRef.current || !markerInstanceRef.current) return;
    if (latitude == null || longitude == null || isNaN(latitude) || isNaN(longitude)) return;

    const currentPos = markerInstanceRef.current.getLatLng();
    const isDifferent =
      Math.abs(currentPos.lat - latitude) > 0.0001 ||
      Math.abs(currentPos.lng - longitude) > 0.0001;

    if (isDifferent) {
      markerInstanceRef.current.setLatLng([latitude, longitude]);
      mapInstanceRef.current.setView([latitude, longitude], 15, { animate: true });
    }
  }, [latitude, longitude]);

  // Debounced Autocomplete Search
  const searchAddress = useCallback((query: string) => {
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }

    const trimmed = query.trim();
    if (trimmed.length < 2 || !GEOAPIFY_API_KEY) {
      setSuggestions([]);
      setIsDropdownOpen(false);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const url = `https://api.geoapify.com/v1/geocode/autocomplete?text=${encodeURIComponent(
          trimmed
        )}&filter=countrycode:vn&bias=proximity:108.2435,16.0712&limit=6&format=json&apiKey=${GEOAPIFY_API_KEY}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error('Network error');
        const data = await res.json();
        const results: GeoapifyResult[] = (data.results || []).map((r: {
          formatted: string;
          street?: string;
          name?: string;
          city?: string;
          district?: string;
          suburb?: string;
          lat: number;
          lon: number;
        }) => ({
          formatted: r.formatted,
          street: r.street,
          name: r.name,
          city: r.city,
          district: r.district,
          suburb: r.suburb,
          lat: r.lat,
          lon: r.lon,
        }));
        setSuggestions(results);
        setIsDropdownOpen(results.length > 0);
      } catch (err) {
        console.warn('[LocationPicker] Autocomplete search failed:', err);
        setSuggestions([]);
      } finally {
        setIsSearching(false);
      }
    }, 300);
  }, []);

  const handleInputChange = (val: string) => {
    onAddressChange(val);
    searchAddress(val);
  };

  const handleSelectSuggestion = (item: GeoapifyResult) => {
    onAddressChange(item.formatted);
    onCoordinatesChange(item.lat, item.lon);
    if (!locationName.trim() && (item.name || item.street)) {
      onLocationNameChange(item.name || item.street || '');
    }
    setSuggestions([]);
    setIsDropdownOpen(false);

    if (mapInstanceRef.current && markerInstanceRef.current) {
      markerInstanceRef.current.setLatLng([item.lat, item.lon]);
      mapInstanceRef.current.setView([item.lat, item.lon], 16, { animate: true });
    }
  };

  // GPS Current Location
  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      toast.error('Trình duyệt của bạn không hỗ trợ định vị GPS.');
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        onCoordinatesChange(lat, lon);

        if (mapInstanceRef.current && markerInstanceRef.current) {
          markerInstanceRef.current.setLatLng([lat, lon]);
          mapInstanceRef.current.setView([lat, lon], 16, { animate: true });
        }

        reverseGeocode(lat, lon).finally(() => {
          setIsLocating(false);
        });
      },
      (err) => {
        console.warn('[LocationPicker] Geolocation error:', err);
        toast.error('Không thể lấy toạ độ vị trí hiện tại. Vui lòng cấp quyền truy cập vị trí trên trình duyệt.');
        setIsLocating(false);
      },
      { timeout: 10000, enableHighAccuracy: true }
    );
  };

  return (
    <div className="space-y-4">
      {/* 1. Main Address Input with Live Geoapify Autocomplete Dropdown */}
      <div className="relative" ref={dropdownRef}>
        <div className="flex items-center justify-between mb-1.5">
          <label className="block text-xs font-semibold text-slate-700">
            Địa chỉ đón / Tập kết chi tiết <span className="text-red-500">*</span>
          </label>
          <button
            type="button"
            onClick={handleUseCurrentLocation}
            disabled={isLocating}
            className="text-xs font-semibold text-sky-700 hover:text-sky-800 inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
          >
            {isLocating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Navigation className="w-3.5 h-3.5" />
            )}
            <span>Vị trí hiện tại (GPS)</span>
          </button>
        </div>

        <div className="relative">
          {!GEOAPIFY_API_KEY && (
            <p className="mb-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              Chưa cấu hình VITE_GEOAPIFY_API_KEY: tính năng gợi ý địa chỉ tự động tạm tắt. Bạn vẫn có thể nhập tay hoặc kéo ghim trên bản đồ.
            </p>
          )}
          <input
            type="text"
            value={address}
            onChange={(e) => handleInputChange(e.target.value)}
            onFocus={() => {
              if (suggestions.length > 0) setIsDropdownOpen(true);
            }}
            placeholder="Nhập số nhà, tên đường, bãi tắm... (Gõ để nhận gợi ý)"
            className="w-full px-3.5 py-2.5 pl-10 pr-10 border border-slate-200/90 rounded-xl text-xs sm:text-sm text-slate-900 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 focus:outline-none transition-all bg-white"
          />
          <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />

          {isSearching && (
            <div className="absolute right-3.5 top-1/2 -translate-y-1/2">
              <Loader2 className="w-4 h-4 text-sky-600 animate-spin" />
            </div>
          )}
        </div>

        {/* Suggestion Dropdown */}
        {isDropdownOpen && suggestions.length > 0 && (
          <div className="absolute left-0 right-0 top-full mt-1.5 bg-white rounded-xl shadow-lg border border-slate-200/90 z-50 overflow-hidden max-h-60 overflow-y-auto">
            <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 text-[11px] font-medium text-slate-500">
              Gợi ý địa chỉ từ bản đồ:
            </div>
            {suggestions.map((item, idx) => (
              <button
                key={`${item.formatted}-${idx}`}
                type="button"
                onClick={() => handleSelectSuggestion(item)}
                className="w-full px-3.5 py-2.5 text-left hover:bg-sky-50 transition-colors flex items-start gap-2.5 border-b border-slate-50 last:border-0 cursor-pointer"
              >
                <MapPin className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                    {item.name || item.street || item.formatted.split(',')[0]}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {item.formatted}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 2. Location Area / Brand Name */}
      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
          Tên địa điểm / Khu vực hiển thị <span className="text-red-500">*</span>
        </label>
        <input
          type="text"
          value={locationName}
          onChange={(e) => onLocationNameChange(e.target.value)}
          placeholder="Ví dụ: Bãi biển Mỹ Khê, Bến du thuyền Sơn Trà..."
          className="w-full px-3.5 py-2.5 border border-slate-200/90 rounded-xl text-xs sm:text-sm text-slate-900 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 focus:outline-none transition-all bg-white"
        />
      </div>

      {/* 3. Real Interactive Map (Direct visual pin, zero technical numbers) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="block text-xs font-semibold text-slate-700">
            Vị trí trên bản đồ
          </span>
          <span className="text-[11px] text-slate-500">
            Nhấp hoặc kéo ghim để chỉnh vị trí chính xác
          </span>
        </div>

        <div className="relative w-full h-64 sm:h-72 rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs z-0">
          <div ref={mapContainerRef} className="w-full h-full" />
        </div>
      </div>
    </div>
  );
};
