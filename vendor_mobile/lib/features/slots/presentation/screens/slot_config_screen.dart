import 'package:vendor_mobile/core/widgets/app_dialog.dart';
import '../../../../core/auth/auth_session.dart';
import 'package:vendor_mobile/core/widgets/feedback_dialog.dart';
import '../../../../core/data/vendor_repositories.dart';
import 'package:vendor_mobile/core/l10n/app_localizations.dart';
import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/data/vendor_store.dart';
import '../../../../core/models/vendor_models.dart';
import '../../../../core/widgets/alarm_wheel_picker.dart';

class SlotConfigScreen extends StatefulWidget {
  final ServiceSlotModel? slot;
  final String serviceId;
  final String? initialDate;
  final int initialMode;
  final VendorSlotRepository? slotRepository;
  final VendorEquipmentRepository? equipmentRepository;
  final VendorServiceRepository? serviceRepository;

  const SlotConfigScreen({
    super.key,
    this.slot,
    required this.serviceId,
    this.initialDate,
    this.initialMode = 0,
    this.slotRepository,
    this.equipmentRepository,
    this.serviceRepository,
  });

  @override
  State<SlotConfigScreen> createState() => _SlotConfigScreenState();
}

class _SlotConfigScreenState extends State<SlotConfigScreen> {
  final _db = VendorStore.instance;
  late final VendorSlotRepository _slotRepo =
      widget.slotRepository ?? VendorSlotRepository();
  late final VendorEquipmentRepository _equipmentRepo =
      widget.equipmentRepository ?? VendorEquipmentRepository();
  late final VendorServiceRepository _serviceRepo =
      widget.serviceRepository ?? VendorServiceRepository();
  bool _isSaving = false;
  String _inventoryType = 'PERSON_LIMIT';

  List<VendorServiceOptionModel> _serviceOptions = [];
  bool _isLoadingOptions = false;
  String? _optionsLoadError;
  bool _userManuallySelectedInventoryType = false;
  final Set<String> _selectedOptionIds = {};
  bool _hasInitializedOptionSelection = false;
  ServiceSlotModel? _pendingSingleCreatedSlot;
  List<ServiceSlotModel>? _pendingBatchCreatedSlots;
  String? _equipmentLinkWarning;

  List<VendorServiceOptionModel> get _activeOptions =>
      _serviceOptions.where((o) => o.status == 'ACTIVE').toList();

  bool get _hasActivePrivateOption => _activeOptions.any(
    (o) => o.optionType == 'PRIVATE' || o.pricingUnit == 'PER_PACKAGE',
  );

  /// Dịch vụ có gói bao trọn đang hoạt động: bắt buộc quản lý theo phương tiện/thiết bị (khi tạo mới)
  bool get _isPrivateRequirementEnforced => !_isEdit && _hasActivePrivateOption;

  final _unitsController = TextEditingController();
  List<int> _unitCapacities = [];

  bool _equipmentLoadFailed = false;
  List<VendorEquipmentModel> _warehouseEquipment = [];
  bool _isLoadingEquipment = false;
  final List<VendorEquipmentModel> _assignedEquipment = [];

  late int _creationMode; // 0: Ca lẻ (1 ngày), 1: Theo tuần (Hàng loạt)
  final Set<String> _selectedBatchDays = {
    'MONDAY',
    'TUESDAY',
    'WEDNESDAY',
    'THURSDAY',
    'FRIDAY',
    'SATURDAY',
    'SUNDAY',
  };
  int _batchWeeks = 1; // 1, 2, 4 tuần

  late TextEditingController _dateController;
  late TextEditingController _startTimeController;
  late TextEditingController _endTimeController;
  late int _capacity;
  late bool _isBlocked;
  List<Map<String, dynamic>> _editingUnits = [];

  bool get _isEdit => widget.slot != null;
  int get _bookedCount => widget.slot?.bookedCount ?? 0;
  int get _heldCount => widget.slot?.heldCount ?? 0;
  int get _minAllowedCapacity => _bookedCount + _heldCount;

  int get _effectiveTotalCapacity {
    if (_inventoryType == 'SHARED_CAPACITY_UNITS') {
      if (_assignedEquipment.isNotEmpty) {
        return _assignedEquipment.fold<int>(0, (s, e) => s + e.capacity);
      }
      if (_isEdit && _editingUnits.isNotEmpty) {
        return _editingUnits.fold<int>(
          0,
          (s, u) => s + ((u['capacity'] as num?)?.toInt() ?? 0),
        );
      }
      return 0;
    }
    return _capacity;
  }

  List<int> get _effectiveUnitCapacities {
    if (_inventoryType == 'SHARED_CAPACITY_UNITS') {
      if (_assignedEquipment.isNotEmpty) {
        return _assignedEquipment.map((e) => e.capacity).toList();
      }
      if (_isEdit && _editingUnits.isNotEmpty) {
        return _editingUnits
            .map<int>((u) => (u['capacity'] as num?)?.toInt() ?? 0)
            .toList();
      }
    }
    return [];
  }

  ({bool isCompatible, String reason}) _evaluateOptionCompatibility(
    VendorServiceOptionModel option,
  ) {
    final isPrivate =
        option.optionType == 'PRIVATE' || option.pricingUnit == 'PER_PACKAGE';
    if (!isPrivate) {
      if (_effectiveTotalCapacity <= 0) {
        return (isCompatible: false, reason: 'Sức chứa ca chạy hiện bằng 0.');
      }
      return (
        isCompatible: true,
        reason:
            'Phù hợp bán ghép khách (Tổng sức chứa hiện tại: $_effectiveTotalCapacity chỗ).',
      );
    }

    if (_inventoryType != 'SHARED_CAPACITY_UNITS') {
      return (
        isCompatible: false,
        reason:
            'Cần quản lý theo từng phương tiện/thiết bị để nhận gói bao trọn.',
      );
    }

    final requiredPax = option.maxPaxPerPackage ?? 1;
    final unitCaps = _effectiveUnitCapacities;
    if (unitCaps.isEmpty) {
      return (
        isCompatible: false,
        reason: 'Chưa cấu hình phương tiện/thiết bị từ kho cho ca.',
      );
    }

    final hasEligibleUnit = unitCaps.any((cap) => cap >= requiredPax);
    if (!hasEligibleUnit) {
      final maxAvailable = unitCaps.reduce((a, b) => a > b ? a : b);
      return (
        isCompatible: false,
        reason:
            'Gói riêng $requiredPax khách cần ít nhất một phương tiện có $requiredPax chỗ (hiện có lớn nhất: $maxAvailable chỗ).',
      );
    }

    return (
      isCompatible: true,
      reason: 'Phù hợp bao trọn (Có phương tiện đáp ứng đủ $requiredPax chỗ).',
    );
  }

  int get _slotDurationMinutes {
    final startParts = _startTimeController.text.split(':');
    final endParts = _endTimeController.text.split(':');
    if (startParts.length >= 2 && endParts.length >= 2) {
      final sH = int.tryParse(startParts[0]) ?? 0;
      final sM = int.tryParse(startParts[1]) ?? 0;
      final eH = int.tryParse(endParts[0]) ?? 0;
      final eM = int.tryParse(endParts[1]) ?? 0;
      final diff = (eH * 60 + eM) - (sH * 60 + sM);
      if (diff > 0) return diff;
    }
    return 60;
  }

  bool get _isDateToday {
    final now = DateTime.now();
    final todayStr =
        '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
    return _dateController.text == todayStr;
  }

  bool get _isDateTomorrow {
    final tmr = DateTime.now().add(const Duration(days: 1));
    final tmrStr =
        '${tmr.year}-${tmr.month.toString().padLeft(2, '0')}-${tmr.day.toString().padLeft(2, '0')}';
    return _dateController.text == tmrStr;
  }

  void _setDateToday() {
    final now = DateTime.now();
    setState(() {
      _dateController.text =
          '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
    });
  }

  void _setDateTomorrow() {
    final tmr = DateTime.now().add(const Duration(days: 1));
    setState(() {
      _dateController.text =
          '${tmr.year}-${tmr.month.toString().padLeft(2, '0')}-${tmr.day.toString().padLeft(2, '0')}';
    });
  }

