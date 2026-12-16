import { Link } from 'react-router-dom';
import { useLanguageStore } from '../../store/useLanguageStore';
import { extractCopilotKnowledgeSources } from '../../utils/knowledgeSources';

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
