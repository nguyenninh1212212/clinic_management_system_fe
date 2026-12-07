import { useCallback, useEffect, useRef, useState, type FormEvent, type UIEvent } from 'react';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import { Alert, Box, Button, Chip, CircularProgress, FormControlLabel, IconButton, List, ListItemButton, ListItemText, Paper, Stack, Switch, TextField, Tooltip, Typography } from '@mui/material';
import { doctorAiChatApi, type ChatMessage, type ConversationSummary } from '@/api/endpoints/ai-chat.api';
import { useAuthStore } from '@/stores/auth.store';

type Message = ChatMessage & { localId?: string };
type CachedHistory = { messages: Message[]; nextCursor?: string; hasMore: boolean };
type SavedChatState = { conversationId?: string; draft?: string; files?: { id: string; name: string }[]; useLlm?: boolean };
type PersistedChatCache = { savedAt: number; conversations: ConversationSummary[]; histories: Record<string, CachedHistory> };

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
  const userId = useAuthStore((state) => state.user?.id);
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
  const [pending, setPending] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [deletingConversationIds, setDeletingConversationIds] = useState<string[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string>();
  const [error, setError] = useState('');
  const [files, setFiles] = useState<{ id: string; name: string }[]>(initialChatState.files ?? []);
  const scrollRef = useRef<HTMLDivElement>(null);
  const activeConversationRef = useRef<string>();
  const loadingOlderRef = useRef(false);
  const historyCacheRef = useRef(new Map<string, CachedHistory>(Object.entries(initialChatCache?.histories ?? {})));
  const persistentCacheRef = useRef<PersistedChatCache>(initialChatCache ?? { savedAt: 0, conversations: [], histories: {} });
  const actionLockRef = useRef(false);
  const deleteLocksRef = useRef(new Set<string>());

  useEffect(() => {
    if (loadedChatStateKey === chatStateKey) return;
    const saved = readSavedChatState(chatStateKey);
    setConversationId(saved.conversationId);
    setDraft(saved.draft ?? '');
    setFiles(saved.files ?? []);
    setUseLlm(saved.useLlm ?? true);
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
    writeSavedChatState(chatStateKey, { conversationId, draft, files, useLlm });
  }, [chatStateKey, conversationId, draft, files, useLlm, loadedChatStateKey]);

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
    try { setConversations(await doctorAiChatApi.listConversations()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không tải được lịch sử hội thoại.'); }
  }, []);

  useEffect(() => {
    if (loadedChatCacheKey !== chatCacheKey) return;
    const fresh = persistentCacheRef.current.savedAt > 0;
    if (!fresh) void refreshConversations();
  }, [chatCacheKey, initialChatCache, loadedChatCacheKey, refreshConversations]);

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
    let cancelled = false;
    setLoadingHistory(true);
    void doctorAiChatApi.listMessages(conversationId).then((page) => {
      if (cancelled || activeConversationRef.current !== conversationId) return;
      setMessages(page.messages);
      setNextCursor(page.nextCursor ?? undefined);
      setHasMore(page.hasMore);
      cacheHistory(conversationId, page.messages, page.nextCursor ?? undefined, page.hasMore);
      requestAnimationFrame(() => {
        const container = scrollRef.current;
        if (container) container.scrollTop = container.scrollHeight;
      });
    }).catch((cause: unknown) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : 'Không tải được tin nhắn.');
    }).finally(() => { if (!cancelled) setLoadingHistory(false); });
    return () => { cancelled = true; };
  }, [chatCacheKey, chatStateKey, conversationId, loadedChatCacheKey, loadedChatStateKey]);

  async function loadOlder() {
    const id = conversationId;
    const container = scrollRef.current;
    if (!id || !hasMore || !nextCursor || loadingOlderRef.current || !container) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    const oldHeight = container.scrollHeight;
    const oldTop = container.scrollTop;
    try {
      const page = await doctorAiChatApi.listMessages(id, nextCursor);
      if (activeConversationRef.current !== id) return;
      const existing = new Set(messages.map((message) => message.id));
      const combined = [...page.messages.filter((message) => !existing.has(message.id)), ...messages];
      setMessages(combined);
      setNextCursor(page.nextCursor ?? undefined);
      setHasMore(page.hasMore);
      cacheHistory(id, combined, page.nextCursor ?? undefined, page.hasMore);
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
    if (!list?.length || actionLockRef.current) return;
    actionLockRef.current = true;
    setPending(true); setError('');
    try {
      for (const file of Array.from(list)) {
        if (file.size > 15 * 1024 * 1024) throw new Error('Mỗi tệp tối đa 15 MB.');
        const uploaded = await doctorAiChatApi.upload(file);
        await waitForOcr(uploaded.id);
        setFiles((current) => [...current, { id: uploaded.id, name: file.name }]);
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Tải tệp lên không thành công.'); }
    finally { actionLockRef.current = false; setPending(false); }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim() || 'Hãy OCR, tóm tắt và giải thích tài liệu đính kèm; nêu rõ phần chưa xác minh.';
    if (actionLockRef.current || (!draft.trim() && !files.length)) return;
    actionLockRef.current = true;
    const targetConversationId = conversationId ?? crypto.randomUUID();
    activeConversationRef.current = targetConversationId;
    writeSavedChatState(chatStateKey, { conversationId: targetConversationId, useLlm });
    if (!conversationId) {
      setConversations((current) => [{ id: targetConversationId, title: text.slice(0, 120), created_at: new Date().toISOString() },
        ...current.filter((item) => item.id !== targetConversationId)]);
    }
    const sentFiles = [...files];
    const previousHistory = historyCacheRef.current.get(targetConversationId);
    const userMessage: Message = { id: crypto.randomUUID(), localId: crypto.randomUUID(), role: 'user', content: text,
      metadata: sentFiles.length ? { attachments: sentFiles.map((file) => ({ id: file.id, filename: file.name })) } : {} };
    const messagesWithUser = [...messages, userMessage];
    setDraft(''); setError('');
    setFiles([]);
    setMessages(messagesWithUser);
    setPending(true);
    requestAnimationFrame(() => { const container = scrollRef.current; if (container) container.scrollTop = container.scrollHeight; });
    try {
      const result = await doctorAiChatApi.send(text, targetConversationId, sentFiles.map((file) => file.id), useLlm);
      const assistantMessage: Message = { id: crypto.randomUUID(), localId: crypto.randomUUID(), role: 'assistant', content: result.message,
        metadata: { sources: result.sources ?? [], llm_used: result.llm_used ?? true } };
      const completedMessages = [...messagesWithUser, assistantMessage];
      cacheHistory(result.conversation_id, completedMessages, previousHistory?.nextCursor, previousHistory?.hasMore ?? false);
      setConversationId(result.conversation_id);
      setFiles([]);
      setMessages(completedMessages);
      setConversations((current) => {
        const existing = current.find((item) => item.id === result.conversation_id);
        const item = existing ?? { id: result.conversation_id, title: text.slice(0, 120), created_at: new Date().toISOString() };
        return [item, ...current.filter((entry) => entry.id !== result.conversation_id)];
      });
      requestAnimationFrame(() => { const container = scrollRef.current; if (container) container.scrollTop = container.scrollHeight; });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không gọi được OCR/RAG.');
      setDraft(text);
      cacheHistory(targetConversationId, messagesWithUser, previousHistory?.nextCursor, previousHistory?.hasMore ?? false);
      setMessages(messagesWithUser);
      setConversationId(targetConversationId);
      void refreshConversations();
    } finally { actionLockRef.current = false; setPending(false); }
  }

  function newConversation() {
    if (actionLockRef.current) return;
    writeSavedChatState(chatStateKey, { useLlm });
    activeConversationRef.current = undefined;
    setConversationId(undefined); setMessages([]); setDraft(''); setFiles([]); setError(''); setNextCursor(undefined); setHasMore(false);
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
    setConversations((current) => current.filter((item) => item.id !== id));
    try {
      await doctorAiChatApi.deleteConversation(id);
      historyCacheRef.current.delete(id);
      persistChatCache(conversations.filter((item) => item.id !== id));
      if (conversationId === id) {
        activeConversationRef.current = undefined;
        setConversationId(undefined); setMessages([]); setDraft(''); setFiles([]); setNextCursor(undefined); setHasMore(false);
      }
    } catch (cause) {
      setConversations((current) => {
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

  const visibleMessages = messages.filter((message) => message.role === 'user' || message.role === 'assistant');

  return <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ maxWidth: 1200, mx: 'auto', height: 'calc(100dvh - 150px)', minHeight: 480 }}>
    <Paper variant="outlined" sx={{ width: { xs: '100%', md: 280 }, maxHeight: { xs: 190, md: '100%' }, flexShrink: 0, display: 'flex', flexDirection: 'column' }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ p: 1.5 }}>
        <Typography fontWeight={700}>Lịch sử trò chuyện</Typography>
        <Tooltip title="Cuộc trò chuyện mới"><span><IconButton size="small" onClick={newConversation} disabled={pending || deletingConversationIds.length > 0} aria-label="Cuộc trò chuyện mới"><AddOutlinedIcon /></IconButton></span></Tooltip>
      </Stack>
      <List dense sx={{ overflowY: 'auto', pt: 0 }}>
        {conversations.map((conversation) => <ListItemButton key={conversation.id} selected={conversation.id === conversationId} onClick={() => void openConversation(conversation.id)} sx={{ pr: 6 }}>
          <ListItemText primary={conversation.title || 'Cuộc trò chuyện mới'} secondary={new Date(conversation.created_at).toLocaleDateString()} primaryTypographyProps={{ noWrap: true }} />
          <IconButton size="small" aria-label="Xóa cuộc trò chuyện" disabled={pending || deletingConversationIds.includes(conversation.id)} onClick={(event) => { event.stopPropagation(); void deleteConversation(conversation.id); }}>
            {deletingConversationIds.includes(conversation.id) ? <CircularProgress size={16} /> : <DeleteOutlineIcon fontSize="small" />}
          </IconButton>
        </ListItemButton>)}
        {!conversations.length && <Typography variant="body2" color="text.secondary" sx={{ px: 2, py: 1 }}>Chưa có lịch sử trò chuyện.</Typography>}
      </List>
    </Paper>

    <Stack spacing={2} sx={{ flex: 1, minWidth: 0, minHeight: 0 }}>
      <Stack direction="row" alignItems="center" spacing={1}><Box sx={{ flex: 1 }}><Typography variant="h4" fontWeight={700}>Trợ lý AI</Typography><Typography color="text.secondary" variant="body2">Hỏi đáp và tra cứu thông tin nội bộ; đính kèm tài liệu nếu cần phân tích nhanh.</Typography></Box></Stack>
      <Alert severity="info">Nội dung OCR chưa được xác minh. Hãy kiểm tra tài liệu gốc trước khi sử dụng.</Alert>
      <Paper ref={scrollRef} variant="outlined" onScroll={onMessagesScroll} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', p: 2 }}>
        <Stack spacing={2}>
          {(loadingOlder || loadingHistory) && <Stack direction="row" justifyContent="center" alignItems="center" spacing={1}><CircularProgress size={16} /><Typography variant="caption">Đang tải lịch sử...</Typography></Stack>}
          {!visibleMessages.length && !loadingHistory && <Typography color="text.secondary">Bạn có thể hỏi kiến thức chung, nhờ giải thích hoặc soạn thảo, hỏi thông tin nội bộ; đính kèm tài liệu nếu cần OCR và tóm tắt.</Typography>}
          {visibleMessages.map((message) => <Box key={message.id} sx={{ alignSelf: message.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '90%', p: 1.5, borderRadius: 2, bgcolor: message.role === 'user' ? 'primary.main' : 'grey.100', color: message.role === 'user' ? 'primary.contrastText' : 'text.primary' }}>
            <Typography variant="caption" fontWeight={700}>{message.role === 'user' ? 'Bạn' : 'Trợ lý AI'}</Typography>
            <Typography sx={{ whiteSpace: 'pre-wrap', mt: .5 }}>{message.content}</Typography>
            {message.role === 'assistant' && message.metadata?.llm_used === false && <Chip size="small" sx={{ mt: 1 }} label="Tra cứu trực tiếp · Không dùng LLM" />}
            {message.metadata?.attachments?.length ? <Stack direction="row" spacing={.5} sx={{ mt: 1, flexWrap: 'wrap' }}>{message.metadata.attachments.map((file) => <Chip key={file.id} size="small" label={file.filename} />)}</Stack> : null}
            {message.metadata?.sources?.length ? <Stack direction="row" spacing={.5} sx={{ mt: 1, flexWrap: 'wrap' }}>{message.metadata.sources.map((source) => <Chip key={source.document_id} size="small" variant="outlined" label={`Nguồn: ${source.filename}`} />)}</Stack> : null}
          </Box>)}
          {pending && <Stack direction="row" alignItems="center" spacing={1}><CircularProgress size={18} /><Typography variant="body2">Đang xử lý OCR/RAG...</Typography></Stack>}
        </Stack>
      </Paper>
      {error && <Alert severity="error">{error}</Alert>}
      {files.length > 0 && <Stack direction="row" spacing={.5} sx={{ flexWrap: 'wrap' }}>{files.map((file) => <Chip key={file.id} label={file.name} size="small" onDelete={() => setFiles((current) => current.filter((item) => item.id !== file.id))} />)}</Stack>}
      <Stack direction="row" alignItems="center" spacing={1}>
        <FormControlLabel control={<Switch checked={useLlm} onChange={(event) => setUseLlm(event.target.checked)} disabled={pending} />}
          label={useLlm ? 'Dùng LLM tổng hợp' : 'Chỉ tra tài liệu'} />
        <Typography variant="caption" color="text.secondary">
          {useLlm ? 'Câu tra cứu tài liệu đơn giản sẽ tự bỏ qua LLM.' : 'Trả trực tiếp đoạn trích và nguồn.'}
        </Typography>
      </Stack>
      <Box component="form" onSubmit={send} sx={{ display: 'flex', gap: 1, alignItems: 'flex-end' }}>
        <Button component="label" disabled={pending}>Đính kèm<input hidden type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.docx" onChange={(event) => { void attach(event.target.files); event.currentTarget.value = ''; }} /></Button>
        <TextField fullWidth multiline maxRows={4} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Nhập câu hỏi bất kỳ; đính kèm tài liệu nếu muốn OCR..." disabled={pending} inputProps={{ maxLength: 2000 }} />
        <Button type="submit" variant="contained" disabled={pending || deletingConversationIds.length > 0 || (!draft.trim() && !files.length)} aria-label="Gửi"><SendOutlinedIcon /></Button>
      </Box>
    </Stack>
  </Stack>;
}