  @override
  void initState() {
    super.initState();
    _creationMode = widget.initialMode;
    if (_isEdit) {
      final s = widget.slot!;
      _inventoryType = s.inventoryType;
      if (s.optionIds.isNotEmpty) {
        _selectedOptionIds.addAll(s.optionIds);
        _hasInitializedOptionSelection = true;
      }
      _editingUnits = s.units.map((u) => Map<String, dynamic>.from(u)).toList();
      if (_editingUnits.isNotEmpty) {
        _unitCapacities = _editingUnits
            .map<int>((u) => (u['capacity'] as num?)?.toInt() ?? 0)
            .toList();
      } else {
        _unitCapacities = [];
      }
      _unitsController.text = _unitCapacities.join(', ');
      _dateController = TextEditingController(
        text: s.date.toIso8601String().split('T').first,
      );
      _startTimeController = TextEditingController(
        text: s.startTime.substring(0, 5),
      );
      _endTimeController = TextEditingController(
        text: s.endTime.substring(0, 5),
      );
      _capacity = s.capacity;
      _isBlocked = s.isBlocked;
    } else {
      final service = _db.services
          .where(
            (s) => s.serviceId == widget.serviceId || s.id == widget.serviceId,
          )
          .firstOrNull;
      _inventoryType = 'PERSON_LIMIT';
      _unitCapacities = [];
      _dateController = TextEditingController(
        text:
            widget.initialDate ??
            DateTime.now().toIso8601String().split('T').first,
      );
      final now = DateTime.now().toUtc().add(const Duration(hours: 7));
      final firstStart = DateTime.tryParse('${_dateController.text} 05:00');
      var hour = 5;
      if (_creationMode == 0 && (firstStart == null ||
          !DateTime.utc(firstStart.year, firstStart.month, firstStart.day, 5).isAfter(now))) {
        if (now.hour >= 21) {
          _dateController.text = now.add(const Duration(days: 1)).toIso8601String().split('T').first;
        } else {
          _dateController.text = now.toIso8601String().split('T').first;
          hour = now.hour + 1;
        }
      }
      _startTimeController = TextEditingController(text: '${hour.toString().padLeft(2, '0')}:00');
      _endTimeController = TextEditingController(text: '${(hour + 2).toString().padLeft(2, '0')}:00');
      _capacity = service != null && service.capacityPerSlot > 0
          ? service.capacityPerSlot
          : 10;
      _isBlocked = false;
    }
    _loadWarehouseEquipment();
    _detectServicePackageMode();
  }

  void _autoAssignEquipmentForService() {
    if (_warehouseEquipment.isEmpty || _assignedEquipment.isNotEmpty) return;
    final service = _db.services
        .where(
          (s) => s.serviceId == widget.serviceId || s.id == widget.serviceId,
        )
        .firstOrNull;
    final sName = (service?.name ?? '').toLowerCase();

    // Never attach unrelated stock when no matching equipment exists.
    final match = _warehouseEquipment.where((e) {
      final name = e.name.toLowerCase();
      if (sName.contains('sup')) {
        return e.compatibilityGroup == 'SUP' || RegExp(r'\bsup\b').hasMatch(name);
      }
      if (sName.contains('kayak')) return name.contains('kayak');
      if (sName.contains('phao chuối') || sName.contains('banana')) {
        return name.contains('phao chuối') || name.contains('banana');
      }
      if (sName.contains('mô tô') || sName.contains('jetski')) {
        return e.compatibilityGroup == 'JET_SKI' || name.contains('mô tô');
      }
      return false;
    }).firstOrNull;

    if (match != null) {
      _assignedEquipment.add(match);
      _capacity = match.capacity;
    }
  }

  bool get _hasPendingEquipmentAttachment =>
      _pendingSingleCreatedSlot != null ||
      (_pendingBatchCreatedSlots != null &&
          _pendingBatchCreatedSlots!.isNotEmpty);

  void _syncSelectedOptionsWithCompatibility({bool initializeIfEmpty = false}) {
    final compatIds = _activeOptions
        .where((o) => _evaluateOptionCompatibility(o).isCompatible)
        .map((o) => o.id)
        .toSet();
    if (initializeIfEmpty && !_hasInitializedOptionSelection) {
      if (compatIds.isEmpty) {
        return;
      }
      _selectedOptionIds.clear();
      if (compatIds.length == 1) {
        _selectedOptionIds.addAll(compatIds);
      }
      _hasInitializedOptionSelection = true;
      return;
    }
    _selectedOptionIds.retainAll(compatIds);
  }

  Future<void> _detectServicePackageMode() async {
    setState(() {
      _isLoadingOptions = true;
      _optionsLoadError = null;
    });

    try {
      final opts = await _serviceRepo.getServiceOptions(widget.serviceId);
      if (!mounted) return;

      setState(() {
        _serviceOptions = opts;
        _isLoadingOptions = false;
        _optionsLoadError = null;

        if (!_isEdit) {
          final activeOpts = _serviceOptions
              .where((o) => o.status == 'ACTIVE')
              .toList();
          final hasActivePrivate = activeOpts.any(
            (o) => o.optionType == 'PRIVATE' || o.pricingUnit == 'PER_PACKAGE',
          );

          if (hasActivePrivate) {
            // Dịch vụ có gói bao trọn đang hoạt động: bắt buộc dùng SHARED_CAPACITY_UNITS
            _inventoryType = 'SHARED_CAPACITY_UNITS';
            if (_assignedEquipment.isEmpty) {
              _autoAssignEquipmentForService();
            }
          } else if (!_userManuallySelectedInventoryType) {
            // Dịch vụ chỉ có gói ghép (hoặc chưa có gói): mặc định PERSON_LIMIT nếu user chưa tự chọn
            _inventoryType = 'PERSON_LIMIT';
          }
          _syncSelectedOptionsWithCompatibility(initializeIfEmpty: true);
        } else {
          _syncSelectedOptionsWithCompatibility(initializeIfEmpty: true);
        }
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isLoadingOptions = false;
        _optionsLoadError = e.toString();
      });
    }
  }

  Future<void> _loadWarehouseEquipment() async {
    setState(() => _isLoadingEquipment = true);
    try {
      final items = await _equipmentRepo.listEquipment();
      if (mounted) {
        setState(() {
          _equipmentLoadFailed = items.any(
            (e) => e.capacity <= 0 || e.id.isEmpty,
          );
          _warehouseEquipment = items
              .where((e) => e.capacity > 0 && e.id.isNotEmpty)
              .toList();
          _isLoadingEquipment = false;
          if (_inventoryType == 'SHARED_CAPACITY_UNITS' &&
              _assignedEquipment.isEmpty &&
              !_isEdit) {
            _autoAssignEquipmentForService();
          }
          if (!_isEdit && _serviceOptions.isNotEmpty) {
            _syncSelectedOptionsWithCompatibility(initializeIfEmpty: true);
          }
          if (_isEdit && _editingUnits.isNotEmpty) {
            for (final u in _editingUnits) {
              final eqId = u['equipmentId']?.toString();
              if (eqId != null && eqId.isNotEmpty) {
                final match = items.firstWhere(
                  (eq) => eq.id == eqId,
                  orElse: () => VendorEquipmentModel(
                    id: eqId,
                    name: 'Thiết bị #${u['unitNumber']}',
                    compatibilityGroup: 'VESSEL',
                    capacity: (u['capacity'] as num?)?.toInt() ?? 0,
                  ),
                );
                u['equipmentName'] = match.name;
              }
            }
          }
        });
      }
    } catch (_) {
      if (mounted)
        setState(() {
          _equipmentLoadFailed = true;
          _isLoadingEquipment = false;
        });
    }
  }

