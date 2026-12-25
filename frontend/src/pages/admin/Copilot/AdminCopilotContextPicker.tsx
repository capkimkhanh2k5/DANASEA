import React, { useState, useEffect, useMemo } from 'react';
import {
  ShoppingBag,
  Scale,
  Search,
  X,
  Copy,
  Check,
  ChevronRight,
  ChevronLeft,
  Loader2,
  AlertCircle,
  Pin,
  Paperclip,
  Clock,
  Layers,
} from 'lucide-react';
import { formatDisplayCode } from '../../../utils/displayCode';
import { getOrderStatusMeta, getOrderPaymentMeta } from '../Orders/ordersModel';
import { contextPage, contextQuery } from './contextSearch';
import { formatVND } from './copilotArtifactHelpers';
import { adminOrderService } from '../../../services/adminOrderService';
import { adminDisputeService } from '../../../services/adminDisputeService';
import type { AdminOrderSummaryResponse } from '../../../types/adminOrder';
import type { DisputeResponse } from '../../../types/adminDispute';

export interface ContextSummary {
  type: 'ORDER' | 'DISPUTE';
  id: string; // raw UUID
  displayCode: string; // e.g. ORD-00010040
  title?: string;
  status?: string;
  amount?: number;
  subtitle?: string;
}

interface AdminCopilotContextPickerProps {
  open: boolean;
  onClose: () => void;
  onSelectContext: (type: 'ORDER' | 'DISPUTE', id: string, summary?: ContextSummary) => void;
  currentContextType?: 'ORDER' | 'DISPUTE' | null;
  currentContextId?: string | null;
}

