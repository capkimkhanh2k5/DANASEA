import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  XCircle,
  ChevronDown,
  Compass,
  Clock,
  Star,
  ChevronRight,
} from 'lucide-react';
import {
  aiService,
  type AssistantAction,
  type AssistantCard,
  type BookingConfirmOutcome,
} from '../../services/aiService';
import {
  extractCustomerKnowledgeGroups,
  prepareRegularDisplayCards,
} from './assistantCardSummary';
import { useAiModalStore } from '../../store/useAiModalStore';
import {
  checkoutPathForHold,
  formatCountdown,
  holdDeadlineMillis,
  holdSecondsRemaining,
  resolveBookingHoldPhase,
  shortBookingCode,
} from './bookingHold';

interface AssistantCardListProps {
  cards?: AssistantCard[];
  conversationId?: string;
  language: 'vi' | 'en';
  onQuickPrompt?: (prompt: string) => void;
}

interface CardOutcomeState {
  busy: boolean;
  bookingOutcome?: BookingConfirmOutcome;
  proposalStatus?: 'ACCEPTED' | 'REJECTED';
  errorMessage?: string;
}

const formatVnd = (amount: number | undefined, language: 'vi' | 'en') =>
  typeof amount === 'number' && Number.isFinite(amount)
    ? new Intl.NumberFormat(language === 'vi' ? 'vi-VN' : 'en', {
        style: 'currency',
        currency: 'VND',
      }).format(amount)
    : undefined;

const extractApiError = (err: unknown, language: 'vi' | 'en') => {
  const e = err as { response?: { status?: number; data?: { message?: string; code?: string } } };
  if (e.response?.status === 409) {
    return language === 'en'
      ? 'Version conflict — please reload the latest itinerary before trying again.'
      : 'Xung đột phiên bản — vui lòng tải lại lịch trình mới nhất trước khi thử lại.';
  }
  return (
    e.response?.data?.message ||
    (language === 'en' ? 'Action failed. Please try again.' : 'Thao tác chưa hoàn tất. Vui lòng thử lại.')
  );
};

const ServiceThumbnail: React.FC<{ src?: string; alt: string; size?: 'sm' | 'md' }> = ({
  src,
  alt,
  size = 'md',
}) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src && failedSrc !== src);
  const sizeClass = size === 'sm' ? 'w-11 h-11' : 'w-14 h-14';
  const iconClass = size === 'sm' ? 'w-4 h-4 text-[#00646f]/70' : 'w-5 h-5 text-[#00646f]/70';

  return (
    <div
      className={`${sizeClass} rounded-lg overflow-hidden shrink-0 border border-slate-200/70 bg-[#eff4f5] flex items-center justify-center`}
    >
      {showImage ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          className="w-full h-full object-cover"
          onError={() => setFailedSrc(src ?? null)}
        />
      ) : (
        <Compass className={iconClass} />
      )}
    </div>
  );
};