  Future<void> _openAssignEquipmentSheet() async {
    if (_warehouseEquipment.isEmpty && _isLoadingEquipment) {
      FeedbackDialog.info.show(
        context,
        'Đang tải danh sách thiết bị từ kho...',
      );
      return;
    }

    if (_warehouseEquipment.isEmpty && _equipmentLoadFailed) {
      FeedbackDialog.error.show(
        context,
        'Không tải được dữ liệu thiết bị hợp lệ. Đang thử lại.',
      );
      await _loadWarehouseEquipment();
      return;
    }
    if (_warehouseEquipment.isEmpty) {
      FeedbackDialog.warning.show(
        context,
        'Kho hiện chưa có thiết bị nào. Vui lòng thêm thiết bị trong Quản lý thiết bị.',
      );
      return;
    }

    final selectedIds = _assignedEquipment.map((e) => e.id).toSet();
    final privateOptions = _activeOptions.where((option) =>
        option.optionType == 'PRIVATE' || option.pricingUnit == 'PER_PACKAGE');

    await showAppDialog<void>(
      context: context,
      scrollable: false,
      showCloseButton: false,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (context, setModalState) {
            final selectedList = _warehouseEquipment
                .where((e) => selectedIds.contains(e.id))
                .toList();
            final totalCap = selectedList.fold<int>(
              0,
              (sum, e) => sum + e.capacity,
            );

            return Container(
              height: MediaQuery.of(context).size.height * 0.75,
              decoration: const BoxDecoration(
                color: Colors.white,
              ),
              child: Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 20,
                      vertical: 12,
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'Gán phương tiện từ kho',
                              style: TextStyle(
                                fontSize: 17,
                                fontWeight: FontWeight.bold,
                                color: AppColors.onSurface,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              'Đã chọn ${selectedIds.length} phương tiện • Tổng $totalCap chỗ',
                              style: const TextStyle(
                                fontSize: 12,
                                color: AppColors.secondary,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                        IconButton(
                          icon: const Icon(
                            Icons.close_rounded,
                            size: 22,
                            color: AppColors.tertiary,
                          ),
                          onPressed: () => Navigator.of(ctx).pop(),
                        ),
                      ],
                    ),
                  ),
                  const Divider(height: 1),
                  Expanded(
                    child: ListView.separated(
                      padding: const EdgeInsets.all(16),
                      itemCount: _warehouseEquipment.length,
                      separatorBuilder: (_, _) => const SizedBox(height: 10),
                      itemBuilder: (context, index) {
                        final eq = _warehouseEquipment[index];
                        final isSelected = selectedIds.contains(eq.id);

                        return InkWell(
                          onTap: () {
                            setModalState(() {
                              if (isSelected) {
                                selectedIds.remove(eq.id);
                              } else {
                                selectedIds.add(eq.id);
                              }
                            });
                          },
                          borderRadius: BorderRadius.circular(14),
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 12,
                            ),
                            decoration: BoxDecoration(
                              color: isSelected
                                  ? const Color(0xFFF0FDFA)
                                  : AppColors.surfaceContainerLow,
                              borderRadius: BorderRadius.circular(14),
                              border: Border.all(
                                color: isSelected
                                    ? const Color(0xFF0F766E)
                                    : const Color(0xFFE2E8F0),
                                width: isSelected ? 1.5 : 1,
                              ),
                            ),
                            child: Row(
                              children: [
                                Checkbox(
                                  value: isSelected,
                                  activeColor: const Color(0xFF0F766E),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(4),
                                  ),
                                  onChanged: (val) {
                                    setModalState(() {
                                      if (val == true) {
                                        selectedIds.add(eq.id);
                                      } else {
                                        selectedIds.remove(eq.id);
                                      }
                                    });
                                  },
                                ),
                                SizedBox(
                                  width: 36,
                                  height: 36,
                                  child: const Icon(
                                    Icons.directions_boat_rounded,
                                    size: 22,
                                    color: AppColors.secondary,
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        eq.name,
                                        style: const TextStyle(
                                          fontSize: 13.5,
                                          fontWeight: FontWeight.bold,
                                          color: AppColors.onSurface,
                                        ),
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        'Sức chứa: ${eq.capacity} khách (Cố định)',
                                        style: const TextStyle(
                                          fontSize: 11.5,
                                          color: AppColors.tertiary,
                                        ),
                                      ),
                                      for (final option in privateOptions)
                                        if (eq.capacity < (option.maxPaxPerPackage ?? 1))
                                          Text(
                                            'Không đủ chỗ cho ${option.name} '
                                            '(cần ${option.maxPaxPerPackage} chỗ).',
                                            style: TextStyle(
                                              fontSize: 12,
                                              color: Theme.of(context).colorScheme.error,
                                            ),
                                          ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.all(16),
                    child: SizedBox(
                      width: double.infinity,
                      height: 48,
                      child: ElevatedButton(
                        onPressed: () {
                          setState(() {
                            _assignedEquipment.clear();
                            for (final eq in _warehouseEquipment) {
                              if (selectedIds.contains(eq.id)) {
                                _assignedEquipment.add(eq);
                              }
                            }
                            if (_assignedEquipment.isNotEmpty) {
                              _capacity = _assignedEquipment.fold<int>(
                                0,
                                (s, e) => s + e.capacity,
                              );
                            }
                            _syncSelectedOptionsWithCompatibility(
                              initializeIfEmpty: true,
                            );
                          });
                          Navigator.of(ctx).pop();
                        },
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.secondary,
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                          ),
                        ),
                        child: Text(
                          'Xác nhận gán (${selectedIds.length} phương tiện)',
                          style: const TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }

  Future<void> _openChangeEquipmentDialog(int unitIndex) async {
    final unit = _editingUnits[unitIndex];
    final unitNumber = (unit['unitNumber'] as num?)?.toInt() ?? (unitIndex + 1);
    final unitCapacity = (unit['capacity'] as num?)?.toInt() ?? 0;
    if (unitCapacity <= 0) {
      FeedbackDialog.error.show(
        context,
        'Thiếu dữ liệu sức chứa của phương tiện.',
      );
      return;
    }
    final currentEqId = unit['equipmentId']?.toString();

    final eligibleEquipment = _warehouseEquipment
        .where((eq) => eq.capacity == unitCapacity)
        .toList();

    showAppDialog(
      context: context,
      builder: (ctx) => Container(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        decoration: const BoxDecoration(
          color: Colors.white,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const SizedBox(height: 14),
            Row(
              children: [
                const Icon(
                  Icons.swap_horiz_rounded,
                  color: AppColors.secondary,
                  size: 22,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Đổi phương tiện cho Đơn vị #$unitNumber ($unitCapacity chỗ)',
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.bold,
                      color: AppColors.onSurface,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              'Chọn phương tiện thay thế từ kho có sức chứa $unitCapacity chỗ:',
              style: const TextStyle(fontSize: 12, color: AppColors.tertiary),
            ),
            const SizedBox(height: 14),
            if (eligibleEquipment.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 24),
                child: Center(
                  child: Text(
                    'Không có phương tiện nào trong kho có sức chứa $unitCapacity chỗ.',
                    style: const TextStyle(
                      color: AppColors.tertiary,
                      fontSize: 13,
                    ),
                    textAlign: TextAlign.center,
                  ),
                ),
              )
            else
              ConstrainedBox(
                constraints: BoxConstraints(
                  maxHeight: MediaQuery.of(context).size.height * 0.45,
                ),
                child: ListView.separated(
                  shrinkWrap: true,
                  itemCount: eligibleEquipment.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 8),
                  itemBuilder: (ctx, idx) {
                    final eq = eligibleEquipment[idx];
                    final isCurrent = eq.id == currentEqId;
                    return InkWell(
                      onTap: () async {
                        Navigator.pop(ctx);
                        await _swapEquipmentForUnit(unitIndex, unitNumber, eq);
                      },
                      borderRadius: BorderRadius.circular(12),
                      child: Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: isCurrent
                              ? const Color(0xFFF0FDFA)
                              : AppColors.surfaceContainerLow,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: isCurrent
                                ? const Color(0xFF0F766E)
                                : const Color(0xFFE2E8F0),
                            width: isCurrent ? 1.5 : 1,
                          ),
                        ),
                        child: Row(
                          children: [
                            const Icon(
                              Icons.directions_boat_rounded,
                              size: 22,
                              color: AppColors.secondary,
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    eq.name,
                                    style: const TextStyle(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 13,
                                      color: AppColors.navyAnchor,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    '${eq.capacity} chỗ • Nhóm: ${eq.compatibilityGroup}',
                                    style: const TextStyle(
                                      fontSize: 11,
                                      color: AppColors.tertiary,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            if (isCurrent)
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 3,
                                ),
                                decoration: BoxDecoration(
                                  color: const Color(0xFF0F766E),
                                  borderRadius: BorderRadius.circular(6),
                                ),
                                child: const Text(
                                  'Hiện tại',
                                  style: TextStyle(
                                    color: Colors.white,
                                    fontSize: 10,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              )
                            else
                              const Text(
                                'Chọn',
                                style: TextStyle(
                                  color: AppColors.secondary,
                                  fontSize: 12,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              ),
          ],
        ),
      ),
    );
  }

  Future<void> _swapEquipmentForUnit(
    int unitIndex,
    int unitNumber,
    VendorEquipmentModel newEquipment,
  ) async {
    try {
      await _equipmentRepo.attachEquipmentToSlot(
        equipmentId: newEquipment.id,
        slotId: widget.slot!.slotId,
        unitNumber: unitNumber,
      );
      if (mounted) {
        setState(() {
          _editingUnits[unitIndex]['equipmentId'] = newEquipment.id;
          _editingUnits[unitIndex]['equipmentName'] = newEquipment.name;
        });
        FeedbackDialog.success.show(
          context,
          'Đã đổi sang: ${newEquipment.name} cho Đơn vị #$unitNumber',
        );
      }
    } catch (e) {
      if (mounted) {
        FeedbackDialog.error.show(context, 'Không thể đổi phương tiện: $e');
      }
    }
  }

  final Set<int> _detachingUnits = {};

  Future<void> _detachEquipment(
    Map<String, dynamic> unit,
    int unitNumber,
    String equipmentId,
  ) async {
    final slot = widget.slot;
    if (slot == null || _detachingUnits.contains(unitNumber)) return;
    setState(() => _detachingUnits.add(unitNumber));
    try {
      await _equipmentRepo.detachEquipmentFromSlot(
        equipmentId: equipmentId,
        slotId: slot.slotId,
        unitNumber: unitNumber,
      );
      if (!mounted) return;
      setState(() {
        unit.remove('equipmentId');
        unit.remove('equipmentName');
      });
    } on AuthFailure catch (error) {
      if (mounted) FeedbackDialog.error.show(context, error.message);
    } finally {
      if (mounted) setState(() => _detachingUnits.remove(unitNumber));
    }
  }

  void _showCancelSlotEmergencyDialog() {
    final reasonController = TextEditingController();
    bool isSubmitting = false;

    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AppAlertDialog(
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
          title: const Row(
            children: [
              Icon(
                Icons.warning_rounded,
                color: AppColors.iconWarning,
                size: 24,
              ),
              SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Hủy ca chạy khẩn cấp',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.bold,
                    color: AppColors.error,
                  ),
                ),
              ),
            ],
          ),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Khung giờ: ${widget.slot!.startTime.length >= 5 ? widget.slot!.startTime.substring(0, 5) : widget.slot!.startTime} - ${widget.slot!.endTime.length >= 5 ? widget.slot!.endTime.substring(0, 5) : widget.slot!.endTime} (${widget.slot!.slotDate})',
                style: const TextStyle(
                  fontWeight: FontWeight.bold,
                  fontSize: 13,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                'Số khách bị ảnh hưởng: $_bookedCount khách',
                style: const TextStyle(color: AppColors.tertiary, fontSize: 12),
              ),
              const SizedBox(height: 8),
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: const Color(0xFFFEF2F2),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: const Color(0xFFFCA5A5)),
                ),
                child: const Text(
                  'Lưu ý: Khi hủy ca, toàn bộ vé đã đặt sẽ tự động bị hủy và hệ thống sẽ tự động kích hoạt hoàn tiền cho du khách.',
                  style: TextStyle(fontSize: 11.5, color: Color(0xFF991B1B)),
                ),
              ),
              const SizedBox(height: 12),
              const Text(
                'Lý do hủy (bắt buộc):',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 6),
              TextField(
                controller: reasonController,
                maxLines: 3,
                maxLength: 500,
                decoration: InputDecoration(
                  hintText:
                      'Nhập lý do hủy (VD: Biển động sóng to gió lớn, sự cố kỹ thuật...)',
                  hintStyle: const TextStyle(
                    fontSize: 12,
                    color: AppColors.tertiary,
                  ),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(10),
                  ),
                  contentPadding: const EdgeInsets.all(10),
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: isSubmitting ? null : () => Navigator.pop(ctx),
              child: const Text('Đóng'),
            ),
            ElevatedButton(
              onPressed: isSubmitting
                  ? null
                  : () async {
                      final reason = reasonController.text.trim();
                      if (reason.isEmpty) {
                        FeedbackDialog.warning.show(
                          ctx,
                          'Vui lòng nhập lý do hủy ca',
                        );
                        return;
                      }
                      setDialogState(() => isSubmitting = true);
                      try {
                        await VendorSlotRepository().cancelSlot(
                          widget.slot!.serviceId,
                          widget.slot!.slotId,
                          reason,
                        );
                        if (!ctx.mounted) return;
                        Navigator.pop(ctx);
                        if (mounted) {
                          FeedbackDialog.success.show(
                            context,
                            'Đã gửi yêu cầu hủy ca khẩn cấp thành công',
                          );
                          Navigator.of(context).maybePop(true);
                        }
                      } catch (e) {
                        setDialogState(() => isSubmitting = false);
                        if (ctx.mounted) {
                          FeedbackDialog.error.show(ctx, 'Lỗi hủy ca: $e');
                        }
                      }
                    },
              style: ElevatedButton.styleFrom(
                backgroundColor: AppColors.error,
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(8),
                ),
              ),
              child: isSubmitting
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: Colors.white,
                      ),
                    )
                  : const Text('Xác nhận hủy ca'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  void dispose() {
    _unitsController.dispose();
    _dateController.dispose();
    _startTimeController.dispose();
    _endTimeController.dispose();
    super.dispose();
  }

  void _changeCapacity(int delta) {
    final newCap = _capacity + delta;
    if (newCap < _minAllowedCapacity) {
      FeedbackDialog.error.show(
        context,
        'Không thể giảm sức chứa dưới tổng số khách đã đặt & tạm giữ ($_minAllowedCapacity khách)',
      );
      return;
    }
    if (newCap < 1) return;
    setState(() {
      _capacity = newCap;
      _syncSelectedOptionsWithCompatibility();
    });
  }

  Future<void> _pickDate() async {
    final currentDt = DateTime.tryParse(_dateController.text) ?? DateTime.now();
    final picked = await AlarmWheelDateDialog.show(
      context,
      initialDate: currentDt,
      title: 'Chọn ngày áp dụng',
    );
    if (picked != null) {
      setState(() {
        _dateController.text =
            '${picked.year}-${picked.month.toString().padLeft(2, '0')}-${picked.day.toString().padLeft(2, '0')}';
      });
    }
  }

  Future<void> _pickTime({required bool isStart}) async {
    final currentStr = isStart
        ? _startTimeController.text
        : _endTimeController.text;
    final parts = currentStr.split(':');
    final initialHour = parts.isNotEmpty
        ? (int.tryParse(parts[0]) ?? (isStart ? 5 : 7))
        : (isStart ? 5 : 7);
    final initialMinute = parts.length > 1 ? (int.tryParse(parts[1]) ?? 0) : 0;

    final picked = await AlarmWheelTimeDialog.show(
      context,
      initialTime: TimeOfDay(hour: initialHour, minute: initialMinute),
      title: isStart ? 'Chọn giờ bắt đầu' : 'Chọn giờ kết thúc',
      subtitle: isStart
          ? 'Khung giờ bắt đầu ca chạy trải nghiệm'
          : 'Khung giờ kết thúc ca chạy trải nghiệm',
    );

    if (picked != null) {
      final formatted =
          '${picked.hour.toString().padLeft(2, '0')}:${picked.minute.toString().padLeft(2, '0')}';
      setState(() {
        if (isStart) {
          _startTimeController.text = formatted;
        } else {
          _endTimeController.text = formatted;
        }
      });
    }
  }

  List<String>? _validateAndResolveSelectedOptionIds() {
    _syncSelectedOptionsWithCompatibility();
    final activeOpts = _activeOptions;
    if (activeOpts.isEmpty) return const [];
    final compatibleIds = activeOpts
        .where((o) => _evaluateOptionCompatibility(o).isCompatible)
        .map((o) => o.id)
        .toSet();
    if (compatibleIds.isEmpty) {
      FeedbackDialog.warning.show(
        context,
        'Cấu hình ca hiện tại không phù hợp với bất kỳ gói bán nào của dịch vụ. Vui lòng điều chỉnh lại sức chứa hoặc phương tiện.',
      );
      return null;
    }
    final selected = activeOpts
        .where((o) => _selectedOptionIds.contains(o.id))
        .map((o) => o.id)
        .toList();
    if (selected.isEmpty) {
      FeedbackDialog.warning.show(
        context,
        'Vui lòng chọn ít nhất 1 gói bán tương thích cho ca này.',
      );
      return null;
    }
    return selected;
  }

  List<
    ({ServiceSlotModel slot, int unitNumber, VendorEquipmentModel equipment})
  >
  _findMissingEquipmentLinks(List<ServiceSlotModel> slots) {
    if (_inventoryType != 'SHARED_CAPACITY_UNITS' ||
        _assignedEquipment.isEmpty) {
      return const [];
    }
    final missing =
        <
          ({
            ServiceSlotModel slot,
            int unitNumber,
            VendorEquipmentModel equipment,
          })
        >[];
    for (final s in slots) {
      for (int i = 0; i < _assignedEquipment.length; i++) {
        final unitNumber = i + 1;
        final eq = _assignedEquipment[i];
        final alreadyLinked = s.units.any(
          (u) =>
              ((u['unitNumber'] as num?)?.toInt() == unitNumber) &&
              (u['equipmentId']?.toString() == eq.id),
        );
        if (!alreadyLinked) {
          missing.add((slot: s, unitNumber: unitNumber, equipment: eq));
        }
      }
    }
    return missing;
  }

  Future<List<String>> _attachMissingEquipmentLinks(
    List<ServiceSlotModel> slots,
  ) async {
    final missing = _findMissingEquipmentLinks(slots);
    if (missing.isEmpty) return const [];

    final failures = <String>[];
    for (final entry in missing) {
      try {
        await _equipmentRepo.attachEquipmentToSlot(
          equipmentId: entry.equipment.id,
          slotId: entry.slot.id,
          unitNumber: entry.unitNumber,
        );
        final idx = entry.slot.units.indexWhere(
          (u) => (u['unitNumber'] as num?)?.toInt() == entry.unitNumber,
        );
        if (idx != -1) {
          entry.slot.units[idx] = {
            ...entry.slot.units[idx],
            'equipmentId': entry.equipment.id,
          };
        } else {
          entry.slot.units.add({
            'unitNumber': entry.unitNumber,
            'capacity': entry.equipment.capacity,
            'equipmentId': entry.equipment.id,
          });
        }
      } catch (e) {
        failures.add(
          'Ca ${entry.slot.slotDate} ${entry.slot.startTime} - Đơn vị #${entry.unitNumber} (${entry.equipment.name}): $e',
        );
      }
    }
    return failures;
  }

  Future<void> _retryPendingEquipmentAttachments() async {
    final slots =
        _pendingBatchCreatedSlots ??
        (_pendingSingleCreatedSlot != null
            ? [_pendingSingleCreatedSlot!]
            : const <ServiceSlotModel>[]);
    if (slots.isEmpty) return;

    setState(() {
      _isSaving = true;
      _equipmentLinkWarning = null;
    });
    try {
      final failures = await _attachMissingEquipmentLinks(slots);
      if (failures.isNotEmpty) {
        if (mounted) {
          setState(() {
            _equipmentLinkWarning =
                'Đã tạo ${slots.length} ca nhưng còn thiếu liên kết thiết bị:\n${failures.join('\n')}';
          });
          FeedbackDialog.warning.show(
            context,
            'Còn ${failures.length} đơn vị chưa gắn được thiết bị. Vui lòng thử gắn lại.',
          );
        }
        return;
      }
      _pendingSingleCreatedSlot = null;
      _pendingBatchCreatedSlots = null;
      _equipmentLinkWarning = null;
      if (mounted) {
        FeedbackDialog.success.show(
          context,
          'Đã gắn đủ thiết bị cho ${slots.length} ca chạy.',
        );
        Navigator.of(context).maybePop();
      }
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  bool get _pastStart {
    if (_isEdit || _creationMode != 0) return false;
    final begin = DateTime.tryParse('${_dateController.text}T${_startTimeController.text}+07:00');
    return begin == null || !begin.isAfter(DateTime.now());
  }

  Future<void> _saveSlot() async {
    if (_hasPendingEquipmentAttachment) {
      await _retryPendingEquipmentAttachments();
      return;
    }
    if (_pastStart) {
      FeedbackDialog.warning.show(context, 'Vui lòng chọn giờ bắt đầu trong tương lai.');
      return;
    }
    final date = _dateController.text.trim();
    final start = _startTimeController.text.trim();
    final end = _endTimeController.text.trim();

    final startParts = start.split(':');
    final endParts = end.split(':');
    if (startParts.length >= 2 && endParts.length >= 2) {
      final sH = int.tryParse(startParts[0]) ?? 0;
      final sM = int.tryParse(startParts[1]) ?? 0;
      final eH = int.tryParse(endParts[0]) ?? 0;
      final eM = int.tryParse(endParts[1]) ?? 0;
      if (sH * 60 + sM >= eH * 60 + eM) {
        FeedbackDialog.warning.show(
          context,
          'Giờ bắt đầu ($start) phải trước giờ kết thúc ($end)',
        );
        return;
      }
    }

    final units = <Map<String, dynamic>>[];
    int totalEffectiveCap = _capacity;
    if (_isEdit) {
      if (_inventoryType == 'SHARED_CAPACITY_UNITS') {
        if (_editingUnits.isEmpty ||
            _effectiveUnitCapacities.any((c) => c <= 0)) {
          FeedbackDialog.error.show(
            context,
            'Thiếu dữ liệu sức chứa của phương tiện.',
          );
          return;
        }
        units.addAll(_editingUnits);
        totalEffectiveCap = _capacity;
      }
    } else if (_inventoryType == 'SHARED_CAPACITY_UNITS') {
      if (_assignedEquipment.isEmpty) {
        FeedbackDialog.warning.show(
          context,
          'Vui lòng gán ít nhất một phương tiện từ kho cho ca này',
        );
        return;
      }
      for (int i = 0; i < _assignedEquipment.length; i++) {
        units.add({
          'unitNumber': i + 1,
          'capacity': _assignedEquipment[i].capacity,
          'equipmentId': _assignedEquipment[i].id,
        });
      }
      totalEffectiveCap = _assignedEquipment.fold<int>(
        0,
        (sum, u) => sum + u.capacity,
      );
    }

    if (totalEffectiveCap < _minAllowedCapacity) {
      FeedbackDialog.warning.show(
        context,
        'Sức chứa tối thiểu phải từ $_minAllowedCapacity khách trở lên (đã có $_bookedCount khách đặt)',
      );
      return;
    }

    final selectedOptionIds = _validateAndResolveSelectedOptionIds();
    if (selectedOptionIds == null) return;

    setState(() {
      _isSaving = true;
      _equipmentLinkWarning = null;
    });

    DateTime parsedDate = DateTime.tryParse(date) ?? DateTime.now();

    final newSlot = ServiceSlotModel(
      slotId:
          widget.slot?.slotId ??
          'slt-${DateTime.now().millisecondsSinceEpoch % 10000}',
      serviceId: widget.serviceId,
      date: parsedDate,
      slotDate: date,
      startTime: start.length == 5 ? '$start:00' : start,
      endTime: end.length == 5 ? '$end:00' : end,
      inventoryType: _inventoryType,
      units: units,
      optionIds: selectedOptionIds,
      capacity: totalEffectiveCap,
      bookedCount: _bookedCount,
      heldCount: _heldCount,
      isBlocked: _isBlocked,
      createdAt: widget.slot?.createdAt ?? DateTime.now(),
      updatedAt: DateTime.now(),
    );

    try {
      final saved =
          _pendingSingleCreatedSlot ?? await _slotRepo.saveSlot(newSlot);
      if (!_isEdit && _inventoryType == 'SHARED_CAPACITY_UNITS') {
        final failures = await _attachMissingEquipmentLinks([saved]);
        if (failures.isNotEmpty) {
          if (mounted) {
            setState(() {
              _pendingSingleCreatedSlot = saved;
              _equipmentLinkWarning =
                  'Đã tạo ca nhưng còn thiếu liên kết thiết bị:\n${failures.join('\n')}';
            });
            FeedbackDialog.warning.show(
              context,
              'Đã tạo ca nhưng chưa gắn đủ thiết bị (${failures.length} đơn vị lỗi). Bấm Lưu lại để chỉ gắn tiếp phần còn thiếu.',
            );
          }
          return;
        }
      }
      _pendingSingleCreatedSlot = null;
      _equipmentLinkWarning = null;
      if (mounted) {
        FeedbackDialog.success.show(context, 'Đã lưu ca chạy thành công');
        Navigator.of(context).maybePop();
      }
    } catch (e) {
      if (mounted) {
        FeedbackDialog.error.show(context, 'Lỗi lưu ca chạy: $e');
      }
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  Future<void> _saveBatchSlots() async {
    if (_hasPendingEquipmentAttachment) {
      await _retryPendingEquipmentAttachments();
      return;
    }
    final start = _startTimeController.text.trim();
    final end = _endTimeController.text.trim();

    final startParts = start.split(':');
    final endParts = end.split(':');
    if (startParts.length >= 2 && endParts.length >= 2) {
      final sH = int.tryParse(startParts[0]) ?? 0;
      final sM = int.tryParse(startParts[1]) ?? 0;
      final eH = int.tryParse(endParts[0]) ?? 0;
      final eM = int.tryParse(endParts[1]) ?? 0;
      if (sH * 60 + sM >= eH * 60 + eM) {
        FeedbackDialog.warning.show(
          context,
          'Giờ bắt đầu ($start) phải trước giờ kết thúc ($end)',
        );
        return;
      }
    }

    if (_selectedBatchDays.isEmpty) {
      FeedbackDialog.warning.show(
        context,
        'Vui lòng chọn ít nhất 1 thứ trong tuần',
      );
      return;
    }

    final startDate = DateTime.now();
    final endDate = startDate.add(Duration(days: _batchWeeks * 7));

    final units = <Map<String, dynamic>>[];
    int totalEffectiveCap = _capacity;
    if (_inventoryType == 'SHARED_CAPACITY_UNITS') {
      if (_assignedEquipment.isEmpty) {
        FeedbackDialog.warning.show(
          context,
          'Vui lòng gán ít nhất một phương tiện từ kho cho ca này',
        );
        return;
      }
      for (int i = 0; i < _assignedEquipment.length; i++) {
        units.add({
          'unitNumber': i + 1,
          'capacity': _assignedEquipment[i].capacity,
          'equipmentId': _assignedEquipment[i].id,
        });
      }
      totalEffectiveCap = _assignedEquipment.fold<int>(
        0,
        (sum, u) => sum + u.capacity,
      );
    }

    final selectedOptionIds = _validateAndResolveSelectedOptionIds();
    if (selectedOptionIds == null) return;

    setState(() {
      _isSaving = true;
      _equipmentLinkWarning = null;
    });
    try {
      final created =
          _pendingBatchCreatedSlots ??
          await _slotRepo.batchCreateSlots(
            serviceId: widget.serviceId,
            startDate: startDate,
            endDate: endDate,
            daysOfWeek: _selectedBatchDays.toList(),
            slotTemplates: [
              {
                'startTime': start.length == 5 ? '$start:00' : start,
                'endTime': end.length == 5 ? '$end:00' : end,
                'inventoryType': _inventoryType,
                'capacity': totalEffectiveCap,
                'units': units,
                if (selectedOptionIds.isNotEmpty)
                  'optionIds': selectedOptionIds,
              },
            ],
          );

      if (_inventoryType == 'SHARED_CAPACITY_UNITS') {
        final failures = await _attachMissingEquipmentLinks(created);
        if (failures.isNotEmpty) {
          if (mounted) {
            setState(() {
              _pendingBatchCreatedSlots = created;
              _equipmentLinkWarning =
                  'Đã tạo ${created.length} ca nhưng còn thiếu liên kết thiết bị:\n${failures.join('\n')}';
            });
            FeedbackDialog.error.show(
              context,
              'Đã tạo ${created.length} ca nhưng còn ${failures.length} đơn vị chưa gắn được thiết bị. Bấm Tạo ca lại để chỉ gắn tiếp phần còn thiếu.',
            );
          }
          return;
        }
      }
      _pendingBatchCreatedSlots = null;
      _equipmentLinkWarning = null;
      if (mounted) {
        FeedbackDialog.success.show(
          context,
          'Đã tạo thành công ${created.length} ca chạy theo lịch tuần',
        );
        Navigator.of(context).maybePop();
      }
    } catch (e) {
      if (mounted) {
        FeedbackDialog.error.show(context, 'Lỗi tạo ca hàng loạt: $e');
      }
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final service =
        _db.services
            .where((s) => s.serviceId == widget.serviceId)
            .firstOrNull ??
        (_db.services.isNotEmpty ? _db.services.first : null);

    return Scaffold(
      backgroundColor: AppColors.surface,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded, color: AppColors.tertiary),
          onPressed: () => Navigator.of(context).maybePop(),
        ),
        title: LocalizedText(
          _isEdit
              ? 'Chỉnh sửa ca chạy'
              : (_creationMode == 1 ? 'Tạo ca theo tuần' : 'Tạo ca đơn'),
          style: const TextStyle(
            fontWeight: FontWeight.bold,
            fontSize: 18,
            color: AppColors.onSurface,
          ),
        ),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16.0, 16.0, 16.0, 40.0),
          child: _slotForm(service),
        ),
      ),
    );
  }

  void _selectGuestCapacity() {
    if (_isEdit) {
      FeedbackDialog.warning.show(
        context,
        'Không thể đổi loại sức chứa của ca đã lưu.',
      );
      return;
    }
    if (_isPrivateRequirementEnforced) {
      FeedbackDialog.info.show(
        context,
        'Dịch vụ có gói bao trọn đang hoạt động. Gói bao trọn cần một phương tiện/thiết bị riêng cho mỗi lượt đặt.',
      );
      return;
    }
    if (_hasPendingEquipmentAttachment) return;
    setState(() {
      _userManuallySelectedInventoryType = true;
      _inventoryType = 'PERSON_LIMIT';
      _syncSelectedOptionsWithCompatibility();
    });
  }

  void _selectVehicleCapacity() {
    if (_isEdit) {
      FeedbackDialog.warning.show(
        context,
        'Không thể đổi loại sức chứa của ca đã lưu.',
      );
      return;
    }
    if (_hasPendingEquipmentAttachment) return;
    setState(() {
      _userManuallySelectedInventoryType = true;
      _inventoryType = 'SHARED_CAPACITY_UNITS';
      if (_assignedEquipment.isEmpty) {
        _autoAssignEquipmentForService();
      }
      _syncSelectedOptionsWithCompatibility();
    });
  }

  void _removeVehicle(int idx) => setState(() {
    _assignedEquipment.removeAt(idx);
    if (_assignedEquipment.isNotEmpty) {
      _capacity = _assignedEquipment.fold<int>(0, (s, e) => s + e.capacity);
    }
    _syncSelectedOptionsWithCompatibility();
  });

  static const _sectionStyle = TextStyle(
    fontSize: 16,
    fontWeight: FontWeight.w700,
    color: AppColors.onSurface,
  );
  static const _hintStyle = TextStyle(
    fontSize: 13,
    height: 1.4,
    color: AppColors.tertiary,
  );
  static const _rule = Divider(
    height: 36,
    thickness: 1,
    color: AppColors.surfaceContainerHigh,
  );

  Widget _slotField(String value, VoidCallback onTap, {bool calendar = false}) {
    return Material(
      color: AppColors.surfaceContainerLow,
      borderRadius: BorderRadius.circular(10),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(10),
        child: Container(
          constraints: const BoxConstraints(minHeight: 50),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
          child: Row(
            children: [
              Expanded(child: Text(value, style: _sectionStyle)),
              Icon(
                calendar
                    ? Icons.calendar_month_rounded
                    : Icons.unfold_more_rounded,
                size: 21,
                color: AppColors.secondary,
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _weeklySchedule() {
    const days = [
      {'key': 'MONDAY', 'label': 'T2'},
      {'key': 'TUESDAY', 'label': 'T3'},
      {'key': 'WEDNESDAY', 'label': 'T4'},
      {'key': 'THURSDAY', 'label': 'T5'},
      {'key': 'FRIDAY', 'label': 'T6'},
      {'key': 'SATURDAY', 'label': 'T7'},
      {'key': 'SUNDAY', 'label': 'CN'},
    ];

    Widget dayButton(Map<String, String> day) {
      final key = day['key']!;
      final active = _selectedBatchDays.contains(key);
      return Semantics(
        selected: active,
        child: TextButton(
          onPressed: () => setState(() {
            if (active) {
              if (_selectedBatchDays.length > 1) _selectedBatchDays.remove(key);
            } else {
              _selectedBatchDays.add(key);
            }
          }),
          style: TextButton.styleFrom(
            foregroundColor: active ? Colors.white : AppColors.tertiary,
            backgroundColor: active
                ? AppColors.secondary
                : AppColors.surfaceContainerLow,
            minimumSize: const Size(40, 44),
            padding: EdgeInsets.zero,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(10),
            ),
          ),
          child: Text(day['label']!),
        ),
      );
    }

    Widget preset(String title, Iterable<String> keys, {bool replace = true}) =>
        TextButton(
          onPressed: () => setState(() {
            if (replace) _selectedBatchDays.clear();
            _selectedBatchDays.addAll(keys);
          }),
          style: TextButton.styleFrom(foregroundColor: AppColors.secondary),
          child: LocalizedText(title),
        );
    final keys = days.map((day) => day['key']!);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const LocalizedText('Chọn các thứ áp dụng', style: _sectionStyle),
        const SizedBox(height: 10),
        LayoutBuilder(
          builder: (context, constraints) {
            final gap = constraints.maxWidth >= 304 ? 4.0 : 1.0;
            final width = (constraints.maxWidth - 6 * gap) / 7;
            return Wrap(
              spacing: gap,
              runSpacing: 4,
              children: [
                for (final day in days)
                  SizedBox(
                    width: width < 40 ? 44 : width,
                    child: dayButton(day),
                  ),
              ],
            );
          },
        ),
        Wrap(
          alignment: WrapAlignment.spaceBetween,
          children: [
            preset('Cả tuần', keys, replace: false),
            preset('T2 - T6', keys.take(5)),
            preset('Cuối tuần (T7, CN)', keys.skip(5)),
          ],
        ),
        const SizedBox(height: 8),
        const LocalizedText('Thời gian áp dụng', style: _sectionStyle),
        const SizedBox(height: 10),
        _segments([
          for (final weeks in const [1, 2, 4])
            _mode(
              '$weeks tuần tới',
              _batchWeeks == weeks,
              () => setState(() => _batchWeeks = weeks),
            ),
        ]),
      ],
    );
  }

  Widget _editingVehicle(int idx) {
    final u = _editingUnits[idx];
    final uNum = (u['unitNumber'] as num?)?.toInt() ?? (idx + 1);
    final uCap = (u['capacity'] as num?)?.toInt() ?? 0;
    final eqId = u['equipmentId']?.toString();

    String displayName = u['equipmentName']?.toString() ?? '';
    if (displayName.isEmpty && eqId != null && eqId.isNotEmpty) {
      final matchedEq = _warehouseEquipment.firstWhere(
        (e) => e.id == eqId,
        orElse: () => VendorEquipmentModel(
          id: eqId,
          name: '',
          compatibilityGroup: '',
          capacity: uCap,
        ),
      );
      if (matchedEq.name.isNotEmpty) {
        displayName = matchedEq.name;
      }
    }
    if (displayName.isEmpty) {
      displayName = 'Đơn vị #$uNum';
    }

    return Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                uCap > 0
                    ? '$displayName ($uCap chỗ)'
                    : '$displayName (chưa rõ sức chứa)',
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
              LocalizedText(
                eqId != null
                    ? 'Đã gán phương tiện từ kho'
                    : 'Chưa liên kết phương tiện cụ thể',
                style: _hintStyle,
              ),
            ],
          ),
        ),
        TextButton(
          onPressed: _detachingUnits.contains(uNum)
              ? null
              : () => _openChangeEquipmentDialog(idx),
          style: TextButton.styleFrom(foregroundColor: AppColors.secondary),
          child: LocalizedText(eqId != null ? 'Đổi' : 'Gán'),
        ),
        if (eqId != null && eqId.isNotEmpty)
          TextButton(
            onPressed: _detachingUnits.contains(uNum)
                ? null
                : () => _detachEquipment(u, uNum, eqId),
            child: const LocalizedText('Gỡ'),
          ),
      ],
    );
  }

  Widget _segments(List<Widget> children) => Container(
    padding: const EdgeInsets.all(3),
    decoration: BoxDecoration(
      color: AppColors.surfaceContainerLow,
      borderRadius: BorderRadius.circular(12),
    ),
    child: Row(children: children),
  );

  Widget _mode(String label, bool active, VoidCallback onTap) => Expanded(
    child: Semantics(
      selected: active,
      child: TextButton(
        onPressed: onTap,
        style: TextButton.styleFrom(
          foregroundColor: active ? Colors.white : AppColors.tertiary,
          backgroundColor: active ? AppColors.secondary : Colors.transparent,
          minimumSize: const Size(0, 48),
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 10),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(9)),
        ),
        child: LocalizedText(
          label,
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
        ),
      ),
    ),
  );

  Widget _slotForm(ServiceModel? service) {
    final weekly = !_isEdit && _creationMode == 1;
    final single = !_isEdit && !weekly;
    final totalExpectedSlots = _selectedBatchDays.length * _batchWeeks;
    // Keep the ISO date used by the picker and the booking API unchanged.
    final date = _dateController.text.split('-').reversed.join('/');
    final start = _startTimeController.text;
    final end = _endTimeController.text;
    final units = _inventoryType == 'SHARED_CAPACITY_UNITS';
    final missingVehicle = units && _effectiveUnitCapacities.isEmpty;
    final hasCompatibleOption = _activeOptions.any(
      (option) => _evaluateOptionCompatibility(option).isCompatible,
    );
    final duration = service?.durationMinutes ?? 0;

    Widget shortcut(String label, bool selected, VoidCallback onTap) =>
        TextButton(
          onPressed: onTap,
          style: TextButton.styleFrom(
            foregroundColor: AppColors.secondary,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            minimumSize: const Size(48, 44),
            backgroundColor: selected
                ? AppColors.secondary.withValues(alpha: 0.09)
                : Colors.transparent,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(8),
            ),
          ),
          child: LocalizedText(
            label,
            style: TextStyle(
              fontWeight: selected ? FontWeight.bold : FontWeight.w500,
            ),
          ),
        );

    Widget timeField(String title, String time, bool isStart) => Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          LocalizedText(title, style: _hintStyle),
          const SizedBox(height: 6),
          _slotField(time, () => _pickTime(isStart: isStart)),
        ],
      ),
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const LocalizedText('Dịch vụ', style: _hintStyle),
        const SizedBox(height: 4),
        Text(
          service?.nameVi ?? 'Dịch vụ trải nghiệm biển',
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: _sectionStyle.copyWith(fontSize: 18, height: 1.35),
        ),
        if (service?.meetingPointName.isNotEmpty ?? false) ...[
          const SizedBox(height: 4),
          Text(service!.meetingPointName, style: _hintStyle),
        ],
        _rule,

        if (_isEdit) ...[
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            spacing: 8,
            runSpacing: 4,
            children: [
              Text(date, style: _sectionStyle),
              Text('$start – $end', style: _sectionStyle),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            'Đã đặt: $_bookedCount khách${_heldCount > 0 ? ' · Tạm giữ: $_heldCount khách' : ''}',
            style: _hintStyle,
          ),
          _rule,
          const LocalizedText('Trạng thái ca', style: _sectionStyle),
          const SizedBox(height: 10),
          _segments([
            _mode(
              'Mở đón khách',
              !_isBlocked,
              () => setState(() => _isBlocked = false),
            ),
            _mode(
              'Tạm đóng ca',
              _isBlocked,
              () => setState(() => _isBlocked = true),
            ),
          ]),
        ] else ...[
          if (weekly)
            _weeklySchedule()
          else ...[
            Row(
              children: [
                const Expanded(
                  child: LocalizedText('Ngày', style: _sectionStyle),
                ),
                shortcut('Hôm nay', _isDateToday, _setDateToday),
                shortcut('Ngày mai', _isDateTomorrow, _setDateTomorrow),
              ],
            ),
            const SizedBox(height: 8),
            _slotField(date, _pickDate, calendar: true),
          ],
          const SizedBox(height: 22),
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 8,
            children: [
              const LocalizedText('Giờ', style: _sectionStyle),
              Text(
                '$_slotDurationMinutes phút${duration > 0 ? ' · $duration phút/lượt' : ''}',
                style: _hintStyle,
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              timeField('Bắt đầu', start, true),
              const SizedBox(width: 12),
              timeField('Kết thúc', end, false),
            ],
          ),
        ],
        _rule,
        const LocalizedText('Sức chứa', style: _sectionStyle),
        const SizedBox(height: 12),
        if (!_isEdit) ...[
          _segments([
            _mode('Tổng số khách', !units, _selectGuestCapacity),
            _mode('Từng phương tiện', units, _selectVehicleCapacity),
          ]),
          const SizedBox(height: 14),
          if (_isPrivateRequirementEnforced && !missingVehicle)
            const LocalizedText(
              'Mỗi lượt đặt bao trọn cần một phương tiện riêng.',
              style: _hintStyle,
            ),
        ],
        if (_isEdit && units) ...[
          if (missingVehicle)
            Text(
              'Ca này thiếu dữ liệu phương tiện.',
              style: _hintStyle.copyWith(color: AppColors.iconWarning),
            )
          else
            Text('Cố định: $_capacity khách', style: _hintStyle),
          for (int idx = 0; idx < _editingUnits.length; idx++) ...[
            const SizedBox(height: 10),
            _editingVehicle(idx),
          ],
        ] else if (!_isEdit || _inventoryType == 'PERSON_LIMIT') ...[
          if (!units)
            Row(
              children: [
                IconButton.outlined(
                  onPressed: () => _changeCapacity(-1),
                  tooltip: 'Giảm số khách',
                  icon: const Icon(Icons.remove_rounded),
                  style: _stepStyle,
                ),
                Expanded(
                  child: Text(
                    '$_capacity khách / ca',
                    textAlign: TextAlign.center,
                    style: _sectionStyle.copyWith(fontSize: 18),
                  ),
                ),
                IconButton.outlined(
                  onPressed: () => _changeCapacity(1),
                  tooltip: 'Tăng số khách',
                  icon: const Icon(Icons.add_rounded),
                  style: _stepStyle,
                ),
              ],
            )
          else ...[
            for (final entry in _assignedEquipment.asMap().entries)
              Row(
                children: [
                  Expanded(
                    child: Text(
                      entry.value.name,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                  ),
                  Text('${entry.value.capacity} khách', style: _hintStyle),
                  IconButton(
                    tooltip: 'Gỡ thiết bị',
                    onPressed: _hasPendingEquipmentAttachment
                        ? null
                        : () => _removeVehicle(entry.key),
                    icon: const Icon(Icons.close_rounded, size: 20),
                  ),
                ],
              ),
            OutlinedButton.icon(
              onPressed: _hasPendingEquipmentAttachment
                  ? null
                  : _openAssignEquipmentSheet,
              icon: const Icon(Icons.add_rounded),
              label: LocalizedText(
                _assignedEquipment.isEmpty
                    ? 'Gán phương tiện từ kho'
                    : 'Gán thêm phương tiện từ kho',
              ),
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.secondary,
                minimumSize: const Size(0, 48),
                side: const BorderSide(color: AppColors.secondary),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(10),
                ),
              ),
            ),
          ],

          if (missingVehicle) ...[
            const SizedBox(height: 8),
            LocalizedText(
              _isPrivateRequirementEnforced
                  ? 'Hãy gán phương tiện. Mỗi lượt đặt bao trọn cần một phương tiện riêng.'
                  : 'Hãy gán phương tiện để xác định sức chứa.',
              style: _hintStyle.copyWith(color: AppColors.iconWarning),
            ),
          ],
          if (_isEdit && _minAllowedCapacity > 0) ...[
            const SizedBox(height: 8),
            Text(
              'Tối thiểu $_minAllowedCapacity khách.',
              style: _hintStyle,
            ),
          ],
        ],
        _rule,
        const LocalizedText('Kiểm tra gói', style: _sectionStyle),
        const SizedBox(height: 8),
        if (_isLoadingOptions)
          const Center(child: CircularProgressIndicator())
        else if (_optionsLoadError != null) ...[
          Text(
            'Không thể tải gói dịch vụ: $_optionsLoadError',
            style: _hintStyle,
          ),
          TextButton(
            onPressed: _detectServicePackageMode,
            child: const LocalizedText('Thử lại'),
          ),
        ] else if (_activeOptions.isEmpty)
          const LocalizedText(
            'Chưa có gói riêng. Ca dùng sức chứa đã chọn.',
            style: _hintStyle,
          )
        else ...[
          for (final opt in _activeOptions)
            _optionRow(opt, showReason: !missingVehicle),
          if (_selectedOptionIds.isEmpty &&
              !missingVehicle &&
              (single || hasCompatibleOption))
            const LocalizedText(
              'Chọn ít nhất 1 gói phù hợp.',
              style: TextStyle(color: AppColors.iconWarning),
            ),
          if (_equipmentLinkWarning != null) ...[
            Text(
              _equipmentLinkWarning!,
              style: const TextStyle(color: AppColors.iconWarning),
            ),
            OutlinedButton(
              key: const Key('retry-attach-equipment-btn'),
              onPressed: _isSaving ? null : _retryPendingEquipmentAttachments,
              child: const Text('Thử gắn lại thiết bị'),
            ),
          ],
        ],
        if (!missingVehicle && (single || hasCompatibleOption)) ...[
          const SizedBox(height: 8),
          const LocalizedText(
            'Gói phù hợp không đảm bảo còn chỗ thực tế.',
            style: _hintStyle,
          ),
        ],
        if (!_isEdit && units && !missingVehicle) ...[
          const SizedBox(height: 14),
          Text(
            'Tổng sức chứa: $_effectiveTotalCapacity khách',
            style: _sectionStyle,
          ),
        ],
        const SizedBox(height: 14),
        if (_pastStart && !_hasPendingEquipmentAttachment)
          const Text('Vui lòng chọn giờ bắt đầu trong tương lai.'),
        ElevatedButton(
          onPressed: _isSaving || (!_hasPendingEquipmentAttachment && !_isEdit &&
              (_pastStart || _isLoadingOptions || missingVehicle || _effectiveTotalCapacity <= 0 ||
              start.compareTo(end) >= 0 || (_activeOptions.isNotEmpty &&
              (!hasCompatibleOption || _selectedOptionIds.isEmpty))))
              ? null : (weekly ? _saveBatchSlots : _saveSlot),
          style: ElevatedButton.styleFrom(
            minimumSize: const Size(0, 52),
            backgroundColor: AppColors.secondary,
            foregroundColor: Colors.white,
            elevation: 0,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
            ),
          ),
          child: _isSaving
              ? const SizedBox.square(
                  dimension: 18,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: Colors.white,
                  ),
                )
              : LocalizedText(
                  _isEdit
                      ? 'Lưu thay đổi ca chạy'
                      : weekly
                      ? 'Tạo hàng loạt $totalExpectedSlots ca chạy'
                      : 'Tạo ca',
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.bold,
                  ),
                ),
        ),
        if (_isEdit) ...[
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: _showCancelSlotEmergencyDialog,
            style: OutlinedButton.styleFrom(
              foregroundColor: AppColors.error,
              side: const BorderSide(color: AppColors.error),
              minimumSize: const Size(0, 48),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
            icon: const Icon(Icons.warning_rounded, size: 22),
            label: const LocalizedText(
              'Hủy ca chạy khẩn cấp (Hoàn tiền khách)',
              textAlign: TextAlign.center,
            ),
          ),
        ],
      ],
    );
  }

  static final _stepStyle = IconButton.styleFrom(
    minimumSize: const Size.square(48),
    foregroundColor: AppColors.secondary,
    side: const BorderSide(color: AppColors.surfaceContainerHighest),
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
  );

  Widget _optionRow(VendorServiceOptionModel opt, {required bool showReason}) {
    final eval = _evaluateOptionCompatibility(opt);
    final isCompat = eval.isCompatible;
    final isSelected = isCompat && _selectedOptionIds.contains(opt.id);

    final canToggleOption = isCompat && !_hasPendingEquipmentAttachment;

    void toggleOption(bool? next) {
      if (!canToggleOption) return;
      setState(() {
        if (next ?? !isSelected) {
          _selectedOptionIds.add(opt.id);
        } else {
          _selectedOptionIds.remove(opt.id);
        }
      });
    }

    const green = Color(0xFF15803D);
    return InkWell(
      onTap: canToggleOption ? () => toggleOption(!isSelected) : null,
      child: Row(
        children: [
          Checkbox(
            key: Key('option-checkbox-${opt.id}'),
            value: isSelected,
            onChanged: canToggleOption ? toggleOption : null,
            activeColor: AppColors.secondary,
            checkColor: Colors.white,
          ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  opt.name,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                if (!isCompat && showReason)
                  Text(
                    eval.reason,
                    style: _hintStyle.copyWith(color: AppColors.iconWarning),
                  ),
              ],
            ),
          ),
          if (isCompat)
            const Icon(
              Icons.check_circle_rounded,
              color: green,
              size: 22,
              semanticLabel: 'Phù hợp',
            ),
        ],
      ),
    );
  }
}
