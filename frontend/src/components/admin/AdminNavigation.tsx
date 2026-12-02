import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, useLocation } from 'react-router-dom';
import { adminNavigation } from './adminRoutes';

interface AdminNavigationProps {
  isExpanded: boolean;
  onNavigate: () => void;
}

export function AdminNavigation({ isExpanded, onNavigate }: AdminNavigationProps) {
  const { search } = useLocation();
  const demo = import.meta.env.DEV && new URLSearchParams(search).get('demo') === '1';
  const [hoveredTooltip, setHoveredTooltip] = useState<{ label: string; top: number; left: number } | null>(null);

  useEffect(() => {
    if (isExpanded) {
      setHoveredTooltip(null);
    }
  }, [isExpanded]);

  const showItemTooltip = (target: HTMLElement, label: string) => {
    if (isExpanded) return;
    const rect = target.getBoundingClientRect();
    const sidebarRight = target.closest('#admin-navigation')?.getBoundingClientRect().right ?? rect.right;
    setHoveredTooltip({
      label,
      top: rect.top + rect.height / 2,
      left: Math.max(rect.right, sidebarRight) + 10,
    });
  };

  return (
    <>
      <nav
        onScroll={() => setHoveredTooltip(null)}
        className="p-3 flex flex-col gap-2.5 overflow-y-auto overflow-x-hidden flex-1"
        aria-label="Các trang quản trị"
      >
        {adminNavigation.map((group, gIdx) => (
          <div key={group.id} className="flex flex-col gap-1">
            {/* Group Title / Divider */}
            {isExpanded ? (
              <div className="pt-2 pb-1 px-3">
                <span className="text-xs font-semibold text-slate-400 select-none">
                  {group.label}
                </span>
              </div>
            ) : (
              gIdx > 0 && <div className="my-1.5 mx-2 border-t border-slate-100" />
            )}

            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={`${item.to}${demo ? '?demo=1' : ''}`}
                end={item.to === '/admin'}
                aria-label={item.label}
                onMouseEnter={(e) => showItemTooltip(e.currentTarget, item.label)}
                onMouseLeave={() => setHoveredTooltip(null)}
                onFocus={(e) => showItemTooltip(e.currentTarget, item.label)}
                onBlur={() => setHoveredTooltip(null)}
                onClick={() => {
                  setHoveredTooltip(null);
                  onNavigate();
                }}
                className={({ isActive }) =>
                  `group flex items-center h-10 rounded-xl text-sm font-medium transition-all duration-150 relative ${
                    isExpanded
                      ? 'px-3 w-full'
                      : 'w-10 justify-center mx-auto'
                  } ${
                    isActive
                      ? 'bg-[#0B5D6F] text-white shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-[#0B5D6F] hover:bg-teal-50/70'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <item.icon
                      className={`w-5 h-5 shrink-0 transition-colors ${
                        isActive ? 'text-white' : 'text-slate-500 group-hover:text-[#0B5D6F]'
                      }`}
                      strokeWidth={1.75}
                    />
                    <span
                      className={`truncate whitespace-nowrap transition-all duration-200 ${
                        isExpanded
                          ? 'opacity-100 max-w-[180px] ml-3'
                          : 'opacity-0 max-w-0 ml-0 overflow-hidden'
                      }`}
                    >
                      {item.label}
                    </span>
                  </>
                )}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      {!isExpanded && hoveredTooltip && typeof document !== 'undefined' && createPortal(
        <div
          role="tooltip"
          className="fixed z-50 pointer-events-none -translate-y-1/2 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium whitespace-nowrap shadow-lg"
          style={{ top: hoveredTooltip.top, left: hoveredTooltip.left }}
        >
          {hoveredTooltip.label}
        </div>,
        document.body
      )}
    </>
  );
}
