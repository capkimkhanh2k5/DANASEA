import type { SubOrderResponse } from '../types/order';

export function formatDeparture({ slotId, departure }: Pick<SubOrderResponse, 'slotId' | 'departure'>, en: boolean) {
  const missing = en ? 'No information available' : 'Chưa có thông tin';
  if (!departure?.slotId || (slotId && departure.slotId !== slotId)) return missing;
  const { date, startTime, endTime } = departure;
  const time = /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !time.test(startTime) || !time.test(endTime)) return missing;
  const [year, month, day] = date.split('-');
  return `${startTime.slice(0, 5)} – ${endTime.slice(0, 5)}, ${day}/${month}/${year}`;
}
