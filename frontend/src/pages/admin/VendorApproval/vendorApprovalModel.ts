import type { Vendor } from '../../../types';
import type { VendorDocumentResponse } from '../../../types/adminVendor';
import { matchesDisplayCodeOrId } from '../../../utils/displayCode';

export type VendorRecord = Vendor & {
  email?: string;
  phone?: string;
  avatarUrl?: string;
  activeServicesCount?: number;
  totalRevenue?: number;
  registrationDate?: string;
  safetyCertificateStatus?: string;
  vendorCode?: string | null;
  documents?: VendorDocumentResponse[];
  rejectionReason?: string;
  verifiedByName?: string | null;
};

export function isTestTaxCode(taxCode?: string): boolean {
  if (!taxCode) return true;
  return taxCode.startsWith('TEST-DS-') || taxCode.startsWith('TEST-');
}

export function formatTaxCode(taxCode?: string): string {
  if (!taxCode || isTestTaxCode(taxCode)) {
    return 'Chưa cập nhật';
  }
  return taxCode;
}

export function filterVendors(vendors: VendorRecord[], query: string, status: string, tier: string) {
  const search = query.trim().toLocaleLowerCase('vi');
  return vendors.filter(vendor => {
    const rawTax = vendor.taxCode || '';
    const formattedTax = formatTaxCode(rawTax).toLocaleLowerCase('vi');
    const matchesSearch = !search ||
      vendor.businessName.toLocaleLowerCase('vi').includes(search) ||
      rawTax.toLocaleLowerCase('vi').includes(search) ||
      formattedTax.includes(search) ||
      matchesDisplayCodeOrId(search, vendor.id, 'VEN', vendor.vendorCode);
    const matchesStatus = status === 'all' || vendor.verificationStatus === status;
    const matchesTier = tier === 'all' || vendor.badgeTier === tier;
    return matchesSearch && matchesStatus && matchesTier;
  });
}

export function vendorRating(vendor: Pick<VendorRecord, 'ratingCount' | 'ratingAvg'>) {
  if (vendor.ratingCount === 0) return 'Chưa có đánh giá';
  if (vendor.ratingCount == null || vendor.ratingAvg == null) return '—';
  return `${vendor.ratingAvg} / 5 · ${vendor.ratingCount} đánh giá`;
}

type ReviewDocument = Pick<VendorDocumentResponse, 'docType' | 'createdAt' | 'status'>;

export function documentBlockReason(documents: ReviewDocument[] = []) {
  const reasons: string[] = [];
  for (const [type, label] of [['BUSINESS_LICENSE', 'Giấy phép kinh doanh'], ['SAFETY_CERT', 'Chứng nhận an toàn']]) {
    const latest = documents.filter(doc => doc.docType === type)
      .reduce<ReviewDocument | undefined>((prev, doc) =>
        prev && Date.parse(prev.createdAt) > Date.parse(doc.createdAt) ? prev : doc, undefined);
    if (!latest) reasons.push('Thiếu ' + label.toLocaleLowerCase('vi'));
    else if (latest.status === 'PENDING') reasons.push(label + ' đang chờ kiểm tra');
    else if (latest.status === 'REJECTED') reasons.push(label + ' đã bị từ chối');
    else if (latest.status !== 'APPROVED') reasons.push(label + ' chưa xác định trạng thái');
  }
  return reasons.length ? reasons.join('. ') + '.' : '';
}

export function canApproveVendor(status?: VendorRecord['verificationStatus'], documents: ReviewDocument[] = []) {
  return status === 'PENDING' && !documentBlockReason(documents);
}
