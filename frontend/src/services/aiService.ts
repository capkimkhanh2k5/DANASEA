import { apiClient } from './apiClient';
import { translateDisplayCodesToUuids } from '../utils/displayCode';
import type { MarineBriefingOverview } from '../types/marineBriefing';

export interface AssistantChatRequest {
  message: string;
  conversationId?: string;
}

export interface AssistantAction {
  type: string;
  method: string;
  path: string;
  parameters?: Record<string, unknown>;
  confirmationRequired?: boolean;
}

export interface AssistantSource {
  id: string;
  kind: string;
  reference: string;
  retrievedAt?: string;
}

export interface AssistantCard {
  id: string;
  type: string;
  tool?: string;
  status: string;
  facts: Record<string, unknown>;
  sources?: AssistantSource[];
  actions?: AssistantAction[];
  requiredInputs?: string[];
  confirmationOutcome?: BookingConfirmOutcome;
}

export interface BookingConfirmOutcome {
  status: 'success' | 'alternative_needed' | 'out_of_stock' | 'error' | string;
  message?: string;
  holdId?: string;
  bookingId?: string;
  bookingStatus?: string;
  holdExpiresAt?: string;
  totalAmount?: number;
  paymentDeadline?: string;
  oldCardId?: string;
  reason?: string;
  previousPrice?: number;
  previousTotalAmount?: number;
  newPrice?: number;
  newTotalAmount?: number;
  previousDate?: string;
  priceChanged?: boolean;
  slotChanged?: boolean;
  newCard?: {
    id: string;
    price?: number;
    quantity?: number;
    date?: string;
    participantsCount?: number;
    participantsPerPackage?: number[];
    items?: Array<{
      serviceId?: string;
      serviceName?: string;
      optionName?: string;
      date?: string;
      participantsCount?: number;
      partyTotal?: number;
      participantsPerPackage?: number[];
    }>;
  };
}

export interface AssistantChatResponse {
  status: string;
  conversationId: string;
  message: string;
  responseStatus: string;
  cards: AssistantCard[];
  sources: AssistantSource[];
  actions: unknown[];
  requiredInputs: string[];
  context: Record<string, unknown>;
  generatedTextVerified?: boolean;
  guestRemainingTurns?: number;
  guestLimit?: number;
  guestToken?: string;
}

export interface AiRecommendationRequest {
  query?: string;
  categoryId?: string;
  totalBudget?: number;
  partySize?: number;
  from?: string;
  to?: string;
  dayStart?: string;
  dayEnd?: string;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  interests?: string[];
  limit?: number;
  maxActivities?: number;
  weatherSafeOnly?: boolean;
  budgetBasis?: string;
  excludedInterests?: string[];
  useSavedPreferences?: boolean;
  offset?: number;
  optionType?: string;
}

export interface AiCatalogSlot {
  id: string;
  date: string;
  start: string;
  end: string;
  availableQuantity: number;
}

export interface AiCatalogOption {
  id: string;
  name: string;
  pricingUnit: string;
  unitPrice: number;
  quantity: number;
  partyTotal: number;
  benefits?: string | null;
  slots: AiCatalogSlot[];
  maxPaxPerPackage?: number | null;
  optionType?: string | null;
}

export interface AiPublishedService {
  id: string;
  vendorId: string;
  name: string;
  description?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  categorySlug?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  durationMinutes?: number | null;
  weatherSensitive: boolean;
  averageRating?: number | null;
  reviewCount: number;
  options: AiCatalogOption[];
}

export interface AiDiscoveryCandidate {
  service: AiPublishedService;
  minimumPartyTotal?: number | null;
  distanceKm?: number | null;
  score: number;
  reasonCodes: string[];
}

export interface AiDiscoveryResult {
  status: string;
  mode: string;
  retrievalKeyword?: string | null;
  effectiveTotalBudget?: number | null;
  candidates: AiDiscoveryCandidate[];
  requiredInputs: string[];
  rankingMethod?: string | null;
  exhaustive: boolean;
  limitations: string[];
  checkedAt?: string | null;
  nextOffset?: number | null;
  rankingVersion?: string | null;
  recommendationId?: string | null;
}

