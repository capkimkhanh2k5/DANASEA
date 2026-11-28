package com.danasea.backend.modules.ai.application.services;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiItineraryJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiItineraryRepository;
import com.danasea.backend.modules.dispute.infrastructure.persistence.entities.DisputeJpaEntity;
import com.danasea.backend.modules.dispute.infrastructure.persistence.repositories.JpaDisputeRepository;
import com.danasea.backend.modules.operation.infrastructure.persistence.entities.PayoutRequestJpaEntity;
import com.danasea.backend.modules.operation.infrastructure.persistence.entities.ReviewJpaEntity;
import com.danasea.backend.modules.operation.infrastructure.persistence.repositories.JpaPayoutRequestRepository;
import com.danasea.backend.modules.operation.infrastructure.persistence.repositories.JpaReviewRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.MasterOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.PaymentJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.RefundJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaMasterOrderRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaPaymentRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaRefundRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceSlotJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.EquipmentStore;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import com.danasea.backend.modules.settlement.infrastructure.persistence.entities.SettlementJpaEntity;
import com.danasea.backend.modules.settlement.infrastructure.persistence.repositories.JpaSettlementRepository;
import com.danasea.backend.modules.vendor.infrastructure.persistence.entities.VendorJpaEntity;
import com.danasea.backend.modules.vendor.infrastructure.persistence.repositories.JpaVendorRepository;
import com.danasea.backend.shared.util.DisplayCodeFormatter;

/**
 * Resolves free-text entity references (raw 36-char UUIDs and standardized display codes across all
 * 13 DB-indexed entities) with strict actor-scoping to prevent IDOR across customers and vendors.
 */
@Service
public class AiEntityReferenceResolver {

    public static final Pattern UUID_PATTERN = Pattern.compile(
            "(?i)(?<![0-9a-f])[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?![0-9a-f])");

    public static final Pattern DISPLAY_CODE_PATTERN = Pattern.compile(
            "(?i)(?<![a-z0-9])#?(ORD|SUB|DNS|DISP|REF|PAYV|PAYU|PAY|STL|SRV|SVC|SLOT|ITIN|EQP|EQ|REV|VEN|VND|USR|CUST|USER|CASE|APP|DOC|LOG)-([0-9a-f]{6,12}(?:-\\d+)?)(?![a-z0-9-])");

    private static final Set<String> ORDER_PREFIXES = Set.of("ORD", "SUB", "DNS");
    private static final Set<String> DISPUTE_PREFIXES = Set.of("DISP");

    public record ResolvedOrder(
            UUID masterOrderId,
            UUID subOrderId,
            String displayCode,
            boolean resolvedFromSubOrder
    ) {}

    public record ExtractedCode(
            String raw,
            String prefix,
            String hexPart,
            String normalizedCode
    ) {}

    private final JpaMasterOrderRepository masterOrderRepo;
    private final JpaSubOrderRepository subOrderRepo;
    private final JpaDisputeRepository disputeRepo;

    @Autowired(required = false)
    private JpaServiceRepository serviceRepo;
    @Autowired(required = false)
    private JpaServiceSlotRepository slotRepo;
    @Autowired(required = false)
    private JpaAiItineraryRepository itineraryRepo;
    @Autowired(required = false)
    private JpaReviewRepository reviewRepo;
    @Autowired(required = false)
    private JpaVendorRepository vendorRepo;
    @Autowired(required = false)
    private JpaRefundRepository refundRepo;
    @Autowired(required = false)
    private JpaPayoutRequestRepository payoutRepo;
    @Autowired(required = false)
    private JpaPaymentRepository paymentRepo;
    @Autowired(required = false)
    private JpaSettlementRepository settlementRepo;
    @Autowired(required = false)
    private EquipmentStore equipmentStore;

    @Autowired
    public AiEntityReferenceResolver(
            @Autowired(required = false) JpaMasterOrderRepository masterOrderRepo,
            @Autowired(required = false) JpaSubOrderRepository subOrderRepo,
            @Autowired(required = false) JpaDisputeRepository disputeRepo
    ) {
        this.masterOrderRepo = masterOrderRepo;
        this.subOrderRepo = subOrderRepo;
        this.disputeRepo = disputeRepo;
    }

    void setExtendedRepositories(
            JpaServiceRepository serviceRepo,
            JpaServiceSlotRepository slotRepo,
            JpaAiItineraryRepository itineraryRepo,
            JpaReviewRepository reviewRepo,
            JpaVendorRepository vendorRepo,
            JpaRefundRepository refundRepo,
            JpaPayoutRequestRepository payoutRepo,
            JpaPaymentRepository paymentRepo,
            JpaSettlementRepository settlementRepo,
            EquipmentStore equipmentStore
    ) {
        this.serviceRepo = serviceRepo;
        this.slotRepo = slotRepo;
        this.itineraryRepo = itineraryRepo;
        this.reviewRepo = reviewRepo;
        this.vendorRepo = vendorRepo;
        this.refundRepo = refundRepo;
        this.payoutRepo = payoutRepo;
        this.paymentRepo = paymentRepo;
        this.settlementRepo = settlementRepo;
        this.equipmentStore = equipmentStore;
    }

