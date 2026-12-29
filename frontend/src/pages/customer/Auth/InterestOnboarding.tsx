import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { aiService, type CustomerInterestTopic, type CustomerPreferenceProfile } from '../../../services/aiService';
import './interestOnboarding.css';

const TOPIC_COVERS: Record<string, string> = {
  relax: '/images/hero/02-cheo-sup-binh-minh-my-khe.webp',
  active: '/images/hero/05-lop-hoc-luot-song-my-khe.webp',
  thrill: '/images/interests/coastal-thrill.webp',
  nature: '/images/hero/01-lan-ngam-san-ho-sontra.webp',
  together: '/images/scenes/brandon-mcdonald-_oU62drqdho-unsplash.webp',
  scenic: '/images/scenes/danny-rienecker-19Dam2dFVC8-unsplash.webp',
};

interface Props {
  userId: string;
  isEn: boolean;
  onContinue: () => void;
}

export function InterestOnboarding({ userId, isEn, onContinue }: Props) {
  const [profile, setProfile] = useState<CustomerPreferenceProfile>();
  const [topics, setTopics] = useState<CustomerInterestTopic[]>([]);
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
        const choices = await aiService.getInterestTopics();
        if (active) setTopics(choices);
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
        interests: selected.map((id) => `topic:${id}`),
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
    <main className="interest-onboarding">
      <div className="interest-onboarding__layout">
        <aside className="interest-onboarding__coast" aria-label={isEn ? 'Da Nang coast' : 'Bờ biển Đà Nẵng'}>
          <div className="interest-onboarding__brand">
            <img width="32" height="32" src="/images/danasea-logo-sm.webp" alt="" />
            <span>DANASEA</span>
          </div>
          <span className="interest-onboarding__place">{isEn ? 'Da Nang, Vietnam' : 'Đà Nẵng, Việt Nam'}</span>
        </aside>

        <section className="interest-onboarding__form" aria-labelledby="interest-title">
          <header className="interest-onboarding__header">
            <h1 id="interest-title" ref={title} tabIndex={-1}>
              {isEn ? 'What’s your kind of beach day?' : 'Bạn thích đi biển theo cách nào?'}
            </h1>
            <p id="interest-hint">
              {isEn
                ? 'Choose the topics you enjoy and we’ll suggest experiences that fit.'
                : 'Chọn chủ đề bạn thích để nhận gợi ý hợp gu hơn.'}
            </p>
          </header>

          {loading ? (
            <div className="interest-onboarding__topics" role="status">
              <span className="sr-only">{isEn ? 'Loading interest topics…' : 'Đang tải chủ đề sở thích…'}</span>
              {Array.from({ length: 6 }, (_, index) => (
                <div key={index} aria-hidden="true" className="interest-topic interest-topic--placeholder" />
              ))}
            </div>
          ) : topics.length > 0 && (
            <div className="interest-onboarding__topics" role="group" aria-labelledby="interest-title" aria-describedby="interest-hint">
              {topics.map(({ id, nameVi, nameEn }) => {
                const pressed = selected.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={pressed}
                    disabled={saving}
                    onClick={() => setSelected((values) => values.includes(id) ? values.filter((value) => value !== id) : [...values, id])}
                    className="interest-topic"
                  >
                    {TOPIC_COVERS[id] && <img src={TOPIC_COVERS[id]} alt="" />}
                    <span className="interest-topic__check" aria-hidden="true">
                      {pressed && <Check size={14} strokeWidth={3} />}
                    </span>
                    <span className="interest-topic__label">{isEn ? nameEn : nameVi}</span>
                  </button>
                );
              })}
            </div>
          )}

          {(error || (!loading && topics.length === 0)) && (
            <p className="interest-onboarding__notice" role="alert">
              {error === 'save'
                ? (isEn ? 'Your choices could not be saved. Please try again.' : 'Chưa lưu được sở thích. Bạn có thể thử lại.')
                : (isEn ? 'Interest topics could not be loaded. You can skip this step.' : 'Chưa tải được chủ đề. Bạn vẫn có thể bỏ qua bước này.')}
            </p>
          )}

          <footer className="interest-onboarding__footer">
            <p className="interest-onboarding__status" aria-live="polite">
              {selected.length
                ? (isEn ? `${selected.length} selected` : `Đã chọn ${selected.length} chủ đề`)
                : (isEn ? 'Choose any that fit' : 'Có thể chọn nhiều chủ đề')}
            </p>
            <div className="interest-onboarding__actions">
              <button type="button" disabled={saving} onClick={skip} className="interest-onboarding__skip">
                {isEn ? 'Skip' : 'Bỏ qua'}
              </button>
              {!loading && (error === 'load' || topics.length === 0) ? (
                <button
                  type="button"
                  className="interest-onboarding__submit"
                  onClick={() => {
                    setLoading(true);
                    setError(undefined);
                    setAttempt((value) => value + 1);
                  }}
                >
                  {isEn ? 'Retry' : 'Thử lại'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!selected.length || saving || loading}
                  onClick={() => void confirm()}
                  className="interest-onboarding__submit"
                >
                  {saving ? (isEn ? 'Saving…' : 'Đang lưu…') : (isEn ? 'Confirm interests' : 'Xác nhận sở thích')}
                </button>
              )}
            </div>
          </footer>
        </section>
      </div>
    </main>
  );
}
