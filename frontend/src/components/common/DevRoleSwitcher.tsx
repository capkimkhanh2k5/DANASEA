import { useState, useRef, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { User, Ship, ShieldAlert, ArrowLeftRight, X, ChevronUp, LogOut } from 'lucide-react';
import { useAuthStore } from '../../store/useAuthStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import { logoutSession, syncProfile } from '../../services/sessionService';
import { toast } from '../../store/useToastStore';
import type { Role } from '../../types';

export function DevRoleSwitcher() {
  const [isOpen, setIsOpen] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);
  const { user, switchRole } = useAuthStore();
  const { language } = useLanguageStore();
  const isEn = language === 'en';
  const navigate = useNavigate();
  const location = useLocation();
  const menuRef = useRef<HTMLDivElement>(null);

  // Close when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const currentRole: Role = user?.role || 'CUSTOMER';

  const roleConfig: Record<Role, {
    label: string;
    shortLabel: string;
    accountKey: 'customer' | 'vendor' | 'admin';
    targetPath: string;
    color: string;
    badge: string;
    desc: string;
  }> = {
    CUSTOMER: {
      label: isEn ? 'Customer' : 'Khách hàng',
      shortLabel: isEn ? 'Guest' : 'Du khách',
      accountKey: 'customer',
      targetPath: '/',
      color: 'bg-primary text-on-primary',
      badge: 'bg-emerald-500 text-white',
      desc: isEn
        ? 'Book tours, cart, QR tickets, wishlist, customer profile'
        : 'Đặt tour, giỏ hàng, QR vé, wishlist, hồ sơ du khách',
    },
    VENDOR: {
      label: isEn ? 'Vendor Partner' : 'Đối tác Vendor',
      shortLabel: 'Vendor',
      accountKey: 'vendor',
      targetPath: '/vendor',
      color: 'bg-secondary text-on-secondary',
      badge: 'bg-amber-500 text-white',
      desc: isEn
        ? 'Manage marine tours, QR check-in, revenue, departure schedule'
        : 'Quản lý tour lặn & cano, kiểm soát vé QR, doanh thu, lịch trình',
    },
    ADMIN: {
      label: isEn ? 'Administrator' : 'Quản trị viên',
      shortLabel: 'Admin',
      accountKey: 'admin',
      targetPath: '/admin',
      color: 'bg-primary-container text-on-primary',
      badge: 'bg-sky-600 text-white',
      desc: isEn
        ? 'Approve vendors & services, manage refunds and platform settings'
        : 'Duyệt hồ sơ vendor, duyệt tour mới, quản lý hoàn tiền, hệ thống',
    },
  };

  const handleSelectRole = async (key: 'customer' | 'vendor' | 'admin', path: string) => {
    if (isSwitching) return;
    setIsSwitching(true);
    try {
      const switchedUser = await switchRole(key);
      if (!switchedUser) {
        toast.error(
          isEn
            ? 'Unable to sign in to the demo account. Please check that Backend is running.'
            : 'Không thể đăng nhập tài khoản demo. Hãy kiểm tra Backend đang chạy.'
        );
        return;
      }
      await syncProfile();
      setIsOpen(false);
      navigate(path, { replace: true });
    } finally {
      setIsSwitching(false);
    }
  };

  const handleLogout = async () => {
    setIsOpen(false);
    await logoutSession();
    navigate('/auth', { replace: true });
  };

  const activeMeta = roleConfig[currentRole] || roleConfig.CUSTOMER;

  return (
    <div ref={menuRef} data-ui="dev-role-switcher" className="hidden sm:block fixed bottom-5 left-5 z-[9999] font-sans">
      {/* Floating Trigger Pill */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="group flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/95 border border-slate-300 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer text-left"
        title={isEn ? 'Switch portal for testing (Dev Role Switcher)' : 'Chuyển đổi phân hệ kiểm tra (Dev Role Switcher)'}
      >
        <span className={`w-2.5 h-2.5 rounded-full ${
          currentRole === 'ADMIN' ? 'bg-sky-600' : currentRole === 'VENDOR' ? 'bg-amber-500' : 'bg-emerald-500'
        }`} />
        
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
          {currentRole === 'ADMIN' ? (
            <ShieldAlert className="w-4 h-4 text-sky-600 shrink-0" />
          ) : currentRole === 'VENDOR' ? (
            <Ship className="w-4 h-4 text-amber-600 shrink-0" />
          ) : (
            <User className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          <span>{activeMeta.shortLabel}</span>
        </div>

        <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-xs font-medium text-slate-600">
          {isEn ? 'Portal' : 'Phân hệ'}
        </span>

        <ChevronUp className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {/* Popover Panel */}
      {isOpen && (
        <div className="absolute bottom-12 left-0 w-84 sm:w-96 rounded-2xl bg-white border border-slate-300 p-4 space-y-3">
          {/* Header */}
          <div className="flex items-center justify-between pb-2 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-sky-50 flex items-center justify-center text-sky-600">
                <ArrowLeftRight className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900">
                  {isEn ? 'Quick Portal Switch' : 'Chuyển nhanh phân hệ'}
                </h4>
                <p className="text-[11px] text-slate-500">
                  {isEn ? 'Default password: ' : 'Mật khẩu mặc định: '}
                  <span className="font-semibold text-slate-800">Danasea@2026</span>
                </p>
              </div>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              className="w-6 h-6 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Current Active Info */}
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-slate-50 text-xs">
            <span className="text-slate-500">{isEn ? 'Signed in as:' : 'Đang đăng nhập:'}</span>
            <span className="font-bold text-slate-800 truncate max-w-[180px]">
              {user?.email || (isEn ? 'Not signed in' : 'Chưa đăng nhập')}
            </span>
          </div>

          {/* Role Options */}
          <div className="space-y-1.5">
            {/* Customer Option */}
            <button
              type="button"
              onClick={() => handleSelectRole('customer', '/')}
              disabled={isSwitching}
              className={`w-full p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-3 group disabled:opacity-60 ${
                currentRole === 'CUSTOMER'
                  ? 'bg-emerald-50 border-emerald-500'
                  : 'bg-white hover:bg-slate-50 border-slate-200'
              }`}
            >
              <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0 mt-0.5">
                <User className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs text-slate-900">
                    {isEn ? '1. Customer (Guest)' : '1. Khách hàng (Du khách)'}
                  </span>
                  {currentRole === 'CUSTOMER' && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-600 text-white">
                      {isEn ? 'Active' : 'Đang chọn'}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">customer_1@danasea.test</p>
                <p className="text-[11px] text-slate-600 truncate mt-1">
                  {roleConfig.CUSTOMER.desc}
                </p>
              </div>
            </button>

            {/* Vendor Option */}
            <button
              type="button"
              onClick={() => handleSelectRole('vendor', '/vendor')}
              disabled={isSwitching}
              className={`w-full p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-3 group disabled:opacity-60 ${
                currentRole === 'VENDOR'
                  ? 'bg-amber-50 border-amber-500'
                  : 'bg-white hover:bg-slate-50 border-slate-200'
              }`}
            >
              <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Ship className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs text-slate-900">
                    {isEn ? '2. Partner (Vendor Portal)' : '2. Đối tác (Vendor Portal)'}
                  </span>
                  {currentRole === 'VENDOR' && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-600 text-white">
                      {isEn ? 'Active' : 'Đang chọn'}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">vender_1@danasea.test</p>
                <p className="text-[11px] text-slate-600 truncate mt-1">
                  {roleConfig.VENDOR.desc}
                </p>
              </div>
            </button>

            {/* Admin Option */}
            <button
              type="button"
              onClick={() => handleSelectRole('admin', '/admin')}
              disabled={isSwitching}
              className={`w-full p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-3 group disabled:opacity-60 ${
                currentRole === 'ADMIN'
                  ? 'bg-sky-50 border-sky-500'
                  : 'bg-white hover:bg-slate-50 border-slate-200'
              }`}
            >
              <div className="w-8 h-8 rounded-lg bg-sky-100 text-sky-700 flex items-center justify-center flex-shrink-0 mt-0.5">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs text-slate-900">
                    {isEn ? '3. Administrator (Admin Hub)' : '3. Quản trị viên (Admin Hub)'}
                  </span>
                  {currentRole === 'ADMIN' && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-600 text-white">
                      {isEn ? 'Active' : 'Đang chọn'}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">admin_demo@danasea.test</p>
                <p className="text-[11px] text-slate-600 truncate mt-1">
                  {roleConfig.ADMIN.desc}
                </p>
              </div>
            </button>
          </div>

          {/* Footer Actions */}
          <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs">
            <span className="text-[11px] text-slate-500">
              {isEn ? 'Current path: ' : 'Đường dẫn hiện tại: '}
              <span className="font-medium text-slate-800">{location.pathname}</span>
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              {isEn ? 'Sign out' : 'Đăng xuất'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