export const AdminCopilotContextPicker: React.FC<AdminCopilotContextPickerProps> = ({
  open,
  onClose,
  onSelectContext,
  currentContextType,
  currentContextId,
}) => {
  const [activeTab, setActiveTab] = useState<'ORDER' | 'DISPUTE'>(currentContextType || 'ORDER');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [orders, setOrders] = useState<AdminOrderSummaryResponse[]>([]);
  const [disputes, setDisputes] = useState<DisputeResponse[]>([]);
  const [page, setPage] = useState(0);
  const [serverPages, setServerPages] = useState(1);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(currentContextId);
  const query = contextQuery(searchQuery);
  const searching = Boolean(query);
  const requestPage = searching ? 0 : page;

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError('');
    async function load() {
      if (activeTab === 'ORDER') {
        const result = await contextPage(params => adminOrderService.getOrders(params), requestPage, searching, () => active);
        if (!active) return;
        setOrders(result.content);
        setServerPages(result.totalPages);
      } else {
        const result = await contextPage(params => adminDisputeService.getDisputes(params), requestPage, searching, () => active);
        if (!active) return;
        setDisputes(result.content);
        setServerPages(result.totalPages);
      }
    }
    load().catch(() => {
      if (active) setError('Không thể tải danh sách từ máy chủ.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, activeTab, requestPage, searching, retry]);

  function changeQuery(value: string) {
    setSearchQuery(value);
    setPage(0);
    setSelectedId(null);
  }

  // Copy helper
  const handleCopyCode = (code: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const formatted = code.trim().startsWith('#') ? code.trim() : `#${code.trim()}`;
    navigator.clipboard?.writeText(formatted);
    setCopiedCode(formatted);
    setTimeout(() => {
      setCopiedCode((prev) => (prev === formatted ? null : prev));
    }, 2000);
  };

  // Filtered Orders
  const matchingOrders = useMemo(() => {
    if (!query) return orders;
    const q = query;
    return orders.filter((o) => {
      const displayCode = formatDisplayCode(o.orderCode || o.id, 'ORD').toLowerCase();
      const rawId = (o.id || '').toLowerCase();
      const customerId = (o.customerId || '').toLowerCase();
      return (
        displayCode.includes(q) ||
        rawId.includes(q) ||
        customerId.includes(q) ||
        o.status?.toLowerCase().includes(q) ||
        o.paymentStatus?.toLowerCase().includes(q)
      );
    });
  }, [orders, query]);

  // Filtered Disputes
  const matchingDisputes = useMemo(() => {
    if (!query) return disputes;
    const q = query;
    return disputes.filter((d) => {
      const displayCode = formatDisplayCode(d.disputeCode || d.id, 'DISP').toLowerCase();
      const rawId = (d.id || '').toLowerCase();
      const orderCode = d.orderId ? formatDisplayCode(d.orderId, 'ORD').toLowerCase() : '';
      const reason = (d.reason || '').toLowerCase();
      const desc = (d.description || '').toLowerCase();
      return (
        displayCode.includes(q) ||
        rawId.includes(q) ||
        orderCode.includes(q) ||
        reason.includes(q) ||
        desc.includes(q)
      );
    });
  }, [disputes, query]);

  const start = searching ? page * 8 : 0;
  const filteredOrders = matchingOrders.slice(start, start + 8);
  const filteredDisputes = matchingDisputes.slice(start, start + 8);
  const totalPages = Math.max(1, searching
    ? Math.ceil((activeTab === 'ORDER' ? matchingOrders.length : matchingDisputes.length) / 8)
    : serverPages);
  const order = activeTab === 'ORDER' && filteredOrders.find(o => o.id === selectedId);
  const dispute = activeTab === 'DISPUTE' && filteredDisputes.find(d => d.id === selectedId);
  const selectedItem = !selectedId || loading || error ? null
    : order ? { type: 'ORDER' as const, order, id: order.id, displayCode: formatDisplayCode(order.orderCode || order.id, 'ORD') }
    : dispute ? { type: 'DISPUTE' as const, dispute, id: dispute.id, displayCode: formatDisplayCode(dispute.disputeCode || dispute.id, 'DISP') }
    : null;

  const handleApply = () => {
    if (!selectedItem) return;
    let summary: ContextSummary;
    if (selectedItem.type === 'ORDER' && selectedItem.order) {
      const o = selectedItem.order;
      summary = {
        type: 'ORDER',
        id: o.id,
        displayCode: selectedItem.displayCode,
        title: `Đơn hàng #${selectedItem.displayCode}`,
        status: o.status,
        amount: o.totalAmount,
        subtitle: `TT: ${getOrderPaymentMeta(o.paymentStatus).label} • ${formatVND(o.totalAmount)}`,
      };
    } else {
      const d = selectedItem.dispute;
      summary = {
        type: 'DISPUTE',
        id: d.id,
        displayCode: selectedItem.displayCode,
        title: `Khiếu nại #${selectedItem.displayCode}`,
        status: d.status,
        subtitle: `Đơn #${formatDisplayCode(d.orderId, 'ORD')} • ${d.reason || 'Tranh chấp'}`,
      };
    }

    onSelectContext(selectedItem.type, selectedItem.id, summary);
    onClose();
  };

  if (!open) return null;

  return (
    <div className="copilot-context-picker-backdrop" onClick={onClose}>
      <div
        className="copilot-context-picker"
        role="dialog"
        aria-modal="true"
        aria-labelledby="context-picker-title"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="copilot-context-picker__header">
          <div className="copilot-context-picker__title-group">
            <div className="copilot-context-picker__title-row">
              <Paperclip size={18} className="copilot-context-picker__title-icon" aria-hidden="true" />
              <h2 id="context-picker-title" className="copilot-context-picker__title">
                Ghim ngữ cảnh đối tượng
              </h2>
            </div>
            <p className="copilot-context-picker__desc">
              Chọn đơn hàng hoặc khiếu nại để DaNaBot hỗ trợ tra cứu và phân tích số liệu.
            </p>
          </div>
          <button
            type="button"
            className="copilot-context-picker__close"
            onClick={onClose}
            aria-label="Đóng cửa sổ"
          >
            <X size={17} />
          </button>
        </div>

        {/* Tabs */}
        <div className="copilot-context-picker__tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ORDER'}
            className={`copilot-context-picker__tab ${
              activeTab === 'ORDER' ? 'copilot-context-picker__tab--active' : ''
            }`}
            onClick={() => {
              setActiveTab('ORDER');
              changeQuery('');
            }}
          >
            <ShoppingBag size={14} />
            <span>Đơn hàng (Order)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'DISPUTE'}
            className={`copilot-context-picker__tab ${
              activeTab === 'DISPUTE' ? 'copilot-context-picker__tab--active' : ''
            }`}
            onClick={() => {
              setActiveTab('DISPUTE');
              changeQuery('');
            }}
          >
            <Scale size={14} />
            <span>Khiếu nại (Dispute)</span>
          </button>
        </div>

        {/* Search Input */}
        <div className="copilot-context-picker__search-row">
          <div className="copilot-context-picker__search-box">
            <Search size={14} className="copilot-context-picker__search-icon" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => changeQuery(e.target.value)}
              placeholder={
                activeTab === 'ORDER'
                  ? 'Tìm theo mã (#ORD-...), trạng thái...'
                  : 'Tìm theo mã (#DISP-...), lý do...'
              }
              className="copilot-context-picker__search-input"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => changeQuery('')}
                className="copilot-context-picker__search-clear"
                title="Xóa tìm kiếm"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Results List */}
        <div className="copilot-context-picker__list-container">
          {activeTab === 'ORDER' ? (
            loading ? (
              <div className="copilot-context-picker__feedback">
                <Loader2 size={18} className="copilot-context-picker__spin" />
                <span>Đang tải danh sách đơn hàng...</span>
              </div>
            ) : error ? (
              <div className="copilot-context-picker__feedback copilot-context-picker__feedback--error">
                <AlertCircle size={18} />
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => setRetry(n => n + 1)}
                  className="copilot-context-picker__retry-btn"
                >
                  Thử lại
                </button>
              </div>
            ) : filteredOrders.length === 0 ? (
              <div className="copilot-context-picker__feedback copilot-context-picker__feedback--empty">
                <span>Không tìm thấy đơn hàng nào phù hợp.</span>
              </div>
            ) : (
              <div className="copilot-context-picker__grid">
                {filteredOrders.map((order) => {
                  const orderMeta = getOrderStatusMeta(order.status || 'Không xác định');
                  const paymentMeta = getOrderPaymentMeta(order.paymentStatus);
                  const dispCode = formatDisplayCode(order.orderCode || order.id, 'ORD');
                  const isSelected = selectedItem?.id === order.id && selectedItem.type === 'ORDER';
                  const isCopied = copiedCode === `#${dispCode}`;

                  return (
                    <div
                      key={order.id}
                      className={`copilot-context-item ${
                        isSelected ? 'copilot-context-item--selected' : ''
                      }`}
                      onClick={() =>
                        setSelectedId(order.id)
                      }
                    >
                      <div className="copilot-context-item__top">
                        <div className="copilot-context-item__code-pill">
                          <span>#{dispCode}</span>
                          <button
                            type="button"
                            className="copilot-context-item__copy-btn"
                            title="Sao chép mã nghiệp vụ"
                            onClick={(e) => handleCopyCode(dispCode, e)}
                          >
                            {isCopied ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                          </button>
                        </div>
                        <div className="copilot-context-item__badges">
                          <span title="Trạng thái đơn hàng" className={`copilot-context-badge admin-badge--${orderMeta.tone}`}>
                            {orderMeta.label}
                          </span>
                          <span title="Trạng thái thanh toán" className={`copilot-context-badge admin-badge--${paymentMeta.tone}`}>
                            {paymentMeta.label}
                          </span>
                        </div>
                      </div>

                      <div className="copilot-context-item__bottom">
                        <div className="copilot-context-item__amount">
                          {formatVND(order.totalAmount)}
                        </div>
                        <div className="copilot-context-item__date">
                          <Clock size={11} />
                          <span>
                            {new Date(order.createdAt).toLocaleDateString('vi-VN', {
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                            })}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            loading ? (
              <div className="copilot-context-picker__feedback">
                <Loader2 size={18} className="copilot-context-picker__spin" />
                <span>Đang tải danh sách khiếu nại...</span>
              </div>
            ) : error ? (
              <div className="copilot-context-picker__feedback copilot-context-picker__feedback--error">
                <AlertCircle size={18} />
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => setRetry(n => n + 1)}
                  className="copilot-context-picker__retry-btn"
                >
                  Thử lại
                </button>
              </div>
            ) : filteredDisputes.length === 0 ? (
              <div className="copilot-context-picker__feedback copilot-context-picker__feedback--empty">
                <span>Không tìm thấy hồ sơ khiếu nại nào phù hợp.</span>
              </div>
            ) : (
              <div className="copilot-context-picker__grid">
                {filteredDisputes.map((dispute) => {
                  const dispCode = formatDisplayCode(dispute.disputeCode || dispute.id, 'DISP');
                  const orderCode = dispute.orderId ? formatDisplayCode(dispute.orderId, 'ORD') : null;
                  const isSelected = selectedItem?.id === dispute.id && selectedItem.type === 'DISPUTE';
                  const isCopied = copiedCode === `#${dispCode}`;

                  return (
                    <div
                      key={dispute.id}
                      className={`copilot-context-item ${
                        isSelected ? 'copilot-context-item--selected' : ''
                      }`}
                      onClick={() =>
                        setSelectedId(dispute.id)
                      }
                    >
                      <div className="copilot-context-item__top">
                        <div className="copilot-context-item__code-pill">
                          <span>#{dispCode}</span>
                          <button
                            type="button"
                            className="copilot-context-item__copy-btn"
                            title="Sao chép mã nghiệp vụ"
                            onClick={(e) => handleCopyCode(dispCode, e)}
                          >
                            {isCopied ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                          </button>
                        </div>
                        <span className="copilot-context-badge copilot-context-badge--dispute">
                          {dispute.status === 'OPEN'
                            ? 'Đang mở'
                            : dispute.status === 'UNDER_REVIEW'
                            ? 'Đang xem xét'
                            : 'Đã xử lý'}
                        </span>
                      </div>

                      <div className="copilot-context-item__desc">
                        {orderCode && <span className="copilot-context-item__subref">Đơn #{orderCode}</span>}
                        <span className="copilot-context-item__reason">{dispute.reason || dispute.description || 'Hồ sơ tranh chấp'}</span>
                      </div>

                      <div className="copilot-context-item__bottom">
                        <div className="copilot-context-item__date">
                          <Clock size={11} />
                          <span>
                            {new Date(dispute.createdAt).toLocaleDateString('vi-VN', {
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                            })}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          )}
        </div>

        {/* Pagination Bar */}
        <div className="copilot-context-picker__pagination">
          <span className="copilot-context-picker__page-info">
            Trang {page + 1} / {totalPages}
          </span>
          <div className="copilot-context-picker__page-btns">
            <button
              type="button"
              disabled={loading || !!error || page === 0}
              onClick={() => {
                setSelectedId(null);
                setPage((p) => Math.max(0, p - 1));
              }}
              className="copilot-context-picker__page-btn"
            >
              <ChevronLeft size={13} />
              <span>Trước</span>
            </button>
            <button
              type="button"
              disabled={loading || !!error || page >= totalPages - 1}
              onClick={() => {
                setSelectedId(null);
                setPage((p) => p + 1);
              }}
              className="copilot-context-picker__page-btn"
            >
              <span>Sau</span>
              <ChevronRight size={13} />
            </button>
          </div>
        </div>

        {/* Selected Object Preview (Figure 3 Style) */}
        {selectedItem && (
          <div className="copilot-context-preview">
            <div className="copilot-context-preview__header">
              <div className="copilot-context-preview__label">
                <Layers size={13} />
                <span>
                  {selectedItem.type === 'ORDER' ? 'Đơn hàng đã chọn' : 'Hồ sơ khiếu nại đã chọn'}:
                </span>
                <strong className="copilot-context-preview__code">#{selectedItem.displayCode}</strong>
              </div>
              <button
                type="button"
                className="copilot-context-preview__copy-btn"
                onClick={(e) => handleCopyCode(selectedItem.displayCode, e)}
              >
                {copiedCode === `#${selectedItem.displayCode}` ? (
                  <>
                    <Check size={11} className="text-emerald-600" />
                    <span>Đã chép mã</span>
                  </>
                ) : (
                  <>
                    <Copy size={11} />
                    <span>Chép mã {selectedItem.displayCode}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Modal Footer Actions */}
        <div className="copilot-context-picker__footer">
          <button
            type="button"
            className="copilot-context-picker__cancel-btn"
            onClick={onClose}
          >
            Hủy
          </button>
          <button
            type="button"
            className="copilot-context-picker__pin-btn"
            disabled={!selectedItem}
            onClick={handleApply}
          >
            <Pin size={13} />
            <span>Ghim ngữ cảnh</span>
          </button>
        </div>
      </div>
    </div>
  );
};
