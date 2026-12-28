const vndNumber = new Intl.NumberFormat('vi-VN');
const wholeVndNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

export function formatVnd(amount: number | null | undefined, whole = false): string {
  if (amount == null || !Number.isFinite(amount)) return '—';
  return `${(whole ? wholeVndNumber : vndNumber).format(amount)}\u00a0₫`;
}
