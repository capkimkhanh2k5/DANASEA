import { describe, it, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractBookingConfirmation,
  extractCustomerKnowledgeGroups,
  extractServiceCards,
  prepareRegularDisplayCards,
  summarizeAssistantCard,
} from '../assistantCardSummary.ts';
import type { AssistantCard } from '../../../services/aiService.ts';

test('reads platform refund tiers and stays distinct from an order-specific quote', () => {
  const summary = summarizeAssistantCard({
    id: 'policy', type: 'POLICY', status: 'AVAILABLE',
    facts: { policy: { customerCancellation: [
      { condition: 'MORE_THAN_24_HOURS', percentage: 100 },
      { condition: 'AT_MOST_24_HOURS', percentage: 0 },
    ] } },
  }, 'vi');
  assert.equal(summary?.title, 'Chính sách chung');
  assert.deepEqual(summary?.rows.map((row) => row.value), ['100%', '0%']);
});

test('area weather does not confirm a departure', () => {
  const summary = summarizeAssistantCard({
    id: 'weather', type: 'WEATHER', status: 'AVAILABLE',
    facts: { location: 'Mỹ Khê', alertLevel: 'GREEN', isSafe: true },
  }, 'vi');
  assert.match(summary?.note ?? '', /tham khảo/);
  assert.doesNotMatch(JSON.stringify(summary), /GREEN|An toàn/u);
});

test('failed booking calls provide no confirmation affordance', () => {
  assert.equal(summarizeAssistantCard({
    id: 'booking', type: 'BOOKING_CONFIRMATION', status: 'UNAVAILABLE',
    facts: { errorCode: 'EXPLICIT_BOOKING_INTENT_REQUIRED' },
  }, 'vi'), null);
});

test('shows the actual date and time on a marine briefing card', () => {
  const summary = summarizeAssistantCard({
    id: 'briefing', type: 'MARINE_BRIEFING_CARD', status: 'AVAILABLE',
    facts: { activities: [{ serviceTitle: 'Kayak', departureDate: [2026, 11, 8], departureTime: [8, 30] }] },
  }, 'vi');
  assert.equal(summary?.rows[0]?.value, '08/11/2026 · 08:30');
});

