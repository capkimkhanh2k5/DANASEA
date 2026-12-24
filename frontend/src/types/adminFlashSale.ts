export type FlashSaleStatus = 'DRAFT' | 'ENABLED' | 'CANCELLED';

export type ServiceOptionType = 'SHARED' | 'PRIVATE' | string;

export type PricingUnit = 'PER_PERSON' | 'PER_PACKAGE' | string;

export interface FlashSaleRecord {
  id: string;
  serviceId: string;
  optionId: string;
  status: FlashSaleStatus;
  unitSubsidy: number;
  startsAt: string;
  endsAt: string;
  quota: number;
  maxPerUser?: number | null;
  budget: number;
  originalUnitPrice: number | null;
  policyId: string | null;
  createdBy: string;
  campaignId?: string | null;
  flashSaleCode?: string | null;
  serviceCode?: string | null;
  optionCode?: string | null;
}

export interface FlashSalePricingSnapshot {
  originalUnitPrice: number;
  quantity: number;
  originalAmount: number;
  policyId: string | null;
  policyVersion: number | null;
  commissionRate: number;
  commissionAmount: number;
  unitSubsidy: number;
  subsidyAmount: number;
  customerPayable: number;
  vendorReceivable: number;
  platformContribution: number;
  maximumUnitSubsidy: number;
}

export interface FlashSaleUsage {
  quantity: number;
  budget: number;
  reservedQuantity: number;
  consumedQuantity: number;
  releasedQuantity: number;
  reservedBudget: number;
  consumedBudget: number;
  releasedBudget: number;
}

export interface AdminFlashSaleDetail {
  flashSale: FlashSaleRecord;
  financialPreview: FlashSalePricingSnapshot | null;
  usage: FlashSaleUsage;
  policyIssue: string | null;
  optionType?: ServiceOptionType | null;
  optionName?: string | null;
}

export interface FlashSaleEligibleOption {
  serviceId: string;
  optionId: string;
  vendorId: string;
  price: number;
  pricingUnit: PricingUnit;
  name: string;
  image?: string | null;
  eligible: boolean;
  optionType?: ServiceOptionType | null;
  optionName?: string | null;
  serviceCode?: string | null;
  optionCode?: string | null;
}

export interface FlashSaleTermsPayload {
  serviceId: string;
  optionId: string;
  unitSubsidy: number;
  startsAt: string;
  endsAt: string;
  quota: number;
  maxPerUser?: number | null;
  budget: number;
}

export interface FlashSalePreviewPayload {
  serviceId: string;
  optionId: string;
  unitSubsidy: number;
}

export interface FlashSalePreviewResponse {
  option: FlashSaleEligibleOption;
  financial: FlashSalePricingSnapshot;
  estimatedPlatformCost: number;
  minimumRetainedMargin: number;
  policyProvenance: string;
  eligible: boolean;
  warnings: string[];
}

export interface FlashSalePolicy {
  id: string;
  vendorId: string;
  version: number;
  rate: number;
  maximumRatio: number;
  unitCost: number;
  minimumMargin: number;
  provenance: string;
}

export interface CreateFlashSalePolicyPayload {
  vendorId: string;
  rate: number;
  maximumRatio: number;
  unitCost: number;
  minimumMargin: number;
  provenance: string;
}

export interface FlashSaleCampaign {
  id: string;
  name: string;
  scopeType: 'SPECIFIC' | 'CATEGORY' | 'VENDOR' | string;
  scopeTargetId?: string | null;
  startsAt: string;
  endsAt: string;
  createdBy: string;
  createdAt: string;
}

export interface FlashSaleCampaignItemPayload {
  serviceId: string;
  optionId: string;
  unitSubsidy: number;
  quota: number;
  maxPerUser?: number | null;
  budget: number;
}

export interface CreateFlashSaleCampaignPayload {
  name: string;
  scopeType: 'SPECIFIC' | 'CATEGORY' | 'VENDOR';
  scopeTargetId?: string | null;
  startsAt: string;
  endsAt: string;
  items: FlashSaleCampaignItemPayload[];
}

export interface AdminFlashSaleCampaignDetail {
  campaign: FlashSaleCampaign;
  status: FlashSaleStatus;
  itemCount: number;
  enabledCount: number;
  draftCount: number;
  cancelledCount: number;
  totalQuota: number;
  usedQuota: number;
  totalBudget: number;
  consumedBudget: number;
  items: AdminFlashSaleDetail[];
}
