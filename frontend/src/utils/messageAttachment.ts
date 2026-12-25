import { formatDisplayCode, resolveDisplayCodeToUuid } from './displayCode';

export interface ParsedAttachment {
  type: 'SERVICE' | 'ORDER';
  title: string;
  code?: string;
  id?: string;
  subtitle?: string;
  imageUrl?: string;
  price?: number;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value?: string | null): boolean {
  return Boolean(value && UUID_PATTERN.test(value.trim()));
}

/**
 * Resolves a safe internal detail URL for an attached context card:
 * - ORDER -> /profile/orders (customer orders route in App.tsx)
 * - SERVICE -> /tour/<uuid> only when a real UUID is available (never emits broken /tour/SRV-... links)
 */
export function resolveAttachmentDetailUrl(attachment: {
  type: 'SERVICE' | 'ORDER';
  id?: string;
}): string | undefined {
  const rawId = (attachment.id || '').trim().replace(/^#/, '');
  if (attachment.type === 'ORDER') {
    if (isValidUuid(rawId)) {
      return `/profile/orders?orderId=${encodeURIComponent(rawId)}`;
    }
    const reconstructedOrder = resolveDisplayCodeToUuid(rawId);
    if (isValidUuid(reconstructedOrder)) {
      return `/profile/orders?orderId=${encodeURIComponent(reconstructedOrder)}`;
    }
    return '/profile/orders';
  }
  if (!rawId) return undefined;
  if (isValidUuid(rawId)) {
    return `/tour/${rawId}`;
  }
  const reconstructed = resolveDisplayCodeToUuid(rawId);
  if (isValidUuid(reconstructed)) {
    return `/tour/${reconstructed}`;
  }
  return undefined;
}

export function parseMessageAttachment(content: string): {
  attachment: ParsedAttachment | null;
  text: string;
} {
  if (!content) return { attachment: null, text: '' };

  // Match bracketed context prefixes:
  // Examples:
  // [Về Dịch vụ: Câu mực đêm có bữa tối – DaNaFi (ID: dab42f5f-...)] Giới thiệu dịch vụ này
  // [Đính kèm Dịch vụ: Chèo SUP Mỹ Khê (ID: 160e67fc-...)]\nTư vấn tour này
  // [Về Đơn hàng: Tour lặn biển (ID: #ORD-98B2)]\nKiểm tra trạng thái
  const regex = /^\[(?:Về|Đính kèm|About|Attached)\s+(Dịch vụ|Đơn hàng|Service|Order):\s*([^(\]\n]+?)(?:\s*\((?:ID:\s*)?([^)]+)\))?\](?:\n|\s*)([\s\S]*)$/i;
  const match = content.trim().match(regex);

  if (!match) {
    return { attachment: null, text: content };
  }

  const rawType = match[1].toLowerCase();
  const title = match[2].trim();
  const rawIdOrCode = match[3]?.trim();
  const remainingText = match[4]?.trim() || '';

  const isOrder = rawType.includes('đơn') || rawType.includes('order');
  const type: 'SERVICE' | 'ORDER' = isOrder ? 'ORDER' : 'SERVICE';
  const prefix = isOrder ? 'ORD' : 'SRV';

  let code: string | undefined;
  let id: string | undefined;

  if (rawIdOrCode) {
    const cleaned = rawIdOrCode.replace(/^#/, '').trim();
    if (isValidUuid(cleaned)) {
      code = `#${formatDisplayCode(cleaned, prefix)}`;
      id = cleaned;
    } else {
      code = `#${formatDisplayCode(cleaned, prefix)}`;
      const reconstructed = resolveDisplayCodeToUuid(cleaned);
      id = isValidUuid(reconstructed) ? reconstructed : cleaned;
    }
  }

  return {
    attachment: {
      type,
      title,
      code,
      id,
    },
    text: remainingText,
  };
}
