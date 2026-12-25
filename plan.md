# Kế hoạch Triển khai Hệ thống AI DANASEA — Tối ưu cho Đợt Vận hành Ngắn ngày & Server Thực tế

- **Worktree làm việc:** `/Users/capkimkhanh/Documents/DUT4_1/PBL6-ai-production-readiness`
- **Nhánh Git:** `feat/ai-production-readiness` (tách từ `main` tại `eb0c7d6e`)
- **Mốc database hiện tại:** `V77__flash_sale_per_user_limit_and_indexes.sql`
- **Mục tiêu:** Đưa hệ thống AI DANASEA vận hành ổn định, an toàn trong đợt chạy web thực tế **vài ngày** trên phần cứng hiện hữu, loại bỏ các thay đổi nặng không cần thiết và tập trung dứt điểm các lỗi P0/P1 có rủi ro sập dịch vụ hoặc rò rỉ dữ liệu.

---

## 1. Bối cảnh Vận hành & Thông số Server Thực tế (`danasea` / `100.112.174.58`)

### Thông số phần cứng & trạng thái thực đo qua Tailscale SSH
- **OS / Kernel:** Ubuntu Linux (`7.0.0-56-generic x86_64`)
- **CPU:** `Intel(R) Core(TM) i3-7020U CPU @ 2.30GHz` — **2 nhân vật lý / 4 luồng** (hỗ trợ `avx2`, `fma`, `f16c`; **không có** `avx512`, `vnni`, `bf16`).
- **RAM vật lý:** **`3.2 GiB`** (`3,236 MiB`), **Swap:** **`9.7 GiB`** (lúc nhàn rỗi đã dùng `2.2 GiB` RAM + `2.4 GiB` Swap; chỉ còn `282 MiB` free / `1.0 GiB` available).
- **Ổ đĩa `/`:** `107G` (còn trống `79G`).
- **Tiêu thụ tài nguyên thực tế theo container:**

| Container | CPU % | RAM (`docker stats` / `VmRSS`) | Swap (`VmSwap`) | Ghi chú thực tế |
|---|---:|---:|---:|---|
| `danasea-backend` | 0.78% | `856.3 MiB` | ~`28 KB` | Không có `-Xmx` nên ăn tới 856 MiB |
| `danasea-quyet` | 13.05% | `722–734 MiB` | **`1,132 MiB`** | Tổng ~`1.87 GB`, `QUYET_CPU_THREADS=4` |
| `danasea-postgres` | 1.32% | `57.4 MiB` | `1.7 MiB` | — |
| `cli-proxy-api` | 0.00% | `41–70 MiB` | `1.1 MiB` | — |
| `danasea-rabbitmq` | 1.14% | `31.9 MiB` | `49.3 MiB` | — |
| `danasea-redis` | 1.62% | `4.2 MiB` | `2.0 MiB` | — |
| `danasea-frontend` | 0.00% | `3.6 MiB` | `1.5 MiB` | — |

- **Kiến trúc thực của `chinhnc/Quyet-1.0-Small` (`quyet_config.json`, `quyet/encoder/runtime.py`):**
  - Base `SEA-LION-ModernBERT-300M` (22 layers, `hidden=768`, `vocab_size=262,144`) + 2-layer `refine_pool_v1` head, chạy CPU ở `float32`.
  - Weights `1.31 GB` gồm bảng Embedding `262,144 × 768 × 4B ≈ 805 MB` (61.4%) và 22 lớp Transformer Linear + Head `≈ 505 MB` (38.6%). Vì tổng RAM máy chỉ `3.2 GiB`, Quyet hiện đang phải đẩy **`1.13 GB` xuống Swap**.

### Phạm vi đã chốt với chủ dự án
- **Giữ nguyên:** `cli-proxy-api` làm cổng LLM duy nhất (không chuyển sang Official API trả phí), **PostgreSQL FTS** làm nền tảng RAG (không nâng cấp lên Hybrid/pgvector).
- **Email quyền riêng tư / hỗ trợ chính thức:** `support@danasea.vn` (thay cho `capkhanh246@gmail.com`).
- **Loại bỏ khỏi phạm vi:**
  - Chuyển Official LLM API (Q1) và trần chi phí USD/ngày + giới hạn Guest 24h nâng cao (Q5).
  - Nâng cấp Hybrid RAG / `pgvector` (Q4).
  - Các hạng mục nặng không phù hợp đợt chạy ngắn ngày: chuyển toàn bộ secrets sang Docker Secrets, setup lịch backup off-site dài hạn.

---

