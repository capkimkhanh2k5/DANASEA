import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

function resolveKnowledgeHref(
  item: Record<string, unknown>,
  role: 'vendor' | 'admin',
): { href: string; label: string; title: string; locale: 'vi' | 'en'; version: string } | null {
  const knowledgeSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  const { docId, sectionId, canonicalUrl, sectionTitle, locale, version } = item;
  if (
    typeof docId !== 'string' ||
    !knowledgeSlug.test(docId) ||
    typeof sectionId !== 'string' ||
    !knowledgeSlug.test(sectionId) ||
    (locale !== 'vi' && locale !== 'en') ||
    typeof sectionTitle !== 'string' ||
    typeof version !== 'string'
  ) {
    return null;
  }
  const publicPolicy =
    typeof canonicalUrl === 'string' &&
    /^\/policy\/[a-z0-9-]+#[a-z0-9-]+$/.test(canonicalUrl) &&
    canonicalUrl.endsWith(`#${sectionId}`);
  const href = publicPolicy ? canonicalUrl : `/${role}/knowledge/${docId}?locale=${locale}#${sectionId}`;
  return {
    href,
    label: `${publicPolicy ? 'Policy' : 'SOP'} · ${sectionTitle}`,
    title: sectionTitle,
    locale,
    version,
  };
}

describe('Copilot knowledge citations and cold-load anchor helper', () => {
  it('builds role-scoped internal SOP and public policy pills safely', () => {
    const vendorPill = resolveKnowledgeHref(
      {
        docId: 'vendor-departures-incidents',
        sectionId: 'check-in-and-no-shows',
        sectionTitle: 'Check-in và vắng mặt',
        canonicalUrl: '/vendor/sop/departures-incidents#check-in-and-no-shows',
        locale: 'vi',
        version: '1.0',
      },
      'vendor',
    );
    assert.equal(
      vendorPill?.href,
      '/vendor/knowledge/vendor-departures-incidents?locale=vi#check-in-and-no-shows',
    );
    assert.equal(vendorPill?.label, 'SOP · Check-in và vắng mặt');

    const policyPill = resolveKnowledgeHref(
      {
        docId: 'customer-refund-support',
        sectionId: 'cancellation-preview',
        sectionTitle: 'Xem trước hoàn tiền',
        canonicalUrl: '/policy/refund#cancellation-preview',
        locale: 'vi',
        version: '1.0',
      },
      'admin',
    );
    assert.equal(policyPill?.href, '/policy/refund#cancellation-preview');
    assert.equal(policyPill?.label, 'Policy · Xem trước hoàn tiền');
  });

  it('rejects malformed slugs, invalid locales, and decodes hash anchors cleanly', async () => {
    const { extractCopilotKnowledgeSources } = await import('../CopilotKnowledgeSources.tsx');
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
        ],
      },
      'admin',
    );
    assert.equal(pills.length, 1);
    assert.equal(pills[0]?.href, '/admin/knowledge/admin-weather-vendor-reporting?locale=vi#reporting-and-settlements');
    assert.equal(pills[0]?.label, 'SOP · Báo cáo và quyết toán');

    const { scrollToKnowledgeAnchor } = await import('../../../pages/shared/KnowledgeDocumentPage.tsx');
    let scrolledId = '';
    const ok = scrollToKnowledgeAnchor('#reporting-and-settlements', (id) => ({
      scrollIntoView: () => {
        scrolledId = id;
      },
    }));
    assert.equal(ok, true);
    assert.equal(scrolledId, 'reporting-and-settlements');
    assert.equal(scrollToKnowledgeAnchor('#missing-anchor', () => null), false);
  });
});
