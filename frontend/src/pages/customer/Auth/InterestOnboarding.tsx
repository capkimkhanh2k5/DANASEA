import { useEffect, useRef, useState } from 'react';
import { Check, Compass, Loader2 } from 'lucide-react';
import { aiService, type CustomerPreferenceProfile } from '../../../services/aiService';
import { categoryService } from '../../../services/categoryService';
import type { CategoryDto } from '../../../types/category';

const MAX_INTERESTS = 20;

function selectableCategories(categories: CategoryDto[]): CategoryDto[] {
  return categories.filter((category) => category.isActive !== false).flatMap((category) => {
    const children = selectableCategories(category.children ?? []);
    return children.length ? children : [category];
  });
}

interface Props {
  userId: string;
  isEn: boolean;
  onContinue: () => void;
}

export function InterestOnboarding({ userId, isEn, onContinue }: Props) {
  const [profile, setProfile] = useState<CustomerPreferenceProfile>();
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<'load' | 'save'>();
  const [attempt, setAttempt] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  const continueRef = useRef(onContinue);

  useEffect(() => {
    continueRef.current = onContinue;
  }, [onContinue]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const current = await aiService.getPreferences();
        if (!active) return;
        if (current.ownerId !== userId) throw new Error('Account changed');
        if (!current.onboardingPending) {
          continueRef.current();
          return;
        }
        setProfile(current);
        const choices = await categoryService.getCategories();
        if (active) setCategories(selectableCategories(choices));
      } catch {
        if (active) setError('load');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [attempt, userId]);

  useEffect(() => {
    if (!loading) title.current?.focus();
  }, [loading]);

  function skip() {
    if (profile && !saving) {
      void aiService.updatePreferences({
        expectedVersion: profile.version,
        enabled: false,
        interests: [],
        exclusions: profile.exclusions,
      }).catch(() => {
        // Skipping is optional and does not depend on preference storage.
      });
    }
    onContinue();
  }

  async function confirm() {
    if (!profile || saving || !selected.length) return;
    setSaving(true);
    setError(undefined);
    try {
      await aiService.updatePreferences({
        expectedVersion: profile.version,
        enabled: true,
        interests: selected.map((id) => `category:${id}`),
        exclusions: profile.exclusions,
      });
      onContinue();
    } catch {
      // A concurrent client or a lost response may already have completed onboarding.
      const current = await aiService.getPreferences().catch(() => undefined);
      if (current?.ownerId === userId && !current.onboardingPending) {
        onContinue();
        return;
      }
      if (current?.ownerId === userId) setProfile(current);
      setError('save');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-5 py-10 sm:py-16 grid place-items-center">
      {loading ? (
        <div className="grid justify-items-center gap-4">
          <p role="status" className="flex items-center gap-3 text-slate-700">
            <Loader2 aria-hidden="true" className="size-5 animate-spin" />
            {isEn ? 'Loading your account…' : 'Đang tải thông tin tài khoản…'}
          </p>
          <button type="button" onClick={skip} className="min-h-11 rounded-xl px-4 text-sm font-medium text-slate-700 hover:bg-slate-100">
            {isEn ? 'Skip' : 'Bỏ qua'}
          </button>
        </div>
      ) : (
        <section className="w-full max-w-2xl rounded-3xl border border-slate-200 bg-white p-6 sm:p-10 shadow-sm" aria-labelledby="interest-title">
          <Compass aria-hidden="true" className="size-10 text-[#00646f]" />
          <h1 id="interest-title" ref={title} tabIndex={-1} className="mt-4 text-3xl font-semibold tracking-tight text-slate-900">
            {isEn ? 'What would you like to try?' : 'Bạn muốn thử trải nghiệm nào?'}
          </h1>
          <p className="mt-3 text-slate-600">
            {isEn
              ? 'Choose the activities you enjoy. Confirming lets DANASEA use your choices to personalize AI recommendations.'
              : 'Chọn những hoạt động bạn thích. Khi xác nhận, DANASEA sẽ dùng lựa chọn của bạn để cá nhân hóa gợi ý AI.'}
          </p>
          {categories.length > 0 && (
            <div className="mt-6 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {categories.map(({ id, name, nameEn }) => {
                const pressed = selected.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={pressed}
                    disabled={saving || (!pressed && selected.length >= MAX_INTERESTS)}
                    onClick={() => setSelected((values) => pressed ? values.filter((value) => value !== id) : [...values, id])}
                    className={`flex min-h-12 items-center justify-between gap-2 rounded-xl border px-4 py-3 text-left text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00646f] ${pressed ? 'border-[#00646f] bg-teal-50 text-[#00555f]' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}
                  >
                    {isEn ? nameEn || name : name}
                    {pressed && <Check aria-hidden="true" className="size-4 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
          {selected.length >= MAX_INTERESTS && (
            <p role="status" className="mt-2 text-sm text-slate-600">
              {isEn ? 'You can select up to 20 categories.' : 'Đã chọn tối đa 20 danh mục.'}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-5 text-sm text-rose-700">
              {error === 'load'
                ? (isEn ? 'Your interest choices could not be loaded.' : 'Chưa tải được lựa chọn sở thích.')
                : (isEn ? 'Your choice could not be saved. Please try again.' : 'Chưa lưu được lựa chọn. Vui lòng thử lại.')}
            </p>
          )}
          {!error && !categories.length && (
            <p className="mt-5 text-sm text-slate-600">{isEn ? 'No activities are available to select.' : 'Hiện chưa có hoạt động để chọn.'}</p>
          )}
          {error === 'save' && (
            <button type="button" onClick={onContinue} className="mt-2 text-sm font-medium text-teal-800 underline">
              {isEn ? 'Continue' : 'Tiếp tục'}
            </button>
          )}
          <div className="mt-7 flex flex-wrap justify-end gap-3">
            <button
              type="button"
              disabled={saving}
              onClick={skip}
              className="min-h-11 rounded-xl px-4 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              {profile ? (isEn ? 'Skip' : 'Bỏ qua') : (isEn ? 'Continue for now' : 'Tạm thời tiếp tục')}
            </button>
            {error === 'load' && (
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  setError(undefined);
                  setAttempt((value) => value + 1);
                }}
                className="min-h-11 rounded-xl border border-teal-700 px-4 font-medium text-teal-800"
              >
                {isEn ? 'Retry' : 'Thử lại'}
              </button>
            )}
            {categories.length > 0 && (
              <button
                type="button"
                disabled={!selected.length || saving}
                onClick={() => void confirm()}
                className="min-h-11 rounded-xl bg-[#00646f] px-5 font-medium text-white hover:bg-[#00555f] disabled:opacity-50"
              >
                {saving ? (isEn ? 'Saving…' : 'Đang lưu…') : (isEn ? 'Confirm interests' : 'Xác nhận sở thích')}
              </button>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
