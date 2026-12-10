import { PatientAccountListPage } from '@/features/patient-accounts/pages/PatientAccountListPage';
import { PatientAccountDetailPage } from '@/features/patient-accounts/pages/PatientAccountDetailPage';
import { CommerceInvoicesPage,InvoicePaymentPage } from '@/features/commerce/CommercePages';
import { CounterPurchasePage } from '@/features/commerce/CounterPurchasePage';
import { UserDetailPage } from '@/features/users/pages/UserDetailPage';
// src/App.tsx
import React from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { HomeRedirect } from "@/routes/HomeRedirect";
import { NotFoundPage } from "@/features/errors/pages/NotFoundPage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeModeProvider } from "@/theme/ThemeModeProvider";

// Layout & Route Guards
import { AppLayout } from "@/components/layout/AppLayout";
import { ProtectedRoute } from "@/routes/ProtectedRoute";
import { RoleRoute } from "@/routes/RoleRoute";
import { UserRole } from "@/types";

// Auth Pages
import { LoginPage } from "@/features/auth/pages/LoginPage";

// Dashboard
import { DashboardPage } from "@/features/dashboard/pages/DashboardPage";
import { DoctorAiChatPage } from "@/features/ai-chat/DoctorAiChatPage";
import { KnowledgeBasePage } from "@/features/ai-chat/KnowledgeBasePage";

// Patients
import { PatientListPage } from "@/features/patients/pages/PatientListPage";
import { PatientCreatePage } from "@/features/patients/pages/PatientCreatePage";
import { PatientDetailPage } from "@/features/patients/pages/PatientDetailPage";
import { PatientEditPage } from "@/features/patients/pages/PatientEditPage";

// Appointments
import { AppointmentListPage } from "@/features/appointments/pages/AppointmentListPage";
import { AppointmentCreatePage } from "@/features/appointments/pages/AppointmentCreatePage";
import { AppointmentDetailPage } from "@/features/appointments/pages/AppointmentDetailPage";
import { AppointmentEditPage } from "@/features/appointments/pages/AppointmentEditPage";

// Triage
import { TriageListPage } from "@/features/triage/pages/TriageListPage";

// Examinations
import { ExaminationListPage } from "@/features/examinations/pages/ExaminationListPage";
import { ExaminationCreatePage } from "@/features/examinations/pages/ExaminationCreatePage";
import { ExaminationDetailPage } from "@/features/examinations/pages/ExaminationDetailPage";

// Prescriptions
import { PrescriptionListPage } from "@/features/prescriptions/pages/PrescriptionListPage";
import { PrescriptionDetailPage } from "@/features/prescriptions/pages/PrescriptionDetailPage";

// Medicines & Inventory
import { MedicineListPage } from "@/features/medicines/pages/MedicineListPage";
import { InventoryListPage } from "@/features/inventory/pages/InventoryListPage";
import { StockTransactionsPage } from "@/features/inventory/pages/StockTransactionsPage";

// Doctors, Specialties & Positions
import { DoctorListPage } from "@/features/doctors/pages/DoctorListPage";
import { DoctorCreatePage } from "@/features/doctors/pages/DoctorCreatePage";
import { DoctorDetailPage } from "@/features/doctors/pages/DoctorDetailPage";
import { DoctorEditPage } from "@/features/doctors/pages/DoctorEditPage";
import { SpecialtyListPage } from "@/features/specialties/pages/SpecialtyListPage";
import { PositionListPage } from "@/features/positions/pages/PositionListPage";