test('summarizes payment providers, itinerary list, replan proposal, and out_of_stock booking cards', () => {
  const paySummary = summarizeAssistantCard({
    id: 'pay', type: 'PAYMENT_PROVIDERS', status: 'AVAILABLE',
    facts: { enabledProviders: ['VNPAY', 'PAYPAL'], disabledProviders: ['MOMO'] },
  }, 'vi');
  assert.match(paySummary?.rows[0]?.value ?? '', /VNPAY, PAYPAL/);
  assert.equal(paySummary?.note, undefined);

  const listSummary = summarizeAssistantCard({
    id: 'it-list', type: 'ITINERARY_LIST', status: 'AVAILABLE',
    facts: { itineraries: [{ index: 1, version: 2, lifecycle: 'ACCEPTED', totalPrice: 500000, from: '2026-11-20', to: '2026-11-20' }] },
  }, 'vi');
  assert.match(listSummary?.rows[0]?.label ?? '', /#1/);

  const proposalSummary = summarizeAssistantCard({
    id: 'it-prop', type: 'ITINERARY', status: 'PROPOSED',
    facts: {
      removedSlotIds: ['s1'],
      addedSlotIds: ['s2'],
      proposal: {
        id: 'p1', baseVersion: 2, state: 'PENDING',
        plan: { totalPrice: 650000, items: [{ serviceTitle: 'SUP Mỹ Khê', startTime: [14, 0], endTime: [16, 0] }] },
      },
    },
  }, 'vi');
  assert.match(proposalSummary?.title ?? '', /Đề xuất/);
  assert.match(proposalSummary?.rows.map((r) => r.value).join(' ') ?? '', /-1 \/ \+1/);

  const soldOut = summarizeAssistantCard({
    id: 'bk-out', type: 'BOOKING_CONFIRMATION', status: 'out_of_stock',
    facts: {},
  }, 'vi');
  assert.match(soldOut?.note ?? '', /overbook/i);
});

test('summarizes CUSTOMER_SUPPORT order details with or without cancellation preview, and ORDER_LIST', () => {
  const orderId = '7a2f1c4d-1234-4abc-9def-0123456789ab';
  const orderOnly = summarizeAssistantCard({
    id: 'sup-1',
    type: 'CUSTOMER_SUPPORT',
    status: 'AVAILABLE',
    facts: {
      order: {
        id: orderId,
        orderCode: 'ORD-7A2F1C4D',
        status: 'PAID',
        paymentStatus: 'PAID',
        totalAmount: 1200000,
        items: [{
          subOrderCode: 'SUB-EC938B9F',
          serviceName: 'Lặn san hô Hòn Sụp',
          slotDate: '2026-11-28',
          slotStartTime: '08:00',
          status: 'CONFIRMED',
        }],
      },
    },
  }, 'vi');
  assert.equal(orderOnly?.title, 'Thông tin đơn hàng');
  assert.equal(orderOnly?.rows[0]?.label, '#ORD-7A2F1C4D');
  assert.equal(orderOnly?.rows[0]?.href, `/profile/orders?orderId=${orderId}`);
  assert.equal(orderOnly?.note, undefined);

  const orderWithPreview = summarizeAssistantCard({
    id: 'sup-2',
    type: 'CUSTOMER_SUPPORT',
    status: 'AVAILABLE',
    facts: {
      order: { id: orderId, orderCode: 'ORD-7A2F1C4D', status: 'PAID', paymentStatus: 'PAID', totalAmount: 1200000 },
      cancellationPreview: { refundAmount: 1200000 },
    },
  }, 'vi');
  assert.ok(orderWithPreview?.note?.includes('hoàn tiền'));

  const orderList = summarizeAssistantCard({
    id: 'ord-list',
    type: 'ORDER_LIST',
    status: 'AVAILABLE',
    facts: {
      orders: [{ id: orderId, orderCode: 'ORD-7A2F1C4D', status: 'PAID', totalAmount: 1200000 }],
    },
  }, 'vi');
  assert.equal(orderList?.title, 'Đơn hàng của bạn');
  assert.equal(orderList?.rows[0]?.label, '#ORD-7A2F1C4D');
});

describe('assistantCardSummary — RAG citations and weather caution', () => {
  it('renders KNOWLEDGE_SOURCES with safe canonical /policy/ anchor links only', () => {
    const card: AssistantCard = {
      id: 'tool-1',
      type: 'KNOWLEDGE_SOURCES',
      tool: 'search_knowledge',
      status: 'OK',
      facts: {
        status: 'OK',
        results: [
          {
            docId: 'customer-booking-check-in',
            sectionId: 'select-and-hold',
            title: 'Đặt trải nghiệm, cam kết an toàn và check-in',
            sectionTitle: 'Chọn dịch vụ và giữ chỗ',
            version: '1.0',
            canonicalUrl: '/policy/booking-guide#select-and-hold',
            localeFallback: false,
          },
          {
            docId: 'malicious',
            sectionId: 'xss',
            title: 'Unsafe Link Test',
            sectionTitle: 'Should strip unsafe href',
            version: '1.0',
            canonicalUrl: 'javascript:alert(1)',
            localeFallback: false,
          },
          {
            docId: 'external',
            sectionId: 'ext',
            title: 'External Link Test',
            sectionTitle: 'Should strip external host',
            version: '1.0',
            canonicalUrl: 'https://evil.example/phish#a',
            localeFallback: false,
          },
        ],
      },
    };

    const summary = summarizeAssistantCard(card, 'vi');
    assert.ok(summary);
    assert.equal(summary.title, 'Nguồn');
    assert.equal(summary.note, undefined);
    assert.equal(summary.rows.length, 3);
    assert.equal(summary.rows[0].label, 'Policy · Chọn dịch vụ và giữ chỗ');
    assert.equal(summary.rows[0].href, '/policy/booking-guide#select-and-hold');
    assert.equal(summary.rows[0].value, 'v1.0');
    assert.equal(summary.rows[1].href, undefined);
    assert.equal(summary.rows[2].href, undefined);
  });

  it('explains LOCALE_FALLBACK_AVAILABLE transparently when EN uses approved VI source', () => {
    const card: AssistantCard = {
      id: 'tool-2',
      type: 'KNOWLEDGE_SOURCES',
      tool: 'search_knowledge',
      status: 'LOCALE_FALLBACK_AVAILABLE',
      facts: {
        status: 'LOCALE_FALLBACK_AVAILABLE',
        requestedLocale: 'en',
        resolvedLocale: 'vi',
        results: [
          {
            docId: 'customer-participation-conservation',
            sectionId: 'coral-and-marine-protection',
            title: 'Điều kiện tham gia và bảo vệ môi trường biển',
            sectionTitle: 'Bảo vệ rạn san hô và khu vực biển',
            version: '1.0',
            canonicalUrl: '/policy/conservation',
            localeFallback: true,
          },
        ],
      },
    };

    const summary = summarizeAssistantCard(card, 'en');
    assert.ok(summary);
    assert.equal(summary.title, 'Source');
    assert.equal(summary.rows[0].label, 'Policy · Bảo vệ rạn san hô và khu vực biển');
    assert.equal(summary.rows[0].href, '/policy/conservation#coral-and-marine-protection');
    assert.match(summary.note ?? '', /Vietnamese source/i);
  });

  it('groups KNOWLEDGE_SOURCES across cards by docId while filtering unsafe hrefs', () => {
    const groups = extractCustomerKnowledgeGroups(
      [
        {
          id: 'k-1',
          type: 'KNOWLEDGE_SOURCES',
          tool: 'search_knowledge',
          status: 'OK',
          facts: {
            status: 'OK',
            results: [
              {
                docId: 'customer-weather',
                sectionId: 'weather-rule',
                title: 'Chính sách thời tiết',
                sectionTitle: 'Thời tiết xấu',
                version: '1.0',
                canonicalUrl: '/policy/weather#weather-rule',
              },
              {
                docId: 'customer-weather',
                sectionId: 'reschedule-rule',
                title: 'Chính sách thời tiết',
                sectionTitle: 'Đổi ngày miễn phí',
                version: '1.0',
                canonicalUrl: '/policy/weather#reschedule-rule',
              },
            ],
          },
        },
        {
          id: 'k-2',
          type: 'KNOWLEDGE_SOURCES',
          tool: 'search_knowledge',
          status: 'OK',
          facts: {
            status: 'OK',
            results: [
              {
                docId: 'bad-xss',
                sectionId: 'xss',
                title: 'Bad link',
                sectionTitle: 'XSS',
                version: '1.0',
                canonicalUrl: 'javascript:alert(1)',
              },
            ],
          },
        },
      ],
      'vi',
    );
    assert.equal(groups.length, 1);
    assert.equal(groups[0]?.label, 'Policy · Chính sách thời tiết');
    assert.equal(groups[0]?.href, '/policy/weather#weather-rule');
  });

  it('shows honest NO_MATCH state and hides DISABLED state', () => {
    const noMatch = summarizeAssistantCard(
      {
        id: 'tool-3',
        type: 'KNOWLEDGE_SOURCES',
        tool: 'search_knowledge',
        status: 'NO_MATCH',
        facts: { status: 'NO_MATCH', results: [] },
      },
      'vi',
    );
    assert.ok(noMatch);
    assert.match(noMatch.note ?? '', /không suy đoán/i);

    const disabled = summarizeAssistantCard(
      {
        id: 'tool-4',
        type: 'KNOWLEDGE_SOURCES',
        tool: 'search_knowledge',
        status: 'DISABLED',
        facts: { status: 'DISABLED', results: [] },
      },
      'vi',
    );
    assert.equal(disabled, null);
  });

  it('renders WEATHER CAUTION label cleanly for POL-13 yellow caution', () => {
    const summary = summarizeAssistantCard(
      {
        id: 'tool-5',
        type: 'WEATHER',
        status: 'CAUTION',
        facts: {
          status: 'CAUTION',
          location: 'Sơn Trà',
          assessment: { status: 'CAUTION' },
        },
      },
      'vi',
    );
    assert.ok(summary);
    assert.ok(summary.rows.some((row) => /xác nhận lại/i.test(row.value)));
  });

  it('renders marine weather tier/status rows on BOOKING_CONFIRMATION cards', () => {
    const greenSummary = summarizeAssistantCard(
      {
        id: 'book-green',
        type: 'BOOKING_CONFIRMATION',
        status: 'CONFIRMATION_PENDING',
        facts: {
          serviceName: 'Chèo SUP Mân Thái',
          optionName: 'Suất sáng',
          date: '2027-01-03',
          participants: 2,
          weatherForecastTier: 'FULL_FORECAST',
          weatherAssessment: { status: 'ACCEPTABLE', alertLevel: 'GREEN' },
        },
      },
      'vi',
    );
    assert.ok(greenSummary?.rows.some((r) => r.label === 'Thời tiết biển' && /Xanh \(phù hợp\)/.test(r.value)));

    const waitSummary = summarizeAssistantCard(
      {
        id: 'book-wait',
        type: 'BOOKING_CONFIRMATION',
        status: 'CONFIRMATION_PENDING',
        facts: {
          serviceName: 'Chèo SUP Mân Thái',
          date: '2027-02-01',
          participants: 2,
          weatherForecastTier: 'WAITING_FOR_FORECAST_BEYOND_16_DAYS',
          weatherAssessment: { status: 'WAITING_FOR_FORECAST' },
        },
      },
      'en',
    );
    assert.ok(waitSummary?.rows.some((r) => r.label === 'Marine weather' && /Forecast pending \(>16 days/.test(r.value)));

    const redSummary = summarizeAssistantCard(
      {
        id: 'book-red',
        type: 'BOOKING_CONFIRMATION',
        status: 'CONFIRMATION_PENDING',
        facts: {
          serviceName: 'Chèo SUP Mân Thái',
          date: '2026-12-23',
          participants: 2,
          weatherAssessment: { status: 'UNSAFE', alertLevel: 'RED' },
        },
      },
      'vi',
    );
    assert.ok(redSummary?.rows.some((r) => r.label === 'Thời tiết biển' && /Cảnh báo ĐỎ \(không an toàn\)/.test(r.value)));
  });
});

describe('extractServiceCards', () => {
  const svc1 = '11111111-1111-4111-8111-111111111111';
  const svc2 = '22222222-2222-4222-8222-222222222222';

  it('extracts mini cards with thumbnail, price, duration, and rating from SERVICE_LIST', () => {
    const items = extractServiceCards(
      {
        id: 'list-1',
        type: 'SERVICE_LIST',
        status: 'AVAILABLE',
        facts: {
          candidates: [
            {
              service: {
                id: svc1,
                name: 'Dù bay trên biển – Danabeach',
                durationMinutes: 15,
                averageRating: 4.79,
                primaryImageUrl: 'https://cdn.example.com/parasail.jpg',
              },
              minimumPartyTotal: 650000,
            },
            {
              service: {
                id: svc2,
                name: 'Tour XSS Test',
                durationMinutes: 30,
                averageRating: 0,
                primaryImageUrl: 'javascript:alert(1)',
              },
              minimumPartyTotal: 400000,
            },
          ],
        },
      },
      'vi',
    );

    assert.equal(items.length, 2);
    assert.equal(items[0]?.name, 'Dù bay trên biển – Danabeach');
    assert.equal(items[0]?.href, `/tour/${svc1}`);
    assert.equal(items[0]?.imageUrl, 'https://cdn.example.com/parasail.jpg');
    assert.match(items[0]?.priceText ?? '', /650\.000/);
    assert.equal(items[0]?.priceSuffix, 'cả nhóm');
    assert.equal(items[0]?.durationText, '15 phút');
    assert.equal(items[0]?.ratingText, '4.79');

    assert.equal(items[1]?.imageUrl, undefined);
    assert.equal(items[1]?.ratingText, undefined);
  });

  it('falls back to facts.services primaryImageUrl for COMPARISON matrix rows', () => {
    const items = extractServiceCards(
      {
        id: 'cmp-1',
        type: 'COMPARISON',
        status: 'AVAILABLE',
        facts: {
          services: [
            { id: svc1, name: 'SUP Mỹ Khê', primaryImageUrl: 'https://cdn.example.com/sup.webp' },
          ],
          matrix: [
            {
              serviceId: svc1,
              serviceName: 'SUP Mỹ Khê',
              partyTotal: 300000,
              durationMinutes: 90,
              rating: 4.8,
            },
          ],
        },
      },
      'en',
    );

    assert.equal(items.length, 1);
    assert.equal(items[0]?.imageUrl, 'https://cdn.example.com/sup.webp');
    assert.equal(items[0]?.durationText, '90 min');
    assert.equal(items[0]?.priceSuffix, 'for the group');
  });

  it('extracts SERVICE_DETAIL card with primaryImageUrl or imageUrls[0]', () => {
    const items = extractServiceCards(
      {
        id: 'detail-1',
        type: 'SERVICE_DETAIL',
        status: 'AVAILABLE',
        facts: {
          serviceId: svc1,
          name: 'Lặn san hô Hòn Sụp',
          primaryImageUrl: '/images/snorkel.jpg',
          durationMinutes: 120,
          averageRating: 4.9,
          priceBasis: 'ACTIVE_OPTION_PARTY_TOTAL',
          options: [{ partyTotal: 750000, slots: [{ id: 'slot-1' }] }],
        },
      },
      'vi',
    );

    assert.equal(items.length, 1);
    assert.equal(items[0]?.href, `/tour/${svc1}`);
    assert.equal(items[0]?.imageUrl, '/images/snorkel.jpg');
    assert.equal(items[0]?.durationText, '120 phút');
    assert.equal(items[0]?.ratingText, '4.9');
    assert.match(items[0]?.priceText ?? '', /750\.000/);

    const fallbackItems = extractServiceCards(
      {
        id: 'detail-2',
        type: 'SERVICE_DETAIL',
        status: 'AVAILABLE',
        facts: {
          serviceId: svc2,
          name: 'Kayak Bãi Rạng',
          imageUrls: ['data:image/png;base64,AAA', 'https://cdn.example.com/kayak.jpg'],
          price: 250000,
        },
      },
      'vi',
    );
    assert.equal(fallbackItems[0]?.imageUrl, 'https://cdn.example.com/kayak.jpg');
  });
});

describe('multi-item BOOKING_CONFIRMATION unified card', () => {
  const svc1 = '11111111-1111-4111-8111-111111111111';
  const svc2 = '22222222-2222-4222-8222-222222222222';

  const multiCard: AssistantCard = {
    id: 'multi-1',
    type: 'BOOKING_CONFIRMATION',
    status: 'CONFIRMATION_PENDING',
    facts: {
      cardId: 'card-multi',
      itemCount: 2,
      partyTotal: 2000000,
      items: [
        {
          serviceId: svc1,
          serviceName: 'Chèo SUP Mân Thái',
          optionName: 'Ca sáng',
          date: '2026-12-31T09:30',
          participants: 4,
          participantsPerPackage: [4],
          partyTotal: 1000000,
          weatherAssessment: { status: 'CAUTION', alertLevel: 'YELLOW' },
        },
        {
          serviceId: svc2,
          serviceName: 'Kayak Hoàng Hôn',
          optionName: 'Ca chiều',
          date: '2026-12-31T15:00',
          participants: 4,
          participantsPerPackage: [4],
          partyTotal: 1000000,
          weatherAssessment: { status: 'ACCEPTABLE', alertLevel: 'GREEN' },
        },
      ],
    },
  };

  it('extracts unified multi-item confirmation view in VI and EN', () => {
    const viewVi = extractBookingConfirmation(multiCard, 'vi');
    assert.ok(viewVi);
    assert.equal(viewVi.title, 'Thông tin đặt chỗ');
    assert.equal(viewVi.itemCount, 2);
    assert.equal(viewVi.items.length, 2);
    assert.equal(viewVi.items[0]?.href, `/tour/${svc1}`);
    assert.equal(viewVi.items[0]?.departureText, '2026-12-31 09:30');
    assert.equal(viewVi.items[0]?.weatherTone, 'yellow');
    assert.equal(viewVi.items[1]?.weatherTone, 'green');
    assert.match(viewVi.grandTotalText ?? '', /2\.000\.000/);

    const viewEn = extractBookingConfirmation(multiCard, 'en');
    assert.ok(viewEn);
    assert.equal(viewEn.title, 'Booking details');
    assert.equal(viewEn.items[0]?.participantsText, '4 guests');
    assert.match(viewEn.grandTotalText ?? '', /2,000,000/);
  });

  it('extracts unified confirmation view for single-item cards too and returns null for out_of_stock cards', () => {
    const singleView = extractBookingConfirmation(
      {
        id: 'single-1',
        type: 'BOOKING_CONFIRMATION',
        status: 'CONFIRMATION_PENDING',
        facts: {
          serviceId: svc1,
          serviceName: 'SUP',
          averageRating: 4.89,
          durationMinutes: 135,
          date: '2026-12-31T09:30',
          partyTotal: 1000000,
        },
      },
      'vi',
    );
    assert.ok(singleView);
    assert.equal(singleView.itemCount, 1);
    assert.equal(singleView.items[0]?.ratingText, '4.89');
    assert.equal(singleView.items[0]?.durationText, '135 phút');
    assert.equal(singleView.note, undefined);

    assert.equal(
      extractBookingConfirmation({ ...multiCard, status: 'out_of_stock' }, 'vi'),
      null,
    );
  });

  it('summarizes multi-item BOOKING_CONFIRMATION and single-item serviceName cleanly', () => {
    const multiSummary = summarizeAssistantCard(multiCard, 'vi');
    assert.ok(multiSummary);
    assert.equal(multiSummary.title, 'Thông tin đặt chỗ (2 dịch vụ)');
    assert.equal(multiSummary.rows.length, 3);
    assert.equal(multiSummary.rows[0]?.href, `/tour/${svc1}`);
    assert.equal(multiSummary.rows[2]?.label, 'Tổng cả đơn');

    const singleSummary = summarizeAssistantCard(
      {
        id: 'single-2',
        type: 'BOOKING_CONFIRMATION',
        status: 'CONFIRMATION_PENDING',
        facts: {
          serviceId: svc1,
          serviceName: 'Chèo SUP Mân Thái',
          optionName: 'Gói tiêu chuẩn',
          date: '2026-12-31T09:30',
          partyTotal: 1000000,
        },
      },
      'vi',
    );
    assert.ok(singleSummary);
    assert.equal(singleSummary.rows[0]?.label, 'Chèo SUP Mân Thái');
    assert.equal(singleSummary.rows[0]?.href, `/tour/${svc1}`);
    assert.equal(singleSummary.rows[1]?.label, 'Gói dịch vụ');
    assert.equal(singleSummary.rows[1]?.value, 'Gói tiêu chuẩn');
  });

  it('merges duplicate SERVICE_LIST cards on search turns and prunes them when BOOKING_CONFIRMATION is present while inheriting metadata', () => {
    const listA: AssistantCard = {
      id: 'list-a',
      type: 'SERVICE_LIST',
      status: 'AVAILABLE',
      facts: {
        candidates: [
          {
            service: {
              id: svc1,
              name: 'Chèo SUP Mân Thái – Go N Chill',
              primaryImageUrl: 'https://cdn.example.com/sup.jpg',
              durationMinutes: 135,
              averageRating: 4.89,
            },
            minimumPartyTotal: 300000,
          },
        ],
      },
    };
    const listB: AssistantCard = {
      id: 'list-b',
      type: 'SERVICE_LIST',
      status: 'AVAILABLE',
      facts: {
        candidates: [
          {
            service: {
              id: svc1,
              name: 'Chèo SUP Mân Thái – Go N Chill',
              primaryImageUrl: 'https://cdn.example.com/sup.jpg',
              durationMinutes: 135,
              averageRating: 4.89,
            },
            minimumPartyTotal: 300000,
          },
          {
            service: {
              id: svc2,
              name: 'Kayak kết hợp trải nghiệm biển – DNOA',
              primaryImageUrl: 'https://cdn.example.com/kayak.jpg',
              durationMinutes: 120,
              averageRating: 4.8,
            },
            minimumPartyTotal: 400000,
          },
        ],
      },
    };

    const mergedLists = prepareRegularDisplayCards([listA, listB], 'vi');
    assert.equal(mergedLists.length, 1);
    assert.equal(mergedLists[0]?.serviceCards.length, 2);
    assert.equal(mergedLists[0]?.serviceCards[0]?.id, svc1);
    assert.equal(mergedLists[0]?.serviceCards[1]?.id, svc2);

    const withBooking = prepareRegularDisplayCards([listA, listB, multiCard], 'vi');
    assert.equal(withBooking.length, 1);
    assert.equal(withBooking[0]?.card.type, 'BOOKING_CONFIRMATION');
    assert.equal(withBooking[0]?.bookingView?.items[0]?.imageUrl, 'https://cdn.example.com/sup.jpg');
    assert.equal(withBooking[0]?.bookingView?.items[0]?.ratingText, '4.89');
    assert.equal(withBooking[0]?.bookingView?.items[0]?.durationText, '135 phút');
    assert.equal(withBooking[0]?.bookingView?.items[1]?.imageUrl, 'https://cdn.example.com/kayak.jpg');
    assert.equal(withBooking[0]?.bookingView?.items[1]?.ratingText, '4.8');
    assert.equal(withBooking[0]?.bookingView?.items[1]?.durationText, '120 phút');
    assert.equal(withBooking[0]?.bookingView?.note, undefined);
  });

  test('localizes itinerary lifecycle and item weatherStatus instead of displaying raw enums', () => {
    const summaryVi = summarizeAssistantCard(
      {
        id: 'it-detail',
        type: 'ITINERARY',
        status: 'AVAILABLE',
        facts: {
          version: 3,
          lifecycle: 'ACTIVE',
          items: [
            { serviceName: 'Chèo SUP Mân Thái', weatherStatus: 'CAUTION' },
            { serviceName: 'Kayak DNOA', weatherStatus: 'ACCEPTABLE' },
          ],
          plan: { totalPrice: 2000000 },
        },
      },
      'vi',
    );

    const renderedValues = summaryVi?.rows.map((r) => r.value).join(' | ') ?? '';
    assert.match(renderedValues, /Đang áp dụng/);
    assert.match(renderedValues, /Vàng \(cần lưu ý\)/);
    assert.match(renderedValues, /Xanh \(phù hợp\)/);
    assert.doesNotMatch(renderedValues, /\bACTIVE\b|\bCAUTION\b|\bACCEPTABLE\b/);
  });
});
