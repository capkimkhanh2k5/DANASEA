import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

interface ManifestDoc {
  id: string;
  path: string;
  audience: string;
  locale: string;
  version: string;
  status: string;
  indexable: boolean;
  canonicalUrl: string | null;
  effectiveFrom: string | null;
  sectionIds?: string[];
}

interface ManifestRoot {
  schemaVersion: number;
  corpusVersion?: string;
  documents: ManifestDoc[];
}

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '../../../../..');
const legalPolicyPath = path.resolve(currentDir, '../LegalPolicyPage.tsx');
const manifestPath = path.resolve(repoRoot, 'DataRAG/manifest.json');

const TAB_TO_COMPONENT: Record<string, string> = {
  '/policy/terms': 'TermsDocument',
  '/policy/privacy': 'PrivacyDocument',
  '/policy/refund': 'RefundDocument',
  '/policy/safety': 'SafetyDocument',
  '/policy/conservation': 'ConservationDocument',
  '/policy/booking-guide': 'BookingGuideDocument',
  '/policy/about': 'AboutDocument',
};

function extractSectionIdsByBranch(source: string, componentName: string): { en: Set<string>; vi: Set<string> } {
  const fnMarker = `function ${componentName}(`;
  const start = source.indexOf(fnMarker);
  assert.notEqual(start, -1, `Missing component ${componentName} in LegalPolicyPage.tsx`);

  const nextFn = source.indexOf('\nfunction ', start + fnMarker.length);
  const block = nextFn === -1 ? source.slice(start) : source.slice(start, nextFn);

  const splitMarker = '\n  return (';
  const splitIdx = block.indexOf(splitMarker);
  assert.notEqual(splitIdx, -1, `Expected if (isEn) ... return (...) structure in ${componentName}`);

  const enBlock = block.slice(0, splitIdx);
  const viBlock = block.slice(splitIdx);

  const collectIds = (text: string): Set<string> => {
    const ids = new Set<string>();
    const regex = /<section\s+id="([^"]+)"/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      ids.add(match[1]);
    }
    return ids;
  };

  return { en: collectIds(enBlock), vi: collectIds(viBlock) };
}

describe('LegalPolicyPage — canonical anchors & POL P0 parity', () => {
  const source = fs.readFileSync(legalPolicyPath, 'utf8');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as ManifestRoot;

  it('keeps matching section anchor IDs in both EN and VI branches for every policy tab', () => {
    for (const [route, component] of Object.entries(TAB_TO_COMPONENT)) {
      const { en, vi } = extractSectionIdsByBranch(source, component);
      assert.ok(en.size > 0, `${route} (${component}) must declare at least one EN section id`);
      assert.deepEqual(
        [...en].sort(),
        [...vi].sort(),
        `${route} (${component}) EN and VI section anchors must match exactly`,
      );
    }
  });

  it('resolves every indexable customer manifest canonicalUrl#sectionId in both VI and EN DOM', () => {
    const indexableCustomerDocs = manifest.documents.filter(
      (doc) => doc.audience === 'customer' && doc.indexable,
    );
    assert.ok(indexableCustomerDocs.length >= 8, 'Expected at least 8 approved customer documents in pilot');

    for (const doc of indexableCustomerDocs) {
      assert.equal(doc.status, 'approved', `Indexable doc ${doc.id} (${doc.locale}) must be approved`);
      assert.notEqual(
        doc.id,
        'customer-privacy-account',
        'POL-08 / RAG-C17: customer-privacy-account must stay excluded from indexable set',
      );
      const canonicalUrl = doc.canonicalUrl ?? '';
      assert.ok(canonicalUrl.startsWith('/policy/'), `${doc.id} must have a /policy/... canonicalUrl`);
      assert.ok(doc.effectiveFrom, `${doc.id} (${doc.locale}) must declare effectiveFrom`);
      assert.ok(Array.isArray(doc.sectionIds) && doc.sectionIds.length > 0, `${doc.id} must list sectionIds`);

      const component = TAB_TO_COMPONENT[canonicalUrl];
      assert.ok(component, `Unknown canonicalUrl route ${canonicalUrl} for ${doc.id}`);

      const { en, vi } = extractSectionIdsByBranch(source, component);
      for (const sectionId of doc.sectionIds) {
        assert.ok(
          en.has(sectionId),
          `Missing EN anchor #${sectionId} on ${canonicalUrl} (${doc.id})`,
        );
        assert.ok(
          vi.has(sectionId),
          `Missing VI anchor #${sectionId} on ${canonicalUrl} (${doc.id})`,
        );
      }
    }
  });

  it('keeps unverified P0 claims out of LegalPolicyPage.tsx', () => {
    const bannedPatterns: Array<[string, RegExp]> = [
      ['unverified 15-minute hold (Vietnamese)', /(?:giữ chỗ|thanh toán)[\s\S]{0,60}15\s*phút|15\s*phút[\s\S]{0,40}(?:giữ chỗ|thanh toán)/i],
      ['unverified 15-minute hold (English)', /(?:hold|payment)[\s\S]{0,60}15\s*minutes|15\s*minutes[\s\S]{0,40}(?:hold|payment)/i],
      ['unverified 1.2m wave threshold', /1\.2\s*m\b/i],
      ['unverified 35 km/h wind threshold', /35\s*km\/h/i],
      ['unverified insurance policy code', /BV-DANASEA-2026/i],
      ['unverified PCI-DSS claim', /PCI-DSS\s*Level\s*1/i],
      ['unverified hotline number', /1900\s*8468/i],
      ['unverified 48-hour claim (Vietnamese)', /48 giờ làm việc/i],
      ['unverified 48-hour claim (English)', /48 business hours/i],
      ['unverified 12-month voucher validity (Vietnamese)', /voucher[\s\S]{0,60}12 tháng/i],
      ['unverified 12-month voucher validity (English)', /12 months/i],
    ];

    for (const [label, pattern] of bannedPatterns) {
      assert.equal(pattern.test(source), false, `Found banned P0 claim (${label}) in LegalPolicyPage.tsx`);
    }
  });
});
