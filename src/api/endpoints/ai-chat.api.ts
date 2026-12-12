import { api } from '@/api/axios';
import type { ApiResponse } from '@/types/common.types';
import type { PaginationMeta } from '@/types';
import { getSharedSocket } from '@/services/socketService';

export interface DoctorChatResponse {
  conversation_id: string;
  status: string;
  message: string;
  symptoms: string[];
  finished: boolean;
  warning: string | null;
  llm_used?: boolean;
  agents?: string[];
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
    agents?: string[];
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

export interface EmrDraftResult {
  draft: Record<string, string | string[]>;
  review_required: true;
  saved: false;
}

export interface ClinicalAnalysisResult {
  record_verification: 'verified' | 'unverified_only' | 'no_records';
  verified_record_facts: { text: string; record_references: string[]; knowledge_references: string[] }[];
  unverified_record_notes: { text: string; record_references: string[]; knowledge_references: string[] }[];
  medical_knowledge_summary: { text: string; record_references: string[]; knowledge_references: string[] }[];
  ai_observations: { text: string; record_references: string[]; knowledge_references: string[] }[];
  limitations: string[];
  record_sources: { document_id?: string; filename?: string; verified?: boolean | null }[];
  medical_knowledge_sources: { document_id?: string; filename?: string }[];
  citation_map: { reference: string; document_id?: string; filename?: string; verified?: boolean | null; source_corpus: string }[];
  requires_clinician_review: true;
  diagnosis_provided: false;
}

function unwrap<T>(value: unknown): T {
  const outer = value as { data?: { data?: T } | T } | undefined;
  const data = outer?.data;
  if (data && typeof data === 'object' && 'data' in data) return (data as { data: T }).data;
  return data as T;
}

async function enqueueChat(message: string, conversationId?: string, documentIds: string[] = [], useLlm = true, thinkingMode = false, useRag = true) {
  const response = await api.post('/ai/assistant/async', {
    message, document_ids: documentIds, use_llm: useLlm, thinking_mode: thinkingMode, use_rag: useRag,
    ...(conversationId ? { conversation_id: conversationId } : {}),
  });
  return unwrap<{ job_id: string; status: string }>(response.data);
}

type AsyncChatJobState = {
  job_id: string;
  status: 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled';
  result: DoctorChatResponse | null;
  error?: string;
  progress?: { stage: string; label: string } | null;
};

type WaitForChatJobOptions = {
  signal?: AbortSignal;
  onStatus?: (state: AsyncChatJobState) => void;
  onProgress?: (progress: { stage?: string; label?: string }) => void;
};

function waitForChatJob(jobId: string, options: WaitForChatJobOptions = {}): Promise<DoctorChatResponse> {
  return new Promise((resolve, reject) => {
    const socket = getSharedSocket();
    let settled = false;
    let checkingStatus = false;
    let checkAgain = false;
    let retryDelay = 2000;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const timeoutTimer = setTimeout(() => finish(new Error('AI xử lý quá lâu. Hãy mở lại lịch sử để kiểm tra kết quả.')), 5 * 60 * 1000);

    const cleanup = () => {
      clearTimeout(timeoutTimer);
      if (retryTimer) clearTimeout(retryTimer);
      socket?.off('ai-chat:job', onJob);
      socket?.off('ai-chat:progress', onProgress);
      socket?.off('connect', onConnect);
      socket?.off('disconnect', onDisconnect);
      options.signal?.removeEventListener('abort', onAbort);
    };
    const finish = (error?: Error, result?: DoctorChatResponse) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else if (result) resolve(result);
      else reject(new Error('AI không trả về kết quả.'));
    };
    const onAbort = () => finish(new DOMException('Yêu cầu đã được dừng.', 'AbortError'));
    const acceptState = (state: AsyncChatJobState) => {
      options.onStatus?.(state);
      if (state.status === 'completed' && state.result) finish(undefined, state.result);
      else if (state.status === 'failed' || state.status === 'cancelled') {
        finish(new Error(state.error || (state.status === 'cancelled' ? 'Yêu cầu đã bị hủy.' : 'Không xử lý được yêu cầu AI.')));
      }
    };
    const scheduleRetry = () => {
      if (settled || socket?.connected || retryTimer) return;
      retryTimer = setTimeout(() => {
        retryTimer = undefined;
        void checkStatus();
      }, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 15000);
    };
    const checkStatus = async () => {
      if (settled) return;
      if (checkingStatus) { checkAgain = true; return; }
      checkingStatus = true;
      try {
        acceptState(await doctorAiChatApi.getAsyncChatStatus(jobId));
      } catch {
        // Keep waiting for socket events while connected; retry HTTP only offline.
      } finally {
        checkingStatus = false;
        if (checkAgain && !settled) {
          checkAgain = false;
          void checkStatus();
          return;
        }
        scheduleRetry();
      }
    };
    const onJob = (event: Partial<AsyncChatJobState>) => {
      if (event.job_id !== jobId || !event.status) return;
      acceptState({ job_id: jobId, status: event.status, result: event.result ?? null, error: event.error });
    };
    const onProgress = (event: { job_id?: string; stage?: string; label?: string }) => {
      if (event.job_id === jobId) options.onProgress?.(event);
    };
    const onConnect = () => {
      retryDelay = 2000;
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = undefined;
      void checkStatus();
    };
    const onDisconnect = () => scheduleRetry();

    socket?.on('ai-chat:job', onJob);
    socket?.on('ai-chat:progress', onProgress);
    socket?.on('connect', onConnect);
    socket?.on('disconnect', onDisconnect);
    options.signal?.addEventListener('abort', onAbort, { once: true });
    if (options.signal?.aborted) { onAbort(); return; }
    void checkStatus();
  });
}

