import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidUuid,
  parseMessageAttachment,
  resolveAttachmentDetailUrl,
} from '../messageAttachment.ts';

const SAMPLE_SERVICE_UUID = 'dab42f5f-e61d-5ebf-811d-34ab8d293143';
const SAMPLE_ORDER_UUID = '00010000-0000-0000-0000-000000000042';

describe('messageAttachment parser & URL resolver', () => {
  it('parses service attachment with real UUID and builds a valid /tour/<uuid> URL', () => {
    const raw = `[Về Dịch vụ: Câu mực đêm có bữa tối – DaNaFi (ID: ${SAMPLE_SERVICE_UUID})]\nTư vấn giúp mình tour này`;
    const { attachment, text } = parseMessageAttachment(raw);

    assert.ok(attachment);
    assert.equal(attachment.type, 'SERVICE');
    assert.equal(attachment.title, 'Câu mực đêm có bữa tối – DaNaFi');
    assert.equal(attachment.id, SAMPLE_SERVICE_UUID);
    assert.equal(attachment.code, '#SRV-DAB42F5F');
    assert.equal(text, 'Tư vấn giúp mình tour này');
    assert.equal(resolveAttachmentDetailUrl(attachment), `/tour/${SAMPLE_SERVICE_UUID}`);
  });

  it('routes order attachments to /profile/orders instead of 404 /customer/orders', () => {
    const raw = `[Đính kèm Đơn hàng: Lặn ngắm san hô (ID: ${SAMPLE_ORDER_UUID})]\nKiểm tra trạng thái giúp mình`;
    const { attachment, text } = parseMessageAttachment(raw);

    assert.ok(attachment);
    assert.equal(attachment.type, 'ORDER');
    assert.equal(attachment.id, SAMPLE_ORDER_UUID);
    assert.equal(attachment.code, '#ORD-00010042');
    assert.equal(text, 'Kiểm tra trạng thái giúp mình');
    assert.equal(resolveAttachmentDetailUrl(attachment), `/profile/orders?orderId=${SAMPLE_ORDER_UUID}`);
  });

  it('never emits a broken /tour/SRV-... link for legacy non-UUID display codes', () => {
    const raw = '[Về Dịch vụ: Câu mực đêm (ID: #SRV-DAB42F5F)]\nGiới thiệu tour này';
    const { attachment } = parseMessageAttachment(raw);

    assert.ok(attachment);
    assert.equal(attachment.type, 'SERVICE');
    assert.equal(attachment.code, '#SRV-DAB42F5F');
    assert.equal(isValidUuid(attachment.id), false);
    assert.equal(resolveAttachmentDetailUrl(attachment), undefined);
  });

  it('reconstructs deterministic seed UUIDs from legacy display codes when possible', () => {
    const raw = '[Về Dịch vụ: Tour biển (ID: #SRV-00010042)]\nGiá bao nhiêu?';
    const { attachment } = parseMessageAttachment(raw);

    assert.ok(attachment);
    assert.equal(attachment.id, '00010000-0000-0000-0000-000000000042');
    assert.equal(resolveAttachmentDetailUrl(attachment), '/tour/00010000-0000-0000-0000-000000000042');
  });

  it('returns plain text untouched when no bracketed attachment prefix exists', () => {
    const { attachment, text } = parseMessageAttachment('Ngày mai biển Mỹ Khê có đẹp không?');
    assert.equal(attachment, null);
    assert.equal(text, 'Ngày mai biển Mỹ Khê có đẹp không?');
  });
});
