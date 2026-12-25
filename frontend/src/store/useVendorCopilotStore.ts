import { create } from 'zustand';
import { vendorAiService } from '../services/vendorAiService';
import { toast } from './useToastStore';
import { detectLanguage } from '../utils/languageDetector';
import type { 
  CopilotConversation, 
  CopilotArtifact 
} from '../types/vendorAi';

export interface ChatUiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  context?: AttachedContext;
  media?: AttachedMedia[];
  artifacts?: CopilotArtifact[];
  toolsUsed?: string[];
  createdAt: string;
}

export type VendorContextType =
  | 'ORDER'
  | 'SERVICE'
  | 'REVIEW'
  | 'DISPUTE'
  | 'REFUND'
  | 'SLOT'
  | 'EQUIPMENT'
  | 'PAYOUT';

export interface AttachedMedia {
  id: string;
  type: 'image' | 'file';
  name: string;
  url?: string;
  size?: number;
  previewUrl?: string;
}

export interface AttachedContext {
  type: VendorContextType;
  id: string;
  label: string;
  meta?: Record<string, unknown>;
}

interface VendorCopilotState {
  isOpen: boolean;
  activeConversationId?: string;
  conversations: CopilotConversation[];
  isSessionsLoading: boolean;
  messages: ChatUiMessage[];
  isLoading: boolean;
  attachedContext?: AttachedContext;
  attachedMedia: AttachedMedia[];
  error?: string | null;

  // Actions
  openCopilot: (context?: AttachedContext, initialPrompt?: string) => void;
  closeCopilot: () => void;
  toggleCopilot: () => void;
  setAttachedContext: (context?: AttachedContext) => void;
  clearAttachedContext: () => void;
  addAttachedMedia: (media: AttachedMedia) => void;
  removeAttachedMedia: (id: string) => void;
  clearAttachedMedia: () => void;
  loadConversations: () => Promise<void>;
  selectConversation: (id: string) => Promise<void>;
  startNewConversation: () => void;
  sendMessage: (text: string) => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  togglePinConversation: (id: string, currentPinned: boolean) => Promise<void>;
  renameConversation: (id: string, title: string) => Promise<void>;
  archiveConversation: (id: string) => Promise<void>;
  resetStore: () => void;
}

