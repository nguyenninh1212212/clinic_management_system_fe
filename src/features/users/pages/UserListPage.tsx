import { useNavigate } from "react-router-dom";
// src/features/users/pages/UserListPage.tsx
import React, { useState } from "react";
import {
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Avatar,
  IconButton,
  Tooltip,
  Switch,
  FormControlLabel,
  Alert,
  Divider,
  Checkbox,
  ListItemText,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import LockResetIcon from "@mui/icons-material/LockReset";
import BlockIcon from "@mui/icons-material/Block";
import { PageHeader } from "@/components/common/PageHeader";
import { DataTable, Column } from "@/components/common/DataTable";
import { StatusChip } from "@/components/common/StatusChip";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { useListFilters } from "@/hooks/useListFilters";
import {
  useUserList,
  useActivePositions,
  useCreateUser,
  useUpdateUser,
  useUploadUserAvatar,
  useChangeUserPassword,
} from "../hooks/useUsers";
import {
  User,
  UserRole,
  StaffCategory,
  CreateUserDto,
  UpdateUserDto,
  Position,
  UserQueryParams,
} from "@/types";
import dayjs from "dayjs";
import { AvatarUploadField } from "../components/AvatarUploadField";
import { usePermissionList } from "@/features/permissions/hooks/usePermissions";
import { usersApi } from "@/api/endpoints/users.api";

export const UserListPage: React.FC = () => {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const { filters, replaceFilters } =
    useListFilters<Omit<UserQueryParams, "page" | "limit">>();

  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [createEmail, setCreateEmail] = useState("");
  const [createPassword, setCreatePassword] = useState("");
  const [createFullName, setCreateFullName] = useState("");
  const [createRole, setCreateRole] = useState<UserRole>(UserRole.STAFF);
  const [createStaffCategory, setCreateStaffCategory] = useState<StaffCategory>(StaffCategory.MEDICAL_STAFF);
  const [createPositionId, setCreatePositionId] = useState<number>();
  const [createAvatarPreview, setCreateAvatarPreview] = useState("");
  const [createAvatarFile, setCreateAvatarFile] = useState<File | null>(null);
  const [createPermissionIds, setCreatePermissionIds] = useState<number[]>([]);

  const uniquePermissionIds = (ids: number[]) => [...new Set(ids.map(Number))];

  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editRole, setEditRole] = useState<UserRole>(UserRole.STAFF);
  const [editStaffCategory, setEditStaffCategory] = useState<StaffCategory>(StaffCategory.MEDICAL_STAFF);
  const [editPositionId, setEditPositionId] = useState<number | "">("");
  const [editFullName, setEditFullName] = useState("");
  const [editIsActive, setEditIsActive] = useState(true);
  const [editAvatarPreview, setEditAvatarPreview] = useState("");
  const [editAvatarFile, setEditAvatarFile] = useState<File | null>(null);
  const [editPermissionIds, setEditPermissionIds] = useState<number[]>([]);

  // Change Password Dialog
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [targetUserId, setTargetUserId] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");

  // Deactivate User Dialog
  const [deactivateUser, setDeactivateUser] = useState<User | null>(null);

  const { data, isLoading } = useUserList({
    page,
    limit,
    ...filters,
  });

  const createMutation = useCreateUser();
  const { data: permissions = [] } = usePermissionList();
  const updateMutation = useUpdateUser();
  const uploadAvatarMutation = useUploadUserAvatar();
  const changePasswordMutation = useChangeUserPassword();

  const handleOpenEdit = async (u: User) => {
    setEditingUser(u);
    setEditFullName(u.fullName || "");
    setEditRole(u.role);
    setEditStaffCategory(u.staffCategory ?? StaffCategory.MEDICAL_STAFF);
    setEditPositionId(u.positionId || "");
    setEditIsActive(u.isActive !== false);
    setEditAvatarPreview(u.avatar || "");
    setEditAvatarFile(null);
    setEditPermissionIds([]);
    setEditDialogOpen(true);
    try {
      const assignedPermissions = await usersApi.getPermissions(u.id);
      setEditPermissionIds(
        uniquePermissionIds(
          assignedPermissions.map((permission) =>
            typeof permission === "number" ? permission : permission.id,
          ),
        ),
      );
    } catch {
      // Keep the edit form usable even if the assigned permissions cannot load.
      setEditPermissionIds([]);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingUser) return;
    const avatar = editAvatarFile
      ? (
          await uploadAvatarMutation.mutateAsync({
            file: editAvatarFile,
            id: editingUser.id,
          })
        ).url
      : undefined;
    await updateMutation.mutateAsync({
      id: editingUser.id,
      dto: {
        fullName: editFullName,
        role: editRole,
        staffCategory: editStaffCategory,
        positionId: editPositionId !== "" ? Number(editPositionId) : undefined,
        isActive: editIsActive,
        avatar,
      },
    });
    await usersApi.assignPermissions(editingUser.id, {
      permissions: uniquePermissionIds(editPermissionIds),
    });
    setEditDialogOpen(false);
  };

  const handleCreate = async () => {
    if (!createEmail || !createPassword || !createFullName) return;
    const avatar = createAvatarFile
      ? (await uploadAvatarMutation.mutateAsync({file:createAvatarFile})).url
      : undefined;
    const created = await createMutation.mutateAsync({
      email: createEmail,
      password: createPassword,
      fullName: createFullName,
      role: createRole,
      staffCategory: createStaffCategory,
      positionId: createPositionId || undefined,
      isActive: true,
      avatar,
    });
    const permissionIds = uniquePermissionIds(createPermissionIds);
    if (permissionIds.length) {
      await usersApi.assignPermissions(created.id, {
        permissions: permissionIds,
      });
    }
    setCreateDialogOpen(false);
    setCreatePermissionIds([]);
  };

  const handleToggleActive = async (u: User) => {
    await updateMutation.mutateAsync({
      id: u.id,
      dto: {
        fullName: u.fullName,
        role: u.role,
        positionId: u.positionId,
        isActive: !u.isActive,
      },
    });
  };

  const handleChangePassword = async () => {
    if (!targetUserId || newPassword.length < 6) return;

    try {
      await changePasswordMutation.mutateAsync({
        id: targetUserId,
        newPass: newPassword,
      });
      setPasswordDialogOpen(false);
      setTargetUserId(null);
      setNewPassword("");
    } catch {
      // The backend error is displayed in the dialog.
    }
  };

  const columns: Column<User>[] = [
    {
      id: "avatar",
      label: "Ảnh",
      minWidth: 60,
      render: (row) => (
        <Avatar
          src={row.avatar}
          sx={{ width: 34, height: 34, bgcolor: "#0284c7" }}
          className="text-xs font-semibold"
        >
          {row.fullName?.charAt(0) || row.email.charAt(0).toUpperCase()}
        </Avatar>
      ),
    },
    {
      id: "fullName",
      label: "Họ tên & Email",
      filterFields: [{ key: "search", label: "Tìm người dùng", type: "input" }],
      minWidth: 200,
      render: (row) => (
        <div>
          <div className="font-semibold  text-sm">
            {row.fullName}
          </div>
          <div className="text-xs text-slate-400 font-mono">{row.email}</div>
        </div>
      ),
    },
    {
      id: "role",
      label: "Vai trò (Role)",
      filterFields: [
        {
          key: "role",
          label: "Vai trò",
          type: "select",
          filters: [UserRole.STAFF, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN].map((value) => ({
            text: value,
            value,
          })),
        },
      ],
      minWidth: 140,
      render: (row) => <StatusChip status={row.role} type="role" />,
    },
    // {
    //   id: "position",
    //   label: "Chức vụ",
    //   filterFields: [
    //     { key: "departmentId", label: "Mã phòng ban", type: "number" },
    //     {
    //       key: "positionId",
    //       label: "Chức vụ",
    //       type: "select",
    //       filters: (positionsList || []).map((position) => ({
    //         text: position.positionTitle,
    //         value: position.id,
    //       })),
    //     },
    //   ],
    //   minWidth: 160,
    //   render: (row) => (
    //     <span className="text-xs text-slate-700 font-medium">
    //       {row.position?.positionTitle || "—"}
    //     </span>
    //   ),
    // },
    {
      id: "staffCategory",
      label: "Phân loại nhân sự",
      minWidth: 160,
      render: (row) => row.staffCategory === StaffCategory.DOCTOR ? "Bác sĩ" : "Nhân viên y tế",
    },
    {
      id: "isActive",
      label: "Trạng thái",
      filterFields: [
        { key: "isActive", label: "Tài khoản đang hoạt động", type: "boolean" },
      ],
      minWidth: 110,
      render: (row) => (
        <span
          className={`text-xs font-semibold px-2 py-0.5 rounded ${
            row.isActive !== false
              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
              : "bg-slate-100 text-slate-500"
          }`}
        >
          {row.isActive !== false ? "Hoạt động" : "Tạm khóa"}
        </span>
      ),
    },
    {
      id: "createdAt",
      label: "Ngày tham gia",
      minWidth: 120,
      render: (row) => (
        <span className="text-xs tabular-nums text-slate-500">
          {dayjs(row.createdAt).format("DD/MM/YYYY")}
        </span>
      ),
    },
    {
      id: "actions",
      label: "Thao tác",
      align: "right",
      minWidth: 140,
      render: (row) => (
        <div className="flex items-center justify-end gap-1">
          <Button size="small" onClick={() => navigate(`/users/${row.id}`)}>
            Chi tiết
          </Button>
          <Tooltip title="Chỉnh sửa tài khoản & vai trò">
            <IconButton
              size="small"
              onClick={() => handleOpenEdit(row)}
              className="text-slate-500 hover:text-amber-600"
            >
              <EditOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>

          <Tooltip title="Đặt lại mật khẩu">
            <IconButton
              size="small"
              onClick={() => {
                setTargetUserId(row.id);
                setPasswordDialogOpen(true);
              }}
              className="text-slate-500 hover:text-sky-600"
            >
              <LockResetIcon fontSize="small" />
            </IconButton>
          </Tooltip>

          <Tooltip
            title={row.isActive ? "Khóa tài khoản" : "Mở khóa tài khoản"}
          >
            <IconButton
              size="small"
              onClick={() => setDeactivateUser(row)}
              className={
                row.isActive
                  ? "text-slate-500 hover:text-rose-600"
                  : "text-slate-500 hover:text-emerald-600"
              }
            >
              <BlockIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Quản trị Người dùng Hệ thống"
        subtitle="Quản lý tài khoản cán bộ nhân viên, phân vai trò và kiểm soát bảo mật"
        breadcrumbs={[
          { label: "Trang chủ", href: "/dashboard" },
          { label: "Người dùng" },
        ]}
        action={
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setCreateDialogOpen(true)}
          >
            Tạo tài khoản mới
          </Button>
        }
      />

      <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="text-xs text-slate-500 tabular-nums">
          Tổng số:{" "}
          <strong className="text-slate-800">
            {data?.pagination?.total || 0}
          </strong>{" "}
          tài khoản
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={data?.data || []}
        loading={isLoading}
        pagination={data?.pagination}
        filters={filters}
        onFilterChange={(nextFilters) => {
          replaceFilters(nextFilters);
          setPage(1);
        }}
        onPageChange={(p) => setPage(p)}
        onLimitChange={(l) => {
          setLimit(l);
          setPage(1);
        }}
        emptyTitle="Chưa có tài khoản nào"
        emptyDescription="Tạo tài khoản mới cho bác sĩ, nhân viên hoặc quản trị viên."
        emptyActionText="Tạo tài khoản đầu tiên"
        onEmptyAction={() => setCreateDialogOpen(true)}
      />

      <Dialog
        open={createDialogOpen}
        onClose={() => setCreateDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle className="font-bold ">
          Tạo tài khoản người dùng mới
        </DialogTitle>
        <Divider />

        <DialogContent className="space-y-4 pt-2 flex flex-col gap-5">
          {changePasswordMutation.isError && (
            <Alert severity="error">
              {(changePasswordMutation.error as any)?.response?.data?.message ||
                "Không thể đổi mật khẩu. Vui lòng kiểm tra lại và thử lại."}
            </Alert>
          )}
          <TextField
            label="Họ và tên *"
            fullWidth
            size="small"
            value={createFullName}
            onChange={(e) => setCreateFullName(e.target.value)}
            placeholder="BS. Trần Thị B"
          />

          <TextField
            label="Email đăng nhập *"
            type="email"
            fullWidth
            size="small"
            value={createEmail}
            onChange={(e) => setCreateEmail(e.target.value)}
            placeholder="bacsi@clinic.vn"
          />

          <TextField
            label="Mật khẩu khởi tạo *"
            type="password"
            fullWidth
            size="small"
            value={createPassword}
            onChange={(e) => setCreatePassword(e.target.value)}
            placeholder="Tối thiểu 6 ký tự"
          />

          <div className="grid grid-cols-2 gap-3">
            <FormControl fullWidth size="small">
              <InputLabel id="create-role-label">
                Phân quyền vai trò *
              </InputLabel>
              <Select
                labelId="create-role-label"
                value={createRole}
                label="Phân quyền vai trò *"
                onChange={(e) => setCreateRole(e.target.value as UserRole)}
              >
                <MenuItem value={UserRole.STAFF}>Nhân viên (STAFF)</MenuItem>
                <MenuItem value={UserRole.MANAGER}>
                  Trưởng phòng / Quản lý
                </MenuItem>
                <MenuItem value={UserRole.ADMIN}>Quản trị viên cơ sở</MenuItem>
                <MenuItem value={UserRole.SUPER_ADMIN}>
                  Tổng quản trị viên
                </MenuItem>
              </Select>
            </FormControl>

            {createRole === UserRole.STAFF && (
              <FormControl fullWidth size="small" className="mt-3">
                <InputLabel id="create-staff-category-label">Loại nhân sự *</InputLabel>
                <Select labelId="create-staff-category-label" value={createStaffCategory} label="Loại nhân sự *"
                  onChange={(e) => setCreateStaffCategory(e.target.value as StaffCategory)}>
                  <MenuItem value={StaffCategory.MEDICAL_STAFF}>Nhân viên y tế</MenuItem>
                  <MenuItem value={StaffCategory.DOCTOR}>Bác sĩ</MenuItem>
                </Select>
              </FormControl>
            )}



            {/* <FormControl fullWidth size="small">
              <InputLabel id="create-pos-label">Chức vụ</InputLabel>
              <Select
                labelId="create-pos-label"
                value={createPositionId}
                label="Chức vụ"
                onChange={(e) =>
                  setCreatePositionId(Number(e.target.value))
                }
              >
                <MenuItem value="">-- Không chọn --</MenuItem>
                {positionsList?.map((p: Position) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.positionTitle}
                  </MenuItem>
                ))}
              </Select>
            </FormControl> */}
          </div>
          <FormControl fullWidth size="small">
            <InputLabel id="create-permissions-label">Quyền truy cập</InputLabel>
            <Select
              labelId="create-permissions-label"
              multiple
              value={createPermissionIds}
              label="Quyền truy cập"
              onChange={(event) =>
                setCreatePermissionIds(
                  uniquePermissionIds(event.target.value as number[]),
                )
              }
              renderValue={(selected) =>
                selected
                  .map((id) => permissions.find((permission) => permission.id === id)?.resource || id)
                  .join(", ")
              }
            >
              {permissions.map((permission) => (
                <MenuItem key={permission.id} value={permission.id}>
                  <Checkbox checked={createPermissionIds.includes(permission.id)} />
                  <ListItemText
                    primary={permission.resource}
                    secondary={permission.action}
                  />
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </DialogContent>
        <DialogActions className="px-6 pb-4">
          <Button onClick={() => setCreateDialogOpen(false)} color="inherit">
            Hủy
          </Button>
          <Button
            onClick={handleCreate}
            variant="contained"
            disabled={
              !createEmail ||
              !createPassword ||
              !createFullName ||
              createMutation.isPending ||
              uploadAvatarMutation.isPending
            }
          >
            {createMutation.isPending ? "Đang tạo..." : "Tạo tài khoản"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog
        open={editDialogOpen}
        onClose={() => setEditDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle className="font-bold ">
          Chỉnh sửa thông tin & Vai trò tài khoản
        </DialogTitle>
        <DialogContent className="space-y-4 pt-2">
          <AvatarUploadField
            value={editAvatarPreview}
            name={editFullName}
            onChange={(file, preview) => {
              setEditAvatarFile(file);
              setEditAvatarPreview(preview);
            }}
            disabled={
              updateMutation.isPending || uploadAvatarMutation.isPending
            }
          />

          <TextField
            label="Họ và tên"
            fullWidth
            size="small"
            value={editFullName}
            onChange={(e) => setEditFullName(e.target.value)}
          />

          <div className="grid grid-cols-2 gap-3 mt-2">
            <FormControl fullWidth size="small">
              <InputLabel id="edit-role-label">Vai trò</InputLabel>
              <Select
                labelId="edit-role-label"
                value={editRole}
                label="Vai trò"
                onChange={(e) => setEditRole(e.target.value as UserRole)}
              >
                <MenuItem value={UserRole.STAFF}>Nhân viên (STAFF)</MenuItem>
                <MenuItem value={UserRole.MANAGER}>Quản lý (MANAGER)</MenuItem>
                <MenuItem value={UserRole.ADMIN}>
                  Quản trị viên 
                </MenuItem>
                <MenuItem value={UserRole.SUPER_ADMIN}>
                  Tổng quản trị viên 
                </MenuItem>
              </Select>
            </FormControl>

            {editRole === UserRole.STAFF && (
              <FormControl fullWidth size="small" className="mt-3">
                <InputLabel id="edit-staff-category-label">Loại nhân sự *</InputLabel>
                <Select labelId="edit-staff-category-label" value={editStaffCategory} label="Loại nhân sự *"
                  onChange={(e) => setEditStaffCategory(e.target.value as StaffCategory)}>
                  <MenuItem value={StaffCategory.MEDICAL_STAFF}>Nhân viên y tế</MenuItem>
                  <MenuItem value={StaffCategory.DOCTOR}>Bác sĩ</MenuItem>
                </Select>
              </FormControl>
            )}



            {/* <FormControl fullWidth size="small">
              <InputLabel id="edit-pos-label">Chức vụ</InputLabel>
              <Select
                labelId="edit-pos-label"
                value={editPositionId}
                label="Chức vụ"
                onChange={(e) =>
                  setEditPositionId( Number(e.target.value))
                }
              >
                <MenuItem value="">-- Không chọn --</MenuItem>
                {positionsList?.map((p: Position) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.positionTitle}
                  </MenuItem>
                ))}
              </Select>
            </FormControl> */}
          </div>

          <FormControl fullWidth size="small">
            <InputLabel id="edit-permissions-label">Quyền truy cập</InputLabel>
            <Select
              labelId="edit-permissions-label"
              multiple
              value={editPermissionIds}
              label="Quyền truy cập"
              onChange={(event) =>
                setEditPermissionIds(
                  uniquePermissionIds(event.target.value as number[]),
                )
              }
              renderValue={(selected) =>
                selected
                  .map((id) => permissions.find((permission) => permission.id === id)?.resource || id)
                  .join(", ")
              }
            >
              {permissions.map((permission) => (
                <MenuItem key={permission.id} value={permission.id}>
                  <Checkbox checked={editPermissionIds.includes(permission.id)} />
                  <ListItemText
                    primary={permission.resource}
                    secondary={permission.action}
                  />
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <FormControlLabel
            control={
              <Switch
                checked={editIsActive}
                onChange={(e) => setEditIsActive(e.target.checked)}
                color="primary"
              />
            }
            label="Tài khoản đang hoạt động (Cho phép đăng nhập)"
          />
        </DialogContent>
        <DialogActions className="px-6 pb-4">
          <Button onClick={() => setEditDialogOpen(false)} color="inherit">
            Hủy
          </Button>
          <Button
            onClick={handleSaveEdit}
            variant="contained"
            disabled={
              updateMutation.isPending || uploadAvatarMutation.isPending
            }
          >
            {updateMutation.isPending ? "Đang lưu..." : "Lưu thay đổi"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Change Password Dialog */}
      <Dialog
        open={passwordDialogOpen}
        onClose={() => setPasswordDialogOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle className="font-bold ">
          Đặt lại mật khẩu người dùng
        </DialogTitle>
        <DialogContent className="space-y-4 pt-2">
          <TextField
            label="Mật khẩu mới *"
            type="password"
            fullWidth
            size="small"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Tối thiểu 6 ký tự"
          />
        </DialogContent>
        <DialogActions className="px-6 pb-4">
          <Button onClick={() => setPasswordDialogOpen(false)} color="inherit">
            Hủy
          </Button>
          <Button
            onClick={handleChangePassword}
            variant="contained"
            disabled={
              newPassword.length < 6 || changePasswordMutation.isPending
            }
          >
            {changePasswordMutation.isPending
              ? "Đang cập nhật..."
              : "Đổi mật khẩu"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Toggle Active Confirmation */}
      <ConfirmDialog
        open={Boolean(deactivateUser)}
        title={
          deactivateUser?.isActive ? "Khóa tài khoản?" : "Mở khóa tài khoản?"
        }
        content={`Bạn có chắc muốn ${deactivateUser?.isActive ? "khóa" : "mở khóa"} tài khoản "${deactivateUser?.fullName || deactivateUser?.email}"?`}
        confirmText={deactivateUser?.isActive ? "Khóa tài khoản" : "Mở khóa"}
        confirmColor={deactivateUser?.isActive ? "error" : "primary"}
        isLoading={updateMutation.isPending}
        onConfirm={() => {
          if (deactivateUser) handleToggleActive(deactivateUser);
        }}
        onClose={() => setDeactivateUser(null)}
      />
    </div>
  );
};
