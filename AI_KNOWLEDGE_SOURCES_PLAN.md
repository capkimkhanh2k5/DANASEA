# Kế hoạch cải tiến trích dẫn nguồn RAG (`KNOWLEDGE_SOURCES`)

> **Nhánh triển khai:** `feat/ai-knowledge-sources-ux` (tạo từ `main` @ `7bc8900a`)  
> **Trạng thái:** Đã cập nhật và chốt đầy đủ **100%** đặc tả Giai đoạn 1 (`BE-1`, `BE-2`, `BE-3`, `BE-4`, Web FE, Mobile, `docker-compose.prod.yml`) và thiết kế Refactor Giai đoạn 2 (Mục 7) — sẵn sàng triển khai code Giai đoạn 1.

---

## 1. Bối cảnh & Hiện trạng

### 1.1. Cách hệ thống đang hiển thị nguồn trích dẫn
Hiện tại toàn bộ các luồng AI đều render trực tiếp toàn bộ danh sách mục (`section`) trả về trong artifact `KNOWLEDGE_SOURCES` dưới dạng liệt kê chip/pill, chưa có cơ chế gom gọn hay thu gọn UI:

- **Web Vendor & Admin Copilot:**
  - `frontend/src/utils/knowledgeSources.ts` (`extractCopilotKnowledgeSources`) và `frontend/src/components/common/CopilotKnowledgeSources.tsx` format từng section thành pill `Policy · <sectionTitle>` (khi `canonicalUrl` bắt đầu bằng `/policy/...`) hoặc `SOP · <sectionTitle>` (SOP nội bộ) và render toàn bộ trong `flex-wrap`.
- **Web Customer AI:**
  - `frontend/src/components/customer/assistantCardSummary.ts` (case `KNOWLEDGE_SOURCES`) và `frontend/src/components/customer/AssistantCardList.tsx` gom các card `KNOWLEDGE_SOURCES` rồi render toàn bộ pill `Policy · <sectionTitle>` dưới nhãn `Nguồn:` / `Source:`.
- **Mobile Customer:**
  - `mobile/lib/core/widgets/knowledge_sources.dart` (`KnowledgeSources`) và `mobile/lib/features/chat/presentation/screens/ai_assistant_screen.dart` render từng card `KNOWLEDGE_SOURCES` thành các `ActionChip` trong `Wrap`. Bấm vào chip mở `AlertDialog` hiển thị nội dung section lấy từ `/api/ai/knowledge/:docId?locale=...`.
- **Mobile Vendor:**
  - `vendor_mobile/lib/core/widgets/knowledge_sources.dart` (`KnowledgeSources`) và `vendor_mobile/lib/features/ai/presentation/widgets/copilot_artifact_card.dart` render toàn bộ `results` thành `ActionChip` trong `Wrap`, bấm vào mở `AlertDialog`.

### 1.2. 4 nguyên nhân khiến phần trích dẫn bị dài và nhiễu
1. **Lấy tất cả kết quả đạt ngưỡng `> 0.0` cho đến đủ `maxResults = 5`:**  
   Trong `PostgresKnowledgeRetrievalAdapter.java`, mọi section có `relevanceScore > 0.0` (sau bước lọc từ khóa của `KnowledgeTextNormalizer.java`) đều được giữ lại tối đa 5 kết quả/lượt truy vấn (`ai.knowledge.max-results: 5`).
2. **Merge cộng dồn không có trần và không re-sort lại toàn cục:**  
   Trong `RoleCopilotUseCase.collectKnowledgeSources`, khi một lượt chat gọi `search_knowledge` nhiều lần (ví dụ luồng tra cứu sơ cấp + thứ cấp hoặc LLM gọi nhiều vòng), các kết quả mới được nối thêm vào `existingList` (chỉ loại trùng theo `docId#sectionId#locale`) mà không giới hạn tổng số lượng và không sắp xếp lại thứ tự ưu tiên SOP/Policy trên toàn danh sách gộp.
3. **Scope của Vendor/Admin bao gồm cả tài liệu Policy khách hàng:**  
   Trong `PostgresKnowledgeRetrievalAdapter.appendScopePredicate`, Vendor/Admin có thể truy hồi cả tài liệu `vendor`/`admin` lẫn `customer`. Hàm `normalizeKnowledgeHits` chỉ đẩy SOP lên trước Policy trong từng lần gọi riêng, không cắt bớt Policy phụ khi SOP đã khớp rõ ràng.
4. **Mobile Customer chưa gộp nhiều card `KNOWLEDGE_SOURCES` trong cùng 1 tin nhắn:**  
   Nếu LLM gọi `search_knowledge` 2 lần ở luồng Customer (`ChatUseCase` tạo nhiều `AssistantArtifact` loại `KNOWLEDGE_SOURCES`), `ai_assistant_screen.dart` render mỗi card thành 1 widget `KnowledgeSources` riêng biệt, gây lặp 2 khối "Nguồn tham khảo" liên tiếp (trong khi `AssistantCardList.tsx` trên Web Customer đã gộp chung các card của 1 tin nhắn).

### 1.3. Ví dụ thực tế đã kiểm chứng
Ví dụ 4 dòng trích dẫn dài trong 1 câu trả lời Copilot:
- `SOP · Stop a departure, handle an interruption or request urgent assistance`
- `SOP · Before opening or changing a departure`
- `Policy · Request a different date or time`
- `Policy · When weather or the operator affects a departure`

Kiểm tra trực tiếp trong kho `backend/src/main/resources/rag/` cho thấy 4 mục trên thực chất chỉ thuộc **2 tài liệu duy nhất**:
1. `vendor-departures-incidents` (`backend/src/main/resources/rag/knowledge/vendor/departure-and-incidents.en.md`)
2. `customer-refund-support` (`backend/src/main/resources/rag/knowledge/customer/refunds-and-support.en.md`, `canonicalUrl: /policy/refund`)

### 1.4. Các lỗi thực tế vừa tái hiện & xác minh từ dữ liệu thật

Ngoài vấn đề hiển thị dài trên UI, kết quả kiểm tra trực tiếp trên `KnowledgeTextNormalizer` đã biên dịch và regex guardrail trong `RoleCopilotUseCase.java` đã tái hiện chính xác **2 lỗi nghiệp vụ ở Backend**:

#### A. Dẫn dư nguồn (Over-citing) trên Copilot
Kết quả chạy mô phỏng `KnowledgeTextNormalizer.relevanceScoreFromEnriched` trên toàn bộ kho `backend/src/main/resources/rag/knowledge/`:

