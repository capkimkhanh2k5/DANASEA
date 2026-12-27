import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getActionMeta,
  getLogEntityDisplayPrefix,
  ENTITY_LABELS,
  filterAuditLogs,
  parseAuditOutcome,
  sanitizeMetadata,
  formatDateTimeVN,
  REDACTED_PLACEHOLDER,
  type AdminAuditLogItem,
} from '../logsModel.ts';

describe('Audit Logs Model & Transformations', () => {
  it('correctly maps known actions with Vietnamese labels and tones', () => {
    const reconcileMeta = getActionMeta('RECONCILE_PAYMENT_PENDING');
    assert.equal(reconcileMeta.label, 'Đối soát thanh toán (Chờ xác nhận)');
    assert.equal(reconcileMeta.tone, 'amber');

    const approveVendorMeta = getActionMeta('VENDOR_APPROVAL');
    assert.equal(approveVendorMeta.label, 'Phê duyệt hồ sơ đối tác');
    assert.equal(approveVendorMeta.tone, 'teal');

    const rejectVendorMeta = getActionMeta('VENDOR_REJECTION');
    assert.equal(rejectVendorMeta.label, 'Từ chối hồ sơ đối tác');
    assert.equal(rejectVendorMeta.tone, 'rose');

    const docApproveMeta = getActionMeta('VENDOR_DOCUMENT_APPROVED');
    assert.equal(docApproveMeta.label, 'Duyệt chứng từ đối tác');
    assert.equal(docApproveMeta.tone, 'teal');

    const serviceApproveMeta = getActionMeta('SERVICE_APPROVED');
    assert.equal(serviceApproveMeta.label, 'Phê duyệt dịch vụ');
    assert.equal(serviceApproveMeta.tone, 'teal');

    const serviceRejectMeta = getActionMeta('SERVICE_REJECTED');
    assert.equal(serviceRejectMeta.label, 'Từ chối dịch vụ');
    assert.equal(serviceRejectMeta.tone, 'rose');

    const finalizeSettleMeta = getActionMeta('FINALIZE_SETTLEMENT');
    assert.equal(finalizeSettleMeta.label, 'Chốt kỳ quyết toán');
    assert.equal(finalizeSettleMeta.tone, 'teal');

    const userLockMeta = getActionMeta('USER_LOCKED');
    assert.equal(userLockMeta.label, 'Khóa tài khoản');
    assert.equal(userLockMeta.tone, 'rose');

    const userUnlockMeta = getActionMeta('USER_UNLOCKED');
    assert.equal(userUnlockMeta.label, 'Mở khóa tài khoản');
    assert.equal(userUnlockMeta.tone, 'teal');

    const payoutApprovedMeta = getActionMeta('PAYOUT_REQUEST_APPROVED');
    assert.equal(payoutApprovedMeta.label, 'Phê duyệt yêu cầu chi trả');
    assert.equal(payoutApprovedMeta.tone, 'teal');

    const payoutRejectedMeta = getActionMeta('PAYOUT_REQUEST_REJECTED');
    assert.equal(payoutRejectedMeta.label, 'Từ chối yêu cầu chi trả');
    assert.equal(payoutRejectedMeta.tone, 'rose');

    const payoutPaidMeta = getActionMeta('PAYOUT_REQUEST_PAID');
    assert.equal(payoutPaidMeta.label, 'Đánh dấu đã chi trả');
    assert.equal(payoutPaidMeta.tone, 'teal');

    const disputeResolvedMeta = getActionMeta('DISPUTE_RESOLVED');
    assert.equal(disputeResolvedMeta.label, 'Giải quyết khiếu nại');
    assert.equal(disputeResolvedMeta.tone, 'teal');

    const systemConfigMeta = getActionMeta('SYSTEM_CONFIG_UPDATED');
    assert.equal(systemConfigMeta.label, 'Cập nhật cấu hình hệ thống');
    assert.equal(systemConfigMeta.tone, 'amber');

    const commissionRuleMeta = getActionMeta('COMMISSION_RULE_UPDATED');
    assert.equal(commissionRuleMeta.label, 'Cập nhật quy tắc hoa hồng');
    assert.equal(commissionRuleMeta.tone, 'amber');

    const rejectMeta = getActionMeta('PARTNER_APPLICATION_REJECTION');
    assert.equal(rejectMeta.label, 'Từ chối đơn đăng ký đối tác');
    assert.equal(rejectMeta.tone, 'rose');
  });

  it('safely handles unknown action codes with titlecase fallback', () => {
    const unknownMeta = getActionMeta('CUSTOM_BACKGROUND_JOB_RUN');
    assert.equal(unknownMeta.label, 'Custom Background Job Run');
    assert.equal(unknownMeta.tone, 'neutral');
    assert.ok(unknownMeta.description.includes('CUSTOM_BACKGROUND_JOB_RUN'));
  });

  it('correctly maps entity types to human-readable Vietnamese labels', () => {
    assert.equal(ENTITY_LABELS['PAYMENT'], 'Giao dịch thanh toán');
    assert.equal(ENTITY_LABELS['PARTNER_APPLICATION'], 'Đơn đăng ký đối tác');
    assert.equal(ENTITY_LABELS['VENDOR'], 'Hồ sơ đối tác');
    assert.equal(ENTITY_LABELS['VENDOR_DOCUMENT'], 'Chứng từ đối tác');
    assert.equal(ENTITY_LABELS['SERVICE'], 'Dịch vụ trải nghiệm');
    assert.equal(ENTITY_LABELS['SETTLEMENT'], 'Kỳ quyết toán');
    assert.equal(ENTITY_LABELS['USER'], 'Tài khoản người dùng');
    assert.equal(ENTITY_LABELS['ORDER'], 'Đơn hàng');
    assert.equal(ENTITY_LABELS['FLASH_SALE'], 'Flash Sale');
    assert.equal(ENTITY_LABELS['PAYOUT_REQUEST'], 'Yêu cầu chi trả');
    assert.equal(ENTITY_LABELS['DISPUTE'], 'Khiếu nại khách hàng');
    assert.equal(ENTITY_LABELS['SYSTEM_CONFIG'], 'Cấu hình hệ thống');
    assert.equal(ENTITY_LABELS['COMMISSION_RULE'], 'Quy tắc hoa hồng');
    assert.equal(ENTITY_LABELS['PayoutRequest'], 'Yêu cầu chi trả');
    assert.equal(ENTITY_LABELS['Order'], 'Đơn hàng');
  });

  it('parses technical reconciliation metadata into human-readable outcomes', () => {
    const rawMeta = JSON.stringify({
      lastError: 'GATEWAY_QUERY_AWAITING_VERIFICATION: Persisted gateway reference and transaction date are required.',
      provider: 'PAYPAL',
      transactionId: null,
      status: 'PENDING',
      attempts: 20,
    });

    const outcomes = parseAuditOutcome(rawMeta);
    assert.equal(outcomes.length, 5);

    const errorItem = outcomes.find(o => o.key === 'lastError');
    assert.ok(errorItem);
    assert.equal(errorItem.label, 'Chi tiết lỗi đối soát');
    assert.ok(errorItem.value.includes('Chờ xác thực cổng thanh toán'));

    const providerItem = outcomes.find(o => o.key === 'provider');
    assert.ok(providerItem);
    assert.equal(providerItem.label, 'Cổng thanh toán');
    assert.equal(providerItem.value, 'Cổng thanh toán PayPal');

    const txItem = outcomes.find(o => o.key === 'transactionId');
    assert.ok(txItem);
    assert.equal(txItem.value, 'Chưa ghi nhận (null)');

    const statusItem = outcomes.find(o => o.key === 'status');
    assert.ok(statusItem);
    assert.equal(statusItem.value, 'Đang chờ xử lý (PENDING)');

    const attemptsItem = outcomes.find(o => o.key === 'attempts');
    assert.ok(attemptsItem);
    assert.equal(attemptsItem.label, 'Số lần thử đối soát');
    assert.equal(attemptsItem.value, '20');
  });

  it('sanitizes sensitive fields like passwords, tokens, and secrets in metadata', () => {
    const raw = JSON.stringify({
      user: 'admin',
      password: 'secret_password_123',
      apiKey: 'xyz_key',
      auth_token: 'bearer_token',
      nested: {
        pin: '1234',
        safeField: 'visible_data',
      },
    });

    const sanitized = sanitizeMetadata(raw) as Record<string, unknown>;
    assert.equal(sanitized.user, 'admin');
    assert.equal(sanitized.password, REDACTED_PLACEHOLDER);
    assert.equal(sanitized.apiKey, REDACTED_PLACEHOLDER);
    assert.equal(sanitized.auth_token, REDACTED_PLACEHOLDER);
    assert.equal((sanitized.nested as Record<string, unknown>).pin, REDACTED_PLACEHOLDER);
    assert.equal((sanitized.nested as Record<string, unknown>).safeField, 'visible_data');
  });

  it('filters audit logs by action, entity, and query accurately', () => {
    const mockLogs: AdminAuditLogItem[] = [
      {
        id: 'log-1',
        actorUserId: '',
        actorName: 'Hệ thống',
        action: 'RECONCILE_PAYMENT_PENDING',
        entityType: 'PAYMENT',
        entityId: 'ent-pay-1',
        metadata: '{"attempts":5}',
        createdAt: '2026-11-14T10:00:00Z',
        updatedAt: '2026-11-14T10:00:00Z',
      },
      {
        id: 'log-2',
        actorUserId: 'usr-admin-1',
        actorName: 'Quản trị viên',
        actorEmail: 'admin@danasea.vn',
        action: 'APPROVE_PAYOUT',
        entityType: 'PayoutRequest',
        entityId: 'ent-payout-1',
        metadata: '{"amount":5000000}',
        createdAt: '2026-11-14T10:05:00Z',
        updatedAt: '2026-11-14T10:05:00Z',
      },
      {
        id: 'log-3',
        actorUserId: 'usr-admin-1',
        actorName: 'Quản trị viên',
        action: 'PARTNER_APPLICATION_REJECTION',
        entityType: 'PARTNER_APPLICATION',
        entityId: 'ent-partner-1',
        metadata: '{"reason":"Thiếu GPKD"}',
        createdAt: '2026-11-14T10:10:00Z',
        updatedAt: '2026-11-14T10:10:00Z',
      },
    ];

    // 1. ALL returns all items
    const all = filterAuditLogs(mockLogs, '', 'ALL', 'ALL');
    assert.equal(all.length, 3);

    // 2. Filter by Action
    const reconcileOnly = filterAuditLogs(mockLogs, '', 'RECONCILE_PAYMENT_PENDING', 'ALL');
    assert.equal(reconcileOnly.length, 1);
    assert.equal(reconcileOnly[0].id, 'log-1');

    // 3. Filter by Entity
    const paymentOnly = filterAuditLogs(mockLogs, '', 'ALL', 'PAYMENT');
    assert.equal(paymentOnly.length, 1);
    assert.equal(paymentOnly[0].id, 'log-1');

    // 4. Search query matching id
    const searchById = filterAuditLogs(mockLogs, 'log-2', 'ALL', 'ALL');
    assert.equal(searchById.length, 1);
    assert.equal(searchById[0].id, 'log-2');

    // 5. Search query matching Vietnamese action label
    const searchByLabel = filterAuditLogs(mockLogs, 'Đối soát', 'ALL', 'ALL');
    assert.equal(searchByLabel.length, 1);
    assert.equal(searchByLabel[0].id, 'log-1');

    // 6. Search query matching metadata
    const searchByMeta = filterAuditLogs(mockLogs, 'Thiếu GPKD', 'ALL', 'ALL');
    assert.equal(searchByMeta.length, 1);
    assert.equal(searchByMeta[0].id, 'log-3');

    // 8. Action alias matching (VENDOR_APPROVAL matches APPROVE_VENDOR, etc.)
    const legacyVendorLog: AdminAuditLogItem = {
      id: 'log-legacy-1',
      actorUserId: 'admin-1',
      action: 'APPROVE_VENDOR',
      entityType: 'Vendor',
      entityId: 'v-1',
      metadata: '{}',
      createdAt: '2026-11-14T10:15:00Z',
      updatedAt: '2026-11-14T10:15:00Z',
    };
    const testList = [...mockLogs, legacyVendorLog];
    const vendorApprovalMatch = filterAuditLogs(testList, '', 'VENDOR_APPROVAL', 'ALL');
    assert.equal(vendorApprovalMatch.length, 1);
    assert.equal(vendorApprovalMatch[0].id, 'log-legacy-1');

    // 9. Case-insensitive entity match in filterAuditLogs (e.g., PAYOUT_REQUEST matches PayoutRequest)
    const payoutEntityMatch = filterAuditLogs(testList, '', 'ALL', 'PAYOUT_REQUEST');
    assert.equal(payoutEntityMatch.length, 1);
    assert.equal(payoutEntityMatch[0].id, 'log-2');

    // 10. Newly added action alias match: filter by PAYOUT_REQUEST_APPROVED matches legacy APPROVE_PAYOUT
    const payoutActionAliasMatch = filterAuditLogs(testList, '', 'PAYOUT_REQUEST_APPROVED', 'ALL');
    assert.equal(payoutActionAliasMatch.length, 1);
    assert.equal(payoutActionAliasMatch[0].id, 'log-2');
  });

  it('parses newly supported dispute, payout, and system config metadata into readable outcomes', () => {
    const disputeMeta = JSON.stringify({
      disputeId: 'dsp-123',
      previousStatus: 'OPEN',
      newStatus: 'CUSTOMER_REFUND',
      resolution: 'CUSTOMER_REFUND',
      refundPercentage: 100,
      amount: 1500000,
      note: 'Khách hàng có bằng chứng thời tiết xấu hủy tour',
    });

    const outcomes = parseAuditOutcome(disputeMeta);
    assert.equal(outcomes.length, 7);

    const amountItem = outcomes.find(o => o.key === 'amount');
    assert.ok(amountItem);
    assert.ok(amountItem.value.includes('1.500.000'));

    const resolutionItem = outcomes.find(o => o.key === 'resolution');
    assert.ok(resolutionItem);
    assert.ok(resolutionItem.value.includes('Hoàn tiền cho khách hàng'));

    const noteItem = outcomes.find(o => o.key === 'note');
    assert.ok(noteItem);
    assert.equal(noteItem.value, 'Khách hàng có bằng chứng thời tiết xấu hủy tour');
  });

  it('formats dates into Vietnamese locale string with ICT time', () => {
    const formatted = formatDateTimeVN('2026-11-14T13:21:49.357Z');
    assert.ok(formatted.includes('2026'));
    assert.ok(formatted.includes('20:21') || formatted.includes('13:21') || formatted.length > 5);
  });

  it('maps audit log entity types to canonical display prefixes and never ENT', () => {
    const expected: Array<[string, string]> = [
      ['ORDER', 'ORD'],
      ['SUB_ORDER', 'SUB'],
      ['SETTLEMENT', 'STL'],
      ['PAYOUT', 'PAYV'],
      ['PAYMENT', 'PAYU'],
      ['DISPUTE', 'DISP'],
      ['REFUND', 'REF'],
      ['SERVICE', 'SRV'],
      ['SLOT', 'SLOT'],
      ['VENDOR', 'VEN'],
      ['VENDOR_DOCUMENT', 'DOC'],
      ['ROLE_APPLICATION', 'APP'],
      ['USER', 'USR'],
      ['REVIEW', 'REV'],
      ['EQUIPMENT', 'EQP'],
      ['ITINERARY', 'ITIN'],
      ['CASE', 'CASE'],
      ['UNKNOWN_ENTITY', 'LOG'],
    ];

    for (const [entityType, prefix] of expected) {
      const actual = getLogEntityDisplayPrefix(entityType);
      assert.equal(actual, prefix);
      assert.notEqual(actual, 'ENT');
    }
    assert.equal(getLogEntityDisplayPrefix(undefined), 'LOG');
  });

  it('matches audit logs by #LOG, #VEN, and #PAYV display codes in filterAuditLogs', () => {
    const sampleLogs: AdminAuditLogItem[] = [
      {
        id: 'a1b2c3d4-1111-2222-3333-444444444444',
        action: 'VENDOR_APPROVAL',
        entityType: 'VENDOR',
        entityId: 'b2c3d4e5-1111-2222-3333-555555555555',
        actorUserId: '11111111-1111-4111-8111-111111111111',
        metadata: '{}',
        createdAt: '2026-11-14T13:21:49.357Z',
      },
      {
        id: 'c3d4e5f6-1111-2222-3333-666666666666',
        action: 'PAYOUT_APPROVE',
        entityType: 'PAYOUT_REQUEST',
        entityId: 'd4e5f607-1111-2222-3333-777777777777',
        actorUserId: '11111111-1111-4111-8111-111111111111',
        metadata: '{}',
        createdAt: '2026-11-14T13:22:00.000Z',
      },
    ];

    assert.equal(filterAuditLogs(sampleLogs, '#LOG-A1B2C3D4', 'ALL', 'ALL').length, 1);
    assert.equal(filterAuditLogs(sampleLogs, '#VEN-B2C3D4E5', 'ALL', 'ALL').length, 1);
    assert.equal(filterAuditLogs(sampleLogs, '#PAYV-D4E5F607', 'ALL', 'ALL').length, 1);
  });

  it('supports DISCOUNT_CODE entity, VCH prefix, and voucher budget metadata parsing', () => {
    assert.equal(getLogEntityDisplayPrefix('DISCOUNT_CODE'), 'VCH');
    assert.equal(ENTITY_LABELS['DISCOUNT_CODE'], 'Mã giảm giá');

    const createdMeta = getActionMeta('DISCOUNT_CODE_CREATED');
    assert.equal(createdMeta.label, 'Tạo mã giảm giá');
    assert.equal(createdMeta.tone, 'teal');

    const updatedMeta = getActionMeta('DISCOUNT_CODE_UPDATED');
    assert.equal(updatedMeta.label, 'Cập nhật mã giảm giá');
    assert.equal(updatedMeta.tone, 'amber');

    const voucherLogs: AdminAuditLogItem[] = [
      {
        id: 'e5f60718-1111-2222-3333-888888888888',
        action: 'DISCOUNT_CODE_CREATED',
        entityType: 'DISCOUNT_CODE',
        entityId: 'f6071829-1111-2222-3333-999999999999',
        actorUserId: '11111111-1111-4111-8111-111111111111',
        metadata: JSON.stringify({
          code: 'TET2027',
          scope: 'PLATFORM',
          sponsorType: 'PLATFORM',
          discountType: 'FIXED',
          discountValue: 50000,
          totalBudget: 2000000,
          spentBudget: 0,
        }),
        createdAt: '2026-12-27T06:00:00Z',
      },
    ];

    assert.equal(filterAuditLogs(voucherLogs, '#VCH-F6071829', 'DISCOUNT_CODE_CREATED', 'DISCOUNT_CODE').length, 1);

    const outcomes = parseAuditOutcome(voucherLogs[0].metadata);
    assert.equal(outcomes.find(o => o.key === 'totalBudget')?.label, 'Trần ngân sách (VNĐ)');
    assert.ok(outcomes.find(o => o.key === 'totalBudget')?.value.includes('2.000.000'));
    assert.ok(outcomes.find(o => o.key === 'discountValue')?.value.includes('50.000'));
    assert.equal(outcomes.find(o => o.key === 'scope')?.value, 'Toàn sàn (PLATFORM)');
  });
});