## 2. Quyết định Kiến trúc Đã Chốt (`D1`–`D2`)

| Mã | Quyết định đã chốt | Phương án thực thi |
|---|---|---|
| **D1** | **Tối ưu RAM cho Quyet trên máy `3.2 GiB`** | **Phương án A (Chính thức):** Nén in-memory lúc load trong PyTorch — chuyển Embedding sang `float16` + Linear Dynamic `INT8` ngay sau `quyet.load(...)` (giữ nguyên `MANIFEST.sha256` trên đĩa, giảm ~`750–800 MB` RAM để hết Swap thrashing), kết hợp hạ `QUYET_CPU_THREADS=2`, siết `backend` `-Xmx512m` và kiểm chuẩn lại qua `evaluate_rubrics.py` `v3` *(chỉ giữ FP32 làm phương án dự phòng nếu calibration rớt ngưỡng)*. |
| **D2** | **Bảo mật Guest IDOR (`POST /claim` & tiếp tục `conversationId`)** | **Làm hoàn chỉnh (`P1-6`):** Tạo migration `V78__ai_guest_session_and_cleanup_indexes.sql` lưu `guest_token_hash`, phát hành signed token qua `HttpOnly; Secure; SameSite=Lax` cookie (Web) và header (Mobile), bắt buộc xác thực token khi đọc/nhắn tiếp/claim hội thoại guest. |

---

## 3. Chặng 1 — Bắt buộc làm ngay trước khi mở Web chạy vài ngày (`P0` Thực dụng)

### [x] `P0-1`: Vá lỗi runtime `FailoverLlmClient` không override `generateWithTools(...)`
- **Vấn đề:** `LlmClientPort` có hàm `default generateWithTools(...)` gọi về `generateText(...)`. `FailoverLlmClient` (`@Primary`) không override hàm này, làm `CopilotTurnExecutionEngine.executeCopilotToolLoop` âm thầm mất toàn bộ `toolDefinitions` mỗi khi chạy qua Spring DI.
- **Files:**
  - `backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/router/FailoverLlmClient.java`
  - `backend/src/main/java/com/danasea/backend/modules/ai/application/ports/LlmClientPort.java`
  - `backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/CopilotTurnExecutionEngine.java`
  - `backend/src/test/java/com/danasea/backend/modules/ai/FailoverLlmClientTest.java`
- **Thay đổi:**
  1. Override `generateWithTools(messages, language, systemPrompt, toolDefinitions)` trong `FailoverLlmClient` chuyển tiếp đủ `toolDefinitions` sang `CliProxyLlmClient` và qua `requireResponse(...)`.
  2. Gỡ phần thân `default` của `generateWithTools` trong `LlmClientPort` (hoặc ép implementation xử lý rõ ràng) để không tái diễn lỗi tương tự.
  3. Bổ sung unit test xác nhận `CopilotTurnExecutionEngine.executeCopilotToolLoop` truyền non-empty `toolDefinitions` khi gọi qua `@Primary FailoverLlmClient`.
- **Verify:** `cd backend && ./mvnw test -Dtest=FailoverLlmClientTest,*Copilot*Test`.

---

### [x] `P0-2`: Sửa Concurrency Quyet & tối ưu chạy trên server `i3-7020U / 3.2 GiB RAM`
- **Vấn đề:**
  - `quyet_service.py` dùng `workers=1` và `lock.acquire(blocking=False)` → chỉ cần 2 request trùng nhau là request thứ 2 nhận `429`.
  - `QuyetDecisionAdapter.java:85` bắt mọi `RestClientException` (gồm cả HTTP `429`) và bật `retryAfterNanos = now + 5s`, làm **tắt Quyet toàn backend trong 5 giây**.
  - `/health` luôn trả `UP` dù model chưa load xong; `QUYET_CPU_THREADS=4` trên CPU chỉ có 2 nhân vật lý gây tranh chấp cache và CPU với Backend/Postgres.
- **Files:**
  - `ai-decision/app/quyet_service.py`
  - `ai-decision/tests/test_service.py`, `ai-decision/scripts/evaluate_rubrics.py`
  - `backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/quyet/QuyetDecisionAdapter.java`
  - `backend/src/test/java/com/danasea/backend/modules/ai/QuyetDecisionAdapterTest.java`
  - `docker-compose.prod.yml`
