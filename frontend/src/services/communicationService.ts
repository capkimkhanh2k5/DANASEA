import { apiClient } from './apiClient';

export interface MessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  content: string;
  attachmentUrl?: string | null;
  isRead: boolean;
  createdAt: string;
  sequence?: number | null;
}

export interface ConversationItem {
  id: string;
  masterOrderId?: string | null;
  customerId: string;
  vendorId: string;
  createdAt: string;
  updatedAt: string;
  lastMessage?: MessageItem | null;
  unreadCount?: number;
}

export interface SpringPage<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
  empty?: boolean;
}

export interface PublicVendorInfo {
  id?: string;
  vendorCode?: string;
  businessName: string;
  address?: string;
  badgeTier?: string;
  ratingAvg?: number;
  ratingCount?: number;
  activeServicesCount?: number;
}

const vendorCache = new Map<string, PublicVendorInfo>();

export const communicationService = {
  /**
   * Fetch current user's conversations (Customer or Vendor)
   */
  async getConversations(page = 0, size = 50): Promise<SpringPage<ConversationItem>> {
    const response = await apiClient.get<SpringPage<ConversationItem>>('/conversations', {
      params: { page, size, sort: 'updatedAt,desc' },
    });
    return response.data;
  },

  async getConversation(id: string): Promise<ConversationItem> {
    const response = await apiClient.get<ConversationItem>(`/conversations/${encodeURIComponent(id)}`);
    return response.data;
  },

  async listWithTarget(targetId: string | null): Promise<ConversationItem[]> {
    const { content = [] } = await this.getConversations();
    if (!targetId || content.some((item) => item.id === targetId)) return content;
    const target = await this.getConversation(targetId).catch(() => null);
    return target ? [target, ...content] : content;
  },

  /**
   * Fetch message history in a conversation
   */
  async getMessages(
    conversationId: string,
    params?: { page?: number; size?: number; after?: string; afterSequence?: number; sort?: string }
  ): Promise<MessageItem[]> {
    const response = await apiClient.get<MessageItem[]>(`/conversations/${conversationId}/messages`, {
      params,
    });
    return response.data || [];
  },

  async markMessageRead(conversationId: string, messageId: string): Promise<void> {
    await apiClient.patch(`/conversations/${encodeURIComponent(conversationId)}/messages/read`, {
      messageIds: [messageId],
    });
  },

  async getMessageHistory(conversationId: string): Promise<MessageItem[]> {
    const messages: MessageItem[] = [];
    const size = 50;
    for (let page = 0; page < 50; page++) {
      const chunk = await this.getMessages(conversationId, { page, size });
      messages.push(...chunk);
      if (chunk.length < size) break;
    }
    return messages;
  },

  /**
   * Send a new message into a conversation
   */
  async sendMessage(conversationId: string, content: string, attachmentUrl?: string): Promise<MessageItem> {
    const response = await apiClient.post<MessageItem>(`/conversations/${conversationId}/messages`, {
      content,
      attachmentUrl: attachmentUrl || null,
    });
    return response.data;
  },

  /**
   * Create or open an existing conversation for an order
   */
  async createOrGetConversation(masterOrderId: string, vendorId?: string): Promise<ConversationItem> {
    const response = await apiClient.post<ConversationItem>('/conversations', {
      masterOrderId,
      vendorId: vendorId || null,
    });
    return response.data;
  },

  /**
   * Get vendor info by vendorId (cached)
   */
  async getVendorInfo(vendorId: string): Promise<PublicVendorInfo> {
    if (vendorCache.has(vendorId)) {
      return vendorCache.get(vendorId)!;
    }
    const res = await apiClient.get<Partial<PublicVendorInfo>>(`/vendors/${vendorId}`);
    const info: PublicVendorInfo = {
      id: res.data?.id,
      vendorCode: res.data?.vendorCode,
      businessName: res.data?.businessName || 'Nhà điều hành đối tác',
      address: res.data?.address || undefined,
      badgeTier: res.data?.badgeTier,
      ratingAvg: res.data?.ratingAvg,
      ratingCount: res.data?.ratingCount,
      activeServicesCount: res.data?.activeServicesCount,
    };
    vendorCache.set(vendorId, info);
    return info;
  },
};