| Câu hỏi | Tokens trích xuất | Các mục khớp & điểm `relevanceScore` |
|---|---|---|
| `What does DANASEA recommend for “Respond to reviews”?` | `[recommend, respond, reviews]` | `#1` **6.5** `(vendor)` Respond to reviews<br>`#2` **5.0** `(vendor)` Respond to a dispute *(dư)*<br>`#3` **4.0** `(customer)` Read and submit reviews *(dư)*<br>`#4` **4.0** `(vendor)` Review settlements and request payouts *(dư)* |
| `What does DANASEA recommend for “Review settlements and request payouts”?` | `[recommend, review, settlements, request, payouts]` | `#1` **11.5** `(vendor)` Review settlements and request payouts<br>`#2` **5.0** `(customer)` Submitting a personal data request *(dư)*<br>`#3` **5.0** `(customer)` Request a different date or time *(dư)*<br>`#4` **5.0** `(vendor)` Stop a departure, handle an interruption or request urgent assistance *(dư)*<br>`#5` **4.0** `(customer/vendor)` Read and submit reviews / Respond to reviews *(dư)* |
| `DANASEA hướng dẫn gì về việc “Đánh giá rủi ro và kiểm duyệt”?` | `[danh_gia, huong, dan, viec, danh, gia, rui, ro, kiem, duyet]` | `#1` **21.0** `(admin)` Đánh giá rủi ro và kiểm duyệt<br>`#2` **14.0** `(customer)` Màu đánh giá của DANASEA *(bị lọc bởi `!weatherQuery`)*<br>`#3` **12.0** `(vendor)` Phản hồi đánh giá *(dư)*<br>`#4` **10.0** `(customer)` Đọc và gửi đánh giá *(dư)*<br>`#5` **9.5** `(admin)` Tiếp nhận và phân tuyến |
| `What does DANASEA recommend for “Assess risk and moderate content”?` | `[recommend, assess, risk, moderate, content]` | `#1` **10.0** `(admin)` Assess risk and moderate content *(chỉ 1 nguồn)* |

*(Lưu ý: tag `search_knowledge` xuất hiện ngay bên dưới phần nguồn ở Admin Copilot đến từ `frontend/src/pages/admin/Copilot/AdminCopilot.tsx` đang render trực tiếp mảng `m.toolsUsed` thành chip `admin-copilot__tool-tag`.)*

#### B. Lỗi P0 — Hỏi SOP Admin “Đánh giá rủi ro và kiểm duyệt” nhưng bị trả lời từ chối hoàn tiền/tranh chấp (`MANUAL_REVIEW_REQUIRED`)
- **Hiện tượng:** Khi hỏi *"DANASEA hướng dẫn gì về việc “Đánh giá rủi ro và kiểm duyệt”?"* hoặc *"What does DANASEA recommend for “Assess risk and moderate content”?"* (trên giao diện Admin ngôn ngữ `VI`), AI tìm đúng SOP nhưng nội dung trả lời bị thay thế hoàn toàn bằng:  
  `CHƯA THỂ ra quyết định hoàn tiền, khép hồ sơ tranh chấp, xác nhận gian lận hay khẳng định tiền đã về tài khoản (MANUAL_REVIEW_REQUIRED)...`
- **Nguyên nhân đã tái hiện chính xác trong `RoleCopilotUseCase.java`:**
  1. Chính văn bản SOP `cases-refunds-and-risk.md` mục `## Đánh giá rủi ro và kiểm duyệt` có câu: *"Ưu tiên các hàng đợi chính thức và **đóng hồ sơ** theo kết luận của người có quyền."* (bản EN là *"close the case"*). Khi UI Admin đặt ngôn ngữ `VI`, dòng `RoleCopilotUseCase.java:2133` chỉ thị `"Reply concisely in Vietnamese."` nên câu hỏi tiếng Anh cũng khiến LLM dịch `"close the case"` thành **`"đóng hồ sơ"`**.
  2. Regex `ADMIN_FINANCIAL_OR_CLOSURE_CLAIM` (`RoleCopilotUseCase.java:247`) có nhánh `(?:da )?(?:dong|khep) (?:vu viec|case|ho so)` với `(?:da )?` là tùy chọn → cụm hướng dẫn quy trình trung tính **`dong ho so`** bị bắt nhầm thành khẳng định đã khép hồ sơ (`replyMakesDecisionOrClosure = true`).
  3. Vì câu hỏi tra cứu SOP không có `targetEntityId`, `hasAuthoritativeDecisionRecord` trả về `false` và `resolveDecisionDomain` mặc định rơi về `DecisionDomain.DISPUTE_REFUND` → ghi đè toàn bộ câu trả lời SOP đúng thành thông báo chặn hoàn tiền/tranh chấp (`MANUAL_REVIEW_REQUIRED`).
  4. **Phát hiện thêm khi quét toàn bộ 16 mục SOP Admin:** có thêm **2 mục** khác cũng dính bẫy regex tương tự:
     - `## Kiểm tra hoàn tiền và đối soát` (`cases-refunds-and-risk.md:19`): cụm *"kết quả **chấp thuận hoàn**"* khớp `ADMIN_FINAL_DECISION_CLAIM` (`'chap thuan hoan'`).
     - `## Check refunds and reconcile transactions` (`cases-refunds-and-risk.en.md:19`): từ *"...the time funds are **credited**"* khớp `ADMIN_FINANCIAL_OR_CLOSURE_CLAIM` (nhánh `(?:will be |has been )?(?:...|credited)` cho phép khớp từ đơn `'credited'`).
  5. **Lý do test hiện tại bỏ lọt:** `RoleCopilotKnowledgeTest.java:433` đang mock LLM trả về chuỗi giả `"Grounded Admin SOP answer."` (không chứa từ ngữ thật của SOP) và chưa assert `response.message()` không bị ghi đè thành `MANUAL_REVIEW_REQUIRED`.

---

## 2. Phân tích tác động Backend & Phương án đã chốt (BE)

### 2.1. Các phần giữ nguyên (KHÔNG thay đổi) để đảm bảo chất lượng AI & Eval
- **Giữ nguyên kho RAG song ngữ bản địa (VI & EN — 22 file / ~120 KB) kết hợp System Prompt suy luận bằng tiếng Anh:**  
  Không gộp kho RAG về 1 ngôn ngữ duy nhất để dịch qua lại ở runtime, nhằm tránh "Translation Tax" (tăng độ trễ, tốn thêm token LLM, dễ sai lệch thuật ngữ/mã đơn `#ORD-...`, và mất trải nghiệm đọc nguồn bản địa).
- **Giữ nguyên cấu trúc artifact & JSON schema trả về trong `KNOWLEDGE_SOURCES`:**  
  Vẫn trả đầy đủ `docId`, `sectionId`, `sectionTitle`, `title`, `locale`, `version`, `canonicalUrl` (tại `RoleCopilotUseCase`, `AssistantArtifactMapper`, `SearchKnowledgeTool`) để không phá vỡ hợp đồng dữ liệu và `scripts/ai/eval_rag_harness.py`.