- **Thay đổi:**
  1. Trong `quyet_service.py`: thay `lock.acquire(blocking=False)` bằng hàng đợi bounded concurrency ngắn (vd `asyncio.Semaphore` đếm tối đa 8 slot chờ, `lock.acquire(timeout=0.5)`/`wait_for` trước khi trả `429` kèm `Retry-After: 1`); sửa `/health` trả `503` nếu `getattr(app.state, "model", None) is None`.
  2. Trong `QuyetDecisionAdapter.java`: **không** bật `retryAfterNanos` cooldown 5s toàn cục khi gặp `429` (hoặc `4xx`); hỗ trợ jittered retry ngắn 1 lần nếu còn budget, hết budget thì degrade riêng request đó (`QUYET_BUSY`); chỉ mở cooldown 5s khi gặp lỗi kết nối/`5xx` liên tiếp (vd `>= 3` lần); chuyển `SimpleClientHttpRequestFactory` sang `JdkClientHttpRequestFactory` để tái sử dụng kết nối.
  3. Hạ `QUYET_CPU_THREADS` từ `4` xuống `2` (khớp 2 nhân vật lý của `i3-7020U`).
  4. **Nén in-memory Quyet theo `D1` (Phương án A):** Trong `quyet_service.py`, ngay sau `quyet.load(...)` trên CPU, chuyển bảng Embedding sang `float16` và các lớp `nn.Linear` sang Dynamic Quantization `qint8` trong RAM (không sửa file weights trên đĩa nên giữ nguyên `MANIFEST.sha256` & quy trình check của `production.py`), sau đó chạy kiểm chuẩn lại toàn bộ bộ `v3` qua `evaluate_rubrics.py` để xác nhận không suy giảm độ chính xác *(chỉ fallback về FP32 nếu calibration rớt ngưỡng)*.
- **Verify:**
  - Chạy `python3 -m unittest` cho `ai-decision/tests/test_service.py` và `cd backend && ./mvnw test -Dtest=QuyetDecisionAdapterTest`.
  - Gửi 8–12 request đồng thời tới Quyet qua `QuyetDecisionAdapter`: xác nhận `0` lần kích hoạt `QUYET_COOLDOWN` toàn cục và kiểm tra `vmstat`/`docker stats` trên `danasea` không tăng swap thrashing.

---

### [x] `P0-3`: Khóa tài nguyên Container cho máy `3.2 GiB RAM` (`docker-compose.prod.yml`)
- **Vấn đề:** Toàn bộ service trong `docker-compose.prod.yml` không có `mem_limit`/`cpus`; riêng `danasea-backend` đang ăn `856 MiB` vì thiếu `-Xmx`.
- **Files:** `docker-compose.prod.yml`, `.env.example`, `scripts/ops/production.py`.
- **Ngân sách tài nguyên đề xuất cho máy `3.2 GiB RAM + 9.7 GiB Swap`:**
  - `backend`: `JAVA_TOOL_OPTIONS="-XX:+UseG1GC -Xmx512m -XX:+ExitOnOutOfMemoryError"`, `mem_limit: 768m`, `memswap_limit: 1280m`, `cpus: "1.5"`.
  - `quyet`: `mem_limit: 1280m`, `memswap_limit: 2560m`, `cpus: "1.5"` *(phù hợp với bản nén in-memory FP16/INT8 ở `D1`; giữ ngưỡng swap dự phòng khi load model để tránh OOMKill)*.
  - `postgres`: `mem_limit: 256m`, `memswap_limit: 512m`, `cpus: "0.75"`.
  - `rabbitmq`: `mem_limit: 256m`, `memswap_limit: 512m`, `cpus: "0.5"`.
  - `cli-proxy-api`: `mem_limit: 256m`, `memswap_limit: 512m`, `cpus: "0.5"`.
  - `redis`: `mem_limit: 128m`, `memswap_limit: 256m`, `cpus: "0.25"`.
  - `frontend`: `mem_limit: 64m`, `memswap_limit: 128m`, `cpus: "0.25"`.
  - Cập nhật `scripts/ops/production.py check` kiểm tra có cấu hình giới hạn tài nguyên trong `docker-compose.prod.yml`.
- **Verify:** `docker compose --env-file .env -f docker-compose.prod.yml config --quiet` và kiểm tra sau deploy bằng `docker stats --no-stream` không có container nào chạm ngưỡng OOMKilled.

---

