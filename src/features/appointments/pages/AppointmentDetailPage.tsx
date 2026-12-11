// src/features/appointments/pages/AppointmentDetailPage.tsx
import { PageHeader } from "@/components/common/PageHeader";
import { StatusChip } from "@/components/common/StatusChip";
import { useUpsertTriage } from "@/features/triage/hooks/useTriageList";
import { AppointmentStatus, TriageLevel } from "@/types";
import { Add, ArrowForward, DescriptionOutlined } from "@mui/icons-material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import AssignmentIcon from "@mui/icons-material/Assignment";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import HealingIcon from "@mui/icons-material/Healing";
import SmartToyOutlinedIcon from "@mui/icons-material/SmartToyOutlined";
import MicNoneOutlinedIcon from "@mui/icons-material/MicNoneOutlined";
import AttachFileOutlinedIcon from "@mui/icons-material/AttachFileOutlined";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import dayjs from "dayjs";
import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  STATUS_LABELS,
  VALID_NEXT_STATUSES,
} from "../components/AppointmentStatusDialog";
import {
  useAppointment,
  useUpdateAppointmentStatus,
} from "../hooks/useAppointments";
import { examinationsApi } from "@/api/endpoints/examinations.api";
import { doctorAiChatApi, type ClinicalAnalysisResult } from "@/api/endpoints/ai-chat.api";
import { convertToWav } from "@/features/ai-chat/audio-utils";

const pharmacyStatusLabel: Record<string, string> = {
  PROCESSING: "Nhà thuốc đang xử lý",
};

