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
