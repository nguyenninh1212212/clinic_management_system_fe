import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Chip, CircularProgress, Checkbox, FormControl, FormControlLabel, IconButton, InputLabel, MenuItem, Pagination, Paper, Select, Stack, TextField, Typography } from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import CloudUploadOutlinedIcon from '@mui/icons-material/CloudUploadOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import { usePermission } from '@/hooks/usePermission';
import { UserRole, type PaginationMeta } from '@/types';
import { doctorAiChatApi, type KnowledgeBase, type KnowledgeDocument } from '@/api/endpoints/ai-chat.api';
import { queryKeys } from '@/api/queryKeys';

export function KnowledgeBasePage() {
  const queryClient = useQueryClient();
  const { currentUser } = usePermission();
  const queryUserId = currentUser?.id ?? 'anonymous';
  const isAdmin = currentUser?.role === UserRole.ADMIN || currentUser?.role === UserRole.SUPER_ADMIN;
  const isDoctor = currentUser?.role === UserRole.STAFF && currentUser.staffCategory === 'DOCTOR';
  const canManage = isAdmin || isDoctor || currentUser?.role === UserRole.STAFF || currentUser?.role === UserRole.MANAGER;
  const [bases, setBases] = useState<KnowledgeBase[]>([]);
  const [selectedBaseId, setSelectedBaseId] = useState('');
  const [selectedBaseSnapshot, setSelectedBaseSnapshot] = useState<KnowledgeBase | null>(null);
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [selectedDocumentId, setSelectedDocumentId] = useState('');
  const [ocrText, setOcrText] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewType, setPreviewType] = useState('');
  const [baseName, setBaseName] = useState('');
  const [visibility, setVisibility] = useState(isAdmin ? 'HOSPITAL' : isDoctor ? 'DOCTOR_INTERNAL' : 'STAFF_INTERNAL');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [deletingDocumentId, setDeletingDocumentId] = useState('');
  const [creatingBase, setCreatingBase] = useState(false);
  const [deletingBase, setDeletingBase] = useState(false);
  const [selectedDeleteBaseIds, setSelectedDeleteBaseIds] = useState<string[]>([]);
  const [basePage, setBasePage] = useState(1);
  const [basePageSize, setBasePageSize] = useState(10);
  const [basePagination, setBasePagination] = useState<PaginationMeta>({ page: 1, limit: 10, total: 0, totalPages: 0 });
  const createLock = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const previousQueryUserId = useRef(queryUserId);
  const selectedDocument = useMemo(() => documents.find((doc) => doc.id === selectedDocumentId), [documents, selectedDocumentId]);
  const selectedDocumentStatus = selectedDocument?.status;
  const selectedBase = useMemo(() => bases.find((base) => base.id === selectedBaseId) ?? selectedBaseSnapshot ?? undefined, [bases, selectedBaseId, selectedBaseSnapshot]);

  useEffect(() => {
    setVisibility(isAdmin ? 'HOSPITAL' : isDoctor ? 'DOCTOR_INTERNAL' : 'STAFF_INTERNAL');
  }, [isAdmin, isDoctor]);

  const basesQuery = useQuery({
    queryKey: queryKeys.aiChat.knowledgeBaseList(queryUserId, basePage, basePageSize),
    queryFn: () => doctorAiChatApi.listKnowledgeBases(basePage, basePageSize),
  });
  const documentsQuery = useQuery({
    queryKey: queryKeys.aiChat.documents(queryUserId, selectedBaseId),
    queryFn: () => doctorAiChatApi.listKnowledgeDocuments(selectedBaseId),
    enabled: Boolean(selectedBaseId),
    refetchInterval: (query) => query.state.data?.some((doc) => ['PROCESSING', 'PENDING'].includes(doc.status)) ? 2500 : false,
  });
  const ocrQuery = useQuery({
    queryKey: queryKeys.aiChat.ocrResult(queryUserId, selectedDocumentId),
    queryFn: () => doctorAiChatApi.getOcrResult(selectedDocumentId),
    enabled: Boolean(selectedDocumentId && selectedDocumentStatus === 'READY'),
  });
  const originalQuery = useQuery({
    queryKey: queryKeys.aiChat.documentContent(queryUserId, selectedDocumentId),
    queryFn: () => doctorAiChatApi.getOriginal(selectedDocumentId),
    enabled: Boolean(selectedDocumentId && selectedDocumentStatus === 'READY'),
  });

  const loadBases = useCallback(async (page = basePage, limit = basePageSize) => {
    setLoading(true); setError('');
    try {
      const result = await queryClient.fetchQuery({
        queryKey: queryKeys.aiChat.knowledgeBaseList(queryUserId, page, limit),
        queryFn: () => doctorAiChatApi.listKnowledgeBases(page, limit),
        staleTime: 0,
      });
      setBases(result.data);
      setBasePagination(result.pagination);
      setSelectedBaseId((current) => {
        const selected = result.data.find((item) => item.id === current);
        if (selected) setSelectedBaseSnapshot(selected);
        if (current) return current;
        const first = result.data[0];
        if (first) setSelectedBaseSnapshot(first);
        return first?.id ?? '';
      });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không tải được danh sách kho tri thức.'); }
    finally { setLoading(false); }
  }, [basePage, basePageSize, queryClient, queryUserId]);

  const loadDocuments = useCallback(async (baseId: string) => {
    if (!baseId) { setDocuments([]); return; }
    try {
      const result = await queryClient.fetchQuery({
        queryKey: queryKeys.aiChat.documents(queryUserId, baseId),
        queryFn: () => doctorAiChatApi.listKnowledgeDocuments(baseId),
        staleTime: 0,
      });
      setDocuments(result);
      setSelectedDocumentId((current) => current && result.some((item) => item.id === current) ? current : result[0]?.id ?? '');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không tải được tài liệu trong kho.'); }
  }, [queryClient, queryUserId]);

  useEffect(() => {
    if (previousQueryUserId.current === queryUserId) return;
    previousQueryUserId.current = queryUserId;
    setBases([]); setSelectedBaseId(''); setSelectedBaseSnapshot(null);
    setDocuments([]); setSelectedDocumentId(''); setOcrText('');
  }, [queryUserId]);

  useEffect(() => { setLoading(basesQuery.isFetching); }, [basesQuery.isFetching]);
  useEffect(() => {
    if (!basesQuery.data) return;
    setBases(basesQuery.data.data);
    setBasePagination(basesQuery.data.pagination);
    setSelectedBaseId((current) => {
      const selected = basesQuery.data.data.find((item) => item.id === current);
      if (selected) setSelectedBaseSnapshot(selected);
      if (current) return current;
      const first = basesQuery.data.data[0];
      if (first) setSelectedBaseSnapshot(first);
      return first?.id ?? '';
    });
    setLoading(false);
  }, [basesQuery.data]);
  useEffect(() => { if (basesQuery.isError) { setLoading(false); setError(basesQuery.error instanceof Error ? basesQuery.error.message : 'Không tải được danh sách kho tri thức.'); } }, [basesQuery.error, basesQuery.isError]);
  useEffect(() => { setSelectedDocumentId(''); setOcrText(''); void loadDocuments(selectedBaseId); }, [selectedBaseId, loadDocuments]);
  useEffect(() => {
    if (!documentsQuery.data) { if (!selectedBaseId) setDocuments([]); return; }
    setDocuments(documentsQuery.data);
    setSelectedDocumentId((current) => current && documentsQuery.data.some((item) => item.id === current) ? current : documentsQuery.data[0]?.id ?? '');
  }, [documentsQuery.data, selectedBaseId]);
  useEffect(() => { if (documentsQuery.isError) setError(documentsQuery.error instanceof Error ? documentsQuery.error.message : 'Không tải được tài liệu trong kho.'); }, [documentsQuery.error, documentsQuery.isError]);
  useEffect(() => {
    if (!ocrQuery.data) return;
    setOcrText(ocrQuery.data.text ?? '');
  }, [ocrQuery.data]);
  useEffect(() => {
    if (!originalQuery.data) { setPreviewUrl(''); setPreviewType(selectedDocumentId && selectedDocumentStatus === 'READY' ? '' : ''); return; }
    const objectUrl = URL.createObjectURL(originalQuery.data);
    setPreviewUrl(objectUrl);
    setPreviewType(originalQuery.data.type);
    return () => URL.revokeObjectURL(objectUrl);
  }, [originalQuery.data, selectedDocumentId, selectedDocumentStatus]);

  useEffect(() => {
    setPreviewUrl(''); setPreviewType(''); setOcrText('');
    if (ocrQuery.isError) setError(ocrQuery.error instanceof Error ? ocrQuery.error.message : 'Không tải được nội dung OCR.');
    if (originalQuery.isError) setPreviewType('unavailable');
  }, [selectedDocumentId, selectedDocumentStatus, ocrQuery.error, ocrQuery.isError, originalQuery.isError]);

  async function createBase() {
    if (!baseName.trim() || createLock.current) return;
    createLock.current = true; setCreatingBase(true); setError(''); setNotice('');
    try {
      const base = await doctorAiChatApi.createKnowledgeBase(baseName.trim(), visibility);
      setSelectedBaseSnapshot(base);
      setSelectedBaseId(base.id); setBaseName('');
      queryClient.setQueryData(queryKeys.aiChat.knowledgeBaseList(queryUserId, 1, basePageSize), (cached: { data: KnowledgeBase[]; pagination: PaginationMeta } | undefined) => cached
        ? { ...cached, data: [base, ...cached.data.filter((item) => item.id !== base.id)], pagination: { ...cached.pagination, total: cached.pagination.total + (cached.data.some((item) => item.id === base.id) ? 0 : 1) } }
        : cached);
      if (basePage !== 1) setBasePage(1);
      else void loadBases(1, basePageSize);
      void queryClient.invalidateQueries({ queryKey: queryKeys.aiChat.knowledgeBases(queryUserId) });
      setNotice(base.already_exists ? 'Kho cùng tên đã có; đã mở kho hiện có.' : 'Đã tạo kho tri thức.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không tạo được kho tri thức.'); }
    finally { createLock.current = false; setCreatingBase(false); }
  }

  async function deleteBase() {
    if (!selectedBase?.can_manage || deletingBase || uploading || creatingBase) return;
    const confirmed = window.confirm(`Xóa kho “${selectedBase.name}”? Tài liệu gốc vẫn được giữ trong hệ thống nhưng sẽ không còn thuộc kho RAG này.`);
    if (!confirmed) return;
    setDeletingBase(true); setError(''); setNotice('');
    try {
      await doctorAiChatApi.deleteKnowledgeBase(selectedBase.id);
      queryClient.setQueriesData({ queryKey: queryKeys.aiChat.knowledgeBases(queryUserId) }, (cached: { data: KnowledgeBase[]; pagination: PaginationMeta } | undefined) => cached
        ? { ...cached, data: cached.data.filter((item) => item.id !== selectedBase.id), pagination: { ...cached.pagination, total: Math.max(0, cached.pagination.total - 1) } }
        : cached);
      queryClient.removeQueries({ queryKey: queryKeys.aiChat.documents(queryUserId, selectedBase.id) });
      setSelectedBaseId(''); setSelectedBaseSnapshot(null);
      setSelectedDeleteBaseIds((current) => current.filter((id) => id !== selectedBase.id));
      const remainingPages = Math.max(1, Math.ceil((basePagination.total - 1) / basePageSize));
      if (basePage > remainingPages) setBasePage(remainingPages);
      else void loadBases(basePage, basePageSize);
      setNotice('Đã xóa kho tri thức. Tài liệu gốc vẫn được giữ lại.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không xóa được kho tri thức.'); }
    finally { setDeletingBase(false); }
  }

  async function deleteSelectedBases() {
    const idsToDelete = [...new Set(selectedDeleteBaseIds)];
    if (!idsToDelete.length || deletingBase || uploading || creatingBase) return;
    const confirmed = window.confirm(`Xóa ${idsToDelete.length} kho đã chọn? Tài liệu gốc vẫn được giữ nhưng sẽ không còn thuộc các kho RAG này.`);
    if (!confirmed) return;
    setDeletingBase(true); setError(''); setNotice('');
    const deletedIds: string[] = [];
    try {
      try {
        const ids = await doctorAiChatApi.deleteKnowledgeBases(idsToDelete);
        deletedIds.push(...ids);
      } catch {
        setError('Không xóa được các kho đã chọn.');
      }
      if (deletedIds.length) {
        setSelectedBaseId((current) => deletedIds.includes(current) ? '' : current);
        if (deletedIds.includes(selectedBaseId)) setSelectedBaseSnapshot(null);
        setSelectedDeleteBaseIds((current) => current.filter((id) => !deletedIds.includes(id)));
        const remainingPages = Math.max(1, Math.ceil((basePagination.total - deletedIds.length) / basePageSize));
        if (basePage > remainingPages) setBasePage(remainingPages);
        else void loadBases(basePage, basePageSize);
      }
      if (deletedIds.length) setNotice(`Đã xóa ${deletedIds.length} kho. Tài liệu gốc vẫn được giữ lại.`);
    } finally { setDeletingBase(false); }
  }

  async function uploadFiles(files: File[]) {
    if (!selectedBaseId || !files.length) return;
    setUploading(true); setError(''); setNotice('');
    try {
      for (const file of files) {
        if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name}: dung lượng tối đa 20 MB.`);
        const uploaded = await doctorAiChatApi.uploadToKnowledgeBase(selectedBaseId, file);
        queryClient.setQueryData(queryKeys.aiChat.documents(queryUserId, selectedBaseId), (cached: KnowledgeDocument[] | undefined) => [
          { id: uploaded.id, filename: file.name, status: uploaded.status, created_at: new Date().toISOString() },
          ...(cached ?? []).filter((document) => document.id !== uploaded.id),
        ]);
      }
      await loadDocuments(selectedBaseId);
      setNotice('Đã tải tệp lên. OCR và lập chỉ mục RAG đang chạy nền; danh sách sẽ tự cập nhật.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không tải được tài liệu.'); }
    finally { setUploading(false); }
  }

  async function handleFileSelection(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    await uploadFiles(files);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (canManage && selectedBaseId && !uploading) setDraggingFiles(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDraggingFiles(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDraggingFiles(false);
    if (!canManage || !selectedBaseId || uploading) return;
    const files = Array.from(event.dataTransfer.files);
    if (files.length) void uploadFiles(files);
  }

  async function deleteDocument(document: KnowledgeDocument) {
    if (!selectedBase?.can_manage || deletingDocumentId || uploading) return;
    if (!window.confirm(`Xóa tài liệu “${document.filename}” khỏi kho tri thức và xóa tệp gốc trên T3 Storage?`)) return;
    setDeletingDocumentId(document.id); setError(''); setNotice('');
    try {
      await doctorAiChatApi.deleteKnowledgeDocument(selectedBase.id, document.id);
      queryClient.setQueriesData({ queryKey: queryKeys.aiChat.documents(queryUserId, selectedBase.id) }, (cached: KnowledgeDocument[] | undefined) => cached?.filter((item) => item.id !== document.id));
      queryClient.removeQueries({ queryKey: queryKeys.aiChat.ocrResult(queryUserId, document.id) });
      queryClient.removeQueries({ queryKey: queryKeys.aiChat.documentContent(queryUserId, document.id) });
      setDocuments((current) => current.filter((item) => item.id !== document.id));
      if (selectedDocumentId === document.id) setSelectedDocumentId('');
      setNotice('Đã xóa tài liệu và tệp gốc khỏi kho lưu trữ.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không xóa được tài liệu.');
    } finally { setDeletingDocumentId(''); }
  }

  async function saveOcr() {
    if (!selectedDocument) return;
    setSaving(true); setError(''); setNotice('');
    try {
      await doctorAiChatApi.reviewOcr(selectedDocument.id, ocrText);
      queryClient.setQueryData(queryKeys.aiChat.ocrResult(queryUserId, selectedDocument.id), (cached: { text: string; fields: Record<string, unknown>; confidence: number; document_type: string; verified: boolean; review_required: boolean } | undefined) => cached
        ? { ...cached, text: ocrText, verified: true, review_required: false }
        : cached);
      setNotice('Đã lưu văn bản đã duyệt và cập nhật chỉ mục RAG.');
      await loadDocuments(selectedBaseId);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không lưu được nội dung OCR.'); }
    finally { setSaving(false); }
  }

  return <Stack spacing={2.5}>
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
      <Box sx={{ flex: 1 }}><Typography variant="h4" sx={{ fontWeight: 700 }}>Kho tri thức</Typography><Typography color="text.secondary">Tải tài liệu, rà soát OCR và lập chỉ mục để trợ lý tra cứu.</Typography></Box>
      <IconButton onClick={() => { void loadBases(basePage, basePageSize); if (selectedBaseId) void loadDocuments(selectedBaseId); }} aria-label="Làm mới"><RefreshOutlinedIcon /></IconButton>
    </Stack>
    {error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}
    {notice && <Alert severity="success" onClose={() => setNotice('')}>{notice}</Alert>}
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(260px, 340px) minmax(0, 1fr)' }, gap: 2, alignItems: 'start' }}>
      <Stack spacing={2}>
        <Paper variant="outlined" sx={{ p: 2 }}><Stack spacing={1.5}>
          <Typography variant="h6">Kho tài liệu</Typography>
          <Typography variant="body2" color="text.secondary">Tích ở cột “Xem kho” để mở tài liệu; cột “Chọn xóa” dùng cho xóa hàng loạt.</Typography>
          <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
            <Typography variant="body2" color="text.secondary">{basePagination.total ? `${(basePage - 1) * basePageSize + 1}–${Math.min(basePage * basePageSize, basePagination.total)} / ${basePagination.total} kho` : 'Chưa có kho'}</Typography>
            {basePagination.totalPages > 1 && <Pagination size="small" count={basePagination.totalPages} page={basePage} onChange={(_event, page) => setBasePage(page)} color="primary" />}
            <Select size="small" value={basePageSize} onChange={(event) => { setBasePageSize(Number(event.target.value)); setBasePage(1); }} aria-label="Số kho mỗi trang" sx={{ minWidth: 76 }}>
              {[10, 20, 50].map((size) => <MenuItem key={size} value={size}>{size} / trang</MenuItem>)}
            </Select>
          </Stack>
          <Stack spacing={1} aria-label="Danh sách kho tri thức" aria-busy={loading}>
            {loading && <Box sx={{ py: 3, display: 'grid', placeItems: 'center' }}><CircularProgress size={22} /></Box>}
            {!loading && bases.map((base) => <Paper key={base.id} variant="outlined" sx={{ px: 1, py: 0.75, borderColor: selectedBaseId === base.id ? 'primary.main' : 'divider', bgcolor: selectedBaseId === base.id ? 'action.selected' : 'background.paper' }}>
              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                <Checkbox size="small" checked={selectedBaseId === base.id}
                  onChange={(event) => { setSelectedBaseId(event.target.checked ? base.id : ''); setSelectedBaseSnapshot(event.target.checked ? base : null); }}
                  slotProps={{ input: { 'aria-label': `Chọn kho ${base.name} để xem tài liệu` } }} />
                <Box sx={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => { setSelectedBaseId(base.id); setSelectedBaseSnapshot(base); }}>
                  <Typography sx={{ fontWeight: 600 }} noWrap title={base.name}>{base.name}</Typography>
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}><Typography variant="caption" color="text.secondary">ID: {base.id.slice(0, 8)}</Typography><Chip size="small" variant="outlined" label={base.visibility} /></Stack>
                </Box>
                {base.can_manage
                  ? <Checkbox size="small" checked={selectedDeleteBaseIds.includes(base.id)} disabled={deletingBase || uploading || creatingBase}
                    onChange={(event) => setSelectedDeleteBaseIds((current) => event.target.checked ? [...new Set([...current, base.id])] : current.filter((id) => id !== base.id))}
                    slotProps={{ input: { 'aria-label': `Chọn kho ${base.name} để xóa` } }} />
                  : <Typography variant="caption" color="text.disabled" sx={{ px: 1 }}>Chỉ xem</Typography>}
              </Stack>
            </Paper>)}
            {!loading && !bases.length && <Typography variant="body2" color="text.secondary" sx={{ py: 2, textAlign: 'center' }}>Chưa có kho tri thức được cấp quyền.</Typography>}
          </Stack>
          {bases.some((base) => base.can_manage) && <Button color="error" startIcon={deletingBase ? <CircularProgress size={16} /> : <DeleteOutlineIcon />}
            onClick={() => void deleteSelectedBases()} disabled={!selectedDeleteBaseIds.length || deletingBase || uploading || creatingBase}>
            Xóa {selectedDeleteBaseIds.length || ''} kho đã tích
          </Button>}
          {canManage && <><TextField size="small" label="Tên kho mới" value={baseName} onChange={(event) => setBaseName(event.target.value)} />
            {isAdmin && <FormControl size="small"><InputLabel>Phạm vi</InputLabel><Select label="Phạm vi" value={visibility} onChange={(event) => setVisibility(String(event.target.value))}><MenuItem value="HOSPITAL">Toàn bệnh viện</MenuItem><MenuItem value="DOCTOR_INTERNAL">Riêng bác sĩ tạo</MenuItem><MenuItem value="PUBLIC">Công khai</MenuItem><MenuItem value="APPROVED">Đã duyệt</MenuItem></Select></FormControl>}
            <Button startIcon={<AddOutlinedIcon />} variant="outlined" onClick={() => void createBase()} disabled={!baseName.trim() || creatingBase || deletingBase}>{creatingBase ? <CircularProgress size={18} /> : null}{creatingBase ? 'Đang tạo...' : 'Tạo kho'}</Button></>}
        </Stack></Paper>
        <Paper variant="outlined" onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}
          sx={{ p: 2, borderColor: draggingFiles ? 'primary.main' : undefined, bgcolor: draggingFiles ? 'action.hover' : undefined, transition: 'background-color 120ms ease, border-color 120ms ease' }}><Stack spacing={1.5}>
            {!canManage && <Alert severity="info">Bạn có thể tra cứu các kho được cấp quyền; tải và duyệt tài liệu chỉ dành cho bác sĩ hoặc quản trị viên.</Alert>}
            {canManage && <Box role="button" tabIndex={selectedBaseId && !uploading ? 0 : -1}
              aria-label="Kéo thả tài liệu hoặc chọn tài liệu để tải lên kho tri thức"
              onKeyDown={(event) => {
                if ((event.key === 'Enter' || event.key === ' ') && selectedBaseId && !uploading) {
                  event.preventDefault();
                  document.getElementById('knowledge-base-file-input')?.click();
                }
              }}
              onClick={() => { if (selectedBaseId && !uploading) document.getElementById('knowledge-base-file-input')?.click(); }}
              sx={{ border: '1px dashed', borderColor: draggingFiles ? 'primary.main' : 'divider', borderRadius: 2, p: 2.5, textAlign: 'center', cursor: selectedBaseId && !uploading ? 'pointer' : 'not-allowed', bgcolor: draggingFiles ? 'action.selected' : 'background.default', '&:hover': selectedBaseId && !uploading ? { borderColor: 'primary.main', bgcolor: 'action.hover' } : undefined }}>
              {uploading ? <Stack spacing={1} sx={{ alignItems: 'center' }}><CircularProgress size={22} /><Typography variant="body2">Đang tải tài liệu lên kho…</Typography></Stack>
                : <Stack spacing={0.75} sx={{ alignItems: 'center' }}><CloudUploadOutlinedIcon color={selectedBaseId ? 'primary' : 'disabled'} /><Typography variant="body2" sx={{ fontWeight: 600 }}>{selectedBaseId ? 'Thả tài liệu vào đây hoặc bấm để chọn tệp' : 'Chọn một kho tri thức trước khi tải tài liệu'}</Typography><Typography variant="caption" color="text.secondary">Hỗ trợ PDF, PNG, JPG, JPEG, DOCX · tối đa 20 MB mỗi tệp · có thể chọn nhiều tệp</Typography></Stack>}
              <input id="knowledge-base-file-input" hidden type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.docx" disabled={!selectedBaseId || uploading} onChange={(event) => void handleFileSelection(event)} />
            </Box>}
            {!documents.length && <Typography variant="body2" color="text.secondary">Kho chưa có tài liệu.</Typography>}
            {documents.map((doc) => <Paper key={doc.id} variant="outlined" onClick={() => setSelectedDocumentId(doc.id)} sx={{ p: 1.25, cursor: 'pointer', borderColor: selectedDocumentId === doc.id ? 'primary.main' : 'divider' }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}><Box sx={{ flex: 1, minWidth: 0 }}><Typography noWrap sx={{ fontWeight: 600 }}>{doc.filename}</Typography><Typography variant="caption" color="text.secondary">{doc.type || 'Tài liệu'} · {new Date(doc.created_at).toLocaleString('vi-VN')}</Typography></Box><Chip size="small" label={doc.status === 'READY' ? 'Đã OCR' : doc.status === 'FAILED' ? 'Lỗi' : 'Đang xử lý'} color={doc.status === 'READY' ? 'success' : doc.status === 'FAILED' ? 'error' : 'default'} />{selectedBase?.can_manage && <IconButton size="small" color="error" aria-label={`Xóa tài liệu ${doc.filename}`} disabled={Boolean(deletingDocumentId) || uploading || doc.status === 'PROCESSING'} onClick={(event) => { event.stopPropagation(); void deleteDocument(doc); }}>{deletingDocumentId === doc.id ? <CircularProgress size={18} /> : <DeleteOutlineIcon fontSize="small" />}</IconButton>}</Stack>
            </Paper>)}
          </Stack></Paper>
      </Stack>
      <Paper variant="outlined" sx={{ p: 2, minHeight: 440 }}>
        {!selectedDocument && <Stack sx={{ minHeight: 400, alignItems: 'center', justifyContent: 'center' }}><Typography color="text.secondary">Chọn tài liệu để xem bản gốc và kết quả OCR.</Typography></Stack>}
        {selectedDocument && <Stack spacing={2}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}><Box sx={{ flex: 1 }}><Typography variant="h6">Đối chiếu OCR</Typography><Typography variant="body2" color="text.secondary">{selectedDocument.filename}</Typography></Box><Chip label={selectedDocument.status === 'READY' ? 'OCR hoàn tất' : selectedDocument.status === 'FAILED' ? 'OCR thất bại' : 'Đang OCR'} color={selectedDocument.status === 'READY' ? 'success' : selectedDocument.status === 'FAILED' ? 'error' : 'default'} /></Stack>
          {selectedDocument.status !== 'READY' && <Alert severity={selectedDocument.status === 'FAILED' ? 'error' : 'info'}>{selectedDocument.status === 'FAILED' ? 'Không xử lý được tài liệu. Hãy tải lên lại hoặc kiểm tra định dạng.' : 'Tài liệu đang được OCR và lập chỉ mục. Màn hình sẽ tự cập nhật.'}</Alert>}
          {selectedDocument.status === 'READY' && <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', xl: '1fr 1fr' }, gap: 2 }}>
            <Stack spacing={1}><Typography sx={{ fontWeight: 600 }}>Tài liệu gốc</Typography><Paper variant="outlined" sx={{ height: 520, overflow: 'hidden', display: 'grid', placeItems: 'center', bgcolor: 'grey.50' }}>
              {!previewUrl && previewType !== 'unavailable' && <CircularProgress size={24} />}
              {previewUrl && previewType.startsWith('image/') && <Box component="img" src={previewUrl} alt={selectedDocument.filename} sx={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />}
              {previewUrl && previewType === 'application/pdf' && <Box component="iframe" src={previewUrl} title={selectedDocument.filename} sx={{ width: '100%', height: '100%', border: 0 }} />}
              {previewUrl && !previewType.startsWith('image/') && previewType !== 'application/pdf' && <Button component="a" href={previewUrl} download={selectedDocument.filename}>Tải bản gốc để xem</Button>}
              {previewType === 'unavailable' && <Typography color="text.secondary">Không tải được bản gốc để xem.</Typography>}
            </Paper></Stack>
            <Stack spacing={1}><Typography sx={{ fontWeight: 600 }}>Văn bản OCR · cần kiểm tra</Typography><TextField multiline minRows={18} maxRows={24} value={ocrText} onChange={(event) => setOcrText(event.target.value)} disabled={!canManage} fullWidth slotProps={{ htmlInput: { 'aria-label': 'Văn bản OCR có thể chỉnh sửa' } }} />
              {canManage && <Button variant="contained" startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <SaveOutlinedIcon />} onClick={() => void saveOcr()} disabled={saving}>Lưu bản đã duyệt và cập nhật RAG</Button>}
            </Stack>
          </Box>}
        </Stack>}
      </Paper>
    </Box>
  </Stack>;
}
