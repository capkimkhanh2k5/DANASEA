import { useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { knowledgeSlug, scrollToKnowledgeAnchor } from '../../utils/knowledgeSources';
import { apiClient } from '../../services/apiClient';
import { useAuthStore } from '../../store/useAuthStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import { MarkdownText } from '../../components/common/MarkdownText';
import { NotFoundPage } from './NotFoundPage';

interface KnowledgeDocument {
  title: string;
  locale: 'vi' | 'en';
  version: string;
  sections: { sectionId: string; sectionTitle: string; content: string }[];
}

export function KnowledgeDocumentPage({ role }: { role: 'vendor' | 'admin' }) {
  const { docId, slug } = useParams();
  const { search, hash } = useLocation();
  const { language } = useLanguageStore();
  const user = useAuthStore((state) => state.user);
  const requestedLocale = new URLSearchParams(search).get('locale');
  const locale = requestedLocale === 'en' || requestedLocale === 'vi' ? requestedLocale : language;
  const id = docId || (slug ? `${role}-${slug}` : '');
  const allowed = user?.role === role.toUpperCase() && knowledgeSlug.test(id);
  const key = `${user?.id}:${id}:${locale}`;
  const [reloadTick, setReloadTick] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    doc: KnowledgeDocument | null;
    errorKind?: 'not_found' | 'network';
  }>();

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    apiClient.get<KnowledgeDocument>(`/ai/knowledge/${id}`, {
      params: { locale },
      signal: controller.signal,
    }).then(({ data }) => {
      if (!controller.signal.aborted) setResult({ key, doc: data });
    }).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      const status = (err as { response?: { status?: number } })?.response?.status;
      setResult({ key, doc: null, errorKind: status === 404 ? 'not_found' : 'network' });
    });
    return () => controller.abort();
  }, [allowed, id, key, locale, reloadTick]);

  const currentDoc = result?.key === key ? result.doc : null;
  useEffect(() => {
    if (!currentDoc || !hash) return;
    if (!scrollToKnowledgeAnchor(hash)) {
      const rafId = window.requestAnimationFrame(() => {
        scrollToKnowledgeAnchor(hash);
      });
      return () => window.cancelAnimationFrame(rafId);
    }
  }, [currentDoc, hash]);

  const unavailable = language === 'vi' ? 'Tài liệu không khả dụng.' : 'Document unavailable.';
  if (!allowed) return <p role="status" className="p-6">{unavailable}</p>;
  if (result?.key !== key) {
    return <p role="status" className="p-6">{language === 'vi' ? 'Đang tải tài liệu…' : 'Loading document…'}</p>;
  }
  const { doc, errorKind } = result;
  if (!doc) {
    if (errorKind === 'not_found') {
      return <NotFoundPage portal={role} resource="document" />;
    }
    if (errorKind === 'network') {
      return (
        <div role="alert" className="p-6 space-y-3 text-sm text-slate-700">
          <p>
            {language === 'vi'
              ? 'Không thể kết nối để tải tài liệu. Vui lòng thử lại.'
              : 'Unable to load document due to a network error. Please try again.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setResult(undefined);
              setReloadTick((t) => t + 1);
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
          >
            {language === 'vi' ? 'Thử lại' : 'Retry'}
          </button>
        </div>
      );
    }
    return <p role="status" className="p-6">{unavailable}</p>;
  }
  return (
    <article className="mx-auto max-w-3xl space-y-6 p-6 text-slate-900" lang={doc.locale}>
      <header>
        <h1 className="text-2xl font-bold">{doc.title}</h1>
        <p className="mt-2 text-sm text-slate-600">{doc.locale.toUpperCase()} · v{doc.version}</p>
      </header>
      {doc.sections.map((section) => (
        <section key={section.sectionId} id={section.sectionId} className="scroll-mt-24 space-y-2">
          <h2 className="text-lg font-semibold">{section.sectionTitle}</h2>
          <div className="text-sm leading-relaxed">
            <MarkdownText content={section.content} />
          </div>
        </section>
      ))}
    </article>
  );
}