    public List<UUID> extractUuids(String text) {
        if (text == null || text.isBlank()) {
            return List.of();
        }
        Set<UUID> found = new LinkedHashSet<>();
        Matcher m = UUID_PATTERN.matcher(text);
        while (m.find()) {
            try {
                found.add(UUID.fromString(m.group()));
            } catch (IllegalArgumentException ignored) {
            }
        }
        return List.copyOf(found);
    }

    public List<ExtractedCode> extractCodes(String text, Set<String> allowedPrefixes) {
        if (text == null || text.isBlank()) {
            return List.of();
        }
        List<ExtractedCode> codes = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        Matcher m = DISPLAY_CODE_PATTERN.matcher(text);
        while (m.find()) {
            String prefix = m.group(1).toUpperCase(Locale.ROOT);
            if (allowedPrefixes != null && !allowedPrefixes.contains(prefix)) {
                continue;
            }
            String hexPart = m.group(2).toUpperCase(Locale.ROOT);
            String normalized = prefix + "-" + hexPart;
            if (seen.add(normalized)) {
                codes.add(new ExtractedCode(m.group(), prefix, hexPart, normalized));
            }
        }
        return codes;
    }

    public boolean containsOrderLikeReference(String text) {
        return !extractUuids(text).isEmpty() || !extractCodes(text, ORDER_PREFIXES).isEmpty();
    }

    public boolean containsOrderOrDisputeCode(String text) {
        return !extractUuids(text).isEmpty()
                || !extractCodes(text, Set.of("ORD", "SUB", "DNS", "DISP")).isEmpty();
    }

    public boolean containsExplicitOrderOrDisputeCode(String text) {
        return !extractCodes(text, Set.of("ORD", "SUB", "DNS", "DISP")).isEmpty();
    }

    @Transactional(readOnly = true)
    public boolean isKnownNonOrderUuid(UUID uuid) {
        if (uuid == null) {
            return false;
        }
        if (slotRepo != null && slotRepo.existsById(uuid)) {
            return true;
        }
        if (serviceRepo != null && serviceRepo.existsById(uuid)) {
            return true;
        }
        if (itineraryRepo != null && itineraryRepo.existsById(uuid)) {
            return true;
        }
        if (reviewRepo != null && reviewRepo.existsById(uuid)) {
            return true;
        }
        return vendorRepo != null && vendorRepo.existsById(uuid);
    }

    @Transactional(readOnly = true)
    public boolean isKnownServiceUuid(UUID uuid) {
        return uuid != null && serviceRepo != null && serviceRepo.existsById(uuid);
    }

    @Transactional(readOnly = true)
    public boolean isKnownSlotUuid(UUID uuid) {
        return uuid != null && slotRepo != null && slotRepo.existsById(uuid);
    }

    @Transactional(readOnly = true)
    public Optional<UUID> resolveSlotId(String rawRefOrText) {
        if (rawRefOrText == null || rawRefOrText.isBlank()) {
            return Optional.empty();
        }
        List<UUID> uuids = extractUuids(rawRefOrText);
        if (!uuids.isEmpty()) {
            if (slotRepo == null) {
                return Optional.of(uuids.getFirst());
            }
            for (UUID uuid : uuids) {
                if (slotRepo.existsById(uuid)) {
                    return Optional.of(uuid);
                }
            }
            return Optional.of(uuids.getFirst());
        }
        for (ExtractedCode code : extractCodes(rawRefOrText, Set.of("SLOT"))) {
            Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(code.normalizedCode());
            if (seedUuid.isPresent() && (slotRepo == null || slotRepo.existsById(seedUuid.get()))) {
                return seedUuid;
            }
            if (slotRepo != null) {
                Optional<ServiceSlotJpaEntity> exact = slotRepo.findBySlotCodeIgnoreCase(code.normalizedCode());
                if (exact.isPresent()) {
                    return Optional.of(exact.get().getId());
                }
            }
        }
        return Optional.empty();
    }

    @Transactional(readOnly = true)
    public Optional<UUID> resolveServiceId(String rawRefOrText) {
        if (rawRefOrText == null || rawRefOrText.isBlank()) {
            return Optional.empty();
        }
        List<UUID> uuids = extractUuids(rawRefOrText);
        if (!uuids.isEmpty()) {
            if (serviceRepo == null) {
                return Optional.of(uuids.getFirst());
            }
            for (UUID uuid : uuids) {
                if (serviceRepo.existsById(uuid)) {
                    return Optional.of(uuid);
                }
            }
            return Optional.of(uuids.getFirst());
        }
        for (ExtractedCode code : extractCodes(rawRefOrText, Set.of("SRV", "SVC"))) {
            String srvCode = "SRV-" + code.hexPart();
            Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(srvCode);
            if (seedUuid.isPresent() && (serviceRepo == null || serviceRepo.existsById(seedUuid.get()))) {
                return seedUuid;
            }
            if (serviceRepo != null) {
                Optional<ServiceJpaEntity> exact = serviceRepo.findByServiceCodeIgnoreCase(srvCode);
                if (exact.isPresent()) {
                    return Optional.of(exact.get().getId());
                }
            }
        }
        return Optional.empty();
    }

