package com.danasea.backend.modules.flashsale;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import com.danasea.backend.modules.flashsale.application.FlashSaleService;
import com.danasea.backend.modules.flashsale.application.FlashSaleService.Terms;
import com.danasea.backend.modules.flashsale.domain.FlashSalePricing.Policy;
import com.danasea.backend.modules.booking.application.usecases.ExpireBookingHoldUseCase;
import com.danasea.backend.modules.booking.infrastructure.redis.RedisInventoryLockAdapter;
import com.danasea.backend.modules.order.application.OrderPaymentService;
import com.danasea.backend.modules.order.application.PaymentWebhookSigner;
import com.danasea.backend.modules.order.domain.models.PaymentProvider;
import com.danasea.backend.modules.order.domain.ports.OrderEventPublisherPort;
import com.danasea.backend.modules.order.infrastructure.adapters.payos.PayOSSignatureHelper;
import com.sun.net.httpserver.HttpServer;
import com.danasea.backend.security.authentication.domain.models.Authentication;
import com.danasea.backend.security.authentication.infrastructure.security.JwtTokenProvider;
import tools.jackson.databind.*;
import tools.jackson.databind.json.JsonMapper;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import org.springframework.core.io.ClassPathResource;
import org.junit.jupiter.api.*;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.*;
import org.springframework.test.context.bean.override.mockito.*;
import java.sql.Date;
import java.sql.Time;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={
    "spring.flyway.enabled=true","spring.jpa.hibernate.ddl-auto=validate","spring.autoconfigure.exclude=",
    "spring.rabbitmq.listener.simple.auto-startup=false","spring.rabbitmq.listener.direct.auto-startup=false",
    "spring.data.redis.database=15","app.scheduler.enabled=false","management.health.mail.enabled=false"})
