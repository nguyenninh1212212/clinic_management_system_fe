import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type UIEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import AttachFileOutlinedIcon from '@mui/icons-material/AttachFileOutlined';
import MicNoneOutlinedIcon from '@mui/icons-material/MicNoneOutlined';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import StopCircleOutlinedIcon from '@mui/icons-material/StopCircleOutlined';
import { Alert, Box, Button, Chip, CircularProgress, Dialog, DialogContent, DialogTitle, FormControlLabel, IconButton, LinearProgress, List, ListItemButton, MenuItem, Paper, Stack, Switch, TextField, Tooltip, Typography } from '@mui/material';
import { doctorAiChatApi, type ChatMessage, type ConversationSummary } from '@/api/endpoints/ai-chat.api';
import { useAuthStore } from '@/stores/auth.store';
import { queryKeys } from '@/api/queryKeys';
import { useAppSocket } from '@/hooks/useSocket';
import { convertToWav } from './audio-utils';

type Message = ChatMessage & { localId?: string };
type CachedHistory = { messages: Message[]; nextCursor?: string; hasMore: boolean };
type SavedChatState = { conversationId?: string; draft?: string; files?: { id: string; name: string }[]; useLlm?: boolean; useRag?: boolean; chatMode?: boolean; thinkingMode?: boolean; visionMode?: boolean; audioAsrMode?: boolean; audioTranslationMode?: boolean };
type PersistedChatCache = { savedAt: number; conversations: ConversationSummary[]; histories: Record<string, CachedHistory> };
type WorkflowStep = { stage: string; label: string };

function appendWorkflowStep(current: WorkflowStep[], next: WorkflowStep): WorkflowStep[] {
  const last = current[current.length - 1];
  return last?.stage === next.stage
    ? [...current.slice(0, -1), next]
    : [...current, next];
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\n]+\*|_[^_\n]+_)/g);
  return tokens.map((token, index) => {
    if ((token.startsWith('**') && token.endsWith('**')) || (token.startsWith('__') && token.endsWith('__'))) {
      return <strong key={index}>{token.slice(2, -2)}</strong>;
    }
    if (token.startsWith('`') && token.endsWith('`')) {
      return <Box key={index} component="code" sx={{ px: 0.4, py: 0.1, borderRadius: 0.75, bgcolor: 'action.hover', fontFamily: 'monospace' }}>{token.slice(1, -1)}</Box>;
    }
    if ((token.startsWith('*') && token.endsWith('*')) || (token.startsWith('_') && token.endsWith('_'))) {
      return <em key={index}>{token.slice(1, -1)}</em>;
    }
    return token;
  });
}

function AssistantMarkdown({ content }: { content: string }) {
  const blocks: { type: 'paragraph' | 'heading' | 'unordered' | 'ordered'; lines: string[]; level?: number }[] = [];
  let paragraph: string[] = [];
  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ type: 'paragraph', lines: paragraph });
    paragraph = [];
  };

  for (const rawLine of content.replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line) { flushParagraph(); continue; }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      blocks.push({ type: 'heading', lines: [heading[2]], level: heading[1].length });
      continue;
    }
    const unordered = line.match(/^[-*+]\s+(.+)$/);
    const ordered = line.match(/^\d+[.)]\s+(.+)$/);
    if (unordered || ordered) {
      flushParagraph();
      const type = unordered ? 'unordered' : 'ordered';
      const item = (unordered ?? ordered)![1];
      const previous = blocks[blocks.length - 1];
      if (previous?.type === type) previous.lines.push(item);
      else blocks.push({ type, lines: [item] });
      continue;
    }
    paragraph.push(line);
  }
  flushParagraph();

  return <Stack spacing={0.75} sx={{ mt: 0.5, overflowWrap: 'anywhere', '& p': { m: 0 } }}>
    {blocks.map((block, index) => {
      if (block.type === 'unordered' || block.type === 'ordered') {
        return <Box key={index} component={block.type === 'unordered' ? 'ul' : 'ol'} sx={{ m: 0, pl: 2.5 }}>
          {block.lines.map((line, itemIndex) => <Box key={itemIndex} component="li" sx={{ pl: 0.25, '& + li': { mt: 0.25 } }}>{renderInlineMarkdown(line)}</Box>)}
        </Box>;
      }
      if (block.type === 'heading') {
        return <Typography key={index} component="p" variant="body2" sx={{ fontWeight: 700, mt: block.level === 1 ? 0.5 : 0 }}>{renderInlineMarkdown(block.lines[0])}</Typography>;
      }
      return <Typography key={index} component="p" variant="body2">{renderInlineMarkdown(block.lines.join(' '))}</Typography>;
    })}
  </Stack>;
}

function readSavedChatState(key?: string): SavedChatState {
  if (!key) return {};
  try { return JSON.parse(sessionStorage.getItem(key) || '{}') as SavedChatState; }
  catch { return {}; }
}

function writeSavedChatState(key: string | undefined, state: SavedChatState) {
  if (!key) return;
  try { sessionStorage.setItem(key, JSON.stringify(state)); } catch { /* Keep chat usable when storage is unavailable. */ }
}

function readPersistedChatCache(key?: string): PersistedChatCache | null {
  if (!key) return null;
  try {
    const cache = JSON.parse(sessionStorage.getItem(key) || 'null') as PersistedChatCache | null;
    return cache && cache.savedAt > 0 ? cache : null;
  } catch { return null; }
}