export const AppointmentDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  if (!id) return;

  const { data: appointment, isLoading, isError } = useAppointment(id);
  const statusMutation = useUpdateAppointmentStatus();
  const triageMutation = useUpsertTriage(id || "");
  const [triageDialogOpen, setTriageDialogOpen] = useState(false);
  const [triageLevel, setTriageLevel] = useState<TriageLevel>(
    TriageLevel.LEVEL_3,
  );
  const [bloodPressure, setBloodPressure] = useState("120/80");
  const [heartRate, setHeartRate] = useState<number | "">(75);
  const [temperature, setTemperature] = useState<number | "">(36.8);
  const [spo2, setSpo2] = useState<number | "">(98);
  const [weight, setWeight] = useState<number | "">(60);
  const [height, setHeight] = useState<number | "">(165);
  const [chiefComplaint, setChiefComplaint] = useState("");
  const [triageNotes, setTriageNotes] = useState("");
  const [aiSupportBusy, setAiSupportBusy] = useState(false);
  const [aiSupportError, setAiSupportError] = useState("");
  const [aiSupportDraft, setAiSupportDraft] = useState<Record<string, string | string[]> | null>(null);
  const [clinicalAnalysis, setClinicalAnalysis] = useState<ClinicalAnalysisResult | null>(null);
  const [clinicalAnalysisBusy, setClinicalAnalysisBusy] = useState(false);
  const [clinicalAnalysisError, setClinicalAnalysisError] = useState("");
  const [scribeRecording, setScribeRecording] = useState(false);
  const [scribeAudioFile, setScribeAudioFile] = useState<File | null>(null);
  const [scribeTranscript, setScribeTranscript] = useState("");
  const [externalHistoryText, setExternalHistoryText] = useState("");
  const [historyUploadBusy, setHistoryUploadBusy] = useState(false);
  const scribeRecorderRef = useRef<MediaRecorder | null>(null);
  const scribeStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => () => {
    const recorder = scribeRecorderRef.current;
    if (recorder?.state === "recording") {
      recorder.onstop = null;
      recorder.stop();
    }
    scribeStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  if (isLoading) {
    return (
      <div className="py-20 flex justify-center">
        <CircularProgress />
      </div>
    );
  }

  if (isError || !appointment) {
    return (
      <div className="py-12 text-center space-y-4">
        <Typography variant="h6" className="text-slate-800">
          Không tìm thấy thông tin lịch hẹn
        </Typography>
        <Button variant="outlined" onClick={() => navigate("/appointments")}>
          Quay lại danh sách
        </Button>
      </div>
    );
  }

  const validNextStatuses = VALID_NEXT_STATUSES[appointment.status] || [];
  const canEdit = ![
    AppointmentStatus.COMPLETED,
    AppointmentStatus.CANCELLED,
  ].includes(appointment.status);

  const handleAdvanceStatus = async (nextStatus: AppointmentStatus) => {
    try {
      await statusMutation.mutateAsync({
        id: appointment.id,
        status: nextStatus,
      });
    } catch {
      // Handled by interceptor
    }
  };

  const openTriageForm = () => {
    const existing = appointment.triageResult;
    if (existing) {
      setTriageLevel(existing.triageLevel);
      setBloodPressure(existing.bloodPressure || "120/80");
      setHeartRate(existing.heartRate || "");
      setTemperature(existing.temperature || "");
      setSpo2(existing.spo2 || "");
      setWeight(existing.weight || "");
      setHeight(existing.height || "");
      setChiefComplaint(existing.chiefComplaint || "");
      setTriageNotes(existing.notes || "");
    } else {
      setChiefComplaint(appointment.notes || "");
    }
    setTriageDialogOpen(true);
  };

  const handleSaveTriage = async () => {
    await triageMutation.mutateAsync({
      dto: {
        appointmentId: appointment.id,
        triageLevel,
        bloodPressure: bloodPressure || undefined,
        heartRate: heartRate !== "" ? Number(heartRate) : undefined,
        temperature: temperature !== "" ? Number(temperature) : undefined,
        spo2: spo2 !== "" ? Number(spo2) : undefined,
        weight: weight !== "" ? Number(weight) : undefined,
        height: height !== "" ? Number(height) : undefined,
        chiefComplaint: chiefComplaint || undefined,
        notes: triageNotes || undefined,
      },
    });
    setTriageDialogOpen(false);
  };

  const requestAiClinicalSupport = async (recordingFile: File | null = scribeAudioFile) => {
    setAiSupportBusy(true);
    setAiSupportError("");
    setAiSupportDraft(null);
    try {
      let transcript = scribeTranscript;
      if (recordingFile && !transcript) {
        const recognized = await doctorAiChatApi.transcribeAudio(recordingFile);
        transcript = recognized.text.trim();
        setScribeTranscript(transcript);
        if (!transcript) throw new Error("AI chưa nhận diện được lời thoại trong bản ghi.");
      }
      const visitLines = [
        `Bệnh nhân: ${appointment.patient?.fullName || "Không rõ"}`,
        `Lý do khám: ${appointment.triageResult?.chiefComplaint || appointment.notes || "Chưa ghi nhận"}`,
        transcript ? `LỜI THOẠI ĐÃ NHẬN DIỆN:\n${transcript}` : "",
        appointment.triageResult?.bloodPressure ? `Huyết áp: ${appointment.triageResult.bloodPressure}` : "",
        appointment.triageResult?.heartRate ? `Mạch: ${appointment.triageResult.heartRate} lần/phút` : "",
        appointment.triageResult?.temperature ? `Nhiệt độ: ${appointment.triageResult.temperature}°C` : "",
        appointment.triageResult?.spo2 ? `SpO₂: ${appointment.triageResult.spo2}%` : "",
        appointment.examination?.diagnosis ? `Chẩn đoán hiện có: ${appointment.examination.diagnosis}` : "",
        appointment.examination?.clinicalNotes ? `Ghi chú khám hiện có: ${appointment.examination.clinicalNotes}` : "",
      ].filter(Boolean).join("\n");

      const historyPage = await examinationsApi.findAll({ patientId: appointment.patientId, limit: 30, page: 1 });
      const priorHistory = historyPage.data
        .filter((exam) => exam.appointmentId !== appointment.id && (exam.diagnosis || exam.clinicalNotes))
        .slice(0, 15)
        .map((exam) => `- ${exam.examinedAt ? dayjs(exam.examinedAt).format("DD/MM/YYYY") : "Không rõ ngày"}: ${exam.diagnosis || "Chưa ghi chẩn đoán"}${exam.icd10Code ? ` (${exam.icd10Code})` : ""}${exam.clinicalNotes ? `; ghi chú: ${exam.clinicalNotes}` : ""}`)
        .join("\n");
      const history = [
        (priorHistory || "Hệ thống chưa ghi nhận phiếu khám trước đó cho bệnh nhân này.").slice(0, 6000),
        externalHistoryText ? `HỒ SƠ / KẾT QUẢ TỪ TUYẾN TRƯỚC (OCR CHƯA XÁC MINH):\n${externalHistoryText.slice(0, 6000)}` : "",
      ].filter(Boolean).join("\n\n");
      const response = await doctorAiChatApi.draftEmr(visitLines.slice(0, 12000), history.slice(0, 12000));
      setAiSupportDraft(response.draft);
    } catch (error) {
      setAiSupportError(error instanceof Error ? error.message : "Không tạo được gợi ý lâm sàng.");
    } finally {
      setAiSupportBusy(false);
    }
  };

  const requestClinicalAnalysis = async () => {
    setClinicalAnalysisBusy(true);
    setClinicalAnalysisError("");
    setClinicalAnalysis(null);
    try {
      const question = "Tóm tắt dữ kiện hồ sơ đã xác minh, ghi chú chưa xác minh và kiến thức y khoa liên quan. Nêu nhận định thận trọng có trích dẫn nguồn; không chẩn đoán hoặc kê đơn.";
      setClinicalAnalysis(await doctorAiChatApi.analyzeClinicalContext(appointment.patientId, question));
    } catch (error) {
      setClinicalAnalysisError(error instanceof Error ? error.message : "Không thể phân tích hồ sơ lâm sàng.");
    } finally {
      setClinicalAnalysisBusy(false);
    }
  };

  const startScribeRecording = async () => {
    setAiSupportError("");
    setScribeAudioFile(null);
    setScribeTranscript("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      scribeStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      scribeRecorderRef.current = recorder;
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        void (async () => {
          try {
            const wav = await convertToWav(new Blob(chunks, { type: recorder.mimeType }));
            setScribeAudioFile(wav);
          } catch {
            setAiSupportError("Không chuyển được bản ghi thành WAV. Hãy thử ghi lại.");
          } finally {
            stream.getTracks().forEach((track) => track.stop());
            scribeStreamRef.current = null;
            setScribeRecording(false);
          }
        })();
      };
      recorder.start();
      setScribeRecording(true);
    } catch {
      setAiSupportError("Không mở được micro. Hãy cấp quyền micro và dùng HTTPS hoặc localhost.");
    }
  };

  const stopScribeRecording = () => {
    if (scribeRecorderRef.current?.state === "recording") scribeRecorderRef.current.stop();
  };

  const addExternalHistoryDocuments = async (files: FileList | null) => {
    if (!files?.length || historyUploadBusy) return;
    setHistoryUploadBusy(true);
    setAiSupportError("");
    try {
      const extracted: string[] = [];
      for (const file of Array.from(files)) {
        if (file.size > 15 * 1024 * 1024) throw new Error(`${file.name}: tệp vượt quá giới hạn 15 MB.`);
        const uploaded = await doctorAiChatApi.upload(file);
        const deadline = Date.now() + 90000;
        let ready = false;
        while (Date.now() < deadline) {
          const status = await doctorAiChatApi.processingStatus(uploaded.id);
          if (status.status === "READY") { ready = true; break; }
          if (status.status === "FAILED") throw new Error(`OCR thất bại với tệp ${file.name}.`);
          await new Promise((resolve) => window.setTimeout(resolve, 1500));
        }
        if (!ready) throw new Error(`OCR đang xử lý quá lâu với tệp ${file.name}.`);
        const result = await doctorAiChatApi.getOcrResult(uploaded.id);
        if (!result.text?.trim()) throw new Error(`Không trích xuất được văn bản từ ${file.name}.`);
        extracted.push(`[${file.name} — OCR chưa xác minh]\n${result.text.trim()}`);
      }
      setExternalHistoryText((current) => [current, ...extracted].filter(Boolean).join("\n\n"));
    } catch (error) {
      setAiSupportError(error instanceof Error ? error.message : "Không xử lý được hồ sơ tải lên.");
    } finally {
      setHistoryUploadBusy(false);
    }
  };

  const aiDraftText = (key: string) => {
    const value = aiSupportDraft?.[key];
    return Array.isArray(value) ? value.join("\n") : typeof value === "string" ? value : "";
  };

  // Status timeline steps
  const statusSteps = [
    AppointmentStatus.PENDING,
    AppointmentStatus.CONFIRMED,
    AppointmentStatus.WAITING_TRIAGE,
    AppointmentStatus.TRIAGED,
    AppointmentStatus.IN_EXAMINATION,
    AppointmentStatus.COMPLETED,
  ];

  const currentStepIdx = statusSteps.indexOf(appointment.status);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Cuộc hẹn: ${appointment.patient?.fullName || "Bệnh nhân"}`}
        subtitle={`Mã hẹn: ${appointment.id} · Thời gian: ${dayjs(appointment.appointmentDate).format("HH:mm DD/MM/YYYY")}`}
        breadcrumbs={[
          { label: "Trang chủ", href: "/dashboard" },
          { label: "Lịch hẹn", href: "/appointments" },
          { label: "Chi tiết" },
        ]}
        action={
          <div className="flex items-center gap-2">
            <Button
              variant="outlined"
              startIcon={<ArrowBackIcon />}
              onClick={() => navigate("/appointments")}
              size="small"
            >
              Danh sách
            </Button>
            {canEdit && (
              <Button
                variant="outlined"
                color="primary"
                startIcon={<EditOutlinedIcon />}
                onClick={() => navigate(`/appointments/${appointment.id}/edit`)}
                size="small"
              >
                Chỉnh sửa
              </Button>
            )}
          </div>
        }
      />

      {/* Status Workflow Timeline */}
      <Card>
        <CardContent className="p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
            <div>
              <div className="text-xs text-slate-400 font-medium">
                TRẠNG THÁI HIỆN TẠI
              </div>
              <div className="flex items-center gap-2 mt-1">
                <StatusChip status={appointment.status} type="appointment" />
                <span className="text-xs text-slate-500 font-medium">
                  {STATUS_LABELS[appointment.status]}
                </span>
              </div>
            </div>

            {validNextStatuses.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500">
                  Chuyển tiếp sang:
                </span>
                {validNextStatuses.map((st) => (
                  <Button
                    key={st}
                    size="small"
                    variant={
                      st === AppointmentStatus.CANCELLED
                        ? "outlined"
                        : "contained"
                    }
                    color={
                      st === AppointmentStatus.CANCELLED ? "error" : "primary"
                    }
                    onClick={() => handleAdvanceStatus(st)}
                    disabled={statusMutation.isPending}
                    className="text-xs"
                  >
                    → {STATUS_LABELS[st].split("(")[0].trim()}
                  </Button>
                ))}
              </div>
            )}
          </div>

          {/* Stepper Visualization */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {statusSteps.map((st, idx) => {
              const isPassed = currentStepIdx >= 0 && idx <= currentStepIdx;
              const isCurrent = appointment.status === st;

              return (
                <div
                  key={st}
                  className={`p-2.5 rounded-lg border text-center transition-all ${
                    isCurrent
                      ? "bg-sky-50 border-sky-400 text-sky-900 font-bold shadow-sm"
                      : isPassed
                        ? "bg-slate-50 border-slate-200 text-slate-700"
                        : "bg-white border-dashed border-slate-200 text-slate-400"
                  }`}
                >
                  <div className="text-[10px] tracking-wider uppercase mb-1">
                    Bước 0{idx + 1}
                  </div>
                  <div className="text-xs leading-tight">
                    {STATUS_LABELS[st].split("(")[0].trim()}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Info Cards Grid: Patient & Doctor */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Patient Card */}
        <Card>
          <CardContent className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <Typography
                variant="subtitle2"
                className="text-sky-800 font-bold uppercase tracking-wider text-xs"
              >
                Thông tin Bệnh nhân
              </Typography>
              {appointment.patient?.id && (
                <Button
                  size="small"
                  onClick={() =>
                    navigate(`/patients/${appointment.patient?.id}`)
                  }
                  className="text-xs text-sky-700"
                >
                  Xem hồ sơ đầy đủ →
                </Button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <div className="text-xs text-slate-400">Họ và tên</div>
                <div className="font-semibold text-slate-800 mt-0.5">
                  {appointment.patient?.fullName || "—"}
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400">Giới tính</div>
                <div className="mt-0.5">
                  <StatusChip
                    status={appointment.patient?.gender}
                    type="gender"
                  />
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400">Số điện thoại</div>
                <div className="font-mono text-slate-700 mt-0.5">
                  {appointment.patient?.phone || "—"}
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400">CCCD/CMND</div>
                <div className="font-mono text-slate-700 mt-0.5">
                  {appointment.patient?.identityNumber || "—"}
                </div>
              </div>

              <div className="col-span-2">
                <div className="text-xs text-slate-400">Địa chỉ</div>
                <div className="text-slate-600 text-xs mt-0.5">
                  {appointment.patient?.address || "—"}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Doctor Card */}
        <Card>
          <CardContent className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <Typography
                variant="subtitle2"
                className="text-sky-800 font-bold uppercase tracking-wider text-xs"
              >
                Bác sĩ Phụ trách
              </Typography>
              {appointment.doctor?.id && (
                <Button
                  size="small"
                  onClick={() => navigate(`/doctors/${appointment.doctor?.id}`)}
                  className="text-xs text-sky-700"
                >
                  Hồ sơ bác sĩ →
                </Button>
              )}
            </div>

            {appointment.doctor ? (
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <div className="text-xs text-slate-400">Bác sĩ khám</div>
                  <div className="font-semibold text-slate-800 mt-0.5">
                    {appointment.doctor.user?.fullName}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-slate-400">Chuyên khoa</div>
                  <div className="text-slate-700 font-medium mt-0.5">
                    {appointment.doctor.specialty?.name || "Đa khoa"}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-slate-400">Số CCHN</div>
                  <div className="font-mono text-slate-700 mt-0.5">
                    {appointment.doctor.licenseNumber}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-slate-400">Email liên hệ</div>
                  <div className="font-mono text-slate-700 text-xs mt-0.5">
                    {appointment.doctor.user?.email || "—"}
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-6 text-center text-slate-400 text-xs">
                Chưa chỉ định bác sĩ khám cụ thể cho lịch hẹn này.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card className="border-sky-100">
          <CardContent className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HealingIcon className="text-rose-500" fontSize="small" />
                <Typography
                  variant="subtitle1"
                  className="font-bold  text-sm"
                >
                  Phân loại Cấp cứu & Sinh hiệu (Triage)
                </Typography>
              </div>
              <Button
                size="small"
                variant={appointment.triageResult ? "outlined" : "contained"}
                onClick={openTriageForm}
                className="text-xs"
              >
                {appointment.triageResult
                  ? "Cập nhật sinh hiệu"
                  : "Nhập sinh hiệu"}
              </Button>
            </div>

            {appointment.triageResult ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg">
                  <span className="text-xs text-slate-500 font-medium">
                    Mức độ ưu tiên:
                  </span>
                  <StatusChip
                    status={appointment.triageResult.triageLevel}
                    type="triage"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="p-2.5 bg-slate-50 rounded-lg">
                    <div className="text-[11px] text-slate-500">Huyết áp</div>
                    <div className="font-bold text-slate-800 text-sm mt-0.5 font-mono">
                      {appointment.triageResult.bloodPressure || "—"}
                    </div>
                    <div className="text-[10px] text-slate-400">mmHg</div>
                  </div>

                  <div className="p-2.5 bg-slate-50 rounded-lg">
                    <div className="text-[11px] text-slate-500">Nhịp tim</div>
                    <div className="font-bold text-slate-800 text-sm mt-0.5 tabular-nums">
                      {appointment.triageResult.heartRate ?? "—"}
                    </div>
                    <div className="text-[10px] text-slate-400">lần/phút</div>
                  </div>

                  <div className="p-2.5 bg-slate-50 rounded-lg">
                    <div className="text-[11px] text-slate-500">Nhiệt độ</div>
                    <div className="font-bold text-slate-800 text-sm mt-0.5 tabular-nums">
                      {appointment.triageResult.temperature
                        ? `${appointment.triageResult.temperature}°C`
                        : "—"}
                    </div>
                    <div className="text-[10px] text-slate-400">Thân nhiệt</div>
                  </div>

                  <div className="p-2.5 bg-slate-50 rounded-lg">
                    <div className="text-[11px] text-slate-500">SpO2</div>
                    <div className="font-bold text-slate-800 text-sm mt-0.5 tabular-nums">
                      {appointment.triageResult.spo2
                        ? `${appointment.triageResult.spo2}%`
                        : "—"}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Độ bão hòa O2
                    </div>
                  </div>

                  <div className="p-2.5 bg-slate-50 rounded-lg">
                    <div className="text-[11px] text-slate-500">Cân nặng</div>
                    <div className="font-bold text-slate-800 text-sm mt-0.5 tabular-nums">
                      {appointment.triageResult.weight
                        ? `${appointment.triageResult.weight} kg`
                        : "—"}
                    </div>
                    <div className="text-[10px] text-slate-400">Khối lượng</div>
                  </div>

                  <div className="p-2.5 bg-slate-50 rounded-lg">
                    <div className="text-[11px] text-slate-500">Chiều cao</div>
                    <div className="font-bold text-slate-800 text-sm mt-0.5 tabular-nums">
                      {appointment.triageResult.height
                        ? `${appointment.triageResult.height} cm`
                        : "—"}
                    </div>
                    <div className="text-[10px] text-slate-400">Chiều cao</div>
                  </div>
                </div>

                {appointment.triageResult.chiefComplaint && (
                  <div className="text-xs">
                    <span className="text-slate-400">
                      Lý do vào viện (Chief Complaint):
                    </span>
                    <p className="text-slate-800 font-medium mt-0.5">
                      {appointment.triageResult.chiefComplaint}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="py-8 text-center text-slate-400 text-xs">
                Chưa có kết quả phân loại cấp cứu và đo sinh hiệu ban đầu.
              </div>
            )}
          </CardContent>
        </Card>

        {/* Examination & Prescription Card */}
        <Card className="border-sky-100">
          <CardContent className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AssignmentIcon className="text-sky-600" fontSize="small" />
                <Typography
                  variant="subtitle1"
                  className="font-bold  text-sm"
                >
                  Phiếu Khám bệnh & Đơn thuốc
                </Typography>
              </div>
              {!appointment.examination ? (
                <Button
                  size="small"
                  variant="contained"
                  onClick={() =>
                    navigate(
                      `/examinations/new?appointmentId=${appointment.id}&doctorId=${appointment.doctorId || ""}`,
                    )
                  }
                  className="text-xs"
                >
                  Tạo phiếu khám
                </Button>
              ) : (
                <Button
                  size="small"
                  onClick={() =>
                    navigate(`/examinations/${appointment.examination?.id}`)
                  }
                  className="text-xs text-sky-700"
                >
                  Xem chi tiết phiếu khám →
                </Button>
              )}
            </div>

            {appointment.examination ? (
              <div className="space-y-3 text-sm">
                <div>
                  <div className="text-xs text-slate-400">
                    Chẩn đoán xác định
                  </div>
                  <div className="font-bold  mt-0.5">
                    {appointment.examination.diagnosis || "Chưa có chẩn đoán"}
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs text-slate-400">Mã bệnh ICD-10</div>
                    <div className="font-mono text-sky-700 font-semibold mt-0.5">
                      {appointment.examination.icd10Code || "—"}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs text-slate-400">
                      Hẹn ngày tái khám
                    </div>
                    <div className="text-slate-700 mt-0.5 tabular-nums">
                      {appointment.examination.followUpDate
                        ? dayjs(appointment.examination.followUpDate).format(
                            "DD/MM/YYYY",
                          )
                        : "Không hẹn tái khám"}
                    </div>
                  </div>
                </div>

                {appointment.examination.clinicalNotes && (
                  <div>
                    <div className="text-xs text-slate-400">
                      Ghi chú diễn tiến lâm sàng
                    </div>
                    <div className="text-slate-600 text-xs mt-0.5 bg-slate-50 p-2.5 rounded-lg">
                      {appointment.examination.clinicalNotes}
                    </div>
                  </div>
                )}

                <Box
                  sx={{
                    mt: 2,
                    pt: 2,
                    borderTop: 1,
                    borderColor: "divider",
                  }}
                >
                  <Stack
                    direction={{ xs: "column", sm: "row" }}
                    spacing={1.5}
                    className="items-start sm:items-center justify-between"
                  >
                    <Stack direction="row" spacing={1} className="items-center">
                      <DescriptionOutlined
                        sx={{ fontSize: 20, color: "text.secondary" }}
                      />

                      <Typography variant="body2" color="text.secondary">
                        Đơn thuốc điều trị
                      </Typography>
                    </Stack>

                    {appointment.examination.prescription ? (
                      <Button
                        size="small"
                        color="success"
                        endIcon={<ArrowForward />}
                        onClick={() =>
                          navigate(
                            `/prescriptions/${appointment.examination!.prescription!.id}`,
                          )
                        }
                        sx={{ fontWeight: 600, textTransform: "none" }}
                      >
                        Xem đơn thuốc (
                        {appointment.examination.prescription.items?.length ??
                          0}{" "}
                        loại thuốc)
                      </Button>
                    ) : (
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<Add />}
                        disabled={!appointment.examination?.id}
                        onClick={() =>
                          navigate(
                            `/prescriptions?examinationId=${appointment.examination?.id}`,
                          )
                        }
                        sx={{ textTransform: "none" }}
                      >
                        Kê đơn thuốc
                      </Button>
                    )}
                  </Stack>

                  {appointment.examination.prescription && (
                    <Stack
                      direction="row"
                      spacing={1}
                      useFlexGap
                      className="flex flex-wrap"
                      sx={{ mt: 1.5 }}
                    >
                      <Chip
                        size="small"
                        variant="outlined"
                        color={
                          appointment.examination.prescription.status ===
                          "ISSUED"
                            ? "success"
                            : "default"
                        }
                        label={
                          appointment.examination.prescription.status ===
                          "ISSUED"
                            ? "Đã phát hành"
                            : appointment.examination.prescription.status
                        }
                      />

                      {appointment.examination.prescription.pharmacyStatus && (
                        <Chip
                          size="small"
                          variant="outlined"
                          color="info"
                          label={
                            pharmacyStatusLabel[
                              appointment.examination.prescription
                                .pharmacyStatus
                            ] ??
                            appointment.examination.prescription.pharmacyStatus
                          }
                        />
                      )}
                    </Stack>
                  )}

                  {appointment.examination.prescription?.items?.length ? (
                    <Stack spacing={1.5} className="mt-4">
                      {appointment.examination.prescription.items.map(
                        (item, index) => (
                          <Box
                            key={item.id}
                            className="rounded-lg border border-slate-200 bg-slate-50 p-3"
                          >
                            <Stack
                              direction={{ xs: "column", sm: "row" }}
                              spacing={1}
                              className="items-start sm:items-center justify-between"
                            >
                              <Typography variant="body2">
                                Thuốc {index + 1}
                              </Typography>

                              <Chip
                                size="small"
                                variant="outlined"
                                color="primary"
                                label={`Số lượng: ${item.quantity}`}
                              />
                            </Stack>

                            <Box className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                              <Typography
                                variant="body2"
                                color="text.secondary"
                              >
                                Liều dùng:{" "}
                                <span className="font-medium text-slate-700">
                                  {item.dosage || "—"}
                                </span>
                              </Typography>

                              <Typography
                                variant="body2"
                                color="text.secondary"
                              >
                                Tần suất:{" "}
                                <span className="font-medium text-slate-700">
                                  {item.frequency || "—"}
                                </span>
                              </Typography>

                              <Typography
                                variant="body2"
                                color="text.secondary"
                              >
                                Thời gian:{" "}
                                <span className="font-medium text-slate-700">
                                  {item.duration || "—"}
                                </span>
                              </Typography>
                            </Box>

                            {item.note && (
                              <Typography
                                variant="body2"
                                color="text.secondary"
                                className="mt-2"
                              >
                                Ghi chú: {item.note}
                              </Typography>
                            )}
                          </Box>
                        ),
                      )}
                    </Stack>
                  ) : null}
                </Box>
              </div>
            ) : (
              <div className="py-8 text-center text-slate-400 text-xs">
                Chưa lập phiếu khám cho cuộc hẹn này. Nhấn "Tạo phiếu khám" để
                bác sĩ nhập chẩn đoán.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="border-violet-200 bg-violet-50/40">
        <CardContent className="p-5 sm:p-6 space-y-4">
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} className="items-start sm:items-center justify-between">
            <Stack direction="row" spacing={1.25} className="items-center">
              <SmartToyOutlinedIcon color="secondary" />
              <div>
                <Typography variant="subtitle1" className="font-bold text-slate-900">AI hỗ trợ bác sĩ</Typography>
                <Typography variant="body2" color="text.secondary">Tổng hợp ghi chú, sinh hiệu và tiền sử để đưa ra bản nháp tham khảo.</Typography>
              </div>
            </Stack>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ width: { xs: "100%", sm: "auto" } }}>
              <Button fullWidth variant="outlined" color="secondary" onClick={() => void requestClinicalAnalysis()} disabled={clinicalAnalysisBusy || aiSupportBusy} startIcon={clinicalAnalysisBusy ? <CircularProgress size={16} /> : <SmartToyOutlinedIcon />}>
                {clinicalAnalysisBusy ? "Đang đối chiếu hồ sơ…" : "Phân tích hồ sơ có dẫn nguồn"}
              </Button>
              <Button fullWidth variant="outlined" color={scribeRecording ? "error" : "secondary"} onClick={scribeRecording ? stopScribeRecording : () => void startScribeRecording()} disabled={aiSupportBusy} startIcon={scribeRecording ? <CircularProgress size={16} color="inherit" /> : <MicNoneOutlinedIcon />}>
                {scribeRecording ? "Dừng ghi hội thoại" : "Ghi hội thoại"}
              </Button>
              <Button fullWidth variant="contained" color="secondary" onClick={() => void requestAiClinicalSupport()} disabled={aiSupportBusy || scribeRecording || historyUploadBusy} startIcon={aiSupportBusy ? <CircularProgress size={16} color="inherit" /> : <SmartToyOutlinedIcon />}>
                {aiSupportBusy ? "Đang tạo bản nháp…" : scribeAudioFile ? "Chép lời thoại & tạo EMR" : "Tóm tắt bệnh sử & tạo EMR"}
              </Button>
            </Stack>
          </Stack>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { xs: "stretch", sm: "center" } }}>
            <Button component="label" variant="outlined" size="small" disabled={historyUploadBusy || aiSupportBusy} startIcon={historyUploadBusy ? <CircularProgress size={16} /> : <AttachFileOutlinedIcon />}>
              {historyUploadBusy ? "Đang đọc hồ sơ…" : "Thêm xét nghiệm / hồ sơ cũ"}
              <input hidden type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.docx" onChange={(event) => { void addExternalHistoryDocuments(event.target.files); event.currentTarget.value = ""; }} />
            </Button>
            <Typography variant="caption" color="text.secondary">OCR tối đa 15 MB/tệp; nội dung tải lên được đánh dấu chưa xác minh.</Typography>
          </Stack>
          <Typography variant="caption" color="text.secondary">Ghi âm hội thoại, dừng lại rồi tạo bản nháp. AI phiên âm lời nói, tổng hợp ghi chú, tối đa 15 phiếu khám trước và hồ sơ cũ đã tải lên.</Typography>
          {scribeRecording && <Alert severity="info">Đang ghi âm hội thoại khám. Bấm “Dừng ghi hội thoại” để hoàn tất bản ghi.</Alert>}
          {scribeAudioFile && !aiSupportBusy && <Chip size="small" color="secondary" variant="outlined" label={`Bản ghi sẵn sàng: ${scribeAudioFile.name}`} sx={{ alignSelf: "flex-start" }} />}
          {scribeTranscript && <TextField label="Lời thoại AI nhận diện (có thể rà soát)" multiline minRows={2} maxRows={6} value={scribeTranscript} onChange={(event) => setScribeTranscript(event.target.value)} size="small" />}
          {externalHistoryText && <><Alert severity="warning">Văn bản dưới đây được trích xuất bằng OCR, chưa được xác minh. Hãy đối chiếu với tài liệu gốc trước khi dùng.</Alert><TextField label="Hồ sơ cũ / kết quả OCR (có thể rà soát)" multiline minRows={3} maxRows={8} value={externalHistoryText} onChange={(event) => setExternalHistoryText(event.target.value)} size="small" /></>}
          <Alert severity="warning">AI chỉ hỗ trợ tổng hợp thông tin và tạo bản nháp. Bác sĩ cần đối chiếu hồ sơ, khám bệnh nhân và tự quyết định chẩn đoán, điều trị cuối cùng.</Alert>
          {clinicalAnalysisError && <Alert severity="error">{clinicalAnalysisError}</Alert>}
          {clinicalAnalysis && <Stack spacing={1.5}>
            <Alert severity="info">Phân tích yêu cầu bác sĩ rà soát; nội dung này không đưa ra chẩn đoán hoặc đơn thuốc. Trạng thái hồ sơ: {clinicalAnalysis.record_verification}.</Alert>
            {([
              ["Dữ kiện đã xác minh", clinicalAnalysis.verified_record_facts],
              ["Ghi chú hồ sơ chưa xác minh", clinicalAnalysis.unverified_record_notes],
              ["Kiến thức y khoa", clinicalAnalysis.medical_knowledge_summary],
              ["Nhận định AI cần đối chiếu", clinicalAnalysis.ai_observations],
            ] as const).map(([title, findings]) => findings.length > 0 && <Box key={title} className="rounded-lg border border-violet-100 bg-white p-3">
              <Typography variant="subtitle2" fontWeight={700}>{title}</Typography>
              <Stack component="ul" spacing={0.75} sx={{ pl: 2.5, mb: 0 }}>
                {findings.map((finding, index) => <li key={`${title}-${index}`}>
                  <Typography variant="body2">{finding.text} <Typography component="span" variant="caption" color="text.secondary">[{[...finding.record_references, ...finding.knowledge_references].join(", ")}]</Typography></Typography>
                </li>)}
              </Stack>
            </Box>)}
            <Typography variant="caption" color="text.secondary">Nguồn hồ sơ: {clinicalAnalysis.record_sources.map((source) => source.filename).filter(Boolean).join(", ") || "không có"}. Nguồn kiến thức: {clinicalAnalysis.medical_knowledge_sources.map((source) => source.filename).filter(Boolean).join(", ") || "không có"}.</Typography>
          </Stack>}
          {aiSupportError && <Alert severity="error">{aiSupportError}</Alert>}
          {aiSupportDraft && <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[
              ["Gợi ý chẩn đoán", aiDraftText("diagnosis") || aiDraftText("assessment")],
              ["Bệnh sử hiện tại", aiDraftText("history_of_present_illness")],
              ["Tóm tắt tiền sử", aiDraftText("medical_history_summary")],
              ["Khám lâm sàng", aiDraftText("examination")],
              ["Kế hoạch tham khảo", aiDraftText("plan")],
              ["Thông tin cần bổ sung", aiDraftText("missing_information")],
            ].filter(([, value]) => Boolean(value)).map(([label, value]) => <Box key={label} className="rounded-lg border border-violet-100 bg-white p-3">
              <Typography variant="caption" className="font-semibold uppercase tracking-wide text-slate-500">{label}</Typography>
              <Typography variant="body2" className="mt-1 whitespace-pre-line text-slate-800">{value}</Typography>
            </Box>)}
          </div>}
          {aiSupportDraft && !appointment.examination && <Button variant="outlined" color="secondary" onClick={() => navigate(`/examinations/new?appointmentId=${appointment.id}&doctorId=${appointment.doctorId || ""}`, { state: { aiDraft: aiSupportDraft } })}>
            Chuyển bản nháp sang phiếu khám để bác sĩ chỉnh sửa
          </Button>}
          {aiSupportDraft && appointment.examination && <Typography variant="caption" color="text.secondary">Gợi ý chỉ dùng để đối chiếu; phiếu khám hiện tại không bị AI thay đổi.</Typography>}
        </CardContent>
      </Card>

      {/* Triage Dialog (Upsert) */}
      <Dialog
        open={triageDialogOpen}
        onClose={() => setTriageDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle className="font-bold ">
          Phân loại Cấp cứu & Ghi nhận Sinh hiệu
        </DialogTitle>
        <DialogContent className="space-y-4 pt-2">
          {triageMutation.isError && (
            <Alert severity="error">
              {(triageMutation.error as any)?.response?.data?.message ||
                "Có lỗi xảy ra khi lưu sinh hiệu."}
            </Alert>
          )}

          <FormControl fullWidth size="small">
            <InputLabel id="triage-level-label">
              Mức độ phân loại cấp cứu (Triage Level) *
            </InputLabel>
            <Select
              labelId="triage-level-label"
              value={triageLevel}
              label="Mức độ phân loại cấp cứu (Triage Level) *"
              onChange={(e) => setTriageLevel(e.target.value as TriageLevel)}
            >
              <MenuItem value={TriageLevel.LEVEL_1}>
                Cấp 1 — Nguy kịch (Cấp cứu ngay lập tức)
              </MenuItem>
              <MenuItem value={TriageLevel.LEVEL_2}>
                Cấp 2 — Nặng (Khám trong vòng 10 phút)
              </MenuItem>
              <MenuItem value={TriageLevel.LEVEL_3}>
                Cấp 3 — Trung bình (Khám trong vòng 30 phút)
              </MenuItem>
              <MenuItem value={TriageLevel.LEVEL_4}>
                Cấp 4 — Nhẹ (Khám trong vòng 60 phút)
              </MenuItem>
              <MenuItem value={TriageLevel.LEVEL_5}>
                Cấp 5 — Không cấp bách
              </MenuItem>
            </Select>
          </FormControl>

          <div className="grid grid-cols-2 gap-3">
            <TextField
              label="Huyết áp (mmHg)"
              placeholder="120/80"
              size="small"
              value={bloodPressure}
              onChange={(e) => setBloodPressure(e.target.value)}
            />

            <TextField
              label="Nhịp tim (nhịp/phút)"
              type="number"
              placeholder="75"
              size="small"
              value={heartRate}
              onChange={(e) =>
                setHeartRate(
                  e.target.value === "" ? "" : Number(e.target.value),
                )
              }
            />

            <TextField
              label="Thân nhiệt (°C)"
              type="number"
              placeholder="37.0"
              size="small"
              value={temperature}
              onChange={(e) =>
                setTemperature(
                  e.target.value === "" ? "" : Number(e.target.value),
                )
              }
            />

            <TextField
              label="SpO2 (%)"
              type="number"
              placeholder="98"
              size="small"
              value={spo2}
              onChange={(e) =>
                setSpo2(e.target.value === "" ? "" : Number(e.target.value))
              }
            />

            <TextField
              label="Cân nặng (kg)"
              type="number"
              placeholder="60"
              size="small"
              value={weight}
              onChange={(e) =>
                setWeight(e.target.value === "" ? "" : Number(e.target.value))
              }
            />

            <TextField
              label="Chiều cao (cm)"
              type="number"
              placeholder="165"
              size="small"
              value={height}
              onChange={(e) =>
                setHeight(e.target.value === "" ? "" : Number(e.target.value))
              }
            />
          </div>

          <TextField
            label="Lý do khám / Triệu chứng chính (Chief Complaint)"
            fullWidth
            size="small"
            multiline
            rows={2}
            value={chiefComplaint}
            onChange={(e) => setChiefComplaint(e.target.value)}
          />

          <TextField
            label="Ghi chú điều dưỡng"
            fullWidth
            size="small"
            multiline
            rows={2}
            value={triageNotes}
            onChange={(e) => setTriageNotes(e.target.value)}
          />
        </DialogContent>
        <DialogActions className="px-6 pb-4">
          <Button onClick={() => setTriageDialogOpen(false)} color="inherit">
            Hủy
          </Button>
          <Button
            onClick={handleSaveTriage}
            variant="contained"
            disabled={triageMutation.isPending}
          >
            {triageMutation.isPending ? "Đang lưu..." : "Lưu kết quả sinh hiệu"}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
};
