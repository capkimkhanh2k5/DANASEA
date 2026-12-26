import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Scale,
  Search,
  ShoppingBag,
} from 'lucide-react';
import { formatDisplayCode } from '../../../utils/displayCode';
import { getOrderStatusMeta, getOrderPaymentMeta } from '../Orders/ordersModel';
import { contextPage, contextQuery } from './contextSearch';
import { formatVND } from './copilotArtifactHelpers';
import { adminOrderService } from '../../../services/adminOrderService';
import { adminDisputeService } from '../../../services/adminDisputeService';

const contextCategories = [
  { type: 'ORDER', label: 'Đơn hàng', Icon: ShoppingBag, emptyMessage: 'Không tìm thấy đơn hàng phù hợp.' },
  { type: 'DISPUTE', label: 'Khiếu nại', Icon: Scale, emptyMessage: 'Không tìm thấy khiếu nại phù hợp.' },
] as const;

type ContextCategory = typeof contextCategories[number];
type AttachmentType = ContextCategory['type'];

export interface ContextSummary {
  type: AttachmentType;
  id: string;
  displayCode: string;
  title?: string;
  status?: string;
  amount?: number;
  subtitle?: string;
}

interface ContextOption {
  summary: ContextSummary;
  description: string;
  searchFields: (string | undefined | null)[];
}

const PAGE_SIZE = 8;

async function loadOptions(type: AttachmentType, page: number, searching: boolean, active: () => boolean) {
  if (type === 'ORDER') {
    const result = await contextPage(params => adminOrderService.getOrders(params), page, searching, active);
    const options = result.content.map((order): ContextOption => {
      const displayCode = formatDisplayCode(order.orderCode || order.id, 'ORD');
      const payment = getOrderPaymentMeta(order.paymentStatus).label;
      const amount = formatVND(order.totalAmount);
      return {
        summary: {
          type,
          id: order.id,
          displayCode,
          title: `Đơn hàng #${displayCode}`,
          status: order.status,
          amount: order.totalAmount,
          subtitle: `TT: ${payment} • ${amount}`,
        },
        description: `${getOrderStatusMeta(order.status || 'Không xác định').label} · ${payment} · ${amount}`,
        searchFields: [displayCode, order.id, order.customerId, order.status, order.paymentStatus],
      };
    });
    return { options, totalPages: result.totalPages };
  }

  const result = await contextPage(params => adminDisputeService.getDisputes(params), page, searching, active);
  const options = result.content.map((dispute): ContextOption => {
    const displayCode = formatDisplayCode(dispute.disputeCode || dispute.id, 'DISP');
    const orderCode = dispute.orderId ? formatDisplayCode(dispute.orderId, 'ORD') : '';
    const reason = dispute.reason || dispute.description || 'Hồ sơ tranh chấp';
    const status = dispute.status === 'OPEN' ? 'Đang mở'
      : dispute.status === 'UNDER_REVIEW' ? 'Đang xem xét' : 'Đã xử lý';
    return {
      summary: {
        type,
        id: dispute.id,
        displayCode,
        title: `Khiếu nại #${displayCode}`,
        status: dispute.status,
        subtitle: `Đơn #${formatDisplayCode(dispute.orderId, 'ORD')} • ${dispute.reason || 'Tranh chấp'}`,
      },
      description: [orderCode && `Đơn #${orderCode}`, status, reason].filter(Boolean).join(' · '),
      searchFields: [displayCode, dispute.id, orderCode, dispute.reason, dispute.description],
    };
  });
  return { options, totalPages: result.totalPages };
}

