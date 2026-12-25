import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  vendorProfileService,
  getVendorProfileError,
  type VendorDocumentDto,
} from '../../../services/vendorProfileService';
import { authService, type UserProfileResponse } from '../../../services/authService';
import { useAuthStore } from '../../../store/useAuthStore';
import { toast } from '../../../store/useToastStore';
import {
  Building2,
  FileText,
  X,
  Upload,
  Eye,
  EyeOff,
  User as UserIcon,
  Mail,
  ShieldCheck,
  AlertCircle,
  RotateCcw,
} from 'lucide-react';
import {
  AtlasPageHeader,
  AtlasBadge,
  AtlasButton,
} from '../../../components/vendor/atlas/AtlasDesignSystem';
import { getBadgeTierLabel, normalizeBadgeTier } from '../../../utils/badgeTier';

interface VendorProfileView {
  id: string;
  businessName: string;
  taxCode: string;
  address: string;
  verificationStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  badgeTier: string;
  ratingAvg?: number;
  ratingCount?: number;
  rejectionReason?: string;
  documents: VendorDocumentDto[];
}

function getLatestDocumentByType(
  documents: VendorDocumentDto[] | undefined,
  docType: VendorDocumentDto['docType']
): VendorDocumentDto | undefined {
  if (!documents || documents.length === 0) return undefined;
  return documents
    .filter((d) => d.docType === docType)
    .sort((a, b) => {
      const timeA = a.createdAt ? Date.parse(a.createdAt) : 0;
      const timeB = b.createdAt ? Date.parse(b.createdAt) : 0;
      if (timeB !== timeA) return timeB - timeA;
      return b.id.localeCompare(a.id);
    })[0];
}

