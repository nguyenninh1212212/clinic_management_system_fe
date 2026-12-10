// src/types/user.types.ts
import { StaffCategory, UserRole } from './enums';
import { BaseQueryParams } from './common.types';
import { Position } from './position.types';

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  staffCategory: StaffCategory;
  departmentId?: number;
  positionId?: number;
  position?: Position;
  isActive: boolean;
  avatar?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserQueryParams extends BaseQueryParams {
  search?: string;
  role?: UserRole;
  departmentId?: number;
  positionId?: number;
  isActive?: boolean;
  isDoctor?:string
}

export interface CreateUserDto {
  fullName: string;
  email: string;
  password: string;
  role: UserRole;
  staffCategory?: StaffCategory;
  departmentId?: number;
  positionId?: number;
  isActive: boolean;
  avatar?: string;
}

export interface UpdateUserDto {
  fullName: string;
  role: UserRole;
  staffCategory?: StaffCategory;
  departmentId?: number;
  positionId?: number;
  isActive: boolean;
  avatar?: string;
}

export interface AssignUserPermissionsDto {
  permissions: number[];
}

export interface ChangePasswordDto {
  oldPassword?: string;
  password: string;
}