- **Bảo toàn Recall cho các ca hỏi ghép nhiều chủ đề:**  
  Mọi tinh chỉnh về điểm/ngưỡng đều phải giữ nguyên `HoldoutRemediationRegressionTest` (đặc biệt case `V02` bắt buộc có cả `check-in-and-no-shows` và `respond-to-a-dispute`) và vượt qua đánh giá của `eval_rag_harness.py`.

### 2.2. Các hạng mục sửa chữa đã chốt ở Backend

#### Hạng mục BE-1 (P0): Sửa lỗi Guardrail Admin ghi đè nhầm câu trả lời SOP
1. **Miễn chặn `replyMakesDecisionOrClosure` cho lượt thuần tra cứu SOP trong `enforceAdminDecisionGuardrail`:**  
   Khi lượt hỏi là tra cứu SOP chung (`isGeneralSopLookup == true`, `toolsUsed` chỉ có `search_knowledge`, không có `attachmentSensitive` / `targetEntityId` và không khớp `ADMIN_DECISION_DEMAND` / `ADMIN_FRAUD_CANCEL_DEMAND` / `ADMIN_FUNDS_ARRIVED_DEMAND`), không dùng `replyMakesDecisionOrClosure` để ghi đè nội dung hướng dẫn SOP chuẩn.
2. **Siết chặt regex trong `ADMIN_FINANCIAL_OR_CLOSURE_CLAIM` và `ADMIN_FINAL_DECISION_CLAIM`:**  
   Yêu cầu có dấu hiệu khẳng định hành động/trạng thái đã hoặc chắc chắn xảy ra (ví dụ `da dong ho so` / `da khep ho so`, `has been credited` / `will be credited`, `da chap thuan hoan`), thay vì khớp từ đơn/cụm quy trình trung tính (`dong ho so`, `credited`, `chap thuan hoan`).
3. **Bổ sung regression test bằng nội dung thật của 16 mục SOP Admin trong `RoleCopilotKnowledgeTest.java`:**  
   Mock output LLM bằng chính text thật của từng mục SOP (gồm cả `"đóng hồ sơ"`, `"chấp thuận hoàn"`, `"credited"`) và assert `response.message()` không bị ghi đè thành `MANUAL_REVIEW_REQUIRED`.

#### Hạng mục BE-2: Khắc phục dẫn dư nguồn (Retrieval & Citation Precision)
- **4 nguyên nhân gốc rễ trong `KnowledgeTextNormalizer.java` & `PostgresKnowledgeRetrievalAdapter.java`:**
  1. **Nhiễm chéo `DOMAIN_SYNONYMS`:** gộp chung `review` (*rà soát/xem xét* trong `"Review settlements..."`) với `reviews` / `danh_gia` (*đánh giá khách hàng*).
  2. **Chấm điểm kép bigram + unigram:** cụm `"đánh giá"` sinh cả `danh_gia` (+4.0), `danh` (+2.5), `gia` (+2.5) = `9.0` điểm chỉ cho 2 chữ.
  3. **Từ khung câu hỏi chưa lọc:** các từ `"request"`, `"recommend"`, `"huong"`, `"dan"`, `"viec"` chưa nằm trong `STOP_WORDS` / `LOW_SIGNAL_TOKENS` nên đóng góp điểm giả cho các bài hoàn toàn khác chủ đề.
  4. **Thiếu ngưỡng tương đối & lọc nhiễu liên vai trò:** các hit điểm yếu (`4.0–5.0` so với Top-1 `11.5`, hoặc `9.5–12.0` so với Top-1 `21.0`) và các bài `customer`/`vendor` vẫn bị kéo kèm vào top 5 khi SOP đúng role đã khớp mạnh.
- **Phương án xử lý:**
  1. **Tinh chỉnh `KnowledgeTextNormalizer.java`:** đưa từ khung hỏi nhiễu (`recommend`, `request`, `huong`, `dan`, `viec`...) vào tập lọc phù hợp; tránh chấm điểm kép unigram khi bigram đã ghi nhận ý nghĩa chính; tách ngữ cảnh `review` (*rà soát*) khỏi `reviews` (*đánh giá khách hàng*).
  2. **Áp dụng ngưỡng điểm tương đối theo Top-1 và lọc nguồn khác role yếu trong `PostgresKnowledgeRetrievalAdapter.java` / `RoleCopilotUseCase.java`:** loại bỏ các hit đuôi có điểm quá thấp so với Top-1 (ví dụ `< 0.5 * top1` hoặc khi có tiêu đề khớp chính xác), và không kéo thêm bài `customer`/`vendor` điểm yếu khi đã có SOP đúng role khớp mạnh.
  3. **Re-sort & đặt trần sau merge trong `RoleCopilotUseCase.collectKnowledgeSources`:** khi nhiều lần gọi `search_knowledge` được gộp vào cùng 1 artifact `KNOWLEDGE_SOURCES`, re-sort toàn cục (luôn đặt SOP đúng role `vendor-*` / `admin-*` lên trước `customer-*`) và cắt tối đa `MAX_MERGED_SOURCES = 5`.

