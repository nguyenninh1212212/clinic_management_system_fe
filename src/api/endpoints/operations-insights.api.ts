import { api } from '@/api/axios';

export interface OperationsInsights {
  generatedAt: string;
  traffic: {
    historyDays: number;
    historicalAppointments: number;
    forecast: { date: string; expectedAppointments: number; scheduledDoctors: number }[];
    peakHours: { hour: number; appointments: number; sharePercent: number }[];
  };
  inventory: {
    consumptionDays: number;
    items: {
      medicineId: string;
      medicineName: string;
      unit: string;
      availableQuantity: number;
      consumedLast90Days: number;
      averageDailyUse: number;
      daysRemaining: number | null;
      reorderPoint: number;
      suggestedOrderQuantity: number;
      status: 'REORDER' | 'WATCH' | 'OK';
    }[];
    expiringWithin30Days: { medicineName: string; batchId: string; expiryDate: string; usableQuantity: number }[];
  };
  notes: string[];
}

export const operationsInsightsApi = {
  get: () => api.get<{ data: OperationsInsights }>('/operations-insights').then((response) => response.data),
};
