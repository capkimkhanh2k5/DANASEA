import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  Layers,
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
import { adminCategoryService } from '../../../services/adminCategoryService';
import type {
  AdminFlashSaleCampaignDetail,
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
  buildBulkFlashSalePayloads,
  buildDefaultFlashSaleForm,
  buildEmptyGlobalPolicyForm,
  buildEmptyPolicyForm,
  buildFormFromDetail,
  computeOptionUnitSubsidy,
  enrichEligibleOptions,
  evaluateBulkOptionCreateStatus,
  evaluateDraftSubmissionGate,
  filterCampaignDetails,
  filterEligibleOptionsByScope,
  filterFlashSaleItems,
  FLASH_SALE_STATUS_META,
  formatPackageLabel,
  formatPriceWithUnit,
  formatVnDateTime,
  formatVnd,
  getCampaignDisplayCode,
  getCampaignScopeLabel,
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
  hasEnabledTimeOverlap,
  parseGlobalRatioPercent,
  suggestCampaignName,
  validateCampaignName,
  validateFlashSaleForm,
  validateGlobalSubsidyPolicyForm,
  validatePolicyForm,
  vnDateTimeLocalToIso,
  type BulkOptionPreviewResult,
  type EnrichedEligibleOption,
  type FlashSaleCreateScopeMode,
  type FlashSaleDiscountMode,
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
  const [categoryMap, setCategoryMap] = useState<Map<string, string>>(() => new Map());
  const [serviceInfoMap, setServiceInfoMap] = useState<
    Map<string, { name: string; vendorId: string; categoryId: string }>
  >(() => new Map());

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

  // Live Preview with stale-response guard (single Edit flow)
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewResponse, setPreviewResponse] = useState<FlashSalePreviewResponse | null>(null);
  const [previewFingerprint, setPreviewFingerprint] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<{ message: string; code?: string } | null>(null);
  const [previewRefreshNonce, setPreviewRefreshNonce] = useState(0);
  const previewRequestSeq = useRef(0);

  // Scoped Bulk Create state (used when editingDetail === null)
  const [createScopeMode, setCreateScopeMode] = useState<FlashSaleCreateScopeMode>('SPECIFIC');
  const [createCategoryId, setCreateCategoryId] = useState('');
  const [createVendorId, setCreateVendorId] = useState('');
  const [selectedOptionKeys, setSelectedOptionKeys] = useState<string[]>([]);
  const [discountMode, setDiscountMode] = useState<FlashSaleDiscountMode>('FIXED');
  const [discountValue, setDiscountValue] = useState('');
  const [bulkQuota, setBulkQuota] = useState('');
  const [bulkMaxPerUser, setBulkMaxPerUser] = useState('');
  const [bulkStartsAtLocal, setBulkStartsAtLocal] = useState('');
  const [bulkEndsAtLocal, setBulkEndsAtLocal] = useState('');
  const [singleBudget, setSingleBudget] = useState('');
  const [singleBudgetEdited, setSingleBudgetEdited] = useState(false);
  const [bulkPreviewLoading, setBulkPreviewLoading] = useState(false);
  const [bulkPreviewsByKey, setBulkPreviewsByKey] = useState<Map<string, BulkOptionPreviewResult>>(
    () => new Map()
  );
  const [bulkPreviewFingerprint, setBulkPreviewFingerprint] = useState<string | null>(null);
  const bulkPreviewSeq = useRef(0);

  // Bulk Draft Selection & Activation
  const [selectedDraftIds, setSelectedDraftIds] = useState<Set<string>>(() => new Set());
  const [bulkActivateConfirmOpen, setBulkActivateConfirmOpen] = useState(false);

  // 2-Tier Campaign Management View & State
  const [viewMode, setViewMode] = useState<'campaigns' | 'items'>('campaigns');
  const [campaigns, setCampaigns] = useState<AdminFlashSaleCampaignDetail[]>([]);
  const [expandedCampaignIds, setExpandedCampaignIds] = useState<Set<string>>(() => new Set());
  const [campaignName, setCampaignName] = useState('');
  const [campaignNameEdited, setCampaignNameEdited] = useState(false);
  const [campaignConfirmAction, setCampaignConfirmAction] = useState<{
    kind: LifecycleActionKind;
    campaign: AdminFlashSaleCampaignDetail;
  } | null>(null);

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

    const [salesRes, campaignsRes, optionsRes, vendorsRes, servicesRes, categoriesRes] = await Promise.allSettled([
      adminFlashSaleService.listAllFlashSales(signal),
      adminFlashSaleService.listAllCampaigns(signal),
      adminFlashSaleService.listAllEligibleServices(signal),
      adminVendorService.getVendors({ page: 0, size: 100 }),
      adminServiceApprovalService.getAdminServices(),
      adminCategoryService.getCategories(signal),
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
    if (campaignsRes.status === 'fulfilled') {
      setCampaigns(campaignsRes.value);
    } else {
      setCampaigns([]);
      setErrorMessage(getAdminFlashSaleError(campaignsRes.reason, 'Không thể tải danh sách chiến dịch Flash Sale.').message);
    }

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

    const nextCategoryMap = new Map<string, string>();
    if (categoriesRes.status === 'fulfilled' && Array.isArray(categoriesRes.value)) {
      categoriesRes.value.forEach(cat => {
        if (cat.id && cat.name) {
          nextCategoryMap.set(cat.id, cat.name);
        }
      });
    }
    setCategoryMap(nextCategoryMap);

    const nextServiceMap = new Map<string, { name: string; vendorId: string; categoryId: string }>();
    if (servicesRes.status === 'fulfilled' && Array.isArray(servicesRes.value)) {
      servicesRes.value.forEach(s => {
        if (s.id && s.name) {
          nextServiceMap.set(s.id, { name: s.name, vendorId: s.vendorId, categoryId: s.categoryId });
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

  const enrichedOptions = useMemo(
    () => enrichEligibleOptions(eligibleOptions, serviceInfoMap, vendorMap, categoryMap),
    [eligibleOptions, serviceInfoMap, vendorMap, categoryMap]
  );

  const enrichedOptionByKey = useMemo(() => {
    const map = new Map<string, EnrichedEligibleOption>();
    enrichedOptions.forEach(opt => map.set(opt.optionKey, opt));
    return map;
  }, [enrichedOptions]);

  const categoryChoices = useMemo(() => {
    const counts = new Map<string, { id: string; name: string; count: number }>();
    enrichedOptions.forEach(opt => {
      if (!opt.categoryId) return;
      const existing = counts.get(opt.categoryId);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(opt.categoryId, { id: opt.categoryId, name: opt.categoryName, count: 1 });
      }
    });
    return Array.from(counts.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }, [enrichedOptions]);

  const eligibleVendorChoices = useMemo(() => {
    const counts = new Map<string, { id: string; name: string; count: number }>();
    enrichedOptions.forEach(opt => {
      if (!opt.vendorId) return;
      const existing = counts.get(opt.vendorId);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(opt.vendorId, { id: opt.vendorId, name: opt.vendorName, count: 1 });
      }
    });
    return Array.from(counts.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }, [enrichedOptions]);

  const scopedCreateOptions = useMemo(
    () =>
      filterEligibleOptionsByScope(enrichedOptions, {
        scopeMode: createScopeMode,
        categoryId: createCategoryId,
        vendorId: createVendorId,
        query: serviceFilterQuery,
      }),
    [enrichedOptions, createScopeMode, createCategoryId, createVendorId, serviceFilterQuery]
  );

  const selectedCreateOptions = useMemo(() => {
    const list: EnrichedEligibleOption[] = [];
    selectedOptionKeys.forEach(key => {
      const opt = enrichedOptionByKey.get(key);
      if (opt) list.push(opt);
    });
    return list;
  }, [selectedOptionKeys, enrichedOptionByKey]);

  const selectedOptionKeySet = useMemo(() => new Set(selectedOptionKeys), [selectedOptionKeys]);

  const singleSelectedOption = selectedCreateOptions.length === 1 ? selectedCreateOptions[0] : null;

  const autoSingleBudget = useMemo(() => {
    if (!singleSelectedOption) return '';
    const subsidy = computeOptionUnitSubsidy(singleSelectedOption.price, discountMode, discountValue);
    const quotaNum = Number(bulkQuota);
    if (subsidy == null || !Number.isInteger(quotaNum) || quotaNum <= 0) return '';
    return String(Number((subsidy * quotaNum).toFixed(2)));
  }, [singleSelectedOption, discountMode, discountValue, bulkQuota]);

  const effectiveSingleBudget = singleBudgetEdited ? singleBudget : autoSingleBudget;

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
    };
  }, [displayItems]);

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
      formDrawerOpen && editingDetail
        ? getPreviewFingerprint(formState.serviceId, formState.optionId, formState.unitSubsidy)
        : null,
    [formDrawerOpen, editingDetail, formState.serviceId, formState.optionId, formState.unitSubsidy]
  );

  const livePreviewPayload = useMemo(() => {
    if (!formDrawerOpen || !editingDetail) return null;
    const subsidy = Number(formState.unitSubsidy);
    if (!formState.serviceId || !formState.optionId || !formState.unitSubsidy.trim() || !Number.isFinite(subsidy) || subsidy <= 0) {
      return null;
    }
    return {
      serviceId: formState.serviceId,
      optionId: formState.optionId,
      unitSubsidy: subsidy,
    };
  }, [formDrawerOpen, editingDetail, formState.serviceId, formState.optionId, formState.unitSubsidy]);

  useEffect(() => {
    if (!formDrawerOpen || !editingDetail || !desiredPreviewFingerprint || !livePreviewPayload) {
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
    editingDetail,
    desiredPreviewFingerprint,
    livePreviewPayload,
    previewRefreshNonce,
  ]);

  const startsAtIsoForBulk = useMemo(
    () => (bulkStartsAtLocal ? vnDateTimeLocalToIso(bulkStartsAtLocal) : ''),
    [bulkStartsAtLocal]
  );
  const endsAtIsoForBulk = useMemo(
    () => (bulkEndsAtLocal ? vnDateTimeLocalToIso(bulkEndsAtLocal) : ''),
    [bulkEndsAtLocal]
  );

  const desiredBulkFingerprint = useMemo(() => {
    if (!formDrawerOpen || editingDetail) return null;
    if (selectedCreateOptions.length === 0 || !discountValue.trim()) return null;
    const keys = selectedCreateOptions.map(o => o.optionKey).join(',');
    return `${keys}|${discountMode}|${discountValue.trim()}|${bulkQuota.trim()}|${startsAtIsoForBulk}|${endsAtIsoForBulk}|${selectedCreateOptions.length === 1 ? effectiveSingleBudget.trim() : ''}`;
  }, [
    formDrawerOpen,
    editingDetail,
    selectedCreateOptions,
    discountMode,
    discountValue,
    bulkQuota,
    startsAtIsoForBulk,
    endsAtIsoForBulk,
    effectiveSingleBudget,
  ]);

  useEffect(() => {
    if (!formDrawerOpen || editingDetail || !desiredBulkFingerprint) {
      setBulkPreviewLoading(false);
      setBulkPreviewsByKey(new Map());
      setBulkPreviewFingerprint(null);
      return;
    }

    const seq = ++bulkPreviewSeq.current;
    const controller = new AbortController();
    setBulkPreviewLoading(true);

    const timer = window.setTimeout(async () => {
      const entries = await Promise.all(
        selectedCreateOptions.map(async (opt): Promise<[string, BulkOptionPreviewResult]> => {
          const unitSubsidy = computeOptionUnitSubsidy(opt.price, discountMode, discountValue);
          const quotaNum = Number(bulkQuota);
          const fallbackBudget =
            unitSubsidy != null && Number.isInteger(quotaNum) && quotaNum > 0
              ? Number((unitSubsidy * quotaNum).toFixed(2))
              : 0;
          const budget =
            selectedCreateOptions.length === 1 && effectiveSingleBudget.trim()
              ? Number(effectiveSingleBudget)
              : fallbackBudget;
          const hasTimeOverlap = Boolean(
            startsAtIsoForBulk &&
              endsAtIsoForBulk &&
              hasEnabledTimeOverlap(opt.optionId, startsAtIsoForBulk, endsAtIsoForBulk, details)
          );

          if (unitSubsidy == null || hasTimeOverlap) {
            return [
              opt.optionKey,
              {
                optionKey: opt.optionKey,
                unitSubsidy,
                budget: Number.isFinite(budget) ? budget : 0,
                response: null,
                hasTimeOverlap,
              },
            ];
          }

          try {
            const response = await adminFlashSaleService.previewFlashSale(
              { serviceId: opt.serviceId, optionId: opt.optionId, unitSubsidy },
              controller.signal
            );
            return [
              opt.optionKey,
              {
                optionKey: opt.optionKey,
                unitSubsidy,
                budget: Number.isFinite(budget) ? budget : 0,
                response,
                hasTimeOverlap: false,
              },
            ];
          } catch (err) {
            const mapped = getAdminFlashSaleError(
              err,
              'Không thể tính xem trước tài chính cho gói này.'
            );
            return [
              opt.optionKey,
              {
                optionKey: opt.optionKey,
                unitSubsidy,
                budget: Number.isFinite(budget) ? budget : 0,
                response: null,
                errorCode: mapped.code,
                errorMessage: mapped.message,
                hasTimeOverlap: false,
              },
            ];
          }
        })
      );

      if (seq !== bulkPreviewSeq.current || controller.signal.aborted) return;
      setBulkPreviewsByKey(new Map(entries));
      setBulkPreviewFingerprint(desiredBulkFingerprint);
      setBulkPreviewLoading(false);
    }, 260);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    formDrawerOpen,
    editingDetail,
    desiredBulkFingerprint,
    selectedCreateOptions,
    discountMode,
    discountValue,
    bulkQuota,
    effectiveSingleBudget,
    startsAtIsoForBulk,
    endsAtIsoForBulk,
    details,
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
    const defaults = buildDefaultFlashSaleForm();
    const defaultCategoryId = categoryChoices[0]?.id ?? '';
    const defaultVendorId = eligibleVendorChoices[0]?.id ?? '';
    setEditingDetail(null);
    setServiceFilterQuery('');
    setFormState(defaults);
    setCampaignName('');
    setCampaignNameEdited(false);
    setCreateScopeMode('SPECIFIC');
    setCreateCategoryId(defaultCategoryId);
    setCreateVendorId(defaultVendorId);
    setSelectedOptionKeys(enrichedOptions[0] ? [enrichedOptions[0].optionKey] : []);
    setDiscountMode('FIXED');
    setDiscountValue('');
    setBulkQuota('');
    setBulkMaxPerUser('');
    setBulkStartsAtLocal(defaults.startsAtLocal);
    setBulkEndsAtLocal(defaults.endsAtLocal);
    setSingleBudget('');
    setSingleBudgetEdited(false);
    setBulkPreviewsByKey(new Map());
    setBulkPreviewFingerprint(null);
    setBulkPreviewLoading(false);
    setFormError(null);
    setPreviewResponse(null);
    setPreviewFingerprint(null);
    setPreviewError(null);
    setFormDrawerOpen(true);
  };

  const handleChangeCreateScope = (nextScope: FlashSaleCreateScopeMode) => {
    setCreateScopeMode(nextScope);
    setServiceFilterQuery('');
    setFormError(null);
    setSingleBudgetEdited(false);

    if (nextScope === 'CATEGORY') {
      const catId = createCategoryId || categoryChoices[0]?.id || '';
      setCreateCategoryId(catId);
      setSelectedOptionKeys(
        catId ? enrichedOptions.filter(o => o.categoryId === catId).map(o => o.optionKey) : []
      );
      return;
    }

    if (nextScope === 'VENDOR') {
      const venId = createVendorId || eligibleVendorChoices[0]?.id || '';
      setCreateVendorId(venId);
      setSelectedOptionKeys(
        venId ? enrichedOptions.filter(o => o.vendorId === venId).map(o => o.optionKey) : []
      );
      return;
    }

    if (selectedOptionKeys.length === 0 && enrichedOptions[0]) {
      setSelectedOptionKeys([enrichedOptions[0].optionKey]);
    }
  };

  const handleSelectCreateCategory = (nextCatId: string) => {
    setCreateCategoryId(nextCatId);
    setSingleBudgetEdited(false);
    setSelectedOptionKeys(
      nextCatId ? enrichedOptions.filter(o => o.categoryId === nextCatId).map(o => o.optionKey) : []
    );
  };

  const handleSelectCreateVendor = (nextVenId: string) => {
    setCreateVendorId(nextVenId);
    setSingleBudgetEdited(false);
    setSelectedOptionKeys(
      nextVenId ? enrichedOptions.filter(o => o.vendorId === nextVenId).map(o => o.optionKey) : []
    );
  };

  const toggleCreateOptionKey = (optionKey: string) => {
    setSingleBudgetEdited(false);
    setSelectedOptionKeys(prev =>
      prev.includes(optionKey) ? prev.filter(k => k !== optionKey) : [...prev, optionKey]
    );
  };

  const handleSelectAllScoped = () => {
    setSingleBudgetEdited(false);
    setSelectedOptionKeys(prev => {
      const merged = new Set(prev);
      scopedCreateOptions.forEach(o => merged.add(o.optionKey));
      return Array.from(merged);
    });
  };

  const handleDeselectAllScoped = () => {
    setSingleBudgetEdited(false);
    const scopedKeys = new Set(scopedCreateOptions.map(o => o.optionKey));
    setSelectedOptionKeys(prev => prev.filter(k => !scopedKeys.has(k)));
  };

  const handleRemoveInvalidBulkOptions = () => {
    setSingleBudgetEdited(false);
    setSelectedOptionKeys(prev =>
      prev.filter(key => {
        const preview = bulkPreviewsByKey.get(key);
        return !preview || evaluateBulkOptionCreateStatus(preview).canCreate;
      })
    );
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

    if (editingDetail) {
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
        const updated = await adminFlashSaleService.updateFlashSale(
          editingDetail.flashSale.id,
          validation.payload
        );
        setDetails(prev =>
          prev.map(d => (d.flashSale.id === editingDetail.flashSale.id ? updated : d))
        );
        setNotice('Đã lưu cập nhật bản nháp Flash Sale.');
        setFormDrawerOpen(false);
      } catch (err) {
        const mapped = getAdminFlashSaleError(
          err,
          'Không thể cập nhật bản nháp.',
          true
        );
        setFormError(mapped.message);
        if (mapped.outcomeUnknown) {
          await loadWorkspaceData();
        }
      } finally {
        setIsMutating(false);
      }
      return;
    }

    const bulkValidation = buildBulkFlashSalePayloads({
      selectedOptions: selectedCreateOptions,
      previewsByKey: bulkPreviewsByKey,
      discountMode,
      discountValue,
      quotaRaw: bulkQuota,
      maxPerUserRaw: bulkMaxPerUser,
      startsAtLocal: bulkStartsAtLocal,
      endsAtLocal: bulkEndsAtLocal,
      singleBudgetOverrideRaw: selectedCreateOptions.length === 1 ? effectiveSingleBudget : undefined,
    });
    if (!bulkValidation.valid) {
      setFormError(bulkValidation.error);
      return;
    }
    if (!desiredBulkFingerprint || bulkPreviewLoading || bulkPreviewFingerprint !== desiredBulkFingerprint) {
      setFormError('Đang đồng bộ xem trước tài chính từ máy chủ, vui lòng chờ giây lát.');
      return;
    }

    setFormError(null);
    setIsMutating(true);
    try {
      const campaignTitle = (campaignNameEdited ? campaignName : suggestedCampaignName).trim();
      const targetId =
        createScopeMode === 'CATEGORY'
          ? createCategoryId || null
          : createScopeMode === 'VENDOR'
            ? createVendorId || null
            : null;
      const startsAtIso = vnDateTimeLocalToIso(bulkStartsAtLocal);
      const endsAtIso = vnDateTimeLocalToIso(bulkEndsAtLocal);
      if (!startsAtIso || !endsAtIso) {
        setFormError('Vui lòng nhập khung thời gian hợp lệ.');
        return;
      }

      const createdCampaign = await adminFlashSaleService.createCampaign({
        name: campaignTitle,
        scopeType: createScopeMode,
        scopeTargetId: targetId,
        startsAt: startsAtIso,
        endsAt: endsAtIso,
        items: bulkValidation.items.map(i => ({
          serviceId: i.payload.serviceId,
          optionId: i.payload.optionId,
          unitSubsidy: i.payload.unitSubsidy,
          quota: i.payload.quota,
          maxPerUser: i.payload.maxPerUser ?? null,
          budget: i.payload.budget,
        })),
      });

      setExpandedCampaignIds(prev => {
        const next = new Set(prev);
        next.add(createdCampaign.campaign.id);
        return next;
      });
      setViewMode('campaigns');
      setStatusFilter('all');
      setCurrentPage(1);
      await loadWorkspaceData();
      setNotice(
        `Đã tạo đợt chiến dịch "${createdCampaign.campaign.name}" gồm ${createdCampaign.itemCount} gói dịch vụ (trạng thái Bản nháp).`
      );
      setFormDrawerOpen(false);
    } catch (err) {
      const mapped = getAdminFlashSaleError(
        err,
        'Không thể tạo đợt chiến dịch Flash Sale.',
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

  const validSelectedDraftIds = useMemo(() => {
    const draftIdSet = new Set(
      details.filter(d => d.flashSale.status === 'DRAFT').map(d => d.flashSale.id)
    );
    const next = new Set<string>();
    selectedDraftIds.forEach(id => {
      if (draftIdSet.has(id)) next.add(id);
    });
    return next;
  }, [selectedDraftIds, details]);

  const selectedDraftItems = useMemo(
    () => displayItems.filter(item => validSelectedDraftIds.has(item.detail.flashSale.id)),
    [displayItems, validSelectedDraftIds]
  );

  const pageDraftIds = useMemo(
    () =>
      paginatedItems
        .filter(item => item.detail.flashSale.status === 'DRAFT')
        .map(item => item.detail.flashSale.id),
    [paginatedItems]
  );

  const allPageDraftsSelected =
    pageDraftIds.length > 0 && pageDraftIds.every(id => validSelectedDraftIds.has(id));

  const handleToggleSelectDraft = (id: string) => {
    setSelectedDraftIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleTogglePageDrafts = () => {
    setSelectedDraftIds(prev => {
      const next = new Set(prev);
      if (allPageDraftsSelected) {
        pageDraftIds.forEach(id => next.delete(id));
      } else {
        pageDraftIds.forEach(id => next.add(id));
      }
      return next;
    });
  };

  const handleBulkActivateDrafts = async () => {
    if (isMutating || selectedDraftItems.length === 0) return;
    const targets = selectedDraftItems;
    setIsMutating(true);
    try {
      const results = await Promise.allSettled(
        targets.map(item => adminFlashSaleService.activateFlashSale(item.detail.flashSale.id))
      );
      const updatedById = new Map<string, AdminFlashSaleDetail>();
      const failedNames: string[] = [];

      results.forEach((res, idx) => {
        const target = targets[idx];
        if (res.status === 'fulfilled') {
          updatedById.set(target.detail.flashSale.id, res.value);
        } else {
          const mapped = getAdminFlashSaleError(res.reason, 'Không thể kích hoạt.', true);
          failedNames.push(`${target.serviceName} (${mapped.message})`);
        }
      });

      if (updatedById.size > 0) {
        await loadWorkspaceData();
      }

      setSelectedDraftIds(prev => {
        const next = new Set(prev);
        updatedById.forEach((_val, id) => next.delete(id));
        return next;
      });
      setBulkActivateConfirmOpen(false);

      if (failedNames.length === 0) {
        setNotice(`Đã kích hoạt thành công ${updatedById.size} chiến dịch Flash Sale.`);
      } else {
        setNotice(
          `Đã kích hoạt ${updatedById.size}/${targets.length} chiến dịch. Chưa thể kích hoạt: ${failedNames.slice(0, 2).join('; ')}`
        );
      }
    } finally {
      setIsMutating(false);
    }
  };

  const toggleExpandCampaign = (campaignId: string) => {
    setExpandedCampaignIds(prev => {
      const next = new Set(prev);
      if (next.has(campaignId)) next.delete(campaignId);
      else next.add(campaignId);
      return next;
    });
  };

  const handleConfirmCampaignLifecycle = async () => {
    if (!campaignConfirmAction || isMutating) return;
    const { kind, campaign } = campaignConfirmAction;
    const id = campaign.campaign.id;
    setIsMutating(true);
    try {
      if (kind === 'activate') {
        await adminFlashSaleService.activateCampaign(id);
        setNotice(`Đã kích hoạt toàn bộ đợt chiến dịch "${campaign.campaign.name}".`);
      } else if (kind === 'cancel') {
        await adminFlashSaleService.cancelCampaign(id);
        setNotice(`Đã hủy toàn bộ đợt chiến dịch "${campaign.campaign.name}".`);
      } else if (kind === 'delete') {
        await adminFlashSaleService.deleteCampaign(id);
        setExpandedCampaignIds(prev => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        setNotice(`Đã xóa đợt chiến dịch nháp "${campaign.campaign.name}".`);
      }
      setCampaignConfirmAction(null);
      await loadWorkspaceData();
    } catch (err) {
      const mapped = getAdminFlashSaleError(
        err,
        'Không thể xử lý thao tác trên đợt chiến dịch.',
        true
      );
      setNotice(mapped.message);
      setCampaignConfirmAction(null);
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
        await adminFlashSaleService.activateFlashSale(id);
        setNotice(`Đã kích hoạt chiến dịch cho "${item.serviceName}".`);
      } else if (kind === 'cancel') {
        await adminFlashSaleService.cancelFlashSale(id);
        setNotice(`Đã hủy chiến dịch "${item.serviceName}".`);
      } else if (kind === 'delete') {
        await adminFlashSaleService.deleteFlashSale(id);
        if (detailTargetId === id) setDetailTargetId(null);
        setNotice(`Đã xóa bản nháp "${item.serviceName}".`);
      }
      setConfirmAction(null);
      await loadWorkspaceData();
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
      await adminSettingService.updateFlashSaleSubsidyPolicy(validation.payload);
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
  }, [formDrawerOpen, formState.endsAtLocal, bulkEndsAtLocal, previewRefreshNonce]);

  const bulkCheck = useMemo(() => {
    if (!formDrawerOpen || editingDetail) return null;
    return buildBulkFlashSalePayloads({
      selectedOptions: selectedCreateOptions,
      previewsByKey: bulkPreviewsByKey,
      discountMode,
      discountValue,
      quotaRaw: bulkQuota,
      maxPerUserRaw: bulkMaxPerUser,
      startsAtLocal: bulkStartsAtLocal,
      endsAtLocal: bulkEndsAtLocal,
      singleBudgetOverrideRaw: selectedCreateOptions.length === 1 ? effectiveSingleBudget : undefined,
      nowMs: formClockMs || undefined,
    });
  }, [
    formDrawerOpen,
    editingDetail,
    selectedCreateOptions,
    bulkPreviewsByKey,
    discountMode,
    discountValue,
    bulkQuota,
    bulkMaxPerUser,
    bulkStartsAtLocal,
    bulkEndsAtLocal,
    effectiveSingleBudget,
    formClockMs,
  ]);

  const suggestedCampaignName = suggestCampaignName(
    createScopeMode,
    createCategoryId ? categoryMap.get(createCategoryId) : undefined,
    createVendorId ? vendorMap.get(createVendorId) : undefined
  );

  const effectiveCampaignName = campaignNameEdited ? campaignName : suggestedCampaignName;
  const campaignNameCheck = validateCampaignName(effectiveCampaignName);

  const bulkPreviewSynced = Boolean(
    desiredBulkFingerprint && bulkPreviewFingerprint === desiredBulkFingerprint && !bulkPreviewLoading
  );
  const bulkCanSubmit = bulkPreviewSynced && Boolean(bulkCheck?.valid) && campaignNameCheck.valid;

  const displayItemBySaleId = useMemo(() => {
    const map = new Map<string, FlashSaleDisplayItem>();
    displayItems.forEach(item => map.set(item.detail.flashSale.id, item));
    return map;
  }, [displayItems]);

  const campaignNameById = useMemo(() => {
    const map = new Map<string, string>();
    campaigns.forEach(c => map.set(c.campaign.id, c.campaign.name));
    return map;
  }, [campaigns]);

  const campaignStatusCounts = useMemo(
    () => ({
      all: campaigns.length,
      ENABLED: campaigns.filter(c => c.status === 'ENABLED').length,
      DRAFT: campaigns.filter(c => c.status === 'DRAFT').length,
      CANCELLED: campaigns.filter(c => c.status === 'CANCELLED').length,
    }),
    [campaigns]
  );

  const activeStatusCounts = viewMode === 'campaigns' ? campaignStatusCounts : statusCounts;

  const filteredCampaigns = useMemo(
    () =>
      filterCampaignDetails(
        campaigns,
        searchQuery,
        statusFilter,
        categoryMap,
        vendorMap,
        serviceInfoMap
      ),
    [campaigns, searchQuery, statusFilter, categoryMap, vendorMap, serviceInfoMap]
  );

  const campaignTotalPages = Math.ceil(filteredCampaigns.length / PAGE_SIZE) || 1;
  const activeCampaignPage = Math.min(Math.max(1, currentPage), campaignTotalPages);
  const paginatedCampaigns = useMemo(() => {
    const start = (activeCampaignPage - 1) * PAGE_SIZE;
    return filteredCampaigns.slice(start, start + PAGE_SIZE);
  }, [filteredCampaigns, activeCampaignPage]);

  const bulkHasInvalidSelected = useMemo(
    () =>
      selectedCreateOptions.some(opt => {
        const p = bulkPreviewsByKey.get(opt.optionKey);
        return p ? !evaluateBulkOptionCreateStatus(p).canCreate : false;
      }),
    [selectedCreateOptions, bulkPreviewsByKey]
  );

  const bulkEndAtExpired = useMemo(() => {
    if (!formClockMs || !endsAtIsoForBulk) return false;
    return new Date(endsAtIsoForBulk).getTime() <= formClockMs;
  }, [endsAtIsoForBulk, formClockMs]);

  const bulkTotalPlannedBudget = useMemo(
    () => (bulkCheck?.items ?? []).reduce((sum, item) => sum + item.payload.budget, 0),
    [bulkCheck]
  );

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
              { value: 'all', label: 'Tất cả', count: activeStatusCounts.all },
              { value: 'ENABLED', label: 'Đang kích hoạt', count: activeStatusCounts.ENABLED },
              { value: 'DRAFT', label: 'Bản nháp', count: activeStatusCounts.DRAFT },
              { value: 'CANCELLED', label: 'Đã hủy', count: activeStatusCounts.CANCELLED },
            ]}
          />

          <div className="admin-flash-sales__view-switch" role="tablist" aria-label="Chế độ xem Flash Sale">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'campaigns'}
              className={`admin-flash-sales__view-btn ${
                viewMode === 'campaigns' ? 'admin-flash-sales__view-btn--active' : ''
              }`}
              onClick={() => {
                setOpenMenuState(null);
                setViewMode('campaigns');
                setCurrentPage(1);
              }}
            >
              Đợt chiến dịch ({campaigns.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'items'}
              className={`admin-flash-sales__view-btn ${
                viewMode === 'items' ? 'admin-flash-sales__view-btn--active' : ''
              }`}
              onClick={() => {
                setOpenMenuState(null);
                setViewMode('items');
                setCurrentPage(1);
              }}
            >
              Tất cả gói ({displayItems.length})
            </button>
          </div>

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

        {!loading && !errorMessage && viewMode === 'campaigns' && filteredCampaigns.length === 0 && (
          <AdminState
            kind="empty"
            compact
            title="Chưa có đợt chiến dịch Flash Sale phù hợp"
            description={
              campaigns.length === 0 && displayItems.length > 0
                ? 'Hiện có các gói Flash Sale tạo lẻ trước đây. Bạn có thể chuyển sang tab "Tất cả gói" hoặc tạo đợt chiến dịch mới.'
                : 'Thử thay đổi từ khóa tìm kiếm, chọn trạng thái khác hoặc tạo đợt chiến dịch mới.'
            }
            action={
              campaigns.length === 0 ? (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <AdminButton variant="primary" onClick={openCreateDrawer}>
                    Tạo Flash Sale
                  </AdminButton>
                  {displayItems.length > 0 && (
                    <AdminButton onClick={() => setViewMode('items')}>
                      Xem tất cả gói ({displayItems.length})
                    </AdminButton>
                  )}
                </div>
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

        {!loading && !errorMessage && viewMode === 'campaigns' && filteredCampaigns.length > 0 && (
          <>
            <div className="admin-flash-sales__table-wrap">
              <table className="admin-flash-sales__table">
                <thead>
                  <tr>
                    <th scope="col" className="admin-flash-sales__checkbox-col" aria-label="Mở rộng" />
                    <th scope="col">Đợt chiến dịch &amp; Phạm vi</th>
                    <th scope="col">Thời gian áp dụng</th>
                    <th scope="col">Tổng hạn mức &amp; Ngân sách</th>
                    <th scope="col">Trạng thái</th>
                    <th scope="col">Thao tác đợt</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedCampaigns.map(c => {
                    const camp = c.campaign;
                    const meta = FLASH_SALE_STATUS_META[c.status];
                    const isExpanded = expandedCampaignIds.has(camp.id);
                    const canActivateCamp = c.draftCount > 0;
                    const canCancelCamp = c.status !== 'CANCELLED' && (c.enabledCount > 0 || c.draftCount > 0);
                    const canDeleteCamp = c.enabledCount === 0 && c.cancelledCount === 0;
                    const scopeLabel = getCampaignScopeLabel(camp, categoryMap, vendorMap);
                    const breakdownParts = [
                      c.enabledCount > 0 ? `${c.enabledCount} đang bật` : null,
                      c.draftCount > 0 ? `${c.draftCount} bản nháp` : null,
                      c.cancelledCount > 0 ? `${c.cancelledCount} đã hủy` : null,
                    ].filter(Boolean);

                    return (
                      <Fragment key={camp.id}>
                        <tr>
                          <td className="admin-flash-sales__checkbox-col">
                            <button
                              type="button"
                              className="admin-flash-sales__expand-btn"
                              aria-label={isExpanded ? `Thu gọn ${camp.name}` : `Mở rộng ${camp.name}`}
                              aria-expanded={isExpanded}
                              onClick={() => toggleExpandCampaign(camp.id)}
                            >
                              {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            </button>
                          </td>

                          <td>
                            <div className="admin-flash-sales__cell-main">{camp.name}</div>
                            <div className="admin-flash-sales__campaign-meta">
                              <span className="admin-flash-sales__badge admin-flash-sales__badge--teal">
                                {scopeLabel}
                              </span>
                              <span className="admin-flash-sales__cell-sub">
                                {c.itemCount} gói{breakdownParts.length > 0 ? ` (${breakdownParts.join(' · ')})` : ''}
                              </span>
                            </div>
                          </td>

                          <td>
                            <div className="admin-flash-sales__num">{formatVnDateTime(camp.startsAt)}</div>
                            <div className="admin-flash-sales__cell-sub admin-flash-sales__num">
                              đến {formatVnDateTime(camp.endsAt)}
                            </div>
                          </td>

                          <td className="admin-flash-sales__num">
                            <div>
                              {c.usedQuota} / {c.totalQuota} suất
                            </div>
                            <div className="admin-flash-sales__cell-sub">
                              {formatVnd(c.consumedBudget)} / {formatVnd(c.totalBudget)}
                            </div>
                          </td>

                          <td>
                            <AdminBadge tone={meta.tone}>{meta.label}</AdminBadge>
                          </td>

                          <td>
                            <div className="admin-flash-sales__campaign-actions">
                              {canActivateCamp && (
                                <AdminButton
                                  variant="primary"
                                  disabled={isMutating}
                                  onClick={() => setCampaignConfirmAction({ kind: 'activate', campaign: c })}
                                >
                                  <Play size={14} aria-hidden="true" />
                                  Kích hoạt cả đợt
                                </AdminButton>
                              )}
                              {canCancelCamp && (
                                <AdminButton
                                  disabled={isMutating}
                                  onClick={() => setCampaignConfirmAction({ kind: 'cancel', campaign: c })}
                                >
                                  Hủy đợt
                                </AdminButton>
                              )}
                              {canDeleteCamp && (
                                <AdminButton
                                  variant="danger"
                                  disabled={isMutating}
                                  onClick={() => setCampaignConfirmAction({ kind: 'delete', campaign: c })}
                                >
                                  Xóa
                                </AdminButton>
                              )}
                            </div>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="admin-flash-sales__nested-row">
                            <td colSpan={6}>
                              <div className="admin-flash-sales__nested-card">
                                <table className="admin-flash-sales__nested-table">
                                  <thead>
                                    <tr>
                                      <th>Dịch vụ &amp; Đối tác</th>
                                      <th>Gói áp dụng</th>
                                      <th>Trợ giá &amp; Giá sale</th>
                                      <th>Hạn mức &amp; Ngân sách</th>
                                      <th>Trạng thái</th>
                                      <th>Thao tác gói</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {c.items.map(childDetail => {
                                      const fsChild = childDetail.flashSale;
                                      const childDisplay = displayItemBySaleId.get(fsChild.id);
                                      const childMeta = FLASH_SALE_STATUS_META[fsChild.status];
                                      const childCaps = getLifecycleCapabilities(fsChild.status);
                                      const unit = childDisplay?.pricingUnit ?? '';
                                      const refPrice =
                                        childDisplay?.referencePrice ??
                                        childDetail.financialPreview?.originalUnitPrice ??
                                        fsChild.originalUnitPrice ??
                                        null;
                                      return (
                                        <tr key={fsChild.id}>
                                          <td>
                                            <div className="admin-flash-sales__cell-main">
                                              {childDisplay?.serviceName ?? getServiceDisplayCode(fsChild.serviceId)}
                                            </div>
                                            <div className="admin-flash-sales__cell-sub">
                                              {childDisplay?.vendorName || 'Chưa rõ đối tác'}
                                            </div>
                                          </td>
                                          <td>
                                            <div>
                                              {childDisplay
                                                ? formatPackageLabel(childDisplay)
                                                : formatPackageLabel({
                                                    optionType: childDetail.optionType,
                                                    optionName: childDetail.optionName,
                                                    pricingUnit: unit,
                                                  })}
                                            </div>
                                            <div className="admin-flash-sales__cell-sub admin-flash-sales__num">
                                              Niêm yết {formatPriceWithUnit(refPrice, unit)}
                                            </div>
                                          </td>
                                          <td className="admin-flash-sales__num">
                                            <div>{formatPriceWithUnit(fsChild.unitSubsidy, unit)}</div>
                                            <div className="admin-flash-sales__cell-sub">
                                              {childDetail.financialPreview
                                                ? `Sale: ${formatPriceWithUnit(childDetail.financialPreview.customerPayable, unit)}`
                                                : 'Chưa có giá sau trợ giá'}
                                            </div>
                                          </td>
                                          <td className="admin-flash-sales__num">
                                            <div>
                                              {childDetail.usage?.quantity ?? 0} / {fsChild.quota} suất
                                              {fsChild.maxPerUser != null ? ` · Tối đa ${fsChild.maxPerUser}/khách` : ''}
                                            </div>
                                            <div className="admin-flash-sales__cell-sub">
                                              {formatVnd(childDetail.usage?.budget ?? 0)} / {formatVnd(fsChild.budget)}
                                            </div>
                                          </td>
                                          <td>
                                            <AdminBadge tone={childMeta.tone}>{childMeta.label}</AdminBadge>
                                          </td>
                                          <td>
                                            <div className="admin-flash-sales__campaign-actions">
                                              <button
                                                type="button"
                                                className="admin-flash-sales__link-btn"
                                                onClick={() => setDetailTargetId(fsChild.id)}
                                              >
                                                Chi tiết
                                              </button>
                                              {childCaps.canEdit && (
                                                <button
                                                  type="button"
                                                  className="admin-flash-sales__link-btn"
                                                  disabled={isMutating}
                                                  onClick={() => openEditDrawer(childDetail)}
                                                >
                                                  Sửa
                                                </button>
                                              )}
                                              {childCaps.canActivate && childDisplay && (
                                                <button
                                                  type="button"
                                                  className="admin-flash-sales__link-btn"
                                                  disabled={isMutating}
                                                  onClick={() =>
                                                    setConfirmAction({ kind: 'activate', item: childDisplay })
                                                  }
                                                >
                                                  Kích hoạt
                                                </button>
                                              )}
                                              {childCaps.canCancel && childDisplay && (
                                                <button
                                                  type="button"
                                                  className="admin-flash-sales__link-btn"
                                                  disabled={isMutating}
                                                  onClick={() =>
                                                    setConfirmAction({ kind: 'cancel', item: childDisplay })
                                                  }
                                                >
                                                  Hủy
                                                </button>
                                              )}
                                              {childCaps.canDelete && childDisplay && (
                                                <button
                                                  type="button"
                                                  className="admin-flash-sales__link-btn"
                                                  disabled={isMutating}
                                                  onClick={() =>
                                                    setConfirmAction({ kind: 'delete', item: childDisplay })
                                                  }
                                                >
                                                  Xóa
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
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="admin-flash-sales__pagination-wrap">
              <AdminPagination
                currentPage={activeCampaignPage}
                totalPages={campaignTotalPages}
                totalRecords={filteredCampaigns.length}
                pageSize={PAGE_SIZE}
                recordLabel="đợt chiến dịch"
                onPageChange={page => {
                  setOpenMenuState(null);
                  setCurrentPage(page);
                }}
                hideOnSinglePage={false}
              />
            </div>
          </>
        )}

        {!loading && !errorMessage && viewMode === 'items' && filteredItems.length === 0 && (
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

        {!loading && !errorMessage && viewMode === 'items' && filteredItems.length > 0 && (
          <>
            {validSelectedDraftIds.size > 0 && (
              <div className="admin-flash-sales__bulk-bar" role="region" aria-label="Thao tác hàng loạt bản nháp">
                <span>
                  Đã chọn <strong>{validSelectedDraftIds.size}</strong> bản nháp Flash Sale
                </span>
                <div className="admin-flash-sales__bulk-bar-actions">
                  <AdminButton
                    disabled={isMutating}
                    onClick={() => setSelectedDraftIds(new Set())}
                  >
                    Bỏ chọn
                  </AdminButton>
                  <AdminButton
                    variant="primary"
                    loading={isMutating}
                    disabled={isMutating}
                    onClick={() => setBulkActivateConfirmOpen(true)}
                  >
                    Kích hoạt đã chọn ({validSelectedDraftIds.size})
                  </AdminButton>
                </div>
              </div>
            )}

            <div className="admin-flash-sales__table-wrap">
              <table className="admin-flash-sales__table">
                <thead>
                  <tr>
                    <th scope="col" className="admin-flash-sales__checkbox-col">
                      <input
                        type="checkbox"
                        className="admin-flash-sales__checkbox"
                        aria-label="Chọn tất cả bản nháp trên trang"
                        disabled={pageDraftIds.length === 0 || isMutating}
                        checked={pageDraftIds.length > 0 && allPageDraftsSelected}
                        onChange={handleTogglePageDrafts}
                      />
                    </th>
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
                    const actionableIssue =
                      fs.status !== 'CANCELLED' && item.detail.policyIssue !== 'COMMISSION_POLICY_MISSING'
                        ? item.detail.policyIssue
                        : null;
                    const isMenuOpen = openMenuState?.flashSaleId === fs.id;
                    const rowStatusNote = actionableIssue ? translateFlashSaleIssueCode(actionableIssue) : null;
                    const isDraftRow = fs.status === 'DRAFT';

                    return (
                      <tr key={fs.id}>
                        <td className="admin-flash-sales__checkbox-col">
                          {isDraftRow ? (
                            <input
                              type="checkbox"
                              className="admin-flash-sales__checkbox"
                              aria-label={`Chọn bản nháp ${item.serviceName}`}
                              disabled={isMutating}
                              checked={validSelectedDraftIds.has(fs.id)}
                              onChange={() => handleToggleSelectDraft(fs.id)}
                            />
                          ) : null}
                        </td>
                        <td>
                          <div className="admin-flash-sales__cell-main">{item.serviceName}</div>
                          <div className="admin-flash-sales__cell-sub">
                            {item.vendorName || 'Chưa rõ đối tác'}
                          </div>
                          {fs.campaignId && campaignNameById.get(fs.campaignId) && (
                            <span className="admin-flash-sales__campaign-chip">
                              <Layers size={11} aria-hidden="true" />
                              {campaignNameById.get(fs.campaignId)}
                            </span>
                          )}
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
                            {fs.maxPerUser != null ? ` · Tối đa ${fs.maxPerUser}/khách` : ''}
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
                            {rowStatusNote && (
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
            if (fs.status === 'CANCELLED' || !d.policyIssue || d.policyIssue === 'COMMISSION_POLICY_MISSING') {
              return null;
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
                      ? 'Chiến dịch đã hủy và chưa có dữ liệu phân bổ hoa hồng.'
                      : d.policyIssue === 'COMMISSION_POLICY_MISSING'
                        ? 'Chưa có dữ liệu xem trước phân bổ tài chính cho chiến dịch này.'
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
                    <span className="admin-flash-sales__kv-label">Giới hạn mỗi khách</span>
                    <span className="admin-flash-sales__kv-value">
                      {fs.maxPerUser != null ? `Tối đa ${fs.maxPerUser} suất/khách` : 'Không giới hạn'}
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
        description={
          editingDetail
            ? 'Cập nhật thông số bản nháp và kiểm tra lại phân bổ tài chính trước khi kích hoạt.'
            : 'Chọn phạm vi áp dụng (cụ thể, danh mục hoặc đối tác), cấu hình trợ giá chung và tạo hàng loạt bản nháp.'
        }
        footer={
          <div className="admin-flash-sales__drawer-footer">
            <span className="admin-flash-sales__help">
              {editingDetail
                ? previewLoading
                  ? 'Đang lấy xem trước tài chính từ hệ thống...'
                  : !draftGate.canSubmit && draftGate.reason
                    ? draftGate.reason
                    : previewResponse
                      ? 'Đã xác nhận xem trước tài chính hợp lệ.'
                      : draftGate.reason || 'Nhập đầy đủ thông tin chiến dịch để lưu bản nháp.'
                : !campaignNameCheck.valid
                  ? campaignNameCheck.error
                  : selectedCreateOptions.length === 0
                    ? 'Chọn ít nhất 1 gói dịch vụ để tạo đợt chiến dịch.'
                    : bulkPreviewLoading
                      ? 'Đang kiểm tra tài chính từ hệ thống cho các gói đã chọn...'
                      : bulkCheck?.error
                        ? bulkCheck.error
                        : !bulkPreviewSynced
                          ? 'Đang đồng bộ dữ liệu xem trước...'
                          : `Sẵn sàng tạo đợt "${effectiveCampaignName.trim()}" (${selectedCreateOptions.length} gói · Dự kiến ${formatVnd(bulkTotalPlannedBudget)}).`}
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
                disabled={isMutating || (editingDetail ? !draftGate.canSubmit : !bulkCanSubmit)}
              >
                {editingDetail
                  ? 'Lưu thay đổi'
                  : selectedCreateOptions.length > 1
                    ? `Tạo đợt (${selectedCreateOptions.length} gói)`
                    : 'Tạo đợt chiến dịch'}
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

          {!editingDetail ? (
            <>
              <section className="admin-flash-sales__section">
                <h3 className="admin-flash-sales__section-title">Thông tin đợt chiến dịch</h3>
                <div className="admin-flash-sales__field">
                  <label htmlFor="bulk-campaign-name">Tên đợt chiến dịch *</label>
                  <input
                    id="bulk-campaign-name"
                    type="text"
                    required
                    maxLength={160}
                    className="admin-flash-sales__input"
                    value={effectiveCampaignName}
                    onChange={e => {
                      setCampaignName(e.target.value);
                      setCampaignNameEdited(true);
                    }}
                    placeholder="Ví dụ: Flash Sale Lặn ngắm san hô Cuối năm"
                  />
                </div>
              </section>

              {/* Bước 1: Phạm vi áp dụng & danh sách gói */}
              <section className="admin-flash-sales__section">
                <h3 className="admin-flash-sales__section-title">1. Phạm vi áp dụng &amp; Gói dịch vụ</h3>
                <div className="admin-flash-sales__scope-tabs" role="tablist" aria-label="Phạm vi tạo Flash Sale">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={createScopeMode === 'SPECIFIC'}
                    className={`admin-flash-sales__scope-tab ${
                      createScopeMode === 'SPECIFIC' ? 'admin-flash-sales__scope-tab--active' : ''
                    }`}
                    onClick={() => handleChangeCreateScope('SPECIFIC')}
                  >
                    Dịch vụ / gói cụ thể
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={createScopeMode === 'CATEGORY'}
                    className={`admin-flash-sales__scope-tab ${
                      createScopeMode === 'CATEGORY' ? 'admin-flash-sales__scope-tab--active' : ''
                    }`}
                    onClick={() => handleChangeCreateScope('CATEGORY')}
                  >
                    Theo Danh mục
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={createScopeMode === 'VENDOR'}
                    className={`admin-flash-sales__scope-tab ${
                      createScopeMode === 'VENDOR' ? 'admin-flash-sales__scope-tab--active' : ''
                    }`}
                    onClick={() => handleChangeCreateScope('VENDOR')}
                  >
                    Theo Đối tác
                  </button>
                </div>

                {createScopeMode === 'CATEGORY' && (
                  <div className="admin-flash-sales__field">
                    <label htmlFor="bulk-scope-category">Chọn danh mục dịch vụ</label>
                    <select
                      id="bulk-scope-category"
                      className="admin-flash-sales__select"
                      value={createCategoryId}
                      onChange={e => handleSelectCreateCategory(e.target.value)}
                    >
                      <option value="">-- Chọn danh mục --</option>
                      {categoryChoices.map(cat => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name} ({cat.count} gói đủ điều kiện)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {createScopeMode === 'VENDOR' && (
                  <div className="admin-flash-sales__field">
                    <label htmlFor="bulk-scope-vendor">Chọn đối tác cung cấp</label>
                    <select
                      id="bulk-scope-vendor"
                      className="admin-flash-sales__select"
                      value={createVendorId}
                      onChange={e => handleSelectCreateVendor(e.target.value)}
                    >
                      <option value="">-- Chọn đối tác --</option>
                      {eligibleVendorChoices.map(vendor => (
                        <option key={vendor.id} value={vendor.id}>
                          {vendor.name} ({vendor.count} gói đủ điều kiện)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="admin-flash-sales__field">
                  <label htmlFor="bulk-service-filter">Lọc nhanh gói trong danh sách</label>
                  <input
                    id="bulk-service-filter"
                    type="search"
                    className="admin-flash-sales__input"
                    value={serviceFilterQuery}
                    onChange={e => setServiceFilterQuery(e.target.value)}
                    placeholder="Tìm theo tên dịch vụ, tên gói hoặc đối tác..."
                  />
                </div>

                <div className="admin-flash-sales__checklist-head">
                  <span>
                    Hiển thị <strong>{scopedCreateOptions.length}</strong> gói · Đã chọn{' '}
                    <strong>{selectedCreateOptions.length}</strong> gói
                  </span>
                  <div className="admin-flash-sales__checklist-actions">
                    <button
                      type="button"
                      className="admin-flash-sales__link-btn"
                      onClick={handleSelectAllScoped}
                      disabled={scopedCreateOptions.length === 0}
                    >
                      Chọn tất cả
                    </button>
                    <button
                      type="button"
                      className="admin-flash-sales__link-btn"
                      onClick={handleDeselectAllScoped}
                      disabled={selectedCreateOptions.length === 0}
                    >
                      Bỏ chọn
                    </button>
                  </div>
                </div>

                <div className="admin-flash-sales__option-checklist">
                  {scopedCreateOptions.length === 0 ? (
                    <span className="admin-flash-sales__help">
                      Không có gói dịch vụ đủ điều kiện trong phạm vi đã chọn.
                    </span>
                  ) : (
                    scopedCreateOptions.map(opt => {
                      const checked = selectedOptionKeySet.has(opt.optionKey);
                      const computedSubsidy = computeOptionUnitSubsidy(opt.price, discountMode, discountValue);
                      return (
                        <label
                          key={opt.optionKey}
                          className={`admin-flash-sales__option-row ${
                            checked ? 'admin-flash-sales__option-row--checked' : ''
                          }`}
                        >
                          <input
                            type="checkbox"
                            className="admin-flash-sales__checkbox"
                            checked={checked}
                            onChange={() => toggleCreateOptionKey(opt.optionKey)}
                          />
                          <div className="admin-flash-sales__option-meta">
                            <div className="admin-flash-sales__option-title">
                              {opt.name} · {formatPackageLabel(opt)}
                            </div>
                            <div className="admin-flash-sales__option-sub">
                              {opt.vendorName}
                              {opt.categoryName ? ` · ${opt.categoryName}` : ''} · Giá niêm yết{' '}
                              {formatPriceWithUnit(opt.price, opt.pricingUnit)}
                              {computedSubsidy !== null && computedSubsidy > 0
                                ? ` · Trợ giá ${formatVnd(computedSubsidy)}`
                                : ''}
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </section>

              {/* Bước 2: Mức trợ giá & hạn mức */}
              <section className="admin-flash-sales__section">
                <h3 className="admin-flash-sales__section-title">2. Cấu hình trợ giá &amp; Hạn mức</h3>
                <div className="admin-flash-sales__scope-tabs" role="tablist" aria-label="Cách tính mức trợ giá">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={discountMode === 'FIXED'}
                    className={`admin-flash-sales__scope-tab ${
                      discountMode === 'FIXED' ? 'admin-flash-sales__scope-tab--active' : ''
                    }`}
                    onClick={() => {
                      setDiscountMode('FIXED');
                      setSingleBudgetEdited(false);
                    }}
                  >
                    Số tiền (VNĐ)
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={discountMode === 'PERCENT'}
                    className={`admin-flash-sales__scope-tab ${
                      discountMode === 'PERCENT' ? 'admin-flash-sales__scope-tab--active' : ''
                    }`}
                    onClick={() => {
                      setDiscountMode('PERCENT');
                      setSingleBudgetEdited(false);
                    }}
                  >
                    Phần trăm (%)
                  </button>
                </div>

                <div className="admin-flash-sales__form-grid">
                  <div className="admin-flash-sales__field">
                    <label htmlFor="bulk-discount-value">
                      {discountMode === 'PERCENT' ? 'Mức giảm (% trên giá niêm yết)' : 'Trợ giá / đơn vị (VNĐ)'}
                    </label>
                    <input
                      id="bulk-discount-value"
                      type="number"
                      min={0}
                      max={discountMode === 'PERCENT' ? 100 : undefined}
                      step={discountMode === 'PERCENT' ? '0.1' : '1000'}
                      required
                      className="admin-flash-sales__input"
                      value={discountValue}
                      onChange={e => {
                        setDiscountValue(e.target.value);
                        setSingleBudgetEdited(false);
                      }}
                      placeholder={discountMode === 'PERCENT' ? 'Ví dụ: 10' : 'Ví dụ: 100000'}
                    />
                  </div>

                  <div className="admin-flash-sales__field">
                    <label htmlFor="bulk-quota">Hạn mức suất / gói</label>
                    <input
                      id="bulk-quota"
                      type="number"
                      min={1}
                      step={1}
                      required
                      className="admin-flash-sales__input"
                      value={bulkQuota}
                      onChange={e => {
                        setBulkQuota(e.target.value);
                        setSingleBudgetEdited(false);
                      }}
                    />
                  </div>

                  <div className="admin-flash-sales__field">
                    <label htmlFor="bulk-max-per-user">Giới hạn mỗi khách (tùy chọn)</label>
                    <input
                      id="bulk-max-per-user"
                      type="number"
                      min={1}
                      step={1}
                      className="admin-flash-sales__input"
                      value={bulkMaxPerUser}
                      onChange={e => setBulkMaxPerUser(e.target.value)}
                      placeholder="Không giới hạn"
                    />
                  </div>

                  {singleSelectedOption ? (
                    <div className="admin-flash-sales__field admin-flash-sales__field--full">
                      <label htmlFor="bulk-single-budget">Tổng ngân sách trợ giá (VNĐ)</label>
                      <input
                        id="bulk-single-budget"
                        type="number"
                        min={1}
                        step="1000"
                        required
                        className="admin-flash-sales__input"
                        value={effectiveSingleBudget}
                        onChange={e => {
                          setSingleBudget(e.target.value);
                          setSingleBudgetEdited(true);
                        }}
                      />
                    </div>
                  ) : selectedCreateOptions.length > 1 ? (
                    <div className="admin-flash-sales__field admin-flash-sales__field--full">
                      <span className="admin-flash-sales__help">
                        Khi tạo nhiều gói cùng lúc, ngân sách mỗi chiến dịch tự động bằng{' '}
                        <strong>Trợ giá × Hạn mức suất</strong>. Tổng ngân sách dự kiến:{' '}
                        <strong>{formatVnd(bulkTotalPlannedBudget)}</strong>.
                      </span>
                    </div>
                  ) : null}
                </div>
              </section>

              {/* Bước 3: Khung thời gian */}
              <section className="admin-flash-sales__section">
                <h3 className="admin-flash-sales__section-title">3. Khung thời gian áp dụng</h3>
                <div className="admin-flash-sales__form-grid">
                  <div className="admin-flash-sales__field">
                    <label htmlFor="bulk-start">Thời gian bắt đầu</label>
                    <input
                      id="bulk-start"
                      type="datetime-local"
                      required
                      className="admin-flash-sales__input"
                      value={bulkStartsAtLocal}
                      onChange={e => setBulkStartsAtLocal(e.target.value)}
                    />
                  </div>
                  <div className="admin-flash-sales__field">
                    <label htmlFor="bulk-end">Thời gian kết thúc</label>
                    <input
                      id="bulk-end"
                      type="datetime-local"
                      required
                      className="admin-flash-sales__input"
                      value={bulkEndsAtLocal}
                      onChange={e => setBulkEndsAtLocal(e.target.value)}
                    />
                  </div>
                </div>
                {bulkEndAtExpired && (
                  <div className="admin-flash-sales__alert admin-flash-sales__alert--warning">
                    Thời gian kết thúc đang ở quá khứ. Vui lòng chọn thời điểm trong tương lai.
                  </div>
                )}
                <span className="admin-flash-sales__help">
                  Thời gian nhập theo giờ Việt Nam và tự động chuẩn hóa múi giờ khi gửi hệ thống.
                </span>
              </section>

              {/* Bước 4: Xem trước & kiểm tra điều kiện tạo */}
              <div className="admin-flash-sales__preview-box" aria-live="polite">
                <div className="admin-flash-sales__section-title">
                  <span>4. Kiểm tra tài chính &amp; Điều kiện tạo ({selectedCreateOptions.length} gói)</span>
                  {bulkHasInvalidSelected && (
                    <button
                      type="button"
                      className="admin-flash-sales__link-btn"
                      onClick={handleRemoveInvalidBulkOptions}
                    >
                      Bỏ chọn gói không hợp lệ
                    </button>
                  )}
                </div>

                {selectedCreateOptions.length === 0 && (
                  <span className="admin-flash-sales__help">
                    Chọn ít nhất 1 gói dịch vụ ở Bước 1 để kiểm tra mức trợ giá và điều kiện tạo bản nháp.
                  </span>
                )}

                {selectedCreateOptions.length > 0 && bulkPreviewLoading && (
                  <span className="admin-flash-sales__help">
                    Đang kiểm tra tài chính từ máy chủ cho {selectedCreateOptions.length} gói...
                  </span>
                )}

                {selectedCreateOptions.length > 0 && !bulkPreviewLoading && bulkPreviewFingerprint === desiredBulkFingerprint && (
                  <div className="admin-flash-sales__bulk-preview-list">
                    {selectedCreateOptions.map(opt => {
                      const previewItem = bulkPreviewsByKey.get(opt.optionKey);
                      const optionLabel = `${opt.name} · ${formatPackageLabel(opt)}`;
                      if (!previewItem) {
                        return (
                          <div key={opt.optionKey} className="admin-flash-sales__bulk-preview-row">
                            <div>
                              <div className="admin-flash-sales__option-title">{optionLabel}</div>
                              <div className="admin-flash-sales__option-sub">Chưa có kết quả kiểm tra</div>
                            </div>
                          </div>
                        );
                      }
                      const verdict = evaluateBulkOptionCreateStatus(previewItem);
                      return (
                        <div key={opt.optionKey} className="admin-flash-sales__bulk-preview-row">
                          <div>
                            <div className="admin-flash-sales__option-title">{optionLabel}</div>
                            <div className="admin-flash-sales__option-sub">{verdict.detail}</div>
                          </div>
                          <span className={`admin-flash-sales__badge admin-flash-sales__badge--${verdict.tone}`}>
                            {verdict.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {singleSelectedOption &&
                  !bulkPreviewLoading &&
                  bulkPreviewFingerprint === desiredBulkFingerprint &&
                  (() => {
                    const singlePreview = bulkPreviewsByKey.get(singleSelectedOption.optionKey)?.response;
                    if (!singlePreview) return null;
                    return (
                      <div className="admin-flash-sales__kv-grid">
                        <div className="admin-flash-sales__kv-item">
                          <span className="admin-flash-sales__kv-label">Giá niêm yết / Giá Flash Sale</span>
                          <span className="admin-flash-sales__kv-value">
                            {formatPriceWithUnit(
                              singlePreview.financial.originalUnitPrice,
                              singleSelectedOption.pricingUnit
                            )}{' '}
                            →{' '}
                            {formatPriceWithUnit(
                              singlePreview.financial.customerPayable,
                              singleSelectedOption.pricingUnit
                            )}
                          </span>
                        </div>
                        <div className="admin-flash-sales__kv-item">
                          <span className="admin-flash-sales__kv-label">
                            Hoa hồng ({(singlePreview.financial.commissionRate * 100).toFixed(2)}%)
                          </span>
                          <span className="admin-flash-sales__kv-value">
                            {formatVnd(singlePreview.financial.commissionAmount)}
                          </span>
                        </div>
                        <div className="admin-flash-sales__kv-item">
                          <span className="admin-flash-sales__kv-label">Đối tác thực nhận</span>
                          <span className="admin-flash-sales__kv-value">
                            {formatVnd(singlePreview.financial.vendorReceivable)}
                          </span>
                        </div>
                        <div className="admin-flash-sales__kv-item">
                          <span className="admin-flash-sales__kv-label">Trần trợ giá tối đa / đv</span>
                          <span className="admin-flash-sales__kv-value">
                            {formatVnd(singlePreview.financial.maximumUnitSubsidy)}
                          </span>
                        </div>
                      </div>
                    );
                  })()}
              </div>
            </>
          ) : (
            <>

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

              <div className="admin-flash-sales__field">
                <label htmlFor="fs-max-per-user">Giới hạn mỗi khách (tùy chọn)</label>
                <input
                  id="fs-max-per-user"
                  type="number"
                  min={1}
                  step={1}
                  className="admin-flash-sales__input"
                  value={formState.maxPerUser}
                  onChange={e => setFormState(prev => ({ ...prev, maxPerUser: e.target.value }))}
                  placeholder="Không giới hạn"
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
            </>
          )}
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
            </div>

            <details
              className="admin-flash-sales__advanced"
              open={Number(globalPolicyForm.unitCost) > 0 || Number(globalPolicyForm.minimumMargin) > 0}
            >
              <summary className="admin-flash-sales__advanced-summary">
                Tùy chọn nâng cao — Chi phí đơn vị &amp; Biên giữ lại tối thiểu (mặc định 0 ₫)
              </summary>
              <div className="admin-flash-sales__form-grid admin-flash-sales__advanced-body">
                <div className="admin-flash-sales__field">
                  <label htmlFor="global-policy-cost">Chi phí đơn vị ước tính (VNĐ)</label>
                  <input
                    id="global-policy-cost"
                    type="number"
                    min={0}
                    step="any"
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
                    className="admin-flash-sales__input"
                    value={globalPolicyForm.minimumMargin}
                    onChange={e => setGlobalPolicyForm(prev => ({ ...prev, minimumMargin: e.target.value }))}
                    placeholder="Nhập số tiền >= 0"
                  />
                </div>
              </div>
            </details>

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
              <span className="admin-flash-sales__help">
                Đang áp dụng cấu hình trợ giá mặc định toàn sàn (chưa có mức điều chỉnh riêng).
              </span>
            )}
            {!loadingPolicies && vendorPolicies.length > 0 && (
              <div className="admin-flash-sales__policy-list">
                {vendorPolicies.map(p => (
                  <div key={p.id} className="admin-flash-sales__policy-item">
                    <strong>
                      Mức điều chỉnh số {p.version} · Trần trợ giá {(p.maximumRatio * 100).toFixed(2)}% hoa hồng
                    </strong>
                    <span className="admin-flash-sales__help">
                      Căn cứ: {p.provenance}
                      {(p.unitCost > 0 || p.minimumMargin > 0) &&
                        ` · Chi phí đơn vị: ${formatVnd(p.unitCost)} · Biên tối thiểu: ${formatVnd(p.minimumMargin)}`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <form className="admin-flash-sales__section" onSubmit={handleSavePolicy}>
            <h3 className="admin-flash-sales__section-title">Thiết lập chính sách riêng cho đối tác</h3>
            {policyFormError && (
              <div className="admin-flash-sales__alert admin-flash-sales__alert--error" role="alert">
                {policyFormError}
              </div>
            )}
            <div className="admin-flash-sales__readonly-row">
              <strong>Hoa hồng hiện hành:</strong>{' '}
              {platformConfigRate
                ? `Mặc định sàn ${platformConfigRate}% (ưu tiên quy tắc đối tác mới / danh mục tại Cấu hình hoa hồng)`
                : 'Áp dụng tự động theo trang Cấu hình hoa hồng'}
            </div>

            <div className="admin-flash-sales__form-grid">
              <div className="admin-flash-sales__field admin-flash-sales__field--full">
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

            <details className="admin-flash-sales__advanced">
              <summary className="admin-flash-sales__advanced-summary">
                Tùy chọn nâng cao — Chi phí đơn vị &amp; Biên giữ lại tối thiểu (mặc định 0 ₫)
              </summary>
              <div className="admin-flash-sales__form-grid admin-flash-sales__advanced-body">
                <div className="admin-flash-sales__field">
                  <label htmlFor="policy-cost">Chi phí đơn vị ước tính (VNĐ)</label>
                  <input
                    id="policy-cost"
                    type="number"
                    min={0}
                    step="any"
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
                    className="admin-flash-sales__input"
                    value={policyForm.minimumMargin}
                    onChange={e => setPolicyForm(prev => ({ ...prev, minimumMargin: e.target.value }))}
                    placeholder="Nhập số tiền >= 0"
                  />
                </div>
              </div>
            </details>

            <div className="admin-flash-sales__footer-group" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
              <AdminButton type="submit" variant="primary" loading={savingPolicy} disabled={savingPolicy || !selectedPolicyVendorId}>
                Lưu chính sách trợ giá
              </AdminButton>
            </div>
          </form>
        </div>
      </AdminDialog>

      {/* Bulk Activate Confirmation Modal */}
      <AdminDialog
        open={bulkActivateConfirmOpen}
        onClose={() => !isMutating && setBulkActivateConfirmOpen(false)}
        title={`Kích hoạt ${selectedDraftItems.length} bản nháp Flash Sale`}
        description="Hệ thống sẽ kích hoạt lần lượt từng bản nháp đã chọn. Các chiến dịch trùng khung giờ đang bật hoặc vượt trần trợ giá sẽ được báo riêng."
        footer={
          <div className="admin-flash-sales__footer-group">
            <AdminButton disabled={isMutating} onClick={() => setBulkActivateConfirmOpen(false)}>
              Hủy bỏ
            </AdminButton>
            <AdminButton
              variant="primary"
              loading={isMutating}
              disabled={isMutating || selectedDraftItems.length === 0}
              onClick={handleBulkActivateDrafts}
            >
              Xác nhận kích hoạt ({selectedDraftItems.length})
            </AdminButton>
          </div>
        }
      >
        <div className="admin-flash-sales__bulk-preview-list">
          {selectedDraftItems.map(item => (
            <div key={item.detail.flashSale.id} className="admin-flash-sales__bulk-preview-row">
              <div>
                <div className="admin-flash-sales__option-title">{item.serviceName}</div>
                <div className="admin-flash-sales__option-sub">
                  Hạn mức {item.detail.flashSale.quota} suất · Trợ giá{' '}
                  {formatVnd(item.detail.flashSale.unitSubsidy)}
                </div>
              </div>
              {item.detail.policyIssue && item.detail.policyIssue !== 'COMMISSION_POLICY_MISSING' ? (
                <span className="admin-flash-sales__badge admin-flash-sales__badge--amber">
                  {translateFlashSaleIssueCode(item.detail.policyIssue) || item.detail.policyIssue}
                </span>
              ) : (
                <span className="admin-flash-sales__badge admin-flash-sales__badge--teal">
                  Sẵn sàng
                </span>
              )}
            </div>
          ))}
        </div>
      </AdminDialog>

      {/* Campaign Lifecycle Confirmation Modal */}
      <AdminDialog
        open={Boolean(campaignConfirmAction)}
        onClose={() => !isMutating && setCampaignConfirmAction(null)}
        variant="modal"
        title={
          campaignConfirmAction?.kind === 'activate'
            ? 'Kích hoạt toàn bộ đợt Flash Sale'
            : campaignConfirmAction?.kind === 'cancel'
              ? 'Hủy toàn bộ đợt Flash Sale'
              : 'Xóa đợt Flash Sale nháp'
        }
        description={
          campaignConfirmAction?.kind === 'activate'
            ? 'Hệ thống sẽ kích hoạt toàn bộ các gói bản nháp trong đợt chiến dịch này trong cùng một giao dịch.'
            : campaignConfirmAction?.kind === 'cancel'
              ? 'Toàn bộ gói đang bật hoặc bản nháp thuộc đợt sẽ dừng áp dụng ngay lập tức.'
              : 'Đợt chiến dịch và toàn bộ gói bản nháp bên trong sẽ bị xóa khỏi hệ thống.'
        }
        footer={
          <>
            <AdminButton disabled={isMutating} onClick={() => setCampaignConfirmAction(null)}>
              Quay lại
            </AdminButton>
            <AdminButton
              variant={campaignConfirmAction?.kind === 'activate' ? 'primary' : 'danger'}
              loading={isMutating}
              disabled={isMutating}
              onClick={handleConfirmCampaignLifecycle}
            >
              {campaignConfirmAction?.kind === 'activate'
                ? 'Xác nhận kích hoạt cả đợt'
                : campaignConfirmAction?.kind === 'cancel'
                  ? 'Xác nhận hủy cả đợt'
                  : 'Xác nhận xóa đợt'}
            </AdminButton>
          </>
        }
      >
        {campaignConfirmAction && (
          <div className="admin-flash-sales__section">
            <div className="admin-flash-sales__kv-grid">
              <div className="admin-flash-sales__kv-item">
                <span className="admin-flash-sales__kv-label">Tên đợt chiến dịch</span>
                <span className="admin-flash-sales__kv-value">{campaignConfirmAction.campaign.campaign.name}</span>
              </div>
              <div className="admin-flash-sales__kv-item">
                <span className="admin-flash-sales__kv-label">Phạm vi &amp; Số gói</span>
                <span className="admin-flash-sales__kv-value">
                  {getCampaignScopeLabel(campaignConfirmAction.campaign.campaign, categoryMap, vendorMap)} ·{' '}
                  {campaignConfirmAction.campaign.itemCount} gói
                </span>
              </div>
              <div className="admin-flash-sales__kv-item">
                <span className="admin-flash-sales__kv-label">Tổng hạn mức</span>
                <span className="admin-flash-sales__kv-value">{campaignConfirmAction.campaign.totalQuota} suất</span>
              </div>
              <div className="admin-flash-sales__kv-item">
                <span className="admin-flash-sales__kv-label">Tổng ngân sách</span>
                <span className="admin-flash-sales__kv-value">
                  {formatVnd(campaignConfirmAction.campaign.totalBudget)}
                </span>
              </div>
            </div>
          </div>
        )}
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
