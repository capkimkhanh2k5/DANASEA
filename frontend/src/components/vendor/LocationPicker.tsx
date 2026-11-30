import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MapPin, Navigation, ExternalLink, Check, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';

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

const DA_NANG_HOTSPOTS = [
  {
    name: 'Bãi biển Mỹ Khê',
    address: 'Bãi tắm Mỹ Khê, Võ Nguyên Giáp, Phước Mỹ, Sơn Trà, Đà Nẵng',
    lat: 16.0594,
    lon: 108.2435,
  },
  {
    name: 'Bán đảo Sơn Trà',
    address: 'Bán đảo Sơn Trà, Hoàng Sa, Thọ Quang, Sơn Trà, Đà Nẵng',
    lat: 16.1132,
    lon: 108.2758,
  },
  {
    name: 'Bãi Rạng',
    address: 'Bãi Rạng, Hoàng Sa, Thọ Quang, Sơn Trà, Đà Nẵng',
    lat: 16.1189,
    lon: 108.2917,
  },
  {
    name: 'Biển Non Nước',
    address: 'Bãi tắm Non Nước, Trường Sa, Hòa Hải, Ngũ Hành Sơn, Đà Nẵng',
    lat: 16.0142,
    lon: 108.2612,
  },
  {
    name: 'Bến du thuyền Sông Hàn',
    address: 'Bến du thuyền Đà Nẵng, Bạch Đằng, Thạch Thang, Hải Châu, Đà Nẵng',
    lat: 16.0718,
    lon: 108.2255,
  },
];

const GEOAPIFY_API_KEY =
  (import.meta as { env?: Record<string, string> }).env?.VITE_GEOAPIFY_API_KEY ||
  'aead48572c3b41e0be3cefd3920c8b9d';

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
  const [isLocating, setIsLocating] = useState(false);
  const [showManualCoords, setShowManualCoords] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  // Debounced Autocomplete Search
  const searchAddress = useCallback((query: string) => {
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }

    const trimmed = query.trim();
    if (trimmed.length < 2) {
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
  };

  const handleSelectHotspot = (spot: (typeof DA_NANG_HOTSPOTS)[0]) => {
    onAddressChange(spot.address);
    onLocationNameChange(spot.name);
    onCoordinatesChange(spot.lat, spot.lon);
    setSuggestions([]);
    setIsDropdownOpen(false);
  };

  // GPS Current Location
  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      alert('Trình duyệt của bạn không hỗ trợ định vị GPS.');
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        onCoordinatesChange(lat, lon);

        // Reverse geocode to get address
        try {
          const res = await fetch(
            `https://api.geoapify.com/v1/geocode/reverse?lat=${lat}&lon=${lon}&format=json&apiKey=${GEOAPIFY_API_KEY}`
          );
          if (res.ok) {
            const data = await res.json();
            if (data.results && data.results.length > 0) {
              const formatted = data.results[0].formatted;
              onAddressChange(formatted);
              if (!locationName.trim() && data.results[0].street) {
                onLocationNameChange(data.results[0].street);
              }
            }
          }
        } catch (err) {
          console.warn('[LocationPicker] Reverse geocode error:', err);
        } finally {
          setIsLocating(false);
        }
      },
      (err) => {
        console.warn('[LocationPicker] Geolocation error:', err);
        alert('Không thể lấy toạ độ vị trí hiện tại. Vui lòng cấp quyền truy cập vị trí trên trình duyệt.');
        setIsLocating(false);
      },
      { timeout: 10000, enableHighAccuracy: true }
    );
  };

  const hasCoordinates = latitude != null && longitude != null;

  return (
    <div className="space-y-4">
      {/* 1. Quick Da Nang Hotspots Selection */}
      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
          Điểm tập kết phổ biến tại Đà Nẵng
        </label>
        <div className="flex flex-wrap gap-2">
          {DA_NANG_HOTSPOTS.map((spot) => {
            const isSelected =
              latitude !== null &&
              longitude !== null &&
              Math.abs(latitude - spot.lat) < 0.001 &&
              Math.abs(longitude - spot.lon) < 0.001;

            return (
              <button
                key={spot.name}
                type="button"
                onClick={() => handleSelectHotspot(spot)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                  isSelected
                    ? 'bg-sky-700 text-white shadow-xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/60'
                }`}
              >
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span>{spot.name}</span>
                {isSelected && <Check className="w-3.5 h-3.5 ml-0.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Main Address Input with Live Geoapify Autocomplete Dropdown */}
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
          <input
            type="text"
            value={address}
            onChange={(e) => handleInputChange(e.target.value)}
            onFocus={() => {
              if (suggestions.length > 0) setIsDropdownOpen(true);
            }}
            placeholder="Nhập số nhà, tên đường, bãi tắm... (Gõ '45 ng' để nhận gợi ý)"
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
              Gợi ý địa chỉ từ bản đồ vệ tinh:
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

      {/* 3. Location Area / Brand Name */}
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

      {/* 4. GPS Pinning Status Card (Shopee Style) */}
      <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
              hasCoordinates ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'
            }`}
          >
            <MapPin className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <span>{hasCoordinates ? 'Đã định vị toạ độ GPS' : 'Chưa có toạ độ GPS'}</span>
              {hasCoordinates && (
                <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-mono font-semibold bg-emerald-100 text-emerald-800">
                  {latitude?.toFixed(4)}, {longitude?.toFixed(4)}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500">
              Toạ độ chính xác dùng cho radar thời tiết &amp; dẫn đường khách hàng
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-center">
          {hasCoordinates && (
            <a
              href={`https://www.google.com/maps?q=${latitude},${longitude}`}
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors"
            >
              <span>Xem Google Maps</span>
              <ExternalLink className="w-3 h-3 text-slate-400" />
            </a>
          )}

          <button
            type="button"
            onClick={() => setShowManualCoords(!showManualCoords)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            <span>Toạ độ số</span>
            {showManualCoords ? (
              <ChevronUp className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
          </button>
        </div>
      </div>

      {/* 5. Collapsible Manual Coordinate Adjustment */}
      {showManualCoords && (
        <div className="p-3 bg-white border border-slate-200 rounded-xl grid grid-cols-2 gap-3 animate-in fade-in duration-200">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Vĩ độ (Latitude)
            </label>
            <input
              type="number"
              step="0.000001"
              value={latitude ?? ''}
              onChange={(e) =>
                onCoordinatesChange(
                  e.target.value ? Number(e.target.value) : null,
                  longitude
                )
              }
              placeholder="16.0712"
              className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono text-slate-900 focus:outline-none focus:border-sky-500"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Kinh độ (Longitude)
            </label>
            <input
              type="number"
              step="0.000001"
              value={longitude ?? ''}
              onChange={(e) =>
                onCoordinatesChange(
                  latitude,
                  e.target.value ? Number(e.target.value) : null
                )
              }
              placeholder="108.2435"
              className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono text-slate-900 focus:outline-none focus:border-sky-500"
            />
          </div>
        </div>
      )}
    </div>
  );
};
