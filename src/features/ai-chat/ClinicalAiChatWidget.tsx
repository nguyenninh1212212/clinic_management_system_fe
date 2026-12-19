import { useState, type FormEvent } from "react";
import { Alert, Box, Button, Chip, CircularProgress, Fab, IconButton, Paper, Stack, TextField, Tooltip, Typography } from "@mui/material";
import ChatOutlinedIcon from "@mui/icons-material/ChatOutlined";
import CloseIcon from '@mui/icons-material/Close';
import SendIcon from '@mui/icons-material/Send';
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import { doctorAiChatApi } from "@/api/endpoints/ai-chat.api";
import { useAppSocket } from "@/hooks/useSocket";

type Message = { role: "user" | "assistant"; text: string };
export function ClinicalAiChatWidget() {
  useAppSocket();
  const [open, setOpen] = useState(false), [minimized, setMinimized] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]), [draft, setDraft] = useState("");
  const [conversationId, setConversationId] = useState<string>(), [pending, setPending] = useState(false);
  const [error, setError] = useState(""), [attachments, setAttachments] = useState<{ id: string; name: string }[]>([]);
  async function attach(files: FileList | null) {
    if (!files?.length || pending) return;
    setPending(true); setError("");
    try { for (const file of Array.from(files)) { if (file.size > 15 * 1024 * 1024) throw new Error("Mỗi tệp tối đa 15 MB."); const uploaded = await doctorAiChatApi.upload(file); setAttachments((a) => [...a, { id: uploaded.id, name: file.name }]); } }
    catch (e) { setError(e instanceof Error ? e.message : "Tải tệp lên không thành công."); } finally { setPending(false); }
  }
  async function send(event: FormEvent) {
    event.preventDefault(); const text = draft.trim() || "Hãy OCR, tóm tắt và giải thích tài liệu đính kèm; nêu rõ phần chưa xác minh.";
    if (pending || (!draft.trim() && !attachments.length)) return;
    setDraft(""); setError(""); setMessages((m) => [...m, { role: "user", text }]); setPending(true);
    try { const result = await doctorAiChatApi.send(text, conversationId, attachments.map((a) => a.id)); setConversationId(result.conversation_id); setAttachments([]); setMessages((m) => [...m, { role: "assistant", text: result.message }]); }
    catch (e) { setError(e instanceof Error ? e.message : "Không gọi được OCR/RAG."); setDraft(text); setMessages((m) => m.slice(0, -1)); } finally { setPending(false); }
  }
  function reset() { if (pending) return; setConversationId(undefined); setMessages([]); setDraft(""); setError(""); setAttachments([]); }
  return <>
    {!open && <Fab color="primary" variant="extended" onClick={() => { setOpen(true); setMinimized(false); }} sx={{ position: "fixed", right: 24, bottom: 24, zIndex: 1300, gap: 1 }}><ChatOutlinedIcon /> OCR & RAG</Fab>}
    {open && <Paper role="dialog" aria-label="Trợ lý OCR và RAG" elevation={16} sx={{ position: "fixed", zIndex: 1300, right: { xs: 8, sm: 24 }, bottom: { xs: 8, sm: 24 }, width: { xs: "calc(100vw - 16px)", sm: 420 }, height: minimized ? 64 : "min(680px, calc(100dvh - 24px))", display: "flex", flexDirection: "column", overflow: "hidden", borderRadius: 3 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", p: 1.5, bgcolor: "primary.main", color: "primary.contrastText" }}><ChatOutlinedIcon /><Box sx={{ flex: 1 }}><Typography sx={{ fontWeight: 700 }}>OCR & RAG</Typography>{!minimized && <Typography variant="caption">OCR tài liệu và tra cứu kiến thức nội bộ</Typography>}</Box><Tooltip title="Cuộc trò chuyện mới"><span><IconButton color="inherit" disabled={pending} onClick={reset}><RestartAltIcon /></IconButton></span></Tooltip><IconButton color="inherit" onClick={() => setMinimized((v) => !v)} aria-label={minimized ? "Mở rộng" : "Thu nhỏ"}>{minimized ? <ChatOutlinedIcon /> : <span>−</span>}</IconButton><IconButton color="inherit" onClick={() => setOpen(false)} aria-label="Đóng"><CloseIcon /></IconButton></Stack>
      {!minimized && <><Stack role="log" aria-live="polite" spacing={1.5} sx={{ p: 2, flex: 1, minHeight: 0, overflowY: "auto" }}>{!messages.length && <Typography color="text.secondary">Bạn có thể hỏi nhiều chủ đề, trao đổi công việc, hỏi kiến thức nội bộ hoặc đính kèm tài liệu để OCR/tóm tắt. Kết quả OCR cần đối chiếu với bản gốc.</Typography>}{messages.map((m, i) => <Box key={i} sx={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "92%", p: 1.5, borderRadius: 2, bgcolor: m.role === "user" ? "primary.main" : "grey.100", color: m.role === "user" ? "primary.contrastText" : "text.primary" }}><Typography variant="caption" sx={{ fontWeight: 700 }}>{m.role === "user" ? "Bạn" : "OCR & RAG"}</Typography><Typography variant="body2" sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", mt: .5 }}>{m.text}</Typography></Box>)}{pending && <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}><CircularProgress size={16} /><Typography variant="caption">Đang xử lý OCR/RAG...</Typography></Stack>}</Stack>{error && <Alert severity="error" sx={{ mx: 2, mb: 1 }}>{error}</Alert>}<Box component="form" onSubmit={send} sx={{ p: 1.5, borderTop: 1, borderColor: "divider" }}>{attachments.length > 0 && <Stack direction="row" spacing={.5} sx={{ mb: 1, flexWrap: "wrap" }}>{attachments.map((a) => <Chip key={a.id} label={a.name} onDelete={() => setAttachments((xs) => xs.filter((x) => x.id !== a.id))} size="small" />)}</Stack>}<Stack direction="row" spacing={1} sx={{ alignItems: "flex-end" }}><Button component="label" size="small" disabled={pending}>Đính kèm<input hidden type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.docx" onChange={(e) => { void attach(e.target.files); e.currentTarget.value = ""; }} /></Button><TextField fullWidth multiline maxRows={4} size="small" label="Câu hỏi" placeholder="Nhập câu hỏi bất kỳ; đính kèm tài liệu nếu muốn OCR..." value={draft} disabled={pending} onChange={(e) => setDraft(e.target.value)} slotProps={{ htmlInput: { maxLength: 2000 } }} /><IconButton type="submit" color="primary" disabled={pending || (!draft.trim() && !attachments.length)} aria-label="Gửi"><SendIcon /></IconButton></Stack></Box></>}
    </Paper>}
  </>;
}
