/// Standardized business code display formatter (synced with Backend `DisplayCodeFormatter.java`).
/// Preserves raw UUIDs for APIs, backend queries, and navigation.
class DisplayCodePrefix {
  static const String order = 'ORD';
  static const String subOrder = 'SUB';
  static const String dispute = 'DISP';
  static const String refund = 'REF';
  static const String payout = 'PAYV';
  static const String payment = 'PAYU';
  static const String settlement = 'STL';
  static const String service = 'SRV';
  static const String slot = 'SLOT';
  static const String itinerary = 'ITIN';
  static const String equipment = 'EQP';
  static const String review = 'REV';
  static const String vendor = 'VEN';
  static const String user = 'USR';
  static const String riskCase = 'CASE';
  static const String application = 'APP';
  static const String document = 'DOC';
  static const String log = 'LOG';
}

const Map<String, String> _legacyPrefixAliases = {
  'CUST': DisplayCodePrefix.user,
  'USER': DisplayCodePrefix.user,
  'SVC': DisplayCodePrefix.service,
  'EQ': DisplayCodePrefix.equipment,
  'VND': DisplayCodePrefix.vendor,
  'DNS': DisplayCodePrefix.order,
};

final RegExp _alreadyPrefixedRegex =
    RegExp(r'^#?([A-Za-z]{2,6})-([0-9A-Za-z]{4,12}(?:-\d+)?)$');
final RegExp _uuidRegex = RegExp(
  r'[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}',
);

String canonicalizeDisplayPrefix(String? rawPrefix) {
  final upper = (rawPrefix ?? DisplayCodePrefix.order).trim().toUpperCase();
  if (upper.isEmpty) return DisplayCodePrefix.order;
  return _legacyPrefixAliases[upper] ?? upper;
}

/// Checks whether a 32-char hex string (no dashes) is a deterministic repo seed UUID.
/// Does NOT use the old distinct-char <= 2 heuristic on the first 8 chars,
/// so real UUIDv4s starting with e.g. `eeeeeeee-1234-4abc-...` are never misclassified.
bool isSeedHex(String cleanHex) {
  final lower = cleanHex.replaceAll('-', '').toLowerCase();
  if (lower.length != 32) return false;
  // Zero-padded seed: 8 hex chars + 20 zeros + 4 hex chars
  if (lower.substring(8, 28) == '00000000000000000000') {
    return true;
  }
  // Repeat-char seed: 28 identical chars + 4 hex chars (e.g. 7777...-7704, eeee...-0401)
  if (lower.substring(0, 28).split('').toSet().length == 1) {
    return true;
  }
  return false;
}

String formatDisplayCode(String? id, {String prefix = DisplayCodePrefix.order}) {
  if (id == null || id.trim().isEmpty) return '';
  final trimmed = id.trim();
  final prefixedMatch = _alreadyPrefixedRegex.firstMatch(trimmed);
  if (prefixedMatch != null) {
    final existingPrefix = prefixedMatch.group(1)!.toUpperCase();
    final codePart = prefixedMatch.group(2)!.toUpperCase();
    final canonical = _legacyPrefixAliases[existingPrefix] ?? existingPrefix;
    return '$canonical-$codePart';
  }
  final effectivePrefix = canonicalizeDisplayPrefix(prefix);
  final clean = trimmed.replaceAll('-', '');
  if (clean.isEmpty) return '';

  final code = isSeedHex(clean)
      ? (clean.substring(0, 4) + clean.substring(clean.length - 4))
      : (clean.length >= 8 ? clean.substring(0, 8) : clean);

  return '$effectivePrefix-${code.toUpperCase()}';
}

/// Helper that ensures exactly one leading '#' for UI tags: e.g. '#ORD-00010036', '#ORD-00010036-2'
String formatDisplayCodeWithHash(String? id, {String prefix = DisplayCodePrefix.order}) {
  final code = formatDisplayCode(id, prefix: prefix);
  if (code.isEmpty) return '';
  return code.startsWith('#') ? code : '#$code';
}

/// Prefers server-authoritative display code (preserving -2/-3 collision suffixes),
/// falling back to deterministic formatting of the raw UUID.
String resolveEntityDisplayCode(
  String? storedCode,
  String? id, {
  String prefix = DisplayCodePrefix.order,
}) {
  if (storedCode != null && storedCode.trim().isNotEmpty) {
    return formatDisplayCode(storedCode, prefix: prefix);
  }
  return formatDisplayCode(id, prefix: prefix);
}

String resolveEntityDisplayCodeWithHash(
  String? storedCode,
  String? id, {
  String prefix = DisplayCodePrefix.order,
}) {
  final code = resolveEntityDisplayCode(storedCode, id, prefix: prefix);
  if (code.isEmpty) return '';
  return code.startsWith('#') ? code : '#$code';
}

/// Matches user search input (with or without '#') against raw UUID, server code, or formatted code.
bool matchesDisplayCodeOrId(
  String input,
  String? targetId, {
  String prefix = DisplayCodePrefix.order,
  String? storedCode,
}) {
  final cleanInput = input.trim().replaceFirst(RegExp(r'^#'), '').toUpperCase();
  if (cleanInput.isEmpty) return false;
  final cleanTarget = (targetId ?? '').trim().toUpperCase();
  if (cleanTarget.isNotEmpty && cleanInput == cleanTarget) return true;
  if (storedCode != null && storedCode.trim().isNotEmpty) {
    final cleanStored = storedCode.trim().replaceFirst(RegExp(r'^#'), '').toUpperCase();
    if (cleanInput == cleanStored) return true;
  }
  final canonical = resolveEntityDisplayCode(storedCode, targetId, prefix: prefix).toUpperCase();
  if (canonical.isNotEmpty && cleanInput == canonical) return true;
  if (targetId != null && targetId.isNotEmpty) {
    if ((prefix == DisplayCodePrefix.payout || prefix == DisplayCodePrefix.payment) &&
        cleanInput == formatDisplayCode(targetId, prefix: 'PAY').toUpperCase()) {
      return true;
    }
  }
  return false;
}