// System & Security
import { UserListPage } from "@/features/users/pages/UserListPage";
import { PermissionListPage } from "@/features/permissions/pages/PermissionListPage";
import { AuditLogListPage } from "@/features/audit-logs/pages/AuditLogListPage";
import { NotificationsPage } from "@/features/notifications/pages/NotificationsPage";
import { InvoiceListPage } from "@/features/invoices/pages/InvoiceListPage";
import { InvoiceCreatePage } from "@/features/invoices/pages/InvoiceCreatePage";
import { InvoiceDetailPage } from "@/features/invoices/pages/InvoiceDetailPage";
import { PharmacyDashboard } from "@/features/pharmacy/pages/PharmacyDashboard";
import { DoctorShiftManagement } from "@/features/doctors/pages/DoctorShiftManagement";
import { DoctorScheduleCalendar } from "@/features/appointments/pages/DoctorScheduleCalendar";
import { OperationsInsightsPage } from "@/features/dashboard/pages/OperationsInsightsPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Cache-first: a query is fetched once per queryKey during the session.
      // Mutations/socket events can still explicitly update or invalidate it.
      staleTime: Infinity,
      gcTime: Infinity,
      refetchOnMount: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      retry: false,
    },
  },
});
export const routeElements = (
  <>
    <Route path="/login" element={<LoginPage />} />

    {/* Protected Routes */}
    <Route
      path="/"
      element={
        <ProtectedRoute>
          <AppLayout />
        </ProtectedRoute>
      }
    >
      <Route index element={<HomeRedirect />} />
      <Route path="dashboard" element={<DashboardPage />} />
      <Route path="operations-insights" element={<RoleRoute roles={[UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.MANAGER]}><OperationsInsightsPage /></RoleRoute>} />
      <Route path="ai-assistant" element={<RoleRoute roles={[UserRole.STAFF, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN]}><DoctorAiChatPage /></RoleRoute>} />
      <Route path="ai-knowledge" element={<RoleRoute roles={[UserRole.STAFF, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN]}><KnowledgeBasePage /></RoleRoute>} />

      {/* Patients */}
      <Route path="patients" element={<PatientListPage />} />
      <Route path="patients/new" element={<PatientCreatePage />} />
      <Route path="patients/:id" element={<PatientDetailPage />} />
      <Route path="patients/:id/edit" element={<PatientEditPage />} />

      {/* Appointments */}
      <Route path="appointments" element={<AppointmentListPage />} />
      <Route path="appointments/new" element={<AppointmentCreatePage />} />
      <Route path="appointments/:id" element={<AppointmentDetailPage />} />
      <Route path="appointments/:id/edit" element={<AppointmentEditPage />} />
      <Route path="doctor-schedule" element={<DoctorScheduleCalendar />} />
      <Route
        path="doctor-shifts"
        element={
          <RoleRoute
            roles={[UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.MANAGER]}
          >
            <DoctorShiftManagement />
          </RoleRoute>
        }
      />

      {/* Triage */}
      <Route path="triage" element={<TriageListPage />} />
      <Route path="triage-results" element={<TriageListPage />} />

      {/* Examinations */}
      <Route path="examinations" element={<ExaminationListPage />} />
      <Route path="examinations/new" element={<ExaminationCreatePage />} />
      <Route path="examinations/:id" element={<ExaminationDetailPage />} />

      {/* Prescriptions */}
      <Route path="prescriptions" element={<PrescriptionListPage />} />
      <Route path="prescriptions/:id" element={<PrescriptionDetailPage />} />

      {/* Invoices */}
      <Route path="invoices" element={<CommerceInvoicesPage />} />
      <Route path="invoices/new" element={<CounterPurchasePage />} />
      <Route path="invoices/:id" element={<InvoicePaymentPage/>}/>
      <Route path="legacy/invoices" element={<InvoiceListPage />} />
      <Route path="legacy/invoices/new" element={<InvoiceCreatePage />} />
      <Route path="legacy/invoices/:id" element={<InvoiceDetailPage />} />

      {/* Medicines & Inventory */}
      <Route path="medicines" element={<MedicineListPage />} />
      <Route path="inventory" element={<InventoryListPage />} />
      <Route path="stock-transactions" element={<StockTransactionsPage />} />

      <Route path="doctors" element={<DoctorListPage />} />
      <Route path="doctors/new" element={<DoctorCreatePage />} />
      <Route path="doctors/:id" element={<DoctorDetailPage />} />
      <Route path="doctors/:id/edit" element={<DoctorEditPage />} />
      <Route path="specialties" element={<SpecialtyListPage />} />
      <Route path="positions" element={<PositionListPage />} />

      {/* Notifications */}
      <Route path="notifications" element={<NotificationsPage />} />

      {/* Audit Logs */}
      <Route path="audit-logs" element={<AuditLogListPage />} />

      <Route path="patient-accounts" element={<RoleRoute roles={[UserRole.SUPER_ADMIN, UserRole.ADMIN]}><PatientAccountListPage /></RoleRoute>} />
      <Route path="patient-accounts/:id" element={<RoleRoute roles={[UserRole.SUPER_ADMIN, UserRole.ADMIN]}><PatientAccountDetailPage /></RoleRoute>} />
      {/* Admin & Security Management (Super Admin & Admin) */}
      <Route
        path="users"
        element={
          <RoleRoute roles={[UserRole.SUPER_ADMIN, UserRole.ADMIN]}>
            <UserListPage />
          </RoleRoute>
        }
      />
      <Route path="users/:id" element={<RoleRoute roles={[UserRole.SUPER_ADMIN, UserRole.ADMIN]}><UserDetailPage /></RoleRoute>} />
      <Route
        path="permissions"
        element={
          <RoleRoute roles={[UserRole.SUPER_ADMIN]}>
            <PermissionListPage />
          </RoleRoute>
        }
      />
    </Route>

    <Route path="*" element={<NotFoundPage />} />
  </>
);
export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeModeProvider>
        <BrowserRouter>
          <Routes>
            {routeElements}
          </Routes>
        </BrowserRouter>
      </ThemeModeProvider>
    </QueryClientProvider>
  );
}
