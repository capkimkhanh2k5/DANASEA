import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { useLanguageStore } from '../../store/useLanguageStore';
import { groupCopilotKnowledgeSources } from '../../utils/knowledgeSources';

export function CopilotKnowledgeSources({
  data, role,
}: {
  data: unknown;
  role: 'vendor' | 'admin';
}) {
  const { language } = useLanguageStore();
  const [expanded, setExpanded] = useState(false);
  const sources = groupCopilotKnowledgeSources(data, role);
  if (!sources.length) return null;

  const toggleLabel = language === 'vi' ? `Nguồn (${sources.length})` : `Sources (${sources.length})`;

  return (
    <section className="mt-2 border-t border-slate-200/80 pt-1.5 text-[11px]">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-slate-800 transition-colors"
      >
        <span>{toggleLabel}</span>
        <ChevronDown
          size={12}
          className={`transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
        />
      </button>
      {expanded && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {sources.map((source) => (
            <Link
              key={source.key}
              to={source.href}
              title={`${source.title}${source.sectionTitles.length ? ` · ${source.sectionTitles.join(' | ')}` : ''} · ${source.locale.toUpperCase()} · v${source.version}`}
              className="inline-block max-w-[280px] truncate align-middle rounded-full bg-sky-50 hover:bg-sky-100 border border-sky-200 px-2 py-0.5 text-[11px] font-medium text-sky-800 transition-colors"
            >
              {source.label}
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
