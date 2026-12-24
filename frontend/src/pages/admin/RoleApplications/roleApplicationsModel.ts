import type { PartnerApplicationResponse, PartnerApplicationStatus } from '../../../types/partnerApplication';

export type RoleApplicationRecord = PartnerApplicationResponse;

export interface RoleApplicationFilterOptions {
  query: string;
  status: string;
}

export function filterApplications(
  applications: RoleApplicationRecord[],
  query: string,
  status: string
): RoleApplicationRecord[] {
  const search = query.trim().toLocaleLowerCase('vi');
  return applications.filter(app => {
    const matchesSearch =
      !search ||
      app.businessName.toLocaleLowerCase('vi').includes(search) ||
      (app.taxCode && app.taxCode.toLocaleLowerCase('vi').includes(search)) ||
      (app.bankAccountHolder && app.bankAccountHolder.toLocaleLowerCase('vi').includes(search)) ||
      (app.bankAccountNumber && app.bankAccountNumber.includes(search)) ||
      (app.address && app.address.toLocaleLowerCase('vi').includes(search));

    const matchesStatus = status === 'all' || app.status === status;
    return matchesSearch && matchesStatus;
  });
}

export function formatDate(value?: string | null): string {
  if (!value) return 'Chưa có thông tin';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
}

export function getStatusTone(status: PartnerApplicationStatus): 'amber' | 'teal' | 'rose' {
  switch (status) {
    case 'PENDING':
      return 'amber';
    case 'APPROVED':
      return 'teal';
    case 'REJECTED':
      return 'rose';
  }
}

export function getStatusLabel(status: PartnerApplicationStatus): string {
  switch (status) {
    case 'PENDING':
      return 'Chờ duyệt';
    case 'APPROVED':
      return 'Đã duyệt';
    case 'REJECTED':
      return 'Từ chối';
  }
}
