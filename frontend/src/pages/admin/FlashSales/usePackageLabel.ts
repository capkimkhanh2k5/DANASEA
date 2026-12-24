import { useEffect, useRef, useState } from 'react';
import { serviceCatalogService } from '../../../services/serviceCatalogService';
import type { FlashSaleEligibleOption } from '../../../types/adminFlashSale';
import { formatPackageLabel, getOptionDisplayCode } from './flashSalesModel';

// Only load names for visible services. Never replace eligibility or financial fields.
export function usePackageLabel(open: boolean, options: FlashSaleEligibleOption[], editingService?: string) {
  const [names, setNames] = useState(new Map<string, string>());
  const fetched = useRef(new Set<string>());
  useEffect(() => {
    if (!open || (!options.length && !editingService)) return;
    const load = async (id: string) => {
      if (fetched.current.has(id)) return;
      fetched.current.add(id);
      try {
        const service = await serviceCatalogService.getServiceDetail(id, { silent: true });
        setNames(prev => {
          const next = new Map(prev);
          for (const o of service.options ?? []) {
            next.set(id + ':' + o.id, formatPackageLabel({ ...o, optionName: o.name }));
          }
          return next;
        });
      } catch {
        fetched.current.delete(id);
      }
    };
    if (editingService) { void load(editingService); return; }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const id = entry.target.getAttribute('data-fs-service');
        if (id && entry.isIntersecting) void load(id);
      }
    });
    document.querySelectorAll('#admin-flash-sale-form [data-fs-service]').forEach(row => observer.observe(row));
    return () => observer.disconnect();
  }, [open, editingService, options]);
  return (o: FlashSaleEligibleOption) => names.get(o.serviceId + ':' + o.optionId) ??
    (o.optionName ? formatPackageLabel(o) : getOptionDisplayCode(o.optionId, o.optionCode) + ' · ' + formatPackageLabel(o));
}