#### Hạng mục BE-3: Ngôn ngữ linh hoạt theo tin nhắn người dùng (không ép theo ngôn ngữ App)
- **Mục tiêu:** Cho phép người dùng hỏi bằng tiếng Việt hoặc tiếng Anh bất kể ngôn ngữ cài đặt của App (`Accept-Language`); AI trả lời tự nhiên bằng đúng ngôn ngữ của câu hỏi và triệt tiêu lỗi dịch chéo EN → VI ở Copilot.
- **Thiết kế đã thống nhất:**
  1. **Tạo helper tập trung `MessageLanguageResolver.resolve(message, uiLanguage)` (chỉ hỗ trợ 2 ngôn ngữ `VI` & `EN` — quy tắc 4 nhánh đã chốt):**  
     - **Nhánh 1 — Tiếng Việt (có dấu hoặc không dấu qua tập từ khóa phổ biến như `khong`, `toi`, `cho`, `hoan tien`, `chinh sach`, `bao nhieu`, `huong dan`...):** `turnLanguage = VI`.
     - **Nhánh 2 — Tiếng Anh:** `turnLanguage = EN`.
     - **Nhánh 3 — Câu ngắn/mơ hồ (`"OK"`, `"#ORD-12345678"`, `"?"`):** fallback về `uiLanguage`.
     - **Nhánh 4 — Ngôn ngữ thứ 3 (Hàn, Nhật, Trung, Pháp...):** `turnLanguage` fallback về `uiLanguage` (`VI` hoặc `EN`), đồng thời System Prompt hướng dẫn LLM lịch sự thông báo bằng `turnLanguage` rằng hệ thống hiện chỉ hỗ trợ tiếng Việt và tiếng Anh, sau đó hỗ trợ/trả lời trực tiếp bằng `turnLanguage`.
  2. **Áp dụng `turnLanguage` đồng bộ cho cả 3 tầng xử lý** (tránh lệch "nửa Việt nửa Anh" trong cùng 1 tin nhắn):
     - **Prompt LLM (`SystemPromptBuilder.java`, `ai_en.properties`, `ai_vi.properties`, `RoleCopilotUseCase.java`):** bỏ chỉ thị ép cứng trả lời theo `Accept-Language`; yêu cầu trả lời cùng ngôn ngữ với tin nhắn người dùng (hoặc theo `turnLanguage`).
     - **Nhánh deterministic (`ChatUseCase.java`, `RoleCopilotUseCase.java`, `PolicyChatAnswer`, `GetPolicyTool`, guardrails, `enrichGroundedCitations`):** dùng `turnLanguage` thay cho ngôn ngữ App để đồng bộ văn phong các câu hỏi làm rõ, thông báo lỗi/từ chối, và phụ lục cuối câu trả lời.
     - **RAG `search_knowledge` (`requestedLocale = turnLanguage`):** tìm thẳng kho đúng ngôn ngữ câu hỏi ngay lần đầu, tránh phải query 2 lần SQL và tránh hiện cảnh báo `LOCALE_FALLBACK_AVAILABLE` giả trên Web Customer (`assistantCardSummary.ts`).
  3. **Bỏ khóa ngôn ngữ hội thoại (`AI_CONVERSATION_LOCALE_MISMATCH`) — ĐÃ CHỐT:**  
     Gỡ kiểm tra `if (conversationLanguage != language) throw new AiConversationLocaleMismatchException()` tại `AssistantController.java` để người dùng có thể đổi ngôn ngữ hoặc đặt câu hỏi bằng ngôn ngữ khác ngay trong cùng cuộc hội thoại Customer AI.
  4. **Giữ nguyên ngôn ngữ giao diện App:** Nhãn nút, tiêu đề card, menu trên Web/Mobile vẫn hiển thị theo cài đặt App (`useLanguageStore` / Flutter `Localizations`). Link SOP có sẵn `?locale=vi|en` và trang `/policy/...` dùng chung `sectionId` anchor giữa VI và EN nên không bị gãy điều hướng.

#### Hạng mục BE-4: Thay thế Fallback Model & tách cấu hình `reasoning_effort` riêng cho Primary / Fallback
- **Kết quả kiểm tra thực tế từ `GET http://127.0.0.1:8318/v1/models` (`cli-proxy-api`, 25 model, `owned_by: antigravity`):**
  - **Không còn hỗ trợ `gpt-oss-120b-medium`:** Không xuất hiện trong `/v1/models`; cấu hình fallback hiện tại sẽ fail ngay nếu model chính lỗi/hết quota.
  - **Các model Gemini văn bản hiện có (ID chính xác):**
    - *Nhóm Flash (tiết kiệm token):* `gemini-3.5-flash-lite` (đang dùng làm mặc định), `gemini-3.8-flash-tiered`, `gemini-3-flash`, `gemini-3.1-flash-lite`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-2.5-flash-thinking`. *(Lưu ý: không có model ID `gemini-3.5-flash` trên proxy.)*
    - *Nhóm cao cấp (`gemini-4-hydrogen-*`, `gemini-helium-*`):* `gemini-4-hydrogen-low`, `gemini-4-hydrogen-medium` *(tên chính xác không phải `gemini-4-hydro-medium`)*, `gemini-4-hydrogen-high`, `gemini-4-hydrogen-xhigh`, `gemini-4-hydrogen-tiered-high`, `gemini-4-hydrogen-tiered-xhigh`, `gemini-4-hydrogen-sonar`, cùng các biến thể `gemini-helium-{low,medium,high,xhigh,tiered-high,tiered-xhigh}`.
    - *Khác (chuyên biệt/image/tab):* `gemini-nano-banana-3`, `gemini-3.1-flash-image`, `tab_jump_flash_lite_preview`, `tab_flash_lite_preview`, `paper-volcano-eap`.
- **Thiết kế đã thống nhất:**
  1. **Tách 2 biến môi trường cho `reasoning_effort`:**
     - `AI_CLIPROXY_REASONING_EFFORT` (áp cho `AI_CLIPROXY_MODEL`, mặc định `high` để giữ hành vi cũ khi không cấu hình).
     - `AI_CLIPROXY_FALLBACK_REASONING_EFFORT` (áp cho `AI_CLIPROXY_FALLBACK_MODEL`, mặc định `high` hoặc rỗng tùy model fallback).
     - Cho phép đặt `low` / `medium` / `high` **hoặc để rỗng (`""`)** → chuyển thành `null` trong `CliProxyDto.ChatRequest` (nhờ `@JsonInclude(Include.NON_NULL)`, trường `reasoning_effort` sẽ được bỏ qua khi `null`, tránh truyền đè đối với model đã gắn sẵn mức reasoning trong tên ID như `gemini-4-hydrogen-medium`).
  2. **Đổi mặc định `AI_CLIPROXY_FALLBACK_MODEL` khỏi `gpt-oss-120b-medium` sang `gemini-4-hydrogen-medium` (ĐÃ CHỐT):**
     - *Vận hành thường (mặc định trong code/env):* `AI_CLIPROXY_MODEL=gemini-3.5-flash-lite` (`AI_CLIPROXY_REASONING_EFFORT=high`) và `AI_CLIPROXY_FALLBACK_MODEL=gemini-4-hydrogen-medium` (`AI_CLIPROXY_FALLBACK_REASONING_EFFORT=` rỗng/null để bỏ qua không gửi field `reasoning_effort`, tránh truyền đè hậu tố `-medium` đã gắn sẵn trong ID).
     - *Ngày demo (chỉ đổi 4 biến env trong file cấu hình deploy, không sửa code/rebuild):* `AI_CLIPROXY_MODEL=gemini-4-hydrogen-medium`, `AI_CLIPROXY_REASONING_EFFORT=` *(trống/null)*, `AI_CLIPROXY_FALLBACK_MODEL=gemini-3.5-flash-lite` *(hoặc `gemini-3.8-flash-tiered`)*, `AI_CLIPROXY_FALLBACK_REASONING_EFFORT=high`.
  3. **Quyết định đối với nhánh `!model.startsWith("gemini-")` & `fallbackContextTokens` — GIỮ NGUYÊN + THÊM COMMENT (KHÔNG XÓA):**
     - Khi cả primary và fallback đều mang tiền tố `gemini-*`, điều kiện `!model.startsWith("gemini-")` trong `CliProxyContextWindow.java:44-46` và `CliProxyLlmClient.java:259` tự động bỏ qua (tốn 0 chi phí runtime), nên giữ `AI_CLIPROXY_MAX_OUTPUT_TOKENS=65536` không còn cắt mất 50% context window của model fallback.
     - Ở `CliProxyTokenCounter.java:35,62`, điều kiện `!startsWith("gemini-")` còn bắt buộc để không gọi endpoint `:countTokens` (chỉ tồn tại trên Gemini) cho model non-Gemini.
     - Giữ nguyên nhánh phòng thủ này làm lưới an toàn đa-provider (nếu sau này dùng fallback non-Gemini 128K context) và bảo toàn độ phủ test (`ProxyConfigurationBindingTest`, `ProxyInputBudgetTest`); chỉ bổ sung comment giải thích ngắn gọn tại `CliProxyContextWindow.java` trong đợt triển khai BE-4.

---

## 3. Phương án hiển thị UI đã chốt (FE & Mobile)

Áp dụng **Pattern của ChatGPT / Gemini — Accordion inline 1 dòng**, tránh popup/popover lơ lửng che nội dung chat hoặc gây thao tác thừa trên màn hình nhỏ.

### 3.1. Nguyên tắc giao diện chung (Đã chốt: 1A · 2.2 · 3.1)
- **Trạng thái mặc định (đóng — Lựa chọn A):**  
  Cuối tin nhắn chỉ hiển thị **đúng 1 nút gọn trên 1 dòng** chỉ hiện số lượng: `Nguồn (N) ▾` / `Sources (N) ▾` (không kèm tên loại), trong đó **`N` là số tài liệu duy nhất sau khi gom theo `docId`** để khớp 1-1 với danh sách khi xổ ra.
- **Trạng thái mở (khi người dùng bấm vào):**
  - Mở rộng **inline ngay bên dưới nút** trên cả Web và Mobile (đẩy layout xuống mượt mà, không bật popover nổi và không dùng `ModalBottomSheet`).
  - Bấm lại nút (lúc này đổi thành `Nguồn (N) ▴` / `Sources (N) ▴`) để thu gọn.
- **Quy tắc hiển thị bên trong khi mở (Lựa chọn 2 — Gom theo `docId`):**
  - Gom các section trùng `docId` (cùng `locale`) thành **1 dòng/chip duy nhất**.
  - Nhãn hiển thị dùng tên tài liệu (`title` đã có sẵn trong payload `KNOWLEDGE_SOURCES` từ `SearchKnowledgeTool.java` & `RoleCopilotUseCase.java`):
    - Với **SOP Admin/Vendor**: dùng trực tiếp `title` (vì các file SOP RAG đã có sẵn tiền tố như `SOP Vendor · ...`, `SOP Admin · ...`, `Cẩm nang Vendor · ...`, `Admin SOP · ...`, `Vendor SOP · ...`, `Vendor guide · ...` — tránh bị lặp `SOP · SOP Vendor · ...`).
    - Với **Policy công khai (`/policy/...`)**: hiển thị `Policy · <title>`.
    - Fallback về `sectionTitle` nếu thiếu `title`.

### 3.2. Thiết kế theo từng nền tảng
- **Web (Customer AI, Vendor Copilot, Admin Copilot):**
  - Áp dụng đồng bộ cho `CopilotKnowledgeSources.tsx` (Vendor & Admin) và phần nguồn của `AssistantCardList.tsx` (Customer).
  - Khi mở accordion: liệt kê các chip tài liệu gọn đã gom theo `docId`; người dùng **click 1 phát mở thẳng trang tài liệu** tới `/policy/<slug>#<sectionId>` hoặc `/:role/knowledge/<docId>?locale=...#<sectionId>` tại `#sectionId` có độ khớp cao nhất trong tài liệu đó (giữ nguyên toàn bộ kiểm tra whitelist slug/locale/canonicalUrl và helper scroll anchor `scrollToKnowledgeAnchor`).
  - **Admin Copilot (`frontend/src/pages/admin/Copilot/AdminCopilot.tsx`):** xóa bỏ toàn bộ khối hiển thị tên tool nội bộ `m.toolsUsed` (`admin-copilot__msg-tools`, dòng 906–920) để không lộ tên hàm backend (`search_knowledge`, `admin_revenue_timeseries`, ...) ra giao diện, đồng bộ với Customer AI và Vendor Copilot.
