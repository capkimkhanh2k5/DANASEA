import type { MOCK_ADMIN_SERVICES } from '../../../data/adminMockData';
import type { ServiceStatus } from '../../../types';
import { matchesDisplayCodeOrId } from '../../../utils/displayCode';

export type ServiceRecord = typeof MOCK_ADMIN_SERVICES[number] & {
  serviceCode?: string | null;
};

export type ServiceDecisionKind = 'approve' | 'reject' | 'pause';

export type ServiceDecision = {
  serviceId: string;
  kind: ServiceDecisionKind;
  reason: string;
  note: string;
  at: string;
};

export type ServiceReviewEvent = ServiceDecision & {
  previousStatus: ServiceStatus;
};

export type ServiceReviewState = {
  services: ServiceRecord[];
  timeline: ServiceReviewEvent[];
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

export function applyServiceDecision(
  state: ServiceReviewState,
  decision: ServiceDecision,
  demo: boolean
): ServiceReviewState {
  const service = state.services.find(item => item.id === decision.serviceId);
  if (!demo || !service || String(service.status || '').toUpperCase() === 'DRAFT') return state;

  let newStatus: ServiceStatus = service.status;
  let newRejectionReason = service.rejectionReason;

  if (decision.kind === 'approve') {
    newStatus = 'ACTIVE';
    newRejectionReason = '';
  } else if (decision.kind === 'reject') {
    newStatus = 'REJECTED';
    newRejectionReason = decision.reason.trim();
  } else if (decision.kind === 'pause') {
    newStatus = 'PAUSED';
  }

  return {
    services: state.services.map(item =>
      item.id !== service.id
        ? item
        : {
            ...item,
            status: newStatus,
            rejectionReason: newRejectionReason,
            updatedAt: decision.at,
          }
    ),
    timeline: [
      ...state.timeline,
      {
        ...decision,
        reason: decision.reason.trim(),
        note: decision.note.trim(),
        previousStatus: service.status,
      },
    ],
  };
}
