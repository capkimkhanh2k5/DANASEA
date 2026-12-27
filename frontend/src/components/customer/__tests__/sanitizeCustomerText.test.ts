import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeCustomerAssistantText } from '../sanitizeCustomerText.ts';

describe('sanitizeCustomerAssistantText', () => {
  test('strips leaked internal fields, enum combinations, and unrequested service/slot codes', () => {
    const raw = [
      'Dưới đây là thông tin chi tiết về dịch vụ quý khách muốn đặt:',
      '- **Dịch vụ:** Chèo SUP Mân Thái – Go N Chill (Mã: `#SRV-CD0C7A8D`)',
      '- **Ngày:** 31/12/2026',
      '- **Suất:** 05:00 – 07:00 (Mã suất: `#SLOT-F1252DC7`)',
      '',
      'Suất chèo đang ghi nhận mức cảnh báo Thận trọng (YELLOW / CAUTION) do chiều cao sóng đạt 0.58m. Hệ thống tạm thời chưa cấp phép đặt chỗ (`bookingAuthorized: false`).',
    ].join('\n');

    const cleaned = sanitizeCustomerAssistantText(
      raw,
      'Đặt giúp tôi dịch vụ Chèo SUP Mân Thái – Go N Chill ngày 31/12/2026 suất 05:00 cho 2 người',
    );

    assert.match(cleaned, /Chèo SUP Mân Thái – Go N Chill/);
    assert.match(cleaned, /05:00 – 07:00/);
    assert.match(cleaned, /mức cảnh báo Thận trọng do chiều cao sóng đạt 0\.58m/);
    assert.doesNotMatch(cleaned, /bookingAuthorized/);
    assert.doesNotMatch(cleaned, /#SRV-CD0C7A8D/);
    assert.doesNotMatch(cleaned, /#SLOT-F1252DC7/);
    assert.doesNotMatch(cleaned, /YELLOW \/ CAUTION/);
    assert.doesNotMatch(cleaned, /\(\)/);
  });

  test('preserves customer order/dispute/itinerary codes and user-mentioned codes', () => {
    const raw =
      'Đơn #ORD-00010042, đơn phụ #SUB-00020001, khiếu nại #DISP-77777704, hoàn tiền #REF-00040001, lịch trình #ITIN-11110001 và dịch vụ #SRV-00000404.';
    const cleaned = sanitizeCustomerAssistantText(
      raw,
      'Kiểm tra dịch vụ #SRV-00000404 và đơn #ORD-00010042',
    );

    assert.match(cleaned, /#ORD-00010042/);
    assert.match(cleaned, /#SUB-00020001/);
    assert.match(cleaned, /#DISP-77777704/);
    assert.match(cleaned, /#REF-00040001/);
    assert.match(cleaned, /#ITIN-11110001/);
    assert.match(cleaned, /#SRV-00000404/);
  });
});