export function Profile() {
  const { user: authUser, accessToken } = useAuthStore();
  const [profile, setProfile] = useState<VendorProfileView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfileResponse | null>(null);

  // Business form state (PATCH /api/vendor/profile)
  const [businessName, setBusinessName] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [address, setAddress] = useState('');
  const [isSavingBusiness, setIsSavingBusiness] = useState(false);

  // Bank form state (PATCH /api/vendor/profile)
  const [bankName, setBankName] = useState('Vietcombank');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankAccountHolder, setBankAccountHolder] = useState('');
  const [isSavingBank, setIsSavingBank] = useState(false);

  // Legal docs & resubmit state
  const [isUploadingDoc, setIsUploadingDoc] = useState<'BUSINESS_LICENSE' | 'SAFETY_CERT' | null>(null);
  const [isResubmitting, setIsResubmitting] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{ name: string; type: string; fileUrl?: string } | null>(null);
  const [previewImageError, setPreviewImageError] = useState(false);

  // Account identity state (PATCH /api/users/me)
  const [accountFullName, setAccountFullName] = useState('');
  const [isUpdatingAccount, setIsUpdatingAccount] = useState(false);

  // Change password state (POST /api/users/me/change-password)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [realProfile, realDocs] = await Promise.all([
        vendorProfileService.getProfile(),
        vendorProfileService.getDocuments().catch(() => []),
      ]);

      const rawStatus = realProfile.verificationStatus || realProfile.status || 'PENDING';
      const vStatus: VendorProfileView['verificationStatus'] =
        rawStatus === 'APPROVED' ? 'APPROVED' : rawStatus === 'REJECTED' ? 'REJECTED' : 'PENDING';

      setProfile({
        id: realProfile.id,
        businessName: realProfile.businessName || '',
        taxCode: realProfile.taxCode || '',
        address: realProfile.address || realProfile.businessAddress || '',
        verificationStatus: vStatus,
        badgeTier: realProfile.badgeTier || 'NONE',
        ratingAvg: (realProfile as { ratingAvg?: number; ratingAverage?: number }).ratingAvg ?? (realProfile as { ratingAverage?: number }).ratingAverage ?? 0,
        ratingCount: (realProfile as { ratingCount?: number; totalReviews?: number }).ratingCount ?? (realProfile as { totalReviews?: number }).totalReviews ?? 0,
        rejectionReason: realProfile.rejectionReason,
        documents: realDocs,
      });

      setBusinessName(realProfile.businessName || '');
      setTaxCode(realProfile.taxCode || '');
      setAddress(realProfile.address || realProfile.businessAddress || '');
      setBankName(realProfile.bankName || 'Vietcombank');
      setBankAccountNumber(realProfile.bankAccountNumber || '');
      setBankAccountHolder(realProfile.bankAccountHolder || '');
      setLoadError(null);
    } catch (err) {
      setProfile(null);
      setLoadError(getVendorProfileError(err, 'Không thể tải hồ sơ đối tác từ máy chủ.'));
    }

    try {
      const uProfile = await authService.getMyProfile();
      setUserProfile(uProfile);
      setAccountFullName(uProfile.fullName || '');
    } catch {
      if (authUser) {
        setUserProfile({
          id: authUser.id,
          email: authUser.email,
          fullName: authUser.fullName,
          avatarUrl: authUser.avatarUrl,
          locale: authUser.locale,
          role: authUser.role,
          isEmailVerified: authUser.isEmailVerified,
        });
        setAccountFullName(authUser.fullName || '');
      }
    }
  }, [authUser]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = businessName.trim();
    const cleanTax = taxCode.trim();
    const cleanAddr = address.trim();

    if (!cleanName) {
      toast.error('Tên doanh nghiệp không được để trống.');
      return;
    }
    if (cleanTax && !/^[A-Za-z0-9-]{5,30}$/.test(cleanTax)) {
      toast.error('Mã số thuế phải gồm 5–30 ký tự chữ, số hoặc dấu gạch ngang.');
      return;
    }
    if (!cleanAddr) {
      toast.error('Địa chỉ cơ sở không được để trống.');
      return;
    }

    try {
      setIsSavingBusiness(true);
      await vendorProfileService.updateProfile({
        businessName: cleanName,
        taxCode: cleanTax || undefined,
        address: cleanAddr,
      });
      toast.success('Đã cập nhật thông tin doanh nghiệp.');
      loadData();
    } catch (err: unknown) {
      toast.error(getVendorProfileError(err, 'Không thể cập nhật thông tin doanh nghiệp.'));
    } finally {
      setIsSavingBusiness(false);
    }
  };

  const handleSaveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNum = bankAccountNumber.trim();
    const cleanHolder = bankAccountHolder.trim();

    if (!/^[0-9]{6,30}$/.test(cleanNum)) {
      toast.error('Số tài khoản ngân hàng phải gồm 6–30 chữ số.');
      return;
    }
    if (!cleanHolder) {
      toast.error('Vui lòng nhập tên chủ tài khoản.');
      return;
    }

    try {
      setIsSavingBank(true);
      await vendorProfileService.updateProfile({
        bankName: bankName.trim(),
        bankAccountNumber: cleanNum,
        bankAccountHolder: cleanHolder,
      });
      toast.success('Đã cập nhật tài khoản ngân hàng đối soát.');
      loadData();
    } catch (err: unknown) {
      toast.error(getVendorProfileError(err, 'Không thể cập nhật thông tin ngân hàng.'));
    } finally {
      setIsSavingBank(false);
    }
  };

  const handleUploadDoc = async (type: 'BUSINESS_LICENSE' | 'SAFETY_CERT', file: File) => {
    try {
      setIsUploadingDoc(type);
      await vendorProfileService.uploadDocument(file, type);
      toast.success(`Đã tải lên "${file.name}".`);
      loadData();
    } catch (err: unknown) {
      toast.error(getVendorProfileError(err, `Không thể tải lên tệp "${file.name}".`));
    } finally {
      setIsUploadingDoc(null);
    }
  };

  const handleResubmitProfile = async () => {
    if (!taxCode.trim() || !bankAccountNumber.trim() || !bankAccountHolder.trim()) {
      toast.warning('Vui lòng cập nhật đầy đủ Mã số thuế và Tài khoản ngân hàng trước khi gửi duyệt lại.');
      return;
    }
    const docTypes: Array<'BUSINESS_LICENSE' | 'SAFETY_CERT'> = ['BUSINESS_LICENSE', 'SAFETY_CERT'];
    const hasRejectedLatest = docTypes.some((type) => {
      const latest = getLatestDocumentByType(profile?.documents, type);
      return latest?.status === 'REJECTED';
    });
    if (hasRejectedLatest) {
      toast.warning('Vui lòng tải lại giấy tờ thay thế cho mục đang bị từ chối trước khi gửi duyệt lại.');
      return;
    }
    try {
      setIsResubmitting(true);
      await vendorProfileService.resubmitProfile();
      toast.success('Đã gửi lại yêu cầu phê duyệt hồ sơ.');
      loadData();
    } catch (err: unknown) {
      toast.error(getVendorProfileError(err, 'Không thể gửi lại hồ sơ đối tác.'));
    } finally {
      setIsResubmitting(false);
    }
  };

  const handleUpdateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountFullName.trim()) {
      toast.error('Họ và tên không được để trống.');
      return;
    }
    try {
      setIsUpdatingAccount(true);
      const updated = await authService.updateProfile({ fullName: accountFullName.trim() });
      setUserProfile(updated);
      if (authUser && accessToken) {
        useAuthStore.getState().setAuth(
          { ...authUser, fullName: updated.fullName || accountFullName.trim() },
          accessToken
        );
      }
      toast.success('Đã cập nhật thông tin tài khoản.');
    } catch {
      toast.error('Không thể cập nhật thông tin tài khoản.');
    } finally {
      setIsUpdatingAccount(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      toast.error('Vui lòng nhập mật khẩu hiện tại.');
      return;
    }
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/.test(newPassword)) {
      toast.error('Mật khẩu mới cần tối thiểu 8 ký tự gồm chữ hoa, chữ thường, số và ký tự đặc biệt (@ $ ! % * ? &).');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('Mật khẩu xác nhận không trùng khớp.');
      return;
    }
    if (newPassword === currentPassword) {
      toast.error('Mật khẩu mới không được trùng mật khẩu hiện tại.');
      return;
    }

    try {
      setIsChangingPassword(true);
      await authService.changePassword({ currentPassword, newPassword });
      toast.success('Đổi mật khẩu thành công.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: unknown) {
      const apiErr = err as { response?: { data?: { message?: string } } };
      toast.error(apiErr.response?.data?.message || 'Không thể đổi mật khẩu.');
    } finally {
      setIsChangingPassword(false);
    }
  };

  if (loadError) {
    return (
      <div className="w-full max-w-[1400px] mx-auto px-6 py-12">
        <div className="max-w-md mx-auto bg-white rounded-2xl border border-slate-200 p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-rose-600">{loadError}</p>
          <AtlasButton variant="outline" size="sm" onClick={() => void loadData()}>
            Thử lại
          </AtlasButton>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="w-full max-w-[1400px] mx-auto px-6 py-5 space-y-5">
        <div className="h-9 w-64 rounded-xl bg-slate-200/70 animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 h-[520px] rounded-2xl bg-slate-100 border border-slate-200/60 animate-pulse" />
          <div className="lg:col-span-5 h-[520px] rounded-2xl bg-slate-100 border border-slate-200/60 animate-pulse" />
        </div>
      </div>
    );
  }

  const docConfigs: Array<{ type: 'BUSINESS_LICENSE' | 'SAFETY_CERT'; title: string; fallbackName: string }> = [
    { type: 'BUSINESS_LICENSE', title: 'Giấy phép Đăng ký Kinh doanh', fallbackName: 'Giấy phép ĐKKD' },
    { type: 'SAFETY_CERT', title: 'Chứng nhận An toàn Đường thủy', fallbackName: 'Chứng nhận ATGT' },
  ];
  const hasBusinessLicense = profile.documents.some((d) => d.docType === 'BUSINESS_LICENSE');
  const hasSafetyCert = profile.documents.some((d) => d.docType === 'SAFETY_CERT');
  const uniqueRequiredDocCount = (hasBusinessLicense ? 1 : 0) + (hasSafetyCert ? 1 : 0);

  return (
    <div className="w-full max-w-[1400px] mx-auto px-6 py-5 space-y-5">
      {/* Header */}
      <AtlasPageHeader
        title="Hồ sơ & Pháp lý Doanh nghiệp"
      />

      {/* Vendor Reputation & Badge Summary */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs px-5 py-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-semibold text-slate-500">
              Huy hiệu uy tín đối tác
            </span>
            <AtlasBadge
              label={getBadgeTierLabel(profile.badgeTier)}
              variant={
                normalizeBadgeTier(profile.badgeTier) === 'TOP_RATED'
                  ? 'warning'
                  : normalizeBadgeTier(profile.badgeTier) === 'VERIFIED'
                    ? 'success'
                    : 'neutral'
              }
            />
            {typeof profile.ratingCount === 'number' && profile.ratingCount > 0 && (
              <span className="text-xs font-medium text-slate-600 font-mono tabular-nums">
                {(profile.ratingAvg ?? 0).toFixed(1)} / 5.0 ({profile.ratingCount} đánh giá)
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            Hệ thống tự động cập nhật từ đánh giá hiển thị: <strong className="text-slate-700">Đã xác minh</strong> (≥ 1 đánh giá &amp; ≥ 3.5 sao), <strong className="text-slate-700">Đối tác hàng đầu</strong> (≥ 5 đánh giá &amp; ≥ 4.5 sao).
          </p>
        </div>
      </div>

      {/* Rejection Alert */}
      {profile.verificationStatus === 'REJECTED' && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3" role="alert">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5 text-xs">
              <strong className="text-sm font-semibold text-rose-950 block">
                Hồ sơ đối tác bị từ chối
              </strong>
              <p className="text-rose-800">
                Lý do: <span className="font-semibold">{profile.rejectionReason || 'Giấy tờ pháp lý chưa đạt chuẩn.'}</span>
              </p>
            </div>
          </div>
          <AtlasButton
            variant="danger"
            size="sm"
            disabled={isResubmitting || !hasBusinessLicense || !hasSafetyCert}
            onClick={handleResubmitProfile}
            icon={<RotateCcw className={`w-3.5 h-3.5 ${isResubmitting ? 'animate-spin' : ''}`} />}
          >
            {isResubmitting ? 'Đang gửi...' : 'Gửi duyệt lại'}
          </AtlasButton>
        </div>
      )}

      {/* Main 2-Block Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Block (7/12): Business Info + Bank Account + Legal Documents */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-200/70">
          {/* Section 1: Business Info */}
          <form onSubmit={handleSaveBusiness} className="p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Thông tin Doanh nghiệp &amp; Bến bãi
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  Tên doanh nghiệp / Hộ kinh doanh
                </label>
                <input
                  type="text"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Nhập tên pháp lý hoặc thương hiệu"
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm font-medium focus:outline-none focus:ring-1 focus:ring-sky-600 focus:border-sky-600"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-700">Mã số thuế</label>
                <input
                  type="text"
                  value={taxCode}
                  onChange={(e) => setTaxCode(e.target.value)}
                  placeholder="Ví dụ: 0401234567"
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm font-mono font-medium focus:outline-none focus:ring-1 focus:ring-sky-600 focus:border-sky-600"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-700">Địa chỉ bến bãi / Trụ sở</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Số nhà, đường, quận/huyện"
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm font-medium focus:outline-none focus:ring-1 focus:ring-sky-600 focus:border-sky-600"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <AtlasButton type="submit" variant="primary" size="md" disabled={isSavingBusiness}>
                {isSavingBusiness ? 'Đang lưu...' : 'Lưu thông tin doanh nghiệp'}
              </AtlasButton>
            </div>
          </form>

          {/* Section 2: Bank Account */}
          <form onSubmit={handleSaveBank} className="p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Tài khoản Ngân hàng đối soát
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-700">Ngân hàng</label>
                <select
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-slate-200 bg-white text-slate-800 text-sm font-medium focus:outline-none focus:ring-1 focus:ring-sky-600 focus:border-sky-600 cursor-pointer"
                >
                  <option value="">Chọn ngân hàng</option>
                  {bankName &&
                    !['Vietcombank', 'Techcombank', 'MB Bank', 'VietinBank', 'BIDV', 'VPBank', 'ACB'].includes(bankName) && (
                      <option value={bankName}>{bankName}</option>
                    )}
                  <option value="Vietcombank">Vietcombank</option>
                  <option value="Techcombank">Techcombank</option>
                  <option value="MB Bank">MB Bank</option>
                  <option value="VietinBank">VietinBank</option>
                  <option value="BIDV">BIDV</option>
                  <option value="VPBank">VPBank</option>
                  <option value="ACB">ACB</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-700">Số tài khoản</label>
                <input
                  type="text"
                  value={bankAccountNumber}
                  onChange={(e) => setBankAccountNumber(e.target.value)}
                  placeholder="Nhập số tài khoản"
                  className="h-10 px-3.5 rounded-xl border border-slate-200 bg-white text-slate-900 font-mono font-semibold text-sm focus:outline-none focus:ring-1 focus:ring-sky-600 focus:border-sky-600"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-700">Chủ tài khoản</label>
                <input
                  type="text"
                  value={bankAccountHolder}
                  onChange={(e) => setBankAccountHolder(e.target.value)}
                  placeholder="TÊN IN HOA"
                  className="h-10 px-3.5 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm uppercase font-mono font-semibold focus:outline-none focus:ring-1 focus:ring-sky-600 focus:border-sky-600"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <AtlasButton type="submit" variant="primary" size="md" disabled={isSavingBank}>
                {isSavingBank ? 'Đang lưu...' : 'Cập nhật tài khoản ngân hàng'}
              </AtlasButton>
            </div>
          </form>

          {/* Section 3: Legal Documents */}
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Hồ sơ pháp lý</h2>
              <span className="text-xs font-mono text-slate-500">{uniqueRequiredDocCount}/2 loại giấy phép</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {docConfigs.map(({ type, title, fallbackName }) => {
                const doc = getLatestDocumentByType(profile.documents, type);
                const displayName = doc?.fileName || (doc ? fallbackName : 'Chưa tải lên');
                const uploading = isUploadingDoc === type;

                return (
                  <div
                    key={type}
                    className="p-4 rounded-xl flex flex-col justify-between gap-3 bg-slate-50/80"
                  >
                    <div className="flex justify-between items-start gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
                        <p className="text-xs text-slate-600 mt-1 truncate font-mono">{displayName}</p>
                      </div>

                      {doc?.status && (
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0 border ${
                            doc.status === 'APPROVED'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200/80'
                              : doc.status === 'PENDING'
                              ? 'bg-amber-50 text-amber-800 border-amber-200/80'
                              : 'bg-rose-50 text-rose-800 border-rose-200/80'
                          }`}
                        >
                          {doc.status === 'APPROVED' ? 'Đã duyệt' : doc.status === 'PENDING' ? 'Chờ duyệt' : 'Chưa đạt'}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                      <AtlasButton
                        variant="outline"
                        size="sm"
                        disabled={!doc}
                        onClick={() => {
                          setPreviewImageError(false);
                          setPreviewDoc({ name: displayName, type, fileUrl: doc?.fileUrl });
                        }}
                        icon={<Eye className="w-3.5 h-3.5 text-slate-500" />}
                      >
                        Xem trước
                      </AtlasButton>

                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{uploading ? 'Đang tải...' : doc ? 'Thay thế' : 'Tải lên'}</span>
                        <input
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp"
                          className="hidden"
                          disabled={uploading}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void handleUploadDoc(type, file);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Block (5/12): Account Identity + Security */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-200/70">
          {/* Section 1: Account Info */}
          <form onSubmit={handleUpdateAccount} className="p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Tài khoản đăng nhập</h2>

            <div className="space-y-3.5">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-slate-400" />
                  <span>Email đăng nhập</span>
                </label>
                <input
                  type="email"
                  value={userProfile?.email || authUser?.email || ''}
                  readOnly
                  disabled
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-500 text-sm font-mono cursor-not-allowed"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <UserIcon className="w-3.5 h-3.5 text-slate-400" />
                  <span>Họ và tên người đại diện</span>
                </label>
                <input
                  type="text"
                  value={accountFullName}
                  onChange={(e) => setAccountFullName(e.target.value)}
                  placeholder="Nhập họ và tên"
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm font-medium focus:outline-none focus:ring-1 focus:ring-sky-600 focus:border-sky-600"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                  <span>Mã định danh tài khoản</span>
                </label>
                <input
                  type="text"
                  value={userProfile?.id || authUser?.id || ''}
                  readOnly
                  disabled
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-500 text-xs font-mono cursor-not-allowed"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <AtlasButton type="submit" variant="primary" size="md" disabled={isUpdatingAccount}>
                {isUpdatingAccount ? 'Đang lưu...' : 'Lưu thông tin tài khoản'}
              </AtlasButton>
            </div>
          </form>

          {/* Section 2: Change Password */}
          <form onSubmit={handleChangePassword} className="p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Đổi mật khẩu</h2>

            <div className="space-y-3.5">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-700">Mật khẩu hiện tại</label>
                <div className="relative flex items-center">
                  <input
                    type={showCurrentPass ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Nhập mật khẩu hiện tại"
                    className="w-full px-3.5 pr-10 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm focus:outline-none focus:ring-1 focus:ring-sky-600 focus:border-sky-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPass(!showCurrentPass)}
                    className="absolute right-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label="Hiện/ẩn mật khẩu"
                  >
                    {showCurrentPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-700">Mật khẩu mới</label>
                <div className="relative flex items-center">
                  <input
                    type={showNewPass ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Tối thiểu 8 ký tự, chữ hoa, số, ký tự đặc biệt"
                    className="w-full px-3.5 pr-10 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm focus:outline-none focus:ring-1 focus:ring-sky-600 focus:border-sky-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPass(!showNewPass)}
                    className="absolute right-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label="Hiện/ẩn mật khẩu mới"
                  >
                    {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-700">Xác nhận mật khẩu mới</label>
                <div className="relative flex items-center">
                  <input
                    type={showConfirmPass ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Nhập lại mật khẩu mới"
                    className="w-full px-3.5 pr-10 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm focus:outline-none focus:ring-1 focus:ring-sky-600 focus:border-sky-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPass(!showConfirmPass)}
                    className="absolute right-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label="Hiện/ẩn mật khẩu xác nhận"
                  >
                    {showConfirmPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <AtlasButton type="submit" variant="primary" size="md" disabled={isChangingPassword}>
                {isChangingPassword ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
              </AtlasButton>
            </div>
          </form>
        </div>
      </div>

      {/* Document Preview Modal */}
      {previewDoc && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-xl flex flex-col gap-4 border border-slate-200/90">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-slate-700" />
                <h3 className="font-semibold text-sm text-slate-900">Xem trước tài liệu</h3>
              </div>
              <button
                onClick={() => setPreviewDoc(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer p-1 rounded-lg"
                type="button"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {previewDoc.fileUrl &&
            /^https?:\/\/|^\//i.test(previewDoc.fileUrl) &&
            !/\.pdf(\?|$)/i.test(previewDoc.fileUrl) &&
            !previewImageError ? (
              <div className="rounded-xl overflow-hidden border border-slate-200/80 bg-slate-50">
                <img
                  src={previewDoc.fileUrl}
                  alt={previewDoc.name}
                  onError={() => setPreviewImageError(true)}
                  className="w-full max-h-80 object-contain"
                />
              </div>
            ) : (
              <div className="p-6 rounded-xl bg-slate-50 text-center flex flex-col items-center gap-2 border border-slate-200/80">
                <Building2 className="w-9 h-9 text-slate-400" />
                <p className="text-sm font-semibold text-slate-900 font-mono">{previewDoc.name}</p>
                {previewDoc.fileUrl && previewDoc.fileUrl !== '#preview-doc' && (
                  <a
                    href={previewDoc.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-medium text-sky-700 hover:text-sky-800 underline"
                  >
                    Mở tài liệu gốc
                  </a>
                )}
              </div>
            )}

            <div className="flex justify-end pt-3 border-t border-slate-100">
              <AtlasButton variant="outline" size="sm" onClick={() => setPreviewDoc(null)}>
                Đóng
              </AtlasButton>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
