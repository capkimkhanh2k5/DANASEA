import { useEffect, useState, useCallback } from 'react';
import { Plus, X, AlertCircle, RotateCcw, Check } from 'lucide-react';
import { aiService, type CustomerPreferenceProfile } from '../../services/aiService';
import { toast } from '../../store/useToastStore';

interface AiPreferencesPanelProps {
  language: 'vi' | 'en';
}

const INTEREST_PRESETS = ['lặn san hô', 'chèo sup', 'kayak', 'dù bay', 'mô tô nước', 'hoàng hôn', 'gia đình'];
const EXCLUSION_PRESETS = ['mạo hiểm cao', 'nước sâu', 'buổi trưa nắng'];

export function AiPreferencesPanel({ language }: AiPreferencesPanelProps) {
  const isEn = language === 'en';
  const [profile, setProfile] = useState<CustomerPreferenceProfile | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [interests, setInterests] = useState<string[]>([]);
  const [exclusions, setExclusions] = useState<string[]>([]);
  const [interestInput, setInterestInput] = useState('');
  const [exclusionInput, setExclusionInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPreferences = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await aiService.getPreferences();
      setProfile(data);
      setEnabled(Boolean(data.enabled));
      setInterests(data.interests || []);
      setExclusions(data.exclusions || []);
    } catch {
      setError(
        isEn
          ? 'Unable to load recommendation preferences.'
          : 'Không thể tải tùy chọn gợi ý lúc này.'
      );
    } finally {
      setLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    void loadPreferences();
  }, [loadPreferences]);

  const addTerm = (
    raw: string,
    list: string[],
    setter: (next: string[]) => void,
    clearInput: () => void
  ) => {
    const clean = raw.trim().toLowerCase();
    if (!clean) return;
    if (clean.length > 80) {
      toast.error(isEn ? 'Each tag must be under 80 characters.' : 'Mỗi thẻ tối đa 80 ký tự.');
      return;
    }
    if (list.length >= 20) {
      toast.error(isEn ? 'Maximum 20 tags allowed.' : 'Tối đa 20 thẻ.');
      return;
    }
    if (!list.includes(clean)) {
      setter([...list, clean]);
    }
    clearInput();
  };

  const handleSave = async () => {
    if (!profile) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await aiService.updatePreferences({
        expectedVersion: profile.version,
        enabled,
        interests,
        exclusions,
      });
      setProfile(updated);
      setEnabled(Boolean(updated.enabled));
      setInterests(updated.interests || []);
      setExclusions(updated.exclusions || []);
      toast.success(isEn ? 'Preferences saved.' : 'Đã lưu sở thích gợi ý.');
    } catch {
      setError(
        isEn
          ? 'Could not save preferences. Please reload and try again.'
          : 'Không thể lưu thay đổi. Vui lòng tải lại và thử lại.'
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/90 p-6 sm:p-8 space-y-5">
        <div className="h-7 w-56 rounded bg-slate-200 animate-pulse" />
        <div className="h-14 w-full rounded-xl bg-slate-100 animate-pulse" />
        <div className="h-24 w-full rounded-xl bg-slate-100 animate-pulse" />
        <div className="h-10 w-36 rounded-xl bg-slate-200 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 p-6 sm:p-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
          {isEn ? 'Recommendation Preferences' : 'Sở thích gợi ý AI'}
        </h1>
        {profile && (
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            v{profile.version}
          </span>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadPreferences()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-rose-200 font-semibold cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
            <span>{isEn ? 'Retry' : 'Tải lại'}</span>
          </button>
        </div>
      )}

      <label className="flex items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200/80 cursor-pointer">
        <span className="text-sm font-semibold text-slate-900">
          {isEn ? 'Enable personalized recommendations' : 'Bật cá nhân hóa gợi ý trải nghiệm'}
        </span>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          className="w-4 h-4 accent-sky-700 cursor-pointer"
        />
      </label>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <label className="text-sm font-semibold text-slate-900">
            {isEn ? 'Interests' : 'Hoạt động yêu thích'}
          </label>
          <span className="text-xs text-slate-500 tabular-nums">{interests.length}/20</span>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={interestInput}
            onChange={(e) => setInterestInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addTerm(interestInput, interests, setInterests, () => setInterestInput(''));
              }
            }}
            placeholder={isEn ? 'Add interest (e.g. snorkeling)...' : 'Thêm sở thích (vd: lặn san hô)...'}
            className="flex-1 h-10 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600/25 focus:border-sky-600"
          />
          <button
            type="button"
            onClick={() => addTerm(interestInput, interests, setInterests, () => setInterestInput(''))}
            className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{isEn ? 'Add' : 'Thêm'}</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {INTEREST_PRESETS.filter((p) => !interests.includes(p)).map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => addTerm(preset, interests, setInterests, () => undefined)}
              className="px-2.5 py-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs text-slate-600 cursor-pointer"
            >
              + {preset}
            </button>
          ))}
        </div>

        {interests.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {interests.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-xs font-semibold"
              >
                <span>{tag}</span>
                <button
                  type="button"
                  onClick={() => setInterests(interests.filter((t) => t !== tag))}
                  aria-label={`Remove ${tag}`}
                  className="text-sky-600 hover:text-rose-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-3 pt-2 border-t border-slate-100">
        <div className="flex items-center justify-between">
          <label className="text-sm font-semibold text-slate-900">
            {isEn ? 'Exclusions' : 'Hoạt động muốn tránh'}
          </label>
          <span className="text-xs text-slate-500 tabular-nums">{exclusions.length}/20</span>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={exclusionInput}
            onChange={(e) => setExclusionInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addTerm(exclusionInput, exclusions, setExclusions, () => setExclusionInput(''));
              }
            }}
            placeholder={isEn ? 'Add exclusion (e.g. high thrill)...' : 'Thêm mục loại trừ (vd: nước sâu)...'}
            className="flex-1 h-10 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600/25 focus:border-sky-600"
          />
          <button
            type="button"
            onClick={() => addTerm(exclusionInput, exclusions, setExclusions, () => setExclusionInput(''))}
            className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{isEn ? 'Add' : 'Thêm'}</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {EXCLUSION_PRESETS.filter((p) => !exclusions.includes(p)).map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => addTerm(preset, exclusions, setExclusions, () => undefined)}
              className="px-2.5 py-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs text-slate-600 cursor-pointer"
            >
              + {preset}
            </button>
          ))}
        </div>

        {exclusions.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {exclusions.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold"
              >
                <span>{tag}</span>
                <button
                  type="button"
                  onClick={() => setExclusions(exclusions.filter((t) => t !== tag))}
                  aria-label={`Remove ${tag}`}
                  className="text-slate-500 hover:text-rose-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="pt-3 border-t border-slate-100 flex justify-end">
        <button
          type="button"
          disabled={saving || !profile}
          onClick={() => void handleSave()}
          className="h-10 px-5 rounded-xl bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
        >
          <Check className="w-4 h-4" />
          <span>{saving ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save preferences' : 'Lưu tùy chọn')}</span>
        </button>
      </div>
    </div>
  );
}
