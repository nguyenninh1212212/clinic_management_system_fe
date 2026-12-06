import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, Checkbox, FormControl, FormControlLabel, IconButton, InputLabel, MenuItem, Pagination, Paper, Select, Stack, TextField, Typography } from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import CloudUploadOutlinedIcon from '@mui/icons-material/CloudUploadOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import { usePermission } from '@/hooks/usePermission';
import { UserRole, type PaginationMeta } from '@/types';
import { doctorAiChatApi, type KnowledgeBase, type KnowledgeDocument } from '@/api/endpoints/ai-chat.api';

export function KnowledgeBasePage() {
  const { currentUser } = usePermission();
  const isAdmin = currentUser?.role === UserRole.ADMIN;
  const canManage = isAdmin || (currentUser?.role === UserRole.STAFF && currentUser.staffCategory === 'DOCTOR');
  const [bases, setBases] = useState<KnowledgeBase[]>([]);
  const [selectedBaseId, setSelectedBaseId] = useState('');
  const [selectedBaseSnapshot, setSelectedBaseSnapshot] = useState<KnowledgeBase | null>(null);
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [selectedDocumentId, setSelectedDocumentId] = useState('');
  const [ocrText, setOcrText] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewType, setPreviewType] = useState('');
  const [baseName, setBaseName] = useState('');
  const [visibility, setVisibility] = useState(isAdmin ? 'HOSPITAL' : 'DOCTOR_INTERNAL');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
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
  const selectedDocument = useMemo(() => documents.find((doc) => doc.id === selectedDocumentId), [documents, selectedDocumentId]);
  const selectedDocumentStatus = selectedDocument?.status;
  const selectedBase = useMemo(() => bases.find((base) => base.id === selectedBaseId) ?? selectedBaseSnapshot ?? undefined, [bases, selectedBaseId, selectedBaseSnapshot]);

  const loadBases = useCallback(async (page = basePage, limit = basePageSize) => {
    setLoading(true); setError('');
    try {
      const result = await doctorAiChatApi.listKnowledgeBases(page, limit);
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
  }, [basePage, basePageSize]);

  const loadDocuments = useCallback(async (baseId: string) => {
    if (!baseId) { setDocuments([]); return; }
    try {
      const result = await doctorAiChatApi.listKnowledgeDocuments(baseId);
      setDocuments(result);
      setSelectedDocumentId((current) => current && result.some((item) => item.id === current) ? current : result[0]?.id ?? '');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không tải được tài liệu trong kho.'); }
  }, []);

  useEffect(() => { void loadBases(basePage, basePageSize); }, [loadBases, basePage, basePageSize]);
  useEffect(() => { setVisibility(isAdmin ? 'HOSPITAL' : 'DOCTOR_INTERNAL'); }, [isAdmin]);
  useEffect(() => { setSelectedDocumentId(''); setOcrText(''); void loadDocuments(selectedBaseId); }, [selectedBaseId, loadDocuments]);
  useEffect(() => {
    if (!selectedBaseId || !documents.some((doc) => ['PROCESSING', 'PENDING'].includes(doc.status))) return;
    const timer = window.setInterval(() => { void loadDocuments(selectedBaseId); }, 2500);
    return () => window.clearInterval(timer);
  }, [documents, selectedBaseId, loadDocuments]);

  useEffect(() => {
    let cancelled = false;
    let objectUrl = '';
    setPreviewUrl(''); setPreviewType(''); setOcrText('');
    if (!selectedDocumentId || selectedDocumentStatus !== 'READY') return;
    void doctorAiChatApi.getOcrResult(selectedDocumentId).then((result) => {
      if (!cancelled) setOcrText(result.text ?? '');
    }).catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : 'Không tải được nội dung OCR.'); });
    void doctorAiChatApi.getOriginal(selectedDocumentId).then((blob) => {
      objectUrl = URL.createObjectURL(blob);
      if (!cancelled) { setPreviewUrl(objectUrl); setPreviewType(blob.type); }
      else URL.revokeObjectURL(objectUrl);
    }).catch(() => { if (!cancelled) setPreviewType('unavailable'); });
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [selectedDocumentId, selectedDocumentStatus]);

  async function createBase() {
    if (!baseName.trim() || createLock.current) return;
    createLock.current = true; setCreatingBase(true); setError(''); setNotice('');
    try {
      const base = await doctorAiChatApi.createKnowledgeBase(baseName.trim(), visibility);
      setSelectedBaseSnapshot(base);
      setSelectedBaseId(base.id); setBaseName('');
      if (basePage !== 1) setBasePage(1);
      else void loadBases(1, basePageSize);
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

  async function uploadFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!selectedBaseId || !files.length) return;
    setUploading(true); setError(''); setNotice('');
    try {
      for (const file of files) {
        if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name}: dung lượng tối đa 20 MB.`);
        await doctorAiChatApi.uploadToKnowledgeBase(selectedBaseId, file);
      }
      await loadDocuments(selectedBaseId);
      setNotice('Đã tải tệp lên. OCR và lập chỉ mục RAG đang chạy nền; danh sách sẽ tự cập nhật.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không tải được tài liệu.'); }
    finally { setUploading(false); }
  }

  async function saveOcr() {
    if (!selectedDocument) return;
    setSaving(true); setError(''); setNotice('');
    try {
      await doctorAiChatApi.reviewOcr(selectedDocument.id, ocrText);
      setNotice('Đã lưu văn bản đã duyệt và cập nhật chỉ mục RAG.');
      await loadDocuments(selectedBaseId);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không lưu được nội dung OCR.'); }
    finally { setSaving(false); }
  }

  return <Stack spacing={2.5}>
    <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ sm: 'center' }} spacing={1}>
      <Box sx={{ flex: 1 }}><Typography variant="h4" fontWeight={700}>Kho tri thức</Typography><Typography color="text.secondary">Tải tài liệu, rà soát OCR và lập chỉ mục để trợ lý tra cứu.</Typography></Box>
      <IconButton onClick={() => { void loadBases(basePage, basePageSize); if (selectedBaseId) void loadDocuments(selectedBaseId); }} aria-label="Làm mới"><RefreshOutlinedIcon /></IconButton>
    </Stack>
    {error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}
    {notice && <Alert severity="success" onClose={() => setNotice('')}>{notice}</Alert>}
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(260px, 340px) minmax(0, 1fr)' }, gap: 2, alignItems: 'start' }}>
      <Stack spacing={2}>
        <Paper variant="outlined" sx={{ p: 2 }}><Stack spacing={1.5}>
          <Typography variant="h6">Kho tài liệu</Typography>
          <Typography variant="body2" color="text.secondary">Tích ở cột “Xem kho” để mở tài liệu; cột “Chọn xóa” dùng cho xóa hàng loạt.</Typography>
          <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={10}>
            <Typography variant="body2" color="text.secondary">{basePagination.total ? `${(basePage - 1) * basePageSize + 1}–${Math.min(basePage * basePageSize, basePagination.total)} / ${basePagination.total} kho` : 'Chưa có kho'}</Typography>
            {basePagination.totalPages > 1 && <Pagination size="small" count={basePagination.totalPages} page={basePage} onChange={(_event, page) => setBasePage(page)} color="primary" />}
            <Select size="small" value={basePageSize} onChange={(event) => { setBasePageSize(Number(event.target.value)); setBasePage(1); }} aria-label="Số kho mỗi trang" sx={{ minWidth: 76 }}>
              {[10, 20, 50].map((size) => <MenuItem key={size} value={size}>{size} / trang</MenuItem>)}
            </Select>
          </Stack>
          <Stack spacing={1} aria-label="Danh sách kho tri thức" aria-busy={loading}>
            {loading && <Box sx={{ py: 3, display: 'grid', placeItems: 'center' }}><CircularProgress size={22} /></Box>}
            {!loading && bases.map((base) => <Paper key={base.id} variant="outlined" sx={{ px: 1, py: 0.75, borderColor: selectedBaseId === base.id ? 'primary.main' : 'divider', bgcolor: selectedBaseId === base.id ? 'action.selected' : 'background.paper' }}>
              <Stack direction="row" alignItems="center" spacing={0.75}>
                <Checkbox size="small" checked={selectedBaseId === base.id}
                  onChange={(event) => { setSelectedBaseId(event.target.checked ? base.id : ''); setSelectedBaseSnapshot(event.target.checked ? base : null); }}
                  inputProps={{ 'aria-label': `Chọn kho ${base.name} để xem tài liệu` }} />
                <Box sx={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => { setSelectedBaseId(base.id); setSelectedBaseSnapshot(base); }}>
                  <Typography fontWeight={600} noWrap title={base.name}>{base.name}</Typography>
                  <Stack direction="row" spacing={0.75} alignItems="center"><Typography variant="caption" color="text.secondary">ID: {base.id.slice(0, 8)}</Typography><Chip size="small" variant="outlined" label={base.visibility} /></Stack>
                </Box>
                {base.can_manage
                  ? <Checkbox size="small" checked={selectedDeleteBaseIds.includes(base.id)} disabled={deletingBase || uploading || creatingBase}
                    onChange={(event) => setSelectedDeleteBaseIds((current) => event.target.checked ? [...new Set([...current, base.id])] : current.filter((id) => id !== base.id))}
                    inputProps={{ 'aria-label': `Chọn kho ${base.name} để xóa` }} />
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
        <Paper variant="outlined" sx={{ p: 2 }}><Stack spacing={1.5}>
          <Stack direction="row" alignItems="center"><Typography variant="h6" sx={{ flex: 1 }}>Tài liệu</Typography>
            <Button component="label" startIcon={uploading ? <CircularProgress size={16} /> : <CloudUploadOutlinedIcon />} disabled={!canManage || !selectedBaseId || uploading}>
              Tải tài liệu<input hidden type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.docx" onChange={(event) => void uploadFiles(event)} />
            </Button>
          </Stack>
          {!canManage && <Alert severity="info">Bạn có thể tra cứu các kho được cấp quyền; tải và duyệt tài liệu chỉ dành cho bác sĩ hoặc quản trị viên.</Alert>}
          {!documents.length && <Typography variant="body2" color="text.secondary">Kho chưa có tài liệu.</Typography>}
          {documents.map((doc) => <Paper key={doc.id} variant="outlined" onClick={() => setSelectedDocumentId(doc.id)} sx={{ p: 1.25, cursor: 'pointer', borderColor: selectedDocumentId === doc.id ? 'primary.main' : 'divider' }}>
            <Stack direction="row" spacing={1} alignItems="center"><Box sx={{ flex: 1, minWidth: 0 }}><Typography noWrap fontWeight={600}>{doc.filename}</Typography><Typography variant="caption" color="text.secondary">{doc.type || 'Tài liệu'} · {new Date(doc.created_at).toLocaleString('vi-VN')}</Typography></Box><Chip size="small" label={doc.status === 'READY' ? 'Đã OCR' : doc.status === 'FAILED' ? 'Lỗi' : 'Đang xử lý'} color={doc.status === 'READY' ? 'success' : doc.status === 'FAILED' ? 'error' : 'default'} /></Stack>
          </Paper>)}
        </Stack></Paper>
      </Stack>
      <Paper variant="outlined" sx={{ p: 2, minHeight: 440 }}>
        {!selectedDocument && <Stack alignItems="center" justifyContent="center" sx={{ minHeight: 400 }}><Typography color="text.secondary">Chọn tài liệu để xem bản gốc và kết quả OCR.</Typography></Stack>}
        {selectedDocument && <Stack spacing={2}>
          <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ sm: 'center' }} spacing={1}><Box sx={{ flex: 1 }}><Typography variant="h6">Đối chiếu OCR</Typography><Typography variant="body2" color="text.secondary">{selectedDocument.filename}</Typography></Box><Chip label={selectedDocument.status === 'READY' ? 'OCR hoàn tất' : selectedDocument.status === 'FAILED' ? 'OCR thất bại' : 'Đang OCR'} color={selectedDocument.status === 'READY' ? 'success' : selectedDocument.status === 'FAILED' ? 'error' : 'default'} /></Stack>
          {selectedDocument.status !== 'READY' && <Alert severity={selectedDocument.status === 'FAILED' ? 'error' : 'info'}>{selectedDocument.status === 'FAILED' ? 'Không xử lý được tài liệu. Hãy tải lên lại hoặc kiểm tra định dạng.' : 'Tài liệu đang được OCR và lập chỉ mục. Màn hình sẽ tự cập nhật.'}</Alert>}
          {selectedDocument.status === 'READY' && <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', xl: '1fr 1fr' }, gap: 2 }}>
            <Stack spacing={1}><Typography fontWeight={600}>Tài liệu gốc</Typography><Paper variant="outlined" sx={{ height: 520, overflow: 'hidden', display: 'grid', placeItems: 'center', bgcolor: 'grey.50' }}>
              {!previewUrl && previewType !== 'unavailable' && <CircularProgress size={24} />}
              {previewUrl && previewType.startsWith('image/') && <Box component="img" src={previewUrl} alt={selectedDocument.filename} sx={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />}
              {previewUrl && previewType === 'application/pdf' && <Box component="iframe" src={previewUrl} title={selectedDocument.filename} sx={{ width: '100%', height: '100%', border: 0 }} />}
              {previewUrl && !previewType.startsWith('image/') && previewType !== 'application/pdf' && <Button component="a" href={previewUrl} download={selectedDocument.filename}>Tải bản gốc để xem</Button>}
              {previewType === 'unavailable' && <Typography color="text.secondary">Không tải được bản gốc để xem.</Typography>}
            </Paper></Stack>
            <Stack spacing={1}><Typography fontWeight={600}>Văn bản OCR · cần kiểm tra</Typography><TextField multiline minRows={18} maxRows={24} value={ocrText} onChange={(event) => setOcrText(event.target.value)} disabled={!canManage} fullWidth inputProps={{ 'aria-label': 'Văn bản OCR có thể chỉnh sửa' }} />
              {canManage && <Button variant="contained" startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <SaveOutlinedIcon />} onClick={() => void saveOcr()} disabled={saving}>Lưu bản đã duyệt và cập nhật RAG</Button>}
            </Stack>
          </Box>}
        </Stack>}
      </Paper>
    </Box>
  </Stack>;
}