    @Transactional(readOnly = true)
    public Optional<UUID> resolveItineraryForCustomer(UUID customerId, String rawRefOrText) {
        if (customerId == null || rawRefOrText == null || rawRefOrText.isBlank()) {
            return Optional.empty();
        }
        for (UUID uuid : extractUuids(rawRefOrText)) {
            if (itineraryRepo == null) {
                return Optional.of(uuid);
            }
            if (itineraryRepo.findByIdAndOwnerId(uuid, customerId).isPresent()) {
                return Optional.of(uuid);
            }
        }
        for (ExtractedCode code : extractCodes(rawRefOrText, Set.of("ITIN"))) {
            Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(code.normalizedCode());
            if (seedUuid.isPresent()) {
                if (itineraryRepo == null || itineraryRepo.findByIdAndOwnerId(seedUuid.get(), customerId).isPresent()) {
                    return seedUuid;
                }
            }
            if (itineraryRepo != null) {
                Optional<AiItineraryJpaEntity> exact = itineraryRepo.findByOwnerIdAndItineraryCodeIgnoreCase(
                        customerId, code.normalizedCode());
                if (exact.isPresent()) {
                    return Optional.of(exact.get().getId());
                }
            }
        }
        return Optional.empty();
    }

    @Transactional(readOnly = true)
    public Optional<UUID> resolveReviewForVendor(UUID vendorId, String rawRefOrText) {
        if (vendorId == null || rawRefOrText == null || rawRefOrText.isBlank() || reviewRepo == null) {
            return Optional.empty();
        }
        for (UUID uuid : extractUuids(rawRefOrText)) {
            Optional<ReviewJpaEntity> rev = reviewRepo.findById(uuid)
                    .filter(r -> vendorId.equals(r.getVendorId()));
            if (rev.isPresent()) {
                return Optional.of(rev.get().getId());
            }
        }
        for (ExtractedCode code : extractCodes(rawRefOrText, Set.of("REV"))) {
            Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(code.normalizedCode());
            if (seedUuid.isPresent()) {
                Optional<ReviewJpaEntity> seeded = reviewRepo.findById(seedUuid.get())
                        .filter(r -> vendorId.equals(r.getVendorId()));
                if (seeded.isPresent()) {
                    return Optional.of(seeded.get().getId());
                }
            }
            Optional<ReviewJpaEntity> exact = reviewRepo.findByReviewCodeIgnoreCase(code.normalizedCode())
                    .filter(r -> vendorId.equals(r.getVendorId()));
            if (exact.isPresent()) {
                return Optional.of(exact.get().getId());
            }
        }
        return Optional.empty();
    }

    @Transactional(readOnly = true)
    public Optional<UUID> resolveVendorId(String rawRefOrText) {
        if (rawRefOrText == null || rawRefOrText.isBlank() || vendorRepo == null) {
            return Optional.empty();
        }
        for (UUID uuid : extractUuids(rawRefOrText)) {
            if (vendorRepo.existsById(uuid)) {
                return Optional.of(uuid);
            }
        }
        for (ExtractedCode code : extractCodes(rawRefOrText, Set.of("VEN", "VND"))) {
            String canonicalCode = "VEN-" + code.hexPart();
            Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(canonicalCode);
            if (seedUuid.isPresent() && vendorRepo.existsById(seedUuid.get())) {
                return seedUuid;
            }
            Optional<VendorJpaEntity> exact = vendorRepo.findByVendorCodeIgnoreCase(canonicalCode);
            if (exact.isPresent()) {
                return Optional.of(exact.get().getId());
            }
        }
        return Optional.empty();
    }

    @Transactional(readOnly = true)
    public Optional<UUID> resolveRefundId(UUID vendorIdOrNull, String rawRefOrText) {
        if (rawRefOrText == null || rawRefOrText.isBlank() || refundRepo == null) {
            return Optional.empty();
        }
        for (UUID uuid : extractUuids(rawRefOrText)) {
            Optional<RefundJpaEntity> ref = refundRepo.findById(uuid);
            if (ref.isPresent() && isRefundInScope(ref.get(), vendorIdOrNull)) {
                return Optional.of(ref.get().getId());
            }
        }
        for (ExtractedCode code : extractCodes(rawRefOrText, Set.of("REF"))) {
            Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(code.normalizedCode());
            if (seedUuid.isPresent()) {
                Optional<RefundJpaEntity> seeded = refundRepo.findById(seedUuid.get());
                if (seeded.isPresent() && isRefundInScope(seeded.get(), vendorIdOrNull)) {
                    return Optional.of(seeded.get().getId());
                }
            }
            Optional<RefundJpaEntity> exact = refundRepo.findByRefundCodeIgnoreCase(code.normalizedCode());
            if (exact.isPresent() && isRefundInScope(exact.get(), vendorIdOrNull)) {
                return Optional.of(exact.get().getId());
            }
        }
        return Optional.empty();
    }