### [x] `P0-4`: Củng cố độ tin cậy `cli-proxy-api` & Xóa secret mặc định ở `prod`
- **Vấn đề:**
  - `application.yml:209` có key mặc định `sk-cliproxy-pbl6-local-key` và URL `http://localhost:8318/v1` không bị chặn ở `application-prod.yml`.
  - `CliProxyModerationClient` gửi cứng `reasoning_effort: "low"` cả cho model dự phòng (trong khi `CliProxyProperties` đã có `effectiveFallbackReasoningEffort()` riêng).
  - `CliProxyLlmClient` fallback mù ngay cả khi lỗi 400/401 hoặc khi model chính == model fallback; `CliProxyReviewHighlightAdapter` gọi `generateResponse` làm đính kèm toàn bộ tool definitions không cần thiết.
  - `scripts/ai/check_ai_acceptance.py`, `ai_evidence.py`, `ProxyLiveSmokeTest.java` vẫn hardcode `gpt-oss-120b-medium` (lệch với fallback thật `gemini-4-hydrogen-medium`).
- **Files:**
  - `backend/src/main/resources/application-prod.yml`
  - `backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/cliproxy/CliProxyLlmClient.java`
  - `backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/cliproxy/CliProxyModerationClient.java`
  - `backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/cliproxy/CliProxyReviewHighlightAdapter.java`
  - `scripts/ai/check_ai_acceptance.py`, `scripts/ai/ai_evidence.py`
  - `backend/src/test/java/com/danasea/backend/modules/ai/infrastructure/cliproxy/ProxyLiveSmokeTest.java`
- **Thay đổi:**
  1. Ở `application-prod.yml`: khai báo `ai.cliproxy.api-key: ${AI_CLIPROXY_API_KEY}` và `base-url: ${AI_CLIPROXY_BASE_URL}` không có fallback yếu để fail-fast nếu thiếu cấu hình.
  2. Trong `CliProxyModerationClient`: giữ nguyên `properties.maxOutputTokens()` (vì reasoning model cần đủ ngân sách cho thinking tokens và chỉ tính tiền/trừ đúng số token thực sinh), và truyền `properties.effectiveFallbackReasoningEffort()` khi gọi model dự phòng thay vì ép cứng `"low"`.
  3. Trong `CliProxyLlmClient`: không thử fallback nếu `defaultModel.equals(fallbackModel)` hoặc gặp lỗi client `400/401/403/422`; chuyển `CliProxyReviewHighlightAdapter` sang `generateText(...)`.
  4. Đồng bộ tên model fallback `gemini-4-hydrogen-medium` vào `check_ai_acceptance.py`, `ai_evidence.py`, `ProxyLiveSmokeTest.java`.
  5. Bổ sung checklist vận hành trước ngày mở web: SSH tunnel `http://localhost:8318/management.html` kiểm tra OAuth token đã refresh, gọi thử `/v1/models` và `/v1/chat/completions` cho cả `gemini-3.5-flash-lite` và `gemini-4-hydrogen-medium`.
- **Verify:** `cd backend && ./mvnw test -Dtest=CliProxyLlmClientTest,FailoverLlmClientTest` và test live smoke qua CLI Proxy trên server.

---

### [x] `P0-5`: Giám sát cơ bản gọn nhẹ (Observability & Telemetry cho máy yếu)
- **Vấn đề:** `CliProxyDto.ChatResponse` bỏ qua trường `usage` (không biết mỗi lượt tốn bao nhiêu token); `RoleCopilotUseCase` không ghi metric latency; chưa có bộ đếm sự kiện nội bộ cho giao diện Admin theo dõi.
- **Files:**
  - `backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/cliproxy/CliProxyDto.java`
  - `backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/cliproxy/CliProxyLlmClient.java`
  - `backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java`
  - `backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/observability/AiTelemetryTracker.java` *(mới)*
- **Thay đổi:**
  1. Đọc `usage` (`prompt_tokens`, `completion_tokens`, `total_tokens`) vào `CliProxyDto.ChatResponse` → ghi structured ECS log (không chứa PII) + Micrometer counters có sẵn (`danasea.ai.llm.tokens`, `danasea.ai.llm.requests`).
  2. Ghi Timer `danasea.ai.copilot.turn.latency` trong `RoleCopilotUseCase`.
  3. Tạo `AiTelemetryTracker` (in-memory ring buffer ~200 sự kiện kỹ thuật gần nhất, `< 1 MB` RAM, 0 PII + atomic counters & sliding-window buckets theo phút/giờ cho route, model, latency, tokens và trạng thái `SUCCESS`/`FALLBACK`/`ERROR`/`MODERATION_BLOCKED`/`QUYET_BUSY`) để cấp dữ liệu realtime cho trang `/admin/ai-monitor` (`P1-7`) — **không** thêm `micrometer-registry-prometheus` hay mở port `8081` trên server `3.2 GiB RAM`.