function ContextResults({
  category,
  currentContextId,
  onSelect,
  onBack,
}: {
  category: ContextCategory;
  currentContextId?: string | null;
  onSelect: (summary: ContextSummary) => void;
  onBack: () => void;
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ options: ContextOption[]; totalPages: number } | null>(null);
  const [error, setError] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const query = contextQuery(search);
  const searching = Boolean(query);
  const serverPage = searching ? 0 : page;
  const loading = result === null && !error;

  useEffect(() => {
    searchRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    let active = true;
    setResult(null);
    setError(false);
    loadOptions(category.type, serverPage, searching, () => active)
      .then((options) => { if (active) setResult(options); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [category.type, serverPage, searching, retry]);

  const matchingOptions = useMemo(() => {
    const options = result?.options ?? [];
    if (!query) return options;
    return options.filter(option => [...option.searchFields, option.description]
      .some(value => value?.toLowerCase().includes(query)));
  }, [result, query]);

  const totalPages = Math.max(1, searching
    ? Math.ceil(matchingOptions.length / PAGE_SIZE)
    : result?.totalPages ?? 1);
  const start = searching ? page * PAGE_SIZE : 0;
  const visibleOptions = matchingOptions.slice(start, start + PAGE_SIZE);

  function changeSearch(value: string) {
    setSearch(value);
    setPage(0);
  }

  return (
    <>
      <div className="copilot-context-picker__header">
        <button type="button" className="copilot-context-picker__icon-btn" aria-label="Quay về danh mục" onClick={onBack}>
          <ChevronLeft size={17} aria-hidden="true" />
        </button>
        <h2>{category.label}</h2>
      </div>
      <div className="copilot-context-picker__search-row">
        <Search size={15} aria-hidden="true" />
        <input
          ref={searchRef}
          type="search"
          value={search}
          onChange={(event) => changeSearch(event.target.value)}
          placeholder={category.type === 'ORDER' ? 'Nhập mã đơn hàng hoặc trạng thái' : 'Nhập mã khiếu nại, mã đơn hoặc lý do'}
          aria-label={`Tìm ${category.label.toLowerCase()}`}
        />
      </div>
      <div className="copilot-context-picker__list" aria-busy={loading}>
        {loading ? (
          <div className="copilot-context-picker__feedback" role="status">
            <Loader2 size={16} className="motion-safe:animate-spin" aria-hidden="true" />
            Đang tải…
          </div>
        ) : error ? (
          <div className="copilot-context-picker__feedback" role="alert">
            <AlertCircle size={16} aria-hidden="true" />
            Không thể tải danh sách.
            <button type="button" onClick={() => setRetry(count => count + 1)}>Thử lại</button>
          </div>
        ) : visibleOptions.length === 0 ? (
          <div className="copilot-context-picker__feedback" role="status">{category.emptyMessage}</div>
        ) : (
          <ul className="copilot-context-picker__options">
            {visibleOptions.map(({ summary, description }) => (
              <li key={summary.id}>
                <button
                  type="button"
                  className="copilot-context-picker__result"
                  onClick={() => onSelect(summary)}
                  aria-current={summary.id === currentContextId ? true : undefined}
                >
                  <span className="copilot-context-picker__result-copy">
                    <strong>#{summary.displayCode}</strong>
                    <span>{description}</span>
                  </span>
                  {summary.id === currentContextId && <Check size={16} aria-label="Đã đính kèm" />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {!loading && !error && totalPages > 1 && (
        <div className="copilot-context-picker__pagination">
          <span>Trang {page + 1} / {totalPages}</span>
          <button type="button" className="copilot-context-picker__icon-btn" aria-label="Trang trước"
            disabled={page === 0} onClick={() => setPage(page - 1)}>
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <button type="button" className="copilot-context-picker__icon-btn" aria-label="Trang sau"
            disabled={page >= totalPages - 1} onClick={() => setPage(page + 1)}>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}

interface AdminCopilotContextPickerProps {
  id: string;
  anchorRef: RefObject<HTMLButtonElement | null>;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onSelectContext: (type: AttachmentType, id: string, summary?: ContextSummary) => void;
  currentContextType?: AttachmentType;
  currentContextId?: string | null;
}

export const AdminCopilotContextPicker = ({
  id,
  anchorRef,
  triggerRef,
  onClose,
  onSelectContext,
  currentContextType,
  currentContextId,
}: AdminCopilotContextPickerProps) => {
  const [category, setCategory] = useState<ContextCategory | null>(null);
  const [position, setPosition] = useState<{ left: number; bottom: number; width: number; maxHeight: number }>();
  const panelRef = useRef<HTMLDivElement>(null);
  const categoryRef = useRef<HTMLButtonElement>(null);
  const maxWidth = category ? 380 : 232;

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const updatePosition = () => {
      const rect = anchor.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const width = Math.min(maxWidth, viewportWidth - 16);
      setPosition({
        left: Math.max(8, Math.min(rect.left, viewportWidth - width - 8)),
        bottom: window.innerHeight - rect.top + 8,
        width,
        maxHeight: Math.max(0, rect.top - 16),
      });
    };

    updatePosition();
    const observer = new ResizeObserver(updatePosition);
    observer.observe(anchor);
    if (anchor.parentElement) observer.observe(anchor.parentElement);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [anchorRef, maxWidth]);

  useEffect(() => {
    if (!category) categoryRef.current?.focus({ preventScroll: true });
  }, [category]);

  useEffect(() => {
    function dismissOnOutsidePointer(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target) || anchorRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      onClose();
    }

    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      (triggerRef.current ?? anchorRef.current)?.focus({ preventScroll: true });
      onClose();
    }

    document.addEventListener('pointerdown', dismissOnOutsidePointer, true);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOnOutsidePointer, true);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [anchorRef, triggerRef, onClose]);

  return createPortal(
    <div ref={panelRef} id={id} className="copilot-context-picker" role="dialog" aria-label="Đính kèm ngữ cảnh"
      style={position ?? { visibility: 'hidden' }}>
      {category ? (
        <ContextResults
          key={category.type}
          category={category}
          currentContextId={category.type === currentContextType ? currentContextId : null}
          onBack={() => setCategory(null)}
          onSelect={(summary) => {
            onSelectContext(summary.type, summary.id, summary);
            onClose();
          }}
        />
      ) : (
        <ul className="copilot-context-picker__categories">
          {contextCategories.map((option, index) => (
            <li key={option.type}>
              <button ref={index === 0 ? categoryRef : undefined} type="button" onClick={() => setCategory(option)}>
                <span className="copilot-context-picker__category-icon"><option.Icon size={17} aria-hidden="true" /></span>
                {option.label}
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>,
    document.body,
  );
};