export function DoctorAiChatPage() {
  const queryClient = useQueryClient();
  useAppSocket();
  const userId = useAuthStore((state) => state.user?.id);
  const userRole = useAuthStore((state) => state.user?.role);
  const staffCategory = useAuthStore((state) => state.user?.staffCategory);
  const isDoctor = userRole === 'STAFF' && staffCategory === 'DOCTOR';
  const canUseClinicalAudio = isDoctor || userRole === 'ADMIN' || userRole === 'SUPER_ADMIN';
  const queryUserId = userId ?? 'anonymous';
  const chatStateKey = userId ? `doctor-ai-chat:${userId}` : undefined;
  const chatCacheKey = userId ? `doctor-ai-chat-cache:${userId}` : undefined;
  const [initialChatState] = useState(() => readSavedChatState(chatStateKey));
  const [initialChatCache] = useState(() => readPersistedChatCache(chatCacheKey));
  const [loadedChatStateKey, setLoadedChatStateKey] = useState(chatStateKey);
  const [loadedChatCacheKey, setLoadedChatCacheKey] = useState(chatCacheKey);
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>(initialChatCache?.conversations ?? []);
  const [conversationId, setConversationId] = useState<string | undefined>(initialChatState.conversationId);
  const [draft, setDraft] = useState(initialChatState.draft ?? '');
  const [useLlm, setUseLlm] = useState(initialChatState.useLlm ?? true);
  const [useRag, setUseRag] = useState(initialChatState.useRag ?? true);
  const [chatMode, setChatMode] = useState(initialChatState.chatMode ?? true);
  const [thinkingMode, setThinkingMode] = useState(initialChatState.thinkingMode ?? false);
  const [visionMode, setVisionMode] = useState(initialChatState.visionMode ?? true);
  const [audioAsrMode, setAudioAsrMode] = useState(initialChatState.audioAsrMode ?? false);
  const [audioTranslationMode, setAudioTranslationMode] = useState(initialChatState.audioTranslationMode ?? false);
  const [audioSourceLanguage, setAudioSourceLanguage] = useState('vi');
  const [audioTargetLanguage, setAudioTargetLanguage] = useState('en');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioText, setAudioText] = useState('');
  const [audioInstruction, setAudioInstruction] = useState('');
  const [audioBusy, setAudioBusy] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(() => window.matchMedia('(min-width: 900px)').matches);
  const [recording, setRecording] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [audioError, setAudioError] = useState('');
  const [pending, setPending] = useState(false);
  const [sendingChat, setSendingChat] = useState(false);
  const [chatWorkflowStatus, setChatWorkflowStatus] = useState<'queued' | 'processing' | 'completed' | 'failed' | 'cancelled' | null>(null);
  const [chatWorkflowSteps, setChatWorkflowSteps] = useState<WorkflowStep[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [deletingConversationIds, setDeletingConversationIds] = useState<string[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string>();
  const [error, setError] = useState('');
  const [emrOpen, setEmrOpen] = useState(false);
  const [emrNotes, setEmrNotes] = useState('');
  const [emrHistory, setEmrHistory] = useState('');
  const [emrDraft, setEmrDraft] = useState<Record<string, string | string[]> | null>(null);
  const [emrBusy, setEmrBusy] = useState(false);
  const [emrError, setEmrError] = useState('');
  const [files, setFiles] = useState<{ id: string; name: string }[]>(initialChatState.files ?? []);
  const scrollRef = useRef<HTMLDivElement>(null);
  const activeConversationRef = useRef<string | undefined>(undefined);
  const loadingOlderRef = useRef(false);
  const historyCacheRef = useRef(new Map<string, CachedHistory>(Object.entries(initialChatCache?.histories ?? {})));
  const persistentCacheRef = useRef<PersistedChatCache>(initialChatCache ?? { savedAt: 0, conversations: [], histories: {} });
  const actionLockRef = useRef(false);
  const chatAbortRef = useRef<AbortController | null>(null);
  const activeChatJobRef = useRef<string | undefined>(undefined);
  const audioAbortRef = useRef<AbortController | null>(null);
  const emrAbortRef = useRef<AbortController | null>(null);
  const deleteLocksRef = useRef(new Set<string>());
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioMeterContextRef = useRef<AudioContext | null>(null);
  const audioMeterFrameRef = useRef<number | null>(null);
  const sendRecordedAudioRef = useRef(false);
  const conversationsQuery = useQuery({
    queryKey: queryKeys.aiChat.conversations(queryUserId),
    queryFn: () => doctorAiChatApi.listConversations(),
    enabled: loadedChatCacheKey === chatCacheKey && Boolean(chatCacheKey),
    initialData: initialChatCache?.conversations,
    initialDataUpdatedAt: 0,
  });
  const messagesQuery = useQuery({
    queryKey: queryKeys.aiChat.messages(queryUserId, conversationId ?? ''),
    queryFn: () => doctorAiChatApi.listMessages(conversationId!),
    enabled: Boolean(conversationId && loadedChatCacheKey === chatCacheKey && !historyCacheRef.current.has(conversationId)),
  });

  function waitForAsyncChat(jobId: string, signal: AbortSignal): Promise<NonNullable<Awaited<ReturnType<typeof doctorAiChatApi.getAsyncChatStatus>>['result']>> {
    const jobKey = [...queryKeys.aiChat.all(queryUserId), 'jobs', jobId] as const;
    return doctorAiChatApi.waitForAsyncChat(jobId, {
      signal,
      onStatus: (state) => {
        setChatWorkflowStatus(state.status);
        if (state.progress?.label) setChatWorkflowSteps((current) => appendWorkflowStep(current, state.progress!));
        else if (state.status === 'processing') setChatWorkflowSteps((current) => appendWorkflowStep(current, { stage: 'processing', label: 'Đang xử lý yêu cầu' }));
        queryClient.setQueryData(jobKey, state);
      },
      onProgress: (event) => {
        if (event.stage && event.label) setChatWorkflowSteps((current) => appendWorkflowStep(current, { stage: event.stage!, label: event.label! }));
      },
    });
  }

  useEffect(() => () => {
    if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
    audioStreamRef.current?.getTracks().forEach((track) => track.stop());
    if (audioMeterFrameRef.current !== null) cancelAnimationFrame(audioMeterFrameRef.current);
    void audioMeterContextRef.current?.close();
  }, []);

  useEffect(() => {
    if (loadedChatStateKey === chatStateKey) return;
    const saved = readSavedChatState(chatStateKey);
    setConversationId(saved.conversationId);
    setDraft(saved.draft ?? '');
    setFiles(saved.files ?? []);
    setUseLlm(saved.useLlm ?? true);
    setUseRag(saved.useRag ?? true);
    setChatMode(saved.chatMode ?? true);
    setThinkingMode(saved.thinkingMode ?? false);
    setVisionMode(saved.visionMode ?? true);
    setAudioAsrMode(saved.audioAsrMode ?? false);
    setAudioTranslationMode(saved.audioTranslationMode ?? false);
    setMessages([]);
    activeConversationRef.current = saved.conversationId;
    setLoadedChatStateKey(chatStateKey);
  }, [chatStateKey, loadedChatStateKey]);

  useEffect(() => {
    if (loadedChatCacheKey === chatCacheKey) return;
    const saved = readPersistedChatCache(chatCacheKey);
    historyCacheRef.current.clear();
    for (const [id, history] of Object.entries(saved?.histories ?? {})) historyCacheRef.current.set(id, history);
    persistentCacheRef.current = saved ?? { savedAt: 0, conversations: [], histories: {} };
    setConversations(saved?.conversations ?? []);
    setLoadedChatCacheKey(chatCacheKey);
  }, [chatCacheKey, loadedChatCacheKey]);

  useEffect(() => {
    if (loadedChatStateKey !== chatStateKey) return;
    writeSavedChatState(chatStateKey, { conversationId, draft, files, useLlm, useRag, chatMode, thinkingMode, visionMode, audioAsrMode, audioTranslationMode });
  }, [chatStateKey, conversationId, draft, files, useLlm, useRag, chatMode, thinkingMode, visionMode, audioAsrMode, audioTranslationMode, loadedChatStateKey]);

  function persistChatCache(nextConversations = conversations) {
    if (!chatCacheKey) return;
    persistentCacheRef.current = {
      savedAt: Date.now(),
      conversations: nextConversations,
      histories: Object.fromEntries(historyCacheRef.current.entries()),
    };
    try { sessionStorage.setItem(chatCacheKey, JSON.stringify(persistentCacheRef.current)); } catch { /* Cache is optional. */ }
  }

  useEffect(() => {
    if (loadedChatCacheKey !== chatCacheKey) return;
    persistentCacheRef.current.conversations = conversations;
    persistChatCache();
  }, [conversations, chatCacheKey, loadedChatCacheKey]);

  useEffect(() => {
    if (!conversationsQuery.data) return;
    setConversations(conversationsQuery.data);
  }, [conversationsQuery.data]);
  useEffect(() => {
    if (conversationsQuery.isError && loadedChatCacheKey === chatCacheKey) {
      setError(conversationsQuery.error instanceof Error ? conversationsQuery.error.message : 'Không tải được lịch sử hội thoại.');
    }
  }, [chatCacheKey, conversationsQuery.error, conversationsQuery.isError, loadedChatCacheKey]);

  function cacheHistory(id: string, items: Message[], cursor?: string, more = false) {
    const cachedItems = items.slice(-40);
    const truncated = cachedItems.length < items.length;
    historyCacheRef.current.set(id, {
      messages: cachedItems,
      nextCursor: truncated ? cachedItems[0]?.id : cursor,
      hasMore: more || truncated,
    });
    while (historyCacheRef.current.size > 10) {
      const oldestKey = historyCacheRef.current.keys().next().value;
      if (oldestKey) historyCacheRef.current.delete(oldestKey);
      else break;
    }
    persistChatCache();
  }

  const refreshConversations = useCallback(async () => {
    try { await queryClient.invalidateQueries({ queryKey: queryKeys.aiChat.conversations(queryUserId) }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không tải được lịch sử hội thoại.'); }
  }, [queryClient, queryUserId]);

  function updateConversationCache(update: (current: ConversationSummary[]) => ConversationSummary[]) {
    const current = queryClient.getQueryData<ConversationSummary[]>(queryKeys.aiChat.conversations(queryUserId)) ?? conversations;
    const next = update(current);
    queryClient.setQueryData(queryKeys.aiChat.conversations(queryUserId), next);
    setConversations(next);
  }

  useEffect(() => {
    if (loadedChatStateKey !== chatStateKey || loadedChatCacheKey !== chatCacheKey) return;
    activeConversationRef.current = conversationId;
    setMessages([]);
    setNextCursor(undefined);
    setHasMore(false);
    if (!conversationId) { setLoadingHistory(false); return; }
    const cached = historyCacheRef.current.get(conversationId);
    if (cached) {
      setMessages(cached.messages);
      setNextCursor(cached.nextCursor);
      setHasMore(cached.hasMore);
      setLoadingHistory(false);
      requestAnimationFrame(() => { const container = scrollRef.current; if (container) container.scrollTop = container.scrollHeight; });
      return;
    }
    setLoadingHistory(messagesQuery.isLoading);
    if (messagesQuery.data) {
      const page = messagesQuery.data;
      if (activeConversationRef.current !== conversationId) return;
      setMessages(page.messages);
      setNextCursor(page.nextCursor ?? undefined);
      setHasMore(page.hasMore);
      cacheHistory(conversationId, page.messages, page.nextCursor ?? undefined, page.hasMore);
      requestAnimationFrame(() => {
        const container = scrollRef.current;
        if (container) container.scrollTop = container.scrollHeight;
      });
      setLoadingHistory(false);
    } else if (messagesQuery.isError) {
      setError(messagesQuery.error instanceof Error ? messagesQuery.error.message : 'Không tải được tin nhắn.');
      setLoadingHistory(false);
    }
  }, [chatCacheKey, chatStateKey, conversationId, loadedChatCacheKey, loadedChatStateKey, messagesQuery.data, messagesQuery.error, messagesQuery.isError, messagesQuery.isLoading]);

  async function loadOlder() {
    const id = conversationId;
    const container = scrollRef.current;
    if (!id || !hasMore || !nextCursor || loadingOlderRef.current || !container) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    const oldHeight = container.scrollHeight;
    const oldTop = container.scrollTop;
    try {
      const page = await queryClient.fetchQuery({
        queryKey: queryKeys.aiChat.messages(queryUserId, id, nextCursor),
        queryFn: () => doctorAiChatApi.listMessages(id, nextCursor),
        staleTime: 0,
      });
      if (activeConversationRef.current !== id) return;
      const existing = new Set(messages.map((message) => message.id));
      const combined = [...page.messages.filter((message) => !existing.has(message.id)), ...messages];
      setMessages(combined);
      setNextCursor(page.nextCursor ?? undefined);
      setHasMore(page.hasMore);
      cacheHistory(id, combined, page.nextCursor ?? undefined, page.hasMore);
      queryClient.setQueryData(queryKeys.aiChat.messages(queryUserId, id), { messages: combined, nextCursor: page.nextCursor, hasMore: page.hasMore });
      requestAnimationFrame(() => {
        const target = scrollRef.current;
        if (target && activeConversationRef.current === id) target.scrollTop = oldTop + (target.scrollHeight - oldHeight);
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không tải thêm được tin nhắn cũ.');
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }

  function onMessagesScroll(event: UIEvent<HTMLDivElement>) {
    if (event.currentTarget.scrollTop <= 32) void loadOlder();
  }

  async function waitForOcr(id: string) {
    const expires = Date.now() + 90000;
    while (Date.now() < expires) {
      const result = await doctorAiChatApi.processingStatus(id);
      if (result.status === 'READY') return;
      if (result.status === 'FAILED') throw new Error('OCR thất bại với tệp đính kèm.');
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
    }
    throw new Error('OCR đang xử lý quá lâu; hãy thử lại sau.');
  }

  async function attach(list: FileList | null) {
    if (!visionMode) { setError('Bật chế độ OCR để tải và xử lý tài liệu.'); return; }
    if (!list?.length || actionLockRef.current) return;
    actionLockRef.current = true;
    setPending(true); setError('');
    try {
      for (const file of Array.from(list)) {
        setChatWorkflowSteps([{ stage: 'ocr', label: `Đang OCR tài liệu: ${file.name}` }]);
        if (file.size > 15 * 1024 * 1024) throw new Error('Mỗi tệp tối đa 15 MB.');
        const uploaded = await doctorAiChatApi.upload(file);
        await waitForOcr(uploaded.id);
        setFiles((current) => [...current, { id: uploaded.id, name: file.name }]);
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Tải tệp lên không thành công.'); }
    finally { actionLockRef.current = false; setPending(false); setChatWorkflowSteps([]); }
  }

  async function send(event: FormEvent | { preventDefault: () => void }, overrideText?: string) {
    event.preventDefault();
    if (!chatMode) { setError('Hãy bật chế độ Chat / Text để gửi tin nhắn.'); return; }
    if (!useLlm && !useRag) { setError('Hãy bật LLM hoặc RAG để tạo câu trả lời.'); return; }
    const text = overrideText?.trim() || draft.trim() || 'Hãy OCR, tóm tắt và giải thích tài liệu đính kèm; nêu rõ phần chưa xác minh.';
    if (actionLockRef.current || (!overrideText?.trim() && !draft.trim() && !files.length)) return;
    actionLockRef.current = true;
    const controller = new AbortController();
    chatAbortRef.current = controller;
    setSendingChat(true);
    const targetConversationId = conversationId ?? crypto.randomUUID();
    activeConversationRef.current = targetConversationId;
    writeSavedChatState(chatStateKey, { conversationId: targetConversationId, useLlm, useRag, chatMode, thinkingMode, visionMode, audioAsrMode, audioTranslationMode });
    if (!conversationId) {
      updateConversationCache((current) => [{ id: targetConversationId, title: text.slice(0, 120), created_at: new Date().toISOString() },
      ...current.filter((item) => item.id !== targetConversationId)]);
    }
    const sentFiles = visionMode ? [...files] : [];
    const previousHistory = historyCacheRef.current.get(targetConversationId);
    const userMessage: Message = {
      id: crypto.randomUUID(), localId: crypto.randomUUID(), role: 'user', content: text,
      metadata: sentFiles.length ? { attachments: sentFiles.map((file) => ({ id: file.id, filename: file.name })) } : {}
    };
    const messagesWithUser = [...messages, userMessage];
    setDraft(''); setError('');
    setFiles([]);
    setMessages(messagesWithUser);
    queryClient.setQueryData(queryKeys.aiChat.messages(queryUserId, targetConversationId), (cached: CachedHistory | undefined) => ({
      messages: messagesWithUser, nextCursor: cached?.nextCursor, hasMore: cached?.hasMore ?? false,
    }));
    setPending(true);
    setChatWorkflowStatus('queued');
    setChatWorkflowSteps([{ stage: 'queued', label: 'Đang chờ AI tiếp nhận' }]);
    cacheHistory(targetConversationId, messagesWithUser, previousHistory?.nextCursor, previousHistory?.hasMore ?? false);
    setConversationId(targetConversationId);
    requestAnimationFrame(() => { const container = scrollRef.current; if (container) container.scrollTop = container.scrollHeight; });
    try {
      const job = await doctorAiChatApi.submitAsyncChat(text, targetConversationId, sentFiles.map((file) => file.id), useLlm, thinkingMode, useRag);
      activeChatJobRef.current = job.job_id;
      queryClient.setQueryData([...queryKeys.aiChat.all(queryUserId), 'jobs', job.job_id], { job_id: job.job_id, status: job.status, result: null });
      if (controller.signal.aborted) { await doctorAiChatApi.cancelAsyncChat(job.job_id); return; }
      const result = await waitForAsyncChat(job.job_id, controller.signal);
      const assistantMessage: Message = {
        id: crypto.randomUUID(), localId: crypto.randomUUID(), role: 'assistant', content: result.message,
        metadata: { sources: result.sources ?? [], llm_used: result.llm_used ?? true, agents: result.agents ?? [] }
      };
      const completedMessages = [...messagesWithUser, assistantMessage];
      cacheHistory(result.conversation_id, completedMessages, previousHistory?.nextCursor, previousHistory?.hasMore ?? false);
      queryClient.setQueryData(queryKeys.aiChat.messages(queryUserId, result.conversation_id), {
        messages: completedMessages, nextCursor: previousHistory?.nextCursor ?? null, hasMore: previousHistory?.hasMore ?? false,
      });
      setConversationId(result.conversation_id);
      setFiles([]);
      setMessages(completedMessages);
      updateConversationCache((current) => {
        const existing = current.find((item) => item.id === result.conversation_id);
        const item = existing ?? { id: result.conversation_id, title: text.slice(0, 120), created_at: new Date().toISOString() };
        return [item, ...current.filter((entry) => entry.id !== result.conversation_id)];
      });
      requestAnimationFrame(() => { const container = scrollRef.current; if (container) container.scrollTop = container.scrollHeight; });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không gọi được OCR/RAG.');
      if (controller.signal.aborted) { setError('Đã dừng xử lý yêu cầu.'); setDraft(text); return; }
      setChatWorkflowStatus('failed');
      setDraft(text);
      cacheHistory(targetConversationId, messagesWithUser, previousHistory?.nextCursor, previousHistory?.hasMore ?? false);
      queryClient.setQueryData(queryKeys.aiChat.messages(queryUserId, targetConversationId), {
        messages: messagesWithUser, nextCursor: previousHistory?.nextCursor ?? null, hasMore: previousHistory?.hasMore ?? false,
      });
      setMessages(messagesWithUser);
      setConversationId(targetConversationId);
      void refreshConversations();
    } finally { actionLockRef.current = false; setPending(false); setSendingChat(false); chatAbortRef.current = null; activeChatJobRef.current = undefined; window.setTimeout(() => { setChatWorkflowStatus(null); setChatWorkflowSteps([]); }, 1800); }
  }

  function stopChat() {
    const jobId = activeChatJobRef.current;
    chatAbortRef.current?.abort();
    if (jobId) void doctorAiChatApi.cancelAsyncChat(jobId).catch(() => undefined);
  }

  function newConversation() {
    if (actionLockRef.current) return;
    writeSavedChatState(chatStateKey, { useLlm, useRag, chatMode, thinkingMode, visionMode, audioAsrMode, audioTranslationMode });
    activeConversationRef.current = undefined;
    setConversationId(undefined); setMessages([]); setDraft(''); setFiles([]); setError(''); setNextCursor(undefined); setHasMore(false);
  }

  async function startAudioRecording() {
    setAudioError(''); setAudioText(''); setAudioFile(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStreamRef.current = stream;
      try {
        const meterContext = new AudioContext();
        const analyser = meterContext.createAnalyser();
        analyser.fftSize = 512;
        meterContext.createMediaStreamSource(stream).connect(analyser);
        audioMeterContextRef.current = meterContext;
        const samples = new Uint8Array(analyser.fftSize);
        const updateLevel = () => {
          analyser.getByteTimeDomainData(samples);
          let sum = 0;
          for (const sample of samples) { const centered = (sample - 128) / 128; sum += centered * centered; }
          setAudioLevel(Math.min(1, Math.sqrt(sum / samples.length) * 4));
          audioMeterFrameRef.current = requestAnimationFrame(updateLevel);
        };
        updateLevel();
      } catch { setAudioError('Không thể bật thanh đo mức âm thanh trên thiết bị này. Bạn vẫn có thể tiếp tục thu âm.'); }
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        void (async () => {
          let wav: File | undefined;
          try { wav = await convertToWav(new Blob(chunks, { type: recorder.mimeType })); setAudioFile(wav); }
          catch { setAudioError('Không chuyển được bản ghi thành WAV. Hãy thử tải lên tệp WAV.'); }
          finally {
            stream.getTracks().forEach((track) => track.stop()); audioStreamRef.current = null;
            if (audioMeterFrameRef.current !== null) cancelAnimationFrame(audioMeterFrameRef.current);
            audioMeterFrameRef.current = null;
            await audioMeterContextRef.current?.close(); audioMeterContextRef.current = null;
            setAudioLevel(0);
          }
          if (wav && sendRecordedAudioRef.current) {
            sendRecordedAudioRef.current = false;
            await sendAudioToAssistant(wav);
          }
        })();
      };
      recorder.start(); setRecording(true);
    } catch { setAudioError('Không mở được micro. Hãy cấp quyền micro và sử dụng HTTPS hoặc localhost.'); }
  }

  function stopAudioRecording(sendToAssistant = false) {
    sendRecordedAudioRef.current = sendToAssistant;
    if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
    setRecording(false);
  }

  async function processAudio(mode: 'transcribe' | 'translate') {
    if (!audioFile) return;
    const controller = new AbortController();
    audioAbortRef.current = controller;
    setAudioBusy(true); setAudioError(''); setAudioText('');
    try {
      const result = mode === 'transcribe'
        ? await doctorAiChatApi.transcribeAudio(audioFile, controller.signal)
        : await doctorAiChatApi.translateAudio(audioFile, audioSourceLanguage, audioTargetLanguage, controller.signal);
      setAudioText(result.text);
    } catch (cause) { setAudioError(cause instanceof Error ? cause.message : 'Không xử lý được audio bằng model local.'); }
    finally { setAudioBusy(false); audioAbortRef.current = null; }
  }

  async function sendAudioToAssistant(file: File | null = audioFile) {
    if (!file || !audioAsrMode || audioBusy || !chatMode || (!useLlm && !useRag)) return;
    const controller = new AbortController();
    audioAbortRef.current = controller;
    setAudioBusy(true); setAudioError('');
    try {
      const transcript = await doctorAiChatApi.transcribeAudio(file, controller.signal);
      const message = [audioInstruction.trim(), transcript.text.trim()].filter(Boolean).join('\n\n');
      if (!message) throw new Error('Không nhận diện được nội dung lời nói.');
      setAudioOpen(false);
      setAudioFile(null); setAudioText(''); setAudioInstruction('');
      await send({ preventDefault() { } }, message);
    } catch (cause) { setAudioError(cause instanceof Error ? cause.message : 'Không gửi được audio tới trợ lý AI.'); }
    finally { setAudioBusy(false); audioAbortRef.current = null; }
  }

  function stopAudioProcessing() {
    audioAbortRef.current?.abort();
    stopChat();
  }

  async function openConversation(id: string) {
    if (actionLockRef.current || id === conversationId) return;
    activeConversationRef.current = id;
    setError(''); setFiles([]); setDraft(''); setConversationId(id);
  }

  async function deleteConversation(id: string) {
    if (actionLockRef.current || deleteLocksRef.current.has(id) || !window.confirm('Xóa cuộc hội thoại này?')) return;
    const removedConversation = conversations.find((item) => item.id === id);
    const removedIndex = conversations.findIndex((item) => item.id === id);
    if (!removedConversation) return;
    actionLockRef.current = true;
    deleteLocksRef.current.add(id);
    setDeletingConversationIds((current) => [...current, id]);
    updateConversationCache((current) => current.filter((item) => item.id !== id));
    try {
      await doctorAiChatApi.deleteConversation(id);
      historyCacheRef.current.delete(id);
      persistChatCache(conversations.filter((item) => item.id !== id));
      queryClient.removeQueries({ queryKey: [...queryKeys.aiChat.all(queryUserId), 'messages', id] });
      if (conversationId === id) {
        activeConversationRef.current = undefined;
        setConversationId(undefined); setMessages([]); setDraft(''); setFiles([]); setNextCursor(undefined); setHasMore(false);
      }
    } catch (cause) {
      updateConversationCache((current) => {
        if (current.some((item) => item.id === id)) return current;
        const restored = [...current];
        restored.splice(Math.min(removedIndex, restored.length), 0, removedConversation);
        return restored;
      });
      setError(cause instanceof Error ? cause.message : 'Không xóa được cuộc hội thoại.');
    }
    finally {
      deleteLocksRef.current.delete(id);
      actionLockRef.current = false;
      setDeletingConversationIds((current) => current.filter((item) => item !== id));
    }
  }

  async function createEmrDraft() {
    if (!emrNotes.trim()) return;
    const controller = new AbortController();
    emrAbortRef.current = controller;
    setEmrBusy(true); setEmrError(''); setEmrDraft(null);
    try { const result = await doctorAiChatApi.draftEmr(emrNotes.trim(), emrHistory.trim() || undefined, controller.signal); setEmrDraft(result.draft); }
    catch (cause) { setEmrError(controller.signal.aborted ? 'Đã dừng tạo bản nháp EMR.' : cause instanceof Error ? cause.message : 'Không tạo được bản nháp EMR.'); }
    finally { setEmrBusy(false); emrAbortRef.current = null; }
  }

  function stopEmrDraft() {
    emrAbortRef.current?.abort();
  }

  const visibleMessages = messages.filter((message) => message.role === 'user' || message.role === 'assistant');

  return <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ maxWidth: 1200, mx: 'auto', height: { xs: 'calc(100dvh - 120px)', md: 'calc(100dvh - 150px)' }, minHeight: 0, overflow: 'hidden' }}>
    {historyOpen && <Paper variant="outlined" sx={{ width: { xs: '100%', md: 310 }, height: { xs: 190, md: '100%' }, maxHeight: { xs: 190, md: '100%' }, minHeight: 0, flexShrink: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 3, bgcolor: 'background.paper', boxShadow: { xs: 0, md: 1 } }}>
      <Stack spacing={1.25} sx={{ p: 1.5, pb: 1 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Box sx={{ width: 36, height: 36, display: 'grid', placeItems: 'center', borderRadius: 2, color: 'primary.main', bgcolor: 'action.selected' }}><HistoryOutlinedIcon fontSize="small" /></Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.2 }}>Lịch sử trò chuyện</Typography>
            <Typography variant="caption" color="text.secondary">{conversations.length} cuộc trò chuyện</Typography>
          </Box>
          <Tooltip title="Thu gọn lịch sử"><IconButton size="small" onClick={() => setHistoryOpen(false)} aria-label="Thu gọn lịch sử"><ChevronLeftIcon /></IconButton></Tooltip>
        </Stack>
        <Button fullWidth variant="contained" disableElevation startIcon={<AddOutlinedIcon />} onClick={newConversation} disabled={pending || deletingConversationIds.length > 0} sx={{ justifyContent: 'flex-start', borderRadius: 2, py: 0.9, textTransform: 'none', fontWeight: 600 }}>
          Cuộc trò chuyện mới
        </Button>
      </Stack>
      <List dense sx={{ overflowY: 'auto', flex: 1, minHeight: 0, px: 1, pt: 0.5, pb: 1 }}>
        {conversations.map((conversation) => {
          const selected = conversation.id === conversationId;
          const deleting = deletingConversationIds.includes(conversation.id);
          return <ListItemButton key={conversation.id} selected={selected} onClick={() => void openConversation(conversation.id)} sx={{ position: 'relative', gap: 1, alignItems: 'center', minHeight: 58, mb: 0.5, px: 1, pr: 5.5, borderRadius: 2, border: '1px solid', borderColor: selected ? 'primary.light' : 'transparent', bgcolor: selected ? 'action.selected' : 'transparent', '&.Mui-selected': { bgcolor: 'action.selected' }, '&.Mui-selected:hover': { bgcolor: 'action.hover' }, '&:hover .history-delete-button, &:focus-within .history-delete-button': { opacity: 1 } }}>
            <Box sx={{ width: 32, height: 32, flexShrink: 0, display: 'grid', placeItems: 'center', borderRadius: 1.5, color: selected ? 'primary.main' : 'text.secondary', bgcolor: selected ? 'background.paper' : 'action.hover' }}><HistoryOutlinedIcon sx={{ fontSize: 18 }} /></Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="body2" noWrap title={conversation.title || 'Cuộc trò chuyện mới'} sx={{ fontWeight: selected ? 700 : 500, color: selected ? 'primary.dark' : 'text.primary' }}>
                {conversation.title || 'Cuộc trò chuyện mới'}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                {new Date(conversation.created_at).toLocaleDateString('vi-VN', { day: '2-digit', month: 'short', year: 'numeric' })}
              </Typography>
            </Box>
            <IconButton className="history-delete-button" size="small" aria-label={`Xóa ${conversation.title || 'cuộc trò chuyện'}`} disabled={pending || deleting} onClick={(event) => { event.stopPropagation(); void deleteConversation(conversation.id); }} sx={{ position: 'absolute', right: 6, opacity: { xs: 1, md: 0 }, transition: 'opacity 120ms ease', color: 'text.secondary', '&:hover': { color: 'error.main', bgcolor: 'action.hover' } }}>
              {deleting ? <CircularProgress size={16} /> : <DeleteOutlineIcon fontSize="small" />}
            </IconButton>
          </ListItemButton>;
        })}
        {!conversations.length && <Stack spacing={0.5} sx={{ minHeight: 90, alignItems: 'center', justifyContent: 'center', color: 'text.secondary', textAlign: 'center', px: 1 }}>
          <HistoryOutlinedIcon fontSize="small" />
          <Typography variant="caption">Các cuộc trò chuyện của bạn sẽ xuất hiện ở đây.</Typography>
        </Stack>}
      </List>
    </Paper>}
    {!historyOpen && <Tooltip title="Mở lịch sử trò chuyện"><Button size="small" variant="outlined" onClick={() => setHistoryOpen(true)} startIcon={<HistoryOutlinedIcon />} endIcon={<ChevronRightIcon />} sx={{ alignSelf: 'flex-start', flexShrink: 0, mt: { xs: 0, md: 0.25 }, borderRadius: 2, textTransform: 'none' }}>Lịch sử</Button></Tooltip>}

    <Stack spacing={1.25} sx={{ flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { xs: 'stretch', sm: 'center' } }}><Box sx={{ flex: 1 }}><Typography variant="h4" sx={{ fontWeight: 700 }}>Trợ lý AI</Typography><Typography color="text.secondary" variant="body2">Hỏi đáp, xử lý tài liệu và audio bằng model AI đã cấu hình.</Typography></Box>{isDoctor && <Button variant="outlined" onClick={() => { setEmrOpen(true); setEmrError(''); }}>Soạn bệnh án EMR</Button>}</Stack>
      <Paper ref={scrollRef} variant="outlined" onScroll={onMessagesScroll} sx={{ flex: 1, height: 0, minHeight: 0, overflowY: 'auto', p: 2 }}>
        <Stack spacing={2}>
          {(loadingOlder || loadingHistory) && <Stack direction="row" spacing={1} sx={{ justifyContent: 'center', alignItems: 'center' }}><CircularProgress size={16} /><Typography variant="caption">Đang tải lịch sử...</Typography></Stack>}
          {!visibleMessages.length && !loadingHistory && <Typography color="text.secondary">Bạn có thể hỏi kiến thức chung, nhờ giải thích hoặc soạn thảo, hỏi thông tin nội bộ; đính kèm tài liệu nếu cần OCR và tóm tắt.</Typography>}
          {visibleMessages.map((message) => <Box key={message.id} sx={{ alignSelf: message.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '90%', p: 1.5, borderRadius: 2, bgcolor: message.role === 'user' ? 'primary.main' : 'grey.100', color: message.role === 'user' ? 'primary.contrastText' : 'text.primary' }}>
            <Typography variant="caption" sx={{ fontWeight: 700 }}>{message.role === 'user' ? 'Bạn' : 'Trợ lý AI'}</Typography>
            {message.role === 'assistant'
              ? <AssistantMarkdown content={message.content} />
              : <Typography sx={{ whiteSpace: 'pre-wrap', mt: .5, overflowWrap: 'anywhere' }}>{message.content}</Typography>}
            {message.role === 'assistant' && message.metadata?.llm_used === false && <Chip size="small" sx={{ mt: 1 }} label="Tra cứu trực tiếp · Không dùng LLM" />}
            {message.role === 'assistant' && message.metadata?.agents?.length ? <Stack direction="row" spacing={.5} sx={{ mt: 1, flexWrap: 'wrap', alignItems: 'center' }}><Typography variant="caption" color="text.secondary">Tác tử tham gia:</Typography>{message.metadata.agents.map((agent) => <Chip key={agent} size="small" variant="outlined" label={agent} />)}</Stack> : null}
            {message.metadata?.attachments?.length ? <Stack direction="row" spacing={.5} sx={{ mt: 1, flexWrap: 'wrap' }}>{message.metadata.attachments.map((file) => <Chip key={file.id} size="small" label={file.filename} />)}</Stack> : null}
            {message.metadata?.sources?.length ? <Stack direction="row" spacing={.5} sx={{ mt: 1, flexWrap: 'wrap' }}>{message.metadata.sources.map((source) => <Chip key={source.document_id} size="small" variant="outlined" label={`Nguồn: ${source.filename}`} />)}</Stack> : null}
          </Box>)}
          {pending && <Box sx={{ alignSelf: 'flex-start', maxWidth: '88%' }}>
            <Paper variant="outlined" sx={{ px: 1.5, py: 1.1, borderRadius: 2.5, bgcolor: 'action.hover' }}>
              <Stack spacing={0.5}>
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>{sendingChat ? 'Trợ lý AI' : 'Đang xử lý tài liệu'}</Typography>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  {sendingChat && chatWorkflowSteps[chatWorkflowSteps.length - 1]?.stage === 'generation'
                    ? <Stack direction="row" spacing={0.45} aria-label="Đang soạn tin nhắn">
                      {[0, 1, 2].map((dot) => <Box key={dot} sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: 'text.secondary', animation: 'typingDot 1.2s infinite ease-in-out', animationDelay: `${dot * 0.18}s`, '@keyframes typingDot': { '0%, 60%, 100%': { opacity: 0.3, transform: 'translateY(0)' }, '30%': { opacity: 1, transform: 'translateY(-3px)' } } }} />)}
                    </Stack>
                    : <CircularProgress size={14} />}
                  <Typography variant="body2">{chatWorkflowSteps[chatWorkflowSteps.length - 1]?.label ?? (sendingChat ? 'Đang xử lý yêu cầu…' : 'Đang OCR tài liệu…')}</Typography>
                </Stack>
                {chatWorkflowSteps.length > 1 && <Stack spacing={0.2} sx={{ pl: 2.5 }}>
                  {chatWorkflowSteps.slice(0, -1).map((step, index) => <Typography key={`${step.stage}-${index}`} variant="caption" color="text.secondary">✓ {step.label}</Typography>)}
                </Stack>}
              </Stack>
            </Paper>
          </Box>}
        </Stack>
      </Paper>
      {error && <Alert severity="error">{error}</Alert>}
      {files.length > 0 && visionMode && <Stack direction="row" spacing={.5} sx={{ flexWrap: 'wrap' }}>{files.map((file) => <Chip key={file.id} label={file.name} size="small" onDelete={() => setFiles((current) => current.filter((item) => item.id !== file.id))} />)}</Stack>}
      {files.length > 0 && visionMode && <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>Tệp OCR chưa xác minh; hãy kiểm tra tài liệu gốc.</Typography>}
      <Paper variant="outlined" sx={{ p: 1, flexShrink: 0 }}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 0.5, rowGap: 0 }}>
          <FormControlLabel sx={{ mr: 0.75 }} control={<Switch size="small" checked={chatMode} onChange={(event) => setChatMode(event.target.checked)} />} label="Chat / Text" />
          <Tooltip title="Suy luận nhiều bước với LLM"><span><FormControlLabel sx={{ mr: 0.75 }} control={<Switch size="small" checked={thinkingMode} onChange={(event) => setThinkingMode(event.target.checked)} disabled={!chatMode || !useLlm} />} label="Thinking" /></span></Tooltip>
          <Tooltip title="Bật tải tài liệu và OCR; tắt để không xử lý tệp đính kèm"><span><FormControlLabel sx={{ mr: 0.75 }} control={<Switch size="small" checked={visionMode} onChange={(event) => setVisionMode(event.target.checked)} />} label="OCR" /></span></Tooltip>
          {canUseClinicalAudio && <FormControlLabel sx={{ mr: 0.75 }} control={<Switch size="small" checked={audioAsrMode} onChange={(event) => setAudioAsrMode(event.target.checked)} />} label="Audio ASR" />}
          {canUseClinicalAudio && <FormControlLabel sx={{ mr: 0.75 }} control={<Switch size="small" checked={audioTranslationMode} onChange={(event) => setAudioTranslationMode(event.target.checked)} />} label="Dịch audio" />}
          <FormControlLabel sx={{ mr: 0.75 }} control={<Switch size="small" checked={useLlm} onChange={(event) => setUseLlm(event.target.checked)} disabled={pending} />} label={useLlm ? 'LLM' : 'Chỉ tài liệu'} />
          <Tooltip title="Tắt để bỏ qua truy xuất kho tài liệu RAG"><span><FormControlLabel sx={{ mr: 0.75 }} control={<Switch size="small" checked={useRag} onChange={(event) => setUseRag(event.target.checked)} disabled={pending} />} label="RAG" /></span></Tooltip>
          {canUseClinicalAudio && (audioAsrMode || audioTranslationMode) && <Tooltip title="Mở công cụ thu âm"><Button size="small" onClick={() => setAudioOpen(true)} startIcon={<MicNoneOutlinedIcon />}>Audio</Button></Tooltip>}
        </Box>
        {chatMode ? <Box component="form" onSubmit={send} sx={{ display: 'flex', gap: 0.5, alignItems: 'flex-end', mt: 0.5 }}>
          {visionMode && <Tooltip title="Đính kèm tệp"><Button component="label" sx={{ minWidth: 40, px: 1 }} disabled={pending} aria-label="Đính kèm"><AttachFileOutlinedIcon /><input hidden type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.docx" onChange={(event) => { void attach(event.target.files); event.currentTarget.value = ''; }} /></Button></Tooltip>}
          <TextField fullWidth multiline maxRows={4} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Nhập câu hỏi..." disabled={pending} sx={{ flex: 1, minWidth: 0 }} slotProps={{ htmlInput: { maxLength: 2000 } }} />
          {sendingChat
            ? <Button type="button" variant="outlined" color="error" startIcon={<StopCircleOutlinedIcon />} onClick={stopChat}>Dừng</Button>
            : <Button type="submit" variant="contained" sx={{ minWidth: 42, px: 1 }} disabled={pending || deletingConversationIds.length > 0 || (!useLlm && !useRag) || (!draft.trim() && !(visionMode && files.length))} aria-label="Gửi"><SendOutlinedIcon /></Button>}
        </Box> : <Alert severity="info" sx={{ mt: 1 }}>Chat / Text đang tắt. Bật lại tại thanh chế độ để gửi tin nhắn.</Alert>}
      </Paper>
    </Stack>
    <Dialog open={canUseClinicalAudio && audioOpen} onClose={() => !recording && setAudioOpen(false)} fullWidth maxWidth="sm" slotProps={{ paper: { sx: { borderRadius: { xs: 2, sm: 3 }, mx: { xs: 1, sm: 2 } } } }}>
      <DialogTitle sx={{ pb: 0.5 }}>Thu âm và xử lý audio</DialogTitle>
      <DialogContent><Stack spacing={2} sx={{ pt: 1.5 }}>
        <Typography variant="body2" color="text.secondary">Chọn tác vụ, sau đó ghi âm bằng micro hoặc tải tệp WAV lên.</Typography>
        <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}><Stack spacing={1.5}><Typography variant="subtitle2" sx={{ fontWeight: 700 }}>1. Chọn chức năng</Typography><Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <Button fullWidth variant={audioAsrMode ? 'contained' : 'outlined'} onClick={() => setAudioAsrMode((value) => !value)} aria-pressed={audioAsrMode}>Phiên âm giọng nói</Button>
          <Button fullWidth variant={audioTranslationMode ? 'contained' : 'outlined'} onClick={() => setAudioTranslationMode((value) => !value)} aria-pressed={audioTranslationMode}>Phiên âm và dịch</Button>
        </Stack></Stack></Paper>
        <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}><Stack spacing={1.5}><Typography variant="subtitle2" sx={{ fontWeight: 700 }}>2. Ghi âm hoặc chọn tệp</Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            {recording
              ? <Button fullWidth variant="contained" color="error" startIcon={<MicNoneOutlinedIcon />} disabled={audioBusy} onClick={() => stopAudioRecording(true)}>Dừng và gửi tới AI</Button>
              : <Button fullWidth variant="contained" startIcon={<MicNoneOutlinedIcon />} disabled={audioBusy} onClick={() => void startAudioRecording()}>Bấm để ghi âm hội thoại</Button>}
            <Button fullWidth component="label" variant="outlined" disabled={recording || audioBusy}>Tải tệp WAV<input hidden type="file" accept="audio/wav,.wav" onChange={(event) => { const file = event.target.files?.[0]; if (file) { setAudioFile(file); setAudioText(''); setAudioError(''); } event.currentTarget.value = ''; }} /></Button>
          </Stack>
          {recording && <Box sx={{ p: 1.25, bgcolor: 'action.hover', borderRadius: 1.5 }}><Stack direction="row" sx={{ justifyContent: 'space-between', mb: 0.75 }}><Typography variant="caption" sx={{ fontWeight: 700 }}>Mức âm thanh đầu vào</Typography><Typography variant="caption" color={audioLevel > 0.72 ? 'warning.main' : 'text.secondary'}>{audioLevel > 0.72 ? 'Âm thanh lớn, hãy kiểm tra tiếng ồn' : audioLevel < 0.08 ? 'Tín hiệu nhỏ, hãy nói gần micro' : 'Tín hiệu ổn định'}</Typography></Stack><LinearProgress variant="determinate" value={Math.max(3, audioLevel * 100)} color={audioLevel > 0.72 ? 'warning' : 'success'} sx={{ height: 8, borderRadius: 4 }} /><Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>Thanh đo ước lượng âm lượng micro; tiếng nói lớn cũng có thể làm mức này tăng.</Typography></Box>}
          <Typography variant="body2" color="text.secondary">{recording ? 'Đang ghi âm cuộc hội thoại. Bấm “Dừng và gửi tới AI” khi hoàn tất.' : audioBusy ? 'Đang gửi audio tới AI service để nhận diện và tạo phản hồi…' : audioFile ? `Đã chọn: ${audioFile.name}` : 'Ghi lại hội thoại hoặc tải tệp WAV lên.'}</Typography>
        </Stack></Paper>
        {audioTranslationMode && <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}><Stack spacing={1}><Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Ngôn ngữ dịch</Typography><Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}><TextField fullWidth select size="small" label="Ngôn ngữ nói" value={audioSourceLanguage} onChange={(event) => setAudioSourceLanguage(event.target.value)}><MenuItem value="vi">Tiếng Việt</MenuItem><MenuItem value="en">Tiếng Anh</MenuItem></TextField><TextField fullWidth select size="small" label="Dịch sang" value={audioTargetLanguage} onChange={(event) => setAudioTargetLanguage(event.target.value)}><MenuItem value="en">Tiếng Anh</MenuItem><MenuItem value="vi">Tiếng Việt</MenuItem></TextField></Stack></Stack></Paper>}
        {canUseClinicalAudio && (audioAsrMode || audioTranslationMode) && <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}><Stack spacing={1}><Typography variant="subtitle2" sx={{ fontWeight: 700 }}>3. Gửi tới AI và nhận phản hồi</Typography>{audioAsrMode && <><TextField fullWidth size="small" label="Bạn muốn AI làm gì? (không bắt buộc)" placeholder="Ví dụ: Tóm tắt triệu chứng và gợi ý câu hỏi cần hỏi thêm" value={audioInstruction} onChange={(event) => setAudioInstruction(event.target.value)} /><Button fullWidth variant="contained" disabled={!audioFile || audioBusy || !chatMode || (!useLlm && !useRag)} onClick={() => void sendAudioToAssistant()}>{audioBusy ? <CircularProgress size={20} /> : 'Gửi lời nói tới trợ lý AI'}</Button><Typography variant="caption" color="text.secondary">Audio được phiên âm, sau đó nội dung và yêu cầu của bạn được gửi vào cuộc hội thoại để AI trả lời.</Typography></>}{audioTranslationMode && <Button fullWidth variant="outlined" disabled={!audioFile || audioBusy || audioSourceLanguage === audioTargetLanguage} onClick={() => void processAudio('translate')}>Chỉ phiên âm và dịch</Button>}</Stack></Paper>}
        {!audioAsrMode && !audioTranslationMode && <Alert severity="info">Bật ít nhất một chức năng để xử lý audio.</Alert>}
        {audioBusy && <Button variant="outlined" color="error" startIcon={<StopCircleOutlinedIcon />} onClick={stopAudioProcessing}>Dừng xử lý audio</Button>}
        {audioError && <Alert severity="error">{audioError}</Alert>}
        {audioText && <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}><Stack spacing={1}><Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Văn bản nhận diện</Typography><TextField label="Bản phiên âm" multiline minRows={3} maxRows={10} value={audioText} onChange={(event) => setAudioText(event.target.value)} /><Button size="small" sx={{ alignSelf: 'flex-start' }} onClick={() => { setEmrNotes((value) => `${value}${value ? '\n' : ''}${audioText}`); setAudioOpen(false); setEmrOpen(true); }}>Chèn vào bản nháp EMR</Button></Stack></Paper>}
      </Stack></DialogContent>
    </Dialog>
    <Dialog open={isDoctor && emrOpen} onClose={() => setEmrOpen(false)} fullWidth maxWidth="md">
      <DialogTitle>Tóm tắt & nhập liệu bệnh án điện tử</DialogTitle>
      <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
        <Alert severity="info">Nhập ghi chú hoặc dùng micro để chuyển lời đọc thành văn bản. AI chỉ tạo bản nháp; cần bác sĩ rà soát và nhập vào hồ sơ chính thức.</Alert>
        <TextField label="Ghi chú khám / lời đọc" multiline minRows={4} maxRows={10} value={emrNotes} onChange={(event) => setEmrNotes(event.target.value)} slotProps={{ htmlInput: { maxLength: 12000 } }} />
        {(audioAsrMode || audioTranslationMode) ? <Typography variant="body2" color="text.secondary">Mở công cụ Audio cạnh thanh chế độ, xử lý rồi chọn Chèn vào bản nháp EMR.</Typography> : <Typography variant="body2" color="text.secondary">Bật Audio ASR cạnh ô nhập tin nhắn để thu âm và chuyển lời khám thành văn bản.</Typography>}
        <TextField label="Tiền sử bệnh (nếu có)" multiline minRows={2} maxRows={6} value={emrHistory} onChange={(event) => setEmrHistory(event.target.value)} slotProps={{ htmlInput: { maxLength: 12000 } }} />
        {emrError && <Alert severity="error">{emrError}</Alert>}
        {emrBusy
          ? <Button variant="outlined" color="error" startIcon={<StopCircleOutlinedIcon />} onClick={stopEmrDraft}>Dừng tạo bản nháp</Button>
          : <Button variant="contained" onClick={() => void createEmrDraft()} disabled={!emrNotes.trim()}>Tạo bản nháp</Button>}
        {emrDraft && <><Alert severity="warning">Bản nháp chưa được lưu vào bệnh án. Vui lòng kiểm tra, chỉnh sửa và xác nhận.</Alert>{Object.entries(emrDraft).map(([key, value]) => <TextField key={key} label={key.replaceAll('_', ' ')} multiline minRows={1} value={Array.isArray(value) ? value.join('\n') : value} onChange={(event) => setEmrDraft((current) => current ? { ...current, [key]: key === 'missing_information' ? event.target.value.split('\n').filter(Boolean) : event.target.value } : current)} />)}</>}
      </Stack></DialogContent>
    </Dialog>
  </Stack>;
}
