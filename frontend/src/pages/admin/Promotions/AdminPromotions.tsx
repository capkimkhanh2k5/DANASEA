import '../../OfferList.css';
import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  Plus,
  Search,
  Tag,
  Percent,
  Banknote,
  Calendar,
  Pause,
  Pencil,
  Play,
  Globe,
  Layers,
  ShieldAlert,
  Store,
  Wallet,
  TicketCheck,
  TrendingUp,
} from 'lucide-react';
import { adminDiscountCodeService, getAdminDiscountError } from '../../../services/adminDiscountCodeService';
import { adminCategoryService } from '../../../services/adminCategoryService';
import { adminVendorService } from '../../../services/adminVendorService';
import { formatDisplayCode } from '../../../utils/displayCode';
import type { AdminCategoryDto } from '../../../types/adminCategory';
import type { AdminVendorResponse } from '../../../types/adminVendor';
import type { DiscountType } from '../../../types';
import {
  AdminBadge,
  AdminState,
} from '../../../components/admin/AdminUI';
import {
  AdminFilterTabs,
  AdminButton,
  AdminNotice,
  AdminPagination,
} from '../../../components/admin/AdminWorkspace';
import { AdminDialog } from '../../../components/admin/AdminDialog';
import {
  canAdminEditPromotion,
  canAdminTogglePromotion,
  filterPromotions,
  isCompensationOrPersonalVoucher,
  validatePromotionForm,
  promotionStatus,
  isPromotionDepleted,
  isPromotionBudgetDepleted,
  getVietnamTodayString,
  getLastDayOfMonth,
  toVietnamDateString,
  toVietnamStartOfDayIso,
  toVietnamEndOfDayIso,
  computeNextValidToOnStartChange,
  parseOptionalMoneyAmount,
  parseOptionalPositiveInt,
  computeVoucherBudgetSummary,
  type PromotionStatusFilter,
  type PromotionTypeFilter,
  type PromotionTargetScope,
  mapDtoToDiscountCode, sponsorLabel, usagePercent, budgetPercent,
  type DiscountCode, type PromotionFormData,
} from './promotionsModel';
import './AdminPromotions.css';



function AmountInput({ money = true, ...props }: React.ComponentProps<'input'> & { money?: boolean }) {
  const amount = props.value;
  return (
    <div className="admin-promotions__amount">
      <input {...props} type="number" />
      {money && amount !== '' && amount != null && (
        <span aria-hidden="true">{Number(amount).toLocaleString('vi-VN')} ₫</span>
      )}
    </div>
  );
}

function displayDate(value?: string | null) {
  return toVietnamDateString(value).split('-').reverse().join('/') || '—';
}

const statusLabels = {
  active: 'Đang áp dụng',
  upcoming: 'Sắp áp dụng',
  inactive: 'Tạm dừng',
  expired: 'Đã hết hạn',
  depleted: 'Hết lượt',
};