export const useVendorCopilotStore = create<VendorCopilotState>((set, get) => ({
  isOpen: false,
  activeConversationId: undefined,
  conversations: [],
  isSessionsLoading: false,
  messages: [],
  isLoading: false,
  attachedContext: undefined,
  attachedMedia: [],
  error: null,

  openCopilot: (context?: AttachedContext, initialPrompt?: string) => {
    set({ isOpen: true, attachedContext: context || get().attachedContext, error: null });
    get().loadConversations();
    if (initialPrompt && initialPrompt.trim()) {
      get().sendMessage(initialPrompt.trim());
    }
  },

  closeCopilot: () => set({ isOpen: false }),

  toggleCopilot: () => {
    const nextOpen = !get().isOpen;
    set({ isOpen: nextOpen });
    if (nextOpen && get().conversations.length === 0) {
      get().loadConversations();
    }
  },

  setAttachedContext: (context?: AttachedContext) => {
    set({ attachedContext: context });
  },

  clearAttachedContext: () => {
    set({ attachedContext: undefined });
  },

  addAttachedMedia: (media: AttachedMedia) => {
    set((state) => ({ attachedMedia: [...state.attachedMedia, media] }));
  },

  removeAttachedMedia: (id: string) => {
    set((state) => ({ attachedMedia: state.attachedMedia.filter((m) => m.id !== id) }));
  },

  clearAttachedMedia: () => {
    set({ attachedMedia: [] });
  },

  loadConversations: async () => {
    try {
      set({ isSessionsLoading: true });
      const convs = await vendorAiService.getConversations(false, 30);
      set({ conversations: convs, isSessionsLoading: false });
    } catch (err) {
      console.error('[VendorCopilot] Failed to load conversations:', err);
      set({ isSessionsLoading: false });
    }
  },

  selectConversation: async (id: string) => {
    try {
      set({ activeConversationId: id, isLoading: true, error: null });
      const history = await vendorAiService.getConversationHistory(id);
      
      const uiMessages: ChatUiMessage[] = history.map((m) => {
        let parsedArtifacts: CopilotArtifact[] | undefined;
        if (m.artifactsJson) {
          try {
            parsedArtifacts = JSON.parse(m.artifactsJson);
          } catch {
            parsedArtifacts = undefined;
          }
        }
        const toolsUsedList = m.toolsUsed ? m.toolsUsed.split(',').filter(Boolean) : undefined;

        // Parse legacy or backend-saved prefix "[Tệp đính kèm: ...]" and "[Về ...]" out of user text into clean UI elements
        let displayContent = m.content;
        let extractedContext: AttachedContext | undefined;
        if (m.contextType && m.contextId && m.role.toLowerCase() === 'user') {
          extractedContext = {
            type: m.contextType as VendorContextType,
            id: m.contextId,
            label: m.contextLabel || m.contextType,
          };
        }
        const extractedMedia: AttachedMedia[] = [];

        // Check for media attachment prefix
        const mediaMatches = displayContent.matchAll(/\[Tệp đính kèm: (.+?)(?: \((https?:\/\/[^\s)]+)\))?\]\n*/g);
        for (const match of mediaMatches) {
          const fileName = match[1];
          const fileUrl = match[2];
          extractedMedia.push({
            id: 'hist-media-' + Math.random().toString(36).substring(2, 9),
            type: fileName.match(/\.(png|jpe?g|webp|gif)$/i) ? 'image' : 'file',
            name: fileName,
            url: fileUrl,
            previewUrl: fileUrl,
          });
        }
        displayContent = displayContent.replace(/\[Tệp đính kèm: .+?\]\n*/g, '').trim();

        // Check for context prefix
        const prefixMatch = displayContent.match(
          /^\[(?:Về|About)\s+(?:\[(.+?)\]\s+)?(.+?)\s+\(ID:\s*([a-f0-9-]+)\)(?:\s*\|\s*([^\]]+))?\]\s*(.*)$/is
        );
        if (prefixMatch && m.role.toLowerCase() === 'user') {
          const typeStr = prefixMatch[1] || 'SERVICE';
          const labelStr = prefixMatch[2]?.trim() || '';
          const idStr = prefixMatch[3]?.trim() || '';
          const rawSpecs = prefixMatch[4];
          displayContent = prefixMatch[5]?.trim() || '';

          if (!extractedContext) {
            const parsedSpecs = rawSpecs
              ? rawSpecs
                  .split('|')
                  .map((pair) => {
                    const colonIdx = pair.indexOf(':');
                    if (colonIdx !== -1) {
                      return {
                        label: pair.substring(0, colonIdx).trim(),
                        value: pair.substring(colonIdx + 1).trim(),
                      };
                    }
                    return { label: 'Chi tiết', value: pair.trim() };
                  })
                  .filter((s) => s.label && s.value)
              : undefined;

            let mappedType: VendorContextType = 'SERVICE';
            const typeLower = typeStr.toLowerCase();
            if (typeLower.includes('đơn') || typeLower.includes('order')) mappedType = 'ORDER';
            else if (typeLower.includes('đánh giá') || typeLower.includes('review')) mappedType = 'REVIEW';
            else if (typeLower.includes('khiếu nại') || typeLower.includes('dispute')) mappedType = 'DISPUTE';
            else if (typeLower.includes('ca') || typeLower.includes('slot')) mappedType = 'SLOT';
            else if (typeLower.includes('thiết bị') || typeLower.includes('equipment')) mappedType = 'EQUIPMENT';
            else if (typeLower.includes('hoàn') || typeLower.includes('refund')) mappedType = 'REFUND';
            else if (typeLower.includes('quyết toán') || typeLower.includes('payout')) mappedType = 'PAYOUT';

            extractedContext = {
              type: mappedType,
              id: idStr,
              label: labelStr,
              meta: {
                categoryLabel: typeStr,
                title: labelStr,
                detailSpecs: parsedSpecs,
              },
            };
          }
        }

        return {
          id: m.id,
          role: m.role.toLowerCase() === 'user' ? 'user' : 'assistant',
          content: displayContent,
          context: extractedContext,
          media: extractedMedia.length > 0 ? extractedMedia : undefined,
          artifacts: parsedArtifacts,
          toolsUsed: toolsUsedList,
          createdAt: m.createdAt,
        };
      });

      set({ messages: uiMessages, isLoading: false });
    } catch (err: unknown) {
      console.error('[VendorCopilot] Failed to load history:', err);
      const apiError = err as { response?: { data?: { message?: string } } };
      set({ 
        isLoading: false, 
        error: apiError.response?.data?.message || 'Không thể tải lịch sử đoạn chat.' 
      });
    }
  },

  startNewConversation: () => {
    set({
      activeConversationId: undefined,
      messages: [],
      error: null,
    });
  },

  sendMessage: async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || get().isLoading) return;

    const { activeConversationId, attachedContext, attachedMedia } = get();

    // If media is attached, enrich prompt with media references
    let effectiveText = trimmed;
    if (attachedMedia.length > 0) {
      const mediaList = attachedMedia
        .map((m) => `[Tệp đính kèm: ${m.name}${m.url ? ` (${m.url})` : ''}]`)
        .join('\n');
      effectiveText = `${mediaList}\n\n${effectiveText}`;
    }

    // If context is attached, enrich prompt with structured specs compatible with backend ATTACHED_CONTEXT_PREFIX
    if (attachedContext) {
      const typeLabel = (attachedContext.meta?.categoryLabel as string) || attachedContext.type;
      const specsList = (attachedContext.meta?.detailSpecs as Array<{ label: string; value: string }> || [])
        .map((s) => `${s.label}: ${s.value}`)
        .join(' | ');
      const specsPart = specsList ? ` | ${specsList}` : '';
      const contextPrefix = `[Về [${typeLabel}] ${attachedContext.label} (ID: ${attachedContext.id})${specsPart}]`;
      effectiveText = `${contextPrefix}\n${effectiveText}`;
    }

    const userMsgId = 'user-' + Date.now();
    const userMsg: ChatUiMessage = {
      id: userMsgId,
      role: 'user',
      content: trimmed, // Clean user text without raw bracketed url prefixes
      context: attachedContext, // Clean context chip rendered above or inside message
      media: attachedMedia.length > 0 ? [...attachedMedia] : undefined,
      createdAt: new Date().toISOString(),
    };

    set((state) => ({
      messages: [...state.messages, userMsg],
      isLoading: true,
      attachedContext: undefined, // Consume pinned context on send like LLM attachments
      attachedMedia: [],
      error: null,
    }));

    try {
      const detectedLang = detectLanguage(effectiveText);
      const res = await vendorAiService.chatCopilot({
        conversationId: activeConversationId,
        message: effectiveText, // Send clean user message
        contextType: attachedContext?.type,
        contextId: attachedContext?.id,
        contextLabel: attachedContext?.label,
      }, detectedLang);

      const assistantMsg: ChatUiMessage = {
        id: 'assistant-' + Date.now(),
        role: 'assistant',
        content: res.message,
        artifacts: res.artifacts,
        toolsUsed: res.toolsUsed,
        createdAt: new Date().toISOString(),
      };

      set((state) => ({
        activeConversationId: res.conversationId || state.activeConversationId,
        messages: [...state.messages, assistantMsg],
        isLoading: false,
      }));

      // Reload conversations list in background to update title & timestamp
      get().loadConversations();
    } catch (err: unknown) {
      console.error('[VendorCopilot] Chat request failed:', err);
      const apiError = err as { response?: { data?: { message?: string; code?: string } } };
      const errorText = apiError.response?.data?.message || 'Trợ lý Copilot tạm thời không phản hồi. Vui lòng thử lại sau.';

      set((state) => ({
        isLoading: false,
        error: errorText,
        messages: [
          ...state.messages,
          {
            id: 'err-' + Date.now(),
            role: 'assistant',
            content: errorText,
            createdAt: new Date().toISOString(),
          },
        ],
      }));
    }
  },

  deleteConversation: async (id: string) => {
    try {
      await vendorAiService.deleteConversation(id);
      set((state) => ({
        conversations: state.conversations.filter((c) => c.id !== id),
        ...(state.activeConversationId === id ? { activeConversationId: undefined, messages: [] } : {}),
      }));
    } catch (err) {
      console.error('[VendorCopilot] Failed to delete conversation:', err);
      toast.error('Không thể xóa hội thoại. Vui lòng thử lại.');
    }
  },

  togglePinConversation: async (id: string, currentPinned: boolean) => {
    try {
      const updated = await vendorAiService.updateConversation(id, { pinned: !currentPinned });
      set((state) => ({
        conversations: state.conversations.map((c) => (c.id === id ? updated : c)),
      }));
    } catch (err) {
      console.error('[VendorCopilot] Failed to toggle pin:', err);
      toast.error('Không thể cập nhật trạng thái ghim. Vui lòng thử lại.');
    }
  },

  renameConversation: async (id: string, title: string) => {
    try {
      const updated = await vendorAiService.updateConversation(id, { title });
      set((state) => ({
        conversations: state.conversations.map((c) => (c.id === id ? updated : c)),
      }));
    } catch (err) {
      console.error('[VendorCopilot] Failed to rename conversation:', err);
      toast.error('Không thể đổi tên hội thoại. Vui lòng thử lại.');
    }
  },

  archiveConversation: async (id: string) => {
    try {
      await vendorAiService.updateConversation(id, { archived: true });
      set((state) => ({
        conversations: state.conversations.filter((c) => c.id !== id),
        ...(state.activeConversationId === id ? { activeConversationId: undefined, messages: [] } : {}),
      }));
      toast.success('Đã lưu trữ hội thoại.');
    } catch (err) {
      console.error('[VendorCopilot] Failed to archive conversation:', err);
      toast.error('Không thể lưu trữ hội thoại. Vui lòng thử lại.');
    }
  },

  resetStore: () => {
    set({
      isOpen: false,
      activeConversationId: undefined,
      conversations: [],
      isSessionsLoading: false,
      messages: [],
      isLoading: false,
      attachedContext: undefined,
      attachedMedia: [],
      error: null,
    });
  },
}));

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('danasea:auth-logout', () => {
    useVendorCopilotStore.getState().resetStore();
  });
}
