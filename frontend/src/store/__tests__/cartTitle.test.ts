import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatCartItemTitle } from '../useCartStore.ts';

describe('formatCartItemTitle — live language switching for cart & checkout items', () => {
  it('uses localized service name and preserves explicit optionName', () => {
    const title = formatCartItemTitle(
      {
        serviceName: 'Mô tô nước – Danabeach (Gói 15 phút)',
        serviceNameEn: 'Mô tô nước – Danabeach (Gói 15 phút)',
        optionName: 'Gói 15 phút',
        optionId: 'opt-1',
      },
      'Jetski Experience – Danabeach',
      true
    );
    assert.equal(title, 'Jetski Experience – Danabeach (Gói 15 phút)');
  });

  it('preserves trailing option suffix for legacy persisted items without optionName', () => {
    const title = formatCartItemTitle(
      {
        serviceName: 'Câu cá chuyên nghiệp Sơn Trà – DaNaFi (Tour ghép)',
        serviceNameEn: 'Câu cá chuyên nghiệp Sơn Trà – DaNaFi (Tour ghép)',
        optionId: 'opt-legacy',
      },
      'Pro Sea Fishing Son Tra – DaNaFi',
      true
    );
    assert.equal(title, 'Pro Sea Fishing Son Tra – DaNaFi (Tour ghép)');
  });

  it('falls back cleanly when localized catalog name is not loaded yet', () => {
    assert.equal(
      formatCartItemTitle(
        {
          serviceName: 'Chèo SUP Mân Thái',
          serviceNameEn: 'Man Thai SUP Paddling',
        },
        undefined,
        true
      ),
      'Man Thai SUP Paddling'
    );
    assert.equal(
      formatCartItemTitle(
        {
          serviceName: 'Chèo SUP Mân Thái',
          serviceNameEn: 'Man Thai SUP Paddling',
        },
        undefined,
        false
      ),
      'Chèo SUP Mân Thái'
    );
  });
});
