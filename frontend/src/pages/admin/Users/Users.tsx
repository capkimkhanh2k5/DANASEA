import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Copy,
  Download,
  Eye,
  Lock,
  LockOpen,
  Mail,
  Shield,
  UserCheck,
  UserPlus,
  Users as UsersIcon,
  Search,
} from 'lucide-react';
import { formatDisplayCode } from '../../../utils/displayCode';
import { MOCK_ADMIN_USERS } from '../../../data/adminMockData';
import { adminUserService, getAdminUserError } from '../../../services/adminUserService';
import type { Role, User } from '../../../types';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import {
  AdminButton,
  AdminFilterTabs,
  AdminNotice,
  AdminPagination,
} from '../../../components/admin/AdminWorkspace';
import { AdminDialog } from '../../../components/admin/AdminDialog';
import { useAuthStore } from '../../../store/useAuthStore';
import {
  createAdminAccount,
  filterUsers,
  getUserInitials,
  toggleUserLock,
  updateUserRole,
  usersToCsv,
  type UserEmailFilter,
  type UserRoleFilter,
  type UserStatusFilter,
} from './usersModel';
import './Users.css';

function UserAvatarItem({
  avatarUrl,
  fullName,
  email,
  size = 'sm',
}: {
  avatarUrl?: string;
  fullName?: string;
  email?: string;
  size?: 'sm' | 'lg';
}) {
  const [failed, setFailed] = useState(false);
  const hasValidAvatar = Boolean(avatarUrl && !avatarUrl.includes('ui-avatars.com') && !failed);
  const initials = getUserInitials(fullName, email);

  if (hasValidAvatar && avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt=""
        className={size === 'lg' ? 'admin-users-profile-avatar-lg' : 'admin-users-avatar'}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <span
      className={size === 'lg' ? 'admin-users-profile-avatar-lg-initials' : 'admin-users-avatar-initials'}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

export function Users() {
  const location = useLocation();
  const demo = import.meta.env.DEV && new URLSearchParams(location.search).get('demo') === '1';
  const currentAuthUser = useAuthStore(state => state.user);

  const isCurrentUser = (u?: User | null) => {
    if (!u || !currentAuthUser) return false;
    if (currentAuthUser.id && u.id && currentAuthUser.id === u.id) return true;
    if (
      currentAuthUser.email &&
      u.email &&
      currentAuthUser.email.trim().toLowerCase() === u.email.trim().toLowerCase()
    ) {
      return true;
    }
    return false;
  };

  const [users, setUsers] = useState<User[]>(() => demo ? MOCK_ADMIN_USERS : []);
  const [loading, setLoading] = useState(() => !demo);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<UserRoleFilter>('all');
  const [statusFilter, setStatusFilter] = useState<UserStatusFilter>('all');
  const [emailFilter, setEmailFilter] = useState<UserEmailFilter>('all');

  // Detail Drawer State
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  // Lock / Unlock Modal State
  const [lockTarget, setLockTarget] = useState<User | null>(null);
  const [lockReason, setLockReason] = useState('');
  const [isLockModalOpen, setIsLockModalOpen] = useState(false);
  const [isSubmittingLock, setIsSubmittingLock] = useState(false);

  // Add Admin Modal State
  const [isAddAdminOpen, setIsAddAdminOpen] = useState(false);
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminPhone, setNewAdminPhone] = useState('');
  const [addAdminError, setAddAdminError] = useState<string | null>(null);

  // Notice
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (demo) return;

    let isMounted = true;
    const controller = new AbortController();

    adminUserService.getUsers({ page: 0, size: 100 }, controller.signal)
      .then(res => {
        if (!isMounted) return;
        const mapped: User[] = (res.content || []).map(u => ({
          id: u.id,
          fullName: u.fullName || u.email.split('@')[0],
          email: u.email,
          phone: u.phone || '',
          role: u.role,
          avatarUrl: u.avatarUrl || '',
          isEmailVerified: u.isEmailVerified,
          isLocked: u.isLocked,
          locale: 'vi',
          passwordHash: '',
          createdAt: u.createdAt,
          updatedAt: u.updatedAt,
        }));
        try {
          const lockedMap: Record<string, { id: string; email: string; fullName: string; reason?: string }> = {};
          (res.content || []).forEach(u => {
            if (u.isLocked) {
              lockedMap[u.email.toLowerCase()] = {
                id: u.id,
                email: u.email.toLowerCase(),
                fullName: u.fullName || u.email,
                reason: 'Tài khoản đã bị khóa bởi Quản trị viên',
              };
            }
          });
          localStorage.setItem('danasea_locked_users', JSON.stringify(lockedMap));
        } catch (err) { console.debug("[Users] Local storage sync ignored:", err); }
        setUsers(mapped);
        setLoading(false);
      })
      .catch(err => {
        if (!isMounted) return;
        const info = getAdminUserError(err);
        setErrorMessage(info.message);
        setLoading(false);
      });

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [demo]);

  const visibleUsers = users;

  const filtered = useMemo(
    () => filterUsers(visibleUsers, searchQuery, roleFilter, statusFilter, emailFilter),
    [visibleUsers, searchQuery, roleFilter, statusFilter, emailFilter]
  );

  const customerCount = visibleUsers.filter(u => u.role === 'CUSTOMER').length;
  const vendorCount = visibleUsers.filter(u => u.role === 'VENDOR').length;
  const adminCount = visibleUsers.filter(u => u.role === 'ADMIN').length;
  const lockedCount = visibleUsers.filter(u => u.isLocked).length;

  const PAGE_SIZE = 8;
  const [currentPage, setCurrentPage] = useState(1);
  const totalPages = Math.ceil(filtered.length / PAGE_SIZE) || 1;
  const activePage = Math.min(Math.max(1, currentPage), totalPages);

  const resetFilters = () => {
    setSearchQuery('');
    setRoleFilter('all');
    setStatusFilter('all');
    setEmailFilter('all');
    setCurrentPage(1);
  };

  const paginatedUsers = useMemo(() => {
    const start = (activePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, activePage]);

  const openDrawer = (user: User) => {
    setSelectedUser(user);
    setIsDrawerOpen(true);
  };

  const handleRoleChange = (newRole: Role) => {
    if (!selectedUser) return;
    if (newRole === 'VENDOR' && selectedUser.role === 'CUSTOMER') {
      setNotice('Không thể gán quyền VENDOR trực tiếp: Khách hàng bắt buộc phải gửi đơn Hợp tác doanh nghiệp và được thẩm định qua mục "Duyệt vai trò".');
      return;
    }
    if (!demo) {
      setNotice('Hệ thống không hỗ trợ đổi vai trò tài khoản tùy ý. Quy trình chuyển vai trò sang VENDOR phải thông qua "Duyệt vai trò".');
      return;
    }

    setUsers(prev => updateUserRole(prev, selectedUser.id, newRole, demo));
    setSelectedUser(prev => (prev ? { ...prev, role: newRole } : null));
    setNotice(`Đã chuyển vai trò của tài khoản "${selectedUser.fullName}" sang ${newRole}.`);
  };

  const promptLockToggle = (user: User, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (isCurrentUser(user)) {
      setNotice('Bạn không thể khóa tài khoản của chính mình.');
      return;
    }
    setLockTarget(user);
    setLockReason('');
    setIsLockModalOpen(true);
  };

  const confirmLockToggle = async () => {
    if (!lockTarget) return;
    if (isCurrentUser(lockTarget)) {
      setNotice('Bạn không thể khóa tài khoản của chính mình.');
      setIsLockModalOpen(false);
      setLockTarget(null);
      return;
    }
    if (demo) {
      const { updatedList, targetUser, nextLockedState } = toggleUserLock(
        users,
        lockTarget.id,
        lockReason,
        demo
      );

      setUsers(updatedList);
      if (selectedUser?.id === lockTarget.id && targetUser) {
        setSelectedUser(targetUser);
      }
      setIsLockModalOpen(false);
      setNotice(
        nextLockedState
          ? `Đã khóa tài khoản "${lockTarget.fullName}" trong bản demo.`
          : `Đã mở khóa tài khoản "${lockTarget.fullName}" trong bản demo.`
      );
      setLockTarget(null);
      return;
    }

    try {
      setIsSubmittingLock(true);
      if (lockTarget.isLocked) {
        await adminUserService.unlockUser(lockTarget.id);
        try {
          const lockedMap = JSON.parse(localStorage.getItem('danasea_locked_users') || '{}');
          delete lockedMap[lockTarget.email.toLowerCase()];
          localStorage.setItem('danasea_locked_users', JSON.stringify(lockedMap));
        } catch (err) { console.debug("[Users] Local storage sync ignored:", err); }
      } else {
        await adminUserService.lockUser(lockTarget.id, lockReason);
        try {
          const lockedMap = JSON.parse(localStorage.getItem('danasea_locked_users') || '{}');
          lockedMap[lockTarget.email.toLowerCase()] = {
            id: lockTarget.id,
            email: lockTarget.email.toLowerCase(),
            fullName: lockTarget.fullName,
            reason: lockReason.trim() || 'Tài khoản vi phạm điều khoản hoặc bị tạm ngưng bởi Ban Quản trị DANASEA',
          };
          localStorage.setItem('danasea_locked_users', JSON.stringify(lockedMap));
        } catch (err) { console.debug("[Users] Local storage sync ignored:", err); }
      }
      const nextLocked = !lockTarget.isLocked;
      const updatedList = users.map(u =>
        u.id === lockTarget.id
          ? { ...u, isLocked: nextLocked, updatedAt: new Date().toISOString() }
          : u
      );
      setUsers(updatedList);
      if (selectedUser?.id === lockTarget.id) {
        setSelectedUser(prev => prev ? { ...prev, isLocked: nextLocked } : null);
      }
      setIsLockModalOpen(false);
      setNotice(
        nextLocked
          ? `Đã khóa tài khoản "${lockTarget.fullName}".`
          : `Đã mở khóa tài khoản "${lockTarget.fullName}".`
      );
      setLockTarget(null);
    } catch (err) {
      const info = getAdminUserError(err, true);
      setNotice(`Lỗi: ${info.message}`);
      setIsLockModalOpen(false);
    } finally {
      setIsSubmittingLock(false);
    }
  };

  const handleAddAdminSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!demo) {
      setAddAdminError('Bật thao tác demo (?demo=1) để thử tạo tài khoản quản trị viên.');
      return;
    }

    if (!newAdminName.trim() || !newAdminEmail.trim() || !newAdminPhone.trim()) {
      setAddAdminError('Vui lòng điền đầy đủ họ tên, email và số điện thoại.');
      return;
    }

    const { updatedList, createdUser } = createAdminAccount(
      users,
      { fullName: newAdminName, email: newAdminEmail, phone: newAdminPhone },
      demo
    );

    setUsers(updatedList);
    setIsAddAdminOpen(false);
    setNewAdminName('');
    setNewAdminEmail('');
    setNewAdminPhone('');
    setAddAdminError(null);

    if (createdUser) {
      setNotice(`Đã tạo tài khoản Quản trị viên mới: ${createdUser.fullName} (${createdUser.email}).`);
    }
  };

  const handleExportCSV = () => {
    try {
      const csvContent = usersToCsv(filtered);
      const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `DANASEA_Users_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setNotice(`Đã xuất ${filtered.length} tài khoản ra tệp CSV.`);
    } catch {
      setNotice('Không thể tạo tệp CSV. Vui lòng thử lại.');
    }
  };

  return (
    <div className="admin-workspace-page admin-users">
      {/* 4. Main List Section */}
      <section className="admin-users-list" aria-labelledby="users-list-title">
        <div className="admin-users-list-heading">
          <h2 id="users-list-title">Danh sách tài khoản hệ thống</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>
              {filtered.length} / {visibleUsers.length} tài khoản
            </span>
            <AdminButton variant="secondary" onClick={handleExportCSV}>
              <Download size={15} aria-hidden="true" /> Xuất CSV
            </AdminButton>
            <AdminButton variant="primary" onClick={() => setIsAddAdminOpen(true)}>
              <UserPlus size={16} aria-hidden="true" /> Thêm Quản trị viên
            </AdminButton>
          </div>
        </div>

        {/* Filter Tabs */}
        <AdminFilterTabs
          label="Lọc theo vai trò hoặc trạng thái"
          value={statusFilter === 'locked' ? 'locked' : roleFilter}
          onChange={val => {
            setCurrentPage(1);
            if (val === 'locked') {
              setStatusFilter('locked');
              setRoleFilter('all');
            } else {
              setStatusFilter('all');
              setRoleFilter(val as UserRoleFilter);
            }
          }}
          items={[
            { value: 'all', label: 'Tất cả', count: visibleUsers.length },
            { value: 'CUSTOMER', label: 'Khách hàng', count: customerCount },
            { value: 'VENDOR', label: 'Đối tác', count: vendorCount },
            { value: 'ADMIN', label: 'Quản trị viên', count: adminCount },
            { value: 'locked', label: 'Bị khóa', count: lockedCount },
          ]}
        />

        {/* Toolbar */}
        <div className="admin-workspace-toolbar">
          <label className="admin-search-field">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={e => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Tìm theo tên, email, số điện thoại hoặc ID"
              placeholder="Tìm theo tên, email, số điện thoại hoặc mã ID..."
            />
          </label>

          <label className="admin-field admin-users-email-filter">
            <Mail size={16} aria-hidden="true" />
            <span>Xác thực email</span>
            <select
              value={emailFilter}
              onChange={e => {
                setEmailFilter(e.target.value as UserEmailFilter);
                setCurrentPage(1);
              }}
              aria-label="Lọc theo xác thực email"
            >
              <option value="all">Tất cả tình trạng</option>
              <option value="verified">Đã xác minh</option>
              <option value="unverified">Chưa xác minh</option>
            </select>
          </label>

          {(searchQuery || roleFilter !== 'all' || statusFilter !== 'all' || emailFilter !== 'all') && (
            <AdminButton onClick={resetFilters}>Xóa bộ lọc</AdminButton>
          )}
        </div>

        {/* Loading & Error States */}
        {loading && (
          <AdminState
            kind="empty"
            compact
            title="Đang tải danh sách người dùng..."
            description="Vui lòng đợi trong giây lát khi hệ thống kết nối máy chủ."
          />
        )}
        {errorMessage && !loading && (
          <AdminState
            kind="error"
            compact
            title="Không thể tải danh sách người dùng"
            description={errorMessage}
          />
        )}

        {/* Data Table */}
        {!loading && !errorMessage && (
        <div className="admin-users-table-scroll" role="region" aria-label="Bảng người dùng" tabIndex={0}>
          <table className="admin-workspace-table admin-users-table">
            <caption className="sr-only">Danh sách tài khoản người dùng DANASEA</caption>
            <thead>
              <tr>
                <th scope="col">Người dùng</th>
                <th scope="col">Số điện thoại</th>
                <th scope="col">Vai trò</th>
                <th scope="col">Xác thực Email</th>
                <th scope="col">Tình trạng</th>
                <th scope="col">Ngày đăng ký</th>
                <th scope="col">
                  <span className="sr-only">Thao tác</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {paginatedUsers.map(user => {
                return (
                  <tr key={user.id}>
                    <td>
                      <div className="admin-users-identity">
                        <UserAvatarItem
                          avatarUrl={user.avatarUrl}
                          fullName={user.fullName}
                          email={user.email}
                          size="sm"
                        />
                        <div>
                          <strong>{user.fullName}</strong>
                          <span>{user.email} · <code className="font-mono text-[11px]" title={user.id}>#{formatDisplayCode(user.id, 'USR')}</code></span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="admin-users-phone">{user.phone || 'Chưa cung cấp'}</span>
                    </td>
                    <td>
                      <span className="admin-users-role-badge" data-role={user.role}>
                        {user.role === 'ADMIN' ? (
                          <Shield size={12} aria-hidden="true" />
                        ) : user.role === 'VENDOR' ? (
                          <UsersIcon size={12} aria-hidden="true" />
                        ) : (
                          <UserCheck size={12} aria-hidden="true" />
                        )}
                        {user.role}
                      </span>
                    </td>
                    <td>
                      {user.isEmailVerified ? (
                        <AdminBadge tone="teal">Đã xác minh</AdminBadge>
                      ) : (
                        <AdminBadge tone="neutral">Chưa xác minh</AdminBadge>
                      )}
                    </td>
                    <td>
                      <span className="admin-users-status-pill" data-locked={user.isLocked}>
                        <span className="admin-users-status-dot" aria-hidden="true" />
                        {user.isLocked ? 'Đã khóa' : 'Hoạt động'}
                      </span>
                    </td>
                    <td>
                      <small className="text-slate-500">
                        {user.createdAt
                          ? new Date(user.createdAt).toLocaleDateString('vi-VN', {
                              timeZone: 'Asia/Ho_Chi_Minh',
                            })
                          : '—'}
                      </small>
                    </td>
                    <td>
                      <div className="admin-users-actions-group">
                        <button
                          type="button"
                          className="admin-action-icon-btn"
                          aria-label={`Xem chi tiết tài khoản ${user.fullName}`}
                          title="Xem chi tiết"
                          onClick={() => openDrawer(user)}
                        >
                          <Eye size={17} aria-hidden="true" />
                        </button>
                        {(() => {
                          const isSelf = isCurrentUser(user);
                          return (
                            <button
                              type="button"
                              className={`admin-action-icon-btn ${user.isLocked ? '' : 'admin-action-icon-btn--danger'}`}
                              aria-label={
                                isSelf
                                  ? 'Bạn không thể khóa tài khoản của chính mình'
                                  : user.isLocked
                                  ? `Mở khóa ${user.fullName}`
                                  : `Khóa ${user.fullName}`
                              }
                              title={
                                isSelf
                                  ? 'Bạn không thể khóa tài khoản của chính mình.'
                                  : user.isLocked
                                  ? 'Mở khóa tài khoản'
                                  : 'Khóa tài khoản'
                              }
                              disabled={isSelf}
                              onClick={e => {
                                if (isSelf) return;
                                promptLockToggle(user, e);
                              }}
                              style={isSelf ? { opacity: 0.35, cursor: 'not-allowed' } : undefined}
                            >
                              {user.isLocked ? (
                                <LockOpen size={16} aria-hidden="true" />
                              ) : (
                                <Lock size={16} aria-hidden="true" />
                              )}
                            </button>
                          );
                        })()}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        )}

        {!loading && !errorMessage && filtered.length > 0 && (
          <AdminPagination
            currentPage={activePage}
            totalPages={totalPages}
            totalRecords={filtered.length}
            pageSize={PAGE_SIZE}
            recordLabel="người dùng"
            onPageChange={setCurrentPage}
          />
        )}

        {/* Empty State */}
        {!loading && !errorMessage && filtered.length === 0 && (
          <AdminState
            kind="empty"
            compact
            title="Không tìm thấy tài khoản phù hợp"
            description="Hãy thử từ khóa tìm kiếm khác hoặc đặt lại bộ lọc để xem toàn bộ danh sách."
            action={<AdminButton onClick={resetFilters}>Xóa bộ lọc</AdminButton>}
          />
        )}

        <div className="admin-users-list-footer">
          Hiển thị {filtered.length} tài khoản {demo ? 'mẫu · Mọi thao tác cập nhật vai trò hoặc khóa tài khoản được giới hạn an toàn trong phiên demo.' : 'từ hệ thống cơ sở dữ liệu DANASEA.'}
        </div>
      </section>

      {/* Floating Notice */}
      {!isDrawerOpen && <AdminNotice message={notice} onDismiss={() => setNotice(null)} />}

      {/* 5. User Detail Drawer */}
      <AdminDialog
        open={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        variant="drawer"
        title={selectedUser?.fullName || 'Hồ sơ người dùng'}
        description="Thông tin tài khoản & Phân quyền quản trị"
        footer={
          selectedUser && (
            <div className="admin-users-drawer-footer">
              {(() => {
                const isSelectedSelf = isCurrentUser(selectedUser);
                return (
                  <AdminButton
                    variant={selectedUser.isLocked ? 'secondary' : 'danger'}
                    disabled={isSelectedSelf}
                    title={isSelectedSelf ? 'Bạn không thể khóa tài khoản của chính mình.' : undefined}
                    onClick={() => {
                      if (isSelectedSelf) return;
                      setIsDrawerOpen(false);
                      promptLockToggle(selectedUser);
                    }}
                  >
                    {selectedUser.isLocked ? (
                      <>
                        <LockOpen size={15} aria-hidden="true" /> Mở khóa tài khoản
                      </>
                    ) : (
                      <>
                        <Lock size={15} aria-hidden="true" /> Khóa tài khoản
                      </>
                    )}
                  </AdminButton>
                );
              })()}
              <AdminButton onClick={() => setIsDrawerOpen(false)}>Đóng ngăn</AdminButton>
            </div>
          )
        }
      >
        {selectedUser && (
          <div className="admin-users-profile-detail">
            {/* Profile Header */}
            <div className="admin-users-profile-header">
              <UserAvatarItem
                key={`${selectedUser.id}-${selectedUser.avatarUrl || 'none'}`}
                avatarUrl={selectedUser.avatarUrl}
                fullName={selectedUser.fullName}
                email={selectedUser.email}
                size="lg"
              />
              <div>
                <h3>{selectedUser.fullName}</h3>
                <p>{selectedUser.email}</p>
                <div className="admin-users-profile-tags">
                  <span className="admin-users-role-badge" data-role={selectedUser.role}>
                    {selectedUser.role}
                  </span>
                  <span className="admin-users-status-pill" data-locked={selectedUser.isLocked}>
                    {selectedUser.isLocked ? 'Đã khóa' : 'Hoạt động'}
                  </span>
                </div>
              </div>
            </div>

            {/* Account Specs Grid */}
            <section className="admin-detail-section">
              <dl className="admin-detail-grid">
                <div>
                  <dt>Mã tài khoản</dt>
                  <dd className="font-mono text-xs flex items-center gap-1.5">
                    <span title={selectedUser.id}>#{formatDisplayCode(selectedUser.id, 'USR')}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const code = `#${formatDisplayCode(selectedUser.id, 'USR')}`;
                        navigator.clipboard?.writeText(code);
                        setNotice(`Đã sao chép mã người dùng: ${code}`);
                      }}
                      title="Sao chép mã người dùng"
                      aria-label="Sao chép mã người dùng"
                      style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: 'var(--admin-muted, #737373)' }}
                    >
                      <Copy size={11} />
                    </button>
                  </dd>
                </div>
                <div>
                  <dt>Số điện thoại</dt>
                  <dd>{selectedUser.phone || 'Chưa cập nhật'}</dd>
                </div>
                <div>
                  <dt>Tình trạng Email</dt>
                  <dd>{selectedUser.isEmailVerified ? 'Đã xác minh an toàn' : 'Chưa xác minh'}</dd>
                </div>
                <div>
                  <dt>Ngôn ngữ hiển thị</dt>
                  <dd className="uppercase">{selectedUser.locale || 'vi'}</dd>
                </div>
                <div>
                  <dt>Ngày đăng ký tài khoản</dt>
                  <dd>
                    {selectedUser.createdAt
                      ? new Date(selectedUser.createdAt).toLocaleDateString('vi-VN', {
                          timeZone: 'Asia/Ho_Chi_Minh',
                        })
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt>Cập nhật gần nhất</dt>
                  <dd>
                    {selectedUser.updatedAt
                      ? new Date(selectedUser.updatedAt).toLocaleDateString('vi-VN', {
                          timeZone: 'Asia/Ho_Chi_Minh',
                        })
                      : '—'}
                  </dd>
                </div>
              </dl>
            </section>

            {/* Role Switcher Section */}
            <section className="admin-detail-section">
              <h4>Thay đổi phân quyền vai trò (Role)</h4>
              <p className="admin-detail-note">
                Chỉ thay đổi trong phiên demo. Không lưu vào cơ sở dữ liệu hoặc hệ thống xác thực Auth thật.
              </p>
              <div className="admin-users-role-selector">
                {[
                  {
                    role: 'CUSTOMER' as const,
                    title: 'CUSTOMER',
                    desc: 'Du khách đặt dịch vụ, thanh toán và gửi đánh giá.',
                  },
                  {
                    role: 'VENDOR' as const,
                    title: 'VENDOR',
                    desc: 'Nhà cung cấp tour biển (yêu cầu nộp đơn và thẩm định tại "Duyệt vai trò").',
                  },
                  {
                    role: 'ADMIN' as const,
                    title: 'ADMIN',
                    desc: 'Quản trị viên toàn quyền duyệt hồ sơ và điều hành sàn.',
                  },
                ].map(item => {
                  const isCurrent = selectedUser.role === item.role;
                  return (
                    <button
                      key={item.role}
                      type="button"
                      className="admin-users-role-opt"
                      data-selected={isCurrent}
                      onClick={() => handleRoleChange(item.role)}
                    >
                      <strong>{item.title}</strong>
                      <small>{item.desc}</small>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </AdminDialog>

      {/* 6. Lock / Unlock Confirmation Modal */}
      <AdminDialog
        open={isLockModalOpen && Boolean(lockTarget)}
        onClose={() => setIsLockModalOpen(false)}
        variant="modal"
        title={lockTarget?.isLocked ? 'Xác nhận mở khóa tài khoản' : 'Xác nhận khóa tài khoản'}
        description={demo ? 'Thao tác mô phỏng trong phiên xem thử demo' : 'Thao tác cập nhật trạng thái tài khoản vào hệ thống'}
        footer={
          <>
            <AdminButton disabled={isSubmittingLock} onClick={() => setIsLockModalOpen(false)}>Hủy bỏ</AdminButton>
            <AdminButton
              variant={lockTarget?.isLocked ? 'primary' : 'danger'}
              disabled={isSubmittingLock}
              onClick={confirmLockToggle}
            >
              {isSubmittingLock ? 'Đang xử lý...' : lockTarget?.isLocked ? 'Mở khóa tài khoản' : 'Xác nhận khóa'}
            </AdminButton>
          </>
        }
      >
        {lockTarget && (
          <div className="admin-users-confirm-dialog">
            <p>
              Bạn đang thao tác với người dùng: <strong>{lockTarget.fullName}</strong> ({lockTarget.email}).
            </p>
            <p>
              {lockTarget.isLocked
                ? 'Khi mở khóa, tài khoản sẽ có thể đăng nhập và tiếp tục thực hiện giao dịch bình thường.'
                : 'Khi khóa, người dùng sẽ bị tạm dừng quyền truy cập và thực hiện thao tác trên hệ thống.'}
            </p>
            <label className="admin-field">
              <span>Lý do thao tác (ghi nhận cục bộ)</span>
              <textarea
                value={lockReason}
                onChange={e => setLockReason(e.target.value)}
                placeholder="Nhập lý do khóa hoặc mở khóa..."
                rows={3}
              />
            </label>
          </div>
        )}
      </AdminDialog>

      {/* 7. Add Admin Modal */}
      <AdminDialog
        open={isAddAdminOpen}
        onClose={() => setIsAddAdminOpen(false)}
        variant="modal"
        title="Thêm Quản trị viên Hệ thống"
        description="Tạo tài khoản ADMIN có quyền điều hành trong bản demo"
        footer={
          <>
            <AdminButton onClick={() => setIsAddAdminOpen(false)}>Hủy</AdminButton>
            <AdminButton variant="primary" onClick={handleAddAdminSubmit}>
              Tạo tài khoản ADMIN
            </AdminButton>
          </>
        }
      >
        <form onSubmit={handleAddAdminSubmit} className="admin-users-form-dialog">
          {addAdminError && <div className="admin-categories-form-error">{addAdminError}</div>}
          <label className="admin-field">
            <span>Họ và tên *</span>
            <input
              type="text"
              value={newAdminName}
              onChange={e => setNewAdminName(e.target.value)}
              placeholder="VD: Nguyễn Văn Hoàng"
              required
            />
          </label>
          <label className="admin-field">
            <span>Email công vụ (@danasea.vn) *</span>
            <input
              type="email"
              value={newAdminEmail}
              onChange={e => setNewAdminEmail(e.target.value)}
              placeholder="VD: hoang.admin@danasea.vn"
              required
            />
          </label>
          <label className="admin-field">
            <span>Số điện thoại *</span>
            <input
              type="tel"
              value={newAdminPhone}
              onChange={e => setNewAdminPhone(e.target.value)}
              placeholder="VD: 0905123456"
              required
            />
          </label>
        </form>
      </AdminDialog>
    </div>
  );
}

export default Users;
