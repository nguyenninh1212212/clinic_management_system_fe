// src/api/endpoints/auth.api.ts
import { api } from '@/api/axios';
import { requireMedicalUser } from '@/features/auth/utils/medical-session';
import {
  CurrentUser,
  LoginDto,
  LoginResponse,
  MedicalRegisterResponse,
  RegisterDto,
  UserRole
} from '@/types';
import { useAuthStore } from '@/stores/auth.store';

export const authApi = {
  login: (dto: LoginDto): Promise<LoginResponse> =>
    api.post<LoginResponse>('/auth/staff/login', { identifier: dto.identifier.trim(), password: dto.password }).then((r) => ({ ...r.data, user: requireMedicalUser(r.data.user) })),

  register: (dto: RegisterDto): Promise<MedicalRegisterResponse> => {
    const { user, isAuthenticated } = useAuthStore.getState();
    if (!isAuthenticated || !user || ![UserRole.ADMIN, UserRole.SUPER_ADMIN].includes(user.role)) {
      return Promise.reject(new Error('Chỉ quản trị viên đang đăng nhập mới được tạo tài khoản nhân viên.'));
    }
    return api.post<MedicalRegisterResponse>('/auth/staff/register', dto).then((response) => response.data);
  },

  logout: (): Promise<void> =>
    api.post('/auth/staff/logout').then((r) => r.data),

  refreshToken: (): Promise<{ accessToken: string }> =>
    api.post('/auth/staff/refresh').then((r) => r.data),

  getMe: (): Promise<CurrentUser> =>
    api.get<CurrentUser>('/auth/staff/me').then((r) => requireMedicalUser(r.data)),

};
