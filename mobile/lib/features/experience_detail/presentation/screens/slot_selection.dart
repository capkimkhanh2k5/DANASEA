import '../../../../core/models/danasea_models.dart';

ServiceSlotModel? selectAvailableSlot(
  List<ServiceSlotModel> slots,
  ServiceSlotModel? previous,
) {
  final open = slots.where((slot) => slot.isAvailable);
  if (previous == null) return open.firstOrNull;
  final sameOption = open.where((slot) => slot.optionId == previous.optionId);
  return sameOption
          .where((slot) => slot.startTime == previous.startTime)
          .firstOrNull ??
      sameOption.firstOrNull;
}
