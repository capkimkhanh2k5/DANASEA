export type DisputeReason =
  | 'SERVICE_NOT_AS_DESCRIBED'
  | 'VENDOR_NO_SHOW'
  | 'SAFETY_CONCERN'
  | 'PAYMENT_ISSUE'
  | 'OTHER';

export type DisputeStatus =
  | 'OPEN'
  | 'UNDER_REVIEW'
  | 'RESOLVED_REFUND'
  | 'RESOLVED_REJECTED'
  | 'RESOLVED_PARTIAL';

export interface CreateDisputeRequest {
  subOrderId: string;
  reason: DisputeReason;
  description: string;
  evidenceUrls?: string[];
}

export interface SubmitVendorResponseRequest {
  response: string;
  evidenceUrls?: string[];
}

export interface DisputeResponse {
  id: string;
  disputeCode?: string;
  orderId: string;
  subOrderId: string;
  customerId: string;
  reason: DisputeReason;
  description: string;
  evidenceUrls?: string[];
  status: DisputeStatus;
  refundPercentage?: number;
  adminNote?: string;
  resolvedBy?: string;
  resolvedByName?: string | null;
  resolvedAt?: string;
  createdAt: string;
  updatedAt?: string;
  vendorResponse?: string;
  vendorEvidenceUrls?: string[];
  vendorRespondedAt?: string;
}

export interface DisputePageResponse {
  content: DisputeResponse[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
}
