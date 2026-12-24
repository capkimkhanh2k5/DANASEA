import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  MoreVertical,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  adminFlashSaleService,
  getAdminFlashSaleError,
  translateFlashSaleIssueCode,
} from '../../../services/adminFlashSaleService';
import { adminVendorService } from '../../../services/adminVendorService';
import { adminServiceApprovalService } from '../../../services/adminServiceApprovalService';
import { adminSettingService } from '../../../services/adminSettingService';
import type {
  AdminFlashSaleDetail,
  FlashSaleEligibleOption,
  FlashSalePolicy,
  FlashSalePreviewResponse,
} from '../../../types/adminFlashSale';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import {
  AdminButton,
  AdminFilterTabs,
  AdminNotice,
  AdminPagination,
} from '../../../components/admin/AdminWorkspace';
import { AdminDialog } from '../../../components/admin/AdminDialog';
import { copyAdminDisplayCode } from '../../../components/admin/adminDisplayCopy';
import { formatDisplayCode } from '../../../utils/displayCode';
import {
  buildDefaultFlashSaleForm,
  buildEmptyGlobalPolicyForm,
  buildEmptyPolicyForm,
  buildFormFromDetail,
  countActionableMissingPolicyCampaigns,
  evaluateDraftSubmissionGate,
  filterFlashSaleItems,
  FLASH_SALE_STATUS_META,
  formatPackageLabel,
  formatPriceWithUnit,
  formatVnDateTime,
  formatVnd,
  getCampaignDisplayCode,
  getEnabledTimeWindowStatus,
  getFinancialUnavailableReason,
  getLifecycleCapabilities,
  getOptionDisplayCode,
  getPreviewFingerprint,
  getSafeRemainingBudget,
  getSafeRemainingQuota,
  getServiceDisplayCode,
  getTimeWindowMeta,
  groupEligibleOptionsByService,
  parseGlobalRatioPercent,
  validateFlashSaleForm,
  validateGlobalSubsidyPolicyForm,
  validatePolicyForm,
  vnDateTimeLocalToIso,
  type FlashSaleDisplayItem,
  type FlashSaleFormState,
  type FlashSaleStatusFilter,
  type GlobalSubsidyPolicyFormState,
  type PolicyFormState,
} from './flashSalesModel';
import './AdminFlashSales.css';

type LifecycleActionKind = 'activate' | 'cancel' | 'delete';

