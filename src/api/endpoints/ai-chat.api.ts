import { api } from '@/api/axios';
import type { ApiResponse } from '@/types/common.types';
import type { PaginationMeta } from '@/types';

export interface DoctorChatResponse {
  conversation_id: string;
  status: string;
  message: string;
  symptoms: string[];
  finished: boolean;
  warning: string | null;
  llm_used?: boolean;
  sources?: { document_id: string; filename: string; score?: number; verified?: boolean | null; source_status?: string }[];
  triage?: {
    urgency: 'emergency' | 'urgent' | 'routine' | 'unknown';
    symptoms: string[];
    reason: string;
    recommended_action: string;
    suggested_department: string | null;
    triage_source: string;
  } | null;
}

export interface KnowledgeBase {
  id: string;
  name: string;
  visibility: string;
  can_manage?: boolean;
  already_exists?: boolean;
}

export interface KnowledgeDocument {
  id: string;
  filename: string;
  status: string;
  type?: string;
  created_at: string;
}

export interface ConversationSummary {
  id: string;
  title: string | null;
  created_at: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at?: string;
  metadata?: {
    attachments?: { id: string; filename: string }[];
    sources?: { document_id: string; filename: string; score?: number; verified?: boolean | null }[];
    llm_used?: boolean;
  };
}

export interface ChatMessagePage {
  messages: ChatMessage[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface OcrResult {
  text: string;
  fields: Record<string, unknown>;
  confidence: number;
  document_type: string;
  verified: boolean;
  review_required: boolean;
}

function unwrap<T>(value: unknown): T {
  const outer = value as { data?: { data?: T } | T } | undefined;
  const data = outer?.data;
  if (data && typeof data === 'object' && 'data' in data) return (data as { data: T }).data;
  return data as T;
}

export const doctorAiChatApi = {
  async upload(file: File): Promise<{ id: string; status: string }> {
    const form = new FormData(); form.append('file', file);
    const { data } = await api.post<ApiResponse<{ id: string; status: string }>>('/ai/assistant/upload', form, { headers: { 'Content-Type': 'multipart/form-data' } });
    if (!data.data) throw new Error('Không nhận được mã tệp.');
    return data.data;
  },

  async listConversations(): Promise<ConversationSummary[]> {
    const response = await api.get('/ai/assistant/conversations');
    return unwrap<ConversationSummary[]>(response.data) ?? [];
  },

  async listMessages(conversationId: string, before?: string, limit = 20): Promise<ChatMessagePage> {
    const response = await api.get(`/ai/assistant/conversations/${conversationId}/messages`, {
      params: { limit, ...(before ? { before } : {}) },
    });
    return unwrap<ChatMessagePage>(response.data);
  },

  async deleteConversation(conversationId: string): Promise<void> {
    await api.delete(`/ai/assistant/conversations/${conversationId}`);
  },

  async send(message: string, conversationId?: string, documentIds: string[] = [], useLlm = true): Promise<DoctorChatResponse> {
    const { data } = await api.post<ApiResponse<DoctorChatResponse>>('/ai/assistant',
      { message, document_ids: documentIds, use_llm: useLlm, ...(conversationId ? { conversation_id: conversationId } : {}) },
      { timeout: 300000 });
    return data.data;
  },

  async listKnowledgeBases(page = 1, limit = 10): Promise<{ data: KnowledgeBase[]; pagination: PaginationMeta }> {
    const response = await api.get<ApiResponse<KnowledgeBase[]> & { pagination?: PaginationMeta }>(
      '/ai/assistant/knowledge-bases', { params: { page, limit } },
    );
    return {
      data: response.data.data ?? [],
      pagination: response.data.pagination ?? { page, limit, total: 0, totalPages: 0 },
    };
  },
  async createKnowledgeBase(name: string, visibility: string): Promise<KnowledgeBase> {
    const response = await api.post('/ai/assistant/knowledge-bases', { name, visibility });
    return unwrap<KnowledgeBase>(response.data);
  },
  async deleteKnowledgeBase(id: string): Promise<void> {
    await api.delete(`/ai/assistant/knowledge-bases/${id}`);
  },
  async deleteKnowledgeBases(ids: string[]): Promise<string[]> {
    const response = await api.delete('/ai/assistant/knowledge-bases/bulk-delete', { data: { ids } });
    return unwrap<string[]>(response.data);
  },
  async listKnowledgeDocuments(id: string): Promise<KnowledgeDocument[]> {
    const response = await api.get(`/ai/assistant/knowledge-bases/${id}/documents`);
    return unwrap<KnowledgeDocument[]>(response.data);
  },
  async uploadToKnowledgeBase(id: string, file: File): Promise<{ id: string; status: string }> {
    const form = new FormData(); form.append('file', file);
    const response = await api.post(`/ai/assistant/knowledge-bases/${id}/documents`, form,
      { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 75000 });
    return unwrap<{ id: string; status: string }>(response.data);
  },
  async processingStatus(id: string): Promise<{ status: string; job_status?: string; error_code?: string | null }> {
    const response = await api.get(`/ai/assistant/documents/${id}/processing-status`);
    return unwrap(response.data);
  },
  async getOcrResult(id: string): Promise<OcrResult> {
    const response = await api.get(`/ai/assistant/documents/${id}/ocr-result`);
    return unwrap(response.data);
  },
  async reviewOcr(id: string, text: string): Promise<void> {
    await api.post(`/ai/assistant/documents/${id}/ocr-result/review`, { text, verified: true });
  },
  async getOriginal(id: string): Promise<Blob> {
    const response = await api.get<Blob>(`/ai/assistant/documents/${id}/content`, { responseType: 'blob' });
    return response.data;
  },
};
