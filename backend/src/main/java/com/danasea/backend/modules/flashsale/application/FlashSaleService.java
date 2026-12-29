package com.danasea.backend.modules.flashsale.application;

import com.danasea.backend.modules.audit.application.api.AuditLogInternalApi;
import com.danasea.backend.modules.booking.domain.ports.FlashSaleBookingPort;
import com.danasea.backend.modules.flashsale.domain.FlashSale;
import com.danasea.backend.modules.flashsale.domain.FlashSaleCampaign;
import com.danasea.backend.modules.flashsale.domain.FlashSaleException;
import com.danasea.backend.modules.flashsale.domain.FlashSalePricing;
import com.danasea.backend.modules.flashsale.domain.FlashSalePricing.Policy;
import com.danasea.backend.modules.flashsale.domain.FlashSalePricing.Snapshot;
import com.danasea.backend.modules.flashsale.infrastructure.FlashSaleCacheService;
import com.danasea.backend.modules.order.infrastructure.adapters.CommissionPolicyAdapter;
import com.danasea.backend.shared.i18n.LocalizedContentSelector;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
public class FlashSaleService implements FlashSaleBookingPort {
    private static final UUID SNAPSHOT_PLACEHOLDER_VENDOR_ID = new UUID(0L, 0L);

    private final FlashSaleStore store;
    private final AuditLogInternalApi audit;
    private final CommissionPolicyAdapter commissionPolicy;
    private FlashSaleCacheService cache;
    private LocalizedContentSelector localizedContentSelector;
    private Clock clock=Clock.systemUTC();
    private boolean customClock = false;
    @Autowired
    public FlashSaleService(FlashSaleStore store,AuditLogInternalApi audit,
            @Autowired(required=false) CommissionPolicyAdapter commissionPolicy) {
        this.store=store; this.audit=audit; this.commissionPolicy=commissionPolicy;
    }
    public FlashSaleService(FlashSaleStore store,AuditLogInternalApi audit) { this(store,audit,null); }
    @Autowired(required = false)
    public void setCache(FlashSaleCacheService cache) { this.cache = cache; }
    @Autowired(required = false)
    public void setLocalizedContentSelector(LocalizedContentSelector localizedContentSelector) {
        this.localizedContentSelector = localizedContentSelector;
    }
    public void setClock(Clock clock) { this.clock=Objects.requireNonNull(clock); this.customClock = true; }
    private Policy resolvePolicy(UUID vendorId, UUID serviceId) {
        if(commissionPolicy!=null) return commissionPolicy.resolveFlashSalePolicy(vendorId, serviceId, null);
        return store.latestPolicy(vendorId);
    }
    private Policy effectivePolicy(FlashSale s, UUID vendorId) {
        if ("DRAFT".equals(s.status())) {
            return resolvePolicy(vendorId, s.serviceId());
        }
        if (s.policySnapshot() != null) {
            var ps = s.policySnapshot();
            UUID safeVendorId = vendorId != null ? vendorId : SNAPSHOT_PLACEHOLDER_VENDOR_ID;
            return new Policy(
                    s.policyId(),
                    safeVendorId,
                    ps.version() != null && ps.version() > 0 ? ps.version() : 1,
                    ps.commissionRate(),
                    ps.maximumRatio(),
                    ps.unitCost() != null ? ps.unitCost() : BigDecimal.ZERO,
                    ps.minimumMargin() != null ? ps.minimumMargin() : BigDecimal.ZERO,
                    ps.provenance() != null && !ps.provenance().isBlank() ? ps.provenance() : "SNAPSHOT"
            );
        }
        throw new FlashSaleException("COMMISSION_POLICY_MISSING");
    }
    public record Terms(UUID serviceId, UUID optionId, BigDecimal unitSubsidy, OffsetDateTime startsAt,
            OffsetDateTime endsAt, Integer quota, BigDecimal budget, Integer maxPerUser) {
        public Terms(UUID serviceId, UUID optionId, BigDecimal unitSubsidy, OffsetDateTime startsAt,
                OffsetDateTime endsAt, Integer quota, BigDecimal budget) {
            this(serviceId, optionId, unitSubsidy, startsAt, endsAt, quota, budget, null);
        }
    }
    public record CampaignItemRequest(UUID serviceId, UUID optionId, BigDecimal unitSubsidy, Integer quota, BigDecimal budget,
            Integer maxPerUser) {
        public CampaignItemRequest(UUID serviceId, UUID optionId, BigDecimal unitSubsidy, Integer quota, BigDecimal budget) {
            this(serviceId, optionId, unitSubsidy, quota, budget, null);
        }
    }
    public record CreateCampaignRequest(String name, String scopeType, UUID scopeTargetId,
            OffsetDateTime startsAt, OffsetDateTime endsAt, List<CampaignItemRequest> items) {}
    public record PublicOffer(UUID flashSaleId,UUID serviceId,UUID serviceOptionId,String serviceName,String serviceImage,
            BigDecimal originalPrice,BigDecimal salePrice,BigDecimal actualDiscountAmount,BigDecimal actualDiscountPercent,
            Instant startsAt,Instant endsAt,int remainingQuota,String availability,String currency,Integer maxPerUser,
            int totalQuota,Integer userUsed,Integer userRemaining) {
        public PublicOffer(UUID flashSaleId,UUID serviceId,UUID serviceOptionId,String serviceName,String serviceImage,
                BigDecimal originalPrice,BigDecimal salePrice,BigDecimal actualDiscountAmount,BigDecimal actualDiscountPercent,
                Instant startsAt,Instant endsAt,int remainingQuota,String availability,String currency) {
            this(flashSaleId,serviceId,serviceOptionId,serviceName,serviceImage,originalPrice,salePrice,actualDiscountAmount,
                    actualDiscountPercent,startsAt,endsAt,remainingQuota,availability,currency,null,remainingQuota,null,null);
        }
        public PublicOffer(UUID flashSaleId,UUID serviceId,UUID serviceOptionId,String serviceName,String serviceImage,
                BigDecimal originalPrice,BigDecimal salePrice,BigDecimal actualDiscountAmount,BigDecimal actualDiscountPercent,
                Instant startsAt,Instant endsAt,int remainingQuota,String availability,String currency,Integer maxPerUser) {
            this(flashSaleId,serviceId,serviceOptionId,serviceName,serviceImage,originalPrice,salePrice,actualDiscountAmount,
                    actualDiscountPercent,startsAt,endsAt,remainingQuota,availability,currency,maxPerUser,remainingQuota,null,null);
        }
        public PublicOffer(UUID flashSaleId,UUID serviceId,UUID serviceOptionId,String serviceName,String serviceImage,
                BigDecimal originalPrice,BigDecimal salePrice,BigDecimal actualDiscountAmount,BigDecimal actualDiscountPercent,
                Instant startsAt,Instant endsAt,int remainingQuota,String availability,String currency,Integer maxPerUser,
                int totalQuota) {
            this(flashSaleId,serviceId,serviceOptionId,serviceName,serviceImage,originalPrice,salePrice,actualDiscountAmount,
                    actualDiscountPercent,startsAt,endsAt,remainingQuota,availability,currency,maxPerUser,totalQuota,null,null);
        }
    }
    public record AdminDetail(FlashSale flashSale,Snapshot financialPreview,FlashSaleStore.Usage usage,String policyIssue) {}
    public record CampaignDetail(FlashSaleCampaign campaign,String status,int itemCount,int enabledCount,int draftCount,
            int cancelledCount,int totalQuota,int usedQuota,BigDecimal totalBudget,BigDecimal consumedBudget,List<AdminDetail> items) {}
    public record Preview(FlashSaleStore.Option option,Snapshot financial,BigDecimal estimatedPlatformCost,
            BigDecimal minimumRetainedMargin,String policyProvenance,boolean eligible,List<String> warnings) {}
    public Policy configure(Policy p,UUID actor) {
        FlashSalePricing.validate(p);
        Policy saved=store.createPolicy(new Policy(UUID.randomUUID(),p.vendorId(),1,p.rate(),p.maximumRatio(),p.unitCost(),p.minimumMargin(),p.provenance()),actor);
        log(actor,"COMMISSION_POLICY_CREATED",saved.id()); return saved;
    }
    @Transactional(readOnly=true) public List<Policy> policies(UUID vendor) { return store.policies(vendor); }
    @Transactional(readOnly=true) public List<FlashSaleStore.Option> eligible(int page,int size) { page(page,size); return store.eligible(page,size); }
    @Transactional(readOnly=true) public Preview preview(UUID service,UUID option,BigDecimal subsidy) {
        var o=eligibleOption(service,option); var policy=resolvePolicy(o.vendorId(), service);
        return new Preview(o,FlashSalePricing.calculate(o.price(),1,policy,subsidy),policy.unitCost(),policy.minimumMargin(),policy.provenance(),true,List.of());
    }
    public AdminDetail create(Terms t,UUID actor) {
        validate(t); eligibleOption(t.serviceId(),t.optionId());
        var s=new FlashSale(UUID.randomUUID(),t.serviceId(),t.optionId(),"DRAFT",t.unitSubsidy(),t.startsAt().toInstant(),
                t.endsAt().toInstant(),t.quota(),t.budget(),null,null,actor,null,null,t.maxPerUser());
        store.save(s); log(actor,"FLASH_SALE_CREATED",s.id()); return detail(s.id());
    }
    public AdminDetail update(UUID id,Terms t,UUID actor) {
        var old=store.sale(id,true); draft(old); validate(t); eligibleOption(t.serviceId(),t.optionId());
        if (old.campaignId() != null) {
            if (!old.serviceId().equals(t.serviceId())
                    || !old.optionId().equals(t.optionId())
                    || !old.startsAt().equals(t.startsAt().toInstant())
                    || !old.endsAt().equals(t.endsAt().toInstant())) {
                throw new FlashSaleException("CAMPAIGN_ITEM_TERMS_LOCKED");
            }
        }
        store.save(new FlashSale(id,t.serviceId(),t.optionId(),"DRAFT",t.unitSubsidy(),t.startsAt().toInstant(),t.endsAt().toInstant(),
                t.quota(),t.budget(),null,null,old.createdBy(),old.campaignId(),null,t.maxPerUser()));
        log(actor,"FLASH_SALE_UPDATED",id); return detail(id);
    }
    public AdminDetail activate(UUID id,UUID actor) {
        var s=store.sale(id,true);
        if("ENABLED".equals(s.status())) return detail(id);
        draft(s);
        if(!clock.instant().isBefore(s.endsAt())) throw new FlashSaleException("FLASH_SALE_EXPIRED");
        var option=eligibleOption(s.serviceId(),s.optionId());
        requireCampaignScope(campaignOf(s), option);
        var policy=resolvePolicy(option.vendorId(), s.serviceId());
        var snapshot=FlashSalePricing.calculate(option.price(),1,policy,s.unitSubsidy());
        if(s.budget().compareTo(snapshot.subsidyAmount())<0) throw new FlashSaleException("BUDGET_BELOW_ONE_UNIT");
        FlashSale enabledSale = s.enabled(option.price(), policy);
        store.save(enabledSale);
        if (cache != null) cache.evictAfterCommit(id);
        log(actor,"FLASH_SALE_ACTIVATED",id);
        return buildDetail(enabledSale, Map.of(option.optionId(), option), Map.of());
    }
    public AdminDetail cancel(UUID id,UUID actor) {
        var s=store.sale(id,true);
        if(!"CANCELLED".equals(s.status())) {
            store.save(s.cancelled());
            if (cache != null) cache.evictAfterCommit(id);
            log(actor,"FLASH_SALE_CANCELLED",id);
        }
        return detail(id);
    }
    public void delete(UUID id,UUID actor) {
        UUID campaignId = store.sale(id, false).campaignId();
        if (campaignId != null) {
            store.campaign(campaignId, true);
        }
        var sale = store.sale(id, true);
        draft(sale);
        store.delete(id);
        if (campaignId != null && store.salesByCampaign(campaignId, false).isEmpty()) {
            store.deleteCampaign(campaignId);
        }
        log(actor,"FLASH_SALE_DELETED",id);
    }
    @Transactional(readOnly=true) public AdminDetail detail(UUID id) {
        var s = store.sale(id,false);
        return buildDetail(s, Map.of(), Map.of());
    }
    private AdminDetail buildDetail(FlashSale s, Map<UUID, FlashSaleStore.Option> optionMap, Map<UUID, FlashSaleStore.Usage> usageMap) {
        Snapshot snapshot=null; String issue=null;
        try {
            FlashSaleStore.Option o = lookupOption(s, optionMap);
            if (!"DRAFT".equals(s.status()) && s.originalUnitPrice() != null && s.policySnapshot() != null) {
                Policy policy = effectivePolicy(s, o != null ? o.vendorId() : null);
                snapshot = FlashSalePricing.calculate(s.originalUnitPrice(), 1, policy, s.unitSubsidy());
            } else {
                if (o == null || !o.eligible()) {
                    throw new FlashSaleException("FLASH_SALE_INELIGIBLE_OPTION");
                }
                Policy policy = effectivePolicy(s, o.vendorId());
                snapshot = FlashSalePricing.calculate(s.originalUnitPrice()!=null?s.originalUnitPrice():o.price(),1,policy,s.unitSubsidy());
            }
        } catch(FlashSaleException e) { issue=e.code(); }
        FlashSaleStore.Usage usage = (usageMap != null && usageMap.containsKey(s.id()))
                ? usageMap.get(s.id())
                : store.usage(s.id());
        return new AdminDetail(s,snapshot,usage,issue);
    }
    private FlashSaleStore.Option lookupOption(FlashSale s, Map<UUID, FlashSaleStore.Option> optionMap) {
        FlashSaleStore.Option o = optionMap != null ? optionMap.get(s.optionId()) : null;
        if (o != null && s.serviceId().equals(o.serviceId())) {
            return o;
        }
        try {
            return store.option(s.serviceId(), s.optionId());
        } catch (FlashSaleException e) {
            if (!"DRAFT".equals(s.status()) && s.policySnapshot() != null && s.originalUnitPrice() != null) {
                return null;
            }
            throw e;
        }
    }
    public CampaignDetail createCampaign(CreateCampaignRequest req, UUID actor) {
        if(req==null || req.name()==null || req.name().isBlank() || req.name().trim().length()>160)
            throw new FlashSaleException("INVALID_CAMPAIGN_NAME");
        String scope = req.scopeType()==null ? "" : req.scopeType().trim().toUpperCase(java.util.Locale.ROOT);
        if(!"SPECIFIC".equals(scope) && !"CATEGORY".equals(scope) && !"VENDOR".equals(scope))
            throw new FlashSaleException("INVALID_CAMPAIGN_SCOPE");
        UUID effectiveTargetId = "SPECIFIC".equals(scope) ? null : req.scopeTargetId();
        if (!"SPECIFIC".equals(scope) && effectiveTargetId == null) {
            throw new FlashSaleException("INVALID_CAMPAIGN_SCOPE");
        }
        if(req.startsAt()==null || req.endsAt()==null || !req.startsAt().isBefore(req.endsAt()))
            throw new FlashSaleException("INVALID_FLASH_SALE_TERMS");
        if(!req.endsAt().toInstant().isAfter(clock.instant()))
            throw new FlashSaleException("FLASH_SALE_EXPIRED");
        if(req.items()==null || req.items().isEmpty())
            throw new FlashSaleException("EMPTY_CAMPAIGN_ITEMS");
        if(req.items().size()>50)
            throw new FlashSaleException("INVALID_FLASH_SALE_TERMS");
        Set<String> seenOptions = new HashSet<>();
        List<Terms> validatedTerms = new ArrayList<>();
        Map<UUID, FlashSaleStore.Option> prefetchedOptions = new HashMap<>();
        for(CampaignItemRequest item : req.items()) {
            if(item==null) throw new FlashSaleException("INVALID_FLASH_SALE_TERMS");
            Terms t = new Terms(item.serviceId(), item.optionId(), item.unitSubsidy(), req.startsAt(), req.endsAt(), item.quota(), item.budget(), item.maxPerUser());
            validate(t);
            String key = t.serviceId()+":"+t.optionId();
            if(!seenOptions.add(key)) throw new FlashSaleException("DUPLICATE_CAMPAIGN_OPTION");
            var opt = eligibleOption(t.serviceId(), t.optionId());
            if (!matchesScope(scope, effectiveTargetId, opt)) {
                throw new FlashSaleException("CAMPAIGN_ITEM_SCOPE_MISMATCH");
            }
            prefetchedOptions.put(opt.optionId(), opt);
            validatedTerms.add(t);
        }
        UUID campaignId = UUID.randomUUID();
        Instant now = clock.instant();
        var campaign = new FlashSaleCampaign(campaignId, req.name().trim(), scope, effectiveTargetId,
                req.startsAt().toInstant(), req.endsAt().toInstant(), actor, now);
        store.saveCampaign(campaign);
        List<FlashSale> savedSales = new ArrayList<>();
        for(Terms t : validatedTerms) {
            var s = new FlashSale(UUID.randomUUID(), t.serviceId(), t.optionId(), "DRAFT", t.unitSubsidy(),
                    t.startsAt().toInstant(), t.endsAt().toInstant(), t.quota(), t.budget(), null, null, actor, campaignId, null, t.maxPerUser());
            store.save(s);
            savedSales.add(s);
        }
        log(actor,"FLASH_SALE_CAMPAIGN_CREATED",campaignId);
        return buildCampaignDetail(campaign, savedSales, prefetchedOptions, Map.of());
    }
    @Transactional(readOnly=true) public List<CampaignDetail> listCampaigns(int page, int size) {
        page(page, size);
        List<FlashSaleCampaign> campaigns = store.campaigns(page, size);
        if (campaigns.isEmpty()) return List.of();
        List<UUID> campaignIds = campaigns.stream().map(FlashSaleCampaign::id).toList();
        Map<UUID, List<FlashSale>> rawBatched = store.salesByCampaignIds(campaignIds);
        Map<UUID, List<FlashSale>> salesByCampaign = new HashMap<>(campaigns.size());
        List<FlashSale> allSales = new ArrayList<>();
        for (FlashSaleCampaign c : campaigns) {
            List<FlashSale> children = (rawBatched != null && rawBatched.containsKey(c.id()))
                    ? rawBatched.get(c.id())
                    : store.salesByCampaign(c.id(), false);
            salesByCampaign.put(c.id(), children);
            allSales.addAll(children);
        }
        Map<UUID, FlashSaleStore.Option> optionMap = batchOptions(allSales);
        Map<UUID, FlashSaleStore.Usage> usageMap = batchUsages(allSales);
        return campaigns.stream()
                .map(c -> buildCampaignDetail(c, salesByCampaign.getOrDefault(c.id(), List.of()), optionMap, usageMap))
                .toList();
    }
    @Transactional(readOnly=true) public CampaignDetail campaignDetail(UUID id) {
        var c = store.campaign(id, false);
        var children = store.salesByCampaign(id, false);
        return buildCampaignDetail(c, children, batchOptions(children), batchUsages(children));
    }
    public CampaignDetail activateCampaign(UUID id, UUID actor) {
        var c = store.campaign(id, true);
        var children = store.salesByCampaign(id, true);
        boolean hasEnabled = children.stream().anyMatch(s -> "ENABLED".equals(s.status()));
        boolean hasDraft = children.stream().anyMatch(s -> "DRAFT".equals(s.status()));
        if(!hasDraft) {
            if(hasEnabled) return buildCampaignDetail(c, children, batchOptions(children), batchUsages(children));
            throw new FlashSaleException("FLASH_SALE_TERMS_IMMUTABLE");
        }
        List<FlashSale> updated = new ArrayList<>(children.size());
        for(FlashSale s : children) {
            if("DRAFT".equals(s.status())) {
                if(!clock.instant().isBefore(s.endsAt())) throw new FlashSaleException("FLASH_SALE_EXPIRED");
                var option = eligibleOption(s.serviceId(), s.optionId());
                requireCampaignScope(c, option);
                var policy = resolvePolicy(option.vendorId(), s.serviceId());
                var snapshot = FlashSalePricing.calculate(option.price(), 1, policy, s.unitSubsidy());
                if(s.budget().compareTo(snapshot.subsidyAmount()) < 0) throw new FlashSaleException("BUDGET_BELOW_ONE_UNIT");
                FlashSale enabledSale = s.enabled(option.price(), policy);
                store.save(enabledSale);
                updated.add(enabledSale);
            } else {
                updated.add(s);
            }
        }
        if (cache != null) {
            cache.evictSalesAfterCommit(updated.stream().map(FlashSale::id).toList());
        }
        log(actor,"FLASH_SALE_CAMPAIGN_ACTIVATED",id);
        return buildCampaignDetail(c, updated, batchOptions(updated), batchUsages(updated));
    }
    public CampaignDetail cancelCampaign(UUID id, UUID actor) {
        var c = store.campaign(id, true);
        var children = store.salesByCampaign(id, true);
        List<FlashSale> updated = new ArrayList<>(children.size());
        for(FlashSale s : children) {
            if(!"CANCELLED".equals(s.status())) {
                FlashSale cancelledSale = s.cancelled();
                store.save(cancelledSale);
                updated.add(cancelledSale);
            } else {
                updated.add(s);
            }
        }
        if (cache != null) {
            cache.evictSalesAfterCommit(updated.stream().map(FlashSale::id).toList());
        }
        log(actor,"FLASH_SALE_CAMPAIGN_CANCELLED",id);
        return buildCampaignDetail(c, updated, batchOptions(updated), batchUsages(updated));
    }
    public void deleteCampaign(UUID id, UUID actor) {
        store.campaign(id, true);
        var children = store.salesByCampaign(id, true);
        for(FlashSale s : children) {
            draft(s);
        }
        for(FlashSale s : children) {
            store.delete(s.id());
        }
        store.deleteCampaign(id);
        log(actor,"FLASH_SALE_CAMPAIGN_DELETED",id);
    }
    private CampaignDetail buildCampaignDetail(FlashSaleCampaign c, List<FlashSale> sales,
            Map<UUID, FlashSaleStore.Option> optionMap, Map<UUID, FlashSaleStore.Usage> usageMap) {
        List<AdminDetail> details = sales.stream().map(s -> buildDetail(s, optionMap, usageMap)).toList();
        int enabledCount = 0;
        int draftCount = 0;
        int cancelledCount = 0;
        int totalQuota = 0;
        int usedQuota = 0;
        BigDecimal totalBudget = BigDecimal.ZERO;
        BigDecimal consumedBudget = BigDecimal.ZERO;
        for(AdminDetail d : details) {
            FlashSale fs = d.flashSale();
            if("ENABLED".equals(fs.status())) enabledCount++;
            else if("DRAFT".equals(fs.status())) draftCount++;
            else if("CANCELLED".equals(fs.status())) cancelledCount++;
            totalQuota += fs.quota();
            if(fs.budget() != null) totalBudget = totalBudget.add(fs.budget());
            if(d.usage() != null) {
                usedQuota += d.usage().quantity();
                if(d.usage().budget() != null) consumedBudget = consumedBudget.add(d.usage().budget());
            }
        }
        String status = enabledCount > 0 ? "ENABLED" : (draftCount > 0 ? "DRAFT" : "CANCELLED");
        return new CampaignDetail(c, status, details.size(), enabledCount, draftCount, cancelledCount,
                totalQuota, usedQuota, totalBudget, consumedBudget, details);
    }
    @Transactional(readOnly=true) public List<AdminDetail> list(int page,int size) {
        page(page,size);
        List<FlashSale> pageSales = store.sales(page,size);
        if (pageSales.isEmpty()) return List.of();
        Map<UUID, FlashSaleStore.Option> optionMap = batchOptions(pageSales);
        Map<UUID, FlashSaleStore.Usage> usageMap = batchUsages(pageSales);
        return pageSales.stream().map(s -> buildDetail(s, optionMap, usageMap)).toList();
    }
    @Transactional(readOnly=true) public List<PublicOffer> active() {
        if (cache != null && !customClock) {
            return cache.getOrLoadActiveOffers(resolveLanguage(), this::loadActiveOffers);
        }
        return loadActiveOffers();
    }
    @Transactional(readOnly=true) public List<PublicOffer> activeForCustomer(UUID customerId) {
        return enrichForCustomer(active(), customerId);
    }
    private List<PublicOffer> loadActiveOffers() {
        Instant now = clock.instant();
        List<FlashSale> activeSales = store.enabledSales().stream().filter(s -> s.activeAt(now)).toList();
        return toPublicOffers(activeSales);
    }
    @Transactional(readOnly=true) public List<PublicOffer> activeForServices(Collection<UUID> serviceIds) {
        return activeForServices(serviceIds, null);
    }
    @Transactional(readOnly=true) public List<PublicOffer> activeForServices(Collection<UUID> serviceIds, UUID customerId) {
        if (serviceIds == null || serviceIds.isEmpty()) return List.of();
        Set<UUID> targetIds = new HashSet<>(serviceIds);
        Instant now = clock.instant();
        Map<UUID, List<FlashSale>> batched = store.enabledSalesByServiceIds(targetIds);
        List<FlashSale> matched;
        if (batched != null && batched.keySet().containsAll(targetIds)) {
            matched = targetIds.stream()
                    .flatMap(id -> batched.getOrDefault(id, List.of()).stream())
                    .filter(s -> s.activeAt(now))
                    .toList();
        } else {
            matched = store.enabledSales().stream()
                    .filter(s -> targetIds.contains(s.serviceId()) && s.activeAt(now))
                    .toList();
        }
        return enrichForCustomer(toPublicOffers(matched), customerId);
    }
    private List<PublicOffer> toPublicOffers(List<FlashSale> activeSales) {
        if (activeSales.isEmpty()) return List.of();
        Map<UUID, FlashSaleStore.Option> optionMap = batchOptions(activeSales);
        Map<UUID, FlashSaleStore.Usage> usageMap = batchUsages(activeSales);
        Set<UUID> campaignIds = activeSales.stream().map(FlashSale::campaignId)
                .filter(Objects::nonNull).collect(Collectors.toSet());
        Map<UUID, FlashSaleCampaign> campaigns = campaignIds.isEmpty() ? Map.of() : store.campaignsByIds(campaignIds);
        return activeSales.stream()
                .map(s -> offer(s, optionMap, usageMap, campaigns))
                .filter(Objects::nonNull)
                .filter(o -> "AVAILABLE".equals(o.availability()))
                .toList();
    }
    @Transactional(readOnly=true) public PublicOffer publicDetail(UUID id) {
        var s=store.sale(id,false);
        if(!s.activeAt(clock.instant())) throw new FlashSaleException("FLASH_SALE_NOT_FOUND");
        var o=offer(s, Map.of(), Map.of(), Map.of()); if(o==null) throw new FlashSaleException("FLASH_SALE_NOT_FOUND"); return o;
    }
    @Transactional(readOnly=true) public PublicOffer publicDetail(UUID id, UUID customerId) {
        PublicOffer base = publicDetail(id);
        return customerId == null ? base : enrichForCustomer(List.of(base), customerId).getFirst();
    }
    private List<PublicOffer> enrichForCustomer(List<PublicOffer> offers, UUID customerId) {
        if (customerId == null || offers == null || offers.isEmpty()) {
            return offers;
        }
        List<UUID> saleIds = offers.stream().map(PublicOffer::flashSaleId).filter(Objects::nonNull).toList();
        if (saleIds.isEmpty()) {
            return offers;
        }
        Map<UUID, Integer> usedMap = store.usageByCustomerForSales(saleIds, customerId);
        return offers.stream().map(o -> {
            int used = usedMap.getOrDefault(o.flashSaleId(), 0);
            Integer userRem = o.maxPerUser() != null ? Math.max(0, o.maxPerUser() - used) : null;
            return new PublicOffer(
                    o.flashSaleId(), o.serviceId(), o.serviceOptionId(), o.serviceName(), o.serviceImage(),
                    o.originalPrice(), o.salePrice(), o.actualDiscountAmount(), o.actualDiscountPercent(),
                    o.startsAt(), o.endsAt(), o.remainingQuota(), o.availability(), o.currency(),
                    o.maxPerUser(), o.totalQuota(), used, userRem);
        }).toList();
    }
    private PublicOffer offer(FlashSale s, Map<UUID, FlashSaleStore.Option> optionMap,
            Map<UUID, FlashSaleStore.Usage> usageMap, Map<UUID, FlashSaleCampaign> campaigns) {
        FlashSaleStore.Option o;
        try {
            o = lookupOption(s, optionMap);
            if (o == null || !o.eligible() || s.originalUnitPrice() == null
                    || o.price().compareTo(s.originalUnitPrice()) != 0) return null;
            var campaign = s.campaignId() == null ? null : campaigns.get(s.campaignId());
            requireCampaignScope(campaign != null ? campaign : campaignOf(s), o);
            Policy policy=effectivePolicy(s, o.vendorId());
            FlashSalePricing.calculate(s.originalUnitPrice(), 1, policy, s.unitSubsidy());
        } catch(FlashSaleException e) {
            return null;
        }
        var use = (usageMap != null && usageMap.containsKey(s.id())) ? usageMap.get(s.id()) : store.usage(s.id());
        int remaining=Math.max(0,Math.min(s.quota()-use.quantity(),s.budget().subtract(use.budget())
                .divide(s.unitSubsidy(),0,RoundingMode.FLOOR).min(BigDecimal.valueOf(Integer.MAX_VALUE)).intValue()));
        return new PublicOffer(s.id(),s.serviceId(),s.optionId(),localizeServiceName(o),o.image(),s.originalUnitPrice(),
                s.originalUnitPrice().subtract(s.unitSubsidy()),s.unitSubsidy(),s.unitSubsidy().multiply(BigDecimal.valueOf(100))
                .divide(s.originalUnitPrice(),4,RoundingMode.HALF_UP),s.startsAt(),s.endsAt(),remaining,
                remaining>0?"AVAILABLE":"SOLD_OUT","VND",s.maxPerUser(),s.quota());
    }