    @Transactional(readOnly = true)
    public Optional<UUID> resolvePayoutId(UUID vendorIdOrNull, String rawRefOrText) {
        if (rawRefOrText == null || rawRefOrText.isBlank() || payoutRepo == null) {
            return Optional.empty();
        }
        for (UUID uuid : extractUuids(rawRefOrText)) {
            Optional<PayoutRequestJpaEntity> payout = payoutRepo.findById(uuid)
                    .filter(p -> vendorIdOrNull == null || vendorIdOrNull.equals(p.getVendorId()));
            if (payout.isPresent()) {
                return Optional.of(payout.get().getId());
            }
        }
        for (ExtractedCode code : extractCodes(rawRefOrText, Set.of("PAYV", "PAY"))) {
            String canonicalCode = "PAYV-" + code.hexPart();
            Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(canonicalCode);
            if (seedUuid.isPresent()) {
                Optional<PayoutRequestJpaEntity> seeded = payoutRepo.findById(seedUuid.get())
                        .filter(p -> vendorIdOrNull == null || vendorIdOrNull.equals(p.getVendorId()));
                if (seeded.isPresent()) {
                    return Optional.of(seeded.get().getId());
                }
            }
            Optional<PayoutRequestJpaEntity> exact = payoutRepo.findByPayoutCodeIgnoreCase(canonicalCode)
                    .filter(p -> vendorIdOrNull == null || vendorIdOrNull.equals(p.getVendorId()));
            if (exact.isPresent()) {
                return Optional.of(exact.get().getId());
            }
        }
        return Optional.empty();
    }

    @Transactional(readOnly = true)
    public Optional<UUID> resolvePaymentId(String rawRefOrText) {
        if (rawRefOrText == null || rawRefOrText.isBlank() || paymentRepo == null) {
            return Optional.empty();
        }
        for (UUID uuid : extractUuids(rawRefOrText)) {
            if (paymentRepo.existsById(uuid)) {
                return Optional.of(uuid);
            }
        }
        for (ExtractedCode code : extractCodes(rawRefOrText, Set.of("PAYU", "PAY"))) {
            String canonicalCode = "PAYU-" + code.hexPart();
            Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(canonicalCode);
            if (seedUuid.isPresent() && paymentRepo.existsById(seedUuid.get())) {
                return seedUuid;
            }
            Optional<PaymentJpaEntity> exact = paymentRepo.findByPaymentCodeIgnoreCase(canonicalCode);
            if (exact.isPresent()) {
                return Optional.of(exact.get().getId());
            }
        }
        return Optional.empty();
    }

    @Transactional(readOnly = true)
    public Optional<UUID> resolveSettlementId(UUID vendorIdOrNull, String rawRefOrText) {
        if (rawRefOrText == null || rawRefOrText.isBlank() || settlementRepo == null) {
            return Optional.empty();
        }
        for (UUID uuid : extractUuids(rawRefOrText)) {
            Optional<SettlementJpaEntity> stl = settlementRepo.findById(uuid)
                    .filter(s -> vendorIdOrNull == null || vendorIdOrNull.equals(s.getVendorId()));
            if (stl.isPresent()) {
                return Optional.of(stl.get().getId());
            }
        }
        for (ExtractedCode code : extractCodes(rawRefOrText, Set.of("STL"))) {
            Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(code.normalizedCode());
            if (seedUuid.isPresent()) {
                Optional<SettlementJpaEntity> seeded = settlementRepo.findById(seedUuid.get())
                        .filter(s -> vendorIdOrNull == null || vendorIdOrNull.equals(s.getVendorId()));
                if (seeded.isPresent()) {
                    return Optional.of(seeded.get().getId());
                }
            }
            Optional<SettlementJpaEntity> exact = settlementRepo.findBySettlementCodeIgnoreCase(code.normalizedCode())
                    .filter(s -> vendorIdOrNull == null || vendorIdOrNull.equals(s.getVendorId()));
            if (exact.isPresent()) {
                return Optional.of(exact.get().getId());
            }
        }
        return Optional.empty();
    }

    @Transactional(readOnly = true)
    public Optional<UUID> resolveEquipmentForVendor(UUID vendorId, String rawRefOrText) {
        if (vendorId == null || rawRefOrText == null || rawRefOrText.isBlank() || equipmentStore == null) {
            return Optional.empty();
        }
        for (UUID uuid : extractUuids(rawRefOrText)) {
            if (equipmentStore.equipment(vendorId, uuid, false).isPresent()) {
                return Optional.of(uuid);
            }
        }
        for (ExtractedCode code : extractCodes(rawRefOrText, Set.of("EQP", "EQ"))) {
            String canonicalCode = "EQP-" + code.hexPart();
            Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(canonicalCode);
            if (seedUuid.isPresent() && equipmentStore.equipment(vendorId, seedUuid.get(), false).isPresent()) {
                return seedUuid;
            }
            Optional<UUID> exact = equipmentStore.findIdByEquipmentCode(vendorId, canonicalCode);
            if (exact.isPresent()) {
                return exact;
            }
        }
        return Optional.empty();
    }

