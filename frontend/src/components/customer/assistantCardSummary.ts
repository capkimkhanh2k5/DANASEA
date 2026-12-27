import type { AssistantCard } from '../../services/aiService';

type Row = { label: string; value: string; href?: string };

type CardSummary = {
  title: string;
  rows: Row[];
  note?: string;
};

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};

const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const string = (value: unknown) => typeof value === 'string' ? value : undefined;
const numeric = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const safeImageUrl = (raw: unknown): string | undefined => {
  const url = string(raw)?.trim();
  if (!url) return undefined;
  return /^(?:https?:\/\/|\/(?!\/))/.test(url) ? url : undefined;
};
const firstSafeImageUrl = (value: unknown) =>
  list(value).map(safeImageUrl).find((item): item is string => Boolean(item));
const safePolicyHref = (rawUrl: unknown, rawSectionId?: unknown): string | undefined => {
  const url = string(rawUrl)?.trim();
  if (!url) return undefined;
  const candidate = !url.includes('#') && string(rawSectionId)
    ? `${url}#${string(rawSectionId)}`
    : url;
  return /^\/policy\/[a-z0-9-]+(?:#[A-Za-z0-9_-]+)?$/.test(candidate) ? candidate : undefined;
};

const date = (value: unknown, language: 'vi' | 'en') => {
  const parts = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value.split('-').map(Number)
    : list(value);
  if (parts.length !== 3 || !parts.every((part) => typeof part === 'number' && Number.isInteger(part))) return undefined;
  const [year, month, day] = parts.map((part) => String(part).padStart(2, '0'));
  return language === 'vi' ? day + '/' + month + '/' + year : year + '-' + month + '-' + day;
};

const time = (value: unknown) => {
  const parts = list(value).slice(0, 2);
  if (parts.length !== 2 || !parts.every((part) => typeof part === 'number' && Number.isInteger(part))) {
    return string(value)?.slice(0, 5);
  }
  return parts.map((part) => String(part).padStart(2, '0')).join(':');
};

type WeatherTone = 'green' | 'yellow' | 'red' | 'neutral';

function formatBookingWeather(
  source: Record<string, unknown>,
  language: 'vi' | 'en',
): { label: string; tone: WeatherTone } | undefined {
  const copy = (vi: string, en: string) => (language === 'vi' ? vi : en);
  const weatherTier = string(source.weatherForecastTier);
  const weatherAssessment = object(source.weatherAssessment);
  const weatherStatus = string(weatherAssessment.status)?.toUpperCase();
  const alertLevel = string(weatherAssessment.alertLevel)?.toUpperCase();
  const isProvisionalWeather =
    weatherAssessment.provisional === true ||
    weatherTier === 'PROVISIONAL_9_TO_16_DAYS' ||
    weatherStatus === 'PROVISIONAL';

  if (weatherStatus === 'UNSAFE' || alertLevel === 'RED') {
    return { label: copy('Cảnh báo ĐỎ (không an toàn)', 'RED alert (unsafe)'), tone: 'red' };
  }
  if (weatherStatus === 'WAITING_FOR_FORECAST' || weatherTier === 'WAITING_FOR_FORECAST_BEYOND_16_DAYS') {
    return {
      label: copy(
        'Chưa có dự báo (>16 ngày — giám sát T-24h & T-2h)',
        'Forecast pending (>16 days — monitored at T-24h & T-2h)',
      ),
      tone: 'neutral',
    };
  }
  if (weatherStatus === 'CAUTION' || alertLevel === 'YELLOW') {
    return { label: copy('Vàng (cần lưu ý)', 'YELLOW (caution)'), tone: 'yellow' };
  }
  if (isProvisionalWeather) {
    return { label: copy('Xanh (dự báo tạm tính ngày 9–16)', 'GREEN (provisional days 9–16)'), tone: 'green' };
  }
  if (alertLevel === 'GREEN' || weatherStatus === 'ACCEPTABLE') {
    return { label: copy('Xanh (phù hợp)', 'GREEN (favorable)'), tone: 'green' };
  }
  if (weatherStatus === 'NOT_REQUIRED') {
    return { label: copy('Không yêu cầu đánh giá biển', 'Marine check not required'), tone: 'neutral' };
  }
  if (weatherStatus) {
    return {
      label: copy('Chưa xác minh — kiểm tra lại trước giờ đi', 'Unverified — recheck before departure'),
      tone: 'neutral',
    };
  }
  return undefined;
}

function formatItineraryLifecycle(raw: unknown, language: 'vi' | 'en'): string | undefined {
  const value = string(raw)?.trim().toUpperCase();
  if (!value) return undefined;
  const copy = (vi: string, en: string) => (language === 'vi' ? vi : en);
  const labels: Record<string, string> = {
    DRAFT: copy('Bản nháp', 'Draft'),
    ACTIVE: copy('Đang áp dụng', 'Active'),
    ACCEPTED: copy('Đã xác nhận', 'Accepted'),
    PROPOSED: copy('Đề xuất mới', 'Proposed'),
    PENDING: copy('Chờ xác nhận', 'Pending'),
    REJECTED: copy('Đã từ chối', 'Rejected'),
    STALE: copy('Cần làm mới', 'Needs refresh'),
    ARCHIVED: copy('Đã lưu trữ', 'Archived'),
    SUPERSEDED: copy('Đã thay thế', 'Superseded'),
  };
  return labels[value] ?? copy('Đang cập nhật', 'Updating');
}

function formatItineraryWeatherStatus(raw: unknown, language: 'vi' | 'en'): string | undefined {
  const value = string(raw)?.trim().toUpperCase();
  if (!value) return undefined;
  const copy = (vi: string, en: string) => (language === 'vi' ? vi : en);
  const labels: Record<string, string> = {
    ACCEPTABLE: copy('Xanh (phù hợp)', 'GREEN (favorable)'),
    GREEN: copy('Xanh (phù hợp)', 'GREEN (favorable)'),
    CAUTION: copy('Vàng (cần lưu ý)', 'YELLOW (caution)'),
    YELLOW: copy('Vàng (cần lưu ý)', 'YELLOW (caution)'),
    UNSAFE: copy('Cảnh báo ĐỎ (không an toàn)', 'RED alert (unsafe)'),
    RED: copy('Cảnh báo ĐỎ (không an toàn)', 'RED alert (unsafe)'),
    PROVISIONAL: copy('Xanh (dự báo tạm tính)', 'GREEN (provisional)'),
    WAITING_FOR_FORECAST: copy('Chưa có dự báo (>16 ngày)', 'Forecast pending (>16 days)'),
    NOT_REQUIRED: copy('Không yêu cầu đánh giá biển', 'Marine check not required'),
    UNKNOWN: copy('Chưa xác minh', 'Unverified'),
  };
  return labels[value] ?? copy('Chưa xác minh', 'Unverified');
}

export function summarizeAssistantCard(card: AssistantCard, language: 'vi' | 'en'): CardSummary | null {
  if (card.status === 'UNAVAILABLE') return null;

  const facts = object(card.facts);
  const copy = (vi: string, en: string) => language === 'vi' ? vi : en;
  const vnd = (amount: number) => new Intl.NumberFormat(language === 'vi' ? 'vi-VN' : 'en', {
    style: 'currency',
    currency: 'VND',
  }).format(amount);
  const rows: Row[] = [];
  const add = (label: string, value: string | undefined) => {
    if (value) rows.push({ label, value });
  };

  switch (card.type) {
    case 'POLICY': {
      const policy = object(facts.policy);
      for (const value of list(policy.customerCancellation)) {
        const tier = object(value);
        const percentage = numeric(tier.percentage);
        if (percentage === undefined) continue;
        if (tier.condition === 'MORE_THAN_24_HOURS') {
          add(copy('Khách hủy khi còn hơn 24 giờ', 'Guest cancels more than 24 hours ahead'), percentage + '%');
        } else if (tier.condition === 'AT_MOST_24_HOURS') {
          add(copy('Khách hủy khi còn 24 giờ hoặc ít hơn', 'Guest cancels 24 hours or less ahead'), percentage + '%');
        }
      }
      const verifiedCancellation = numeric(policy.weatherOrVendorFaultPercentage);
      if (verifiedCancellation !== undefined) {
        add(copy('Thời tiết hoặc lỗi nhà cung cấp đã xác minh', 'Verified weather or provider cancellation'), verifiedCancellation + '%');
      }
      const days = numeric(facts.disputeWindowDays);
      if (days !== undefined) add(copy('Thời hạn khiếu nại', 'Dispute deadline'), days + copy(' ngày từ ngày trải nghiệm', ' days from the experience date'));
      if (!rows.length) add(copy('Thông tin', 'Details'), string(facts.text) ?? string(facts.policy));
      return rows.length ? {
        title: copy('Chính sách chung', 'Platform policy'),
        rows,
        note: list(policy.customerCancellation).length ? copy('Mức thực tế áp dụng theo từng đơn.', 'Check your booking for actual eligibility.') : undefined,
      } : null;
    }
    case 'CUSTOMER_SUPPORT': {
      const order = object(facts.order);
      const orderId = string(order.id);
      const orderCode = string(order.orderCode);
      const status = string(order.status);
      const paymentStatus = string(order.paymentStatus);
      const totalAmount = numeric(order.totalAmount);
      if (orderId || orderCode || status) {
        const displayCode = orderCode ? `#${orderCode}` : (orderId ?? copy('Đơn hàng', 'Order'));
        rows.push({
          label: displayCode,
          value: [status, paymentStatus].filter(Boolean).join(' · '),
          href: orderId && /^[a-f0-9-]{36}$/i.test(orderId) ? `/profile/orders?orderId=${orderId}` : undefined,
        });
        if (totalAmount !== undefined) {
          add(copy('Tổng thanh toán', 'Total'), vnd(totalAmount));
        }
        for (const itemObj of list(order.items).slice(0, 4)) {
          const item = object(itemObj);
          const subCode = string(item.subOrderCode);
          const label = [subCode ? `#${subCode}` : undefined, string(item.serviceName)].filter(Boolean).join(' · ')
            || copy('Dịch vụ', 'Service');
          const slotInfo = [date(item.slotDate, language), time(item.slotStartTime), string(item.status)]
            .filter(Boolean)
            .join(' · ');
          add(label, slotInfo);
        }
      }
      const amount = numeric(object(facts.cancellationPreview).refundAmount);
      if (amount !== undefined) {
        add(copy('Dự kiến hoàn', 'Estimated refund'), vnd(amount));
      }
      if (!rows.length) return null;
      return {
        title: orderCode || orderId ? copy('Thông tin đơn hàng', 'Order details') : copy('Xem trước hủy', 'Cancellation preview'),
        rows,
        note: amount !== undefined
          ? copy('Chưa thực hiện giao dịch hoàn tiền.', 'No refund transaction has been performed.')
          : undefined,
      };
    }
    case 'ORDER_LIST': {
      const orders = list(facts.orders);
      for (const entry of orders.slice(0, 5)) {
        const ord = object(entry);
        const ordId = string(ord.id);
        const ordCode = string(ord.orderCode);
        const total = numeric(ord.totalAmount);
        const displayCode = ordCode ? `#${ordCode}` : (ordId ?? copy('Đơn hàng', 'Order'));
        rows.push({
          label: displayCode,
          value: [string(ord.status), total !== undefined ? vnd(total) : undefined].filter(Boolean).join(' · '),
          href: ordId && /^[a-f0-9-]{36}$/i.test(ordId) ? `/profile/orders?orderId=${ordId}` : undefined,
        });
      }
      return {
        title: copy('Đơn hàng của bạn', 'Your orders'),
        rows,
        note: rows.length
          ? copy('Chọn một đơn để xem chi tiết hoặc hỏi hoàn/đổi lịch.', 'Select an order to inspect details or check cancellation.')
          : copy('Tài khoản hiện chưa có đơn hàng nào.', 'You have no orders yet.'),
      };
    }
    case 'WEATHER': {
      const assessment = object(facts.assessment);
      const status = string(assessment.status) ?? string(facts.status) ?? card.status;
      const location = string(facts.location);
      add(copy('Khu vực', 'Area'), location);
      add(copy('Ngày', 'Date'), date(facts.date, language));
      if (numeric(facts.peakWindSpeed) !== undefined) add(copy('Gió mạnh nhất', 'Peak wind speed'), facts.peakWindSpeed + ' km/h');
      if (numeric(facts.peakWaveHeight) !== undefined) add(copy('Sóng cao nhất', 'Peak wave height'), facts.peakWaveHeight + ' m');
      const statusLabels: Record<string, string> = {
        UNKNOWN: copy('Chưa xác minh', 'Unverified'),
        STALE: copy('Dự báo hết hạn', 'Forecast expired'),
        PROVISIONAL: copy('Cần kiểm tra lại', 'Recheck required'),
        CAUTION: copy('Cần lưu ý / xác nhận lại', 'Caution / recheck required'),
        UNSAFE: copy('Điều kiện không phù hợp', 'Unsuitable conditions'),
        ACCEPTABLE: copy('Trong ngưỡng tại lúc kiểm tra', 'Within limits when checked'),
      };
      add(copy('Đánh giá ca', 'Departure assessment'), statusLabels[status]);
      return {
        title: copy('Thời tiết biển', 'Marine weather'),
        rows,
        note: Object.keys(assessment).length
          ? copy('Điều kiện có thể thay đổi trước khi khởi hành.', 'Conditions may change before departure.')
          : copy('Dự báo khu vực chỉ để tham khảo. Cần xác minh lại theo ca khởi hành.', 'Area forecasts are advisory. Verify the specific departure.'),
      };
    }
    case 'SERVICE_DETAIL': {
      const name = string(facts.name);
      if (!name) return null;
      const id = string(facts.serviceId);
      rows.push({
        label: name,
        value: '',
        href: id && /^[a-f0-9-]{36}$/i.test(id) ? '/tour/' + id : undefined,
      });
      const prices = list(facts.options).map(object)
        .filter((option) => list(option.slots).length > 0)
        .map((option) => numeric(option.partyTotal))
        .filter((value): value is number => value !== undefined);
      if (prices.length && facts.priceBasis === 'ACTIVE_OPTION_PARTY_TOTAL') {
        add(copy('Giá thấp nhất cả nhóm', 'Lowest group price'), vnd(Math.min(...prices)));
      }
      return { title: copy('Chi tiết dịch vụ', 'Service details'), rows };
    }
    case 'SERVICE_LIST':
    case 'COMPARISON': {
      const entries = list(facts.candidates ?? facts.results ?? facts.matrix ?? facts.services).slice(0, 5);
      for (const value of entries) {
        const entry = object(value);
        const service = object(entry.service ?? value);
        const name = string(service.name) ?? string(service.title) ?? string(entry.serviceName);
        if (!name) continue;
        const price = numeric(entry.minimumPartyTotal ?? entry.partyTotal ?? entry.price);
        const minutes = numeric(service.durationMinutes);
        const rating = numeric(service.averageRating ?? entry.rating ?? entry.avgRating);
        const id = string(service.id ?? entry.serviceId);
        rows.push({
          label: name,
          value: [
            price === undefined ? undefined : vnd(price) + copy(' cả nhóm', ' for the group'),
            minutes === undefined ? undefined : minutes + copy(' phút', ' min'),
            rating ? rating + '/5' : undefined,
          ].filter(Boolean).join(' · '),
          href: id && /^[a-f0-9-]{36}$/i.test(id) ? '/tour/' + id : undefined,
        });
      }
      return rows.length ? { title: copy('Dịch vụ', 'Services'), rows } : null;
    }
    case 'MARINE_BRIEFING_CARD': {
      for (const value of list(facts.activities)) {
        const activity = object(value);
        add(string(activity.serviceTitle) ?? copy('Hoạt động', 'Activity'),
          [date(activity.departureDate, language), time(activity.departureTime), string(activity.marineConditionsSummary)]
            .filter(Boolean).join(' · '));
        for (const checklist of list(activity.packingChecklist).slice(0, 5)) {
          const item = object(checklist);
          add(string(item.itemName) ?? copy('Chuẩn bị', 'Preparation'), string(item.tip));
        }
      }
      return rows.length ? { title: copy('Chuẩn bị đi biển', 'Marine briefing'), rows } : null;
    }
    case 'ITINERARY': {
      const proposal = object(facts.proposal);
      const pendingProposals = list(facts.pendingProposals);
      const activeProposal = Object.keys(proposal).length ? proposal
        : (pendingProposals.length ? object(pendingProposals[0]) : {});
      if (Object.keys(activeProposal).length) {
        const plan = object(activeProposal.plan);
        const items = list(plan.items);
        const cost = numeric(plan.totalPrice);
        const removed = list(facts.removedSlotIds).length || list(activeProposal.removedSlotIds).length;
        const added = list(facts.addedSlotIds).length || list(activeProposal.addedSlotIds).length;
        const localizedProposalState = formatItineraryLifecycle(activeProposal.state, language);
        if (localizedProposalState) add(copy('Trạng thái đề xuất', 'Proposal state'), localizedProposalState);
        if (numeric(activeProposal.baseVersion) !== undefined) {
          add(copy('Phiên bản gốc', 'Base version'), 'v' + String(activeProposal.baseVersion));
        }
        if (removed || added) {
          add(copy('Thay đổi ca', 'Slot diff'), `-${removed} / +${added}`);
        }
        for (const item of items.slice(0, 5)) {
          const details = object(item);
          add(string(details.serviceTitle) ?? string(details.serviceName) ?? copy('Hoạt động', 'Activity'),
            [time(details.startTime), time(details.endTime)].filter(Boolean).join(' – '));
        }
        if (cost !== undefined) add(copy('Tổng dự kiến mới', 'Updated estimate'), vnd(cost));
        return {
          title: copy('Đề xuất điều chỉnh lịch trình', 'Itinerary Adjustment Proposal'),
          rows,
          note: copy('Đề xuất chưa thay đổi lịch gốc hay đơn đã thanh toán trước khi bạn chấp nhận.', 'Proposal does not alter your saved itinerary or paid bookings until accepted.'),
        };
      }
      if (list(facts.items).length && !list(facts.alternatives).length) {
        if (numeric(facts.version) !== undefined) add(copy('Phiên bản', 'Version'), 'v' + String(facts.version));
        const localizedLifecycle = formatItineraryLifecycle(facts.lifecycle, language);
        if (localizedLifecycle) add(copy('Trạng thái', 'Lifecycle'), localizedLifecycle);
        for (const value of list(facts.items).slice(0, 6)) {
          const item = object(value);
          add(string(item.serviceName) ?? string(item.serviceTitle) ?? copy('Hoạt động', 'Activity'),
            [string(item.start)?.slice(11, 16), string(item.end)?.slice(11, 16)].filter(Boolean).join(' – ')
              || formatItineraryWeatherStatus(item.weatherStatus, language));
        }
        const planTotal = numeric(object(facts.plan).totalPrice);
        if (planTotal !== undefined) add(copy('Tổng dự kiến', 'Estimated total'), vnd(planTotal));
        return {
          title: copy('Chi tiết lịch trình đã lưu', 'Saved Itinerary Detail'),
          rows,
          note: copy('Lịch trình đã lưu không tự giữ chỗ tồn kho.', 'Saved itineraries do not reserve inventory.'),
        };
      }
      for (const value of list(facts.alternatives).slice(0, 3)) {
        const plan = object(object(value).plan);
        const cost = numeric(plan.totalPrice);
        const items = list(plan.items);
        if (!items.length) continue;
        for (const item of items) {
          const details = object(item);
          add(string(details.serviceTitle) ?? string(details.serviceName) ?? copy('Hoạt động', 'Activity'),
            [time(details.startTime), time(details.endTime)].filter(Boolean).join(' – '));
        }
        if (cost !== undefined) add(copy('Tổng dự kiến', 'Estimated total'), vnd(cost));
      }
      return {
        title: copy('Lịch trình', 'Itinerary'),
        rows,
        note: rows.length ? copy('Phương án này chưa giữ chỗ.', 'This itinerary does not reserve inventory.')
          : copy('Chưa có lịch phù hợp với các tiêu chí hiện tại.', 'No itinerary matched the current criteria.'),
      };
    }
    case 'ITINERARY_LIST': {
      const itineraries = list(facts.itineraries);
      itineraries.slice(0, 5).forEach((entry, idx) => {
        const item = object(entry);
        const index = numeric(item.index) ?? idx + 1;
        const ver = numeric(item.version);
        const total = numeric(item.totalPrice);
        const range = [date(item.from, language), date(item.to, language)].filter(Boolean).join(' – ');
        add(
          copy(`Lịch trình #${index}`, `Itinerary #${index}`),
          [formatItineraryLifecycle(item.lifecycle, language), ver !== undefined ? `v${ver}` : undefined, range, total !== undefined ? vnd(total) : undefined]
            .filter(Boolean)
            .join(' · ')
        );
      });
      return {
        title: copy('Danh sách lịch trình đã lưu', 'Saved Itineraries'),
        rows,
        note: rows.length
          ? copy('Chọn theo số thứ tự (ví dụ: lịch trình số 1) để xem chi tiết hoặc điều chỉnh.', 'Refer by number (e.g. itinerary #1) to inspect or adjust.')
          : copy('Bạn chưa có lịch trình đã lưu nào.', 'You have no saved itineraries yet.'),
      };
    }
    case 'ITINERARY_HISTORY': {
      const revisions = list(facts.revisions);
      revisions.slice(-4).forEach((revObj) => {
        const rev = object(revObj);
        const ver = numeric(rev.version);
        add(
          ver !== undefined ? `v${ver}` : copy('Phiên bản', 'Revision'),
          [formatItineraryLifecycle(rev.lifecycle, language), string(rev.reason)].filter(Boolean).join(' · ')
        );
      });
      const restored = object(facts.restoredProposal);
      if (Object.keys(restored).length) {
        const restoredLabel = formatItineraryLifecycle(restored.state, language) ?? copy('Chờ xác nhận', 'Pending');
        add(copy('Đề xuất khôi phục', 'Restore proposal'), `${restoredLabel} (v${String(restored.baseVersion ?? 0)})`);
      }
      return rows.length ? {
        title: copy('Lịch sử phiên bản lịch trình', 'Itinerary Version History'),
        rows,
        note: copy('Khôi phục phiên bản tạo một đề xuất mới cần kiểm tra lại giá, ca và thời tiết trước khi chấp nhận.', 'Restoring a revision creates a proposal revalidated against live price, slot, and weather before acceptance.'),
      } : null;
    }
    case 'PAYMENT_PROVIDERS': {
      const enabled = list(facts.enabledProviders).filter((v): v is string => typeof v === 'string');
      add(copy('Đang hỗ trợ', 'Supported & active'), enabled.length ? enabled.join(', ') : copy('Chưa có', 'None'));
      return {
        title: copy('Phương thức thanh toán', 'Payment Providers'),
        rows,
      };
    }
    case 'BOOKING_CONFIRMATION': {
      if (card.status === 'out_of_stock') {
        return {
          title: copy('Thông tin đặt chỗ', 'Booking details'),
          rows: [{ label: copy('Trạng thái ca', 'Slot status'), value: copy('Hết chỗ', 'Out of stock') }],
          note: copy('Ca đã chọn vừa hết chỗ. Hệ thống không giữ chỗ hay overbook.', 'The selected slot just sold out. No hold or overbooking occurred.'),
        };
      }
      if (card.status !== 'CONFIRMATION_PENDING') return null;

      const multiItems = list(facts.items).map(object);
      if (multiItems.length > 1) {
        multiItems.forEach((item, index) => {
          const serviceId = string(item.serviceId);
          const serviceName = string(item.serviceName) ?? copy(`Dịch vụ #${index + 1}`, `Service #${index + 1}`);
          const departure = string(item.date)?.replace('T', ' ');
          const itemAmount = numeric(item.partyTotal);
          const weather = formatBookingWeather(item, language);
          rows.push({
            label: `#${index + 1} · ${serviceName}`,
            value: [departure, itemAmount !== undefined ? vnd(itemAmount) : undefined, weather?.label]
              .filter(Boolean)
              .join(' · '),
            href: serviceId && /^[a-f0-9-]{36}$/i.test(serviceId) ? `/tour/${serviceId}` : undefined,
          });
        });
        const grandTotal = numeric(facts.partyTotal);
        if (grandTotal !== undefined) {
          add(copy('Tổng cả đơn', 'Order total'), vnd(grandTotal));
        }
        return {
          title: copy(`Thông tin đặt chỗ (${multiItems.length} dịch vụ)`, `Booking details (${multiItems.length} services)`),
          rows,
        };
      }

      const serviceId = string(facts.serviceId);
      const serviceName = string(facts.serviceName);
      const optionName = string(facts.optionName);
      const serviceHref = serviceId && /^[a-f0-9-]{36}$/i.test(serviceId) ? `/tour/${serviceId}` : undefined;
      if (serviceName) {
        rows.push({ label: serviceName, value: '', href: serviceHref });
      }
      if (optionName) add(copy('Gói dịch vụ', 'Option'), optionName);
      const amount = numeric(facts.partyTotal);
      add(copy('Khởi hành', 'Departure'), string(facts.date)?.replace('T', ' '));
      if (amount !== undefined) add(copy('Tổng cả nhóm', 'Group total'), vnd(amount));
      if (!serviceName && serviceHref) {
        rows.push({ label: copy('Mở dịch vụ', 'Open service'), value: '', href: serviceHref });
      }
      const grouping = list(facts.participantsPerPackage).filter((value) => numeric(value) !== undefined);
      if (grouping.length) add(copy('Số khách từng gói', 'Guests per package'), grouping.join(' + '));
      const weather = formatBookingWeather(facts, language);
      if (weather) {
        add(copy('Thời tiết biển', 'Marine weather'), weather.label);
      }
      return {
        title: copy('Thông tin đặt chỗ', 'Booking details'),
        rows,
        note: copy(
          'Kiểm tra giá, phân nhóm và bấm Xác nhận bên dưới khi sẵn sàng (chưa thu tiền tự động).',
          'Review pricing and grouping and click Confirm below when ready (no automatic charge).',
        ),
      };
    }
    case 'KNOWLEDGE_SOURCES': {
      const status = string(facts.status) ?? card.status;
      if (status === 'DISABLED') return null;

      const results = list(facts.results).map(object);
      if (!results.length) {
        return {
          title: copy('Nguồn', 'Source'),
          rows: [],
          note: copy(
            'Chưa có mục chính sách đã duyệt khớp trực tiếp; trợ lý không suy đoán điều khoản chưa xác minh.',
            'No directly matching approved policy section found; the assistant will not invent unverified terms.',
          ),
        };
      }

      let usedLocaleFallback = status === 'LOCALE_FALLBACK_AVAILABLE';
      results.forEach((item) => {
        const sectionTitle = string(item.sectionTitle);
        const version = string(item.version);
        if (item.localeFallback === true) {
          usedLocaleFallback = true;
        }
        const label = sectionTitle ? `Policy · ${sectionTitle}` : 'Policy';
        const href = safePolicyHref(item.canonicalUrl, item.sectionId);
        rows.push({
          label,
          value: version ? `v${version}` : '',
          href,
        });
      });

      const resolvedLocale = string(facts.resolvedLocale);
      const fallbackNote = resolvedLocale === 'vi'
        ? copy(
          'Chưa có bản tiếng Anh đã duyệt cho mục này; đang trích dẫn bản tiếng Việt đã duyệt.',
          'No approved English translation is published for this section yet; citing the approved Vietnamese source.',
        )
        : copy(
          'Đang hiển thị nguồn tham khảo đã duyệt ở ngôn ngữ thay thế khả dụng.',
          'Showing the approved reference in the available fallback language.',
        );

      return {
        title: copy('Nguồn', 'Source'),
        rows,
        note: usedLocaleFallback ? fallbackNote : undefined,
      };
    }
    default:
      return null;
  }
}

export interface ServiceMeta {
  name?: string;
  imageUrl?: string;
  ratingText?: string;
  durationText?: string;
}

export interface BookingConfirmationItemView {
  key: string;
  index: number;
  serviceName: string;
  optionName?: string;
  href?: string;
  imageUrl?: string;
  ratingText?: string;
  durationText?: string;
  departureText?: string;
  participantsText?: string;
  groupingText?: string;
  partyTotalText?: string;
  weatherLabel?: string;
  weatherTone?: WeatherTone;
}

export interface BookingConfirmationView {
  title: string;
  itemCount: number;
  items: BookingConfirmationItemView[];
  grandTotalText?: string;
  note?: string;
}

export function extractBookingConfirmation(
  card: AssistantCard,
  language: 'vi' | 'en',
  serviceMetaById?: ReadonlyMap<string, ServiceMeta>,
): BookingConfirmationView | null {
  if (card.type !== 'BOOKING_CONFIRMATION' || card.status !== 'CONFIRMATION_PENDING') {
    return null;
  }
  const facts = object(card.facts);
  const multiItems = list(facts.items).map(object);
  const rawItems = multiItems.length > 0 ? multiItems : [facts];

  const copy = (vi: string, en: string) => (language === 'vi' ? vi : en);
  const vnd = (amount: number) =>
    new Intl.NumberFormat(language === 'vi' ? 'vi-VN' : 'en', {
      style: 'currency',
      currency: 'VND',
    }).format(amount);

  const items: BookingConfirmationItemView[] = rawItems.map((item, idx) => {
    const serviceId = string(item.serviceId);
    const slotId = string(item.slotId);
    const fallbackMeta = serviceId ? serviceMetaById?.get(serviceId) : undefined;
    const serviceName =
      string(item.serviceName) ??
      fallbackMeta?.name ??
      (rawItems.length > 1 ? copy(`Dịch vụ #${idx + 1}`, `Service #${idx + 1}`) : copy('Dịch vụ đã chọn', 'Selected service'));
    const optionName = string(item.optionName);
    const href = serviceId && /^[a-f0-9-]{36}$/i.test(serviceId) ? `/tour/${serviceId}` : undefined;
    const imageUrl =
      safeImageUrl(item.primaryImageUrl ?? item.imageUrl) ??
      firstSafeImageUrl(item.imageUrls) ??
      fallbackMeta?.imageUrl;
    const rating = numeric(item.averageRating ?? item.rating ?? item.avgRating);
    const ratingText = rating !== undefined && rating > 0 ? String(rating) : fallbackMeta?.ratingText;
    const minutes = numeric(item.durationMinutes);
    const durationText = minutes !== undefined ? `${minutes}${copy(' phút', ' min')}` : fallbackMeta?.durationText;
    const departureText = string(item.date)?.replace('T', ' ');
    const participants = numeric(item.participants ?? item.participantsCount);
    const participantsText =
      participants !== undefined ? `${participants} ${copy('khách', participants === 1 ? 'guest' : 'guests')}` : undefined;
    const grouping = list(item.participantsPerPackage).filter((value) => numeric(value) !== undefined);
    const groupingText = grouping.length ? grouping.join(' + ') : undefined;
    const partyTotal = numeric(item.partyTotal);
    const partyTotalText = partyTotal !== undefined ? vnd(partyTotal) : undefined;
    const weather = formatBookingWeather(item, language);

    return {
      key: `${serviceId ?? idx}-${slotId ?? idx}-${idx}`,
      index: idx + 1,
      serviceName,
      optionName,
      href,
      imageUrl,
      ratingText,
      durationText,
      departureText,
      participantsText,
      groupingText,
      partyTotalText,
      weatherLabel: weather?.label,
      weatherTone: weather?.tone,
    };
  });

  const grandTotal = numeric(facts.partyTotal);
  return {
    title: copy('Thông tin đặt chỗ', 'Booking details'),
    itemCount: items.length,
    items,
    grandTotalText: grandTotal !== undefined ? vnd(grandTotal) : undefined,
  };
}

export interface ServiceCardItem {
  id: string;
  name: string;
  href?: string;
  imageUrl?: string;
  priceText?: string;
  priceSuffix?: string;
  durationText?: string;
  ratingText?: string;
}

export function extractServiceCards(card: AssistantCard, language: 'vi' | 'en'): ServiceCardItem[] {
  if (card.status === 'UNAVAILABLE') return [];

  const facts = object(card.facts);
  const copy = (vi: string, en: string) => (language === 'vi' ? vi : en);
  const vnd = (amount: number) =>
    new Intl.NumberFormat(language === 'vi' ? 'vi-VN' : 'en', {
      style: 'currency',
      currency: 'VND',
    }).format(amount);

  if (card.type === 'SERVICE_DETAIL') {
    const name = string(facts.name);
    if (!name) return [];
    const id = string(facts.serviceId) ?? '';
    const href = id && /^[a-f0-9-]{36}$/i.test(id) ? `/tour/${id}` : undefined;
    const imageUrl = safeImageUrl(facts.primaryImageUrl ?? facts.imageUrl) ?? firstSafeImageUrl(facts.imageUrls);
    const prices = list(facts.options)
      .map(object)
      .filter((option) => list(option.slots).length > 0)
      .map((option) => numeric(option.partyTotal))
      .filter((value): value is number => value !== undefined);
    const hasPartyLowest = prices.length > 0 && facts.priceBasis === 'ACTIVE_OPTION_PARTY_TOTAL';
    const price = hasPartyLowest ? Math.min(...prices) : numeric(facts.price);
    const minutes = numeric(facts.durationMinutes);
    const rating = numeric(facts.averageRating);

    return [
      {
        id: id || name,
        name,
        href,
        imageUrl,
        priceText: price !== undefined ? vnd(price) : undefined,
        priceSuffix: hasPartyLowest ? copy('cả nhóm', 'for the group') : undefined,
        durationText: minutes !== undefined ? `${minutes}${copy(' phút', ' min')}` : undefined,
        ratingText: rating !== undefined && rating > 0 ? String(rating) : undefined,
      },
    ];
  }

  if (card.type !== 'SERVICE_LIST' && card.type !== 'COMPARISON') {
    return [];
  }

  const serviceImageById = new Map<string, string>();
  for (const rawSvc of list(facts.services)) {
    const svc = object(rawSvc);
    const svcId = string(svc.id ?? svc.serviceId);
    const svcImg = safeImageUrl(svc.primaryImageUrl ?? svc.imageUrl) ?? firstSafeImageUrl(svc.imageUrls);
    if (svcId && svcImg) {
      serviceImageById.set(svcId, svcImg);
    }
  }

  const items: ServiceCardItem[] = [];
  const entries = list(facts.candidates ?? facts.results ?? facts.matrix ?? facts.services).slice(0, 5);
  for (const value of entries) {
    const entry = object(value);
    const service = object(entry.service ?? value);
    const name = string(service.name) ?? string(service.title) ?? string(entry.serviceName);
    if (!name) continue;
    const id = string(service.id ?? entry.serviceId) ?? '';
    const href = id && /^[a-f0-9-]{36}$/i.test(id) ? `/tour/${id}` : undefined;
    const imageUrl =
      safeImageUrl(service.primaryImageUrl ?? entry.primaryImageUrl ?? service.imageUrl ?? entry.imageUrl) ??
      firstSafeImageUrl(service.imageUrls) ??
      firstSafeImageUrl(entry.imageUrls) ??
      (id ? serviceImageById.get(id) : undefined);
    const price = numeric(entry.minimumPartyTotal ?? entry.partyTotal ?? entry.price);
    const minutes = numeric(service.durationMinutes ?? entry.durationMinutes);
    const rating = numeric(service.averageRating ?? entry.rating ?? entry.avgRating);

    items.push({
      id: id || `${name}-${items.length}`,
      name,
      href,
      imageUrl,
      priceText: price !== undefined ? vnd(price) : undefined,
      priceSuffix: price !== undefined ? copy('cả nhóm', 'for the group') : undefined,
      durationText: minutes !== undefined ? `${minutes}${copy(' phút', ' min')}` : undefined,
      ratingText: rating !== undefined && rating > 0 ? String(rating) : undefined,
    });
  }

  return items;
}

export interface CustomerKnowledgeGroup {
  key: string;
  href: string;
  label: string;
  title: string;
  note?: string;
}

export function extractCustomerKnowledgeGroups(
  cards: AssistantCard[],
  language: 'vi' | 'en',
): CustomerKnowledgeGroup[] {
  const copy = (vi: string, en: string) => (language === 'vi' ? vi : en);
  const groups = new Map<string, CustomerKnowledgeGroup>();

  for (const card of cards) {
    if (card.type !== 'KNOWLEDGE_SOURCES') continue;
    const facts = object(card.facts);
    const status = string(facts.status) ?? card.status;
    if (status === 'DISABLED' || status === 'UNAVAILABLE') continue;

    const results = list(facts.results).map(object);
    if (!results.length) continue;

    let usedLocaleFallback = status === 'LOCALE_FALLBACK_AVAILABLE';
    const resolvedLocale = string(facts.resolvedLocale);
    const fallbackNote = resolvedLocale === 'vi'
      ? copy(
        'Chưa có bản tiếng Anh đã duyệt cho mục này; đang trích dẫn bản tiếng Việt đã duyệt.',
        'No approved English translation is published for this section yet; citing the approved Vietnamese source.',
      )
      : copy(
        'Đang hiển thị nguồn tham khảo đã duyệt ở ngôn ngữ thay thế khả dụng.',
        'Showing the approved reference in the available fallback language.',
      );
    const retrievedAt = card.sources?.[0]?.retrievedAt;

    for (const item of results) {
      if (item.localeFallback === true) {
        usedLocaleFallback = true;
      }
      const href = safePolicyHref(item.canonicalUrl, item.sectionId);
      if (!href) continue;

      const docId = string(item.docId)?.trim();
      const docTitle = string(item.title)?.trim();
      const sectionTitle = string(item.sectionTitle)?.trim();
      const version = string(item.version)?.trim();
      const displayName = docTitle || sectionTitle || 'Policy';
      const cleanName = displayName.replace(/^Policy\s*·\s*/i, '');
      const label = cleanName ? `Policy · ${cleanName}` : 'Policy';
      const key = docId || href.split('#')[0];
      const note = usedLocaleFallback ? fallbackNote : undefined;

      if (!groups.has(key)) {
        groups.set(key, {
          key,
          href,
          label,
          title: [label, version ? `v${version}` : '', note, retrievedAt].filter(Boolean).join(' · '),
          note,
        });
      }
    }
  }

  return Array.from(groups.values());
}

export interface DisplayCardEntry {
  card: AssistantCard;
  serviceCards: ServiceCardItem[];
  bookingView: BookingConfirmationView | null;
  summary: CardSummary | null;
}

export function prepareRegularDisplayCards(
  cards: AssistantCard[],
  language: 'vi' | 'en',
): DisplayCardEntry[] {
  const regular = cards.filter((card) => card.type !== 'KNOWLEDGE_SOURCES');
  const serviceMetaById = new Map<string, ServiceMeta>();

  for (const card of regular) {
    for (const item of extractServiceCards(card, language)) {
      if (!item.id) continue;
      const existing = serviceMetaById.get(item.id);
      serviceMetaById.set(item.id, {
        name: existing?.name ?? item.name,
        imageUrl: existing?.imageUrl ?? item.imageUrl,
        ratingText: existing?.ratingText ?? item.ratingText,
        durationText: existing?.durationText ?? item.durationText,
      });
    }
  }

  const hasPendingBooking = regular.some(
    (card) => card.type === 'BOOKING_CONFIRMATION' && card.status === 'CONFIRMATION_PENDING',
  );
  const visible = hasPendingBooking
    ? regular.filter((card) => card.type !== 'SERVICE_LIST' && card.type !== 'SERVICE_DETAIL')
    : regular;

  const serviceListIndices: number[] = [];
  const mergedServiceItems: ServiceCardItem[] = [];
  const seenServiceKeys = new Set<string>();

  visible.forEach((card, index) => {
    if (card.type !== 'SERVICE_LIST') return;
    serviceListIndices.push(index);
    for (const item of extractServiceCards(card, language)) {
      const key = item.id || item.name;
      if (!seenServiceKeys.has(key)) {
        seenServiceKeys.add(key);
        mergedServiceItems.push(item);
      }
    }
  });

  const firstServiceListIdx = serviceListIndices[0] ?? -1;
  const entries: DisplayCardEntry[] = [];

  visible.forEach((card, index) => {
    if (card.type === 'SERVICE_LIST') {
      if (index !== firstServiceListIdx || mergedServiceItems.length === 0) {
        return;
      }
      entries.push({
        card,
        serviceCards: mergedServiceItems,
        bookingView: null,
        summary: summarizeAssistantCard(card, language),
      });
      return;
    }

    const bookingView = extractBookingConfirmation(card, language, serviceMetaById);
    entries.push({
      card,
      serviceCards: extractServiceCards(card, language),
      bookingView,
      summary: bookingView ? null : summarizeAssistantCard(card, language),
    });
  });

  return entries;
}