String? _inferPrefixFromContext(String text, int offset) {
  final start = offset - 56 < 0 ? 0 : offset - 56;
  final window = text.substring(start, offset);
  var localStart = 0;
  for (final m in _uuidRegex.allMatches(window)) {
    if (m.end > localStart) localStart = m.end;
  }
  for (final m in RegExp(r'[,.;\n]|(?:\bvà\b|\band\b)', caseSensitive: false)
      .allMatches(window)) {
    if (m.end > localStart) localStart = m.end;
  }
  final before = window.substring(localStart).toLowerCase();
  if (RegExp(r'(?:mã\s*ca|ca\s*này|ca\s*khởi\s*hành|\bslot\b)').hasMatch(before)) return DisplayCodePrefix.slot;
  if (RegExp(r'(?:lịch\s*trình|\bitinerary\b)').hasMatch(before)) return DisplayCodePrefix.itinerary;
  if (RegExp(r'(?:đơn\s*phụ|đơn\s*con|sub[- ]?order)').hasMatch(before)) return DisplayCodePrefix.subOrder;
  if (RegExp(r'(?:khiếu\s*nại|tranh\s*chấp|\bdispute\b)').hasMatch(before)) return DisplayCodePrefix.dispute;
  if (RegExp(r'(?:dịch\s*vụ|\btour\b|\bservice\b)').hasMatch(before)) return DisplayCodePrefix.service;
  if (RegExp(r'(?:đánh\s*giá|\breview\b)').hasMatch(before)) return DisplayCodePrefix.review;
  if (RegExp(r'(?:hoàn\s*tiền|\brefund\b)').hasMatch(before)) return DisplayCodePrefix.refund;
  if (RegExp(r'(?:thiết\s*bị|\bequipment\b)').hasMatch(before)) return DisplayCodePrefix.equipment;
  if (RegExp(r'(?:rút\s*tiền|chi\s*trả|quyết\s*toán\s*ví|\bpayout\b)').hasMatch(before)) return DisplayCodePrefix.payout;
  if (RegExp(r'(?:thanh\s*toán|giao\s*dịch|\bpayment\b)').hasMatch(before)) return DisplayCodePrefix.payment;
  if (RegExp(r'(?:đối\s*soát|\bsettlement\b)').hasMatch(before)) return DisplayCodePrefix.settlement;
  if (RegExp(r'(?:đối\s*tác|nhà\s*cung\s*cấp|\bvendor\b)').hasMatch(before)) return DisplayCodePrefix.vendor;
  if (RegExp(r'(?:khách\s*hàng|người\s*dùng|tài\s*khoản|\buser\b|\bcustomer\b)').hasMatch(before)) return DisplayCodePrefix.user;
  if (RegExp(r'(?:hồ\s*sơ\s*rủi\s*ro|\bcase\b)').hasMatch(before)) return DisplayCodePrefix.riskCase;
  if (RegExp(r'(?:đơn\s*đăng\s*ký|\bapplication\b)').hasMatch(before)) return DisplayCodePrefix.application;
  if (RegExp(r'(?:đơn\s*hàng|mã\s*đơn|\border\b)').hasMatch(before)) return DisplayCodePrefix.order;
  return null;
}

/// Replaces any raw 36-char UUIDs in free text (such as AI replies or notifications).
/// Prefers [knownUuidToCode] when structured data provides exact mapping;
/// if type cannot be determined, avoids guessing a wrong business prefix.
String formatTextWithDisplayCodes(
  String? text, {
  Map<String, String>? knownUuidToCode,
}) {
  if (text == null || text.isEmpty) return '';
  return text.replaceAllMapped(_uuidRegex, (match) {
    final uuid = match.group(0)!;
    final lowerUuid = uuid.toLowerCase();
    final mapped = knownUuidToCode?[lowerUuid];
    if (mapped != null && mapped.trim().isNotEmpty) {
      return formatDisplayCodeWithHash(mapped);
    }
    final clean = lowerUuid.replaceAll('-', '');
    String? prefix;
    if (clean.startsWith('0001') || clean.startsWith('b001')) {
      prefix = DisplayCodePrefix.order;
    } else if (clean.startsWith('0002') || clean.startsWith('b002')) {
      prefix = DisplayCodePrefix.subOrder;
    } else if (clean.startsWith('0004')) {
      prefix = DisplayCodePrefix.refund;
    } else if (clean.startsWith('0005') || clean.startsWith('77777777')) {
      prefix = DisplayCodePrefix.dispute;
    } else if (clean.startsWith('0006')) {
      prefix = DisplayCodePrefix.settlement;
    } else if (clean.startsWith('0008') || clean.startsWith('0009')) {
      prefix = DisplayCodePrefix.payout;
    } else if (clean.startsWith('66666666')) {
      prefix = DisplayCodePrefix.review;
    } else {
      prefix = _inferPrefixFromContext(text, match.start);
    }
    if (prefix != null) {
      return formatDisplayCodeWithHash(uuid, prefix: prefix);
    }
    final shortHex = isSeedHex(clean)
        ? (clean.substring(0, 4) + clean.substring(clean.length - 4))
        : clean.substring(0, 8);
    return '#${shortHex.toUpperCase()}';
  });
}
