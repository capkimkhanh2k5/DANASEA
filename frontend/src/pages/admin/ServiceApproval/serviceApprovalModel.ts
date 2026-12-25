import type { Service } from '../../../types';
import { matchesDisplayCodeOrId } from '../../../utils/displayCode';

export type ServiceRecord = Service & {
  reviewStatus?: string;
  videoUrl?: string | null;
  vendorName?: string;
  categoryName?: string;
  thumbnailUrl?: string;
  serviceCode?: string | null;
};

export type ServiceDecisionKind = 'approve' | 'reject';

export type ServiceReviewState = {
  services: ServiceRecord[];
};

/** Loại bỏ dịch vụ bản nháp (DRAFT) khỏi hàng đợi kiểm duyệt của Admin. */
export function excludeDraftServices<T extends { status: string }>(services: T[]): T[] {
  return services.filter(service => String(service.status || '').toUpperCase() !== 'DRAFT');
}

export function filterServices(
  services: ServiceRecord[],
  query: string,
  status: string,
  categoryId: string
): ServiceRecord[] {
  const search = query.trim().toLocaleLowerCase('vi');
  return excludeDraftServices(services).filter(service => {
    const matchesSearch =
      !search ||
      service.name.toLocaleLowerCase('vi').includes(search) ||
      (service.nameEn && service.nameEn.toLocaleLowerCase('vi').includes(search)) ||
      matchesDisplayCodeOrId(search, service.id, 'SRV', service.serviceCode) ||
      (service.vendorName && service.vendorName.toLocaleLowerCase('vi').includes(search)) ||
      (service.locationName && service.locationName.toLocaleLowerCase('vi').includes(search));

    const matchesStatus =
      status === 'all' ||
      service.status === status ||
      (status === 'PENDING_APPROVAL' && ((service.status as string) === 'PENDING_REVIEW' || service.status === 'PENDING_APPROVAL')) ||
      (status === 'PENDING_REVIEW' && ((service.status as string) === 'PENDING_REVIEW' || service.status === 'PENDING_APPROVAL')) ||
      (status === 'ACTIVE' && ((service.status as string) === 'PUBLISHED' || service.status === 'ACTIVE'));

    const matchesCategory = categoryId === 'all' || service.categoryId === categoryId;

    return matchesSearch && matchesStatus && matchesCategory;
  });
}

export function canReviewService(status?: string) {
  return status === 'PENDING_REVIEW';
}

export function serviceRating(avg?: number, count?: number) {
  if (count === 0) return 'Chưa có đánh giá';
  if (count == null || avg == null) return '—';
  return `${avg} / 5 (${count} đánh giá)`;
}

export function serviceCoordinates(lat?: number, lon?: number) {
  if (lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon)) return '—';
  return `${Math.abs(lat)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon)}° ${lon < 0 ? 'W' : 'E'}`;
}
