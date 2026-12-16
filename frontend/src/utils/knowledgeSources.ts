export const knowledgeSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

interface CopilotKnowledgePill {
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

export function scrollToKnowledgeAnchor(
  hash: string,
  lookupElement: (id: string) => { scrollIntoView?: (options?: ScrollIntoViewOptions) => void } | null = (id) =>
    typeof document === 'undefined' ? null : document.getElementById(id),
): boolean {
  if (!hash) return false;
  const raw = hash.replace(/^#/, '');
  if (!raw) return false;
  let targetId: string;
  try {
    targetId = decodeURIComponent(raw);
  } catch {
    targetId = raw;
  }
  const element = lookupElement(targetId);
  if (element && typeof element.scrollIntoView === 'function') {
    element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }
  return false;
}