@ActiveProfiles("test")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class FlashSaleHttpIntegrationTest extends BaseFlashSaleIntegrationTest {
    private static final String PAYOS_TEST_CHECKSUM = "isolated-payos-checksum";
    private static final AtomicReference<JsonNode> PAYOS_REQUEST = new AtomicReference<>();
    private static HttpServer payos;

    @DynamicPropertySource
    static void payosGateway(DynamicPropertyRegistry properties) throws IOException {
        payos = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        payos.createContext("/v2/payment-requests", exchange -> {
            ObjectMapper mapper = new JsonMapper();
            try (exchange) {
                PAYOS_REQUEST.set(mapper.readTree(exchange.getRequestBody()));
                byte[] reply = mapper.writeValueAsBytes(Map.of("code", "00", "data",
                        Map.of("paymentLinkId", "local-payos-link", "checkoutUrl", "https://payos.test/local-checkout")));
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, reply.length);
                exchange.getResponseBody().write(reply);
            }
        });
        payos.start();
        properties.add("danasea.payment.payos.enabled", () -> true);
        properties.add("danasea.payment.payos.base-url", () -> "http://127.0.0.1:" + payos.getAddress().getPort());
        properties.add("danasea.payment.payos.client-id", () -> "isolated-client");
        properties.add("danasea.payment.payos.api-key", () -> "isolated-api-key");
        properties.add("danasea.payment.payos.checksum-key", () -> PAYOS_TEST_CHECKSUM);
    }

    @AfterAll
    static void stopPayosGateway() {
        if (payos != null) {
            payos.stop(0);
        }
    }

    @LocalServerPort int port;
    @Autowired JdbcTemplate db;
    @Autowired StringRedisTemplate redis;
    @Autowired JwtTokenProvider jwt;
    @Autowired FlashSaleService sales;
    @Autowired ExpireBookingHoldUseCase expiry;
    @Autowired OrderPaymentService legacyOrders;
    @Autowired PaymentWebhookSigner webhookSigner;
    @MockitoBean OrderEventPublisherPort orderEvents;
    @MockitoBean RabbitTemplate rabbit;
    @MockitoBean JavaMailSender mail;
    @MockitoSpyBean RedisInventoryLockAdapter inventory;
    final ObjectMapper json=JsonMapper.builder().findAndAddModules().build();
    final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    UUID admin,customer,vendorUser,vendor,service,shared,privateOption,slot,privateSlot;
    String adminToken,customerToken,vendorToken;
    static BigDecimal n(String s) { return new BigDecimal(s); }
    @BeforeAll void migratedExistingRows() throws Exception {
        assertThat(db.queryForObject("SELECT current_database()",String.class)).isEqualTo("danasea_flashsale_test");
        assertThat(db.queryForObject("SELECT count(*) FROM flyway_schema_history WHERE success=false",Integer.class)).isZero();
        Files.writeString(Path.of("target/flash-sale-http-evidence.jsonl"),json.writeValueAsString(Map.of(
                "baseline","3c80558","runtime","Phase 1 target/classes SpringBootTest RANDOM_PORT","port",port,
                "database","danasea_flashsale_test","redisDatabase",15))+"\n");
    }
    @BeforeEach void fixture() {
        assertThat(db.queryForObject("SELECT current_database()",String.class)).isEqualTo("danasea_flashsale_test");
        sales.setClock(Clock.systemUTC()); reset(inventory);
        resetTestDatabase();
        db.update("DELETE FROM system_configs WHERE key IN ('PLATFORM_COMMISSION_RATE','FLASH_SALE_MAX_SUBSIDY_RATIO','FLASH_SALE_ESTIMATED_UNIT_COST','FLASH_SALE_MINIMUM_UNIT_MARGIN')");
        db.update("INSERT INTO system_configs(id,key,value,description,created_at,updated_at) VALUES (gen_random_uuid(),'PLATFORM_COMMISSION_RATE','10.0','Platform commission rate',now(),now())");
        db.update("INSERT INTO system_configs(id,key,value,description,created_at,updated_at) VALUES (gen_random_uuid(),'FLASH_SALE_MAX_SUBSIDY_RATIO','0.80','Max subsidy ratio',now(),now())");
        db.update("INSERT INTO system_configs(id,key,value,description,created_at,updated_at) VALUES (gen_random_uuid(),'FLASH_SALE_ESTIMATED_UNIT_COST','5000','Estimated cost',now(),now())");
        db.update("INSERT INTO system_configs(id,key,value,description,created_at,updated_at) VALUES (gen_random_uuid(),'FLASH_SALE_MINIMUM_UNIT_MARGIN','10000','Minimum margin',now(),now())");
        admin=user("ADMIN"); customer=user("CUSTOMER"); vendorUser=user("VENDOR"); vendor=UUID.randomUUID();
        db.update("INSERT INTO vendors(id,user_id,business_name,verification_status,created_at,updated_at) VALUES (?,?,'DEMO_LOCAL_TEST_ONLY','APPROVED',now(),now())",vendor,vendorUser);
        UUID category=UUID.randomUUID();
        db.update("INSERT INTO categories(id,name,slug,is_active,requires_safety_cert,created_at,updated_at) VALUES (?,'TEST','test',true,false,now(),now())",category);
        service=UUID.randomUUID();
        db.update("INSERT INTO services(id,vendor_id,category_id,name,status,price,weather_sensitive,view_count,waiver_required,created_at,updated_at) VALUES (?,?,?,'TEST','PUBLISHED',500000,false,0,false,now(),now())",service,vendor,category);
        shared=option("SHARED","PER_PERSON",500000,null); privateOption=option("PRIVATE","PER_PACKAGE",1000000,4);
        slot=slot("PERSON_LIMIT",100); privateSlot=slot("SHARED_CAPACITY_UNITS",8);
        for(int unit=1;unit<=2;unit++) db.update("INSERT INTO service_slot_units(id,slot_id,unit_number,capacity,booked_count,created_at,updated_at) VALUES (?,?,?,4,0,now(),now())",UUID.randomUUID(),privateSlot,unit);
        sales.configure(new Policy(null,vendor,1,n("0.10"),n("0.80"),n("5000"),n("10000"),"DEMO_LOCAL_TEST_ONLY"),admin);
        adminToken=token(admin,"ADMIN"); customerToken=token(customer,"CUSTOMER"); vendorToken=token(vendorUser,"VENDOR");
    }
    UUID user(String role) {
        UUID id=UUID.randomUUID();
        db.update("INSERT INTO users(id,email,password_hash,full_name,role,is_email_verified,is_locked,session_version,created_at,updated_at) VALUES (?,?,'unused','TEST',?,true,false,0,now(),now())",id,id+"@flashsale.test",role);
        return id;
    }
    String token(UUID id,String role) { return jwt.generateAccessToken(new Authentication(id,id+"@flashsale.test","unused",role,true,true)); }
    UUID option(String type,String pricing,int price,Integer pax) {
        UUID id=UUID.randomUUID(); db.update("INSERT INTO service_options(id,service_id,name,option_type,pricing_unit,price,max_pax_per_package,status,created_at,updated_at) VALUES (?,?,'TEST',?,?,?,?,'ACTIVE',now(),now())",id,service,type,pricing,price,pax); return id;
    }
    UUID slot(String type,int capacity) {
        UUID id=UUID.randomUUID();
        int hour=8+db.queryForObject("SELECT count(*) FROM service_slots WHERE service_id=?",Integer.class,service);
        db.update("INSERT INTO service_slots(id,service_id,date,start_time,end_time,capacity,booked_count,status,inventory_type,created_at,updated_at) VALUES (?,?,?,?,?,?,0,'OPEN',?,now(),now())",id,service,Date.valueOf(LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh")).plusDays(5)),Time.valueOf(LocalTime.of(hour,0)),Time.valueOf(LocalTime.of(hour+1,0)),capacity,type); return id;
    }
    Terms terms(UUID option,int quota,int budget,OffsetDateTime start,OffsetDateTime end) { return new Terms(service,option,n("30000"),start,end,quota,BigDecimal.valueOf(budget)); }
    UUID campaign(UUID option,int quota,int budget) {
        var now=OffsetDateTime.now(); var s=sales.create(terms(option,quota,budget,now.minusMinutes(1),now.plusHours(7).plusMinutes(13)),admin);
        sales.activate(s.flashSale().id(),admin); return s.flashSale().id();
    }
    HttpResponse<String> call(String method,String path,String token,Object body,String key) throws Exception {
        return call(method,path,token,body,key,null);
    }
    HttpResponse<String> call(String method,String path,String token,Object body,String key,String signature) throws Exception {
        var builder=HttpRequest.newBuilder(URI.create("http://localhost:"+port+path)).timeout(Duration.ofSeconds(30));
        if(token!=null) builder.header("Authorization","Bearer "+token);
        if(key!=null) builder.header("Idempotency-Key",key);
        if(signature!=null) builder.header("X-Payment-Signature",signature);
        if(body!=null) builder.header("Content-Type","application/json");
        var response=http.send(builder.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(signature!=null?(String)body:json.writeValueAsString(body))).build(),HttpResponse.BodyHandlers.ofString());
        synchronized(this) { Files.writeString(Path.of("target/flash-sale-http-evidence.jsonl"),json.writeValueAsString(Map.of("method",method,"path",path,"role",token==null?"GUEST":token.equals(adminToken)?"ADMIN":token.equals(customerToken)?"CUSTOMER":"VENDOR","status",response.statusCode(),"response",response.body()))+"\n",StandardOpenOption.APPEND); }
        return response;
    }
    JsonNode body(HttpResponse<String> response,int status) throws Exception { assertThat(response.statusCode()).as(response.body()).isEqualTo(status); return json.readTree(response.body()); }
    Object holdPayload(UUID sale,UUID option,UUID slotId,int quantity) {
        var item=new LinkedHashMap<String,Object>(); item.put("slotId",slotId); item.put("optionId",option); item.put("quantity",quantity); if(sale!=null) item.put("flashSaleId",sale);
        return Map.of("items",List.of(item));
    }
    UUID hold(UUID sale,int quantity) throws Exception { return UUID.fromString(body(call("POST","/api/bookings/hold",customerToken,holdPayload(sale,shared,slot,quantity),UUID.randomUUID().toString()),201).get("bookingId").asText()); }
    String state(UUID booking) { return db.queryForObject("SELECT state FROM flash_sale_allocations WHERE booking_id=?",String.class,booking); }

    @Test void guestAdminRbacCrudAndPublicPrivacy() throws Exception {
        body(call("GET","/api/flash-sales/active",null,null,null),200);
        assertThat(call("GET","/api/admin/flash-sales",null,null,null).statusCode()).isEqualTo(401);
        assertThat(call("GET","/api/admin/flash-sales",vendorToken,null,null).statusCode()).isEqualTo(403);
        assertThat(call("GET","/api/admin/flash-sales",customerToken,null,null).statusCode()).isEqualTo(403);
        body(call("GET","/api/admin/flash-sales/eligible-services",adminToken,null,null),200);
        var preview=body(call("POST","/api/admin/flash-sales/preview",adminToken,Map.of("serviceId",service,"optionId",shared,"unitSubsidy",30000),null),200);
        assertThat(preview.path("financial").path("vendorReceivable").decimalValue()).isEqualByComparingTo("450000");
        assertThat(preview.path("estimatedPlatformCost").decimalValue()).isEqualByComparingTo("5000");
        body(call("GET","/api/admin/flash-sales/commission-policies?vendorId="+vendor,adminToken,null,null),200);
        var policy=body(call("POST","/api/admin/flash-sales/commission-policies",adminToken,new Policy(null,vendor,0,n("0.10"),n("0.80"),n("5000"),n("10000"),"DEMO_LOCAL_TEST_ONLY_V2"),null),200);
        assertThat(policy.path("version").asInt()).isEqualTo(2);
        var now=OffsetDateTime.now(); var t=terms(shared,10,300000,now.minusMinutes(1),now.plusHours(7).plusMinutes(13));
        UUID id=UUID.fromString(body(call("POST","/api/admin/flash-sales",adminToken,t,null),201).path("flashSale").path("id").asText());
        body(call("GET","/api/admin/flash-sales/"+id,adminToken,null,null),200);
        assertThat(call("POST","/api/admin/flash-sales",vendorToken,t,null).statusCode()).isEqualTo(403);
        assertThat(body(call("GET","/api/flash-sales/active",null,null,null),200).size()).isZero();
        body(call("PATCH","/api/admin/flash-sales/"+id,adminToken,t,null),200);
        body(call("POST","/api/admin/flash-sales/"+id+"/activate",adminToken,null,null),200);
        var publicResponse=call("GET","/api/flash-sales/"+id,null,null,null); var offer=body(publicResponse,200);
        assertThat(offer.path("originalPrice").decimalValue()).isEqualByComparingTo("500000");
        assertThat(offer.path("salePrice").decimalValue()).isEqualByComparingTo("470000");
        assertThat(offer.path("actualDiscountPercent").decimalValue()).isEqualByComparingTo("6");
        assertThat(publicResponse.body().toLowerCase()).doesNotContain("commission","budget","margin","cost","receivable");
        assertThat(call("PATCH","/api/admin/flash-sales/"+id,adminToken,t,null).statusCode()).isEqualTo(422);
        var catalog=body(call("GET","/api/services?size=100",null,null,null),200);
        assertThat(catalog.path("content").get(0).path("flashSales").size()).isEqualTo(1);
        body(call("GET","/api/services/"+service,null,null,null),200);
        body(call("POST","/api/admin/flash-sales/"+id+"/cancel",adminToken,null,null),200);
        assertThat(body(call("GET","/api/flash-sales/active",null,null,null),200).size()).isZero();
        UUID draft=sales.create(t,admin).flashSale().id();
        assertThat(call("DELETE","/api/admin/flash-sales/"+draft,adminToken,null,null).statusCode()).isEqualTo(204);
    }
    @Test void futureExpirationBoundaryAndNoFixedDuration() throws Exception {
        var now=OffsetDateTime.now(); var s=sales.create(terms(shared,2,60000,now.plusMinutes(3),now.plusMinutes(47)),admin).flashSale(); sales.activate(s.id(),admin);
        assertThat(sales.active()).isEmpty();
        sales.setClock(Clock.fixed(s.startsAt(),ZoneOffset.UTC)); assertThat(sales.active()).hasSize(1);
        sales.setClock(Clock.fixed(s.endsAt(),ZoneOffset.UTC)); assertThat(sales.active()).isEmpty();
        assertThat(call("POST","/api/bookings/hold",customerToken,holdPayload(s.id(),shared,slot,1),"expired").statusCode()).isEqualTo(422);
        sales.setClock(Clock.systemUTC());
        assertThat(call("POST","/api/admin/flash-sales",adminToken,terms(shared,1,30000,now,now.minusSeconds(1)),null).statusCode()).isEqualTo(422);
    }
    @Test void overlapMissingPolicyAndPriceChangeFailClosed() throws Exception {
        UUID first=campaign(shared,3,90000);
        var t=terms(shared,3,90000,OffsetDateTime.now(),OffsetDateTime.now().plusHours(2));
        UUID second=sales.create(t,admin).flashSale().id();
        assertThat(call("POST","/api/admin/flash-sales/"+second+"/activate",adminToken,null,null).statusCode()).isEqualTo(409);
        db.update("UPDATE service_options SET price=510000 WHERE id=?",shared);
        assertThat(sales.active()).isEmpty();
        assertThat(call("POST","/api/bookings/hold",customerToken,holdPayload(first,shared,slot,1),"changed").statusCode()).isEqualTo(422);
        sales.cancel(first,admin);
        db.execute("TRUNCATE vendor_commission_policies CASCADE");
        db.update("DELETE FROM system_configs WHERE key IN ('PLATFORM_COMMISSION_RATE','FLASH_SALE_MAX_SUBSIDY_RATIO')");
        UUID missing=sales.create(t,admin).flashSale().id();
        var failed=call("POST","/api/admin/flash-sales/"+missing+"/activate",adminToken,null,null);
        assertThat(failed.statusCode()).isEqualTo(422); assertThat(failed.body()).contains("COMMISSION_POLICY_MISSING");
    }
    @Test void holdSnapshotOrderAndVoucherSafety() throws Exception {
        UUID sale=campaign(shared,10,300000); String key="same-hold"; Object payload=holdPayload(sale,shared,slot,2);
        var response=body(call("POST","/api/bookings/hold",customerToken,payload,key),201); UUID booking=UUID.fromString(response.path("bookingId").asText());
        assertThat(response.path("totalAmount").decimalValue()).isEqualByComparingTo("940000");
        assertThat(body(call("POST","/api/bookings/hold",customerToken,payload,key),201).path("bookingId").asText()).isEqualTo(booking.toString());
        assertThat(call("POST","/api/bookings/hold",customerToken,holdPayload(sale,shared,slot,1),key).statusCode()).isEqualTo(409);
        assertThat(state(booking)).isEqualTo("RESERVED");
        var snapshot=db.queryForMap("SELECT * FROM flash_sale_allocations WHERE booking_id=?",booking);
        assertThat((BigDecimal)snapshot.get("original_amount")).isEqualByComparingTo("1000000");
        assertThat((BigDecimal)snapshot.get("vendor_receivable")).isEqualByComparingTo("900000");
        assertThat((BigDecimal)snapshot.get("platform_contribution")).isEqualByComparingTo("40000");
        db.update("""
                INSERT INTO discount_codes(id,code,scope,sponsor_type,discount_type,discount_value,min_order_amount,max_uses,used_count,is_active,created_at,updated_at)
                VALUES (?,'PLAT10','PLATFORM','PLATFORM','FIXED',10000,0,10,0,true,now(),now())
                """,UUID.randomUUID());
        assertThat(call("POST","/api/orders",customerToken,Map.of("bookingId",booking,"discountCode","PLAT10"),"no-stack").statusCode()).isEqualTo(422);
        body(call("POST","/api/orders",customerToken,Map.of("bookingId",booking),"order"),201);
        var order=db.queryForMap("SELECT * FROM sub_orders WHERE booking_item_id=(SELECT id FROM booking_items WHERE booking_id=?)",booking);
        assertThat((BigDecimal)order.get("commission_amount")).isEqualByComparingTo("100000");
        assertThat((BigDecimal)order.get("vendor_payout_amount")).isEqualByComparingTo("900000");
        assertThat((BigDecimal)order.get("final_amount")).isEqualByComparingTo("940000");
        assertThat(db.queryForObject("SELECT price FROM service_options WHERE id=?",BigDecimal.class,shared)).isEqualByComparingTo("500000");
        assertThat(db.queryForObject("SELECT count(*) FROM payments",Integer.class)).isZero();
    }
    @Test void percentageVoucherOnFlashSaleChargesWholeVndThroughPayos() throws Exception {
        db.update("UPDATE service_options SET price=500001 WHERE id=?", shared);
        UUID booking = hold(campaign(shared, 3, 90000), 1);
        db.update("""
                INSERT INTO discount_codes (id, code, scope, sponsor_type, vendor_id, discount_type,
                     discount_value, max_uses, used_count, is_active, created_at, updated_at)
                VALUES (?, 'STACK10', 'VENDOR', 'VENDOR', ?, 'PERCENTAGE', 10, 10, 0, true, now(), now())
                """, UUID.randomUUID(), vendor);
        var quote = body(call("POST", "/api/checkout/discount-preview", customerToken,
                Map.of("bookingId", booking, "code", "STACK10"), null), 200);
        assertThat(quote.path("valid").asBoolean()).isTrue();
        assertThat(quote.path("totalDiscountAmount").decimalValue()).isEqualByComparingTo("47000");
        assertThat(quote.path("finalPayableAmount").decimalValue()).isEqualByComparingTo("423001");

        body(call("POST", "/api/orders", customerToken, Map.of("bookingId", booking, "discountCode", "STACK10"),
                "whole-vnd-order"), 201);
        UUID order = db.queryForObject("SELECT id FROM master_orders WHERE booking_id=?", UUID.class, booking);
        assertThat(db.queryForObject("SELECT final_amount FROM sub_orders WHERE master_order_id=?",
                BigDecimal.class, order)).isEqualByComparingTo("423001");
        body(call("POST", "/api/payments/" + order + "/create-intent", customerToken,
                Map.of("provider", "PAYOS"), "whole-vnd-intent"), 200);
        var request = PAYOS_REQUEST.get();
        assertThat(request.path("amount").isIntegralNumber()).isTrue();
        assertThat(request.path("amount").asLong()).isEqualTo(423001);

        long orderCode = request.path("orderCode").asLong();
        var callbackData = Map.of("orderCode", orderCode, "amount", 423001, "code", "00",
                "currency", "VND", "reference", "LOCAL-PAYOS-423001");
        String signature = PayOSSignatureHelper.hmacSha256(PAYOS_TEST_CHECKSUM,
                "amount=423001&code=00&currency=VND&orderCode=" + orderCode + "&reference=LOCAL-PAYOS-423001");
        var callback = Map.of("data", callbackData, "signature", signature);
        body(call("POST", "/api/payments/webhook/payos", null, callback, null), 200);
        body(call("POST", "/api/payments/webhook/payos", null, callback, null), 200);

        assertThat(db.queryForObject("SELECT status FROM payments WHERE master_order_id=?", String.class, order)).isEqualTo("SUCCESS");
        assertThat(db.queryForObject("SELECT status FROM master_orders WHERE id=?", String.class, order)).isEqualTo("PAID");
        assertThat(state(booking)).isEqualTo("CONSUMED");
    }

    @Test void payosDeclinesAnExistingFractionalQuoteWithoutCreatingAnAttempt() throws Exception {
        db.update("UPDATE service_options SET price=500000.90 WHERE id=?", shared);
        UUID booking = hold(campaign(shared, 3, 90000), 1);
        body(call("POST", "/api/orders", customerToken, Map.of("bookingId", booking), "legacy-fractional-order"), 201);
        UUID order = db.queryForObject("SELECT id FROM master_orders WHERE booking_id=?", UUID.class, booking);

        var response = body(call("POST", "/api/payments/" + order + "/create-intent", customerToken,
                Map.of("provider", "PAYOS"), "legacy-fractional-intent"), 409);
        assertThat(response.path("code").asText()).isEqualTo("PAYOS_AMOUNT_UNSUPPORTED");
        assertThat(db.queryForObject("SELECT count(*) FROM payments WHERE master_order_id=?", Integer.class, order)).isZero();
        assertThat(db.queryForObject("SELECT total_amount FROM master_orders WHERE id=?",
                BigDecimal.class, order)).isEqualByComparingTo("470000.90");
    }

    @Test void categoryCampaignRejectsDriftAtActivationAndForNewHolds() throws Exception {
        UUID category = db.queryForObject("SELECT category_id FROM services WHERE id=?", UUID.class, service);
        UUID destination = UUID.randomUUID();
        db.update("""
                INSERT INTO categories(id,name,slug,is_active,requires_safety_cert,created_at,updated_at)
                VALUES (?,'Destination','scope-destination',true,false,now(),now())
                """, destination);
        var now = OffsetDateTime.now();
        var draft = sales.createCampaign(new FlashSaleService.CreateCampaignRequest("Original scope", "CATEGORY",
                category, now.minusMinutes(1), now.plusHours(1), List.of(
                        new FlashSaleService.CampaignItemRequest(service, shared, n("30000"), 4, n("120000")))), admin);
        UUID sale = draft.items().getFirst().flashSale().id();
        db.update("UPDATE services SET category_id=? WHERE id=?", destination, service);
        assertThatThrownBy(() -> sales.activateCampaign(draft.campaign().id(), admin))
                .hasMessage("CAMPAIGN_ITEM_SCOPE_MISMATCH");
        assertThatThrownBy(() -> sales.activate(sale, admin)).hasMessage("CAMPAIGN_ITEM_SCOPE_MISMATCH");

        db.update("UPDATE services SET category_id=? WHERE id=?", category, service);
        sales.activateCampaign(draft.campaign().id(), admin);
        UUID existingHold = hold(sale, 1);
        db.update("UPDATE services SET category_id=? WHERE id=?", destination, service);

        assertThat(sales.active()).isEmpty();
        assertThatThrownBy(() -> sales.publicDetail(sale)).hasMessage("FLASH_SALE_NOT_FOUND");
        String otherCustomerToken = token(user("CUSTOMER"), "CUSTOMER");
        var rejected = call("POST", "/api/bookings/hold", otherCustomerToken, holdPayload(sale, shared, slot, 1), "scope-mismatch");
        assertThat(rejected.statusCode()).isEqualTo(422);
        assertThat(rejected.body()).contains("CAMPAIGN_ITEM_SCOPE_MISMATCH");
        body(call("POST", "/api/orders", customerToken, Map.of("bookingId", existingHold), "scope-keeps-hold"), 201);
        assertThat(state(existingHold)).isEqualTo("RESERVED");
    }

    @Test void legacyPolicyBackfillLeavesExistingHoldUntouched() throws Exception {
        UUID sale = campaign(shared, 4, 120000);
        UUID originalHold = hold(sale, 1);
        db.execute("""
                ALTER TABLE flash_sales DISABLE TRIGGER flash_sale_terms_immutable;
                UPDATE flash_sales SET snapshot_commission_rate=NULL, snapshot_maximum_subsidy_ratio=NULL;
                ALTER TABLE flash_sales ENABLE TRIGGER flash_sale_terms_immutable;
                """);
        db.update("UPDATE system_configs SET value='0.12' WHERE key='PLATFORM_COMMISSION_RATE'");
        db.execute(new ClassPathResource("db/migration/V76__backfill_enabled_flash_sale_policy_snapshots.sql")
                .getContentAsString(StandardCharsets.UTF_8));
        db.update("UPDATE system_configs SET value='0.03' WHERE key='PLATFORM_COMMISSION_RATE'");

        assertThat(sales.publicDetail(sale).salePrice()).isEqualByComparingTo("470000");
        String secondCustomerToken = token(user("CUSTOMER"), "CUSTOMER");
        UUID newHold = UUID.fromString(body(call("POST", "/api/bookings/hold", secondCustomerToken,
                holdPayload(sale, shared, slot, 1), UUID.randomUUID().toString()), 201).path("bookingId").asText());
        assertThat(db.queryForObject("SELECT commission_rate FROM flash_sale_allocations WHERE booking_id=?",
                BigDecimal.class, newHold)).isEqualByComparingTo("0.12");
        assertThat(db.queryForObject("SELECT commission_rate FROM flash_sale_allocations WHERE booking_id=?",
                BigDecimal.class, originalHold)).isEqualByComparingTo("0.10");
        body(call("POST", "/api/orders", customerToken, Map.of("bookingId", originalHold), "legacy-snapshot-order"), 201);
        assertThat(db.queryForObject("SELECT commission_amount FROM sub_orders", BigDecimal.class)).isEqualByComparingTo("50000");
    }

    @Test void globalSubsidyPolicyRejectsInvalidBundleWithoutChangingValidFields() throws Exception {
        String path = "/api/admin/settings/flash-sale-subsidy-policy";
        var invalid = call("PUT", path, adminToken,
                Map.of("maxSubsidyRatio", "0.40", "unitCost", "100", "minimumMargin", "-1"), null);
        assertThat(invalid.statusCode()).isEqualTo(400);
        assertThat(db.queryForObject("SELECT value FROM system_configs WHERE key='FLASH_SALE_MAX_SUBSIDY_RATIO'",
                String.class)).isEqualTo("0.80");
        var updated = body(call("PUT", path, adminToken,
                Map.of("maxSubsidyRatio", "0.40", "unitCost", "100", "minimumMargin", "200"), null), 200);
        assertThat(updated.size()).isEqualTo(3);
        assertThat(db.queryForObject("SELECT value FROM system_configs WHERE key='FLASH_SALE_MINIMUM_UNIT_MARGIN'",
                String.class)).isEqualTo("200");
    }

    @Test void legacyOrderPathAlsoUsesSnapshot() throws Exception {
        UUID booking=hold(campaign(shared,3,90000),1);
        legacyOrders.createOrder(customer,booking,"legacy-order-key");
        assertThat(db.queryForObject("SELECT vendor_payout_amount FROM sub_orders",BigDecimal.class)).isEqualByComparingTo("450000");
        assertThat(db.queryForObject("SELECT commission_amount FROM sub_orders",BigDecimal.class)).isEqualByComparingTo("50000");
    }
    @Test void quotaBudgetCancellationAndExpiryReleaseExactlyOnce() throws Exception {
        UUID sale=campaign(shared,1,300000); UUID booking=hold(sale,1);
        assertThat(sales.active()).isEmpty(); assertThat(sales.publicDetail(sale).availability()).isEqualTo("SOLD_OUT");
        assertThat(call("POST","/api/bookings/hold",token(user("CUSTOMER"),"CUSTOMER"),holdPayload(sale,shared,slot,1),"quota").statusCode()).isEqualTo(422);
        assertThat(call("DELETE","/api/bookings/hold/"+booking,customerToken,null,null).statusCode()).isEqualTo(204);
        assertThat(call("DELETE","/api/bookings/hold/"+booking,customerToken,null,null).statusCode()).isEqualTo(204);
        assertThat(state(booking)).isEqualTo("RELEASED"); assertThat(sales.active()).hasSize(1);
        sales.cancel(sale,admin); UUID budgetSale=campaign(shared,10,30000); UUID next=hold(budgetSale,1);
        assertThat(sales.active()).isEmpty();
        assertThat(call("POST","/api/bookings/hold",token(user("CUSTOMER"),"CUSTOMER"),holdPayload(budgetSale,shared,slot,1),"budget").statusCode()).isEqualTo(422);
        body(call("POST","/api/orders",customerToken,Map.of("bookingId",next),"pending-expiry-order"),201);
        db.update("UPDATE bookings SET hold_expires_at=now()-interval '1 minute' WHERE id=?",next);
        expiry.execute(next,OffsetDateTime.now()); expiry.execute(next,OffsetDateTime.now());
        assertThat(state(next)).isEqualTo("RELEASED"); assertThat(sales.active()).hasSize(1);
        assertThat(db.queryForObject("SELECT status FROM master_orders WHERE booking_id=?",String.class,next)).isEqualTo("CANCELLED");
        assertThat(redis.opsForHash().entries("inventory:slot:"+slot+":holds")).isEmpty();
    }
    @Test void concurrentDifferentSlotsCannotExceedBudgetOrQuota() throws Exception {
        UUID sale=campaign(shared,3,90000); UUID another=slot("PERSON_LIMIT",100); var pool=Executors.newFixedThreadPool(8);
        String[] customerTokens = new String[8];
        for (int i = 0; i < 8; i++) customerTokens[i] = token(user("CUSTOMER"), "CUSTOMER");
        try {
            var ready=new CountDownLatch(1); var tasks=new ArrayList<Future<Integer>>();
            for(int i=0;i<8;i++) { final int k=i; final String tok=customerTokens[k]; tasks.add(pool.submit(()-> { ready.await(); return call("POST","/api/bookings/hold",tok,holdPayload(sale,shared,k%2==0?slot:another,1),"concurrent-"+k).statusCode(); })); }
            ready.countDown(); int accepted=0;
            for(var task:tasks) { int status=task.get(45,TimeUnit.SECONDS); assertThat(status).isIn(201,422); if(status==201) accepted++; }
            assertThat(accepted).isEqualTo(3);
            assertThat(db.queryForObject("SELECT sum(quantity) FROM flash_sale_allocations",Integer.class)).isEqualTo(3);
            assertThat(db.queryForObject("SELECT sum(subsidy_amount) FROM flash_sale_allocations",BigDecimal.class)).isEqualByComparingTo("90000");
        } finally { pool.shutdownNow(); }
    }
    @Test void databaseFailureAfterRedisAcquisitionRollsBackAndCompensates() throws Exception {
        UUID sale=campaign(shared,5,150000);
        db.execute("ALTER TABLE bookings ADD CONSTRAINT flash_sale_test_failure CHECK (false) NOT VALID");
        try { assertThat(call("POST","/api/bookings/hold",customerToken,holdPayload(sale,shared,slot,1),"db-failure").statusCode()).isEqualTo(500); }
        finally { db.execute("ALTER TABLE bookings DROP CONSTRAINT flash_sale_test_failure"); }
        assertThat(db.queryForObject("SELECT count(*) FROM bookings",Integer.class)).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM flash_sale_allocations",Integer.class)).isZero();
        assertThat(redis.opsForHash().entries("inventory:slot:"+slot+":holds")).isEmpty();
        body(call("POST","/api/bookings/hold",customerToken,holdPayload(sale,shared,slot,1),"db-failure"),201);
    }
    @Test void ambiguousRedisFailureLeavesNoAllocationOrInventoryLeak() throws Exception {
        UUID sale=campaign(shared,5,150000);
        doAnswer(invocation->{ invocation.callRealMethod(); throw new IllegalStateException("Injected Redis response loss"); }).when(inventory).acquireHolds(any(),anyList(),any());
        assertThat(call("POST","/api/bookings/hold",customerToken,holdPayload(sale,shared,slot,1),"redis-failure").statusCode()).isEqualTo(500);
        assertThat(db.queryForObject("SELECT count(*) FROM flash_sale_allocations",Integer.class)).isZero();
        assertThat(redis.opsForHash().entries("inventory:slot:"+slot+":holds")).isEmpty();
        reset(inventory); body(call("POST","/api/bookings/hold",customerToken,holdPayload(sale,shared,slot,1),"redis-failure"),201);
    }
    @Test void ordinarySharedAndPrivateRemainBookableAndGuestHoldIsDenied() throws Exception {
        assertThat(call("POST","/api/bookings/hold",null,holdPayload(null,shared,slot,1),null).statusCode()).isEqualTo(401);
        var standard=body(call("POST","/api/bookings/hold",customerToken,holdPayload(null,shared,slot,2),null),201);
        assertThat(standard.path("totalAmount").decimalValue()).isEqualByComparingTo("1000000");
        var privateHold=body(call("POST","/api/bookings/hold",token(user("CUSTOMER"),"CUSTOMER"),holdPayload(null,privateOption,privateSlot,1),null),201);
        assertThat(privateHold.path("totalAmount").decimalValue()).isEqualByComparingTo("1000000");
        UUID sale=campaign(privateOption,2,60000);
        var offer=body(call("POST","/api/bookings/hold",token(user("CUSTOMER"),"CUSTOMER"),holdPayload(sale,privateOption,privateSlot,1),"private-offer"),201);
        assertThat(offer.path("totalAmount").decimalValue()).isEqualByComparingTo("970000");
        assertThat(db.queryForObject("SELECT quantity FROM flash_sale_allocations",Integer.class)).isEqualTo(1);
        assertThat(db.queryForObject("SELECT count(*) FROM booking_item_allocations",Integer.class)).isEqualTo(2);
    }
    @Test void validHoldConfirmsAfterSaleEndsAndCannotBeExpiredAgain() throws Exception {
        var now=OffsetDateTime.now();
        var s=sales.create(terms(shared,2,60000,now.minusMinutes(1),now.plusSeconds(5)),admin).flashSale(); sales.activate(s.id(),admin);
        UUID booking=hold(s.id(),1);
        body(call("POST","/api/orders",customerToken,Map.of("bookingId",booking),"confirm-order"),201);
        UUID order=db.queryForObject("SELECT id FROM master_orders WHERE booking_id=?",UUID.class,booking);
        UUID payment=UUID.randomUUID();
        db.update("INSERT INTO payments(id,master_order_id,provider,amount,status,created_at,updated_at) VALUES (?,?,'SEPAY',470000,'PENDING',now(),now())",payment,order);
        long delay=Math.max(0,Duration.between(Instant.now(),s.endsAt().plusMillis(100)).toMillis());
        Thread.sleep(delay);
        assertThat(sales.active()).isEmpty();
        // Existing test-profile callback validates the real signature and lifecycle.
        // This is a controlled payment event fixture, not an external money transfer.
        String payload=json.writeValueAsString(Map.of("eventId","test-event-"+payment,"paymentId",payment,"providerTransactionId","test-txn-"+payment,"status","SUCCESS","amount",470000));
        body(call("POST","/api/payments/webhook/internal/SEPAY",adminToken,payload,null,webhookSigner.sign(payload)),200);
        body(call("POST","/api/payments/webhook/internal/SEPAY",adminToken,payload,null,webhookSigner.sign(payload)),200);
        body(call("POST","/api/bookings/"+booking+"/confirm",customerToken,null,null),200);
        body(call("POST","/api/bookings/"+booking+"/confirm",customerToken,null,null),200);
        assertThat(state(booking)).isEqualTo("CONSUMED");
        expiry.execute(booking,OffsetDateTime.now().plusDays(1));
        assertThat(state(booking)).isEqualTo("CONSUMED");
        assertThat(db.queryForObject("SELECT status FROM bookings WHERE id=?",String.class,booking)).isEqualTo("CONFIRMED");
        assertThat(db.queryForObject("SELECT price FROM booking_items WHERE booking_id=?",BigDecimal.class,booking)).isEqualByComparingTo("470000");
        assertThat(db.queryForObject("SELECT status FROM master_orders WHERE id=?",String.class,order)).isEqualTo("PAID");
        var refund=body(call("POST","/api/orders/"+order+"/refund-request",customerToken,Map.of("reason","CUSTOMER_CANCEL"),"test-refund-key"),202).get(0);
        assertThat(refund.path("amount").decimalValue()).isEqualByComparingTo("470000");
        UUID refundId=db.queryForObject("SELECT id FROM refunds",UUID.class);
        String refundPayload=json.writeValueAsString(Map.of("eventId","test-refund-"+refundId,"refundId",refundId,"providerRefundId","test-provider-"+refundId,"status","PROCESSED","amount",470000));
        legacyOrders.processRefundWebhook(PaymentProvider.SEPAY,refundPayload,webhookSigner.sign(refundPayload));
        assertThat(db.queryForObject("SELECT status FROM refunds WHERE id=?",String.class,refundId)).isEqualTo("PROCESSED");
        assertThat(state(booking)).isEqualTo("CONSUMED");
    }
    @Test void policyVersionAndCampaignCancellationCannotRepriceExistingHold() throws Exception {
        UUID sale=campaign(shared,3,90000); UUID booking=hold(sale,1);
        sales.configure(new Policy(null,vendor,1,n("0.20"),n("0.80"),n("5000"),n("10000"),"DEMO_LOCAL_TEST_ONLY_V2"),admin);
        sales.cancel(sale,admin);
        body(call("POST","/api/orders",customerToken,Map.of("bookingId",booking),"frozen-policy-order"),201);
        assertThat(db.queryForObject("SELECT commission_amount FROM sub_orders",BigDecimal.class)).isEqualByComparingTo("50000");
        assertThat(db.queryForObject("SELECT vendor_payout_amount FROM sub_orders",BigDecimal.class)).isEqualByComparingTo("450000");
        assertThat(db.queryForObject("SELECT policy_version FROM flash_sale_allocations",Integer.class)).isEqualTo(1);
        assertThat(sales.active()).isEmpty();
    }
    @Test void databaseConstraintsProtectImmutableSnapshotsAndQuota() throws Exception {
        UUID sale=campaign(shared,1,30000); hold(sale,1);
        assertThatThrownBy(()->db.execute("UPDATE vendor_commission_policies SET commission_rate=0.20"))
                .hasMessageContaining("append-only");
        assertThatThrownBy(()->db.execute("UPDATE flash_sale_allocations SET policy_version=100"))
                .hasMessageContaining("immutable");
        assertThatThrownBy(()->db.execute("INSERT INTO flash_sale_allocations SELECT gen_random_uuid(),flash_sale_id,booking_id,gen_random_uuid(),state,pricing_unit,quantity,original_unit_price,original_amount,policy_id,policy_version,commission_rate,commission_amount,unit_subsidy,subsidy_amount,customer_payable,vendor_receivable,platform_contribution,created_at,updated_at FROM flash_sale_allocations"))
                .hasMessageContaining("quota or budget exhausted");
        assertThat(db.queryForObject("SELECT count(*) FROM flash_sale_allocations",Integer.class)).isEqualTo(1);
    }
    @Test void invalidRequestsAndCrossRoleAccessCannotReserve() throws Exception {
        UUID sale=campaign(shared,3,90000);
        assertThat(call("POST","/api/bookings/hold",vendorToken,holdPayload(sale,shared,slot,1),"vendor-hold").statusCode()).isEqualTo(403);
        assertThat(call("POST","/api/bookings/hold",customerToken,holdPayload(sale,shared,slot,1),null).statusCode()).isEqualTo(422);
        assertThat(call("POST","/api/bookings/hold",customerToken,holdPayload(sale,privateOption,privateSlot,1),"wrong-option").statusCode()).isEqualTo(422);
        assertThat(call("GET","/api/flash-sales/"+UUID.randomUUID(),null,null,null).statusCode()).isEqualTo(404);
        var bad=terms(shared,1,30000,OffsetDateTime.now(),OffsetDateTime.now().minusSeconds(1));
        assertThat(call("POST","/api/admin/flash-sales",adminToken,bad,null).statusCode()).isEqualTo(422);
        UUID booking=hold(sale,1);
        assertThat(body(call("POST","/api/checkout/discount-preview",customerToken,Map.of("bookingId",booking,"code","ANY"),null),200).path("valid").asBoolean()).isFalse();
        UUID other=user("CUSTOMER"); String otherToken=token(other,"CUSTOMER");
        assertThat(call("DELETE","/api/bookings/hold/"+booking,otherToken,null,null).statusCode()).isEqualTo(403);
        assertThat(state(booking)).isEqualTo("RESERVED");
    }
    @Test void concurrentRetriesShareExactlyOneBookingAndAllocation() throws Exception {
        UUID sale=campaign(shared,10,300000); var pool=Executors.newFixedThreadPool(6);
        try {
            var ready=new CountDownLatch(1); var tasks=new ArrayList<Future<String>>();
            for(int i=0;i<6;i++) tasks.add(pool.submit(()-> { ready.await(); return body(call("POST","/api/bookings/hold",customerToken,holdPayload(sale,shared,slot,1),"same-concurrent-key"),201).path("bookingId").asText(); }));
            ready.countDown(); var ids=new HashSet<String>(); for(var task:tasks) ids.add(task.get(45,TimeUnit.SECONDS));
            assertThat(ids).hasSize(1); assertThat(db.queryForObject("SELECT count(*) FROM bookings",Integer.class)).isEqualTo(1);
            assertThat(db.queryForObject("SELECT count(*) FROM flash_sale_allocations",Integer.class)).isEqualTo(1);
            assertThat(redis.opsForHash().entries("inventory:slot:"+slot+":holds")).hasSize(1);
        } finally { pool.shutdownNow(); }
    }
    @Test void all24FixtureServicesAnd33OptionsWorkOnIsolatedHttpRuntime() throws Exception {
        resetTestDatabase();
        vendorUser=user("VENDOR"); vendor=UUID.randomUUID();
        db.update("INSERT INTO vendors(id,user_id,business_name,verification_status,created_at,updated_at) VALUES (?,?,'ISOLATED_CATALOG','APPROVED',now(),now())",vendor,vendorUser);
        UUID category=UUID.randomUUID();
        db.update("INSERT INTO categories(id,name,slug,is_active,requires_safety_cert,created_at,updated_at) VALUES (?,'FIXTURE','fixture',true,false,now(),now())",category);
        var expected=new HashSet<String>();
        for(var record:json.readTree(Files.readString(Path.of("../DB_Demo/base/services.json"))).path("records")) {
            var row=record.path("sqlRow"); service=UUID.fromString(row.path("id").asText()); expected.add(service.toString());
            db.update("INSERT INTO services(id,vendor_id,category_id,name,status,price,weather_sensitive,view_count,waiver_required,created_at,updated_at) VALUES (?,?,?,?,'PUBLISHED',500000,false,0,false,now(),now())",service,vendor,category,row.path("name").asText());
            UUID privateId=slot("SHARED_CAPACITY_UNITS",128);
            for(int unit=1;unit<=2;unit++) db.update("INSERT INTO service_slot_units(id,slot_id,unit_number,capacity,booked_count,created_at,updated_at) VALUES (?,?,?,64,0,now(),now())",UUID.randomUUID(),privateId,unit);
        }
        assertThat(expected).hasSize(24);
        int fixtureOptions=0;
        for(var record:json.readTree(Files.readString(Path.of("../DB_Demo/base/service_options.json"))).path("records")) {
            var row=record.path("sqlRow");
            db.update("INSERT INTO service_options(id,service_id,name,option_type,pricing_unit,price,max_pax_per_package,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,'ACTIVE',now(),now())",UUID.fromString(row.path("id").asText()),UUID.fromString(row.path("service_id").asText()),row.path("name").asText(),row.path("option_type").asText(),row.path("pricing_unit").asText(),new BigDecimal(row.path("price").asText()),row.path("max_pax_per_package").isNull()?("PRIVATE".equals(row.path("option_type").asText())?Integer.valueOf(1):null):Integer.valueOf(row.path("max_pax_per_package").asInt()));
            fixtureOptions++;
        }
        assertThat(fixtureOptions).isEqualTo(33);
        customer=user("CUSTOMER"); customerToken=token(customer,"CUSTOMER");
        var catalog=body(call("GET","/api/services?size=100",null,null,null),200); var actual=new HashSet<String>();
        for(var item:catalog.path("content")) actual.add(item.path("id").asText());
        assertThat(actual).isEqualTo(expected);
        int optionsVerified=0;
        for(String id:expected) {
            var detail=body(call("GET","/api/services/"+id,null,null,null),200);
            assertThat(detail.path("options").size()).isPositive();
            for(var option:detail.path("options")) {
                UUID optionId=UUID.fromString(option.path("id").asText());
                var slots=body(call("GET","/api/services/"+id+"/slots?optionId="+optionId+"&quantity=1",null,null,null),200);
                UUID selected=null; for(var candidate:slots) if(candidate.path("bookable").asBoolean()) { selected=UUID.fromString(candidate.path("slotId").asText()); break; }
                assertThat(selected).as("Bookable fixture option %s",optionId).isNotNull();
                var booking=body(call("POST","/api/bookings/hold",customerToken,holdPayload(null,optionId,selected,1),null),201);
                UUID bookingId=UUID.fromString(booking.path("bookingId").asText());
                try { assertThat(booking.path("totalAmount").decimalValue()).isEqualByComparingTo(option.path("price").decimalValue()); }
                finally { assertThat(call("DELETE","/api/bookings/hold/"+bookingId,customerToken,null,null).statusCode()).isEqualTo(204); }
                optionsVerified++;
            }
        }
        assertThat(optionsVerified).isEqualTo(33);
        assertThat(db.queryForObject("SELECT count(*) FROM flash_sale_allocations",Integer.class)).isZero();
    }

    @Test
    void maxPerUserOptionLockAndPublicPlatformVouchersWorkEndToEnd() throws Exception {
        // 1. Create Flash Sale with maxPerUser = 1 via HTTP
        var now = OffsetDateTime.now();
        var createBody = new LinkedHashMap<String, Object>();
        createBody.put("serviceId", service);
        createBody.put("optionId", shared);
        createBody.put("unitSubsidy", 30000);
        createBody.put("startsAt", now.minusMinutes(1));
        createBody.put("endsAt", now.plusHours(4));
        createBody.put("quota", 5);
        createBody.put("budget", 150000);
        createBody.put("maxPerUser", 1);

        UUID saleId = UUID.fromString(
                body(call("POST", "/api/admin/flash-sales", adminToken, createBody, null), 201)
                        .path("flashSale").path("id").asText());

        // DRAFT Flash Sale does NOT lock Vendor option updates (price change works & restores before activation)
        assertThat(call("PATCH", "/api/vendor/services/" + service + "/options/" + shared, vendorToken,
                Map.of("price", 510000), null).statusCode()).isEqualTo(200);
        assertThat(call("PATCH", "/api/vendor/services/" + service + "/options/" + shared, vendorToken,
                Map.of("price", 500000), null).statusCode()).isEqualTo(200);

        body(call("POST", "/api/admin/flash-sales/" + saleId + "/activate", adminToken, null, null), 200);

        // Active offer exposes maxPerUser = 1 publicly
        JsonNode activeOffers = body(call("GET", "/api/flash-sales/active", null, null, null), 200);
        assertThat(activeOffers).hasSize(1);
        assertThat(activeOffers.get(0).path("maxPerUser").asInt()).isEqualTo(1);

        // 2. Vendor cannot change option price or deactivate while ENABLED Flash Sale is active
        assertThat(call("PATCH", "/api/vendor/services/" + service + "/options/" + shared, vendorToken,
                Map.of("price", 550000), null).statusCode()).isEqualTo(409);
        assertThat(call("PATCH", "/api/vendor/services/" + service + "/options/" + shared, vendorToken,
                Map.of("status", "INACTIVE"), null).statusCode()).isEqualTo(409);
        // Same price & name update still allowed
        assertThat(call("PATCH", "/api/vendor/services/" + service + "/options/" + shared, vendorToken,
                Map.of("name", "Renamed Option", "price", 500000), null).statusCode()).isEqualTo(200);

        // 3. Per-user limit = 1: Customer A holds 1 (201), second concurrent hold blocked (409 ACTIVE_BOOKING_HOLD_EXISTS), Customer B succeeds (201) and after ordering hits FLASH_SALE_USER_LIMIT_EXCEEDED
        UUID bookingA = hold(saleId, 1);
        assertThat(db.queryForObject("SELECT customer_id FROM flash_sale_allocations WHERE booking_id=?",
                UUID.class, bookingA)).isEqualTo(customer);

        var secondHold = call("POST", "/api/bookings/hold", customerToken,
                holdPayload(saleId, shared, slot, 1), UUID.randomUUID().toString());
        assertThat(secondHold.statusCode()).isEqualTo(409);
        assertThat(secondHold.body()).contains("ACTIVE_BOOKING_HOLD_EXISTS");

        // Direct DB trigger guard also enforces max_per_user even when quota remains available (used 1 < quota 5)
        UUID bypassBooking = UUID.randomUUID();
        UUID bypassItem = UUID.randomUUID();
        db.update("""
                INSERT INTO bookings(id, customer_id, status, total_amount, hold_expires_at, created_at, updated_at)
                VALUES (?, ?, 'HOLD', 470000, now() + interval '15 minutes', now(), now())
                """, bypassBooking, customer);
        assertThatThrownBy(() -> db.update("""
                INSERT INTO flash_sale_allocations(
                    id, flash_sale_id, booking_id, booking_item_id, customer_id, state, pricing_unit, quantity,
                    original_unit_price, original_amount, policy_id, policy_version, commission_rate,
                    commission_amount, unit_subsidy, subsidy_amount, customer_payable, vendor_receivable,
                    platform_contribution, created_at, updated_at)
                SELECT gen_random_uuid(), flash_sale_id, ?, ?, customer_id, 'RESERVED', pricing_unit, 1,
                    original_unit_price, original_amount, policy_id, policy_version, commission_rate,
                    commission_amount, unit_subsidy, subsidy_amount, customer_payable, vendor_receivable,
                    platform_contribution, now(), now()
                FROM flash_sale_allocations WHERE booking_id = ?
                """, bypassBooking, bypassItem, bookingA))
                .hasMessageContaining("Flash Sale per-user limit exceeded");
        db.update("DELETE FROM bookings WHERE id = ?", bypassBooking);

        UUID customerB = user("CUSTOMER");
        String customerBToken = token(customerB, "CUSTOMER");
        var holdB = call("POST", "/api/bookings/hold", customerBToken,
                holdPayload(saleId, shared, slot, 1), UUID.randomUUID().toString());
        assertThat(holdB.statusCode()).isEqualTo(201);
        UUID bookingB = UUID.fromString(json.readTree(holdB.body()).path("bookingId").asText());
        body(call("POST", "/api/orders", customerBToken, Map.of("bookingId", bookingB), "order-b-limit-check"), 201);
        var secondHoldB = call("POST", "/api/bookings/hold", customerBToken,
                holdPayload(saleId, shared, slot, 1), UUID.randomUUID().toString());
        assertThat(secondHoldB.statusCode()).isEqualTo(409);
        assertThat(secondHoldB.body()).contains("FLASH_SALE_USER_LIMIT_EXCEEDED");

        // Cancel A's hold -> releases per-user count so A can hold again
        assertThat(call("DELETE", "/api/bookings/hold/" + bookingA, customerToken, null, null).statusCode()).isEqualTo(204);
        UUID reheldA = UUID.fromString(body(call("POST", "/api/bookings/hold", customerToken,
                holdPayload(saleId, shared, slot, 1), UUID.randomUUID().toString()), 201).path("bookingId").asText());

        // Discount breakdown on Flash Sale + Vendor voucher across preview, create order, order detail, and order list
        db.update("""
                INSERT INTO discount_codes(id, code, scope, sponsor_type, vendor_id, discount_type, discount_value,
                    max_uses, used_count, is_active, created_at, updated_at)
                VALUES (gen_random_uuid(), 'VENDOR20K', 'VENDOR', 'VENDOR', ?, 'FIXED', 20000.00,
                    10, 0, true, now(), now())
                """, vendor);
        JsonNode breakdownPreview = body(call("POST", "/api/checkout/discount-preview", customerToken,
                Map.of("bookingId", reheldA, "code", "VENDOR20K"), null), 200);
        assertThat(breakdownPreview.path("valid").asBoolean()).isTrue();
        assertThat(breakdownPreview.path("preFlashSaleTotalAmount").decimalValue()).isEqualByComparingTo("500000");
        assertThat(breakdownPreview.path("flashSaleDiscountAmount").decimalValue()).isEqualByComparingTo("30000");
        assertThat(breakdownPreview.path("voucherDiscountAmount").decimalValue()).isEqualByComparingTo("20000");
        assertThat(breakdownPreview.path("combinedDiscountAmount").decimalValue()).isEqualByComparingTo("50000");
        assertThat(breakdownPreview.path("finalPayableAmount").decimalValue()).isEqualByComparingTo("450000");

        JsonNode createdOrder = body(call("POST", "/api/orders", customerToken,
                Map.of("bookingId", reheldA, "discountCode", "VENDOR20K"), "order-breakdown"), 201);
        assertThat(createdOrder.path("flashSaleDiscountAmount").decimalValue()).isEqualByComparingTo("30000");
        assertThat(createdOrder.path("voucherDiscountAmount").decimalValue()).isEqualByComparingTo("20000");

        String orderId = createdOrder.path("id").asText();
        JsonNode orderDetail = body(call("GET", "/api/orders/" + orderId, customerToken, null, null), 200);
        assertThat(orderDetail.path("flashSaleDiscountAmount").decimalValue()).isEqualByComparingTo("30000");
        assertThat(orderDetail.path("voucherDiscountAmount").decimalValue()).isEqualByComparingTo("20000");

        JsonNode customerOrders = body(call("GET", "/api/orders?page=0&size=20", customerToken, null, null), 200);
        JsonNode matchedOrder = customerOrders.path("content").get(0);
        assertThat(matchedOrder.path("id").asText()).isEqualTo(orderId);
        assertThat(matchedOrder.path("flashSaleDiscountAmount").decimalValue()).isEqualByComparingTo("30000");
        assertThat(matchedOrder.path("voucherDiscountAmount").decimalValue()).isEqualByComparingTo("20000");

        // Cancel Flash Sale -> Vendor option price update is unlocked
        body(call("POST", "/api/admin/flash-sales/" + saleId + "/cancel", adminToken, null, null), 200);
        assertThat(call("PATCH", "/api/vendor/services/" + service + "/options/" + shared, vendorToken,
                Map.of("price", 550000), null).statusCode()).isEqualTo(200);

        // 4. Public platform vouchers endpoint filters out ineligible vouchers and updates remainingUserUses after redemption
        UUID otherCategory = UUID.randomUUID();
        UUID otherService = UUID.randomUUID();
        db.update("""
                INSERT INTO categories(id, name, slug, is_active, requires_safety_cert, created_at, updated_at)
                VALUES (?, 'Other Cat', 'other-cat', true, false, now(), now())
                """, otherCategory);
        db.update("""
                INSERT INTO services(id, vendor_id, category_id, name, status, price, weather_sensitive, view_count, waiver_required, created_at, updated_at)
                VALUES (?, ?, ?, 'Other Svc', 'PUBLISHED', 500000, false, 0, false, now(), now())
                """, otherService, vendor, otherCategory);

        db.update("""
                INSERT INTO discount_codes(id, code, scope, sponsor_type, discount_type, discount_value,
                    min_order_amount, max_discount_amount, max_uses, used_count, max_uses_per_user, is_active, created_at, updated_at)
                VALUES (gen_random_uuid(), 'PUB10', 'PLATFORM', 'PLATFORM', 'PERCENTAGE', 10.00,
                    100000.00, 50000.00, 10, 0, 1, true, now(), now())
                """);
        db.update("""
                INSERT INTO discount_codes(id, code, scope, sponsor_type, vendor_id, discount_type, discount_value,
                    max_uses, used_count, is_active, created_at, updated_at)
                VALUES (gen_random_uuid(), 'SHOPONLY', 'VENDOR', 'VENDOR', ?, 'FIXED', 20000.00,
                    10, 0, true, now(), now())
                """, vendor);
        db.update("""
                INSERT INTO discount_codes(id, code, scope, sponsor_type, discount_type, discount_value,
                    valid_to, is_active, created_at, updated_at)
                VALUES (gen_random_uuid(), 'PUB_EXPIRED', 'PLATFORM', 'PLATFORM', 'FIXED', 10000.00,
                    now() - interval '1 hour', true, now(), now())
                """);
        db.update("""
                INSERT INTO discount_codes(id, code, scope, sponsor_type, discount_type, discount_value,
                    valid_from, is_active, created_at, updated_at)
                VALUES (gen_random_uuid(), 'PUB_FUTURE', 'PLATFORM', 'PLATFORM', 'FIXED', 10000.00,
                    now() + interval '2 days', true, now(), now())
                """);
        db.update("""
                INSERT INTO discount_codes(id, code, scope, sponsor_type, discount_type, discount_value,
                    is_active, created_at, updated_at)
                VALUES (gen_random_uuid(), 'PUB_INACTIVE', 'PLATFORM', 'PLATFORM', 'FIXED', 10000.00,
                    false, now(), now())
                """);
        db.update("""
                INSERT INTO discount_codes(id, code, scope, sponsor_type, discount_type, discount_value,
                    max_uses, used_count, is_active, created_at, updated_at)
                VALUES (gen_random_uuid(), 'PUB_EXHAUSTED', 'PLATFORM', 'PLATFORM', 'FIXED', 10000.00,
                    1, 1, true, now(), now())
                """);
        db.update("""
                INSERT INTO discount_codes(id, code, scope, sponsor_type, recipient_customer_id, discount_type, discount_value,
                    is_active, created_at, updated_at)
                VALUES (gen_random_uuid(), 'PUB_PERSONAL', 'PLATFORM', 'PLATFORM', ?, 'FIXED', 10000.00,
                    true, now(), now())
                """, customer);
        db.update("""
                INSERT INTO discount_codes(id, code, scope, sponsor_type, category_id, discount_type, discount_value,
                    is_active, created_at, updated_at)
                VALUES (gen_random_uuid(), 'PUB_OTHER_CAT', 'PLATFORM', 'PLATFORM', ?, 'FIXED', 10000.00,
                    true, now(), now())
                """, otherCategory);
        db.update("""
                INSERT INTO discount_codes(id, code, scope, sponsor_type, service_id, discount_type, discount_value,
                    is_active, created_at, updated_at)
                VALUES (gen_random_uuid(), 'PUB_OTHER_SVC', 'PLATFORM', 'PLATFORM', ?, 'FIXED', 10000.00,
                    true, now(), now())
                """, otherService);

        JsonNode guestPublic = body(call("GET", "/api/discount-codes/public?serviceId=" + service, null, null, null), 200);
        assertThat(guestPublic.path("content").size()).isEqualTo(1);
        assertThat(guestPublic.path("content").get(0).path("code").asText()).isEqualTo("PUB10");
        assertThat(guestPublic.path("content").get(0).path("userUsedCount").isNull()).isTrue();

        JsonNode customerPublic = body(call("GET", "/api/discount-codes/public?serviceId=" + service, customerToken, null, null), 200);
        assertThat(customerPublic.path("content").size()).isEqualTo(1);
        assertThat(customerPublic.path("content").get(0).path("userUsedCount").asInt()).isZero();
        assertThat(customerPublic.path("content").get(0).path("remainingUserUses").asInt()).isEqualTo(1);

        // Customer redeems PUB10 on a regular booking -> remainingUserUses drops from 1 to 0
        UUID regularBooking = hold(null, 1);
        body(call("POST", "/api/orders", customerToken,
                Map.of("bookingId", regularBooking, "discountCode", "PUB10"), "redeem-pub10"), 201);

        JsonNode afterRedeemPublic = body(call("GET", "/api/discount-codes/public?serviceId=" + service, customerToken, null, null), 200);
        assertThat(afterRedeemPublic.path("content").get(0).path("userUsedCount").asInt()).isEqualTo(1);
        assertThat(afterRedeemPublic.path("content").get(0).path("remainingUserUses").asInt()).isZero();
    }

    @Test
    void activeFlashSaleLocksServicePauseAndCategoryChangeUntilCancelled() throws Exception {
        UUID currentCategory = db.queryForObject(
                "SELECT category_id FROM services WHERE id = ?", UUID.class, service);
        UUID otherCategory = UUID.randomUUID();
        db.update("""
                INSERT INTO categories(id, name, slug, is_active, requires_safety_cert, created_at, updated_at)
                VALUES (?, 'Alternate Cat', 'alt-cat', true, false, now(), now())
                """, otherCategory);

        OffsetDateTime now = OffsetDateTime.now();
        Map<String, Object> campaignBody = new LinkedHashMap<>();
        campaignBody.put("name", "Category Lock Campaign");
        campaignBody.put("scopeType", "CATEGORY");
        campaignBody.put("scopeTargetId", currentCategory);
        campaignBody.put("startsAt", now.minusMinutes(1));
        campaignBody.put("endsAt", now.plusHours(4));
        campaignBody.put("items", List.of(Map.of(
                "serviceId", service,
                "optionId", shared,
                "unitSubsidy", 30000,
                "quota", 5,
                "budget", 150000
        )));

        UUID campaignId = UUID.fromString(
                body(call("POST", "/api/admin/flash-sales/campaigns", adminToken, campaignBody, null), 201)
                        .path("campaign").path("id").asText());
        body(call("POST", "/api/admin/flash-sales/campaigns/" + campaignId + "/activate", adminToken, null, null), 200);

        var blockedPause = call("PATCH", "/api/vendor/services/" + service + "/pause", vendorToken, null, null);
        assertThat(blockedPause.statusCode()).isEqualTo(409);
        assertThat(blockedPause.body()).contains("FLASH_SALE_ACTIVE_SERVICE_LOCKED");

        var blockedCategoryChange = call("PATCH", "/api/vendor/services/" + service, vendorToken,
                Map.of("categoryId", otherCategory), null);
        assertThat(blockedCategoryChange.statusCode()).isEqualTo(409);
        assertThat(blockedCategoryChange.body()).contains("FLASH_SALE_ACTIVE_SERVICE_LOCKED");

        body(call("POST", "/api/admin/flash-sales/campaigns/" + campaignId + "/cancel", adminToken, null, null), 200);

        var unlockedPause = call("PATCH", "/api/vendor/services/" + service + "/pause", vendorToken, null, null);
        assertThat(unlockedPause.statusCode()).isEqualTo(200);

        var unlockedCategoryChange = call("PATCH", "/api/vendor/services/" + service, vendorToken,
                Map.of("categoryId", otherCategory), null);
        assertThat(unlockedCategoryChange.statusCode()).isEqualTo(200);
    }

    private void resetTestDatabase() {
        assertThat(db.queryForObject("SELECT current_database()",String.class)).isEqualTo("danasea_flashsale_test");
        // The legacy schema has intentionally nullable/missing FKs. Do not assume
        // truncating users/bookings cascades into every catalog/financial fixture.
        db.execute("TRUNCATE users,vendors,vendor_documents,categories,services,service_options,service_slots,service_slot_units,service_images,service_safety_documents,bookings,booking_items,booking_item_allocations,master_orders,sub_orders,payments,refunds,discount_codes,discount_redemptions,flash_sales,vendor_commission_policies,flash_sale_allocations,flash_sale_hold_requests CASCADE");
        assertThat(db.queryForObject("SELECT count(*) FROM services",Integer.class)).isZero();
    }
}