- **Verify:** Kiểm tra log JSON ECS sau 1 lượt chat có đủ `promptTokens`, `completionTokens`, `model`, `latencyMs`; `AiTelemetryTrackerTest` xác nhận ring buffer giới hạn bộ nhớ và không lưu PII.

---

## 4. Chặng 2 — Ổn định, An toàn Nghiệp vụ & Bảo vệ PII (`P1` Trọng yếu)

### [x] `P1-1`: Resilience cho Redis & Confirmation Store
- **Files:** `RedisRateLimiter.java`, `RateLimitConfig.java`, `RedisConfirmationCardStore.java`, `AiFeatureExceptionHandler.java`.
- **Thay đổi:**
  1. Bọc `try/catch` trong `RedisRateLimiter` trả `503` thay vì `500` khi Redis gián đoạn; sửa IP soft-throttle bằng key bucket riêng khi bị giáng cấp (`ai:ratelimit:degraded:{userId}`).
  2. Sửa `RedisConfirmationCardStore.findById()` ném exception hạ tầng (`503`) khi Redis lỗi thay vì trả `Optional.empty()` gây `400`; map `IllegalStateException` lock contention sang `409 Conflict` ở `AiFeatureExceptionHandler`.
- **Verify:** Integration test ngắt Redis trả `503` (không `500`) và lock contention trả `409`.

---

### [x] `P1-2`: Weather Fail-Closed khi xác nhận đặt chỗ
- **Files:** `ConfirmBookingUseCase.java` (lines 317–330), `BookingConfirmationFlowTest.java`.
- **Thay đổi:** Khi `travelWeatherPort.assess(snapshot, matchedSlot)` ném `RuntimeException`, không tiếp tục tạo hold — chuyển sang fail-closed trả `status = "weather_unverified"` yêu cầu kiểm tra lại điều kiện thời tiết biển.
- **Verify:** `cd backend && ./mvnw test -Dtest=BookingConfirmationFlowTest`.

---

### [x] `P1-3`: Đổi email sang `support@danasea.vn` & Che giấu PII toàn diện
- **Files:**
  - `SensitiveIdentitySanitizer.java`, `CopilotToolInvocationHelper.java`, `ChatUseCase.java`, `RoleCopilotUseCase.java`
  - `PostgresAiExtendedInsightStoreAdapter.java`, `ChatHistoryService.java`, `AssistantAuditLogService.java`
  - `AssessTextUseCase.java`, `AnalyzeTransactionRiskUseCase.java`, `GetPolicyTool.java`, `GetSafetyAlertTool.java`
  - `CustomerPolicyFastPathHandler.java`, `KnowledgeTextNormalizer.java`
  - `DataRAG/knowledge/customer/privacy-and-account.md`, `DataRAG/knowledge/customer/privacy-and-account.en.md`, `backend/src/main/resources/rag/`
- **Thay đổi:**
  1. Thay toàn bộ `capkhanh246@gmail.com` trong `CustomerPolicyFastPathHandler.java`, `KnowledgeTextNormalizer.java`, `DataRAG/knowledge/customer/privacy-and-account*.md` thành cấu hình `app.privacy.contact-email` mặc định **`support@danasea.vn`**, rồi chạy `python3 scripts/ai/sync_rag_corpus.py` để đồng bộ checksum sang `backend/src/main/resources/rag/`.
  2. Mở rộng `SensitiveIdentitySanitizer` che SĐT VN (`+84`/`0`), email, số thẻ thanh toán (Luhn 13–19 số), hộ chiếu chữ+số, CCCD 12 số trần (giữ nguyên UUID nghiệp vụ), xóa dead code lines 58–60, thêm `sanitizeForLog(...)`.
  3. Che PII trước khi ghi log `INFO`/`WARN` (`CopilotToolInvocationHelper`, `ChatUseCase`, `GetPolicyTool`, `GetSafetyAlertTool`) và trước khi lưu DB (`RoleCopilotUseCase`, `PostgresAiExtendedInsightStoreAdapter`, `ChatHistoryService`, `AssistantAuditLogService`, `AssessTextUseCase`, `AnalyzeTransactionRiskUseCase`).
- **Verify:**
  - `grep -rn "capkhanh246@gmail.com" backend/src DataRAG frontend/src` trả về rỗng.
  - `pytest scripts/tests/test_sync_rag_corpus.py` và unit test `SensitiveIdentitySanitizer` đạt xanh.

---