const BookingHoldResult: React.FC<{
  outcome: BookingConfirmOutcome;
  language: 'vi' | 'en';
}> = ({ outcome, language }) => {
  const isEn = language === 'en';
  const deadline = holdDeadlineMillis(outcome);
  const [now, setNow] = useState(Date.now);
  const phase = resolveBookingHoldPhase(outcome, now);
  const remaining = holdSecondsRemaining(deadline, now);
  const checkoutPath = checkoutPathForHold(outcome.bookingId);
  const total = formatVnd(outcome.totalAmount, language);

  useEffect(() => {
    if (phase !== 'active' || deadline === undefined || deadline <= Date.now()) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [phase, deadline]);

  const containerClass =
    phase === 'expired'
      ? 'bg-slate-50 border-slate-200 text-slate-800'
      : 'bg-emerald-50 border-emerald-200 text-emerald-900';

  return (
    <div className={`p-2.5 rounded-lg border space-y-1.5 text-[11px] ${containerClass}`}>
      <div className="flex items-center gap-1.5 font-semibold">
        {phase === 'expired' ? (
          <XCircle className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        ) : (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
        )}
        <span>
          {phase === 'paid'
            ? isEn ? 'Payment completed' : 'Đã hoàn tất thanh toán'
            : phase === 'expired'
            ? isEn ? 'Booking hold expired' : 'Lượt giữ chỗ đã hết hạn'
            : isEn ? 'Spots held — payment pending' : 'Đã giữ chỗ tạm thời — chờ thanh toán'}
        </span>
      </div>
      {phase === 'active' && outcome.message && <p>{outcome.message}</p>}
      <dl className="space-y-0.5">
        {outcome.bookingId && (
          <div className="flex justify-between gap-2">
            <dt>{isEn ? 'Hold code' : 'Mã giữ chỗ'}</dt>
            <dd className="font-mono font-medium">{shortBookingCode(outcome.bookingId)}</dd>
          </div>
        )}
        {total && (
          <div className="flex justify-between gap-2">
            <dt>{phase === 'paid' ? (isEn ? 'Paid' : 'Đã thanh toán') : (isEn ? 'Amount due' : 'Cần thanh toán')}</dt>
            <dd className="font-medium">{total}</dd>
          </div>
        )}
        {phase === 'active' && remaining !== undefined && (
          <div className="flex justify-between gap-2">
            <dt>{isEn ? 'Time left' : 'Thời gian còn lại'}</dt>
            <dd className="font-mono font-bold tabular-nums">{formatCountdown(remaining)}</dd>
          </div>
        )}
      </dl>
      {phase === 'paid' ? (
        <Link
          to="/profile/orders"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-[11px]"
        >
          <span>{isEn ? 'View order & QR ticket →' : 'Xem đơn hàng & vé QR →'}</span>
        </Link>
      ) : phase === 'expired' ? (
        <p>
          {isEn
            ? 'The held spots were released. Ask the assistant to create a new confirmation card.'
            : 'Chỗ giữ đã được nhả. Hãy nhờ trợ lý tạo lại thẻ xác nhận mới.'}
        </p>
      ) : (
        checkoutPath && (
          <Link
            to={checkoutPath}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00646f] hover:bg-[#087f8c] text-white font-semibold text-[11px] transition-colors"
          >
            <span>{isEn ? 'Proceed to payment →' : 'Tiến hành thanh toán →'}</span>
          </Link>
        )
      )}
    </div>
  );
};

export const AssistantCardList: React.FC<AssistantCardListProps> = ({
  cards,
  conversationId,
  language,
  onQuickPrompt,
}) => {
  const [outcomes, setOutcomes] = useState<Record<string, CardOutcomeState>>({});
  const [sourcesExpanded, setSourcesExpanded] = useState(false);
  const cardOutcomes = useAiModalStore((s) => s.cardOutcomes);
  const setCardOutcome = useAiModalStore((s) => s.setCardOutcome);
  const isEn = language === 'en';

  if (!cards?.length) return null;

  const updateOutcome = (cardKey: string, patch: Partial<CardOutcomeState>) => {
    setOutcomes((prev) => ({
      ...prev,
      [cardKey]: { ...(prev[cardKey] || { busy: false }), ...patch },
    }));
  };

  const handleConfirmBooking = async (cardKey: string, targetCardId: string) => {
    if (!conversationId || outcomes[cardKey]?.busy) return;
    updateOutcome(cardKey, { busy: true, errorMessage: undefined });
    try {
      const outcome = await aiService.confirmBooking(conversationId, targetCardId);
      setCardOutcome(cardKey, outcome);
      updateOutcome(cardKey, { busy: false, bookingOutcome: outcome });
    } catch (err) {
      updateOutcome(cardKey, { busy: false, errorMessage: extractApiError(err, language) });
    }
  };

  const handleProposalAction = async (cardKey: string, action: AssistantAction) => {
    if (outcomes[cardKey]?.busy) return;
    const match = action.path.match(/\/api\/ai\/itineraries\/([^/]+)\/proposals\/([^/]+)\/(accept|reject)/);
    if (!match) return;
    const [, itineraryId, proposalId, verb] = match;
    const expectedVersion = Number(action.parameters?.expectedVersion ?? 0);
    updateOutcome(cardKey, { busy: true, errorMessage: undefined });
    try {
      if (verb === 'accept') {
        await aiService.acceptProposal(itineraryId, proposalId, expectedVersion);
        updateOutcome(cardKey, { busy: false, proposalStatus: 'ACCEPTED' });
      } else {
        await aiService.rejectProposal(itineraryId, proposalId, expectedVersion);
        updateOutcome(cardKey, { busy: false, proposalStatus: 'REJECTED' });
      }
    } catch (err) {
      updateOutcome(cardKey, { busy: false, errorMessage: extractApiError(err, language) });
    }
  };

  const displayCards = prepareRegularDisplayCards(cards, language);
  const knowledgeGroups = extractCustomerKnowledgeGroups(cards, language);

  return (
    <>
      {displayCards.map(({ card, bookingView, summary, serviceCards }) => {
        const confirmAction = card.actions?.find((a) => a.type === 'CONFIRM_BOOKING');
        const targetCardId = String(confirmAction?.parameters?.cardId || card.facts?.cardId || '');
        const outcomeKey = targetCardId || card.id;
        const state = outcomes[outcomeKey] ?? outcomes[card.id];
        const acceptAction = card.actions?.find((a) => a.type === 'ACCEPT_PROPOSAL');
        const rejectAction = card.actions?.find((a) => a.type === 'REJECT_PROPOSAL');
        const itineraryItems =
          card.type === 'ITINERARY_LIST' && Array.isArray(card.facts?.itineraries)
            ? (card.facts.itineraries as Array<{ index?: number; id?: string }>)
            : [];
        const orderItems =
          card.type === 'ORDER_LIST' && Array.isArray(card.facts?.orders)
            ? (card.facts.orders as Array<{ index?: number; id?: string; orderCode?: string }>)
            : [];

        if (!bookingView && !summary && serviceCards.length === 0 && !confirmAction && !acceptAction && !rejectAction) return null;

        const outcome = state?.bookingOutcome ?? cardOutcomes[outcomeKey] ?? card.confirmationOutcome;
        const replacedCardId = outcome?.status === 'alternative_needed' ? outcome.newCard?.id : undefined;
        const replacedItems = outcome?.newCard?.items;

        return (
          <section key={card.id} className="mt-2.5 border-t border-slate-200 pt-2.5 space-y-2 text-xs">
            {bookingView ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-semibold text-slate-900">{bookingView.title}</p>
                  {bookingView.itemCount > 1 && (
                    <span className="inline-flex items-center rounded-full bg-[#eff4f5] border border-[#00646f]/20 px-2 py-0.5 text-[10.5px] font-semibold text-[#00646f] tabular-nums">
                      {isEn ? `${bookingView.itemCount} services` : `${bookingView.itemCount} dịch vụ`}
                    </span>
                  )}
                </div>

                <div className="space-y-2">
                  {bookingView.items.map((item) => {
                    const weatherColor =
                      item.weatherTone === 'red'
                        ? 'text-rose-700'
                        : item.weatherTone === 'yellow'
                        ? 'text-amber-700'
                        : item.weatherTone === 'green'
                        ? 'text-emerald-700'
                        : 'text-slate-700';

                    const headerContent = (
                      <>
                        <ServiceThumbnail src={item.imageUrl} alt={item.serviceName} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="text-[12.5px] font-semibold text-[#171d1e] group-hover:text-[#00646f] leading-snug line-clamp-2 transition-colors">
                            {bookingView.itemCount > 1 && (
                              <span className="text-[#00646f] mr-1">#{item.index}</span>
                            )}
                            {item.serviceName}
                          </p>
                          {(item.ratingText || item.durationText || item.optionName) && (
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#3e494a] tabular-nums">
                              {item.ratingText && (
                                <span className="inline-flex items-center gap-1">
                                  <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />
                                  <span>{item.ratingText}</span>
                                </span>
                              )}
                              {item.durationText && (
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                                  <span>{item.durationText}</span>
                                </span>
                              )}
                              {item.optionName && (
                                <span className="text-slate-500 truncate">{item.optionName}</span>
                              )}
                            </div>
                          )}
                        </div>
                        {item.href && (
                          <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#00646f] group-hover:translate-x-0.5 transition-all shrink-0" />
                        )}
                      </>
                    );

                    return (
                      <div
                        key={item.key}
                        className="rounded-xl border border-slate-200/85 bg-white p-2.5 space-y-2 shadow-[0_1px_2px_rgba(0,40,46,0.03)]"
                      >
                        {item.href ? (
                          <Link to={item.href} className="group flex items-center gap-2.5 no-underline">
                            {headerContent}
                          </Link>
                        ) : (
                          <div className="flex items-center gap-2.5">{headerContent}</div>
                        )}

                        <dl className="space-y-1 pt-2 border-t border-slate-100 text-[12px]">
                          {item.departureText && (
                            <div className="flex items-baseline justify-between gap-2">
                              <dt className="text-slate-600">{isEn ? 'Departure' : 'Khởi hành'}</dt>
                              <dd className="font-medium text-slate-900 text-right tabular-nums">
                                {item.departureText}
                              </dd>
                            </div>
                          )}
                          {(item.groupingText || item.participantsText) && (
                            <div className="flex items-baseline justify-between gap-2">
                              <dt className="text-slate-600">
                                {item.groupingText
                                  ? isEn
                                    ? 'Guests per package'
                                    : 'Số khách từng gói'
                                  : isEn
                                  ? 'Guests'
                                  : 'Số khách'}
                              </dt>
                              <dd className="font-medium text-slate-900 text-right tabular-nums">
                                {item.groupingText ?? item.participantsText}
                              </dd>
                            </div>
                          )}
                          {item.weatherLabel && (
                            <div className="flex items-baseline justify-between gap-2">
                              <dt className="text-slate-600">{isEn ? 'Marine weather' : 'Thời tiết biển'}</dt>
                              <dd className={`font-medium text-right ${weatherColor}`}>{item.weatherLabel}</dd>
                            </div>
                          )}
                          {item.partyTotalText && (
                            <div className="flex items-baseline justify-between gap-2">
                              <dt className="text-slate-600">
                                {bookingView.itemCount === 1
                                  ? isEn
                                    ? 'Group total'
                                    : 'Tổng cả nhóm'
                                  : isEn
                                  ? 'Subtotal'
                                  : 'Tạm tính'}
                              </dt>
                              <dd className="font-semibold text-[#00646f] text-right tabular-nums">
                                {item.partyTotalText}
                              </dd>
                            </div>
                          )}
                        </dl>
                      </div>
                    );
                  })}
                </div>

                {bookingView.itemCount > 1 && bookingView.grandTotalText && (
                  <div className="pt-1.5 border-t border-slate-200/80 flex items-baseline justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-slate-700">
                      {isEn ? 'Order total' : 'Tổng cả đơn'}
                    </span>
                    <span className="text-[13.5px] font-bold text-[#00646f] tabular-nums">
                      {bookingView.grandTotalText}
                    </span>
                  </div>
                )}

                {bookingView.note ? (
                  <p className="text-[11px] text-slate-500 leading-relaxed">{bookingView.note}</p>
                ) : null}
              </div>
            ) : serviceCards.length > 0 ? (
              <>
                <p className="text-[11px] font-semibold text-[#3e494a]">
                  {summary?.title || (isEn ? 'Services' : 'Dịch vụ')}
                </p>
                <div className="space-y-2">
                  {serviceCards.map((item) => {
                    const cardContent = (
                      <>
                        <ServiceThumbnail src={item.imageUrl} alt={item.name} />
                        <div className="min-w-0 flex-1">
                          <p className="text-[12.5px] font-semibold text-[#171d1e] group-hover:text-[#00646f] leading-snug line-clamp-2 transition-colors">
                            {item.name}
                          </p>
                          {item.priceText && (
                            <div className="mt-1 flex items-baseline gap-1">
                              <span className="text-[12px] font-bold text-[#00646f] tabular-nums">
                                {item.priceText}
                              </span>
                              {item.priceSuffix && (
                                <span className="text-[10.5px] text-[#3e494a]">{item.priceSuffix}</span>
                              )}
                            </div>
                          )}
                          {(item.ratingText || item.durationText) && (
                            <div className="mt-0.5 flex items-center gap-2.5 text-[11px] text-[#3e494a] tabular-nums">
                              {item.ratingText && (
                                <span className="inline-flex items-center gap-1">
                                  <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />
                                  <span>{item.ratingText}</span>
                                </span>
                              )}
                              {item.durationText && (
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                                  <span>{item.durationText}</span>
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        {item.href && (
                          <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#00646f] group-hover:translate-x-0.5 transition-all shrink-0" />
                        )}
                      </>
                    );

                    const cardClasses =
                      'group flex items-center gap-2.5 p-2 rounded-xl border border-slate-200/85 bg-[#f5fafb]/80 hover:bg-white hover:border-[#00646f]/40 hover:shadow-xs transition-all no-underline';

                    return item.href ? (
                      <Link key={item.id} to={item.href} className={cardClasses}>
                        {cardContent}
                      </Link>
                    ) : (
                      <div key={item.id} className={cardClasses}>
                        {cardContent}
                      </div>
                    );
                  })}
                </div>
                {summary?.note ? <p className="text-[11px] text-slate-600">{summary.note}</p> : null}
              </>
            ) : (
              summary && (
                <>
                  <p className="font-semibold text-slate-900">{summary.title}</p>
                  <dl className="space-y-1">
                    {summary.rows.map((row, index) => (
                      <div key={index} className="flex flex-wrap items-baseline justify-between gap-2">
                        <dt className="text-slate-600">
                          {row.href ? (
                            <Link className="text-[#00646f] hover:text-[#087f8c] underline font-medium" to={row.href}>
                              {row.label}
                            </Link>
                          ) : (
                            row.label
                          )}
                        </dt>
                        {row.value ? <dd className="font-medium text-slate-900 text-right">{row.value}</dd> : null}
                      </div>
                    ))}
                  </dl>
                  {summary.note ? <p className="text-[11px] text-slate-600">{summary.note}</p> : null}
                </>
              )
            )}

            {/* U35 / U36 / U37 Interactive Booking Confirmation Flow */}
            {confirmAction &&
              conversationId &&
              (!outcome || outcome.status === 'error' || outcome.status === 'weather_unverified') && (
              <button
                type="button"
                disabled={Boolean(state?.busy)}
                onClick={() =>
                  handleConfirmBooking(outcomeKey, targetCardId)
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#00646f] hover:bg-[#087f8c] text-white font-semibold text-[12px] disabled:opacity-50 cursor-pointer transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {state?.busy
                    ? isEn
                      ? 'Checking live availability...'
                      : 'Đang kiểm tra giá & chỗ...'
                    : bookingView && bookingView.itemCount > 1
                    ? isEn
                      ? `Confirm hold (${bookingView.itemCount} services)`
                      : `Xác nhận giữ chỗ (${bookingView.itemCount} dịch vụ)`
                    : isEn
                    ? 'Confirm Booking Hold'
                    : 'Xác nhận giữ chỗ'}
                </span>
              </button>
            )}

            {outcome?.status === 'alternative_needed' && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 space-y-1.5">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>
                    {outcome.reason === 'PRICE_CHANGED'
                      ? isEn
                        ? 'Live price updated — explicit re-confirmation required'
                        : 'Giá vừa thay đổi — cần bạn xác nhận lại giá mới'
                      : isEn
                      ? 'Selected departure unavailable — replacement option available'
                      : 'Ca chọn vừa hết — đã tạo thẻ phương án thay thế'}
                  </span>
                </div>
                {outcome.message && <p className="text-[11px] text-amber-900">{outcome.message}</p>}
                {(outcome.previousTotalAmount !== undefined || outcome.newTotalAmount !== undefined) && (
                  <p className="text-[11px] font-mono">
                    {isEn ? 'Previous' : 'Giá cũ'}: {formatVnd(outcome.previousTotalAmount, language) || '—'} →{' '}
                    <strong>{isEn ? 'Updated' : 'Giá mới'}: {formatVnd(outcome.newTotalAmount, language) || '—'}</strong>
                  </p>
                )}
                {outcome.newCard?.date && outcome.slotChanged && (
                  <p className="text-[11px]">
                    {isEn ? 'New departure' : 'Ca thay thế'}: <strong>{outcome.newCard.date.replace('T', ' ')}</strong>
                  </p>
                )}
                {outcome.slotChanged && replacedItems && replacedItems.length > 0 && (
                  <ul className="text-[11px] space-y-0.5 list-disc pl-4">
                    {replacedItems.map((item, idx) => (
                      <li key={`${item.serviceId ?? idx}-${idx}`}>
                        {item.serviceName || (isEn ? `Service #${idx + 1}` : `Dịch vụ #${idx + 1}`)}:{' '}
                        <strong>{item.date ? item.date.replace('T', ' ') : '—'}</strong>
                      </li>
                    ))}
                  </ul>
                )}
                {replacedCardId && conversationId && (
                  <button
                    type="button"
                    disabled={Boolean(state?.busy)}
                    onClick={() => handleConfirmBooking(outcomeKey, replacedCardId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold text-[11px] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Confirm updated option' : 'Xác nhận phương án mới'}</span>
                  </button>
                )}
              </div>
            )}

            {outcome?.status === 'out_of_stock' && (
              <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-1.5 text-[11px]">
                <XCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{outcome.message || (isEn ? 'Sold out — no booking hold was created.' : 'Đã hết chỗ — không giữ chỗ hay overbook.')}</span>
              </div>
            )}

            {outcome?.status === 'weather_unsafe' && (
              <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-1.5 text-[11px]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{outcome.message || (isEn ? 'This departure has a RED weather alert and cannot be held.' : 'Ca này đang có cảnh báo thời tiết ĐỎ nên chưa thể giữ chỗ.')}</span>
              </div>
            )}

            {(outcome?.status === 'weather_unverified' || outcome?.status === 'refresh_required') && (
              <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-1.5 text-[11px]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                <span>
                  {outcome.message ||
                    (outcome.status === 'refresh_required'
                      ? isEn
                        ? 'Quote expired or changed — please ask the assistant to create a new confirmation card.'
                        : 'Báo giá đã thay đổi — vui lòng nhờ trợ lý tạo lại thẻ xác nhận mới.'
                      : isEn
                      ? 'Marine weather could not be verified right now. Please try again.'
                      : 'Chưa thể xác minh thời tiết biển lúc này. Vui lòng thử lại.')}
                </span>
              </div>
            )}

            {outcome?.status === 'success' && <BookingHoldResult outcome={outcome} language={language} />}

            {/* U29 / U30 / U31 Itinerary Proposal Accept / Reject */}
            {(acceptAction || rejectAction) && !state?.proposalStatus && (
              <div className="flex flex-wrap gap-2 pt-1">
                {acceptAction && (
                  <button
                    type="button"
                    disabled={Boolean(state?.busy)}
                    onClick={() => handleProposalAction(card.id, acceptAction)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-[11px] disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    <span>{isEn ? 'Accept proposal' : 'Chấp nhận đề xuất'}</span>
                  </button>
                )}
                {rejectAction && (
                  <button
                    type="button"
                    disabled={Boolean(state?.busy)}
                    onClick={() => handleProposalAction(card.id, rejectAction)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 font-semibold text-[11px] disabled:opacity-50 cursor-pointer"
                  >
                    <XCircle className="w-3 h-3" />
                    <span>{isEn ? 'Reject' : 'Từ chối'}</span>
                  </button>
                )}
              </div>
            )}

            {state?.proposalStatus && (
              <div className="p-2 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 text-[11px] font-medium">
                {state.proposalStatus === 'ACCEPTED'
                  ? isEn
                    ? 'Proposal accepted and saved to your itinerary.'
                    : 'Đã chấp nhận đề xuất và cập nhật phiên bản lịch trình mới.'
                  : isEn
                  ? 'Proposal rejected. Your original itinerary remains unchanged.'
                  : 'Đã từ chối đề xuất. Lịch trình gốc được giữ nguyên.'}
              </div>
            )}

            {/* Quick selection buttons for numbered itinerary list (#1, #2...) */}
            {onQuickPrompt && itineraryItems.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {itineraryItems.slice(0, 4).map((item, idx) => {
                  const num = item.index ?? idx + 1;
                  return (
                    <button
                      key={item.id || num}
                      type="button"
                      onClick={() =>
                        onQuickPrompt(isEn ? `Inspect itinerary #${num}` : `Xem chi tiết lịch trình số ${num}`)
                      }
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-medium text-[11px] cursor-pointer"
                    >
                      {isEn ? `Select #${num}` : `Chọn lịch trình #${num}`}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Quick selection buttons for numbered order list (#ORD-...) */}
            {onQuickPrompt && orderItems.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {orderItems.slice(0, 5).map((item, idx) => {
                  const code = item.orderCode ? `#${item.orderCode}` : `#${item.index ?? idx + 1}`;
                  return (
                    <button
                      key={item.id || code}
                      type="button"
                      onClick={() =>
                        onQuickPrompt(isEn ? `Check order ${code}` : `Kiểm tra đơn ${code}`)
                      }
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-medium text-[11px] cursor-pointer"
                    >
                      {code}
                    </button>
                  );
                })}
              </div>
            )}

            {state?.errorMessage && (
              <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md p-2">
                {state.errorMessage}
              </p>
            )}
          </section>
        );
      })}
      {knowledgeGroups.length > 0 && (
        <section className="mt-2 border-t border-slate-200/80 pt-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setSourcesExpanded((prev) => !prev)}
            aria-expanded={sourcesExpanded}
            className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 font-medium transition-colors"
          >
            <span>{language === 'vi' ? `Nguồn (${knowledgeGroups.length})` : `Sources (${knowledgeGroups.length})`}</span>
            <ChevronDown
              size={12}
              className={`transition-transform duration-150 ${sourcesExpanded ? 'rotate-180' : ''}`}
            />
          </button>
          {sourcesExpanded && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {knowledgeGroups.map((pill) => (
                <Link
                  key={pill.key}
                  to={pill.href}
                  title={pill.title}
                  className="inline-block max-w-[260px] truncate align-middle rounded-full bg-[#eff4f5] hover:bg-[#e4e9ea] border border-[#00646f]/20 px-2 py-0.5 text-[11px] font-medium text-[#00646f] transition-colors"
                >
                  {pill.label}
                </Link>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
};