function DisplayCodeCopy({
  copyKey,
  code,
  copiedKey,
  onCopy,
  inline = false,
}: {
  copyKey: string;
  code: string;
  copiedKey: string | null;
  onCopy: (key: string, displayCode: string) => void;
  inline?: boolean;
}) {
  const copied = copiedKey === copyKey;
  return (
    <span className="admin-flash-sales__code-row" onClick={e => e.stopPropagation()}>
      <span
        className={`admin-flash-sales__code-chip ${inline ? 'admin-flash-sales__code-chip--inline' : ''
          }`}
      >
        {code}
      </span>
      <button
        type="button"
        className={`admin-flash-sales__copy-btn ${copied ? 'admin-flash-sales__copy-btn--copied' : ''
          }`}
        aria-label={copied ? `Đã sao chép mã ${code}` : `Sao chép mã ${code}`}
        data-tooltip={copied ? 'Đã sao chép' : 'Sao chép mã'}
        onClick={e => {
          e.stopPropagation();
          onCopy(copyKey, code);
        }}
      >
        {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
      </button>
      {copied && (
        <span className="admin-flash-sales__copied-tag" role="status">
          Đã sao chép
        </span>
      )}
    </span>
  );
}

export function AdminFlashSales() {
  const [details, setDetails] = useState<AdminFlashSaleDetail[]>([]);
  const [isTruncated, setIsTruncated] = useState(false);
  const [eligibleOptions, setEligibleOptions] = useState<FlashSaleEligibleOption[]>([]);
  const [vendorCodes, setVendorCodes] = useState<Map<string, string>>(() => new Map());
  const [vendorMap, setVendorMap] = useState<Map<string, string>>(() => new Map());
  const [serviceInfoMap, setServiceInfoMap] = useState<Map<string, { name: string; vendorId: string }>>(() => new Map());

  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<FlashSaleStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyCode = useCallback(async (key: string, displayCode: string) => {
    const ok = await copyAdminDisplayCode(displayCode);
    if (!ok) {
      setNotice('Không thể sao chép mã vào bộ nhớ tạm.');
      return;
    }
    setCopiedKey(key);
    if (copyTimerRef.current) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey(prev => (prev === key ? null : prev));
    }, 1800);
  }, []);

  // Detail Drawer
  const [detailTargetId, setDetailTargetId] = useState<string | null>(null);
  const [detailRefreshing, setDetailRefreshing] = useState(false);

  // Create / Edit Drawer
  const [formDrawerOpen, setFormDrawerOpen] = useState(false);
  const [editingDetail, setEditingDetail] = useState<AdminFlashSaleDetail | null>(null);
  const [serviceFilterQuery, setServiceFilterQuery] = useState('');
  const [formState, setFormState] = useState<FlashSaleFormState>(() => buildDefaultFlashSaleForm());
  const [formError, setFormError] = useState<string | null>(null);

  // Live Preview with stale-response guard
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewResponse, setPreviewResponse] = useState<FlashSalePreviewResponse | null>(null);
  const [previewFingerprint, setPreviewFingerprint] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<{ message: string; code?: string } | null>(null);
  const [previewRefreshNonce, setPreviewRefreshNonce] = useState(0);
  const previewRequestSeq = useRef(0);

  // Lifecycle Confirm Modal
  const [confirmAction, setConfirmAction] = useState<{
    kind: LifecycleActionKind;
    item: FlashSaleDisplayItem;
  } | null>(null);
  const [isMutating, setIsMutating] = useState(false);

  // Row Three-Dots Action Menu Portal
  const [openMenuState, setOpenMenuState] = useState<{
    flashSaleId: string;
    top: number;
    left: number;
    direction: 'down' | 'up';
  } | null>(null);
  const actionMenuRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);

  // Subsidy Policy Drawer
  const [policyDrawerOpen, setPolicyDrawerOpen] = useState(false);
  const [selectedPolicyVendorId, setSelectedPolicyVendorId] = useState('');
  const [vendorPolicies, setVendorPolicies] = useState<FlashSalePolicy[]>([]);
  const [loadingPolicies, setLoadingPolicies] = useState(false);
  const [policyListError, setPolicyListError] = useState<string | null>(null);
  const [platformConfigRate, setPlatformConfigRate] = useState<string | null>(null);
  const [platformMaxRatioConfigured, setPlatformMaxRatioConfigured] = useState<boolean>(false);
  const [policyForm, setPolicyForm] = useState<PolicyFormState>(() => buildEmptyPolicyForm(''));
  const [policyFormError, setPolicyFormError] = useState<string | null>(null);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [globalPolicyForm, setGlobalPolicyForm] = useState<GlobalSubsidyPolicyFormState>(() =>
    buildEmptyGlobalPolicyForm()
  );
  const [globalPolicyError, setGlobalPolicyError] = useState<string | null>(null);
  const [savingGlobalPolicy, setSavingGlobalPolicy] = useState(false);

  const loadWorkspaceData = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setErrorMessage(null);

    const [salesRes, optionsRes, vendorsRes, servicesRes] = await Promise.allSettled([
      adminFlashSaleService.listAllFlashSales(signal),
      adminFlashSaleService.listAllEligibleServices(signal),
      adminVendorService.getVendors({ page: 0, size: 100 }),
      adminServiceApprovalService.getAdminServices(),
    ]);

    if (signal?.aborted) return;

    if (salesRes.status === 'rejected') {
      const mapped = getAdminFlashSaleError(salesRes.reason, 'Không thể tải danh sách Flash Sale.');
      setErrorMessage(mapped.message);
      setLoading(false);
      return;
    }

    setDetails(salesRes.value.items);
    setIsTruncated(salesRes.value.isTruncated);

    const nextVendorMap = new Map<string, string>();
    const nextVendorCodes = new Map<string, string>();
    if (vendorsRes.status === 'fulfilled' && vendorsRes.value?.content) {
      vendorsRes.value.content.forEach(v => {
        if (v.vendorCode) nextVendorCodes.set(v.id, v.vendorCode);
        if (v.id && v.businessName) {
          nextVendorMap.set(v.id, v.businessName);
        }
      });
    }
    setVendorMap(nextVendorMap);
    setVendorCodes(nextVendorCodes);

    const nextServiceMap = new Map<string, { name: string; vendorId: string }>();
    if (servicesRes.status === 'fulfilled' && Array.isArray(servicesRes.value)) {
      servicesRes.value.forEach(s => {
        if (s.id && s.name) {
          nextServiceMap.set(s.id, { name: s.name, vendorId: s.vendorId });
        }
      });
    }
    setServiceInfoMap(nextServiceMap);

    if (optionsRes.status === 'fulfilled') {
      setEligibleOptions(optionsRes.value);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadWorkspaceData(controller.signal);
    return () => controller.abort();
  }, [loadWorkspaceData]);

  const optionByKey = useMemo(() => {
    const map = new Map<string, FlashSaleEligibleOption>();
    eligibleOptions.forEach(opt => {
      map.set(`${opt.serviceId}::${opt.optionId}`, opt);
    });
    return map;
  }, [eligibleOptions]);

  const serviceGroups = useMemo(
    () => groupEligibleOptionsByService(eligibleOptions, vendorMap),
    [eligibleOptions, vendorMap]
  );

  const filteredServiceGroups = useMemo(() => {
    const q = serviceFilterQuery.trim().toLocaleLowerCase('vi');
    if (!q) return serviceGroups;
    return serviceGroups.filter(
      g =>
        g.serviceName.toLocaleLowerCase('vi').includes(q) ||
        g.vendorName.toLocaleLowerCase('vi').includes(q) ||
        g.serviceCode.toLocaleLowerCase('vi').includes(q)
    );
  }, [serviceGroups, serviceFilterQuery]);

  const selectedServiceOptions = useMemo(() => {
    const group = serviceGroups.find(g => g.serviceId === formState.serviceId);
    return group?.options ?? [];
  }, [serviceGroups, formState.serviceId]);

  const displayItems = useMemo<FlashSaleDisplayItem[]>(() => {
    return details.map(detail => {
      const fs = detail.flashSale;
      const opt = optionByKey.get(`${fs.serviceId}::${fs.optionId}`);
      const srvMeta = serviceInfoMap.get(fs.serviceId);
      const vendorId = opt?.vendorId ?? srvMeta?.vendorId;
      const vendorName = vendorId
        ? vendorMap.get(vendorId) ?? `Đối tác #${formatDisplayCode(vendorId, 'VEN')}`
        : undefined;
      const campaignCode = getCampaignDisplayCode(fs);
      const serviceCode = getServiceDisplayCode(fs.serviceId, fs.serviceCode ?? opt?.serviceCode);
      const optionCode = getOptionDisplayCode(fs.optionId, fs.optionCode ?? opt?.optionCode);
      const serviceName = opt?.name ?? srvMeta?.name ?? `Dịch vụ ${serviceCode}`;
      const referencePrice =
        detail.financialPreview?.originalUnitPrice ??
        fs.originalUnitPrice ??
        opt?.price ??
        null;

      return {
        detail,
        serviceName,
        campaignCode,
        serviceCode,
        optionCode,
        optionType: opt?.optionType ?? null,
        optionName: opt?.optionName ?? null,
        pricingUnit: opt?.pricingUnit ?? '',
        vendorId,
        vendorName,
        image: opt?.image ?? null,
        referencePrice,
      };
    });
  }, [details, optionByKey, serviceInfoMap, vendorMap]);

  const budgetSummary = useMemo(() => {
    const totalBudget = displayItems.reduce((sum, i) => sum + (Number(i.detail.flashSale.budget) || 0), 0);
    const totalConsumed = displayItems.reduce((sum, i) => sum + (Number(i.detail.usage?.consumedBudget) || 0), 0);
    return {
      loadedCount: displayItems.length,
      totalBudget,
      totalConsumed,
      missingPolicyActionable: countActionableMissingPolicyCampaigns(details),
    };
  }, [displayItems, details]);

  const statusCounts = useMemo(() => ({
    all: displayItems.length,
    ENABLED: displayItems.filter(i => i.detail.flashSale.status === 'ENABLED').length,
    DRAFT: displayItems.filter(i => i.detail.flashSale.status === 'DRAFT').length,
    CANCELLED: displayItems.filter(i => i.detail.flashSale.status === 'CANCELLED').length,
  }), [displayItems]);

  const filteredItems = useMemo(
    () => filterFlashSaleItems(displayItems, searchQuery, statusFilter),
    [displayItems, searchQuery, statusFilter]
  );

  const PAGE_SIZE = 8;
  const totalPages = Math.ceil(filteredItems.length / PAGE_SIZE) || 1;
  const activePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedItems = useMemo(() => {
    const start = (activePage - 1) * PAGE_SIZE;
    return filteredItems.slice(start, start + PAGE_SIZE);
  }, [filteredItems, activePage]);

  const selectedDetailItem = useMemo(
    () => displayItems.find(i => i.detail.flashSale.id === detailTargetId) ?? null,
    [displayItems, detailTargetId]
  );

  const desiredPreviewFingerprint = useMemo(
    () =>
      formDrawerOpen
        ? getPreviewFingerprint(formState.serviceId, formState.optionId, formState.unitSubsidy)
        : null,
    [formDrawerOpen, formState.serviceId, formState.optionId, formState.unitSubsidy]
  );

  const livePreviewPayload = useMemo(() => {
    if (!formDrawerOpen) return null;
    const subsidy = Number(formState.unitSubsidy);
    if (!formState.serviceId || !formState.optionId || !formState.unitSubsidy.trim() || !Number.isFinite(subsidy) || subsidy <= 0) {
      return null;
    }
    return {
      serviceId: formState.serviceId,
      optionId: formState.optionId,
      unitSubsidy: subsidy,
    };
  }, [formDrawerOpen, formState.serviceId, formState.optionId, formState.unitSubsidy]);

  useEffect(() => {
    if (!formDrawerOpen || !desiredPreviewFingerprint || !livePreviewPayload) {
      setPreviewLoading(false);
      setPreviewResponse(null);
      setPreviewFingerprint(null);
      setPreviewError(null);
      return;
    }

    const seq = ++previewRequestSeq.current;
    const controller = new AbortController();
    setPreviewLoading(true);
    setPreviewError(null);

    const timer = window.setTimeout(() => {
      adminFlashSaleService
        .previewFlashSale(livePreviewPayload, controller.signal)
        .then(res => {
          if (seq !== previewRequestSeq.current || controller.signal.aborted) return;
          setPreviewResponse(res);
          setPreviewFingerprint(desiredPreviewFingerprint);
          setPreviewError(null);
          setPreviewLoading(false);
        })
        .catch(err => {
          if (seq !== previewRequestSeq.current || controller.signal.aborted) return;
          const mapped = getAdminFlashSaleError(
            err,
            'Không thể tính xem trước tài chính cho cấu hình này.'
          );
          setPreviewResponse(null);
          setPreviewFingerprint(desiredPreviewFingerprint);
          setPreviewError({ message: mapped.message, code: mapped.code });
          setPreviewLoading(false);
        });
    }, 240);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    formDrawerOpen,
    desiredPreviewFingerprint,
    livePreviewPayload,
    previewRefreshNonce,
  ]);

  const vendorChoices = useMemo(() => {
    const ids = new Map<string, string>();
    vendorMap.forEach((name, id) => ids.set(id, name));
    eligibleOptions.forEach(opt => {
      if (opt.vendorId && !ids.has(opt.vendorId)) {
        ids.set(opt.vendorId, `Đối tác #${formatDisplayCode(opt.vendorId, 'VEN')}`);
      }
    });
    return Array.from(ids.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }, [vendorMap, eligibleOptions]);

  const loadVendorPolicies = useCallback(async (vendorId: string, signal?: AbortSignal) => {
    if (!vendorId) {
      setVendorPolicies([]);
      return;
    }
    setLoadingPolicies(true);
    setPolicyListError(null);
    try {
      const list = await adminFlashSaleService.listCommissionPolicies(vendorId, signal);
      if (signal?.aborted) return;
      setVendorPolicies(list);
    } catch (err) {
      if (signal?.aborted) return;
      setPolicyListError(getAdminFlashSaleError(err, 'Không thể tải lịch sử chính sách trợ giá.').message);
      setVendorPolicies([]);
    } finally {
      if (!signal?.aborted) setLoadingPolicies(false);
    }
  }, []);

  useEffect(() => {
    if (!policyDrawerOpen || !selectedPolicyVendorId) return;
    const controller = new AbortController();
    loadVendorPolicies(selectedPolicyVendorId, controller.signal);
    return () => controller.abort();
  }, [policyDrawerOpen, selectedPolicyVendorId, loadVendorPolicies]);

  const openPolicyDrawer = async (preferredVendorId?: string) => {
    const fallbackVendor = preferredVendorId || vendorChoices[0]?.id || '';
    setSelectedPolicyVendorId(fallbackVendor);
    setPolicyFormError(null);
    setGlobalPolicyError(null);
    setPlatformConfigRate(null);
    setPlatformMaxRatioConfigured(false);
    setPolicyForm(buildEmptyPolicyForm(fallbackVendor, null));
    setGlobalPolicyForm(buildEmptyGlobalPolicyForm());
    setPolicyDrawerOpen(true);

    try {
      const configs = await adminSettingService.getSystemConfigs();
      const rateCfg = configs.find(c => c.key.toUpperCase() === 'PLATFORM_COMMISSION_RATE');
      const maxRatioCfg = configs.find(c => c.key.toUpperCase() === 'FLASH_SALE_MAX_SUBSIDY_RATIO');
      const unitCostCfg = configs.find(c => c.key.toUpperCase() === 'FLASH_SALE_ESTIMATED_UNIT_COST');
      const minMarginCfg = configs.find(c => c.key.toUpperCase() === 'FLASH_SALE_MINIMUM_UNIT_MARGIN');
      const resolvedRate = rateCfg?.value?.trim() || null;
      const parsedMaxRatio = parseGlobalRatioPercent(maxRatioCfg?.value);
      setPlatformConfigRate(resolvedRate);
      setPlatformMaxRatioConfigured(Boolean(parsedMaxRatio));
      setGlobalPolicyForm({
        maxRatioPercent: parsedMaxRatio,
        unitCost: unitCostCfg?.value?.trim() || '0',
        minimumMargin: minMarginCfg?.value?.trim() || '0',
      });
      if (resolvedRate) {
        setPolicyForm(prev =>
          prev.ratePercent ? prev : { ...prev, ratePercent: resolvedRate }
        );
      }
    } catch {
      // Giữ trạng thái trống khi chưa đọc được cấu hình hệ thống
    }
  };

  const openCreateDrawer = () => {
    const firstGroup = serviceGroups[0];
    const firstOpt = firstGroup?.options[0];
    setEditingDetail(null);
    setServiceFilterQuery('');
    setFormState(buildDefaultFlashSaleForm(firstOpt));
    setFormError(null);
    setPreviewResponse(null);
    setPreviewFingerprint(null);
    setPreviewError(null);
    setFormDrawerOpen(true);
  };

  const openEditDrawer = (detail: AdminFlashSaleDetail) => {
    if (detail.flashSale.status !== 'DRAFT') return;
    setEditingDetail(detail);
    setServiceFilterQuery('');
    setFormState(buildFormFromDetail(detail));
    setFormError(null);
    setPreviewResponse(null);
    setPreviewFingerprint(null);
    setPreviewError(null);
    setFormDrawerOpen(true);
  };

  const handleRefreshSingleDetail = async (id: string) => {
    if (detailRefreshing) return;
    setDetailRefreshing(true);
    try {
      const updated = await adminFlashSaleService.getFlashSaleDetail(id);
      setDetails(prev => prev.map(d => (d.flashSale.id === id ? updated : d)));
      setNotice('Đã cập nhật dữ liệu chiến dịch mới nhất.');
    } catch (err) {
      setNotice(getAdminFlashSaleError(err, 'Không thể làm mới chi tiết chiến dịch.').message);
    } finally {
      setDetailRefreshing(false);
    }
  };

  const handleToggleRowMenu = (item: FlashSaleDisplayItem, e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const id = item.detail.flashSale.id;
    if (openMenuState?.flashSaleId === id) {
      setOpenMenuState(null);
      return;
    }

    menuTriggerRef.current = e.currentTarget;
    const rect = e.currentTarget.getBoundingClientRect();
    const MENU_WIDTH = 188;
    const status = item.detail.flashSale.status;
    const estHeight = status === 'DRAFT' ? 210 : status === 'ENABLED' ? 104 : 50;
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUp = spaceBelow < estHeight + 12 && spaceAbove > spaceBelow;
    const top = openUp
      ? Math.max(8, rect.top - estHeight - 6)
      : Math.min(window.innerHeight - estHeight - 8, rect.bottom + 6);
    const left = Math.max(8, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8));

    setOpenMenuState({
      flashSaleId: id,
      top,
      left,
      direction: openUp ? 'up' : 'down',
    });
  };

  useEffect(() => {
    if (!openMenuState) return;

    const rafId = window.requestAnimationFrame(() => {
      actionMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    });

    const handlePointerDown = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (actionMenuRef.current?.contains(target)) return;
      if (target?.closest('.admin-flash-sales__more-btn')) return;
      setOpenMenuState(null);
    };

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setOpenMenuState(null);
        menuTriggerRef.current?.focus();
        return;
      }
      if (!actionMenuRef.current) return;
      const items = Array.from(
        actionMenuRef.current.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
      );
      if (items.length === 0) return;
      const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        items[(currentIdx + 1) % items.length]?.focus();
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        items[(currentIdx - 1 + items.length) % items.length]?.focus();
      } else if (ev.key === 'Home') {
        ev.preventDefault();
        items[0]?.focus();
      } else if (ev.key === 'End') {
        ev.preventDefault();
        items[items.length - 1]?.focus();
      }
    };

    const closeOnViewportChange = () => {
      setOpenMenuState(null);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', closeOnViewportChange, true);
    window.addEventListener('resize', closeOnViewportChange);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', closeOnViewportChange, true);
      window.removeEventListener('resize', closeOnViewportChange);
    };
  }, [openMenuState]);

  const handleSubmitCampaign = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isMutating) return;

    const validation = validateFlashSaleForm(formState);
    if (!validation.valid || !validation.payload) {
      setFormError(validation.error);
      return;
    }

    const submitGate = evaluateDraftSubmissionGate({
      form: formState,
      previewLoading,
      desiredFingerprint: desiredPreviewFingerprint,
      settledFingerprint: previewFingerprint,
      previewResponse,
      previewErrorCode: previewError?.code,
    });
    if (!submitGate.canSubmit) {
      setFormError(
        submitGate.reason ||
        previewError?.message ||
        'Cấu hình hiện tại chưa hợp lệ để lưu bản nháp.'
      );
      return;
    }

    setFormError(null);
    setIsMutating(true);
    try {
      if (editingDetail) {
        const updated = await adminFlashSaleService.updateFlashSale(
          editingDetail.flashSale.id,
          validation.payload
        );
        setDetails(prev =>
          prev.map(d => (d.flashSale.id === editingDetail.flashSale.id ? updated : d))
        );
        setNotice('Đã lưu cập nhật bản nháp Flash Sale.');
      } else {
        const created = await adminFlashSaleService.createFlashSale(validation.payload);
        setDetails(prev => [created, ...prev]);
        setNotice('Đã tạo bản nháp Flash Sale mới.');
      }
      setFormDrawerOpen(false);
    } catch (err) {
      const mapped = getAdminFlashSaleError(
        err,
        editingDetail ? 'Không thể cập nhật bản nháp.' : 'Không thể tạo chiến dịch Flash Sale.',
        true
      );
      setFormError(mapped.message);
      if (mapped.outcomeUnknown) {
        await loadWorkspaceData();
      }
    } finally {
      setIsMutating(false);
    }
  };

  const handleConfirmLifecycle = async () => {
    if (!confirmAction || isMutating) return;
    const { kind, item } = confirmAction;
    const id = item.detail.flashSale.id;
    setIsMutating(true);
    try {
      if (kind === 'activate') {
        const updated = await adminFlashSaleService.activateFlashSale(id);
        setDetails(prev => prev.map(d => (d.flashSale.id === id ? updated : d)));
        setNotice(`Đã kích hoạt chiến dịch cho "${item.serviceName}".`);
      } else if (kind === 'cancel') {
        const updated = await adminFlashSaleService.cancelFlashSale(id);
        setDetails(prev => prev.map(d => (d.flashSale.id === id ? updated : d)));
        setNotice(`Đã hủy chiến dịch "${item.serviceName}".`);
      } else if (kind === 'delete') {
        await adminFlashSaleService.deleteFlashSale(id);
        setDetails(prev => prev.filter(d => d.flashSale.id !== id));
        if (detailTargetId === id) setDetailTargetId(null);
        setNotice(`Đã xóa bản nháp "${item.serviceName}".`);
      }
      setConfirmAction(null);
    } catch (err) {
      const mapped = getAdminFlashSaleError(err, 'Không thể thực hiện thao tác trên chiến dịch.', true);
      setNotice(mapped.message);
      setConfirmAction(null);
      if (mapped.outcomeUnknown) {
        await loadWorkspaceData();
      }
    } finally {
      setIsMutating(false);
    }
  };

  const handleSaveGlobalPolicy = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingGlobalPolicy) return;
    const validation = validateGlobalSubsidyPolicyForm(globalPolicyForm);
    if (!validation.valid || !validation.payload) {
      setGlobalPolicyError(validation.error);
      return;
    }

    setGlobalPolicyError(null);
    setSavingGlobalPolicy(true);
    try {
      await Promise.all([
        adminSettingService.updateSystemConfig('FLASH_SALE_MAX_SUBSIDY_RATIO', {
          value: validation.payload.maxSubsidyRatio,
          description: 'Default maximum Flash Sale subsidy ratio relative to commission (0 to 1)',
        }),
        adminSettingService.updateSystemConfig('FLASH_SALE_ESTIMATED_UNIT_COST', {
          value: validation.payload.unitCost,
          description: 'Default estimated platform unit cost for Flash Sale (VND)',
        }),
        adminSettingService.updateSystemConfig('FLASH_SALE_MINIMUM_UNIT_MARGIN', {
          value: validation.payload.minimumMargin,
          description: 'Default minimum retained platform unit margin for Flash Sale (VND)',
        }),
      ]);
      setPlatformMaxRatioConfigured(true);
      setNotice('Đã lưu cấu hình trợ giá mặc định toàn sàn.');
      await loadWorkspaceData();
      if (formDrawerOpen) {
        setPreviewRefreshNonce(n => n + 1);
      }
    } catch (err) {
      setGlobalPolicyError(
        getAdminFlashSaleError(err, 'Không thể lưu cấu hình trợ giá toàn sàn.', true).message
      );
    } finally {
      setSavingGlobalPolicy(false);
    }
  };

  const handleSavePolicy = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingPolicy) return;
    const validation = validatePolicyForm(policyForm);
    if (!validation.valid || !validation.payload) {
      setPolicyFormError(validation.error);
      return;
    }

    setPolicyFormError(null);
    setSavingPolicy(true);
    try {
      const saved = await adminFlashSaleService.createCommissionPolicy(validation.payload);
      setVendorPolicies(prev => [saved, ...prev.filter(p => p.id !== saved.id)]);
      setPolicyForm(buildEmptyPolicyForm(saved.vendorId, platformConfigRate));
      setNotice(
        `Đã lưu chính sách trợ giá mức ${saved.version} cho ${vendorMap.get(saved.vendorId) ?? formatDisplayCode(saved.vendorId, 'VEN')}.`
      );
      await loadWorkspaceData();
      if (formDrawerOpen) {
        setPreviewRefreshNonce(n => n + 1);
      }
    } catch (err) {
      setPolicyFormError(
        getAdminFlashSaleError(err, 'Không thể lưu chính sách trợ giá đối tác.', true).message
      );
    } finally {
      setSavingPolicy(false);
    }
  };

  const currentFormOption = useMemo(
    () => optionByKey.get(`${formState.serviceId}::${formState.optionId}`) ?? null,
    [optionByKey, formState.serviceId, formState.optionId]
  );

  const [formClockMs, setFormClockMs] = useState<number>(0);

  useEffect(() => {
    if (!formDrawerOpen) return;
    setFormClockMs(Date.now());
  }, [formDrawerOpen, formState.endsAtLocal, previewRefreshNonce]);

  const draftGate = useMemo(
    () =>
      evaluateDraftSubmissionGate({
        form: formState,
        previewLoading,
        desiredFingerprint: desiredPreviewFingerprint,
        settledFingerprint: previewFingerprint,
        previewResponse,
        previewErrorCode: previewError?.code,
        nowMs: formClockMs || undefined,
      }),
    [
      formState,
      previewLoading,
      desiredPreviewFingerprint,
      previewFingerprint,
      previewResponse,
      previewError,
      formClockMs,
    ]
  );

  const formEndAtExpired = useMemo(() => {
    if (!formClockMs) return false;
    const iso = vnDateTimeLocalToIso(formState.endsAtLocal);
    if (!iso) return false;
    return new Date(iso).getTime() <= formClockMs;
  }, [formState.endsAtLocal, formClockMs]);

  const budgetScopeText = isTruncated
    ? `Tổng ngân sách (${budgetSummary.loadedCount} chiến dịch gần nhất)`
    : `Tổng ngân sách (${budgetSummary.loadedCount} chiến dịch đã tải)`;

  return (
    <div className="admin-workspace-page admin-flash-sales">
      {/* Compact Header Action Bar & Single-line Budget Summary */}
      <div className="admin-flash-sales__topbar">
        <div className="admin-flash-sales__summary" aria-label="Tổng hợp ngân sách chiến dịch">
          <span>
            {budgetScopeText}: <strong>{formatVnd(budgetSummary.totalBudget)}</strong>
          </span>
          <span className="admin-flash-sales__summary-sep" aria-hidden="true">·</span>
          <span>
            Đã trợ giá: <strong>{formatVnd(budgetSummary.totalConsumed)}</strong>
          </span>
        </div>

        <div className="admin-flash-sales__top-actions">
          <AdminButton variant="secondary" onClick={() => openPolicyDrawer()}>
            <Settings2 size={16} aria-hidden="true" />
            Chính sách trợ giá
          </AdminButton>
          <AdminButton variant="primary" onClick={openCreateDrawer}>
            <Plus size={16} aria-hidden="true" />
            Tạo Flash Sale
          </AdminButton>
        </div>
      </div>

      {/* Policy Missing Alert (only when actionable DRAFT/ENABLED campaigns report missing policy) */}
      {budgetSummary.missingPolicyActionable > 0 && (
        <div className="admin-flash-sales__notice-strip" role="status">
          <AlertTriangle size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
          <span>
            Có {budgetSummary.missingPolicyActionable} chiến dịch chưa đủ điều kiện kích hoạt hoặc áp dụng thanh toán do thiếu chính sách trợ giá đối tác. Bấm &quot;Chính sách trợ giá&quot; để thiết lập.
          </span>
        </div>
      )}

      {/* Main Campaign Surface */}
      <section className="admin-flash-sales__surface" aria-label="Danh sách chiến dịch Flash Sale">
        <div className="admin-flash-sales__toolbar">
          <AdminFilterTabs
            label="Lọc trạng thái chiến dịch Flash Sale"
            value={statusFilter}
            onChange={val => {
              setOpenMenuState(null);
              setStatusFilter(val as FlashSaleStatusFilter);
              setCurrentPage(1);
            }}
            items={[
              { value: 'all', label: 'Tất cả', count: statusCounts.all },
              { value: 'ENABLED', label: 'Đang kích hoạt', count: statusCounts.ENABLED },
              { value: 'DRAFT', label: 'Bản nháp', count: statusCounts.DRAFT },
              { value: 'CANCELLED', label: 'Đã hủy', count: statusCounts.CANCELLED },
            ]}
          />

          <div className="admin-flash-sales__toolbar-right">
            <label className="admin-search-field">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={e => {
                  setOpenMenuState(null);
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                aria-label="Tìm chiến dịch theo tên dịch vụ, đối tác hoặc mã hiển thị"
                placeholder="Tìm theo dịch vụ, đối tác hoặc mã #FS- / #SRV-..."
              />
            </label>
            <button
              type="button"
              className="admin-action-icon-btn"
              onClick={() => loadWorkspaceData()}
              disabled={loading}
              aria-label="Làm mới danh sách Flash Sale"
              data-tooltip="Làm mới danh sách"
              data-tooltip-align="end"
            >
              <RefreshCw size={16} aria-hidden="true" />
            </button>
          </div>
        </div>

        {loading && (
          <AdminState kind="loading" title="Đang tải danh sách chiến dịch Flash Sale..." />
        )}

        {!loading && errorMessage && (
          <AdminState
            kind="error"
            title="Không thể tải danh sách Flash Sale"
            description={errorMessage}
            action={<AdminButton onClick={() => loadWorkspaceData()}>Thử lại</AdminButton>}
          />
        )}

        {!loading && !errorMessage && filteredItems.length === 0 && (
          <AdminState
            kind="empty"
            compact
            title="Chưa có chiến dịch Flash Sale phù hợp"
            description="Thử thay đổi từ khóa tìm kiếm, chọn trạng thái khác hoặc tạo chiến dịch mới."
            action={
              displayItems.length === 0 ? (
                <AdminButton variant="primary" onClick={openCreateDrawer}>
                  Tạo Flash Sale
                </AdminButton>
              ) : (
                <AdminButton
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter('all');
                    setCurrentPage(1);
                  }}
                >
                  Xóa bộ lọc
                </AdminButton>
              )
            }
          />
        )}

        {!loading && !errorMessage && filteredItems.length > 0 && (
          <>
            <div className="admin-flash-sales__table-wrap">
              <table className="admin-flash-sales__table">
                <thead>
                  <tr>
                    <th scope="col">Dịch vụ &amp; Đối tác</th>
                    <th scope="col">Gói áp dụng</th>
                    <th scope="col">Trợ giá</th>
                    <th scope="col">Thời gian áp dụng</th>
                    <th scope="col">Hạn mức &amp; Ngân sách</th>
                    <th scope="col">Trạng thái</th>
                    <th scope="col" className="admin-flash-sales__action-col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedItems.map(item => {
                    const fs = item.detail.flashSale;
                    const meta = FLASH_SALE_STATUS_META[fs.status];
                    const timeWindowMeta = getTimeWindowMeta(getEnabledTimeWindowStatus(item.detail));
                    const policyWarning =
                      fs.status !== 'CANCELLED' ? translateFlashSaleIssueCode(item.detail.policyIssue) : null;
                    const isMenuOpen = openMenuState?.flashSaleId === fs.id;
                    const rowStatusNote =
                      item.detail.policyIssue === 'COMMISSION_POLICY_MISSING'
                        ? fs.status === 'ENABLED'
                          ? 'Thiếu chính sách · Tạm chặn đặt suất'
                          : 'Chưa thể kích hoạt'
                        : policyWarning;

                    return (
                      <tr key={fs.id}>
                        <td>
                          <div className="admin-flash-sales__cell-main">{item.serviceName}</div>
                          <div className="admin-flash-sales__cell-sub">
                            {item.vendorName || 'Chưa rõ đối tác'}
                          </div>
                        </td>

                        <td>
                          <div className="admin-flash-sales__cell-main">{formatPackageLabel(item)}</div>
                          <div className="admin-flash-sales__cell-sub admin-flash-sales__num">
                            Niêm yết {formatPriceWithUnit(item.referencePrice, item.pricingUnit)}
                          </div>
                        </td>

                        <td className="admin-flash-sales__num">
                          <div className="admin-flash-sales__cell-main">
                            {formatPriceWithUnit(fs.unitSubsidy, item.pricingUnit)}
                          </div>
                          <div className="admin-flash-sales__cell-sub">
                            {item.detail.financialPreview
                              ? `Flash Sale: ${formatPriceWithUnit(item.detail.financialPreview.customerPayable, item.pricingUnit)}`
                              : 'Chưa có giá sau trợ giá'}
                          </div>
                        </td>

                        <td>
                          <div className="admin-flash-sales__num">{formatVnDateTime(fs.startsAt)}</div>
                          <div className="admin-flash-sales__cell-sub admin-flash-sales__num">
                            đến {formatVnDateTime(fs.endsAt)}
                          </div>
                        </td>

                        <td className="admin-flash-sales__num">
                          <div>
                            {item.detail.usage?.quantity ?? 0} / {fs.quota} suất (còn {getSafeRemainingQuota(item.detail)})
                          </div>
                          <div className="admin-flash-sales__cell-sub">
                            {formatVnd(item.detail.usage?.budget ?? 0)} / {formatVnd(fs.budget)}
                          </div>
                        </td>

                        <td>
                          <div className="admin-flash-sales__status-stack">
                            <AdminBadge tone={meta.tone}>{meta.label}</AdminBadge>
                            {timeWindowMeta && (
                              <span className="admin-flash-sales__sub-status">{timeWindowMeta.label}</span>
                            )}
                            {policyWarning && rowStatusNote && (
                              <span className="admin-flash-sales__sub-status admin-flash-sales__sub-status--warn">
                                {rowStatusNote}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="admin-flash-sales__action-col" onClick={e => e.stopPropagation()}>
                          <button
                            type="button"
                            className={`admin-action-icon-btn admin-flash-sales__more-btn ${isMenuOpen ? 'admin-flash-sales__more-btn--open' : ''
                              }`}
                            disabled={isMutating}
                            aria-label={`Tùy chọn thao tác cho ${item.serviceName}`}
                            aria-haspopup="menu"
                            aria-expanded={isMenuOpen}
                            data-tooltip="Tùy chọn"
                            data-tooltip-align="end"
                            onClick={e => handleToggleRowMenu(item, e)}
                          >
                            <MoreVertical size={16} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="admin-flash-sales__pagination-wrap">
              <AdminPagination
                currentPage={activePage}
                totalPages={totalPages}
                totalRecords={filteredItems.length}
                pageSize={PAGE_SIZE}
                recordLabel="chiến dịch"
                onPageChange={page => {
                  setOpenMenuState(null);
                  setCurrentPage(page);
                }}
                hideOnSinglePage={false}
              />
            </div>
          </>
        )}
      </section>

      <AdminNotice message={notice} onDismiss={() => setNotice(null)} />

      {/* Detail Drawer */}
      <AdminDialog
        open={Boolean(selectedDetailItem)}
        onClose={() => setDetailTargetId(null)}
        variant="drawer"
        title="Chi tiết chiến dịch Flash Sale"
        description={selectedDetailItem?.serviceName}
        footer={
          selectedDetailItem && (() => {
            const fs = selectedDetailItem.detail.flashSale;
            const caps = getLifecycleCapabilities(fs.status);
            return (
              <div className="admin-flash-sales__drawer-footer">
                <AdminButton
                  onClick={() => handleRefreshSingleDetail(fs.id)}
                  loading={detailRefreshing}
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  Làm mới
                </AdminButton>

                <div className="admin-flash-sales__footer-group">
                  {caps.canDelete && (
                    <AdminButton
                      variant="danger"
                      disabled={isMutating}
                      onClick={() => setConfirmAction({ kind: 'delete', item: selectedDetailItem })}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                      Xóa nháp
                    </AdminButton>
                  )}
                  {caps.canEdit && (
                    <AdminButton
                      disabled={isMutating}
                      onClick={() => {
                        setDetailTargetId(null);
                        openEditDrawer(selectedDetailItem.detail);
                      }}
                    >
                      <Pencil size={15} aria-hidden="true" />
                      Chỉnh sửa
                    </AdminButton>
                  )}
                  {caps.canCancel && (
                    <AdminButton
                      variant="danger"
                      disabled={isMutating}
                      onClick={() => setConfirmAction({ kind: 'cancel', item: selectedDetailItem })}
                    >
                      <XCircle size={15} aria-hidden="true" />
                      Hủy chiến dịch
                    </AdminButton>
                  )}
                  {caps.canActivate && (
                    <AdminButton
                      variant="primary"
                      disabled={isMutating}
                      onClick={() => setConfirmAction({ kind: 'activate', item: selectedDetailItem })}
                    >
                      <Play size={15} aria-hidden="true" />
                      Kích hoạt
                    </AdminButton>
                  )}
                </div>
              </div>
            );
          })()
        }
      >
        {selectedDetailItem && (() => {
          const d = selectedDetailItem.detail;
          const fs = d.flashSale;
          const fp = d.financialPreview;
          const meta = FLASH_SALE_STATUS_META[fs.status];
          const timeWindowMeta = getTimeWindowMeta(getEnabledTimeWindowStatus(d));
          const detailAlertText = (() => {
            if (fs.status === 'CANCELLED' || !d.policyIssue) return null;
            if (d.policyIssue === 'COMMISSION_POLICY_MISSING') {
              return fs.status === 'ENABLED'
                ? 'Chiến dịch đang hiển thị ở trạng thái kích hoạt nhưng tạm chặn đặt suất khi thanh toán do đối tác chưa có chính sách trợ giá. Hãy mở "Chính sách trợ giá" để thiết lập.'
                : 'Bản nháp có thể chỉnh sửa và lưu lại, nhưng cần thiết lập chính sách trợ giá cho đối tác trước khi kích hoạt.';
            }
            return translateFlashSaleIssueCode(d.policyIssue);
          })();

          return (
            <div className="admin-flash-sales__drawer-stack">
              {detailAlertText && (
                <div className="admin-flash-sales__alert admin-flash-sales__alert--warning">
                  {detailAlertText}
                </div>
              )}

              <section className="admin-flash-sales__section">
                <h3 className="admin-flash-sales__section-title">
                  <span>Thông tin chiến dịch</span>
                  <span className="admin-flash-sales__title-badges">
                    <AdminBadge tone={meta.tone}>{meta.label}</AdminBadge>
                    {timeWindowMeta && (
                      <AdminBadge tone={timeWindowMeta.tone}>{timeWindowMeta.label}</AdminBadge>
                    )}
                  </span>
                </h3>
                <div className="admin-flash-sales__kv-grid">
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Mã chiến dịch</span>
                    <DisplayCodeCopy
                      copyKey={`detail-fs-${fs.id}`}
                      code={selectedDetailItem.campaignCode}
                      copiedKey={copiedKey}
                      onCopy={handleCopyCode}
                    />
                  </div>
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Mã dịch vụ</span>
                    <DisplayCodeCopy
                      copyKey={`detail-srv-${fs.id}`}
                      code={selectedDetailItem.serviceCode}
                      copiedKey={copiedKey}
                      onCopy={handleCopyCode}
                    />
                  </div>
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Tên dịch vụ</span>
                    <span className="admin-flash-sales__kv-value">{selectedDetailItem.serviceName}</span>
                  </div>
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Đối tác</span>
                    <span className="admin-flash-sales__kv-value">{selectedDetailItem.vendorName || 'Chưa xác định'}</span>
                  </div>
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Mã gói dịch vụ</span>
                    <DisplayCodeCopy
                      copyKey={`detail-opt-${fs.id}`}
                      code={selectedDetailItem.optionCode}
                      copiedKey={copiedKey}
                      onCopy={handleCopyCode}
                    />
                  </div>
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Gói áp dụng</span>
                    <span className="admin-flash-sales__kv-value">
                      {formatPackageLabel(selectedDetailItem)} ·{' '}
                      {formatPriceWithUnit(selectedDetailItem.referencePrice, selectedDetailItem.pricingUnit)}
                    </span>
                  </div>
                </div>
              </section>

              <section className="admin-flash-sales__section">
                <h3 className="admin-flash-sales__section-title">Giá và trợ giá</h3>
                <div className="admin-flash-sales__kv-grid">
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Giá niêm yết</span>
                    <span className="admin-flash-sales__kv-value">
                      {formatPriceWithUnit(fp?.originalUnitPrice ?? selectedDetailItem.referencePrice, selectedDetailItem.pricingUnit)}
                    </span>
                  </div>
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Mức trợ giá / đơn vị</span>
                    <span className="admin-flash-sales__kv-value">
                      {formatPriceWithUnit(fs.unitSubsidy, selectedDetailItem.pricingUnit)}
                    </span>
                  </div>
                  {fp && (
                    <>
                      <div className="admin-flash-sales__kv-item">
                        <span className="admin-flash-sales__kv-label">Giá Flash Sale (trước voucher)</span>
                        <span className="admin-flash-sales__kv-value">
                          {formatPriceWithUnit(fp.customerPayable, selectedDetailItem.pricingUnit)}
                        </span>
                      </div>
                      <div className="admin-flash-sales__kv-item">
                        <span className="admin-flash-sales__kv-label">
                          Hoa hồng sàn ({(fp.commissionRate * 100).toFixed(2)}%, ước tính)
                        </span>
                        <span className="admin-flash-sales__kv-value">{formatVnd(fp.commissionAmount)}</span>
                      </div>
                      <div className="admin-flash-sales__kv-item">
                        <span className="admin-flash-sales__kv-label">Đối tác thực nhận</span>
                        <span className="admin-flash-sales__kv-value">{formatVnd(fp.vendorReceivable)}</span>
                      </div>
                      <div className="admin-flash-sales__kv-item">
                        <span className="admin-flash-sales__kv-label">Trần trợ giá tối đa</span>
                        <span className="admin-flash-sales__kv-value">{formatVnd(fp.maximumUnitSubsidy)}</span>
                      </div>
                    </>
                  )}
                </div>
                {fp ? (
                  <p className="admin-flash-sales__help admin-flash-sales__price-note">
                    {fs.status === 'ENABLED'
                      ? 'Số liệu ước tính theo chính sách hiện hành (chính sách khóa tại thời điểm kích hoạt có thể khác nếu vừa cập nhật).'
                      : 'Số liệu ước tính theo chính sách trợ giá hiện hành.'}
                  </p>
                ) : (
                  <p className="admin-flash-sales__help admin-flash-sales__price-note">
                    {fs.status === 'CANCELLED' && d.policyIssue === 'COMMISSION_POLICY_MISSING'
                      ? 'Chiến dịch đã hủy và chưa có dữ liệu chính sách để tính phân bổ hoa hồng.'
                      : getFinancialUnavailableReason(d.policyIssue)}
                  </p>
                )}
              </section>

              <section className="admin-flash-sales__section">
                <h3 className="admin-flash-sales__section-title">Thời gian áp dụng</h3>
                <div className="admin-flash-sales__kv-grid">
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Thời gian bắt đầu</span>
                    <span className="admin-flash-sales__kv-value">{formatVnDateTime(fs.startsAt)}</span>
                  </div>
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Thời gian kết thúc</span>
                    <span className="admin-flash-sales__kv-value">{formatVnDateTime(fs.endsAt)}</span>
                  </div>
                </div>
              </section>

              <section className="admin-flash-sales__section">
                <h3 className="admin-flash-sales__section-title">Hạn mức và ngân sách</h3>
                <div className="admin-flash-sales__kv-grid">
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Số lượng đã dùng / hạn mức</span>
                    <span className="admin-flash-sales__kv-value">
                      {d.usage?.quantity ?? 0} / {fs.quota} suất (còn {getSafeRemainingQuota(d)})
                    </span>
                  </div>
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Giữ chỗ / Hoàn lại</span>
                    <span className="admin-flash-sales__kv-value">
                      {d.usage?.reservedQuantity ?? 0} / {d.usage?.releasedQuantity ?? 0} suất
                    </span>
                  </div>
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Ngân sách đã dùng / tổng</span>
                    <span className="admin-flash-sales__kv-value">
                      {formatVnd(d.usage?.budget ?? 0)} / {formatVnd(fs.budget)}
                    </span>
                  </div>
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Ngân sách còn lại</span>
                    <span className="admin-flash-sales__kv-value">{formatVnd(getSafeRemainingBudget(d))}</span>
                  </div>
                </div>
              </section>
            </div>
          );
        })()}
      </AdminDialog>

      {/* Create / Edit Drawer */}
      <AdminDialog
        open={formDrawerOpen}
        onClose={() => !isMutating && setFormDrawerOpen(false)}
        variant="drawer"
        title={editingDetail ? 'Chỉnh sửa bản nháp Flash Sale' : 'Tạo chiến dịch Flash Sale'}
        description="Chiến dịch mới được lưu ở trạng thái Bản nháp để kiểm tra tài chính trước khi kích hoạt."
        footer={
          <div className="admin-flash-sales__drawer-footer">
            <span className="admin-flash-sales__help">
              {previewLoading
                ? 'Đang lấy xem trước tài chính từ hệ thống...'
                : !draftGate.canSubmit && draftGate.reason
                  ? draftGate.reason
                  : draftGate.requiresPolicyToActivate
                    ? 'Có thể lưu Bản nháp; cần thiết lập chính sách trợ giá trước khi kích hoạt.'
                    : previewResponse
                      ? 'Đã xác nhận xem trước tài chính hợp lệ.'
                      : draftGate.reason || 'Nhập đầy đủ thông tin chiến dịch để lưu bản nháp.'}
            </span>
            <div className="admin-flash-sales__footer-group">
              <AdminButton disabled={isMutating} onClick={() => setFormDrawerOpen(false)}>
                Hủy bỏ
              </AdminButton>
              <AdminButton
                type="submit"
                form="admin-flash-sale-form"
                variant="primary"
                loading={isMutating}
                disabled={isMutating || !draftGate.canSubmit}
              >
                {editingDetail ? 'Lưu thay đổi' : 'Tạo bản nháp'}
              </AdminButton>
            </div>
          </div>
        }
      >
        <form id="admin-flash-sale-form" className="admin-flash-sales__form" onSubmit={handleSubmitCampaign}>
          {formError && (
            <div className="admin-flash-sales__alert admin-flash-sales__alert--error" role="alert">
              {formError}
            </div>
          )}

          {/* Bước 1: Chọn dịch vụ */}
          <section className="admin-flash-sales__section">
            <h3 className="admin-flash-sales__section-title">1. Chọn dịch vụ</h3>
            <div className="admin-flash-sales__field">
              <label htmlFor="fs-service-search">Lọc nhanh dịch vụ đủ điều kiện</label>
              <input
                id="fs-service-search"
                type="search"
                className="admin-flash-sales__input"
                value={serviceFilterQuery}
                onChange={e => setServiceFilterQuery(e.target.value)}
                placeholder="Nhập tên dịch vụ, đối tác hoặc mã #SRV-..."
              />
            </div>

            <div className="admin-flash-sales__field">
              <label htmlFor="fs-service-select">
                Dịch vụ ({filteredServiceGroups.length} dịch vụ khả dụng)
              </label>
              <select
                id="fs-service-select"
                className="admin-flash-sales__select"
                value={formState.serviceId}
                onChange={e => {
                  const nextServiceId = e.target.value;
                  const nextGroup = serviceGroups.find(g => g.serviceId === nextServiceId);
                  const firstOption = nextGroup?.options[0];
                  setFormState(prev => ({
                    ...prev,
                    serviceId: nextServiceId,
                    optionId: firstOption?.optionId ?? '',
                  }));
                }}
              >
                {filteredServiceGroups.length === 0 ? (
                  <option value="">Không có dịch vụ đủ điều kiện</option>
                ) : (
                  filteredServiceGroups.map(group => (
                    <option key={group.serviceId} value={group.serviceId}>
                      {group.serviceCode} · {group.serviceName} — {group.vendorName} ({group.options.length} gói)
                    </option>
                  ))
                )}
              </select>
            </div>
          </section>

          {/* Bước 2: Chọn gói áp dụng */}
          <section className="admin-flash-sales__section">
            <h3 className="admin-flash-sales__section-title">2. Chọn gói áp dụng</h3>
            <div className="admin-flash-sales__field">
              <label htmlFor="fs-option-select">Gói thuộc dịch vụ đã chọn</label>
              <select
                id="fs-option-select"
                className="admin-flash-sales__select"
                value={formState.optionId}
                onChange={e => setFormState(prev => ({ ...prev, optionId: e.target.value }))}
                disabled={selectedServiceOptions.length === 0 && !formState.optionId}
              >
                {selectedServiceOptions.length === 0 && !formState.optionId ? (
                  <option value="">Vui lòng chọn dịch vụ trước</option>
                ) : (
                  <>
                    {selectedServiceOptions.map(opt => {
                      const optCode = getOptionDisplayCode(opt.optionId, opt.optionCode);
                      return (
                        <option key={opt.optionId} value={opt.optionId}>
                          {`${optCode} · ${formatPackageLabel(opt)} · ${formatPriceWithUnit(opt.price, opt.pricingUnit)}`}
                        </option>
                      );
                    })}
                    {formState.optionId &&
                      !selectedServiceOptions.some(o => o.optionId === formState.optionId) && (
                        <option value={formState.optionId}>
                          {`${getOptionDisplayCode(formState.optionId)} · Không còn trong danh sách gói khả dụng`}
                        </option>
                      )}
                  </>
                )}
              </select>
              {currentFormOption && (
                <span className="admin-flash-sales__help">
                  {getOptionDisplayCode(currentFormOption.optionId, currentFormOption.optionCode)} ·{' '}
                  {formatPackageLabel(currentFormOption)} · Giá niêm yết hiện tại:{' '}
                  <strong>{formatPriceWithUnit(currentFormOption.price, currentFormOption.pricingUnit)}</strong>
                </span>
              )}
            </div>
          </section>

          {/* Bước 3: Cấu hình trợ giá, hạn mức, ngân sách */}
          <section className="admin-flash-sales__section">
            <h3 className="admin-flash-sales__section-title">3. Cấu hình trợ giá, hạn mức và ngân sách</h3>
            <div className="admin-flash-sales__form-grid">
              <div className="admin-flash-sales__field">
                <label htmlFor="fs-subsidy">Mức trợ giá mỗi đơn vị (VNĐ)</label>
                <input
                  id="fs-subsidy"
                  type="number"
                  min={1}
                  step="any"
                  required
                  className="admin-flash-sales__input"
                  value={formState.unitSubsidy}
                  onChange={e => setFormState(prev => ({ ...prev, unitSubsidy: e.target.value }))}
                  placeholder="Nhập số tiền trợ giá (VNĐ)"
                />
              </div>

              <div className="admin-flash-sales__field">
                <label htmlFor="fs-quota">Hạn mức số lượng (suất)</label>
                <input
                  id="fs-quota"
                  type="number"
                  min={1}
                  step={1}
                  required
                  className="admin-flash-sales__input"
                  value={formState.quota}
                  onChange={e => setFormState(prev => ({ ...prev, quota: e.target.value }))}
                  placeholder="Ví dụ: 20"
                />
              </div>

              <div className="admin-flash-sales__field admin-flash-sales__field--full">
                <label htmlFor="fs-budget">Tổng ngân sách trợ giá tối đa (VNĐ)</label>
                <input
                  id="fs-budget"
                  type="number"
                  min={1}
                  step="any"
                  required
                  className="admin-flash-sales__input"
                  value={formState.budget}
                  onChange={e => setFormState(prev => ({ ...prev, budget: e.target.value }))}
                  placeholder="Nhập tổng ngân sách chiến dịch (VNĐ)"
                />
                {Number(formState.unitSubsidy) > 0 && Number(formState.quota) > 0 && (
                  <span className="admin-flash-sales__help">
                    Tổng trợ giá tối đa nếu dùng hết hạn mức: {formatVnd(Number(formState.unitSubsidy) * Number(formState.quota))}
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* Bước 4: Thời gian bắt đầu / kết thúc */}
          <section className="admin-flash-sales__section">
            <h3 className="admin-flash-sales__section-title">4. Thời gian bắt đầu và kết thúc</h3>
            <div className="admin-flash-sales__form-grid">
              <div className="admin-flash-sales__field">
                <label htmlFor="fs-start">Thời gian bắt đầu</label>
                <input
                  id="fs-start"
                  type="datetime-local"
                  required
                  className="admin-flash-sales__input"
                  value={formState.startsAtLocal}
                  onChange={e => setFormState(prev => ({ ...prev, startsAtLocal: e.target.value }))}
                />
              </div>

              <div className="admin-flash-sales__field">
                <label htmlFor="fs-end">Thời gian kết thúc</label>
                <input
                  id="fs-end"
                  type="datetime-local"
                  required
                  className="admin-flash-sales__input"
                  value={formState.endsAtLocal}
                  onChange={e => setFormState(prev => ({ ...prev, endsAtLocal: e.target.value }))}
                />
              </div>
            </div>
            {formEndAtExpired && (
              <div className="admin-flash-sales__alert admin-flash-sales__alert--warning">
                Thời gian kết thúc đang ở quá khứ. Vui lòng gia hạn sang tương lai trước khi lưu bản nháp.
              </div>
            )}
            <span className="admin-flash-sales__help">
              Thời gian nhập theo giờ Việt Nam và tự động chuẩn hóa múi giờ khi gửi hệ thống.
            </span>
          </section>

          {/* Bước 5: Xem trước tài chính (Backend chính thức) */}
          <div className="admin-flash-sales__preview-box" aria-live="polite">
            <div className="admin-flash-sales__section-title">
              <span>5. Xem trước tài chính (1 đơn vị)</span>
              <AdminButton
                className="admin-flash-sales__row-btn"
                onClick={() => setPreviewRefreshNonce(n => n + 1)}
                disabled={!desiredPreviewFingerprint || previewLoading}
              >
                <RefreshCw size={14} aria-hidden="true" />
                Kiểm tra lại
              </AdminButton>
            </div>

            {!desiredPreviewFingerprint && (
              <span className="admin-flash-sales__help">
                Nhập mức trợ giá hợp lệ để hệ thống tính toán phân bổ tài chính chính thức.
              </span>
            )}

            {previewLoading && (
              <span className="admin-flash-sales__help">Đang lấy dữ liệu xem trước từ máy chủ...</span>
            )}

            {!previewLoading && previewError && previewError.code === 'COMMISSION_POLICY_MISSING' && (
              <div className="admin-flash-sales__alert admin-flash-sales__alert--warning">
                Chưa thiết lập chính sách trợ giá cho đối tác nên chưa tính được hoa hồng và trần trợ giá. Bạn vẫn có thể lưu Bản nháp và bổ sung chính sách trước khi kích hoạt.
              </div>
            )}

            {!previewLoading && previewError && previewError.code !== 'COMMISSION_POLICY_MISSING' && (
              <div className="admin-flash-sales__alert admin-flash-sales__alert--error">
                {previewError.message}
              </div>
            )}

            {!previewLoading && !previewError && previewResponse && previewFingerprint === desiredPreviewFingerprint && (
              <>
                <div className="admin-flash-sales__kv-grid">
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Giá niêm yết / Giá Flash Sale (trước voucher)</span>
                    <span className="admin-flash-sales__kv-value">
                      {formatPriceWithUnit(previewResponse.financial.originalUnitPrice, currentFormOption?.pricingUnit)} →{' '}
                      {formatPriceWithUnit(previewResponse.financial.customerPayable, currentFormOption?.pricingUnit)}
                    </span>
                  </div>
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">
                      Hoa hồng ({(previewResponse.financial.commissionRate * 100).toFixed(2)}%, ước tính)
                    </span>
                    <span className="admin-flash-sales__kv-value">{formatVnd(previewResponse.financial.commissionAmount)}</span>
                  </div>
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Đối tác thực nhận</span>
                    <span className="admin-flash-sales__kv-value">{formatVnd(previewResponse.financial.vendorReceivable)}</span>
                  </div>
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Phần đóng góp của sàn</span>
                    <span className="admin-flash-sales__kv-value">{formatVnd(previewResponse.financial.platformContribution)}</span>
                  </div>
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Trần trợ giá tối đa / đv</span>
                    <span className="admin-flash-sales__kv-value">{formatVnd(previewResponse.financial.maximumUnitSubsidy)}</span>
                  </div>
                  <div className="admin-flash-sales__kv-item">
                    <span className="admin-flash-sales__kv-label">Căn cứ chính sách</span>
                    <span className="admin-flash-sales__kv-value">{previewResponse.policyProvenance || 'Theo cấu hình sàn'}</span>
                  </div>
                </div>
                {previewResponse.warnings?.length > 0 && (
                  <div className="admin-flash-sales__alert admin-flash-sales__alert--warning">
                    {previewResponse.warnings.join(' · ')}
                  </div>
                )}
              </>
            )}
          </div>
        </form>
      </AdminDialog>

      {/* Subsidy Policy Drawer */}
      <AdminDialog
        open={policyDrawerOpen}
        onClose={() => !(savingPolicy || savingGlobalPolicy) && setPolicyDrawerOpen(false)}
        variant="drawer"
        title="Chính sách trợ giá Flash Sale"
        description="Quản lý cấu hình trợ giá mặc định toàn sàn và chính sách ghi đè riêng cho từng đối tác."
      >
        <div className="admin-flash-sales__drawer-stack">
          <div className="admin-flash-sales__alert admin-flash-sales__alert--info">
            <div>
              <strong>Thứ tự ưu tiên chính sách:</strong> Tỷ lệ hoa hồng được lấy từ trang <em>Cấu hình hoa hồng</em> ({platformConfigRate ? `mặc định sàn ${platformConfigRate}%` : 'quy tắc đối tác mới / danh mục / mặc định sàn'}). Giới hạn trợ giá ưu tiên <strong>chính sách riêng của đối tác</strong> (nếu đã thiết lập), sau đó mới áp dụng <strong>cấu hình mặc định toàn sàn</strong> (hiện <strong>{platformMaxRatioConfigured ? 'đã cấu hình' : 'chưa thiết lập'}</strong>).
            </div>
          </div>

          <form className="admin-flash-sales__section" onSubmit={handleSaveGlobalPolicy}>
            <h3 className="admin-flash-sales__section-title">Cấu hình trợ giá mặc định toàn sàn</h3>
            {globalPolicyError && (
              <div className="admin-flash-sales__alert admin-flash-sales__alert--error" role="alert">
                {globalPolicyError}
              </div>
            )}
            <div className="admin-flash-sales__form-grid">
              <div className="admin-flash-sales__field admin-flash-sales__field--full">
                <label htmlFor="global-policy-ratio">Trần trợ giá tối đa (% trên hoa hồng)</label>
                <input
                  id="global-policy-ratio"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  required
                  className="admin-flash-sales__input"
                  value={globalPolicyForm.maxRatioPercent}
                  onChange={e => setGlobalPolicyForm(prev => ({ ...prev, maxRatioPercent: e.target.value }))}
                  placeholder="Ví dụ: 80"
                />
              </div>

              <div className="admin-flash-sales__field">
                <label htmlFor="global-policy-cost">Chi phí đơn vị ước tính (VNĐ)</label>
                <input
                  id="global-policy-cost"
                  type="number"
                  min={0}
                  step="any"
                  required
                  className="admin-flash-sales__input"
                  value={globalPolicyForm.unitCost}
                  onChange={e => setGlobalPolicyForm(prev => ({ ...prev, unitCost: e.target.value }))}
                  placeholder="Nhập số tiền >= 0"
                />
              </div>

              <div className="admin-flash-sales__field">
                <label htmlFor="global-policy-margin">Biên giữ lại tối thiểu (VNĐ)</label>
                <input
                  id="global-policy-margin"
                  type="number"
                  min={0}
                  step="any"
                  required
                  className="admin-flash-sales__input"
                  value={globalPolicyForm.minimumMargin}
                  onChange={e => setGlobalPolicyForm(prev => ({ ...prev, minimumMargin: e.target.value }))}
                  placeholder="Nhập số tiền >= 0"
                />
              </div>
            </div>

            <div className="admin-flash-sales__footer-group" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
              <AdminButton type="submit" variant="secondary" loading={savingGlobalPolicy} disabled={savingGlobalPolicy}>
                Lưu cấu hình toàn sàn
              </AdminButton>
            </div>
          </form>

          <div className="admin-flash-sales__field">
            <label htmlFor="policy-vendor-select">Chọn đối tác áp dụng chính sách riêng</label>
            <select
              id="policy-vendor-select"
              className="admin-flash-sales__select"
              value={selectedPolicyVendorId}
              onChange={e => {
                const nextId = e.target.value;
                setSelectedPolicyVendorId(nextId);
                setPolicyForm(prev => ({ ...prev, vendorId: nextId }));
              }}
            >
              {vendorChoices.length === 0 ? (
                <option value="">Chưa có dữ liệu đối tác</option>
              ) : (
                vendorChoices.map(v => (
                  <option key={v.id} value={v.id}>
                    {v.name} (#{formatDisplayCode(vendorCodes.get(v.id) || v.id, 'VEN')})
                  </option>
                ))
              )}
            </select>
          </div>

          <section className="admin-flash-sales__section">
            <h3 className="admin-flash-sales__section-title">Lịch sử chính sách của đối tác</h3>
            {loadingPolicies && <span className="admin-flash-sales__help">Đang tải lịch sử chính sách...</span>}
            {!loadingPolicies && policyListError && (
              <div className="admin-flash-sales__alert admin-flash-sales__alert--error">{policyListError}</div>
            )}
            {!loadingPolicies && !policyListError && vendorPolicies.length === 0 && (
              <div className="admin-flash-sales__alert admin-flash-sales__alert--warning">
                Đối tác này chưa có chính sách trợ giá riêng.
              </div>
            )}
            {!loadingPolicies && vendorPolicies.length > 0 && (
              <div className="admin-flash-sales__policy-list">
                {vendorPolicies.map(p => (
                  <div key={p.id} className="admin-flash-sales__policy-item">
                    <strong>
                      Mức điều chỉnh số {p.version} · Hoa hồng {(p.rate * 100).toFixed(2)}% · Trần trợ giá {(p.maximumRatio * 100).toFixed(2)}% hoa hồng
                    </strong>
                    <span className="admin-flash-sales__help">
                      Chi phí đơn vị: {formatVnd(p.unitCost)} · Biên tối thiểu giữ lại: {formatVnd(p.minimumMargin)} · Căn cứ: {p.provenance}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <form className="admin-flash-sales__section" onSubmit={handleSavePolicy}>
            <h3 className="admin-flash-sales__section-title">Thiết lập chính sách riêng cho đối tác (ghi đè toàn sàn)</h3>
            {policyFormError && (
              <div className="admin-flash-sales__alert admin-flash-sales__alert--error" role="alert">
                {policyFormError}
              </div>
            )}
            <div className="admin-flash-sales__form-grid">
              <div className="admin-flash-sales__field">
                <label htmlFor="policy-rate">Tỷ lệ hoa hồng tham chiếu (%)</label>
                <input
                  id="policy-rate"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  required
                  className="admin-flash-sales__input"
                  value={policyForm.ratePercent}
                  onChange={e => setPolicyForm(prev => ({ ...prev, ratePercent: e.target.value }))}
                  placeholder="Ví dụ: 11.5"
                />
              </div>

              <div className="admin-flash-sales__field">
                <label htmlFor="policy-ratio">Trần trợ giá tối đa (% trên hoa hồng)</label>
                <input
                  id="policy-ratio"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  required
                  className="admin-flash-sales__input"
                  value={policyForm.maxRatioPercent}
                  onChange={e => setPolicyForm(prev => ({ ...prev, maxRatioPercent: e.target.value }))}
                  placeholder="Nhập tỷ lệ từ 0 đến 100"
                />
              </div>

              <div className="admin-flash-sales__field">
                <label htmlFor="policy-cost">Chi phí đơn vị ước tính (VNĐ)</label>
                <input
                  id="policy-cost"
                  type="number"
                  min={0}
                  step="any"
                  required
                  className="admin-flash-sales__input"
                  value={policyForm.unitCost}
                  onChange={e => setPolicyForm(prev => ({ ...prev, unitCost: e.target.value }))}
                  placeholder="Nhập số tiền >= 0"
                />
              </div>

              <div className="admin-flash-sales__field">
                <label htmlFor="policy-margin">Biên giữ lại tối thiểu (VNĐ)</label>
                <input
                  id="policy-margin"
                  type="number"
                  min={0}
                  step="any"
                  required
                  className="admin-flash-sales__input"
                  value={policyForm.minimumMargin}
                  onChange={e => setPolicyForm(prev => ({ ...prev, minimumMargin: e.target.value }))}
                  placeholder="Nhập số tiền >= 0"
                />
              </div>

              <div className="admin-flash-sales__field admin-flash-sales__field--full">
                <label htmlFor="policy-provenance">Căn cứ / Ghi chú áp dụng</label>
                <input
                  id="policy-provenance"
                  type="text"
                  maxLength={200}
                  required
                  className="admin-flash-sales__input"
                  value={policyForm.provenance}
                  onChange={e => setPolicyForm(prev => ({ ...prev, provenance: e.target.value }))}
                  placeholder="Ví dụ: Chính sách Flash Sale theo thỏa thuận đối tác"
                />
              </div>
            </div>

            <div className="admin-flash-sales__footer-group" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
              <AdminButton type="submit" variant="primary" loading={savingPolicy} disabled={savingPolicy || !selectedPolicyVendorId}>
                Lưu chính sách trợ giá
              </AdminButton>
            </div>
          </form>
        </div>
      </AdminDialog>

      {/* Lifecycle Confirmation Modal */}
      <AdminDialog
        open={Boolean(confirmAction)}
        onClose={() => !isMutating && setConfirmAction(null)}
        variant="modal"
        title={
          confirmAction?.kind === 'activate'
            ? 'Xác nhận kích hoạt Flash Sale'
            : confirmAction?.kind === 'cancel'
              ? 'Xác nhận hủy chiến dịch Flash Sale'
              : 'Xác nhận xóa bản nháp Flash Sale'
        }
        description={
          confirmAction?.kind === 'activate'
            ? 'Sau khi kích hoạt, thông số trợ giá, hạn mức và thời gian áp dụng không thể chỉnh sửa.'
            : confirmAction?.kind === 'cancel'
              ? 'Chiến dịch sẽ dừng áp dụng ngay lập tức và không thể kích hoạt lại.'
              : 'Bản nháp sẽ bị xóa khỏi danh sách và không thể hoàn tác.'
        }
        footer={
          <>
            <AdminButton disabled={isMutating} onClick={() => setConfirmAction(null)}>
              Quay lại
            </AdminButton>
            <AdminButton
              variant={confirmAction?.kind === 'activate' ? 'primary' : 'danger'}
              loading={isMutating}
              disabled={isMutating}
              onClick={handleConfirmLifecycle}
            >
              {confirmAction?.kind === 'activate'
                ? 'Xác nhận kích hoạt'
                : confirmAction?.kind === 'cancel'
                  ? 'Xác nhận hủy'
                  : 'Xác nhận xóa'}
            </AdminButton>
          </>
        }
      >
        {confirmAction && (
          <div className="admin-flash-sales__section">
            <div className="admin-flash-sales__kv-grid">
              <div className="admin-flash-sales__kv-item">
                <span className="admin-flash-sales__kv-label">Dịch vụ</span>
                <span className="admin-flash-sales__kv-value">{confirmAction.item.serviceName}</span>
              </div>
              <div className="admin-flash-sales__kv-item">
                <span className="admin-flash-sales__kv-label">Đối tác</span>
                <span className="admin-flash-sales__kv-value">{confirmAction.item.vendorName || 'Chưa xác định'}</span>
              </div>
              <div className="admin-flash-sales__kv-item">
                <span className="admin-flash-sales__kv-label">Mức trợ giá / đơn vị</span>
                <span className="admin-flash-sales__kv-value">{formatVnd(confirmAction.item.detail.flashSale.unitSubsidy)}</span>
              </div>
              <div className="admin-flash-sales__kv-item">
                <span className="admin-flash-sales__kv-label">Tổng ngân sách</span>
                <span className="admin-flash-sales__kv-value">{formatVnd(confirmAction.item.detail.flashSale.budget)}</span>
              </div>
            </div>
          </div>
        )}
      </AdminDialog>

      {/* Portal Three-Dots Action Menu (Gemini-style from DaNaBot) */}
      {openMenuState &&
        (() => {
          const targetItem = paginatedItems.find(
            item => item.detail.flashSale.id === openMenuState.flashSaleId
          );
          if (!targetItem) return null;
          const fs = targetItem.detail.flashSale;
          const caps = getLifecycleCapabilities(fs.status);

          return createPortal(
            <div
              ref={actionMenuRef}
              role="menu"
              aria-label={`Tác vụ cho chiến dịch ${targetItem.serviceName}`}
              data-direction={openMenuState.direction}
              className="admin-flash-sales__menu"
              style={{ top: `${openMenuState.top}px`, left: `${openMenuState.left}px` }}
              onClick={e => e.stopPropagation()}
            >
              <button
                type="button"
                role="menuitem"
                className="admin-flash-sales__menu-item"
                onClick={e => {
                  e.stopPropagation();
                  setOpenMenuState(null);
                  setDetailTargetId(fs.id);
                }}
              >
                <Eye size={15} aria-hidden="true" />
                <span>Xem chi tiết</span>
              </button>

              {caps.canEdit && (
                <button
                  type="button"
                  role="menuitem"
                  className="admin-flash-sales__menu-item"
                  onClick={e => {
                    e.stopPropagation();
                    setOpenMenuState(null);
                    openEditDrawer(targetItem.detail);
                  }}
                >
                  <Pencil size={15} aria-hidden="true" />
                  <span>Chỉnh sửa</span>
                </button>
              )}

              {caps.canActivate && (
                <button
                  type="button"
                  role="menuitem"
                  className="admin-flash-sales__menu-item"
                  onClick={e => {
                    e.stopPropagation();
                    setOpenMenuState(null);
                    setConfirmAction({ kind: 'activate', item: targetItem });
                  }}
                >
                  <Play size={15} aria-hidden="true" />
                  <span>Kích hoạt</span>
                </button>
              )}

              {(caps.canCancel || caps.canDelete) && (
                <div className="admin-flash-sales__menu-divider" role="separator" />
              )}

              {caps.canCancel && (
                <button
                  type="button"
                  role="menuitem"
                  className="admin-flash-sales__menu-item admin-flash-sales__menu-item--danger"
                  onClick={e => {
                    e.stopPropagation();
                    setOpenMenuState(null);
                    setConfirmAction({ kind: 'cancel', item: targetItem });
                  }}
                >
                  <XCircle size={15} aria-hidden="true" />
                  <span>Hủy chiến dịch</span>
                </button>
              )}

              {caps.canDelete && (
                <button
                  type="button"
                  role="menuitem"
                  className="admin-flash-sales__menu-item admin-flash-sales__menu-item--danger"
                  onClick={e => {
                    e.stopPropagation();
                    setOpenMenuState(null);
                    setConfirmAction({ kind: 'delete', item: targetItem });
                  }}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  <span>Xóa bản nháp</span>
                </button>
              )}
            </div>,
            document.body
          );
        })()}
    </div>
  );
}