### [x] `P1-4`: Vá Copilot, Idempotency & Controller Validation (và hạ Semaphore cho CPU 2 nhân)
- **Files:**
  - `RoleCopilotUseCase.java`, `CopilotTurnExecutionEngine.java`, `PostgresAiExtendedInsightStoreAdapter.java`, `ChatUseCase.java` (line 254)
  - `ChatIdempotencyService.java`, `JpaAiChatRequestRepository.java`
  - `AssistantController.java`, `AdminAiController.java`, `VendorAiController.java`, `CustomerAiController.java`, `AiAssessmentController.java`
  - `ConfirmConversationRequest.java`, `ConversationResponse.java`, `MessageResponse.java`
  - `AiExecutionBudgetFilter.java`, `AiExecutionBudget.java`, `AiEvalFaultInjector.java`, `docker-compose.prod.yml`
- **Thay đổi:**
  1. Trong `PostgresAiExtendedInsightStoreAdapter.listCopilotMessages`: giới hạn truy vấn tối đa `20` tin nhắn gần nhất thay vì load toàn bộ lịch sử vào RAM; thêm lock theo conversation + `Idempotency-Key` + `AssistantAuditLogService` cho `RoleCopilotUseCase` (và sửa `ChatUseCase:254` truyền `userId` thật).
  2. Trong `ChatIdempotencyService`: cho phép retry khi bản ghi cũ là `FAILED` hoặc đã quá `expiresAt`, kèm job dọn dẹp theo lịch.
  3. Gắn `@Valid`/`@Size`/`@Min`/`@Max` lên các controller AI; dùng `ConfirmConversationRequest` ở `confirmBooking`; trả DTO `ConversationResponse`/`MessageResponse` thay cho JPA Entity ở `AssistantController`; gắn `@Profile("!prod")` cho `AiEvalFaultInjector`.
  4. Tách `Semaphore` ở `AiExecutionBudgetFilter` chỉ áp cho endpoint inference (không chặn `GET` đọc lịch sử/knowledge), áp dụng `AiExecutionBudget.permitDecision` cho cả LLM calls, và điều chỉnh `AI_BUDGET_MAX_CONCURRENT_REQUESTS` xuống mức phù hợp CPU 2 nhân (`6` hoặc `8` thay vì `16` để tránh nghẽn CPU/RAM trên `i3-7020U`).
- **Verify:** `./mvnw test` cho `AssistantChatIdempotencyIntegrationTest`, `RoleCopilot*Test`, MockMvc validation tests, và kiểm tra profile `prod` không nạp `AiEvalFaultInjector`.

---

### [x] `P1-5`: Vá lỗi chất lượng FTS RAG còn mở (Giữ nguyên PostgreSQL FTS)
- **Files:** `KnowledgeTextNormalizer.java`, `CustomerPolicyFastPathHandler.java`, `KnowledgeSyncService.java`, `PostgresKnowledgeRetrievalAdapter.java`, `application-prod.yml`, `docker-compose.prod.yml`.
- **Thay đổi:**
  1. Bỏ unigram `"boi"` ở `KnowledgeTextNormalizer` (chỉ giữ bigram `"biet_boi"`, `"khong_biet_boi"`).
  2. Hoàn thiện câu giải thích 3 bước hoàn tiền cho `RAG-C08` khi chưa có mã đơn; đảm bảo `AVM C01` gắn nguồn `vendor-reviews-settlement`.
  3. Bọc `KnowledgeSyncService.syncNow()` bằng `pg_advisory_xact_lock`, áp dụng `SET LOCAL statement_timeout` từ `ai.knowledge.retrieval-timeout-ms` trong `PostgresKnowledgeRetrievalAdapter`, và đồng bộ mặc định `ai.knowledge.*` giữa `application-prod.yml` với `docker-compose.prod.yml`.
- **Verify:** `python3 docs/reports/rag_evaluation/run_full_rag_eval.py --suite all` và `AiKnowledgeMigrationIntegrationTest`.

---

### [x] `P1-6`: Vá IDOR & Bảo mật Quyền sở hữu Hội thoại Guest
- **Files:**
  - `backend/src/main/java/com/danasea/backend/modules/ai/domain/services/ChatHistoryService.java`
  - `backend/src/main/java/com/danasea/backend/modules/ai/presentation/controllers/AssistantController.java`
  - `backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/persistence/entities/AiConversationJpaEntity.java` & repository liên quan
  - `backend/src/main/resources/db/migration/V78__ai_guest_session_and_cleanup_indexes.sql`
  - `frontend/src/services/aiService.ts`, `frontend/src/components/customer/AiChatPopup.tsx`
  - `mobile/lib/core/data/assistant_repository.dart`
