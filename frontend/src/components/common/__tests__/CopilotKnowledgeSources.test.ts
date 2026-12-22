import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { extractCopilotKnowledgeSources, groupCopilotKnowledgeSources, scrollToKnowledgeAnchor } from '../../../utils/knowledgeSources.ts';

describe('Copilot knowledge citations and cold-load anchor helper', () => {
  it('builds role-scoped internal SOP and public policy pills safely', () => {
    const [vendorPill] = extractCopilotKnowledgeSources(
      {
        results: [{
          docId: 'vendor-departures-incidents',
          sectionId: 'check-in-and-no-shows',
          sectionTitle: 'Check-in và vắng mặt',
          canonicalUrl: '/vendor/sop/departures-incidents#check-in-and-no-shows',
          locale: 'vi',
          version: '1.0',
        }],
      },
      'vendor',
    );
    assert.equal(
      vendorPill?.href,
      '/vendor/knowledge/vendor-departures-incidents?locale=vi#check-in-and-no-shows',
    );
    assert.equal(vendorPill?.label, 'SOP · Check-in và vắng mặt');

    const [policyPill] = extractCopilotKnowledgeSources(
      {
        results: [{
          docId: 'customer-refund-support',
          sectionId: 'cancellation-preview',
          sectionTitle: 'Xem trước hoàn tiền',
          canonicalUrl: '/policy/refund#cancellation-preview',
          locale: 'vi',
          version: '1.0',
        }],
      },
      'admin',
    );
    assert.equal(policyPill?.href, '/policy/refund#cancellation-preview');
    assert.equal(policyPill?.label, 'Policy · Xem trước hoàn tiền');
  });

  it('rejects malformed slugs, invalid locales, and decodes hash anchors cleanly', () => {
    const pills = extractCopilotKnowledgeSources(
      {
        results: [
          {
            docId: 'admin-weather-vendor-reporting',
            sectionId: 'reporting-and-settlements',
            sectionTitle: 'Báo cáo và quyết toán',
            canonicalUrl: '/admin/sop/weather-vendor-reporting#reporting-and-settlements',
            locale: 'vi',
            version: '1.0',
          },
          {
            docId: 'admin-weather-vendor-reporting',
            sectionId: 'reporting-and-settlements',
            sectionTitle: 'Báo cáo và quyết toán (duplicate)',
            canonicalUrl: '/admin/sop/weather-vendor-reporting#reporting-and-settlements',
            locale: 'vi',
            version: '1.0',
          },
          {
            docId: '../bad',
            sectionId: 'reporting-and-settlements',
            sectionTitle: 'Bad',
            canonicalUrl: '/admin/bad#reporting-and-settlements',
            locale: 'vi',
            version: '1.0',
          },
          {
            docId: 'admin-weather-vendor-reporting',
            sectionId: 'reporting-and-settlements',
            sectionTitle: 'Unsupported locale',
            locale: 'fr',
            version: '1.0',
          },
        ],
      },
      'admin',
    );
    assert.equal(pills.length, 1);
    assert.equal(pills[0]?.href, '/admin/knowledge/admin-weather-vendor-reporting?locale=vi#reporting-and-settlements');
    assert.equal(pills[0]?.label, 'SOP · Báo cáo và quyết toán');

    let scrolledId = '';
    const ok = scrollToKnowledgeAnchor('#reporting%2Dand-settlements', (id) => ({
      scrollIntoView: () => {
        scrolledId = id;
      },
    }));
    assert.equal(ok, true);
    assert.equal(scrolledId, 'reporting-and-settlements');
    assert.equal(scrollToKnowledgeAnchor('#missing-anchor', () => null), false);
    assert.equal(scrollToKnowledgeAnchor('#bad%', (id) => {
      assert.equal(id, 'bad%');
      return null;
    }), false);
  });

  it('groups multiple sections from the same document without duplicating SOP prefix', () => {
    const groups = groupCopilotKnowledgeSources(
      {
        results: [
          {
            docId: 'vendor-departures-incidents',
            sectionId: 'interruptions-and-urgent',
            title: 'SOP Vendor · Xử lý gián đoạn khởi hành',
            sectionTitle: 'Ngừng khởi hành hoặc hỗ trợ khẩn cấp',
            canonicalUrl: '/vendor/sop/departures-incidents#interruptions-and-urgent',
            locale: 'vi',
            version: '1.0',
          },
          {
            docId: 'vendor-departures-incidents',
            sectionId: 'before-opening-or-changing',
            title: 'SOP Vendor · Xử lý gián đoạn khởi hành',
            sectionTitle: 'Trước khi mở hoặc đổi lịch khởi hành',
            canonicalUrl: '/vendor/sop/departures-incidents#before-opening-or-changing',
            locale: 'vi',
            version: '1.0',
          },
          {
            docId: 'customer-weather-reschedule',
            sectionId: 'weather-or-operator-impact',
            title: 'Đổi lịch khi thời tiết hoặc nhà điều hành ảnh hưởng',
            sectionTitle: 'Khi thời tiết xấu',
            canonicalUrl: '/policy/weather-reschedule#weather-or-operator-impact',
            locale: 'vi',
            version: '1.0',
          },
        ],
      },
      'vendor',
    );
    assert.equal(groups.length, 2);
    assert.equal(groups[0]?.label, 'SOP Vendor · Xử lý gián đoạn khởi hành');
    assert.equal(
      groups[0]?.href,
      '/vendor/knowledge/vendor-departures-incidents?locale=vi#interruptions-and-urgent',
    );
    assert.deepEqual(groups[0]?.sectionTitles, [
      'Ngừng khởi hành hoặc hỗ trợ khẩn cấp',
      'Trước khi mở hoặc đổi lịch khởi hành',
    ]);
    assert.equal(groups[1]?.label, 'Policy · Đổi lịch khi thời tiết hoặc nhà điều hành ảnh hưởng');
    assert.equal(groups[1]?.href, '/policy/weather-reschedule#weather-or-operator-impact');
  });
});