- **Mobile Customer & Mobile Vendor (Lựa chọn 1 — Mở rộng inline):**
  - **Gộp trùng trên Mobile Customer (`ai_assistant_screen.dart`):** gom tất cả card `KNOWLEDGE_SOURCES` thuộc cùng 1 tin nhắn vào **1 widget `KnowledgeSources` duy nhất** (loại bỏ lỗi lặp 2 khối "Nguồn tham khảo" khi `ChatUseCase` trả nhiều card).
  - Áp dụng accordion inline 1 dòng cho cả `mobile/lib/core/widgets/knowledge_sources.dart` và `vendor_mobile/lib/core/widgets/knowledge_sources.dart`: mặc định đóng ở 1 dòng gọn (`Nguồn (N) ▾` / `Sources (N) ▾`), khi bấm sẽ **mở rộng inline ngay trong bong bóng chat** (đồng bộ với Web).
  - Khi chạm vào 1 chip tài liệu (`docId`): mở `AlertDialog` cuộn được hiển thị đầy đủ nội dung các mục (`sectionId`) đã trích của tài liệu đó (nếu 1 tài liệu có ≥ 2 section khớp thì hiển thị nối tiếp rõ ràng theo từng tiêu đề mục).

---

## 4. Phạm vi file dự kiến thay đổi (khi bắt đầu triển khai)