- **Thay đổi:**
  1. Migration `V78`: thêm cột `guest_token_hash VARCHAR(128)` (nullable để tương thích bản ghi cũ) và index hỗ trợ dọn dẹp hội thoại khách quá hạn.
  2. Khi guest khởi tạo hội thoại mới, sinh signed random token lưu hash (`guest_token_hash`) vào DB; trả token về cho Web qua cookie `HttpOnly; Secure; SameSite=Lax` (tận dụng CORS `allowCredentials = true`) và cho Mobile qua response/header riêng (`assistant_repository.dart` lưu an toàn để gửi lại).
  3. Bắt buộc xác thực khớp `guest_token_hash` (constant-time) khi guest đọc/nhắn tiếp theo `conversationId` hoặc khi user đã đăng nhập gọi `POST /api/assistant/conversations/{id}/claim` (kể cả luồng tiếp tục `conversationId` của guest trong `getOrCreateConversation`).
- **Verify:** Integration tests chứng minh guest khác hoặc user đăng nhập khác không thể đọc, ghi tiếp hay claim hội thoại guest khi thiếu token hợp lệ (trả `403`/`404`).

---

### [x] `P1-7`: Trang Giám sát Hệ thống AI trong Admin Portal (`/admin/ai-monitor`)
- **Mục tiêu:** Cung cấp bảng điều khiển ngay trong trang Admin để theo dõi sức khỏe, lưu lượng, token, độ trễ, lỗi/fallback và hàng đợi AI theo thời gian thực mà không cần SSH hay chạy thêm dịch vụ giám sát nặng RAM trên server `3.2 GiB`.
- **Files:**
  - *Backend (`@PreAuthorize("hasRole('ADMIN')")`, 0 migration DB):*
    - `backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/observability/AiTelemetryTracker.java` *(từ `P0-5`)*
    - `backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/GetAdminAiMonitorUseCase.java` *(mới)*
    - `backend/src/main/java/com/danasea/backend/modules/ai/presentation/controllers/AdminAiMonitorController.java` *(mới)*
    - `backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/quyet/AiExecutionBudgetFilter.java` *(miễn trừ `/api/admin/ai/monitor/**` khỏi `Semaphore` inference)*
  - *Frontend (tái sử dụng `echarts ^6.1.0`, `lucide-react`, `AdminUI.tsx`, `AdminWorkspace.tsx`, bảng màu `#0B5D6F`):*
    - `frontend/src/types/adminAiMonitor.ts` *(mới)*
    - `frontend/src/services/adminAiMonitorService.ts` *(mới)*
    - `frontend/src/pages/admin/AiMonitor/aiMonitorModel.ts` & `__tests__/aiMonitorModel.test.ts` *(mới)*
    - `frontend/src/pages/admin/AiMonitor/AdminAiMonitor.tsx` & `AdminAiMonitor.css` *(mới)*
    - `frontend/src/App.tsx` (route lazy `/admin/ai-monitor`) & `frontend/src/components/admin/adminRoutes.ts` (mục `Giám sát hệ thống AI`, icon `Activity` dưới nhóm `Hệ thống`)
- **Thay đổi:**
  1. **Backend API (`/api/admin/ai/monitor`):**
     - `GET /overview?window=1h|24h|7d`: tổng hợp sức khỏe 3 engine (**CLI Proxy LLM**, **Quyet Worker** `/health` + trạng thái cooldown + chế độ nén `FP16/INT8`, **RAG PostgreSQL FTS** từ `ai_knowledge_corpus_syncs`/`documents`/`sections`), tài nguyên (`Semaphore` active/max, JVM heap used/max), KPI (lượt gọi, tỷ lệ thành công/lỗi/fallback/moderation-block, p50/p95, input/output tokens), hàng đợi `NEEDS_REVIEW` (`ai_assessment_cases`), timeseries và phân bố theo vai trò/task Quyet.
     - `GET /events?limit=50&status=&route=`: trả các sự kiện kỹ thuật gần nhất đã lọc sạch PII (từ `AiTelemetryTracker` + `assistant_audit_logs`).
     - `POST /probe`: kiểm tra sống chủ động tới Quyet (`/health` + 1 intent nhẹ) và CLI Proxy (`/v1/models`, tùy chọn test completion nhẹ), có rate limit/cache chống spam.
     - Miễn trừ `/api/admin/ai/monitor/**` khỏi `Semaphore` inference trong `AiExecutionBudgetFilter` để khi chat quá tải Admin vẫn mở được trang theo dõi.
  2. **Frontend (`/admin/ai-monitor`):**
     - Thanh điều khiển: chọn `1h / 24h / 7d`, toggle auto-refresh `15s`, nút Làm mới, nút **Kiểm tra kết nối AI (Probe)**.
     - 4 thẻ Health Status (CLI Proxy, Quyet Worker, RAG FTS, Tài nguyên & Hàng đợi `NEEDS_REVIEW`) + hàng KPI vận hành.
     - 2 biểu đồ ECharts: Lưu lượng & Lỗi/Fallback theo thời gian; Phân bố theo kênh AI (Customer/Vendor/Admin) & tác vụ Quyet.
     - Bảng Nhật ký sự kiện AI gần đây (lọc trạng thái/route, chỉ hiển thị metadata kỹ thuật, 0 PII).
