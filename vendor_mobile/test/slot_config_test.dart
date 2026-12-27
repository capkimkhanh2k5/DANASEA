import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_mobile/core/data/vendor_repositories.dart';
import 'package:vendor_mobile/core/l10n/app_localizations.dart';
import 'package:vendor_mobile/core/models/vendor_models.dart';
import 'package:vendor_mobile/features/slots/presentation/screens/slot_config_screen.dart';

class _FakeServiceRepo extends VendorServiceRepository {
  final List<VendorServiceOptionModel> options;
  _FakeServiceRepo(this.options);

  @override
  Future<List<VendorServiceOptionModel>> getServiceOptions(
    String serviceId,
  ) async {
    return options;
  }
}

class _FakeEquipmentRepo extends VendorEquipmentRepository {
  final List<VendorEquipmentModel> equipment;
  final List<({String equipmentId, String slotId, int unitNumber})>
      attachCalls = [];
  bool failAttach = false;

  _FakeEquipmentRepo(this.equipment);

  @override
  Future<List<VendorEquipmentModel>> listEquipment() async => equipment;

  @override
  Future<void> attachEquipmentToSlot({
    required String equipmentId,
    required String slotId,
    required int unitNumber,
  }) async {
    attachCalls.add((
      equipmentId: equipmentId,
      slotId: slotId,
      unitNumber: unitNumber,
    ));
    if (failAttach) {
      throw Exception('Attach failed');
    }
  }
}

class _FakeSlotRepo extends VendorSlotRepository {
  final List<ServiceSlotModel> savedSlots = [];
  final List<List<Map<String, dynamic>>> batchTemplatesCalls = [];
  List<String>? batchDays;
  Duration? batchDuration;
  bool returnPersistedEquipment = true;

  @override
  Future<ServiceSlotModel> saveSlot(ServiceSlotModel slot) async {
    savedSlots.add(slot);
    return slot;
  }

  @override
  Future<List<ServiceSlotModel>> batchCreateSlots({
    required String serviceId,
    DateTime? startDate,
    DateTime? endDate,
    List<String>? daysOfWeek,
    List<DateTime>? dates,
    required List<Map<String, dynamic>> slotTemplates,
  }) async {
    batchTemplatesCalls.add(slotTemplates);
    batchDays = daysOfWeek;
    batchDuration = startDate == null ? null : endDate?.difference(startDate);
    final tpl = slotTemplates.first;
    final rawUnits = (tpl['units'] as List? ?? []);
    final responseUnits = rawUnits.map((u) {
      final map = Map<String, dynamic>.from(u as Map);
      if (!returnPersistedEquipment) {
        map['equipmentId'] = null;
      }
      return map;
    }).toList();
    return [
      ServiceSlotModel(
        id: 'batch-slot-1',
        serviceId: serviceId,
        date: startDate ?? DateTime.now(),
        startTime: tpl['startTime'] as String,
        endTime: tpl['endTime'] as String,
        inventoryType: tpl['inventoryType'] as String,
        capacity: (tpl['capacity'] as num).toInt(),
        units: responseUnits,
        optionIds: List<String>.from(tpl['optionIds'] as List? ?? const []),
      ),
    ];
  }
}

Future<void> _assignEquipmentInUi(
  WidgetTester tester,
  String equipmentName,
) async {
  final assignBtn = find.byIcon(Icons.add_rounded).first;
  await tester.ensureVisible(assignBtn);
  await tester.tap(assignBtn);
  await tester.pumpAndSettle();

  final eqRow = find.text(equipmentName).last;
  await tester.ensureVisible(eqRow);
  await tester.tap(eqRow);
  await tester.pumpAndSettle();

  final confirmBtn = find
      .byWidgetPredicate((w) => w is ElevatedButton && w.onPressed != null)
      .last;
  await tester.tap(confirmBtn);
  await tester.pumpAndSettle();
}

Future<void> _tapSaveButton(WidgetTester tester, {required bool isBatch}) async {
  final btn = isBatch
      ? find.ancestor(
          of: find.textContaining('Tạo hàng loạt').last,
          matching: find.byType(ElevatedButton),
        )
      : find
            .byWidgetPredicate(
              (w) => w is ElevatedButton && w.onPressed != null,
            )
            .last;
  final widget = tester.widget<ElevatedButton>(btn);
  expect(widget.onPressed, isNotNull);
  widget.onPressed!();
  await tester.pump();
  await tester.pump(const Duration(seconds: 4));
}