    private boolean isRefundInScope(RefundJpaEntity refund, UUID vendorIdOrNull) {
        if (vendorIdOrNull == null) {
            return true;
        }
        if (refund.getSubOrderId() == null || subOrderRepo == null) {
            return false;
        }
        return subOrderRepo.findById(refund.getSubOrderId())
                .map(so -> vendorIdOrNull.equals(so.getVendorId()))
                .orElse(false);
    }

    public static String stripUuids(String text) {
        if (text == null || text.isEmpty()) {
            return text;
        }
        return UUID_PATTERN.matcher(text).replaceAll(" ");
    }

    @Transactional(readOnly = true)
    public Optional<ResolvedOrder> resolveOrderForCustomer(UUID customerId, String rawRefOrText) {
        if (customerId == null || rawRefOrText == null || rawRefOrText.isBlank()) {
            return Optional.empty();
        }
        for (UUID uuid : extractUuids(rawRefOrText)) {
            Optional<ResolvedOrder> byUuid = resolveCustomerOrderByUuid(customerId, uuid);
            if (byUuid.isPresent()) {
                return byUuid;
            }
        }
        for (ExtractedCode code : extractCodes(rawRefOrText, ORDER_PREFIXES)) {
            if ("SUB".equals(code.prefix())) {
                Optional<ResolvedOrder> bySub = resolveCustomerSubOrderByCode(customerId, code);
                if (bySub.isPresent()) {
                    return bySub;
                }
            } else {
                Optional<ResolvedOrder> byMaster = resolveCustomerMasterOrderByCode(customerId, code);
                if (byMaster.isPresent()) {
                    return byMaster;
                }
            }
        }
        return Optional.empty();
    }

    @Transactional(readOnly = true)
    public Optional<ResolvedOrder> resolveOrderForVendor(UUID vendorId, String rawRefOrText) {
        if (vendorId == null || rawRefOrText == null || rawRefOrText.isBlank() || subOrderRepo == null) {
            return Optional.empty();
        }
        for (UUID uuid : extractUuids(rawRefOrText)) {
            Optional<SubOrderJpaEntity> directSub = subOrderRepo.findById(uuid)
                    .filter(so -> vendorId.equals(so.getVendorId()));
            if (directSub.isPresent()) {
                SubOrderJpaEntity so = directSub.get();
                return Optional.of(new ResolvedOrder(so.getMasterOrderId(), so.getId(), effectiveSubCode(so), true));
            }
            Optional<SubOrderJpaEntity> fromMaster = subOrderRepo.findByMasterOrderId(uuid).stream()
                    .filter(so -> vendorId.equals(so.getVendorId()))
                    .findFirst();
            if (fromMaster.isPresent()) {
                SubOrderJpaEntity so = fromMaster.get();
                return Optional.of(new ResolvedOrder(so.getMasterOrderId(), so.getId(), effectiveSubCode(so), false));
            }
        }
        for (ExtractedCode code : extractCodes(rawRefOrText, ORDER_PREFIXES)) {
            if ("SUB".equals(code.prefix())) {
                Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(code.normalizedCode());
                if (seedUuid.isPresent()) {
                    Optional<SubOrderJpaEntity> seeded = subOrderRepo.findById(seedUuid.get())
                            .filter(so -> vendorId.equals(so.getVendorId()));
                    if (seeded.isPresent()) {
                        return Optional.of(new ResolvedOrder(seeded.get().getMasterOrderId(), seeded.get().getId(),
                                effectiveSubCode(seeded.get()), true));
                    }
                }
                Optional<SubOrderJpaEntity> exact = subOrderRepo.findBySubOrderCodeIgnoreCase(code.normalizedCode())
                        .filter(so -> vendorId.equals(so.getVendorId()));
                if (exact.isPresent()) {
                    return Optional.of(new ResolvedOrder(exact.get().getMasterOrderId(), exact.get().getId(),
                            effectiveSubCode(exact.get()), true));
                }
                List<SubOrderJpaEntity> recent = subOrderRepo.findByVendorIdOrderByCreatedAtDesc(
                        vendorId, PageRequest.of(0, 100));
                for (SubOrderJpaEntity so : recent) {
                    if (matchesSubCode(so, code)) {
                        return Optional.of(new ResolvedOrder(so.getMasterOrderId(), so.getId(), effectiveSubCode(so), true));
                    }
                }
            } else {
                String ordCode = toOrdCode(code);
                Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(ordCode);
                if (seedUuid.isPresent()) {
                    Optional<SubOrderJpaEntity> seeded = subOrderRepo.findByMasterOrderId(seedUuid.get()).stream()
                            .filter(so -> vendorId.equals(so.getVendorId()))
                            .findFirst();
                    if (seeded.isPresent()) {
                        return Optional.of(new ResolvedOrder(seeded.get().getMasterOrderId(), seeded.get().getId(), ordCode, false));
                    }
                }
                if (masterOrderRepo != null) {
                    Optional<MasterOrderJpaEntity> exact = masterOrderRepo.findByOrderCodeIgnoreCase(ordCode);
                    if (exact.isPresent()) {
                        Optional<SubOrderJpaEntity> ownedSub = subOrderRepo.findByMasterOrderId(exact.get().getId()).stream()
                                .filter(so -> vendorId.equals(so.getVendorId()))
                                .findFirst();
                        if (ownedSub.isPresent()) {
                            return Optional.of(new ResolvedOrder(exact.get().getId(), ownedSub.get().getId(),
                                    effectiveOrderCode(exact.get()), false));
                        }
                    }
                }
                List<SubOrderJpaEntity> recent = subOrderRepo.findByVendorIdOrderByCreatedAtDesc(
                        vendorId, PageRequest.of(0, 100));
                List<UUID> masterIds = recent.stream().map(SubOrderJpaEntity::getMasterOrderId).distinct().toList();
                if (masterOrderRepo != null && !masterIds.isEmpty()) {
                    Map<UUID, MasterOrderJpaEntity> masters = masterOrderRepo.findAllById(masterIds).stream()
                            .collect(Collectors.toMap(MasterOrderJpaEntity::getId, Function.identity()));
                    for (SubOrderJpaEntity so : recent) {
                        MasterOrderJpaEntity mo = masters.get(so.getMasterOrderId());
                        if (mo != null && matchesMasterCode(mo, code)) {
                            return Optional.of(new ResolvedOrder(mo.getId(), so.getId(), effectiveOrderCode(mo), false));
                        }
                    }
                }
            }
        }
        return Optional.empty();
    }