export const doctorAiChatApi = {
  async analyzeClinicalContext(patientId: string, question: string): Promise<ClinicalAnalysisResult> {
    const response = await api.post('/ai/assistant/clinical/analyze', { patient_id: patientId, question }, { timeout: 90000 });
    return unwrap<ClinicalAnalysisResult>(response.data);
  },
  async draftEmr(notes: string, medicalHistory?: string, signal?: AbortSignal): Promise<EmrDraftResult> {
    const response = await api.post('/ai/assistant/emr/draft', { notes, medical_history: medicalHistory }, { signal });
    return unwrap<EmrDraftResult>(response.data);
  },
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

  async send(message: string, conversationId?: string, documentIds: string[] = [], useLlm = true, thinkingMode = false, useRag = true): Promise<DoctorChatResponse> {
    const job = await enqueueChat(message, conversationId, documentIds, useLlm, thinkingMode, useRag);
    return waitForChatJob(job.job_id);
  },
  async submitAsyncChat(message: string, conversationId?: string, documentIds: string[] = [], useLlm = true, thinkingMode = false, useRag = true): Promise<{ job_id: string; status: string }> {
    return enqueueChat(message, conversationId, documentIds, useLlm, thinkingMode, useRag);
  },
  async waitForAsyncChat(jobId: string, options?: WaitForChatJobOptions): Promise<DoctorChatResponse> {
    return waitForChatJob(jobId, options);
  },
  async getAsyncChatStatus(jobId: string): Promise<AsyncChatJobState> {
    const response = await api.get(`/ai/assistant/jobs/${jobId}`);
    return unwrap(response.data);
  },
  async cancelAsyncChat(jobId: string): Promise<void> {
    await api.post(`/ai/assistant/jobs/${jobId}/cancel`);
  },
  async transcribeAudio(file: File, signal?: AbortSignal): Promise<{ text: string; model: string }> {
    const form = new FormData(); form.append('file', file, file.name || 'recording.wav');
    const response = await api.post('/ai/assistant/audio/transcribe', form, {
      headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300000, signal,
    });
    return unwrap(response.data);
  },
  async translateAudio(file: File, sourceLanguage: string, targetLanguage: string, signal?: AbortSignal): Promise<{ text: string; model: string }> {
    const form = new FormData(); form.append('file', file, file.name || 'recording.wav'); form.append('source_language', sourceLanguage); form.append('target_language', targetLanguage);
    const response = await api.post('/ai/assistant/audio/translate', form, {
      headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300000, signal,
    });
    return unwrap(response.data);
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
  async deleteKnowledgeDocument(knowledgeBaseId: string, documentId: string): Promise<void> {
    await api.delete(`/ai/assistant/knowledge-bases/${knowledgeBaseId}/documents/${documentId}`);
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