void main() {
  testWidgets('editing a vehicle slot keeps its equipment and fixed capacity', (tester) async {
    await tester.binding.setSurfaceSize(const Size(320, 700));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final repo = _FakeSlotRepo();
    final slot = ServiceSlotModel(
      id: '11111111-1111-4111-8111-111111111111',
      serviceId: 'srv-1',
      date: DateTime.now().add(const Duration(days: 1)),
      startTime: '08:00',
      endTime: '09:00',
      inventoryType: 'SHARED_CAPACITY_UNITS',
      capacity: 8,
      units: const [
        {'unitNumber': 1, 'capacity': 8, 'equipmentId': 'eq-1', 'equipmentName': 'Cano A'},
      ],
    );
    await tester.pumpWidget(MaterialApp(home: SlotConfigScreen(
      slot: slot,
      serviceId: slot.serviceId,
      serviceRepository: _FakeServiceRepo(const []),
      equipmentRepository: _FakeEquipmentRepo([
        VendorEquipmentModel(
          id: 'eq-1',
          name: 'Cano A',
          compatibilityGroup: 'VESSEL',
          capacity: 8,
        ),
      ]),
      slotRepository: repo,
    )));
    await tester.pumpAndSettle();
    expect(find.textContaining('Cano A'), findsOneWidget);
    expect(find.text('Cố định: 8 khách'), findsOneWidget);
    expect(find.textContaining('Tổng sức chứa:'), findsNothing);
    expect(find.byIcon(Icons.remove_rounded), findsNothing);
    expect(find.byIcon(Icons.add_rounded), findsNothing);
    await _tapSaveButton(tester, isBatch: false);
    expect(repo.savedSlots.single.units, slot.units);
    expect(repo.savedSlots.single.capacity, 8);
  });

  testWidgets('weekly presets and interval update the summary and saved schedule', (tester) async {
    await tester.binding.setSurfaceSize(const Size(320, 700));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final repo = _FakeSlotRepo();
    await tester.pumpWidget(MaterialApp(home: SlotConfigScreen(
      serviceId: 'srv-1',
      initialMode: 1,
      serviceRepository: _FakeServiceRepo(const []),
      equipmentRepository: _FakeEquipmentRepo(const []),
      slotRepository: repo,
    )));
    await tester.pumpAndSettle();
    expect(tester.getTopLeft(find.text('T2')).dy, tester.getTopLeft(find.text('CN')).dy);
    for (final label in ['T2 - T6', 'Cả tuần', 'Cuối tuần (T7, CN)', '2 tuần tới']) {
      await tester.tap(find.text(label));
      await tester.pumpAndSettle();
    }
    expect(find.textContaining('Tạo hàng loạt 4 ca'), findsOneWidget);
    expect(find.textContaining('thứ ×'), findsNothing);
    expect(find.text('05:00 – 07:00'), findsNothing);
    await tester.tap(find.text('T7'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('CN'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Tạo hàng loạt 2 ca'), findsOneWidget);
    await _tapSaveButton(tester, isBatch: true);
    expect(repo.batchDays, ['SUNDAY']);
    expect(repo.batchDuration, const Duration(days: 14));
  });

  testWidgets(
    'single slot sends only vendor-selected compatible optionIds (A selected, B deselected)',
    (tester) async {
      final serviceRepo = _FakeServiceRepo(const [
        VendorServiceOptionModel(
          id: 'opt-a',
          serviceId: 'srv-1',
          name: 'Gói A',
          optionType: 'SHARED',
          pricingUnit: 'PER_PERSON',
          price: 300000,
          status: 'ACTIVE',
        ),
        VendorServiceOptionModel(
          id: 'opt-b',
          serviceId: 'srv-1',
          name: 'Gói B',
          optionType: 'SHARED',
          pricingUnit: 'PER_PERSON',
          price: 400000,
          status: 'ACTIVE',
        ),
      ]);
      final equipmentRepo = _FakeEquipmentRepo(const []);
      final slotRepo = _FakeSlotRepo();

      await tester.pumpWidget(
        MaterialApp(
          home: SlotConfigScreen(
            serviceId: 'srv-1',
            initialMode: 0,
            serviceRepository: serviceRepo,
            equipmentRepository: equipmentRepo,
            slotRepository: slotRepo,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // With multiple compatible options (A & B), neither is pre-selected
      final cbA = find.byKey(const Key('option-checkbox-opt-a'));
      final cbB = find.byKey(const Key('option-checkbox-opt-b'));
      expect(tester.widget<Checkbox>(cbA).value, isFalse);
      expect(tester.widget<Checkbox>(cbB).value, isFalse);

      // Select only option A
      await tester.ensureVisible(cbA);
      await tester.tap(cbA);
      await tester.pumpAndSettle();

      await _tapSaveButton(tester, isBatch: false);

      expect(slotRepo.savedSlots, hasLength(1));
      expect(slotRepo.savedSlots.single.optionIds, ['opt-a']);
    },
  );

  testWidgets(
    'opening form with A and B compatible leaves both unselected and blocks save until selected',
    (tester) async {
      final serviceRepo = _FakeServiceRepo(const [
        VendorServiceOptionModel(
          id: 'opt-a',
          serviceId: 'srv-1',
          name: 'Gói A',
          optionType: 'SHARED',
          pricingUnit: 'PER_PERSON',
          price: 300000,
          status: 'ACTIVE',
        ),
        VendorServiceOptionModel(
          id: 'opt-b',
          serviceId: 'srv-1',
          name: 'Gói B',
          optionType: 'SHARED',
          pricingUnit: 'PER_PERSON',
          price: 400000,
          status: 'ACTIVE',
        ),
      ]);
      final equipmentRepo = _FakeEquipmentRepo(const []);
      final slotRepo = _FakeSlotRepo();

      await tester.pumpWidget(
        MaterialApp(
          home: SlotConfigScreen(
            serviceId: 'srv-1',
            initialMode: 0,
            serviceRepository: serviceRepo,
            equipmentRepository: equipmentRepo,
            slotRepository: slotRepo,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        tester.widget<Checkbox>(find.byKey(const Key('option-checkbox-opt-a'))).value,
        isFalse,
      );
      expect(
        tester.widget<Checkbox>(find.byKey(const Key('option-checkbox-opt-b'))).value,
        isFalse,
      );
      expect(
        find.text('Chọn ít nhất 1 gói phù hợp.'),
        findsOneWidget,
      );
      expect(find.text('05:00 – 07:00'), findsNothing);
      final now = DateTime.now().toUtc().add(const Duration(hours: 7));
      final hour = now.hour < 5 || now.hour >= 21 ? 5 : now.hour + 1;
      expect(find.text('${hour.toString().padLeft(2, '0')}:00'), findsOneWidget);
      expect(find.text('${(hour + 2).toString().padLeft(2, '0')}:00'), findsOneWidget);
      Finder mode(String label) => find.byWidgetPredicate(
        (widget) => widget is LocalizedText && widget.data == label,
      );
      await tester.ensureVisible(mode('Từng phương tiện'));
      await tester.tap(mode('Từng phương tiện'));
      await tester.pumpAndSettle();
      expect(find.text('Hãy gán phương tiện để xác định sức chứa.'), findsOneWidget);
      expect(find.text('Chọn ít nhất 1 gói phù hợp.'), findsNothing);
      expect(find.text('Sức chứa ca chạy hiện bằng 0.'), findsNothing);
      expect(find.textContaining('Tổng sức chứa:'), findsNothing);
      expect(tester.widget<Checkbox>(find.byKey(const Key('option-checkbox-opt-a'))).onChanged, isNull);
      await tester.tap(mode('Tổng số khách'));
      await tester.pumpAndSettle();
      expect(find.text('Chọn ít nhất 1 gói phù hợp.'), findsOneWidget);

      expect(tester.widget<ElevatedButton>(find.byType(ElevatedButton).last).onPressed, isNull);
      expect(slotRepo.savedSlots, isEmpty);
    },
  );

  testWidgets(
    'batch slot sends only vendor-selected compatible optionIds (A selected, B deselected)',
    (tester) async {
      final serviceRepo = _FakeServiceRepo(const [
        VendorServiceOptionModel(
          id: 'opt-a',
          serviceId: 'srv-1',
          name: 'Gói A',
          optionType: 'SHARED',
          pricingUnit: 'PER_PERSON',
          price: 300000,
          status: 'ACTIVE',
        ),
        VendorServiceOptionModel(
          id: 'opt-b',
          serviceId: 'srv-1',
          name: 'Gói B',
          optionType: 'SHARED',
          pricingUnit: 'PER_PERSON',
          price: 400000,
          status: 'ACTIVE',
        ),
      ]);
      final equipmentRepo = _FakeEquipmentRepo(const []);
      final slotRepo = _FakeSlotRepo();

      await tester.pumpWidget(
        MaterialApp(
          home: SlotConfigScreen(
            serviceId: 'srv-1',
            initialMode: 1,
            serviceRepository: serviceRepo,
            equipmentRepository: equipmentRepo,
            slotRepository: slotRepo,
          ),
        ),
      );
      await tester.pumpAndSettle();

      final cbA = find.byKey(const Key('option-checkbox-opt-a'));
      final cbB = find.byKey(const Key('option-checkbox-opt-b'));
      expect(tester.widget<Checkbox>(cbA).value, isFalse);
      expect(tester.widget<Checkbox>(cbB).value, isFalse);

      await tester.ensureVisible(cbA);
      await tester.tap(cbA);
      await tester.pumpAndSettle();

      await _tapSaveButton(tester, isBatch: true);

      expect(slotRepo.batchTemplatesCalls, hasLength(1));
      expect(slotRepo.batchTemplatesCalls.single.single['optionIds'], ['opt-a']);
    },
  );

  testWidgets(
    'batch slot sends equipmentId in slotTemplates units and skips attach when backend persists links',
    (tester) async {
      final serviceRepo = _FakeServiceRepo(const [
        VendorServiceOptionModel(
          id: 'opt-priv',
          serviceId: 'srv-1',
          name: 'Gói bao trọn',
          optionType: 'PRIVATE',
          pricingUnit: 'PER_PACKAGE',
          price: 1200000,
          maxPaxPerPackage: 4,
          status: 'ACTIVE',
        ),
      ]);
      final equipmentRepo = _FakeEquipmentRepo(const [
        VendorEquipmentModel(
          id: 'eq-1',
          name: 'Cano 4 chỗ',
          compatibilityGroup: 'CANOE',
          capacity: 4,
        ),
      ]);
      final slotRepo = _FakeSlotRepo()..returnPersistedEquipment = true;

      await tester.pumpWidget(
        MaterialApp(
          home: SlotConfigScreen(
            serviceId: 'srv-1',
            initialMode: 1,
            serviceRepository: serviceRepo,
            equipmentRepository: equipmentRepo,
            slotRepository: slotRepo,
          ),
        ),
      );
      await tester.pumpAndSettle();

      final remove = find.byTooltip('Gỡ thiết bị');
      if (remove.evaluate().isNotEmpty) {
        await tester.ensureVisible(remove);
        await tester.tap(remove);
        await tester.pumpAndSettle();
      }
      expect(find.textContaining('Hãy gán phương tiện'), findsOneWidget);
      expect(find.text('Chọn ít nhất 1 gói phù hợp.'), findsNothing);
      expect(find.textContaining('Chưa cấu hình phương tiện'), findsNothing);
      expect(find.textContaining('Tổng sức chứa:'), findsNothing);
      await _assignEquipmentInUi(tester, 'Cano 4 chỗ');
      expect(find.textContaining('Hãy gán phương tiện'), findsNothing);
      expect(find.text('Tổng sức chứa: 4 khách'), findsOneWidget);
      await _tapSaveButton(tester, isBatch: true);

      expect(slotRepo.batchTemplatesCalls, hasLength(1));
      final units = slotRepo.batchTemplatesCalls.single.single['units'] as List;
      expect(units, [
        {'unitNumber': 1, 'capacity': 4, 'equipmentId': 'eq-1'},
      ]);
      expect(equipmentRepo.attachCalls, isEmpty);
    },
  );

  testWidgets(
    'after batch created with failed equipment attach, interacting with form and retrying calls batchCreateSlots only once',
    (tester) async {
      final serviceRepo = _FakeServiceRepo(const [
        VendorServiceOptionModel(
          id: 'opt-priv',
          serviceId: 'srv-1',
          name: 'Gói bao trọn',
          optionType: 'PRIVATE',
          pricingUnit: 'PER_PACKAGE',
          price: 1200000,
          maxPaxPerPackage: 4,
          status: 'ACTIVE',
        ),
        VendorServiceOptionModel(
          id: 'opt-shared',
          serviceId: 'srv-1',
          name: 'Gói ghép',
          optionType: 'SHARED',
          pricingUnit: 'PER_PERSON',
          price: 300000,
          status: 'ACTIVE',
        ),
      ]);
      final equipmentRepo = _FakeEquipmentRepo(const [
        VendorEquipmentModel(
          id: 'eq-1',
          name: 'Cano 4 chỗ',
          compatibilityGroup: 'CANOE',
          capacity: 4,
        ),
      ])
        ..failAttach = true;
      final slotRepo = _FakeSlotRepo()..returnPersistedEquipment = false;

      await tester.pumpWidget(
        MaterialApp(
          home: SlotConfigScreen(
            serviceId: 'srv-1',
            initialMode: 1,
            serviceRepository: serviceRepo,
            equipmentRepository: equipmentRepo,
            slotRepository: slotRepo,
          ),
        ),
      );
      await tester.pumpAndSettle();

      await _assignEquipmentInUi(tester, 'Cano 4 chỗ');

      // Select opt-priv (multiple compatible options -> starts unselected)
      final cbPriv = find.byKey(const Key('option-checkbox-opt-priv'));
      await tester.ensureVisible(cbPriv);
      await tester.tap(cbPriv);
      await tester.pumpAndSettle();

      // First submit: backend creates slot without equipment link, attach fails -> warning + retry button shown
      await _tapSaveButton(tester, isBatch: true);

      expect(slotRepo.batchTemplatesCalls, hasLength(1));
      expect(equipmentRepo.attachCalls, hasLength(1));
      expect(
        find.textContaining('còn thiếu liên kết thiết bị'),
        findsOneWidget,
      );
      final retryBtn = find.byKey(const Key('retry-attach-equipment-btn'));
      expect(retryBtn, findsOneWidget);

      // Option checkboxes must be locked while pending equipment attach
      expect(tester.widget<Checkbox>(cbPriv).onChanged, isNull);
      final cbShared = find.byKey(const Key('option-checkbox-opt-shared'));
      expect(tester.widget<Checkbox>(cbShared).onChanged, isNull);

      // Interacting with form (tapping locked option) must NOT clear pending slots
      await tester.tap(find.widgetWithText(FilledButton, 'Close'));
      await tester.pumpAndSettle();
      await tester.ensureVisible(cbShared);
      await tester.tap(cbShared);
      await tester.pumpAndSettle();

      // Retry via dedicated "Thử gắn lại thiết bị" button: must NOT call batchCreateSlots again!
      equipmentRepo.failAttach = false;
      tester.widget<OutlinedButton>(retryBtn).onPressed!();
      await tester.pump();
      await tester.pump(const Duration(seconds: 4));

      expect(slotRepo.batchTemplatesCalls, hasLength(1));
      expect(equipmentRepo.attachCalls, hasLength(2));
    },
  );

  testWidgets(
    'editing existing slot preserves initial optionIds and sends updated optionIds',
    (tester) async {
      final serviceRepo = _FakeServiceRepo(const [
        VendorServiceOptionModel(
          id: 'opt-a',
          serviceId: 'srv-1',
          name: 'Gói A',
          optionType: 'SHARED',
          pricingUnit: 'PER_PERSON',
          price: 300000,
          status: 'ACTIVE',
        ),
        VendorServiceOptionModel(
          id: 'opt-b',
          serviceId: 'srv-1',
          name: 'Gói B',
          optionType: 'SHARED',
          pricingUnit: 'PER_PERSON',
          price: 400000,
          status: 'ACTIVE',
        ),
      ]);
      final equipmentRepo = _FakeEquipmentRepo(const []);
      final slotRepo = _FakeSlotRepo();
      final existingSlot = ServiceSlotModel(
        id: '11111111-1111-4111-8111-111111111111',
        serviceId: 'srv-1',
        date: DateTime.now().add(const Duration(days: 1)),
        startTime: '08:00:00',
        endTime: '10:00:00',
        capacity: 10,
        optionIds: const ['opt-a'],
      );

      await tester.pumpWidget(
        MaterialApp(
          home: SlotConfigScreen(
            slot: existingSlot,
            serviceId: 'srv-1',
            serviceRepository: serviceRepo,
            equipmentRepository: equipmentRepo,
            slotRepository: slotRepo,
          ),
        ),
      );
      await tester.pumpAndSettle();

      final cbA = find.byKey(const Key('option-checkbox-opt-a'));
      final cbB = find.byKey(const Key('option-checkbox-opt-b'));
      expect(tester.widget<Checkbox>(cbA).value, isTrue);
      expect(tester.widget<Checkbox>(cbB).value, isFalse);

      expect(find.text(existingSlot.slotDate), findsOneWidget);
      expect(find.text('08:00 – 10:00'), findsOneWidget);
      expect(find.text('Từng phương tiện'), findsNothing);
      await tester.tap(find.text('Temporarily closed'));
      await tester.pumpAndSettle();
      // Switch from opt-a to opt-b
      await tester.ensureVisible(cbA);
      await tester.tap(cbA);
      await tester.pumpAndSettle();
      await tester.ensureVisible(cbB);
      await tester.tap(cbB);
      await tester.pumpAndSettle();

      await _tapSaveButton(tester, isBatch: false);

      expect(slotRepo.savedSlots, hasLength(1));
      expect(slotRepo.savedSlots.single.optionIds, ['opt-b']);
      expect(slotRepo.savedSlots.single.isBlocked, isTrue);
    },
  );
}
