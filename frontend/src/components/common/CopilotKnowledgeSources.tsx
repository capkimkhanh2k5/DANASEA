import { Link } from 'react-router-dom';
import { useLanguageStore } from '../../store/useLanguageStore';

export const knowledgeSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface CopilotKnowledgePill {
  href: string;
  label: string;
  title: string;
  locale: 'vi' | 'en';
  version: string;
}

export function extractCopilotKnowledgeSources(
  data: unknown,
  role: 'vendor' | 'admin',
): CopilotKnowledgePill[] {
  if (!data || typeof data !== 'object' || !('results' in data) || !Array.isArray(data.results)) {
    return [];
  }

  const sources = new Map<string, CopilotKnowledgePill>();
  for (const item of data.results) {
    if (!item || typeof item !== 'object') continue;
    const { docId, sectionId, canonicalUrl, sectionTitle, locale, version } = item as Record<string, unknown>;
    if (
      typeof docId !== 'string' ||
      !knowledgeSlug.test(docId) ||
      typeof sectionId !== 'string' ||
      !knowledgeSlug.test(sectionId) ||
      (locale !== 'vi' && locale !== 'en') ||
      typeof sectionTitle !== 'string' ||
      typeof version !== 'string'
    ) {
      continue;
    }
    const publicPolicy =
      typeof canonicalUrl === 'string' &&
      /^\/policy\/[a-z0-9-]+#[a-z0-9-]+$/.test(canonicalUrl) &&
      canonicalUrl.endsWith(`#${sectionId}`);
    const href = publicPolicy ? canonicalUrl : `/${role}/knowledge/${docId}?locale=${locale}#${sectionId}`;
    const label = `${publicPolicy ? 'Policy' : 'SOP'} · ${sectionTitle}`;
    if (!sources.has(href)) {
      sources.set(href, { href, label, title: sectionTitle, locale, version });
    }
  }
  return Array.from(sources.values());
}

export function CopilotKnowledgeSources({
  data, role,
}: {
  data: unknown;
  role: 'vendor' | 'admin';
}) {
  const { language } = useLanguageStore();
  const sources = extractCopilotKnowledgeSources(data, role);
  if (!sources.length) return null;

  return (
    <section className="mt-2 border-t border-slate-200/80 pt-1.5 text-[11px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium text-slate-500">
          {language === 'vi' ? 'Nguồn:' : 'Source:'}
        </span>
        {sources.map((source) => (
          <Link
            key={source.href}
            to={source.href}
            title={`${source.title} · ${source.locale.toUpperCase()} · v${source.version}`}
            className="inline-block max-w-[260px] truncate align-middle rounded-full bg-sky-50 hover:bg-sky-100 border border-sky-200 px-2 py-0.5 text-[11px] font-medium text-sky-800 transition-colors"
          >
            {source.label}
          </Link>
        ))}
      </div>
    </section>
  );
}