    @Transactional(readOnly = true)
    public Optional<ResolvedOrder> resolveOrderForAdmin(String rawRefOrText) {
        if (rawRefOrText == null || rawRefOrText.isBlank()) {
            return Optional.empty();
        }
        for (UUID uuid : extractUuids(rawRefOrText)) {
            if (masterOrderRepo != null) {
                Optional<MasterOrderJpaEntity> mo = masterOrderRepo.findById(uuid);
                if (mo.isPresent()) {
                    return Optional.of(new ResolvedOrder(mo.get().getId(), null, effectiveOrderCode(mo.get()), false));
                }
            }
            if (subOrderRepo != null) {
                Optional<SubOrderJpaEntity> so = subOrderRepo.findById(uuid);
                if (so.isPresent()) {
                    return Optional.of(new ResolvedOrder(so.get().getMasterOrderId(), so.get().getId(),
                            effectiveSubCode(so.get()), true));
                }
            }
        }
        for (ExtractedCode code : extractCodes(rawRefOrText, ORDER_PREFIXES)) {
            if ("SUB".equals(code.prefix()) && subOrderRepo != null) {
                Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(code.normalizedCode());
                if (seedUuid.isPresent()) {
                    Optional<SubOrderJpaEntity> seeded = subOrderRepo.findById(seedUuid.get());
                    if (seeded.isPresent()) {
                        return Optional.of(new ResolvedOrder(seeded.get().getMasterOrderId(), seeded.get().getId(),
                                effectiveSubCode(seeded.get()), true));
                    }
                }
                Optional<SubOrderJpaEntity> exact = subOrderRepo.findBySubOrderCodeIgnoreCase(code.normalizedCode());
                if (exact.isPresent()) {
                    return Optional.of(new ResolvedOrder(exact.get().getMasterOrderId(), exact.get().getId(),
                            effectiveSubCode(exact.get()), true));
                }
                Page<SubOrderJpaEntity> fallback = subOrderRepo.findAll(
                        PageRequest.of(0, 200, Sort.by(Sort.Direction.DESC, "createdAt")));
                if (fallback != null) {
                    for (SubOrderJpaEntity so : fallback) {
                        if (matchesSubCode(so, code)) {
                            return Optional.of(new ResolvedOrder(so.getMasterOrderId(), so.getId(), effectiveSubCode(so), true));
                        }
                    }
                }
            } else if (masterOrderRepo != null) {
                String ordCode = toOrdCode(code);
                Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(ordCode);
                if (seedUuid.isPresent()) {
                    Optional<MasterOrderJpaEntity> seeded = masterOrderRepo.findById(seedUuid.get());
                    if (seeded.isPresent()) {
                        return Optional.of(new ResolvedOrder(seeded.get().getId(), null, effectiveOrderCode(seeded.get()), false));
                    }
                }
                Optional<MasterOrderJpaEntity> exact = masterOrderRepo.findByOrderCodeIgnoreCase(ordCode);
                if (exact.isPresent()) {
                    return Optional.of(new ResolvedOrder(exact.get().getId(), null, effectiveOrderCode(exact.get()), false));
                }
                Page<MasterOrderJpaEntity> fallback = masterOrderRepo.findAll(
                        PageRequest.of(0, 200, Sort.by(Sort.Direction.DESC, "createdAt")));
                if (fallback != null) {
                    for (MasterOrderJpaEntity mo : fallback) {
                        if (matchesMasterCode(mo, code)) {
                            return Optional.of(new ResolvedOrder(mo.getId(), null, effectiveOrderCode(mo), false));
                        }
                    }
                }
            }
        }
        return Optional.empty();
    }

