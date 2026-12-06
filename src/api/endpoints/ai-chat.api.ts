import { api } from '@/api/axios';
import type { ApiResponse } from '@/types/common.types';

export interface DoctorChatResponse {
  conversation_id: string;
  status: string;
  message: string;
  symptoms: string[];
  finished: boolean;
  warning: string | null;
  triage?: {
    urgency: 'emergency' | 'urgent' | 'routine' | 'unknown';
    symptoms: string[];
    reason: string;
    recommended_action: string;
    suggested_department: string | null;
    triage_source: string;
  } | null;
}

export const doctorAiChatApi = {
  async upload(file: File): Promise<{id: string; status: string}> {
    const form = new FormData(); form.append('file', file);
    const { data } = await api.post<ApiResponse<{id: string; status: string}>>('/ai/assistant/upload', form, { headers: { 'Content-Type': 'multipart/form-data' } });
    if (!data.data) throw new Error('Không nhận được mã tệp.');
    return data.data;
  },

  async send(message: string, conversationId?: string, documentIds: string[] = []): Promise<DoctorChatResponse> {
    const { data } = await api.post<ApiResponse<DoctorChatResponse>>(
      '/ai/assistant',
      { message, document_ids: documentIds, ...(conversationId ? { conversation_id: conversationId } : {}) },
      { timeout: 75000 },
    );
    return data.data;
  },
};
