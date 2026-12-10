// src/api/queryKeys.ts
export const queryKeys = {
  aiChat: {
    all: (userId: string) => ['ai-chat', userId] as const,
    conversations: (userId: string) => [...queryKeys.aiChat.all(userId), 'conversations'] as const,
    messages: (userId: string, id: string, before?: string) => [...queryKeys.aiChat.all(userId), 'messages', id, before ?? 'latest'] as const,
    knowledgeBases: (userId: string) => [...queryKeys.aiChat.all(userId), 'knowledge-bases'] as const,
    knowledgeBaseList: (userId: string, page: number, limit: number) => [...queryKeys.aiChat.knowledgeBases(userId), page, limit] as const,
    documents: (userId: string, baseId: string) => [...queryKeys.aiChat.all(userId), 'knowledge-base-documents', baseId] as const,
    ocrResult: (userId: string, documentId: string) => [...queryKeys.aiChat.all(userId), 'ocr-result', documentId] as const,
    documentContent: (userId: string, documentId: string) => [...queryKeys.aiChat.all(userId), 'document-content', documentId] as const,
  },
  auth: {
    me: ['auth', 'me'] as const,
    providers: ['auth', 'providers'] as const,
  },
  patients: {
    all: ['patients'] as const,
    lists: () => [...queryKeys.patients.all, 'list'] as const,
    list: (p: object) => [...queryKeys.patients.lists(), p] as const,
    details: () => [...queryKeys.patients.all, 'detail'] as const,
    detail: (id: string) => [...queryKeys.patients.details(), id] as const,
  },
  doctors: {
    all: ['doctors'] as const,
    lists: () => [...queryKeys.doctors.all, 'list'] as const,
    list: (p: object) => [...queryKeys.doctors.lists(), p] as const,
    details: () => [...queryKeys.doctors.all, 'detail'] as const,
    detail: (id: string) => [...queryKeys.doctors.details(), id] as const,
    me: ['doctors', 'me'] as const,
    shifts: (doctorId: string, date: string) => [...queryKeys.doctors.all, 'shifts', doctorId, date] as const,
  },
  appointments: {
    all: ['appointments'] as const,
    lists: () => [...queryKeys.appointments.all, 'list'] as const,
    list: (p: object) => [...queryKeys.appointments.lists(), p] as const,
    details: () => [...queryKeys.appointments.all, 'detail'] as const,
    detail: (id: string) => [...queryKeys.appointments.details(), id] as const,
  },
  specialties: {
    all: ['specialties'] as const,
    lists: () => [...queryKeys.specialties.all, 'list'] as const,
    list: (p: object) => [...queryKeys.specialties.lists(), p] as const,
    dropdown: () => [...queryKeys.specialties.all, 'dropdown'] as const,
    detail: (id: number) => [...queryKeys.specialties.all, 'detail', id] as const,
  },
  examinations: {
    all: ['examinations'] as const,
    lists: () => [...queryKeys.examinations.all, 'list'] as const,
    list: (p: object) => [...queryKeys.examinations.lists(), p] as const,
    detail: (id: string) => [...queryKeys.examinations.all, 'detail', id] as const,
  },
  prescriptions: {
    all: ['prescriptions'] as const,
    lists: () => [...queryKeys.prescriptions.all, 'list'] as const,
    list: (p: object) => [...queryKeys.prescriptions.lists(), p] as const,
    detail: (id: string) => [...queryKeys.prescriptions.all, 'detail', id] as const,
  },
  prescriptionItems: {
    all: ['prescription-items'] as const,
    byPrescription: (prescriptionId: string, params?: object) =>
      [...queryKeys.prescriptionItems.all, prescriptionId, params] as const,
    detail: (id: string) => [...queryKeys.prescriptionItems.all, 'detail', id] as const,
  },
  medicines: {
    all: ['medicines'] as const,
    lists: () => [...queryKeys.medicines.all, 'list'] as const,
    list: (p: object) => [...queryKeys.medicines.lists(), p] as const,
    detail: (id: string) => [...queryKeys.medicines.all, 'detail', id] as const,
  },
  inventory: {
    all: ['inventory'] as const,
    lists: () => [...queryKeys.inventory.all, 'list'] as const,
    list: (p: object) => [...queryKeys.inventory.lists(), p] as const,
    detail: (id: string) => [...queryKeys.inventory.all, 'detail', id] as const,
  },
  stockTransactions: {
    all: ['stock-transactions'] as const,
    lists: () => [...queryKeys.stockTransactions.all, 'list'] as const,
    list: (p: object) => [...queryKeys.stockTransactions.lists(), p] as const,
    detail: (id: number) => [...queryKeys.stockTransactions.all, 'detail', id] as const,
  },
  triageResults: {
    all: ['triage-results'] as const,
    lists: () => [...queryKeys.triageResults.all, 'list'] as const,
    list: (p: object) => [...queryKeys.triageResults.lists(), p] as const,
    detail: (id: number) => [...queryKeys.triageResults.all, 'detail', id] as const,
  },
  positions: {
    all: ['positions'] as const,
    lists: () => [...queryKeys.positions.all, 'list'] as const,
    list: (p: object) => [...queryKeys.positions.lists(), p] as const,
    active: (params?: object) => [...queryKeys.positions.all, 'active', params] as const,
    detail: (id: number) => [...queryKeys.positions.all, 'detail', id] as const,
  },
  users: {
    all: ['users'] as const,
    lists: () => [...queryKeys.users.all, 'list'] as const,
    list: (p: object) => [...queryKeys.users.lists(), p] as const,
    detail: (id: string) => [...queryKeys.users.all, 'detail', id] as const,
    permissions: (id: string) => [...queryKeys.users.all, 'permissions', id] as const,
  },
  permissions: {
    all: ['permissions'] as const,
    list: (params: object) => [...queryKeys.permissions.all, 'list', params] as const,
  },
  notifications: {
    all: ['notifications'] as const,
    list: (p: object) => [...queryKeys.notifications.all, 'list', p] as const,
  },
  auditLogs: {
    all: ['audit-logs'] as const,
    list: (p: object) => [...queryKeys.auditLogs.all, 'list', p] as const,
  },
  invoices: {
    all: ['invoices'] as const,
    lists: () => [...queryKeys.invoices.all, 'list'] as const,
    list: (params: object) => [...queryKeys.invoices.lists(), params] as const,
    detail: (id: string) => [...queryKeys.invoices.all, 'detail', id] as const,
  },
  userPatientAccess: {
    all: ['user-patient-access'] as const,
    myPatients: (params?: object) => [...queryKeys.userPatientAccess.all, 'my-patients', params] as const,
    check: (patientId: string) => [...queryKeys.userPatientAccess.all, 'check', patientId] as const,
    accessors: (patientId: string, params?: object) =>
      [...queryKeys.userPatientAccess.all, 'accessors', patientId, params] as const,
  },
};