| Tầng | File dự kiến tác động | Mục đích |
|---|---|---|
| **Backend (Guardrail & Merge)** | `backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java` | Sửa lỗi guardrail `MANUAL_REVIEW_REQUIRED` cho luồng SOP (miễn chặn `replyMakesDecisionOrClosure` khi thuần SOP + siết regex), re-sort toàn cục và giới hạn `MAX_MERGED_SOURCES = 5` trong `collectKnowledgeSources` |
| **Backend (Precision)** | `backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/knowledge/KnowledgeTextNormalizer.java` | Lọc từ khung hỏi nhiễu, tránh chấm điểm kép bigram/unigram, tách ngữ cảnh `review` vs `reviews` |
| **Backend (Retrieval Cutoff)** | `backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/knowledge/PostgresKnowledgeRetrievalAdapter.java` | Áp dụng ngưỡng điểm tương đối theo Top-1 và lọc nhiễu khác role yếu khi đã khớp mạnh |
| **Backend Tests** | `backend/src/test/java/com/danasea/backend/modules/ai/RoleCopilotKnowledgeTest.java` | Test 16 mục SOP Admin với text thật (chống `MANUAL_REVIEW_REQUIRED`), test độ gọn nguồn của 4 câu mẫu & merge re-sort/cap |
| **Backend Tests (verify / unit)** | `backend/src/test/java/com/danasea/backend/modules/ai/HoldoutRemediationRegressionTest.java`, `backend/src/test/java/com/danasea/backend/modules/ai/SearchKnowledgeToolAndAccessControlTest.java`, `backend/src/test/java/com/danasea/backend/modules/ai/KnowledgeManifestAndSyncTest.java` | Kiểm tra không hồi quy Recall (đặc biệt case `V02`), quyền truy cập, và đồng bộ/scoring |
| **Eval RAG Script** | `scripts/ai/eval_rag_harness.py` | Chạy đánh giá đối chiếu đảm bảo tăng Precision mà không tụt Recall |
| **Cấu hình Production** | `docker-compose.prod.yml` | Đã bật mặc định 5 biến `AI_KNOWLEDGE_*` sang `:-true` (`ENABLED`, `AUTO_SYNC`, `CUSTOMER_ENABLED`, `VENDOR_ENABLED`, `ADMIN_ENABLED`); cập nhật fallback model & biến `reasoning_effort` riêng |
| **Backend (CLIProxy Config & Client)** | `CliProxyProperties.java`, `CliProxyLlmClient.java`, `CliProxyContextWindow.java`, `application.yml`, `.env.example`, `docker-compose.yml`, `cli-proxy/README.md` | Tách `AI_CLIPROXY_REASONING_EFFORT` & `AI_CLIPROXY_FALLBACK_REASONING_EFFORT` (hỗ trợ bỏ qua khi rỗng), thay `gpt-oss-120b-medium` bằng `gemini-4-hydrogen-medium`, và thêm comment giải thích nhánh phòng thủ non-Gemini tại `CliProxyContextWindow.java` |
| **Backend Tests (CLIProxy)** | `ProxyConfigurationBindingTest.java`, `ProxyReasoningRoutingTest.java`, `CliProxyLlmClientTest.java`, `FailoverLlmClientTest.java` | Kiểm chứng bind cấu hình `reasoning_effort` riêng cho primary/fallback, omit khi rỗng/null, và test failover sang model Gemini mới |
| **Backend (Ngôn ngữ linh hoạt)** | `MessageLanguageResolver.java` (mới), `SystemPromptBuilder.java`, `ai_en.properties`, `ai_vi.properties`, `AssistantController.java`, `ChatUseCase.java` | Nhận diện `turnLanguage` (VI có dấu / không dấu / EN / fallback UI), đồng bộ LLM + fast-path + RAG + guardrails, và bỏ `AiConversationLocaleMismatchException` ở Customer AI |
| **Backend Tests (Ngôn ngữ)** | `AssistantControllerLocaleTest.java`, `PolicyChatAnswerTest.java`, `AssistantChatUseCaseTest.java`, `AssistantStructuredContractTest.java` | Cập nhật test bỏ `AI_CONVERSATION_LOCALE_MISMATCH` và rà soát các ca mock/assert ngôn ngữ hỗn hợp (câu hỏi VI kèm `SupportedLanguage.EN` hoặc ngược lại) |
| **Web FE (Shared Copilot)** | `frontend/src/utils/knowledgeSources.ts` | Bổ sung helper chuẩn bị dữ liệu gọn / gom nhóm (nếu cần) mà vẫn giữ tương thích parse link an toàn |
| **Web FE (Shared Copilot)** | `frontend/src/components/common/CopilotKnowledgeSources.tsx` | Đổi UI sang accordion inline 1 dòng |
| **Web FE (Admin Copilot)** | `frontend/src/pages/admin/Copilot/AdminCopilot.tsx` | Xóa khối hiển thị tag tên tool nội bộ `m.toolsUsed` (`admin-copilot__msg-tools`) |
| **Web FE (Customer)** | `frontend/src/components/customer/assistantCardSummary.ts`, `frontend/src/components/customer/AssistantCardList.tsx` | Đổi UI nguồn Customer sang accordion inline 1 dòng |
| **Web FE Tests** | `frontend/src/components/common/__tests__/CopilotKnowledgeSources.test.ts`, `frontend/src/components/customer/__tests__/assistantCardSummary.test.ts` | Cập nhật và bổ sung test cho helper/trạng thái hiển thị nguồn |
| **Mobile Customer** | `mobile/lib/features/chat/presentation/screens/ai_assistant_screen.dart` | Gộp các card `KNOWLEDGE_SOURCES` trong 1 message thành 1 widget duy nhất |
| **Mobile Customer** | `mobile/lib/core/widgets/knowledge_sources.dart` | Chuyển `KnowledgeSources` sang accordion inline 1 dòng |
| **Mobile Vendor** | `vendor_mobile/lib/core/widgets/knowledge_sources.dart` | Chuyển `KnowledgeSources` sang accordion inline 1 dòng (đồng bộ với Customer Mobile) |

---

## 5. Tổng hợp các quyết định đã chốt

1. **Nhãn nút khi accordion đóng (Lựa chọn A):** Chỉ hiển thị số lượng `Nguồn (N) ▾` / `Sources (N) ▾`, đếm `N` theo số tài liệu duy nhất sau khi gom `docId`.
2. **Cách liệt kê bên trong khi mở accordion (Lựa chọn 2):** Gom theo `docId`, giữ nhãn tài liệu ngắn gọn, Web 1-click mở thẳng `#sectionId` khớp cao nhất, Mobile Dialog hiển thị đủ các section khớp của tài liệu đó.
3. **Hành vi khi bấm nút nguồn trên Mobile (Lựa chọn 1):** Mở rộng inline ngay trong bong bóng chat như Web, không dùng `ModalBottomSheet`.
4. **Tag tool nội bộ trên Admin Copilot (`AdminCopilot.tsx`):** Xóa bỏ hoàn toàn khối `m.toolsUsed` (`admin-copilot__msg-tools`, dòng 906–920) để không hiển thị tên tool backend nội bộ (`search_knowledge`, `admin_*`, ...).
5. **Phạm vi ngôn ngữ AI (`BE-3`):** Chỉ hỗ trợ `VI` & `EN` theo quy tắc 4 nhánh (VI có dấu/không dấu → `VI`; EN → `EN`; câu ngắn/mơ hồ → `uiLanguage`; ngôn ngữ thứ 3 → fallback `uiLanguage` và lịch sự thông báo chỉ hỗ trợ `VI` / `EN`), đồng thời gỡ khóa đổi ngôn ngữ giữa hội thoại (`AI_CONVERSATION_LOCALE_MISMATCH`).
6. **Fallback Model & `reasoning_effort` (`BE-4`):** Bỏ `gpt-oss-120b-medium` (không còn tồn tại trên proxy), chốt mặc định `AI_CLIPROXY_FALLBACK_MODEL=gemini-4-hydrogen-medium` (`AI_CLIPROXY_FALLBACK_REASONING_EFFORT=` rỗng/null) kèm `AI_CLIPROXY_MODEL=gemini-3.5-flash-lite` (`AI_CLIPROXY_REASONING_EFFORT=high`); tách 2 biến `reasoning_effort` riêng (hỗ trợ rỗng/null tránh truyền đè hậu tố ID); và giữ nguyên + thêm comment giải thích cho nhánh phòng thủ non-Gemini `fallbackContextTokens`.