- **Verify:**
  - Backend: `cd backend && ./mvnw test -Dtest=AdminAiMonitorControllerTest,AiTelemetryTrackerTest` (non-admin trả `403`, không lộ PII, không bị `Semaphore` chat chặn).
  - Frontend: `cd frontend && npm test && npm run verify` (`eslint`, `audit:taste`, `tsc + vite build`).

---

## 5. Chặng 3 — Nâng cấp Tùy chọn (Chỉ làm nếu kéo dài vận hành sau đợt chạy vài ngày)

- [ ] **`P2-1` — SSE Streaming cho Chat & Copilot:** Thêm `SseEmitter` streaming để giảm TTFT từ ~5–15s xuống `< 2s` và giải phóng Tomcat thread trên máy 2 nhân (`nginx.prod.conf` bật `proxy_buffering off` cho route stream).
- [ ] **`P2-2` — Admin API quản trị & thu hồi nóng tài liệu RAG:** Cho phép admin re-sync hoặc revoke tài liệu SOP ngay trên runtime mà không cần rebuild Docker image.
- [ ] **`P2-3` — Cache weights Quyet nội bộ cho CD & Staging Load Test:** Mirror weights Quyet vào registry/storage nội bộ để rollback không lệ thuộc Hugging Face, và chạy load test k6/Locust trực tiếp trên máy cấu hình `3.2 GiB`.

---

## 6. Lộ trình Tách PR Gọn nhẹ & Lưu ý `deploy.sh` / Rollback

Do `scripts/ops/deploy.sh:182-197` và `scripts/ops/release.py:75-78` **chặn rollback tự động** nếu thay đổi Flyway migration hoặc thay đổi thông số service trong `docker-compose.prod.yml` (trừ `image` của `backend`/`frontend`/`quyet`), nên chia thành 3 PR độc lập:

1. **PR 1 — Hotfix Runtime & An toàn AI (Code-only, Rollback 100% an toàn):**
   - `P0-1` (`FailoverLlmClient`), `P0-2` (Queue Quyet + sửa cooldown 429 + `/health`), `P0-4` (code CLI Proxy + model name trong scripts), `P0-5` (usage logs/metrics), `P1-1`, `P1-2`, `P1-4`, `P1-5` (code FTS).
2. **PR 2 — Hardening Tài nguyên Server `3.2 GiB` (`docker-compose.prod.yml` & `production.py`):**
   - `P0-3` (`mem_limit`, `memswap_limit`, `cpus`, `-Xmx512m`, `QUYET_CPU_THREADS=2`, `AI_BUDGET_MAX_CONCURRENT_REQUESTS=8`) và đồng bộ cờ `ai.knowledge.*`.
   - *Lưu ý:* Chạy kiểm tra trước qua `rehearse.py` trước khi merge vào `main`.
3. **PR 3 — PII, `support@danasea.vn` & Vá Guest IDOR (`V78`):**
   - `P1-3` (che PII + gỡ `capkhanh246@gmail.com` + sync corpus `DataRAG`) và `P1-6` (migration `V78__ai_guest_session_and_cleanup_indexes.sql` + `guest_token_hash` Web/Mobile + integration tests chống IDOR).
   - *Lưu ý:* Có migration `V78`, bắt buộc chạy kiểm tra qua `scripts/ops/rehearse_migration.py` và `rehearse.py` trước khi merge vào `main`.
4. **PR 4 — Trang Giám sát Hệ thống AI Admin (`/admin/ai-monitor`):**
   - `P1-7` (`AdminAiMonitorController` + `GetAdminAiMonitorUseCase` + giao diện React/ECharts `/admin/ai-monitor`, 0 migration DB, rollback an toàn 100%).