    @Transactional(readOnly = true)
    public Optional<UUID> resolveDisputeForAdmin(String rawRefOrText) {
        return resolveDisputeInternal(null, rawRefOrText);
    }

    @Transactional(readOnly = true)
    public Optional<UUID> resolveDisputeForVendor(UUID vendorId, String rawRefOrText) {
        if (vendorId == null) {
            return Optional.empty();
        }
        return resolveDisputeInternal(vendorId, rawRefOrText);
    }

    private Optional<UUID> resolveDisputeInternal(UUID vendorIdOrNull, String rawRefOrText) {
        if (disputeRepo == null || rawRefOrText == null || rawRefOrText.isBlank()) {
            return Optional.empty();
        }
        for (UUID uuid : extractUuids(rawRefOrText)) {
            Optional<DisputeJpaEntity> disputeOpt = disputeRepo.findById(uuid);
            if (disputeOpt.isPresent() && isDisputeInScope(disputeOpt.get(), vendorIdOrNull)) {
                return Optional.of(disputeOpt.get().getId());
            }
        }
        for (ExtractedCode code : extractCodes(rawRefOrText, DISPUTE_PREFIXES)) {
            Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(code.normalizedCode());
            if (seedUuid.isPresent()) {
                Optional<DisputeJpaEntity> seeded = disputeRepo.findById(seedUuid.get());
                if (seeded.isPresent() && isDisputeInScope(seeded.get(), vendorIdOrNull)) {
                    return Optional.of(seeded.get().getId());
                }
            }
            Optional<DisputeJpaEntity> exact = disputeRepo.findByDisputeCodeIgnoreCase(code.normalizedCode());
            if (exact.isPresent() && isDisputeInScope(exact.get(), vendorIdOrNull)) {
                return Optional.of(exact.get().getId());
            }
            Page<DisputeJpaEntity> fallback = disputeRepo.findAll(
                    PageRequest.of(0, 200, Sort.by(Sort.Direction.DESC, "createdAt")));
            if (fallback != null) {
                for (DisputeJpaEntity d : fallback) {
                    if (DisplayCodeFormatter.formatOrExisting(d.getDisputeCode(), d.getId(), DisplayCodeFormatter.PREFIX_DISPUTE)
                            .equalsIgnoreCase(code.normalizedCode())
                            && isDisputeInScope(d, vendorIdOrNull)) {
                        return Optional.of(d.getId());
                    }
                }
            }
        }
        return Optional.empty();
    }

    private boolean isDisputeInScope(DisputeJpaEntity dispute, UUID vendorIdOrNull) {
        if (vendorIdOrNull == null) {
            return true;
        }
        if (dispute.getSubOrderId() == null || subOrderRepo == null) {
            return false;
        }
        return subOrderRepo.findById(dispute.getSubOrderId())
                .map(so -> vendorIdOrNull.equals(so.getVendorId()))
                .orElse(false);
    }

    private Optional<ResolvedOrder> resolveCustomerOrderByUuid(UUID customerId, UUID uuid) {
        if (masterOrderRepo != null) {
            Optional<MasterOrderJpaEntity> mo = masterOrderRepo.findById(uuid)
                    .filter(order -> customerId.equals(order.getCustomerId()));
            if (mo.isPresent()) {
                return Optional.of(new ResolvedOrder(mo.get().getId(), null, effectiveOrderCode(mo.get()), false));
            }
        }
        if (subOrderRepo != null && masterOrderRepo != null) {
            Optional<SubOrderJpaEntity> so = subOrderRepo.findById(uuid);
            if (so.isPresent()) {
                Optional<MasterOrderJpaEntity> parent = masterOrderRepo.findById(so.get().getMasterOrderId())
                        .filter(order -> customerId.equals(order.getCustomerId()));
                if (parent.isPresent()) {
                    return Optional.of(new ResolvedOrder(parent.get().getId(), so.get().getId(),
                            effectiveSubCode(so.get()), true));
                }
            }
        }
        return Optional.empty();
    }