export function AdminPromotions() {
  // Data & Selection State
  const [promotions, setPromotions] = useState<DiscountCode[]>([]);
  const [categories, setCategories] = useState<AdminCategoryDto[]>([]);
  const [vendors, setVendors] = useState<AdminVendorResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<PromotionStatusFilter>('all');
  const [typeFilter, setTypeFilter] = useState<PromotionTypeFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Drawer & Modal State
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [editingPromo, setEditingPromo] = useState<DiscountCode | null>(null);
  const [pendingTogglePromo, setPendingTogglePromo] = useState<DiscountCode | null>(null);

  // Form State
  const [formData, setFormData] = useState<PromotionFormData>(() => {
    const today = getVietnamTodayString();
    return {
      code: '',
      targetScope: 'ALL',
      categoryId: '',
      discountType: 'FIXED',
      discountValue: 50000,
      minOrderAmount: '100000',
      maxDiscountAmount: '',
      maxUses: 500,
      maxUsesPerUser: '1',
      totalBudget: '',
      validFrom: today,
      validTo: getLastDayOfMonth(today),
      isActive: true,
    };
  });
  const mutationLock = useRef(false);
  const [saving, setSaving] = useState(false);
  const [outcomeUnknown, setOutcomeUnknown] = useState(false);
  const [toggleError, setToggleError] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();

    Promise.all([
      adminDiscountCodeService.getDiscountCodes({ page: 0, size: 100 }, controller.signal),
      adminCategoryService.getCategories(controller.signal),
      adminVendorService.getVendors({ page: 0, size: 100 }).then(p => p.content),
    ])
      .then(([res, catList, vendorList]) => {
        if (!isMounted) return;
        if (!Array.isArray(res.content)) throw new Error('Danh sách mã ưu đãi không hợp lệ.');
        setPromotions(res.content.map(mapDtoToDiscountCode));
        setCategories(catList);
        setVendors(vendorList);
        setLoading(false);
      })
      .catch(err => {
        if (!isMounted || controller.signal.aborted) return;
        const info = getAdminDiscountError(err);
        setErrorMessage(info.message);
        setLoading(false);
      });

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, []);

  const showNotice = (text: string) => {
    setNotice(text);
  };

  // Metrics Calculation
  const metrics = useMemo(() => {
    const counts = { total: promotions.length, active: 0, upcoming: 0, inactive: 0, expired: 0, depleted: 0 };
    promotions.forEach(p => { counts[promotionStatus(p)]++; });
    return counts;
  }, [promotions]);

  const budgetSummary = useMemo(
    () => computeVoucherBudgetSummary(promotions),
    [promotions]
  );

  const activeCategories = useMemo(
    () => categories.filter(c => c.isActive),
    [categories]
  );

  const categoryNameById = useMemo(
    () => new Map(categories.map(c => [c.id, c.name])),
    [categories]
  );

  const vendorNameById = useMemo(
    () => new Map(vendors.map(v => [v.id, v.businessName])),
    [vendors]
  );

  // Filtered List
  const filteredPromotions = useMemo(() => {
    return filterPromotions(promotions, searchQuery, statusFilter, typeFilter, categoryFilter);
  }, [promotions, searchQuery, statusFilter, typeFilter, categoryFilter]);

  const PAGE_SIZE = 8;
  const [currentPage, setCurrentPage] = useState(1);

  const totalPages = Math.ceil(filteredPromotions.length / PAGE_SIZE) || 1;
  const activePage = Math.min(Math.max(1, currentPage), totalPages);

  const paginatedPromotions = useMemo(() => {
    const start = (activePage - 1) * PAGE_SIZE;
    return filteredPromotions.slice(start, start + PAGE_SIZE);
  }, [filteredPromotions, activePage]);

  // Drawer Handlers
  const handleOpenCreateDrawer = () => {
    const today = getVietnamTodayString();
    const endOfMonth = getLastDayOfMonth(today);
    setEditingPromo(null);
    setFormData({
      code: '',
      targetScope: 'ALL',
      categoryId: activeCategories[0]?.id || '',
      discountType: 'FIXED',
      discountValue: 50000,
      minOrderAmount: '100000',
      maxDiscountAmount: '',
      maxUses: 500,
      maxUsesPerUser: '1',
      totalBudget: '',
      validFrom: today,
      validTo: endOfMonth,
      isActive: true,
    });
    setFormError(null);
    setIsDrawerOpen(true);
  };

  const handleValidFromChange = (newVal: string) => {
    setFormData(prev => ({
      ...prev,
      validFrom: newVal,
      validTo: computeNextValidToOnStartChange(newVal, prev.validTo),
    }));
  };

  const handleOpenEditDrawer = (promo: DiscountCode) => {
    setEditingPromo(promo);
    setFormData({
      code: promo.code,
      targetScope: promo.categoryId ? 'CATEGORY' : 'ALL',
      categoryId: promo.categoryId || '',
      discountType: promo.discountType,
      discountValue: promo.discountValue,
      minOrderAmount: promo.minOrderAmount && promo.minOrderAmount > 0 ? String(promo.minOrderAmount) : '',
      maxDiscountAmount: promo.maxDiscountAmount && promo.maxDiscountAmount > 0 ? String(promo.maxDiscountAmount) : '',
      maxUses: promo.maxUses,
      maxUsesPerUser: promo.maxUsesPerUser && promo.maxUsesPerUser > 0 ? String(promo.maxUsesPerUser) : '',
      totalBudget: promo.totalBudget != null && promo.totalBudget > 0 ? String(promo.totalBudget) : '',
      validFrom: toVietnamDateString(promo.validFrom),
      validTo: toVietnamDateString(promo.validTo),
      isActive: promo.isActive,
    });
    setFormError(null);
    setIsDrawerOpen(true);
  };

  const handleScopeChange = (newScope: PromotionTargetScope) => {
    if (editingPromo) return;
    setFormData(prev => ({
      ...prev,
      targetScope: newScope,
      categoryId: newScope === 'CATEGORY' ? (prev.categoryId || activeCategories[0]?.id || '') : prev.categoryId,
    }));
  };

  const handleTypeChange = (newType: DiscountType) => {
    if (editingPromo || newType === formData.discountType) return;
    let newValue = formData.discountValue;
    if (newType === 'PERCENTAGE') {
      if (newValue > 90) newValue = 15;
    } else {
      if (newValue <= 100) newValue = 50000;
    }
    setFormData(prev => ({
      ...prev,
      discountType: newType,
      discountValue: newValue,
      minOrderAmount: newType === 'FIXED' && !prev.minOrderAmount.trim() ? '100000' : prev.minOrderAmount,
      maxDiscountAmount: newType === 'PERCENTAGE' ? prev.maxDiscountAmount : '',
    }));
  };

  const handleSavePromotion = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (mutationLock.current || outcomeUnknown) return;
    if (editingPromo?.maxUses != null && formData.maxUses === null) {
      setFormError('Không thể bỏ hạn mức đã đặt. Vui lòng nhập số lượt tối đa.');
      return;
    }
    const validation = validatePromotionForm(formData, undefined, editingPromo?.spentBudget ?? null);
    if (!validation.valid) {
      setFormError(validation.error || 'Dữ liệu không hợp lệ');
      return;
    }

    const parsedMinOrder = parseOptionalMoneyAmount(formData.minOrderAmount);
    const parsedMaxCap =
      formData.discountType === 'PERCENTAGE' ? parseOptionalMoneyAmount(formData.maxDiscountAmount) : null;
    const parsedMaxUsesPerUser = parseOptionalPositiveInt(formData.maxUsesPerUser);
    const parsedTotalBudget = parseOptionalMoneyAmount(formData.totalBudget ?? '');

    mutationLock.current = true;
    setSaving(true);
    setFormError(null);
    try {
      if (editingPromo) {
        const nextValidFrom =
          formData.validFrom === toVietnamDateString(editingPromo.validFrom) && editingPromo.validFrom
            ? editingPromo.validFrom
            : toVietnamStartOfDayIso(formData.validFrom);
        const nextValidTo =
          formData.validTo === toVietnamDateString(editingPromo.validTo) && editingPromo.validTo
            ? editingPromo.validTo
            : toVietnamEndOfDayIso(formData.validTo);

        const updated = await adminDiscountCodeService.updateDiscountCode(editingPromo.id, {
          discountValue: formData.discountValue,
          minOrderAmount: parsedMinOrder !== null && Number.isFinite(parsedMinOrder) ? parsedMinOrder : undefined,
          clearMinOrderAmount: parsedMinOrder === null,
          maxDiscountAmount:
            parsedMaxCap !== null && Number.isFinite(parsedMaxCap) && parsedMaxCap > 0 ? parsedMaxCap : undefined,
          clearMaxDiscountAmount: formData.discountType === 'PERCENTAGE' && parsedMaxCap === null,
          maxUses: formData.maxUses,
          maxUsesPerUser:
            parsedMaxUsesPerUser !== null && Number.isInteger(parsedMaxUsesPerUser) && parsedMaxUsesPerUser > 0
              ? parsedMaxUsesPerUser
              : undefined,
          clearMaxUsesPerUser: parsedMaxUsesPerUser === null,
          totalBudget:
            parsedTotalBudget !== null && Number.isFinite(parsedTotalBudget) && parsedTotalBudget > 0
              ? parsedTotalBudget
              : undefined,
          clearTotalBudget: parsedTotalBudget === null && editingPromo.totalBudget != null,
          validFrom: nextValidFrom,
          validTo: nextValidTo,
          isActive: formData.isActive,
        });
        const mapped = mapDtoToDiscountCode(updated);
        setPromotions(prev => prev.map(p => (p.id === updated.id ? mapped : p)));
        setIsDrawerOpen(false);
        showNotice(`Đã cập nhật mã ưu đãi ${updated.code}`);
      } else {
        const targetCategoryId = formData.targetScope === 'CATEGORY' ? formData.categoryId : null;
        const created = await adminDiscountCodeService.createDiscountCode({
          code: formData.code.toUpperCase().trim(),
          discountType: formData.discountType,
          discountValue: formData.discountValue,
          minOrderAmount: parsedMinOrder !== null && Number.isFinite(parsedMinOrder) ? parsedMinOrder : 0,
          maxDiscountAmount:
            parsedMaxCap !== null && Number.isFinite(parsedMaxCap) && parsedMaxCap > 0 ? parsedMaxCap : undefined,
          maxUses: formData.maxUses,
          maxUsesPerUser:
            parsedMaxUsesPerUser !== null && Number.isInteger(parsedMaxUsesPerUser) && parsedMaxUsesPerUser > 0
              ? parsedMaxUsesPerUser
              : undefined,
          totalBudget:
            parsedTotalBudget !== null && Number.isFinite(parsedTotalBudget) && parsedTotalBudget > 0
              ? parsedTotalBudget
              : undefined,
          validFrom: toVietnamStartOfDayIso(formData.validFrom),
          validTo: toVietnamEndOfDayIso(formData.validTo),
          isActive: formData.isActive,
          scope: 'PLATFORM',
          categoryId: targetCategoryId,
        });
        const newPromo = mapDtoToDiscountCode(created);
        setPromotions(prev => [newPromo, ...prev]);
        setIsDrawerOpen(false);
        const catLabel = targetCategoryId ? categoryNameById.get(targetCategoryId) : '';
        showNotice(
          targetCategoryId
            ? `Đã tạo thành công mã ${created.code} cho danh mục ${catLabel || 'đã chọn'}`
            : `Đã tạo thành công mã ưu đãi toàn sàn ${created.code}`
        );
      }
    } catch (err) {
      const info = getAdminDiscountError(err, true);
      setFormError(info.message);
      setOutcomeUnknown(info.outcomeUnknown);
    } finally {
      mutationLock.current = false;
      setSaving(false);
    }
  };

  // Toggle Status
  const handleRequestToggle = (promo: DiscountCode) => {
    if (outcomeUnknown) return;
    setToggleError('');
    setPendingTogglePromo(promo);
  };

  const handleConfirmToggle = async () => {
    if (!pendingTogglePromo || mutationLock.current || outcomeUnknown) return;
    mutationLock.current = true;
    setSaving(true);
    setToggleError('');

    try {
      const nextActive = !pendingTogglePromo.isActive;
      const result = await adminDiscountCodeService.updateDiscountCode(pendingTogglePromo.id, {
        isActive: nextActive,
      });
      setPromotions(prev => prev.map(p => p.id === pendingTogglePromo.id ? mapDtoToDiscountCode(result) : p));
      setPendingTogglePromo(null);
      showNotice(`Đã ${nextActive ? 'kích hoạt' : 'tạm dừng'} mã ưu đãi ${pendingTogglePromo.code}`);
    } catch (err) {
      const info = getAdminDiscountError(err, true);
      setToggleError(info.message);
      setOutcomeUnknown(info.outcomeUnknown);
    } finally {
      mutationLock.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="admin-promotions">
      {/* KPI Strip: Budget & Redemption Governance */}
      <div className="admin-promotions__metrics" aria-label="Tổng quan ngân sách khuyến mãi">
        <div className="admin-promotions__metric-card">
          <div className="admin-promotions__metric-header">
            <span className="admin-promotions__metric-label">Mã đang áp dụng</span>
            <span className="admin-promotions__metric-icon admin-promotions__metric-icon--primary">
              <TicketCheck size={17} aria-hidden="true" />
            </span>
          </div>
          <div className="admin-promotions__metric-value">
            {loading ? '—' : `${budgetSummary.activeCount} / ${budgetSummary.totalCount}`}
          </div>
          <div className="admin-promotions__metric-desc">
            {loading ? 'Đang tổng hợp…' : `${budgetSummary.activePlatformCount} mã toàn sàn đang chạy`}
          </div>
        </div>

        <div className="admin-promotions__metric-card">
          <div className="admin-promotions__metric-header">
            <span className="admin-promotions__metric-label">Tổng lượt sử dụng</span>
            <span className="admin-promotions__metric-icon admin-promotions__metric-icon--info">
              <TrendingUp size={17} aria-hidden="true" />
            </span>
          </div>
          <div className="admin-promotions__metric-value">
            {loading ? '—' : budgetSummary.totalRedemptions.toLocaleString('vi-VN')}
          </div>
          <div className="admin-promotions__metric-desc">
            Tổng lượt khách đã áp dụng trên hệ thống
          </div>
        </div>

        <div className="admin-promotions__metric-card">
          <div className="admin-promotions__metric-header">
            <span className="admin-promotions__metric-label">Ngân sách sàn đã chi</span>
            <span className="admin-promotions__metric-icon admin-promotions__metric-icon--warning">
              <Wallet size={17} aria-hidden="true" />
            </span>
          </div>
          <div className="admin-promotions__metric-value">
            {loading ? '—' : `${budgetSummary.platformSpentBudget.toLocaleString('vi-VN')} ₫`}
          </div>
          <div className="admin-promotions__metric-desc">
            Trừ trực tiếp vào doanh thu ròng của sàn
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <AdminFilterTabs
        label="Lọc trạng thái mã khuyến mãi"
        value={statusFilter}
        onChange={(val) => {
          setStatusFilter(val as PromotionStatusFilter);
          setCurrentPage(1);
        }}
        items={[
          { value: 'all', label: 'Tất cả', count: metrics.total },
          { value: 'active', label: statusLabels.active, count: metrics.active },
          { value: 'upcoming', label: statusLabels.upcoming, count: metrics.upcoming },
          { value: 'inactive', label: statusLabels.inactive, count: metrics.inactive },
          { value: 'expired', label: statusLabels.expired, count: metrics.expired },
          { value: 'depleted', label: statusLabels.depleted, count: metrics.depleted },
        ]}
      />

      {/* Controls Toolbar */}
      <div className="admin-promotions__controls">
        <div className="admin-promotions__search-box">
          <Search size={18} className="admin-promotions__search-icon" aria-hidden="true" />
          <input
            type="text"
            className="admin-promotions__search-input"
            placeholder="Tìm theo mã ưu đãi…"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Tìm theo mã voucher"
          />
        </div>

        <div className="admin-promotions__filters">
          <select
            className="admin-promotions__select"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Lọc theo phạm vi áp dụng"
          >
            <option value="all">Tất cả phạm vi</option>
            <option value="global">Toàn sàn</option>
            <option value="category">Theo danh mục</option>
            <option value="vendor">Theo đối tác</option>
            <option value="compensation">Voucher bồi thường</option>
          </select>
          <select
            className="admin-promotions__select"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as PromotionTypeFilter);
              setCurrentPage(1);
            }}
            aria-label="Lọc theo loại hình chiết khấu"
          >
            <option value="all">Tất cả loại ưu đãi</option>
            <option value="FIXED">Giảm tiền mặt (VNĐ)</option>
            <option value="PERCENTAGE">Giảm theo tỷ lệ (%)</option>
          </select>
          <AdminButton
            variant="primary"
            onClick={handleOpenCreateDrawer}
          >
            <Plus size={16} aria-hidden="true" />
            Tạo mã ưu đãi mới
          </AdminButton>
        </div>
      </div>

      {/* Main Promotions Table */}
      <div key={statusFilter} className="admin-promotions__card admin-tab-pane">
        {loading ? (
          <div style={{ padding: '40px 20px' }}>
            <AdminState
              kind="empty"
              title="Đang tải danh sách khuyến mãi..."
              description="Vui lòng đợi trong giây lát khi hệ thống kết nối máy chủ."
            />
          </div>
        ) : errorMessage ? (
          <div style={{ padding: '40px 20px' }}>
            <AdminState
              kind="error"
              title="Không thể tải khuyến mãi"
              description={errorMessage}
            />
          </div>
        ) : filteredPromotions.length === 0 ? (
          <div style={{ padding: '40px 20px' }}>
            <AdminState
              kind="empty"
              title="Không tìm thấy mã khuyến mãi nào"
              description={promotions.length === 0 ? "Hiện tại chưa có mã ưu đãi nào được kích hoạt trên sàn DANASEA." : "Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái để xem các chương trình khác."}
              action={
                <AdminButton
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter('all');
                    setTypeFilter('all');
                    setCategoryFilter('all');
                  }}
                >
                  Xóa bộ lọc
                </AdminButton>
              }
            />
          </div>
        ) : (
          <div className="admin-promotions__table-container">
            <table className="admin-promotions__table offer-list">
              <thead>
                <tr>
                  <th>Mã ưu đãi & Phạm vi</th>
                  <th>Mức giảm</th>
                  <th>Tiến độ & Ngân sách</th>
                  <th>Thời hạn áp dụng</th>
                  <th>Trạng thái</th>
                  <th style={{ textAlign: 'center', width: '96px' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {paginatedPromotions.map((promo) => {
                  const status = promotionStatus(promo);
                  const isDepleted = isPromotionDepleted(promo);
                  const isBudgetDepleted = isPromotionBudgetDepleted(promo);
                  const isUsesDepleted =
                    promo.maxUses != null &&
                    promo.maxUses > 0 &&
                    promo.usedCount != null &&
                    promo.usedCount >= promo.maxUses;
                  const progressPct = usagePercent(promo);
                  const spentPct = budgetPercent(promo);
                  const spentAmt = promo.spentBudget ?? 0;

                  return (
                    <tr key={promo.id} className="admin-promotions__row">
                      {/* Code & Scope */}
                      <td data-label="">
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                          <span className="admin-promotions__code-chip">
                            <Tag size={14} aria-hidden="true" />
                            {promo.code}
                          </span>
                          {isCompensationOrPersonalVoucher(promo) ? (
                            <span className="admin-promotions__scope-badge admin-promotions__scope-badge--compensation">
                              <ShieldAlert size={12} aria-hidden="true" />
                              {promo.compensationDisruptionId ? 'Voucher bồi thường' : 'Voucher cá nhân'}
                            </span>
                          ) : null}
                          {promo.categoryId ? (
                            <span className="admin-promotions__scope-badge admin-promotions__scope-badge--category">
                              <Layers size={12} aria-hidden="true" />
                              Danh mục: {categoryNameById.get(promo.categoryId) || 'Danh mục đã chọn'}
                            </span>
                          ) : promo.serviceId ? (
                            <span className="admin-promotions__scope-badge admin-promotions__scope-badge--category" title={promo.serviceId}>
                              <Layers size={12} aria-hidden />
                              Dịch vụ: {formatDisplayCode(promo.serviceId, 'SRV')}
                            </span>
                          ) : promo.scope === 'VENDOR' ? (
                            <span className="admin-promotions__scope-badge admin-promotions__scope-badge--vendor">
                              <Store size={12} aria-hidden="true" />
                              {vendorNameById.get(promo.vendorId)
                                ? `Đối tác: ${vendorNameById.get(promo.vendorId)}`
                                : 'Theo đối tác'}
                            </span>
                          ) : !isCompensationOrPersonalVoucher(promo) && (
                            <span className="admin-promotions__scope-badge admin-promotions__scope-badge--global">
                              <Globe size={12} aria-hidden="true" />
                              Toàn bộ dịch vụ
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Discount Amount */}
                      <td data-label="Mức giảm">
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                          <span className="admin-promotions__discount-val">
                            {promo.discountType === 'FIXED'
                              ? `${promo.discountValue.toLocaleString('vi-VN')} ₫`
                              : `${promo.discountValue}%`}
                          </span>
                          <span className="admin-promotions__discount-type">
                            {promo.discountType === 'FIXED' ? 'Khấu trừ trực tiếp' : 'Chiết khấu đơn hàng'}
                          </span>
                          {((promo.minOrderAmount && promo.minOrderAmount > 0) ||
                            (promo.maxDiscountAmount && promo.maxDiscountAmount > 0)) && (
                            <span className="admin-promotions__sub-meta">
                              {[
                                promo.minOrderAmount && promo.minOrderAmount > 0
                                  ? `Đơn từ ${promo.minOrderAmount.toLocaleString('vi-VN')} ₫`
                                  : null,
                                promo.discountType === 'PERCENTAGE' &&
                                promo.maxDiscountAmount &&
                                promo.maxDiscountAmount > 0
                                  ? `Tối đa ${promo.maxDiscountAmount.toLocaleString('vi-VN')} ₫`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Usage & Budget Progress */}
                      <td data-label="Tiến độ & Ngân sách">
                        <div className="admin-promotions__usage">
                          <div className="admin-promotions__usage-text">
                            <span>
                              {promo.usedCount ?? '—'} / {promo.maxUses === null ? 'Không giới hạn' : `${promo.maxUses} lượt`}
                            </span>
                            {progressPct !== null && <span>{progressPct}%</span>}
                          </div>
                          {progressPct !== null && <div className="admin-promotions__progress-bar">
                            <div
                              className={`admin-promotions__progress-fill ${
                                isUsesDepleted || isDepleted ? 'admin-promotions__progress-fill--depleted' : ''
                              }`}
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>}

                          <div className="admin-promotions__budget-meta">
                            {promo.totalBudget != null && promo.totalBudget > 0 ? (
                              <>
                                <div className="admin-promotions__usage-text">
                                  <span>
                                    {spentAmt.toLocaleString('vi-VN')} / {promo.totalBudget.toLocaleString('vi-VN')} ₫
                                  </span>
                                  {spentPct !== null && <span>{spentPct}%</span>}
                                </div>
                                <div className="admin-promotions__progress-bar">
                                  <div
                                    className={`admin-promotions__progress-fill ${
                                      isBudgetDepleted
                                        ? 'admin-promotions__progress-fill--depleted'
                                        : 'admin-promotions__progress-fill--budget'
                                    }`}
                                    style={{ width: `${spentPct ?? 0}%` }}
                                  />
                                </div>
                              </>
                            ) : (
                              <span className="admin-promotions__sub-meta">
                                Đã chi: {spentAmt.toLocaleString('vi-VN')} ₫ · Không trần
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Date Range */}
                      <td data-label="Thời hạn">
                        <div className="admin-promotions__date-range">
                          <Calendar size={15} style={{ color: 'var(--admin-muted, #737373)' }} aria-hidden="true" />
                          <span className="admin-promotions__date">
                            {displayDate(promo.validFrom)} → {displayDate(promo.validTo)}
                          </span>
                        </div>
                      </td>

                      {/* Status Badge */}
                      <td data-label="Trạng thái" data-status={status}>
                        <AdminBadge tone={status === 'active' ? 'teal' : status === 'inactive' ? 'amber' : 'neutral'}>
                          {status === 'depleted' && isBudgetDepleted && !isUsesDepleted
                            ? 'Hết ngân sách'
                            : statusLabels[status]}
                        </AdminBadge>
                      </td>

                      {/* Actions */}
                      <td data-label="" style={{ textAlign: 'center' }}>
                        <div className="admin-promotions__actions">
                          {canAdminEditPromotion(promo) && (
                            <button
                              type="button"
                              className="admin-action-icon-btn admin-promotions__edit"
                              aria-label={`Chỉnh sửa mã ưu đãi ${promo.code}`}
                              title="Chỉnh sửa mã ưu đãi"
                              onClick={() => handleOpenEditDrawer(promo)}
                            >
                              <Pencil size={15} aria-hidden="true" />
                            </button>
                          )}
                          {status !== 'expired' && canAdminTogglePromotion(promo) && (
                            <button
                              type="button"
                              className={`admin-action-icon-btn ${promo.isActive ? 'admin-promotions__pause' : 'admin-promotions__play'}`}
                              aria-label={promo.isActive ? `Tạm tắt mã ưu đãi ${promo.code}` : `Kích hoạt mã ưu đãi ${promo.code}`}
                              title={promo.isActive ? 'Tạm tắt mã ưu đãi' : 'Kích hoạt lại mã ưu đãi'}
                              onClick={() => handleRequestToggle(promo)}
                            >
                              {promo.isActive ? (
                                <Pause size={15} aria-hidden="true" />
                              ) : (
                                <Play size={15} aria-hidden="true" />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!loading && !errorMessage && filteredPromotions.length > 0 && (
          <AdminPagination
            currentPage={activePage}
            totalPages={totalPages}
            totalRecords={filteredPromotions.length}
            pageSize={PAGE_SIZE}
            recordLabel="mã ưu đãi"
            onPageChange={setCurrentPage}
          />
        )}
      </div>

      {/* Floating Notice */}
      {outcomeUnknown && !isDrawerOpen && !pendingTogglePromo && (
        <p role="alert">Chưa xác định kết quả lưu. Hãy tải lại trang trước khi thao tác tiếp.</p>
      )}
      {!isDrawerOpen && <AdminNotice message={notice} onDismiss={() => setNotice(null)} />}

      {/* Create / Edit Drawer */}
      <AdminDialog
        open={isDrawerOpen}
        onClose={() => { if (!mutationLock.current) setIsDrawerOpen(false); }}
        variant="drawer"
        title={editingPromo ? `Chỉnh sửa mã ưu đãi: ${editingPromo.code}` : 'Tạo mã khuyến mãi'}
        description="Cấu hình phạm vi áp dụng, mức chiết khấu, hạn mức và thời gian triển khai cho khách hàng."
        footer={
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, width: '100%' }}>
            <AdminButton disabled={saving} onClick={() => setIsDrawerOpen(false)}>Hủy</AdminButton>
            <AdminButton variant="primary" loading={saving} disabled={saving || outcomeUnknown} onClick={() => handleSavePromotion()}>
              {editingPromo ? 'Lưu cấu hình mã' : 'Kích hoạt mã ưu đãi'}
            </AdminButton>
          </div>
        }
      >
        <form onSubmit={handleSavePromotion} className="admin-promotions__form">
          {outcomeUnknown && !formError && <p role="alert">Hãy tải lại trang để kiểm tra kết quả lưu trước đó.</p>}
          {formError && (
            <div style={{ padding: '10px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, color: '#991b1b', fontSize: 13, fontWeight: 500 }}>
              {formError}
            </div>
          )}

          {/* Promotion Code */}
          <div className="admin-promotions__form-group">
            <label className="admin-promotions__form-label">
              Mã ưu đãi (PROMO CODE) *
              <span className="admin-promotions__form-hint">Chữ hoa & số, không dấu cách</span>
            </label>
            <input
              type="text"
              className="admin-promotions__input admin-promotions__input--mono"
              placeholder="VD: DANASEA50, BIENXANH15"
              value={formData.code}
              onChange={(e) => setFormData(prev => ({ ...prev, code: e.target.value.toUpperCase() }))}
              disabled={Boolean(editingPromo)}
              required
            />
          </div>

          {/* Scope Selector */}
          <div className="admin-promotions__form-group">
            <label className="admin-promotions__form-label">
              Phạm vi áp dụng *
              <span className="admin-promotions__form-hint">
                {editingPromo ? sponsorLabel(editingPromo) + ' · Cố định sau khi tạo' : 'Sàn tài trợ · Toàn sàn hoặc một danh mục'}
              </span>
            </label>
            <div className="admin-promotions__type-buttons">
              <button
                type="button"
                className={`admin-promotions__type-btn ${
                  formData.targetScope === 'ALL' ? 'admin-promotions__type-btn--active' : ''
                }`}
                onClick={() => handleScopeChange('ALL')}
                disabled={Boolean(editingPromo)}
              >
                <Globe size={16} />
                {editingPromo?.serviceId ? 'Dịch vụ: ' + formatDisplayCode(editingPromo.serviceId, 'SRV') : 'Toàn sàn'}
              </button>
              <button
                type="button"
                className={`admin-promotions__type-btn ${
                  formData.targetScope === 'CATEGORY' ? 'admin-promotions__type-btn--active' : ''
                }`}
                onClick={() => handleScopeChange('CATEGORY')}
                disabled={Boolean(editingPromo)}
              >
                <Layers size={16} />
                Theo Danh mục
              </button>
            </div>
            {formData.targetScope === 'CATEGORY' && (
              <select
                aria-label="Chọn danh mục áp dụng mã ưu đãi"
                className="admin-promotions__select"
                style={{ width: '100%', height: 40, marginTop: 4, backgroundColor: '#ffffff' }}
                value={formData.categoryId}
                onChange={(e) => setFormData(prev => ({ ...prev, categoryId: e.target.value }))}
                disabled={Boolean(editingPromo)}
                required
              >
                <option value="">-- Chọn danh mục dịch vụ --</option>
                {activeCategories.map(cat => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
                {formData.categoryId &&
                  !activeCategories.some(c => c.id === formData.categoryId) && (
                    <option value={formData.categoryId}>
                      {categoryNameById.get(formData.categoryId) || formData.categoryId}
                    </option>
                  )}
              </select>
            )}
          </div>

          {/* Discount Type */}
          <div className="admin-promotions__form-group">
            <label className="admin-promotions__form-label">Loại hình chiết khấu *</label>
            <div className="admin-promotions__type-buttons">
              <button
                type="button"
                className={`admin-promotions__type-btn ${
                  formData.discountType === 'FIXED' ? 'admin-promotions__type-btn--active' : ''
                }`}
                onClick={() => handleTypeChange('FIXED')}
                disabled={Boolean(editingPromo)}
              >
                <Banknote size={16} />
                Cố định (VNĐ)
              </button>
              <button
                type="button"
                className={`admin-promotions__type-btn ${
                  formData.discountType === 'PERCENTAGE' ? 'admin-promotions__type-btn--active' : ''
                }`}
                onClick={() => handleTypeChange('PERCENTAGE')}
                disabled={Boolean(editingPromo)}
              >
                <Percent size={16} />
                Phần trăm (%)
              </button>
            </div>
            {editingPromo && (
              <span className="admin-promotions__form-hint">
                Mã code, phạm vi áp dụng và loại chiết khấu được giữ cố định sau khi tạo.
              </span>
            )}
          </div>

          {/* Discount Value with Quick Presets */}
          <div className="admin-promotions__form-group">
            <label className="admin-promotions__form-label">
              Mức giảm ({formData.discountType === 'FIXED' ? 'VNĐ' : '%'}) *
              <span className="admin-promotions__form-hint">
                {formData.discountType === 'PERCENTAGE' ? 'Khoảng từ 1% - 90%' : 'Số nguyên từ 1.000 VNĐ'}
              </span>
            </label>
            <AmountInput
              money={formData.discountType === 'FIXED'}
              className="admin-promotions__input"
              value={formData.discountValue}
              onChange={(e) => {
                let val = Number(e.target.value);
                if (formData.discountType === 'PERCENTAGE' && val > 90) val = 90;
                setFormData(prev => ({ ...prev, discountValue: val }));
              }}
              min={formData.discountType === 'PERCENTAGE' ? 1 : 1000}
              max={formData.discountType === 'PERCENTAGE' ? 90 : undefined}
              step={formData.discountType === 'PERCENTAGE' ? 1 : 1}
              required
            />

            {/* Quick Presets */}
            <div className="admin-promotions__presets">
              <span style={{ fontSize: 12, color: 'var(--admin-muted, #737373)', fontWeight: 600 }}>Chọn nhanh:</span>
              {formData.discountType === 'PERCENTAGE'
                ? [5, 10, 15, 20, 30, 50].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      className={`admin-promotions__preset-btn ${
                        formData.discountValue === pct ? 'admin-promotions__preset-btn--active' : ''
                      }`}
                      onClick={() => setFormData(prev => ({ ...prev, discountValue: pct }))}
                    >
                      {pct}%
                    </button>
                  ))
                : [20000, 50000, 100000, 200000, 500000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      className={`admin-promotions__preset-btn ${
                        formData.discountValue === amt ? 'admin-promotions__preset-btn--active' : ''
                      }`}
                      onClick={() => setFormData(prev => ({ ...prev, discountValue: amt }))}
                    >
                      {(amt / 1000).toLocaleString('vi-VN')}k
                    </button>
                  ))}
            </div>
          </div>

          {/* Min Order & Optional Percentage Cap */}
          <div className="admin-promotions__date-grid">
            <div className="admin-promotions__form-group">
              <label className="admin-promotions__form-label">
                Đơn tối thiểu (VNĐ){formData.discountType === 'FIXED' ? ' *' : ''}
              </label>
              <AmountInput
                className="admin-promotions__input"
                placeholder={formData.discountType === 'FIXED' ? 'Lớn hơn mức giảm' : 'Không giới hạn'}
                min={0}
                step={1}
                required={formData.discountType === 'FIXED'}
                value={formData.minOrderAmount}
                onChange={(e) => setFormData(prev => ({ ...prev, minOrderAmount: e.target.value }))}
              />
            </div>

            {formData.discountType === 'PERCENTAGE' && (
              <div className="admin-promotions__form-group">
                <label className="admin-promotions__form-label">
                  Giảm tối đa (VNĐ)
                </label>
                <AmountInput
                  className="admin-promotions__input"
                  placeholder="Không trần giảm"
                  min={1000}
                  step={1}
                  value={formData.maxDiscountAmount}
                  onChange={(e) => setFormData(prev => ({ ...prev, maxDiscountAmount: e.target.value }))}
                />
              </div>
            )}
          </div>

          {/* Max Uses & Max Uses Per User */}
          <div className="admin-promotions__date-grid">
            <div className="admin-promotions__form-group">
              <label className="admin-promotions__form-label">
                Giới hạn lượt dùng
                <span className="admin-promotions__form-hint">{editingPromo?.maxUses != null ? 'Tối thiểu 1' : 'Để trống nếu không giới hạn'}</span>
              </label>
              <input
                type="number"
                className="admin-promotions__input"
                value={formData.maxUses ?? ''}
                placeholder={editingPromo?.maxUses != null ? 'Tối thiểu 1' : 'Không giới hạn'}
                onChange={(e) => {
                  const maxUses = e.target.value === '' ? null : e.target.valueAsNumber;
                  setFormData(prev => ({ ...prev, maxUses }));
                }}
                min={1}
                required={editingPromo?.maxUses != null}
              />
            </div>

            <div className="admin-promotions__form-group">
              <label className="admin-promotions__form-label">
                Lượt mỗi khách
                <span className="admin-promotions__form-hint">Trống = không giới hạn</span>
              </label>
              <input
                type="number"
                className="admin-promotions__input"
                placeholder="Không giới hạn"
                min={1}
                step={1}
                value={formData.maxUsesPerUser ?? ''}
                onChange={(e) => setFormData(prev => ({ ...prev, maxUsesPerUser: e.target.value }))}
              />
            </div>
          </div>

          {/* Hard Budget Cap & Exposure Preview */}
          <div className="admin-promotions__form-group">
            <label className="admin-promotions__form-label">
              Ngân sách tối đa (VNĐ)
              <span className="admin-promotions__form-hint">
                {editingPromo
                  ? `Đã chi: ${(editingPromo.spentBudget ?? 0).toLocaleString('vi-VN')} ₫ · Trống = bỏ trần`
                  : 'Trống = không trần (khuyến nghị đặt trần)'}
              </span>
            </label>
            <AmountInput
              className="admin-promotions__input"
              placeholder="Không giới hạn ngân sách"
              min={1000}
              step={1}
              value={formData.totalBudget ?? ''}
              onChange={(e) => setFormData(prev => ({ ...prev, totalBudget: e.target.value }))}
            />
            <div className="admin-promotions__presets">
              <span style={{ fontSize: 12, color: 'var(--admin-muted, #737373)', fontWeight: 600 }}>Chọn nhanh:</span>
              {[2000000, 5000000, 10000000, 20000000, 50000000].map((budgetAmt) => (
                <button
                  key={budgetAmt}
                  type="button"
                  className={`admin-promotions__preset-btn ${
                    Number(formData.totalBudget) === budgetAmt ? 'admin-promotions__preset-btn--active' : ''
                  }`}
                  onClick={() => setFormData(prev => ({ ...prev, totalBudget: String(budgetAmt) }))}
                >
                  {(budgetAmt / 1_000_000).toLocaleString('vi-VN')}tr
                </button>
              ))}
              {formData.totalBudget && (
                <button
                  type="button"
                  className="admin-promotions__preset-btn"
                  onClick={() => setFormData(prev => ({ ...prev, totalBudget: '' }))}
                >
                  Bỏ trần
                </button>
              )}
            </div>
          </div>

          {/* Date Range */}
          <div className="admin-promotions__form-group">
            <label className="admin-promotions__form-label">Thời gian hiệu lực (giờ Việt Nam UTC+7)</label>
            <div className="admin-promotions__date-grid">
              <div>
                <span style={{ fontSize: 12, color: 'var(--admin-muted, #737373)', display: 'block', marginBottom: 4 }}>
                  Từ ngày (00:00 +07:00)
                </span>
                <input
                  type="date"
                  className="admin-promotions__input"
                  value={formData.validFrom}
                  onChange={(e) => handleValidFromChange(e.target.value)}
                  required
                />
              </div>
              <div>
                <span style={{ fontSize: 12, color: 'var(--admin-muted, #737373)', display: 'block', marginBottom: 4 }}>
                  Đến ngày (23:59 +07:00)
                </span>
                <input
                  type="date"
                  className="admin-promotions__input"
                  value={formData.validTo}
                  min={formData.validFrom || undefined}
                  onChange={(e) => setFormData(prev => ({ ...prev, validTo: e.target.value }))}
                  required
                />
              </div>
            </div>
          </div>

          {/* Toggle Active */}
          <div className="admin-promotions__toggle-card">
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--admin-ink, #171717)' }}>
                Kích hoạt ngay chương trình
              </div>
              <div style={{ fontSize: 12, color: 'var(--admin-muted, #737373)' }}>
                Cho phép khách hàng nhập và sử dụng mã ngay tại giỏ hàng
              </div>
            </div>
            <input
              type="checkbox"
              className="admin-promotions__checkbox"
              checked={formData.isActive}
              onChange={(e) => setFormData(prev => ({ ...prev, isActive: e.target.checked }))}
            />
          </div>
        </form>
      </AdminDialog>

      {/* Toggle Status Confirmation Modal */}
      <AdminDialog
        open={Boolean(pendingTogglePromo)}
        onClose={() => { if (!mutationLock.current) setPendingTogglePromo(null); }}
        variant="modal"
        title={pendingTogglePromo?.isActive ? 'Tạm dừng mã khuyến mãi?' : 'Kích hoạt lại mã khuyến mãi?'}
        footer={
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, width: '100%' }}>
            <AdminButton disabled={saving} onClick={() => setPendingTogglePromo(null)}>Hủy bỏ</AdminButton>
            <AdminButton
              variant={pendingTogglePromo?.isActive ? 'danger' : 'primary'}
              loading={saving} disabled={saving || outcomeUnknown}
              onClick={handleConfirmToggle}
            >
              {pendingTogglePromo?.isActive ? 'Xác nhận tạm dừng' : 'Kích hoạt lại'}
            </AdminButton>
          </div>
        }
      >
        <div style={{ fontSize: 14, color: 'var(--admin-body, #262626)', lineHeight: 1.6, padding: '8px 0' }}>
          {toggleError && <p role="alert" className="text-rose-700">{toggleError}</p>}
          {pendingTogglePromo?.isActive ? (
            <>
              Bạn có chắc chắn muốn tạm dừng mã ưu đãi <strong>{pendingTogglePromo?.code}</strong>? Sau khi tạm dừng, khách hàng sẽ không thể áp dụng mã này khi đặt dịch vụ.
            </>
          ) : (
            <>
              Bạn có muốn kích hoạt lại mã ưu đãi <strong>{pendingTogglePromo?.code}</strong>? Khách hàng sẽ có thể tiếp tục áp dụng mã này nếu vẫn còn trong thời hạn hiệu lực.
            </>
          )}
        </div>
      </AdminDialog>
    </div>
  );
}

export default AdminPromotions;
