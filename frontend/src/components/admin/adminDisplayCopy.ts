function fallbackCopyText(text: string): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  const host = (document.querySelector('dialog[open]') as HTMLElement | null) ?? document.body;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  host.appendChild(textarea);
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return typeof document.execCommand === 'function' && document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

/** Chuẩn hóa mã hiển thị có đúng một dấu `#` ở đầu để hiển thị và sao chép nhất quán trong Admin. */
export function normalizePrefixedDisplayCode(code?: string | null): string {
  const trimmed = (code || '').trim();
  if (!trimmed) return '';
  return `#${trimmed.replace(/^#+/, '')}`;
}

/** Sao chép chính xác mã hiển thị (kèm `#` và hậu tố nếu có) vào clipboard trong phạm vi Admin. */
export async function copyAdminDisplayCode(code?: string | null): Promise<string> {
  const normalized = normalizePrefixedDisplayCode(code);
  if (!normalized) return '';
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(normalized);
      return normalized;
    } catch {
      // Thử fallback DOM copy nếu trình duyệt từ chối Async Clipboard API (vd: tab mất focus hoặc non-HTTPS).
    }
  }
  return fallbackCopyText(normalized) ? normalized : '';
}