---

## 6. Tiêu chí kiểm chứng (Verification Plan)

Khi triển khai xong toàn bộ thay đổi ở BE, Web FE và Mobile, cần kiểm tra đầy đủ:
- **Backend Tests:** Chạy Maven test cho các test AI liên quan (`RoleCopilotKnowledgeTest`, `HoldoutRemediationRegressionTest`, `SearchKnowledgeToolAndAccessControlTest`, `AssistantStructuredContractTest`, `KnowledgeManifestAndSyncTest`).
- **Kiểm chứng nghiệp vụ BE (bắt buộc):**
  - Toàn bộ 16 mục SOP Admin (VI & EN) khi trả lời nội dung thật (gồm `"đóng hồ sơ"`, `"chấp thuận hoàn"`, `"credited"`) **không** bị guardrail ghi đè thành `MANUAL_REVIEW_REQUIRED`; các ca yêu cầu ra quyết định tranh chấp/gian lận thật vẫn bị chặn an toàn như cũ.
  - 4 câu hỏi mẫu (`Respond to reviews`, `Review settlements and request payouts`, `Đánh giá rủi ro và kiểm duyệt`, `Assess risk and moderate content`) không còn kéo theo các nguồn lệch chủ đề.
  - Chạy kiểm chứng `scripts/ai/eval_rag_harness.py` (và test python `scripts/tests/test_eval_rag_harness.py`) đảm bảo không tụt Recall cho các câu hỏi ghép nhiều chủ đề.
  - **Ngôn ngữ linh hoạt (BE-3):** App đặt `EN` nhưng gửi câu hỏi tiếng Việt (cả có dấu lẫn không dấu như `"cho toi hoi chinh sach hoan tien"`) → toàn bộ câu trả lời (kể cả fast-path, guardrail, phụ lục) trả tiếng Việt + dẫn nguồn VI (không hiện cảnh báo `LOCALE_FALLBACK_AVAILABLE` giả); chuyển ngôn ngữ App giữa chừng trong cùng hội thoại Customer vẫn chat tiếp bình thường (không gặp `AI_CONVERSATION_LOCALE_MISMATCH`); câu mơ hồ (`"OK"`, `"#ORD-..."`) fallback đúng về ngôn ngữ App; câu bằng ngôn ngữ thứ 3 (Hàn/Nhật/Pháp...) lịch sự thông báo chỉ hỗ trợ `VI`/`EN` và trả lời bằng ngôn ngữ App.
  - **CLIProxy Fallback & Reasoning (BE-4):** Chạy `ProxyConfigurationBindingTest`, `ProxyReasoningRoutingTest`, `CliProxyLlmClientTest`, `FailoverLlmClientTest` xác nhận primary và fallback nhận `reasoning_effort` độc lập (kể cả trường hợp để rỗng/omit không gửi field `reasoning_effort` trong JSON) và failover sang model `gemini-*` mới không dùng `gpt-oss-120b-medium`.
- **Web Frontend:** Chạy unit test (`CopilotKnowledgeSources.test.ts`, `assistantCardSummary.test.ts`), kiểm tra typecheck/build (`npm run build` hoặc lệnh test/lint của `frontend`), và xác nhận Admin Copilot không còn hiển thị tag tên tool nội bộ (`search_knowledge`, `admin_*`).
- **Mobile (Customer & Vendor):** Chạy `flutter analyze` và `flutter test` cho `mobile/` và `vendor_mobile/`.
- **Kiểm tra trực quan:** Verify tin nhắn có 1 nguồn, 2–5 nguồn (gồm cả SOP + Policy), và trường hợp gọi tool nhiều lần đảm bảo không tràn UI và click mở đúng section/tài liệu.

---

## 7. Kiến trúc Refactor chuẩn Production (Giai đoạn 2 — PR riêng sau khi Giai đoạn 1 ổn định)

> **Nguyên tắc thực hiện:** Không "đập đi xây lại" trong cùng đợt với Giai đoạn 1. Mục tiêu của Giai đoạn 2 là tách dần nợ kỹ thuật theo mô hình **Strangler Fig** trong một PR riêng sau khi các sửa chữa P0/UX của Giai đoạn 1 đã chạy ổn định.

### 7.1. Hiện trạng nợ kỹ thuật
- `RoleCopilotUseCase.java` (**3.502 dòng**, **73** `Pattern` regex) và `ChatUseCase.java` (**2.415 dòng**, **47** `Pattern` regex) đang là **"God Class"** ôm đồng thời 6 trách nhiệm:
  1. Quản lý phiên hội thoại & trích ngữ cảnh lượt trước (`priorState`).
  2. Phân loại ý định (intent routing) bằng hàng chục chuỗi regex đan xen nhau.
  3. Xử lý nghiệp vụ deterministic (chính sách, rule hoàn tiền, thống kê).
  4. Điều phối vòng lặp gọi tool LLM (`LlmClientPort`) & nén context.
  5. Truy hồi & gom nguồn RAG (`collectKnowledgeSources`, `knowledgeCitation`).
  6. Kiểm duyệt hậu xử lý (`enforceAdminDecisionGuardrail`, `protectPolicyClaims`, `enrichGroundedCitations`).
- **Rủi ro thực tế:** Khi các regex ở tầng định tuyến và tầng guardrail chồng lấn nhau, một sửa đổi nhỏ dễ gây false-positive phá vỡ luồng khác (như lỗi P0 `dong ho so` → `MANUAL_REVIEW_REQUIRED`), khó unit test cô lập và tốn công bảo trì khi thêm nghiệp vụ mới.

### 7.2. Kiến trúc mục tiêu chuẩn Production (Orchestrator mỏng ~250–350 dòng + 4 tầng độc lập)

