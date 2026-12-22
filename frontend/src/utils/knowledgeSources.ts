export const knowledgeSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

interface CopilotKnowledgePill {
  href: string;
  label: string;
  title: string;
  locale: 'vi' | 'en';
  version: string;
}

export interface CopilotKnowledgeDocumentGroup {
  key: string;
  docId: string;
  href: string;
  label: string;
  title: string;
  locale: 'vi' | 'en';
  version: string;
  sectionTitles: string[];
}

const KNOWN_SOP_PREFIX = /^(?:SOP(?:\s+(?:Admin|Vendor))?|(?:Admin|Vendor)\s+SOP|Vendor\s+guide|Cẩm\s+nang\s+Vendor)\s*·/i;

export function formatKnowledgeDocumentLabel(title: string, publicPolicy: boolean): string {
  const clean = title.trim();
  if (!clean) {
    return publicPolicy ? 'Policy' : 'SOP';
  }
  if (publicPolicy) {
    return clean.replace(/^Policy\s*·\s*/i, '').length > 0
      ? `Policy · ${clean.replace(/^Policy\s*·\s*/i, '')}`
      : 'Policy';
  }
  return KNOWN_SOP_PREFIX.test(clean) ? clean : `SOP · ${clean}`;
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

export function groupCopilotKnowledgeSources(
  data: unknown,
  role: 'vendor' | 'admin',
): CopilotKnowledgeDocumentGroup[] {
  if (!data || typeof data !== 'object' || !('results' in data) || !Array.isArray(data.results)) {
    return [];
  }

  const groups = new Map<string, CopilotKnowledgeDocumentGroup>();
  for (const item of data.results) {
    if (!item || typeof item !== 'object') continue;
    const {
      docId,
      sectionId,
      canonicalUrl,
      title,
      sectionTitle,
      locale,
      version,
    } = item as Record<string, unknown>;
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
    const docTitle = typeof title === 'string' && title.trim() ? title.trim() : sectionTitle.trim();
    const label = formatKnowledgeDocumentLabel(docTitle, publicPolicy);
    const groupKey = `${docId}:${locale}`;
    const existing = groups.get(groupKey);
    if (!existing) {
      groups.set(groupKey, {
        key: groupKey,
        docId,
        href,
        label,
        title: docTitle,
        locale,
        version,
        sectionTitles: sectionTitle.trim() ? [sectionTitle.trim()] : [],
      });
    } else if (sectionTitle.trim() && !existing.sectionTitles.includes(sectionTitle.trim())) {
      existing.sectionTitles.push(sectionTitle.trim());
    }
  }
  return Array.from(groups.values());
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
