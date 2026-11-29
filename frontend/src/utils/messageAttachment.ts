import { formatDisplayCode } from './displayCode';

export interface ParsedAttachment {
  type: 'SERVICE' | 'ORDER';
  title: string;
  code?: string;
  id?: string;
  subtitle?: string;
  imageUrl?: string;
  price?: number;
}

export function parseMessageAttachment(content: string): {
  attachment: ParsedAttachment | null;
  text: string;
} {
  if (!content) return { attachment: null, text: '' };

  // Match bracketed context prefixes:
  // Examples:
  // [Về Dịch vụ: Câu mực đêm có bữa tối – DaNaFi (ID: #SRV-DAB42F5F)] Giới thiệu dịch vụ này
  // [Đính kèm Dịch vụ: Chèo SUP Mỹ Khê]\nTư vấn tour này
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

  let code = rawIdOrCode;
  let id = rawIdOrCode;

  if (rawIdOrCode) {
    if (rawIdOrCode.startsWith('#')) {
      code = rawIdOrCode;
      id = rawIdOrCode.replace(/^#/, '');
    } else {
      code = `#${formatDisplayCode(rawIdOrCode, isOrder ? 'ORD' : 'SRV')}`;
      id = rawIdOrCode;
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
