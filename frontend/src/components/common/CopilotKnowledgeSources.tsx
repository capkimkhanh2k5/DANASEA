import { Link } from 'react-router-dom';
import { useLanguageStore } from '../../store/useLanguageStore';

export const knowledgeSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function CopilotKnowledgeSources({
  data, role,
}: {
  data: unknown;
  role: 'vendor' | 'admin';
}) {
  const { language } = useLanguageStore();
  if (!data || typeof data !== "object" || !("results" in data) || !Array.isArray(data.results)) return null;

  const sources = new Map<string, { title: string; locale: string; version: string }>();
  for (const item of data.results) {
    if (!item || typeof item !== 'object') continue;
    const { docId, sectionId, canonicalUrl, sectionTitle, locale, version } = item as Record<string, unknown>;
    if (typeof docId !== 'string' || !knowledgeSlug.test(docId)
      || typeof sectionId !== 'string' || !knowledgeSlug.test(sectionId)
      || (locale !== 'vi' && locale !== 'en')
      || typeof sectionTitle !== 'string' || typeof version !== 'string') continue;
    const publicPolicy = typeof canonicalUrl === 'string'
      && /^\/policy\/[a-z0-9-]+#[a-z0-9-]+$/.test(canonicalUrl)
      && canonicalUrl.endsWith(`#${sectionId}`);
    const href = publicPolicy ? canonicalUrl : `/${role}/knowledge/${docId}?locale=${locale}#${sectionId}`;
    sources.set(href, { title: sectionTitle, locale, version });
  }
  if (!sources.size) return null;

  return (
    <section className="mt-2 text-xs">
      <p className="font-medium">{language === 'vi' ? 'Nguồn tham khảo' : 'Sources'}</p>
      <ul className="mt-1 space-y-1">
        {Array.from(sources, ([href, source]) => (
          <li key={href}>
            <Link className="text-sky-700 underline" to={href}>{source.title}</Link>
            <span className="ml-1 text-slate-600">{source.locale.toUpperCase()} · v{source.version}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
