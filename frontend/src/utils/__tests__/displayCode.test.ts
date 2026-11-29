import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { 
  formatDisplayCode, 
  matchesDisplayCodeOrId, 
  formatTextWithDisplayCodes,
  resolveDisplayCodeToUuid,
  translateDisplayCodesToUuids,
} from '../displayCode.ts';

describe('displayCode — formatDisplayCode standardizer', () => {
  test('formats seed dispute UUID to DISP code with tail preservation', () => {
    assert.equal(
      formatDisplayCode('77777777-7777-7777-7777-777777777704', 'DISP'),
      'DISP-77777704'
    );
    assert.equal(
      formatDisplayCode('77777777-7777-7777-7777-777777777701', 'DISP'),
      'DISP-77777701'
    );
  });

  test('formats seed orders and payouts accurately', () => {
    assert.equal(
      formatDisplayCode('00010000-0000-0000-0000-000000000036', 'ORD'),
      'ORD-00010036'
    );
    assert.equal(
      formatDisplayCode('00010000-0000-0000-0000-000000000042', 'ORD'),
      'ORD-00010042'
    );
    assert.equal(
      formatDisplayCode('00020000-0000-0000-0000-000000000042', 'SUB'),
      'SUB-00020042'
    );
    assert.equal(
      formatDisplayCode('00060000-0000-0000-0000-000000000001', 'PAYV'),
      'PAYV-00060001'
    );
    assert.equal(
      formatDisplayCode('00080000-0000-0000-0000-000000000005', 'PAYU'),
      'PAYU-00080005'
    );
    assert.equal(
      formatDisplayCode('eeeeeeee-eeee-eeee-eeee-eeeeeeee0401', 'SLOT'),
      'SLOT-EEEE0401'
    );
    assert.equal(
      formatDisplayCode('eeeeeeee-eeee-eeee-eeee-eeeeeeee0001', 'ITIN'),
      'ITIN-EEEE0001'
    );
    assert.equal(
      formatDisplayCode('12345678-abcd-ef01-2345-6789abcdef01', 'EQP'),
      'EQP-12345678'
    );
    assert.equal(
      formatDisplayCode('12345678-abcd-ef01-2345-6789abcdef01', 'CUST'),
      'USR-12345678'
    );
    assert.equal(
      formatDisplayCode('12345678-abcd-ef01-2345-6789abcdef01', 'EQ'),
      'EQP-12345678'
    );
    assert.equal(
      formatDisplayCode('99999999-9999-9999-9999-999999999992', 'SUB'),
      'SUB-99999992'
    );
  });

  test('matchesDisplayCodeOrId matches both raw UUID and display codes', () => {
    const rawUuid = '00010000-0000-0000-0000-000000000042';
    assert.equal(matchesDisplayCodeOrId(rawUuid, rawUuid, 'ORD'), true);
    assert.equal(matchesDisplayCodeOrId('ORD-00010042', rawUuid, 'ORD'), true);
    assert.equal(matchesDisplayCodeOrId('#ORD-00010042', rawUuid, 'ORD'), true);
    assert.equal(matchesDisplayCodeOrId('#ord-00010042', rawUuid, 'ORD'), true);
    assert.equal(matchesDisplayCodeOrId('ORD-99999999', rawUuid, 'ORD'), false);
  });

  test('formatTextWithDisplayCodes transforms raw UUID in message or title', () => {
    const text = 'trạng thái đơn hàng 00010000-0000-0000-0000-000000000042';
    assert.equal(
      formatTextWithDisplayCodes(text),
      'trạng thái đơn hàng #ORD-00010042'
    );
  });

  test('formatTextWithDisplayCodes infers entity prefix from Vietnamese/English context for random UUIDs', () => {
    assert.equal(
      formatTextWithDisplayCodes('Thông tin chi tiết về ca này (ID: 85e6bffc-1234-4abc-9def-0123456789ab)'),
      'Thông tin chi tiết về ca này (ID: #SLOT-85E6BFFC)'
    );
    assert.equal(
      formatTextWithDisplayCodes('Mã đơn phụ: ec938b9f-1234-4abc-9def-0123456789ab'),
      'Mã đơn phụ: #SUB-EC938B9F'
    );
    assert.equal(
      formatTextWithDisplayCodes('Dịch vụ 088d874c-a61e-5b58-a7a9-497f32a56901 đang mở bán'),
      'Dịch vụ #SRV-088D874C đang mở bán'
    );
    assert.equal(
      formatTextWithDisplayCodes('Hồ sơ khiếu nại 9f12a3b4-1234-4abc-9def-0123456789ab'),
      'Hồ sơ khiếu nại #DISP-9F12A3B4'
    );
  });

  test('formats random standard UUID v4 cleanly', () => {
    assert.equal(
      formatDisplayCode('1a5e9f3e-cbae-5840-8c20-1f7d8abeb2b0', 'DISP'),
      'DISP-1A5E9F3E'
    );
  });

  test('formats custom prefixes like SLOT, DOC, VEN (and canonicalizes legacy VND)', () => {
    assert.equal(
      formatDisplayCode('12345678-abcd-ef01-2345-6789abcdef01', 'SLOT'),
      'SLOT-12345678'
    );
    assert.equal(
      formatDisplayCode('87654321-abcd-ef01-2345-6789abcdef01', 'DOC'),
      'DOC-87654321'
    );
    assert.equal(
      formatDisplayCode('11111111-1111-1111-1111-111111111111', 'VEN'),
      'VEN-11111111'
    );
    assert.equal(
      formatDisplayCode('11111111-1111-1111-1111-111111111111', 'VND'),
      'VEN-11111111'
    );
  });

  test('preserves already prefixed codes (idempotent)', () => {
    assert.equal(formatDisplayCode('DISP-77777704', 'DISP'), 'DISP-77777704');
    assert.equal(formatDisplayCode('ORD-00010036', 'ORD'), 'ORD-00010036');
    assert.equal(formatDisplayCode('SUB-99999992', 'SUB'), 'SUB-99999992');
    assert.equal(formatDisplayCode('PAYV-00060001', 'PAYV'), 'PAYV-00060001');
    assert.equal(formatDisplayCode('PAYU-00080005', 'PAYU'), 'PAYU-00080005');
    assert.equal(formatDisplayCode('ITIN-EEEE0001', 'ITIN'), 'ITIN-EEEE0001');
    assert.equal(formatDisplayCode('EQP-12345678', 'EQP'), 'EQP-12345678');
    assert.equal(formatDisplayCode('USR-12345678', 'USR'), 'USR-12345678');
    assert.equal(formatDisplayCode('SLOT-12345678', 'SLOT'), 'SLOT-12345678');
  });

  test('reconstructs EEEE seed UUIDs for SLOT and ITIN', () => {
    assert.equal(
      resolveDisplayCodeToUuid('#SLOT-EEEE0401'),
      'eeeeeeee-eeee-eeee-eeee-eeeeeeee0401'
    );
    assert.equal(
      resolveDisplayCodeToUuid('#ITIN-EEEE0001'),
      'eeeeeeee-eeee-eeee-eeee-eeeeeeee0001'
    );
  });

  test('handles empty or falsy inputs', () => {
    assert.equal(formatDisplayCode(''), '');
    assert.equal(formatDisplayCode(null as unknown as string), '');
    assert.equal(formatDisplayCode(undefined as unknown as string), '');
  });

  test('resolveDisplayCodeToUuid reconstructs 36-char seed UUID from display code', () => {
    assert.equal(
      resolveDisplayCodeToUuid('ORD-00010042'),
      '00010000-0000-0000-0000-000000000042'
    );
    assert.equal(
      resolveDisplayCodeToUuid('#SUB-00020005'),
      '00020000-0000-0000-0000-000000000005'
    );
    assert.equal(
      resolveDisplayCodeToUuid('#DISP-00050001'),
      '00050000-0000-0000-0000-000000000001'
    );
    assert.equal(
      resolveDisplayCodeToUuid('SOMETHING-ELSE'),
      'SOMETHING-ELSE'
    );
  });

  test('translateDisplayCodesToUuids replaces short codes with seed UUIDs for backend matching', () => {
    const text = 'tra cứu trạng thái đơn hàng #ORD-00010042 và sub #SUB-00020015';
    assert.equal(
      translateDisplayCodesToUuids(text),
      'tra cứu trạng thái đơn hàng 00010000-0000-0000-0000-000000000042 và sub 00020000-0000-0000-0000-000000000015'
    );
  });

  test('does NOT corrupt non-seed random UUIDv4 display codes into synthetic 0000 UUIDs', () => {
    assert.equal(resolveDisplayCodeToUuid('#ORD-7A2F1C4D'), '#ORD-7A2F1C4D');
    assert.equal(resolveDisplayCodeToUuid('SUB-EC938B9F'), 'SUB-EC938B9F');
    const prompt = 'Kiểm tra trạng thái đơn #ORD-7A2F1C4D và #ORD-00010042';
    assert.equal(
      translateDisplayCodesToUuids(prompt),
      'Kiểm tra trạng thái đơn #ORD-7A2F1C4D và 00010000-0000-0000-0000-000000000042'
    );
  });
});