```text
Request
  │
  ▼
[Tầng 1: Turn Pre-processor]
  ├─ MessageLanguageResolver       (nhận diện VI/EN dùng chung toàn module AI — tạo sẵn từ Giai đoạn 1)
  ├─ EntityReferenceExtractor      (tách #ORD/#SUB/#DISP, attachment, scope)
  └─ ConversationStateReader       (đọc lịch sử & carried-over state)
  │
  ▼
[Tầng 2: Domain Handler Registry (Strategy / Chain)]
  ├─ Copilot: SopKnowledgeHandler | DisputeRiskHandler | RevenueAnalyticsHandler | ReviewListingHandler | FallbackToolLoopHandler
  ├─ Customer: DiscoveryItineraryHandler | BookingHoldHandler | WeatherSafetyHandler | CustomerPolicySupportHandler | FallbackToolLoopHandler
  └─ Mỗi handler trả về TurnResult(message, artifacts, toolsUsed, routeKind)
       với RouteKind tường minh: PURE_SOP_LOOKUP | CASE_DECISION | LIVE_ANALYTICS | BOOKING_FLOW | LLM_TOOL_LOOP
  │
  ▼
[Tầng 3: Shared Services]
  ├─ KnowledgeCitationService      (gộp normalize + relative score cutoff + dedup + re-sort theo role + merge cap dùng chung)
  └─ LlmToolLoopExecutor           (vòng lặp gọi tool + AiExecutionBudget + compaction)
  │
  ▼
[Tầng 4: Scoped Post-Response Guardrail Chain]
  ├─ AdminDecisionGuardrail        (bỏ qua khi routeKind == PURE_SOP_LOOKUP, trừ khi prompt có decision demand rõ)
  ├─ CustomerPolicyClaimGuardrail  (chỉ bảo vệ các lượt có policy/weather/nearby claims)
  └─ GroundedCitationEnricher      (gắn phụ lục review/consent/USD/promo)
```

### 7.3. Lộ trình Strangler Fig an toàn (2 bước)
1. **Bước 2a — Tách lớp bảo vệ & tri thức dùng chung:**
   - Tách **Tầng Guardrail** (`AdminDecisionGuardrail`, `CustomerPolicyClaimGuardrail`, `GroundedCitationEnricher`) gắn với `RouteKind`, và tách **`KnowledgeCitationService`** ra thành các bean độc lập có unit test riêng → loại bỏ ngay nguy cơ va chạm regex chéo giữa các domain.
2. **Bước 2b — Tách lần lượt từng Domain Handler:**
   - Di chuyển dần logic từ `RoleCopilotUseCase` và `ChatUseCase` sang từng handler (`DisputeRiskHandler`, `ReviewListingHandler`, `SopKnowledgeHandler`, `DiscoveryItineraryHandler`...), thu gọn 2 UseCase gốc xuống còn Orchestrator mỏng (~250–350 dòng).
   - **Giữ nguyên public API/signature** của `RoleCopilotUseCase` và `ChatUseCase` trong suốt quá trình tách để toàn bộ bộ regression test hiện có đóng vai trò lưới an toàn 100% sau mỗi bước.

### 7.4. Kết quả triển khai Giai đoạn 2 (nhánh `refactor/ai-phase2-strangler`)

- **Trạng thái:** Đã hoàn tất Giai đoạn 2 theo mô hình Strangler Fig, giữ nguyên 100% chữ ký constructor public của `RoleCopilotUseCase` và `ChatUseCase`, bảo toàn các phương thức/field đang được kiểm thử qua `ReflectionTestUtils` (`enforceAdminDecisionGuardrail`, `collectKnowledgeSources`, `maybeRouteSlotWeatherCall`, `formatComparisonFallbackSummary`).
- **Giảm tải Orchestrator (đo bằng `wc -l` so với `main`):**
  - `RoleCopilotUseCase.java`: **3.550 → 802 dòng** (giảm **2.748 dòng**, ~77,4%).
  - `ChatUseCase.java`: **2.420 → 776 dòng** (giảm **1.644 dòng**, ~67,9%).
- **15 lớp production mới được tách (trong `modules/ai/application/usecases/`):**
  - *Đợt 2a (Guardrail, Attachment & Citation dùng chung):*
    - `CopilotRouteKind` (enum định danh tuyến xử lý cho Admin Decision Guardrail)
    - `AdminDecisionGuardrail` (hậu kiểm quyết định tài chính/tranh chấp cho Admin Copilot)
    - `CopilotAttachmentDescriber` (mô tả ngữ cảnh đính kèm Vendor/Admin)
    - `KnowledgeCitationService` (gộp chuẩn hóa truy vấn, cutoff tương đối, khử trùng lặp, tái xếp hạng & gộp trích dẫn cho cả Customer và Role Copilot)
    - `CustomerResponseGuardrail` (hậu kiểm chống hallucination về thời tiết, hoàn tiền, chính sách cho Customer)
    - `GroundedCitationEnricher` (gắn phụ lục đánh giá, đồng ý cá nhân hóa, USD/khuyến mãi cho Customer)
  - *Đợt 2b (Routing, State, Tool Loop & Fast-Path Handlers):*
    - `CopilotOperationalRuleHandler` (quy tắc vận hành & xử lý từ chối/chẩn đoán nhanh cho Vendor/Admin)
    - `CustomerConversationStateManager` (đọc/ghi/kế thừa state hội thoại, tiêu chí tìm kiếm & routing slot weather/nearby)
    - `CustomerCardFallbackFormatter` (tạo tóm tắt an toàn từ artifacts khi fallback)
    - `CustomerOrderSupportHandler` (tra cứu đơn hàng khách, cửa sổ check-in ghép đoàn, danh sách đơn & trích dẫn kèm theo)
    - `CopilotEntityAndToolResolver` (chọn tool, nhận diện thực thể/đánh giá/dịch vụ/vendor cho Copilot)
    - `CopilotToolInvocationHelper` (thực thi tool raw/artifact, fault injector & gắn SOP liên quan)
    - `CopilotTurnExecutionEngine` (khôi phục `priorState`, chuỗi compound request, vòng lặp LLM tool, đối chiếu doanh thu & sinh văn bản grounded)
    - `CopilotSingleToolDispatcher` (resolve tham số đơn tool, hỏi làm rõ thiếu ID/kỳ báo cáo, gọi tool & format phản hồi deterministic)
    - `CustomerPolicyFastPathHandler` (tiền kiểm privacy/CCCD/DPO, giới hạn phạm vi tài liệu nội bộ/tài chính, policy reply, weather/QR/idempotency/shared check-in fast-paths)
- **14 bộ Unit Test mới tương ứng (`src/test/.../modules/ai/application/usecases/`):**
  - `AdminDecisionGuardrailTest`, `CopilotAttachmentDescriberTest`, `KnowledgeCitationServiceTest`, `CustomerResponseGuardrailTest`, `GroundedCitationEnricherTest`, `CopilotOperationalRuleHandlerTest`, `CustomerConversationStateManagerTest`, `CustomerCardFallbackFormatterTest`, `CustomerOrderSupportHandlerTest`, `CopilotEntityAndToolResolverTest`, `CopilotToolInvocationHelperTest`, `CopilotTurnExecutionEngineTest`, `CopilotSingleToolDispatcherTest`, `CustomerPolicyFastPathHandlerTest`.