    private SupportedLanguage resolveLanguage() {
        return SupportedLanguage.fromTag(LocaleContextHolder.getLocale().toLanguageTag())
                .orElse(SupportedLanguage.DEFAULT);
    }

    private String localizeServiceName(FlashSaleStore.Option option) {
        if (localizedContentSelector != null) {
            return localizedContentSelector.select(option.name(), option.nameEn());
        }
        if (resolveLanguage() == SupportedLanguage.EN && option.nameEn() != null && !option.nameEn().isBlank()) {
            return option.nameEn();
        }
        return option.name();
    }
    private Map<UUID, FlashSaleStore.Option> batchOptions(List<FlashSale> sales) {
        if (sales == null || sales.isEmpty()) return Map.of();
        Set<UUID> optionIds = sales.stream().map(FlashSale::optionId).filter(Objects::nonNull).collect(Collectors.toSet());
        if (optionIds.isEmpty()) return Map.of();
        return store.optionsByOptionIds(optionIds);
    }
    private Map<UUID, FlashSaleStore.Usage> batchUsages(List<FlashSale> sales) {
        if (sales == null || sales.isEmpty()) return Map.of();
        Set<UUID> saleIds = sales.stream().map(FlashSale::id).filter(Objects::nonNull).collect(Collectors.toSet());
        if (saleIds.isEmpty()) return Map.of();
        return store.usagesBySaleIds(saleIds);
    }
    @Override public void lockOffers(List<UUID> ids) {
        // Canonical UUID string order matches PostgreSQL ORDER BY id for campaign operations.
        ids.stream().distinct().sorted(Comparator.comparing(UUID::toString)).forEach(id -> {
            try {
                store.sale(id, true);
            } catch (FlashSaleException exception) {
                throw exception.forBookingItem(id, null);
            }
        });
    }
    @Override public UUID replay(UUID customer,String key,String fingerprint) {
        key(key); var old=store.lockRequest(customer,key);
        if(old==null) return null;
        if(!old.fingerprint().equals(fingerprint)) throw new FlashSaleException("IDEMPOTENCY_KEY_REUSED");
        return old.bookingId();
    }
    @Override public void remember(UUID customer,String key,String fingerprint,UUID booking) { key(key); store.saveRequest(customer,key,fingerprint,booking); }
    @Override public Snapshot reserve(UUID sale,UUID service,UUID option,BigDecimal verifiedPrice,String pricing,int quantity,UUID booking,UUID item) {
        return reserve(sale, service, option, verifiedPrice, pricing, quantity, booking, item, null);
    }
    @Override public Snapshot reserve(UUID sale,UUID service,UUID option,BigDecimal verifiedPrice,String pricing,int quantity,UUID booking,UUID item,UUID customerId) {
        if (cache != null && !customClock && cache.isMarkedSoldOut(sale)) {
            throw new FlashSaleException("FLASH_SALE_QUOTA_EXHAUSTED");
        }
        var s=store.sale(sale,true);
        if(!s.serviceId().equals(service) || !s.optionId().equals(option)) throw new FlashSaleException("FLASH_SALE_OPTION_MISMATCH");
        if(!s.activeAt(clock.instant())) throw new FlashSaleException("FLASH_SALE_UNAVAILABLE");
        var o=eligibleOption(service,option);
        requireCampaignScope(campaignOf(s), o);
        if(o.price().compareTo(verifiedPrice)!=0 || o.price().compareTo(s.originalUnitPrice())!=0 || !o.pricingUnit().equals(pricing))
            throw new FlashSaleException("FLASH_SALE_PRICE_CHANGED");
        Policy policy=effectivePolicy(s, o.vendorId());
        var snapshot=FlashSalePricing.calculate(s.originalUnitPrice(),quantity,policy,s.unitSubsidy());
        var usage=store.usage(s.id());
        int remainingAfterCheck = s.quota() - usage.quantity();
        BigDecimal remainingBudget = s.budget().subtract(usage.budget());
        boolean fullyDepletedNow = remainingAfterCheck <= 0 || remainingBudget.compareTo(s.unitSubsidy()) < 0;
        if(quantity > remainingAfterCheck) {
            if (cache != null && !customClock && fullyDepletedNow) {
                cache.markSoldOut(s.id());
            }
            throw new FlashSaleException("FLASH_SALE_QUOTA_EXHAUSTED");
        }
        if(snapshot.subsidyAmount().compareTo(remainingBudget)>0) {
            if (cache != null && !customClock && fullyDepletedNow) {
                cache.markSoldOut(s.id());
            }
            throw new FlashSaleException("FLASH_SALE_BUDGET_EXHAUSTED");
        }
        if (s.maxPerUser() != null && customerId != null) {
            int customerUsed = store.usageByCustomer(s.id(), customerId);
            if (customerUsed + quantity > s.maxPerUser()) {
                throw new FlashSaleException("FLASH_SALE_USER_LIMIT_EXCEEDED");
            }
        }
        store.allocate(s.id(),booking,item,customerId,pricing,snapshot);
        if (cache != null && !customClock) {
            cache.evictActiveAfterCommit();
            int afterQty = remainingAfterCheck - quantity;
            BigDecimal afterBudget = remainingBudget.subtract(snapshot.subsidyAmount());
            if (afterQty <= 0 || afterBudget.compareTo(s.unitSubsidy()) < 0) {
                cache.markSoldOutAfterCommit(s.id());
            }
        }
        return snapshot;
    }
    @Override public void evictCacheForBooking(UUID bookingId) {
        if (cache != null && !customClock && bookingId != null) {
            cache.evictSalesAfterCommit(store.saleIdsByBooking(bookingId));
        }
    }
    @Override @Transactional(readOnly=true) public Optional<Snapshot> snapshot(UUID item) { return store.snapshot(item); }
    @Override @Transactional(readOnly=true) public boolean hasAllocation(UUID booking) { return store.hasAllocation(booking); }
    private FlashSaleStore.Option eligibleOption(UUID service,UUID option) {
        var o=store.option(service,option); if(!o.eligible()) throw new FlashSaleException("FLASH_SALE_INELIGIBLE_OPTION"); return o;
    }
    private FlashSaleCampaign campaignOf(FlashSale sale) {
        return sale.campaignId() == null ? null : store.campaign(sale.campaignId(), false);
    }
    private static void requireCampaignScope(FlashSaleCampaign campaign, FlashSaleStore.Option option) {
        if (campaign != null && !matchesScope(campaign.scopeType(), campaign.scopeTargetId(), option)) {
            throw new FlashSaleException("CAMPAIGN_ITEM_SCOPE_MISMATCH");
        }
    }
    private static boolean matchesScope(String scope, UUID target, FlashSaleStore.Option option) {
        return switch (scope) {
            case "VENDOR" -> target != null && target.equals(option.vendorId());
            case "CATEGORY" -> target != null && target.equals(option.categoryId());
            case "SPECIFIC" -> true;
            default -> false;
        };
    }
    private void validate(Terms t) {
        if(t==null || t.serviceId()==null || t.optionId()==null || t.startsAt()==null || t.endsAt()==null || t.quota()==null
                || t.quota()<=0 || !t.startsAt().isBefore(t.endsAt()) || !t.endsAt().toInstant().isAfter(clock.instant()))
            throw new FlashSaleException("INVALID_FLASH_SALE_TERMS");
        if (t.maxPerUser() != null && (t.maxPerUser() <= 0 || t.maxPerUser() > t.quota())) {
            throw new FlashSaleException("INVALID_FLASH_SALE_TERMS");
        }
        FlashSalePricing.money(t.unitSubsidy()); FlashSalePricing.money(t.budget());
        if(t.unitSubsidy().signum()<=0 || t.budget().signum()<=0) throw new FlashSaleException("INVALID_FLASH_SALE_TERMS");
        if (t.unitSubsidy().stripTrailingZeros().scale() > 0 || t.budget().stripTrailingZeros().scale() > 0) {
            throw new FlashSaleException("INVALID_MONEY_PRECISION");
        }
        if(t.budget().compareTo(t.unitSubsidy())<0) throw new FlashSaleException("BUDGET_BELOW_ONE_UNIT");
    }
    private static void key(String key) { if(key==null || key.isBlank() || key.length()>120) throw new FlashSaleException("FLASH_SALE_IDEMPOTENCY_KEY_REQUIRED"); }
    private static void page(int page,int size) { if(page<0 || page>100000 || size<1 || size>100) throw new FlashSaleException("INVALID_PAGE"); }
    private static void draft(FlashSale s) { if(!"DRAFT".equals(s.status())) throw new FlashSaleException("FLASH_SALE_TERMS_IMMUTABLE"); }
    private void log(UUID actor,String action,UUID id) { audit.recordAuditLog(actor,action,"FLASH_SALE",id,action); }
}
