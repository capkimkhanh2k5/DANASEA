const INTERNAL_CODE_PREFIXES =
  '(?:SRV|SVC|SLOT|OPT|EQP|VEN|VND|PAYU|PAYV|STL|USR|CASE|APP|DOC|LOG)';

const CODE_REGEX = new RegExp(
  `(?<![A-Za-z0-9-])#?(${INTERNAL_CODE_PREFIXES}-[0-9A-Fa-f]{6,12})(?![A-Za-z0-9-])`,
  'gi',
);

const INTERNAL_KV_PAREN_REGEX =
  /[ \t]*\(\s*[^()\r\n]*?\b(?:bookingAuthorized|booking_authorized|weatherStatus|weather_status|forecastTier|alertLevel|requiresRevalidation|errorCode|responseStatus|enabled\s*=\s*(?:true|false))\b[^()\r\n]*\)/gi;

const INTERNAL_KV_INLINE_REGEX =
  /(?:^|(?<=[\s([,;]))`?\b(?:bookingAuthorized|booking_authorized|weatherStatus|weather_status|forecastTier|alertLevel|requiresRevalidation|errorCode|responseStatus)\b\s*[:=]\s*(?:true|false|[A-Z][A-Z0-9_]{1,40})`?/gi;

const INTERNAL_PAREN_TOKEN_REGEX =
  /[ \t]*\(\s*(?:(?:mã\s+lý\s+do|reason)\s+)?`?(?:YELLOW\s*\/\s*CAUTION|GREEN\s*\/\s*ACCEPTABLE|RED\s*\/\s*UNSAFE|PRICE_CHANGED|out_of_stock|SLOT_UNAVAILABLE|SLOT_WEATHER_UNSAFE|ai_confirmation_outcomes|enabled\s*=\s*(?:true|false)|STANDARD_24H_V2|LEGACY_TIERED_V1|EXPLICIT_BOOKING_INTENT_REQUIRED|WAITING_FOR_FORECAST_BEYOND_16_DAYS|PROVISIONAL_9_TO_16_DAYS)`?\s*\)/giu;

const INTERNAL_INLINE_CONSTANT_REGEX =
  /`?(?:SLOT_WEATHER_UNSAFE|OUT_OF_FORECAST_HORIZON_16D|WAITING_FOR_FORECAST_BEYOND_16_DAYS|PROVISIONAL_9_TO_16_DAYS|WEATHER_SAFE_FILTER_UNVERIFIED_BEYOND_16_DAYS|UNFILLED_DAY_PART|MEALS_AND_TRANSFER_COSTS_NOT_INCLUDED|REVALIDATE_WEATHER_AND_INVENTORY_BEFORE_BOOKING|EXPLICIT_BOOKING_INTENT_REQUIRED|CURRENT_INVENTORY_REVALIDATED_AT_BOOKING|ai_confirmation_outcomes|YELLOW\s*\/\s*CAUTION|GREEN\s*\/\s*ACCEPTABLE|RED\s*\/\s*UNSAFE)`?/g;

const CODE_IN_PAREN_REGEX = new RegExp(
  `[ \\t]*\\(\\s*(?:(?:Mã(?:\\s+(?:dịch\\s+vụ|suất|ca|gói|tùy\\s+chọn|hệ\\s+thống|tham\\s+chiếu))?|Code|ID|Service(?:\\s+code)?|Slot(?:\\s+code)?|Option(?:\\s+code)?)\\s*[:-]?\\s*)?\`?#?(${INTERNAL_CODE_PREFIXES}-[0-9A-Fa-f]{6,12})\`?\\s*\\)`,
  'giu',
);

const CODE_STANDALONE_REGEX = new RegExp(
  `(?:(?:Mã(?:\\s+(?:dịch\\s+vụ|suất|ca|gói|tùy\\s+chọn|hệ\\s+thống|tham\\s+chiếu))?|Code|ID)\\s*[:-]\\s*)?\`?#?(${INTERNAL_CODE_PREFIXES}-[0-9A-Fa-f]{6,12})\`?(?![A-Za-z0-9-])`,
  'giu',
);

function extractMentionedCodes(userText?: string | null): Set<string> {
  const codes = new Set<string>();
  if (!userText) return codes;
  const matcher = new RegExp(CODE_REGEX.source, 'gi');
  for (const match of userText.matchAll(matcher)) {
    if (match[1]) {
      codes.add(match[1].toUpperCase());
    }
  }
  return codes;
}

function stripUnrequestedCodes(
  input: string,
  pattern: RegExp,
  mentionedCodes: Set<string>,
): string {
  return input.replace(pattern, (full, code: string) =>
    mentionedCodes.has(code.toUpperCase()) ? full : '',
  );
}

/**
 * Removes leaked internal technical fields, enum tokens, table names, and unrequested
 * service/slot codes from customer-facing assistant prose.
 */
export function sanitizeCustomerAssistantText(
  text?: string | null,
  userText?: string | null,
): string {
  if (!text) return '';

  const mentioned = extractMentionedCodes(userText);
  let out = text.replace(INTERNAL_KV_PAREN_REGEX, '');
  out = out.replace(INTERNAL_KV_INLINE_REGEX, '');
  out = out.replace(INTERNAL_PAREN_TOKEN_REGEX, '');
  out = out.replace(INTERNAL_INLINE_CONSTANT_REGEX, '');
  out = stripUnrequestedCodes(out, CODE_IN_PAREN_REGEX, mentioned);
  out = stripUnrequestedCodes(out, CODE_STANDALONE_REGEX, mentioned);

  return out
    .split('\n')
    .map((line) =>
      line
        .replace(/\(\s*(?:[:;,\-/]+\s*)?\)/g, '')
        .replace(/\([ \t]+/g, '(')
        .replace(/[ \t]+([.,;:!?)])/g, '$1')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/[ \t]+$/g, ''),
    )
    .join('\n')
    .trim();
}
