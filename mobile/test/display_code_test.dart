import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/utils/display_code.dart';

void main() {
  test('formats seed and random UUIDs consistently with Web and Backend', () {
    expect(
      formatDisplayCode('00010000-0000-0000-0000-000000000036', prefix: DisplayCodePrefix.order),
      'ORD-00010036',
    );
    expect(
      formatDisplayCode('00020000-0000-0000-0000-000000000015', prefix: DisplayCodePrefix.subOrder),
      'SUB-00020015',
    );
    expect(
      formatDisplayCode('eeeeeeee-0000-0000-0000-000000000401', prefix: DisplayCodePrefix.slot),
      'SLOT-EEEE0401',
    );
    expect(
      formatDisplayCode('eeeeeeee-1234-4abc-8def-1234567890ab', prefix: DisplayCodePrefix.slot),
      'SLOT-EEEEEEEE',
    );
    expect(
      formatDisplayCode('7a2f1c4d-1234-4abc-9def-0123456789ab', prefix: DisplayCodePrefix.payment),
      'PAYU-7A2F1C4D',
    );
    expect(
      formatDisplayCodeWithHash('ORD-00010036-2', prefix: DisplayCodePrefix.order),
      '#ORD-00010036-2',
    );
    expect(
      formatDisplayCodeWithHash('#ORD-00010036-2', prefix: DisplayCodePrefix.order),
      '#ORD-00010036-2',
    );
  });

  test('prefers server display code with suffix and scrubs UUIDs in free text', () {
    expect(
      resolveEntityDisplayCodeWithHash(
        'SUB-7A2F1C4D-2',
        '7a2f1c4d-1234-4abc-9def-0123456789ab',
        prefix: DisplayCodePrefix.subOrder,
      ),
      '#SUB-7A2F1C4D-2',
    );
    expect(
      formatTextWithDisplayCodes(
        'Lịch trình a1b2c3d4-1234-4abc-9def-0123456789ab và mã lạ 99887766-1234-4abc-9def-0123456789ab',
        knownUuidToCode: {'a1b2c3d4-1234-4abc-9def-0123456789ab': 'ITIN-A1B2C3D4-2'},
      ),
      'Lịch trình #ITIN-A1B2C3D4-2 và mã lạ #99887766',
    );
    expect(
      formatTextWithDisplayCodes(
        'Dịch vụ a1b2c3d4-1234-4abc-9def-0123456789ab và mã lạ 99887766-1234-4abc-9def-0123456789ab',
        knownUuidToCode: {'a1b2c3d4-1234-4abc-9def-0123456789ab': 'SRV-A1B2C3D4-2'},
      ),
      'Dịch vụ #SRV-A1B2C3D4-2 và mã lạ #99887766',
    );
  });
}