export interface ReviewEvidenceItem {
  id: string;
  serviceId: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface ReviewAspectEvidence {
  aspect: string;
  reviewId: string;
  exactQuote: string;
  rating: number;
  method: string;
}

export interface ReviewSummaryResponse {
  serviceId: string;
  status: string;
  totalPublicReviews: number;
  sampledReviews: number;
  sampledAverageRating?: number | null;
  positiveRatingCount: number;
  negativeRatingCount: number;
  highlights: ReviewEvidenceItem[];
  positiveExamples: ReviewEvidenceItem[];
  negativeExamples: ReviewEvidenceItem[];
  selectionMethod: string;
  exhaustive: boolean;
  claimScope: string;
  publicAverageRating?: number | null;
  ratingDistribution?: Record<string, number>;
  aspectEvidence: ReviewAspectEvidence[];
  sourceFingerprint?: string;
  generatedAt?: string;
  aggregateScope?: string;
  limitations: string[];
}

export interface CompareServiceRow {
  serviceId: string;
  serviceName: string;
  availability: string;
  selectedOptionId?: string | null;
  pricingUnit?: string | null;
  quantity?: number | null;
  unitPrice?: number | null;
  partyTotal?: number | null;
  durationMinutes?: number | null;
  rating?: number | null;
  reviewCount: number;
  distanceKm?: number | null;
  benefits?: string | null;
  bookableSlots: number;
  advantages: string[];
  limitations: string[];
}

export interface CompareServicesResult {
  services: AiPublishedService[];
  comparedFields: string[];
  priceBasis: string;
  inventoryReserved: boolean;
  matrix: CompareServiceRow[];
  bestFit?: {
    serviceId: string;
    optionId: string;
    reasons: string[];
    method: string;
    bookingAuthorized: boolean;
  } | null;
  checkedAt?: string;
  quoteValidity?: string;
  limitations: string[];
}

export interface CustomerInterestTopic {
  id: string;
  nameVi: string;
  nameEn: string;
}

export interface CustomerPreferenceProfile {
  onboardingPending?: boolean;
  ownerId: string;
  version: number;
  enabled: boolean;
  interests: string[];
  exclusions: string[];
  updatedAt?: string | null;
}

export interface RecommendationFeedbackResponse {
  id: string;
  recommendationId: string;
  serviceId: string;
  signal: 'SHOWN' | 'CLICK' | 'POSITIVE' | 'NEGATIVE' | string;
  createdAt: string;
}

export interface SupportRequestCommand {
  orderId: string;
  kind: 'HANDOFF' | 'CHANGE_REQUEST';
  message: string;
  desiredDate?: string | null;
  desiredSlotId?: string | null;
  confirmed?: boolean;
}

export interface SupportRequestPreview {
  orderId: string;
  kind: string;
  requestAvailable: boolean;
  processingMode: string;
  reasonCodes: string[];
  checkedAt: string;
  financialActionPerformed: boolean;
  inventoryReserved: boolean;
}

export interface SupportRequestItem {
  id: string;
  ownerId: string;
  orderId: string;
  kind: string;
  message: string;
  desiredDate?: string | null;
  desiredSlotId?: string | null;
  status: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  processingMode?: string;
  financialActionPerformed: boolean;
  inventoryReserved: boolean;
  responseNote?: string | null;
  handledAt?: string | null;
}

export interface ItineraryPlanItemDetail {
  serviceId: string;
  optionId?: string;
  slotId?: string;
  serviceName: string;
  start: string;
  end: string;
  quantity: number;
  unitPrice: number;
  partyTotal: number;
  estimatedTravelMinutes?: number;
  weatherStatus?: string | null;
  provisionalWeather?: boolean;
  weatherWarning?: string | null;
}

export interface ItineraryPreviewAlternative {
  id: string;
  plan: {
    status: string;
    totalPrice: number;
    items: ItineraryPlanItemDetail[];
    unresolvedConstraints: string[];
    planningMethod: string;
    inventoryReserved?: boolean;
  };
  tradeOffs: string[];
}

export interface ItineraryPreviewResponse {
  id: string;
  alternatives: ItineraryPreviewAlternative[];
  createdAt: string;
  expiresAt: string;
  inventoryReserved: boolean;
}

export interface ItineraryRevision {
  version: number;
  lifecycle: string;
  plan: AiItineraryItem['plan'];
  reason?: string | null;
  proposalId?: string | null;
  createdAt: string;
}

export interface ItineraryProposalResponse {
  id: string;
  itineraryId: string;
  baseVersion: number;
  state: string;
  plan: {
    status: string;
    context?: Record<string, unknown> | null;
    totalPrice: number;
    items: unknown[];
    unresolvedConstraints: string[];
    planningMethod: string;
    inventoryReserved?: boolean;
  };
  removedSlotIds: string[];
  addedSlotIds: string[];
  changedItems: unknown[];
  trigger?: string | null;
  sourceEventId?: string | null;
  createdAt: string;
  bookingChanged?: boolean;
}

export interface AiItineraryItem {
  id: string;
  itineraryCode?: string;
  ownerId: string;
  version: number;
  lifecycle: string;
  bookingChanged?: boolean;
  locale?: string;
  plan: {
    status: string;
    context?: Record<string, unknown> | null;
    totalPrice: number;
    items: unknown[];
    unresolvedConstraints: string[];
    planningMethod: string;
    inventoryReserved?: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

export interface AssistantConversationSummary {
  id: string;
  userId?: string | null;
  title?: string | null;
  locale?: string;
  startedAt?: string | null;
  endedAt?: string | null;
  pinned?: boolean;
  archived?: boolean;
  contextType?: string | null;
  contextId?: string | null;
  structuredContext?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface AssistantHistoryMessageRecord {
  id: string;
  conversationId?: string;
  role: 'USER' | 'ASSISTANT' | 'TOOL' | string;
  content: string | null;
  toolCalls?: string | unknown[] | null;
  responsePayload?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export const aiService = {
  /**
   * POST /api/assistant/chat — Chat tư vấn dịch vụ và giải đáp hải văn
   */
  async chat(
    message: string,
    conversationId?: string,
    context?: { type: string; id: string } | null
  ): Promise<AssistantChatResponse> {
    const res = await apiClient.post<AssistantChatResponse>('/assistant/chat', {
      message: translateDisplayCodesToUuids(message),
      conversationId: conversationId || undefined,
      ...(context?.type && context?.id
        ? { contextType: context.type, contextId: context.id }
        : {}),
    }, { timeout: 130_000 });
    return res.data;
  },

  /**
   * POST /api/assistant/conversations/{id}/claim — Gắn hội thoại khách vào tài khoản sau đăng nhập
   */
  async claimConversation(conversationId: string): Promise<AssistantConversationSummary> {
    const res = await apiClient.post<AssistantConversationSummary>(
      `/assistant/conversations/${encodeURIComponent(conversationId)}/claim`
    );
    return res.data;
  },

  /**
   * GET /api/assistant/conversations — Liệt kê các cuộc trò chuyện của người dùng
   */
  async listConversations(limit = 10, archived = false): Promise<AssistantConversationSummary[]> {
    const res = await apiClient.get<AssistantConversationSummary[]>(
      `/assistant/conversations?archived=${archived}&limit=${limit}`
    );
    return Array.isArray(res.data) ? res.data : [];
  },

  /**
   * GET /api/assistant/conversations/{id}/history — Lấy lịch sử tin nhắn của cuộc trò chuyện
   */
  async getConversationHistory(conversationId: string, limit = 40): Promise<AssistantHistoryMessageRecord[]> {
    const res = await apiClient.get<AssistantHistoryMessageRecord[]>(
      `/assistant/conversations/${encodeURIComponent(conversationId)}/history?limit=${limit}`
    );
    return Array.isArray(res.data) ? res.data : [];
  },

  /**
   * PATCH /api/assistant/conversations/{id} — Đổi tên, ghim hoặc lưu trữ cuộc trò chuyện
   */
  async updateConversationMeta(
    conversationId: string,
    meta: { title?: string; pinned?: boolean; archived?: boolean }
  ): Promise<AssistantConversationSummary> {
    const res = await apiClient.patch<AssistantConversationSummary>(
      `/assistant/conversations/${encodeURIComponent(conversationId)}`,
      meta
    );
    return res.data;
  },

  /**
   * DELETE /api/assistant/conversations/{id} — Xóa cuộc trò chuyện
   */
  async deleteConversation(conversationId: string): Promise<void> {
    await apiClient.delete(`/assistant/conversations/${encodeURIComponent(conversationId)}`);
  },

  /**
   * POST /api/ai/recommendations — Gợi ý trải nghiệm thông minh dựa trên nhu cầu & ngân sách
   */
  async getRecommendations(params: AiRecommendationRequest): Promise<AiDiscoveryResult> {
    const res = await apiClient.post<AiDiscoveryResult>('/ai/recommendations', params);
    return res.data;
  },

  /**
   * POST /api/ai/search — Tìm kiếm ngữ nghĩa đa tiêu chí
   */
  async search(queryOrParams: string | AiRecommendationRequest, totalBudget?: number): Promise<AiDiscoveryResult> {
    const body = typeof queryOrParams === 'string'
      ? { query: queryOrParams, totalBudget }
      : queryOrParams;
    const res = await apiClient.post<AiDiscoveryResult>('/ai/search', body);
    return res.data;
  },

  /**
   * POST /api/ai/nearby — Tìm trải nghiệm gần vị trí hiện tại
   */
  async nearby(params: AiRecommendationRequest): Promise<AiDiscoveryResult> {
    const res = await apiClient.post<AiDiscoveryResult>('/ai/nearby', params);
    return res.data;
  },

  /**
   * POST /api/ai/services/compare — So sánh 2–4 dịch vụ theo tiêu chí
   */
  async compareServices(
    serviceIds: string[],
    context: AiRecommendationRequest = {}
  ): Promise<CompareServicesResult> {
    const res = await apiClient.post<CompareServicesResult>('/ai/services/compare', {
      serviceIds,
      context,
    });
    return res.data;
  },

  /**
   * GET /api/ai/preferences — Đọc tùy chọn cá nhân hóa AI
   */
  async getPreferences(): Promise<CustomerPreferenceProfile> {
    const res = await apiClient.get<CustomerPreferenceProfile>('/ai/preferences');
    return res.data;
  },

  async getInterestTopics(): Promise<CustomerInterestTopic[]> {
    const res = await apiClient.get<CustomerInterestTopic[]>('/ai/preferences/topics');
    return res.data;
  },

  /**
   * PUT /api/ai/preferences — Cập nhật sở thích và loại trừ AI
   */
  async updatePreferences(payload: {
    expectedVersion: number;
    enabled: boolean;
    interests: string[];
    exclusions: string[];
  }): Promise<CustomerPreferenceProfile> {
    const res = await apiClient.put<CustomerPreferenceProfile>('/ai/preferences', payload);
    return res.data;
  },

  /**
   * POST /api/ai/recommendations/{id}/feedback — Ghi nhận phản hồi gợi ý
   */
  async sendRecommendationFeedback(
    recommendationId: string,
    serviceId: string,
    signal: 'SHOWN' | 'CLICK' | 'POSITIVE' | 'NEGATIVE',
    idempotencyKey: string
  ): Promise<RecommendationFeedbackResponse> {
    const res = await apiClient.post<RecommendationFeedbackResponse>(
      `/ai/recommendations/${encodeURIComponent(recommendationId)}/feedback`,
      { serviceId, signal },
      { headers: { 'Idempotency-Key': idempotencyKey } }
    );
    return res.data;
  },

  /**
   * POST /api/ai/itineraries — Tự động thiết lập lịch trình du lịch biển
   */
  async createItinerary(criteria: AiRecommendationRequest, idempotencyKey?: string): Promise<AiItineraryItem> {
    const res = await apiClient.post<AiItineraryItem>('/ai/itineraries', criteria, {
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    });
    return res.data;
  },

  /**
   * POST /api/ai/itineraries/preview — Xem trước các phương án lịch trình
   */
  async previewItinerary(criteria: AiRecommendationRequest): Promise<ItineraryPreviewResponse> {
    const res = await apiClient.post<ItineraryPreviewResponse>('/ai/itineraries/preview', criteria);
    return res.data;
  },

  /**
   * POST /api/ai/itineraries/previews/{previewId}/save — Lưu một phương án xem trước
   */
  async saveItineraryPreview(
    previewId: string,
    alternativeId: string,
    idempotencyKey?: string
  ): Promise<AiItineraryItem> {
    const rawKey = (idempotencyKey?.trim() || `save-${previewId}-${alternativeId}`).replace(/[^A-Za-z0-9._:-]/g, '-');
    const resolvedKey = (rawKey.length >= 8 ? rawKey : `${rawKey}-danasea`).slice(0, 128);
    const res = await apiClient.post<AiItineraryItem>(
      `/ai/itineraries/previews/${encodeURIComponent(previewId)}/save`,
      { alternativeId },
      { headers: { 'Idempotency-Key': resolvedKey } }
    );
    return res.data;
  },

  /**
   * GET /api/ai/itineraries — Lịch sử các kế hoạch lịch trình của người dùng
   */
  async getItineraries(): Promise<AiItineraryItem[]> {
    const res = await apiClient.get<AiItineraryItem[]>('/ai/itineraries');
    return Array.isArray(res.data) ? res.data : [];
  },

  /**
   * GET /api/ai/itineraries/{id}
   */
  async getItinerary(id: string): Promise<AiItineraryItem> {
    const res = await apiClient.get<AiItineraryItem>(`/ai/itineraries/${encodeURIComponent(id)}`);
    return res.data;
  },

  /**
   * POST /api/ai/itineraries/{id}/accept
   */
  async acceptItinerary(id: string, expectedVersion: number): Promise<AiItineraryItem> {
    const res = await apiClient.post<AiItineraryItem>(
      `/ai/itineraries/${encodeURIComponent(id)}/accept`,
      { expectedVersion }
    );
    return res.data;
  },

  /**
   * POST /api/ai/itineraries/{id}/archive
   */
  async archiveItinerary(id: string, expectedVersion: number): Promise<AiItineraryItem> {
    const res = await apiClient.post<AiItineraryItem>(
      `/ai/itineraries/${encodeURIComponent(id)}/archive`,
      { expectedVersion }
    );
    return res.data;
  },

  /**
   * POST /api/ai/itineraries/{id}/replan
   */
  async replanItinerary(
    id: string,
    payload: {
      expectedVersion: number;
      context?: AiRecommendationRequest;
      excludedServiceIds?: string[];
      excludedSlotIds?: string[];
      trigger?: string;
    }
  ): Promise<{ proposal?: ItineraryProposalResponse; itinerary?: AiItineraryItem }> {
    const res = await apiClient.post(
      `/ai/itineraries/${encodeURIComponent(id)}/replan`,
      payload
    );
    return res.data;
  },

  /**
   * GET /api/ai/itineraries/{id}/proposals
   */
  async getItineraryProposals(id: string): Promise<ItineraryProposalResponse[]> {
    const res = await apiClient.get<ItineraryProposalResponse[]>(
      `/ai/itineraries/${encodeURIComponent(id)}/proposals`
    );
    return Array.isArray(res.data) ? res.data : [];
  },

  /**
   * GET /api/ai/itineraries/{id}/revisions
   */
  async getItineraryRevisions(id: string): Promise<ItineraryRevision[]> {
    const res = await apiClient.get<ItineraryRevision[]>(
      `/ai/itineraries/${encodeURIComponent(id)}/revisions`
    );
    return Array.isArray(res.data) ? res.data : [];
  },

  /**
   * POST /api/ai/itineraries/{id}/revisions/{revisionVersion}/restore
   */
  async restoreItineraryRevision(
    id: string,
    revisionVersion: number,
    expectedVersion: number
  ): Promise<ItineraryProposalResponse> {
    const res = await apiClient.post<ItineraryProposalResponse>(
      `/ai/itineraries/${encodeURIComponent(id)}/revisions/${revisionVersion}/restore`,
      { expectedVersion }
    );
    return res.data;
  },

  /**
   * GET /api/ai/review-summaries/{serviceId} — Tóm tắt đánh giá khách hàng bằng AI
   */
  async getReviewSummary(serviceId: string): Promise<ReviewSummaryResponse> {
    const res = await apiClient.get<ReviewSummaryResponse>(`/ai/review-summaries/${encodeURIComponent(serviceId)}`);
    return res.data;
  },

  /**
   * POST /api/ai/support/requests/preview — Kiểm tra điều kiện gửi yêu cầu hỗ trợ
   */
  async previewSupportRequest(command: SupportRequestCommand): Promise<SupportRequestPreview> {
    const res = await apiClient.post<SupportRequestPreview>('/ai/support/requests/preview', command);
    return res.data;
  },

  /**
   * POST /api/ai/support/requests — Gửi yêu cầu hỗ trợ đã xác nhận
   */
  async createSupportRequest(
    command: SupportRequestCommand,
    idempotencyKey: string
  ): Promise<SupportRequestItem> {
    const res = await apiClient.post<SupportRequestItem>('/ai/support/requests', command, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return res.data;
  },

  /**
   * GET /api/ai/support/requests — Danh sách yêu cầu hỗ trợ của khách hàng
   */
  async listSupportRequests(): Promise<SupportRequestItem[]> {
    const res = await apiClient.get<SupportRequestItem[]>('/ai/support/requests');
    return Array.isArray(res.data) ? res.data : [];
  },

  /**
   * GET /api/ai/support/requests/{id}
   */
  async getSupportRequest(id: string): Promise<SupportRequestItem> {
    const res = await apiClient.get<SupportRequestItem>(`/ai/support/requests/${encodeURIComponent(id)}`);
    return res.data;
  },

  /**
   * POST /api/ai/support/requests/{id}/cancel
   */
  async cancelSupportRequest(id: string, expectedVersion: number): Promise<SupportRequestItem> {
    const res = await apiClient.post<SupportRequestItem>(
      `/ai/support/requests/${encodeURIComponent(id)}/cancel`,
      { expectedVersion }
    );
    return res.data;
  },

  /**
   * GET /api/ai/orders/{orderId}/marine-briefing — Cẩm nang ra khơi 24h & checklist an toàn
   */
  async getMarineBriefing(orderId: string): Promise<MarineBriefingOverview> {
    const res = await apiClient.get<MarineBriefingOverview>(`/ai/orders/${orderId}/marine-briefing`);
    return res.data;
  },

  /**
   * POST /api/assistant/conversations/{conversationId}/confirm — Xác nhận đặt chỗ từ thẻ AI
   */
  async confirmBooking(conversationId: string, cardId: string, sessionId?: string): Promise<BookingConfirmOutcome> {
    const res = await apiClient.post<BookingConfirmOutcome>(
      `/assistant/conversations/${encodeURIComponent(conversationId)}/confirm`,
      { cardId, ...(sessionId ? { sessionId } : {}) }
    );
    return res.data;
  },

  /**
   * POST /api/ai/itineraries/{itineraryId}/proposals/{proposalId}/accept
   */
  async acceptProposal(itineraryId: string, proposalId: string, expectedVersion: number): Promise<AiItineraryItem> {
    const res = await apiClient.post<AiItineraryItem>(
      `/ai/itineraries/${encodeURIComponent(itineraryId)}/proposals/${encodeURIComponent(proposalId)}/accept`,
      { expectedVersion }
    );
    return res.data;
  },

  /**
   * POST /api/ai/itineraries/{itineraryId}/proposals/{proposalId}/reject
   */
  async rejectProposal(itineraryId: string, proposalId: string, expectedVersion: number): Promise<ItineraryProposalResponse> {
    const res = await apiClient.post<ItineraryProposalResponse>(
      `/ai/itineraries/${encodeURIComponent(itineraryId)}/proposals/${encodeURIComponent(proposalId)}/reject`,
      { expectedVersion }
    );
    return res.data;
  },
};