    private Optional<ResolvedOrder> resolveCustomerMasterOrderByCode(UUID customerId, ExtractedCode code) {
        if (masterOrderRepo == null) {
            return Optional.empty();
        }
        String ordCode = toOrdCode(code);
        Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(ordCode);
        if (seedUuid.isPresent()) {
            Optional<MasterOrderJpaEntity> seeded = masterOrderRepo.findById(seedUuid.get())
                    .filter(mo -> customerId.equals(mo.getCustomerId()));
            if (seeded.isPresent()) {
                return Optional.of(new ResolvedOrder(seeded.get().getId(), null, effectiveOrderCode(seeded.get()), false));
            }
        }
        Optional<MasterOrderJpaEntity> exact = masterOrderRepo.findByCustomerIdAndOrderCodeIgnoreCase(customerId, ordCode);
        if (exact.isPresent()) {
            return Optional.of(new ResolvedOrder(exact.get().getId(), null, effectiveOrderCode(exact.get()), false));
        }
        List<MasterOrderJpaEntity> owned = masterOrderRepo.findByCustomerIdOrderByCreatedAtDesc(
                customerId, PageRequest.of(0, 100));
        for (MasterOrderJpaEntity mo : owned) {
            if (matchesMasterCode(mo, code)) {
                return Optional.of(new ResolvedOrder(mo.getId(), null, effectiveOrderCode(mo), false));
            }
        }
        return Optional.empty();
    }

    private Optional<ResolvedOrder> resolveCustomerSubOrderByCode(UUID customerId, ExtractedCode code) {
        if (masterOrderRepo == null || subOrderRepo == null) {
            return Optional.empty();
        }
        Optional<UUID> seedUuid = DisplayCodeFormatter.tryReconstructSeedUuid(code.normalizedCode());
        if (seedUuid.isPresent()) {
            Optional<SubOrderJpaEntity> seeded = subOrderRepo.findById(seedUuid.get());
            if (seeded.isPresent()) {
                Optional<MasterOrderJpaEntity> parent = masterOrderRepo.findById(seeded.get().getMasterOrderId())
                        .filter(mo -> customerId.equals(mo.getCustomerId()));
                if (parent.isPresent()) {
                    return Optional.of(new ResolvedOrder(parent.get().getId(), seeded.get().getId(),
                            effectiveSubCode(seeded.get()), true));
                }
            }
        }
        Optional<SubOrderJpaEntity> exact = subOrderRepo.findBySubOrderCodeIgnoreCase(code.normalizedCode());
        if (exact.isPresent()) {
            Optional<MasterOrderJpaEntity> parent = masterOrderRepo.findById(exact.get().getMasterOrderId())
                    .filter(mo -> customerId.equals(mo.getCustomerId()));
            if (parent.isPresent()) {
                return Optional.of(new ResolvedOrder(parent.get().getId(), exact.get().getId(),
                        effectiveSubCode(exact.get()), true));
            }
        }
        List<MasterOrderJpaEntity> ownedMasters = masterOrderRepo.findByCustomerIdOrderByCreatedAtDesc(
                customerId, PageRequest.of(0, 50));
        if (ownedMasters.isEmpty()) {
            return Optional.empty();
        }
        List<UUID> masterIds = ownedMasters.stream().map(MasterOrderJpaEntity::getId).toList();
        for (SubOrderJpaEntity so : subOrderRepo.findByMasterOrderIdIn(masterIds)) {
            if (matchesSubCode(so, code)) {
                return Optional.of(new ResolvedOrder(so.getMasterOrderId(), so.getId(), effectiveSubCode(so), true));
            }
        }
        return Optional.empty();
    }

    private static String toOrdCode(ExtractedCode code) {
        return "DNS".equals(code.prefix()) ? "ORD-" + code.hexPart() : code.normalizedCode();
    }

    private static boolean matchesMasterCode(MasterOrderJpaEntity mo, ExtractedCode code) {
        String target = toOrdCode(code);
        if (mo.getOrderCode() != null && mo.getOrderCode().equalsIgnoreCase(target)) {
            return true;
        }
        if (DisplayCodeFormatter.format(mo.getId(), "ORD").equalsIgnoreCase(target)) {
            return true;
        }
        return "DNS".equals(code.prefix()) && mo.getId() != null
                && mo.getId().toString().replace("-", "").toUpperCase(Locale.ROOT).startsWith(code.hexPart());
    }

    private static boolean matchesSubCode(SubOrderJpaEntity so, ExtractedCode code) {
        if (so.getSubOrderCode() != null && so.getSubOrderCode().equalsIgnoreCase(code.normalizedCode())) {
            return true;
        }
        if (DisplayCodeFormatter.format(so.getId(), "SUB").equalsIgnoreCase(code.normalizedCode())) {
            return true;
        }
        return code.hexPart().length() == 6 && so.getId() != null
                && so.getId().toString().replace("-", "").toUpperCase(Locale.ROOT).startsWith(code.hexPart());
    }

    private static String effectiveOrderCode(MasterOrderJpaEntity mo) {
        return DisplayCodeFormatter.formatOrExisting(mo.getOrderCode(), mo.getId(), DisplayCodeFormatter.PREFIX_ORDER);
    }

    private static String effectiveSubCode(SubOrderJpaEntity so) {
        return DisplayCodeFormatter.formatOrExisting(so.getSubOrderCode(), so.getId(), DisplayCodeFormatter.PREFIX_SUB_ORDER);
    }
}
