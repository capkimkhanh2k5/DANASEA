# Phần 1: Phân tích lỗi Vendor Copilot (5 ca)

## 1. Kết luận tổng quan

- **Tầng dữ liệu & truy xuất RAG KHÔNG bị lỗi:** Khi chạy kiểm chứng 5 câu hỏi gốc trực tiếp qua thuật toán chấm điểm truy xuất RAG ([KnowledgeTextNormalizer.java](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/knowledge/KnowledgeTextNormalizer.java#L281-L330) / [eval_rag_harness.py](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/scripts/ai/eval_rag_harness.py)), **cả 5/5 câu đều trả đúng TOP-1** mục SOP mong chờ (`score` từ `5.0` đến `17.5`).
- **100% lỗi nằm ở tầng phân loại ý định & định tuyến (Intent Classification / Routing)** trong [RoleCopilotUseCase.java](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java):
  1. **Nguyên nhân chung cho cả 5 ca:** Bộ nhận diện câu hỏi tra cứu SOP (`isGeneralSopLookup`) chỉ chấp nhận danh sách từ khóa cứng quá hẹp (`SOP_PROCEDURAL_QUERY`), bỏ sót các cách hỏi phổ biến như `"What does DANASEA recommend for ..."`.
  2. **Hệ quả dây chuyền:** Vì `sopLookupQuery = false`, hệ thống đẩy câu hỏi vào `selectTool(...)` với các regex từ khóa quá rộng (`listing`, `reviews?`), dẫn đến **gọi nhầm tool nghiệp vụ** (Ca 1, 2, 4, 5) hoặc **rơi vào nhánh LLM trả lời tự do không có RAG và không có tool-calling** (Ca 3).

---

## 2. Kết quả chạy kiểm chứng thực tế (Tái hiện 100%)

### A. Kiểm chứng trực tiếp trên lớp `RoleCopilotUseCase` đã biên dịch (Java)
Chạy cả 5 câu hỏi gốc (cùng 6 câu đối chứng) qua `RoleCopilotUseCase.processMessage(..., actorRole="VENDOR", language=EN)` với `ai.knowledge.vendorEnabled=true`:

| Ca | Câu hỏi thử nghiệm | `toolsUsed` thực tế | `artifacts` | `llmCalled` / Có SOP trong prompt? | Kết quả tái hiện |
| --- | --- | --- | --- | --- | --- |
| **1** | `What does DANASEA recommend for “Prepare a listing”?` | `[vendor_optimize_listing, search_knowledge]` | `VENDOR_LISTING_DRAFT_CARD`, `KNOWLEDGE_SOURCES` | `false` | Trả đúng `Listing quality score: 20/100...` (truyền nguyên câu hỏi làm `title` và `description`!) |
| **2** | `What does DANASEA recommend for “Use Listing Optimizer”?` | `[vendor_optimize_listing, search_knowledge]` | `VENDOR_LISTING_DRAFT_CARD`, `KNOWLEDGE_SOURCES` | `false` | Giống hệt Ca 1: `Listing quality score: 20/100...` |
| **3** | `What does DANASEA recommend for “Stop a departure, handle an interruption or request urgent assistance”?` | `[]` | `[]` | `true` / **KHÔNG có SOP (`facts=null`)** | Gọi `generateText` không RAG, không tool → LLM tự bịa *"24/7 Vendor Emergency Hotline"* và *"Operations tab"* |
| **4** | `What does DANASEA recommend for “Respond to reviews”?` | `[vendor_review_coaching]` | `VENDOR_REVIEW_COACHING_CARD` | `false` | Trả báo cáo phân tích 4 trụ cột đánh giá từ DB, không tra SOP |
| **5** | `What does DANASEA recommend for “Review settlements and request payouts”?` | `[vendor_review_coaching]` | `VENDOR_REVIEW_COACHING_CARD` | `false` | Gọi nhầm `vendor_review_coaching` giống Ca 4, không tra SOP |
| *Đối chứng* | `What is the DANASEA procedure for “Prepare a listing”?` | `[search_knowledge]` | `KNOWLEDGE_SOURCES` | `true` / **CÓ SOP (`true`)** | Chỉ cần đổi `recommend` → `procedure`, hệ thống đi đúng luồng RAG SOP |
| *Đối chứng* | `What is the DANASEA procedure for “Review settlements and request payouts”?` | `[search_knowledge]` | `KNOWLEDGE_SOURCES` | `true` / **CÓ SOP (`true`)** | Đi đúng luồng RAG SOP |

### B. Kiểm chứng bộ chấm điểm truy xuất RAG (`KnowledgeTextNormalizer` trên `DataRAG/manifest.json`)
| Ca | Token truy xuất | Kết quả TOP-1 (EN) | Điểm | Khớp mong chờ? |
| --- | --- | --- | --- | --- |
| **1** | `recommend`, `prepare`, `listing` | `vendor-onboarding-listings#prepare-listing` | `5.0` | Đúng TOP-1 (duy nhất) |
| **2** | `recommend`, `listing`, `optimizer` | `vendor-onboarding-listings#listing-optimizer` | `5.0` | Đúng TOP-1 (duy nhất) |
| **3** | `recommend`, `stop`, `departure`, `handle`, `interruption`, `request`, `urgent`, `assistance` | `vendor-departures-incidents#stop-departure-emergency` | `17.5` | Đúng TOP-1 (vượt xa #2 là `3.5`) |
| **4** | `recommend`, `respond`, `reviews` | `vendor-reviews-settlement#respond-reviews` | `6.5` | Đúng TOP-1 |
| **5** | `recommend`, `review`, `settlements`, `request`, `payouts` | `vendor-reviews-settlement#settlements-payouts` | `11.5` | Đúng TOP-1 (vượt xa #2 là `5.0`) |

*(Đồng thời `RoleCopilotKnowledgeTest` hiện tại vẫn pass vì các test cũ đều dùng từ `"Quy trình"` vốn khớp sẵn `SOP_PROCEDURAL_QUERY`.)*

---

## 3. Phân tích chi tiết nguyên nhân gốc cho từng trường hợp

### Nguyên nhân gốc chung (Tác động cả 5 ca): Cổng `isGeneralSopLookup` bỏ sót ý định hỏi khuyến nghị/hướng dẫn
Tại [RoleCopilotUseCase.java#L200-L203](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L200-L203) và [RoleCopilotUseCase.java#L3161-L3187](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L3161-L3187):
```java
private static final Pattern SOP_PROCEDURAL_QUERY = Pattern.compile(
        "\\b(?:quy trinh|sop|cam nang|tai lieu|tieu chuan|cac buoc|thu tuc|vo hieu hoa tri thuc|quyen rieng tu|"
                + "policy|procedure|handbook|steps?|guideline|documentation)\\b"
                + "|\\bhuong dan\\b(?!\\s*vien\\b)");
```
- `isGeneralSopLookup(...)` trả về `false` ngay khi không khớp `SOP_PROCEDURAL_QUERY`.
- Mẫu câu `"What does DANASEA recommend for ..."` (cũng như các cách hỏi tự nhiên `"recommend"`, `"advise"`, `"guidance"`, `"guide"`, `"best practice"`, `"how should I"`, `"how do I"`, `"khuyến nghị"`, `"đề xuất"`, `"cách xử lý"`, `"nên làm gì"`) hoàn toàn không có trong regex này → `sopLookupQuery = false` cho cả 5 ca, khiến dòng [728-730](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L728-L730) đi thẳng vào `selectTool(...)`.

---

### Ca 1 & Ca 2: “Prepare a listing” và “Use Listing Optimizer”
- **Tài liệu chuẩn lẽ ra phải dùng:** [onboarding-and-listings.en.md](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/resources/rag/knowledge/vendor/onboarding-and-listings.en.md#L9-L19).
- **Chuỗi lỗi trong mã:**
  1. Do `sopLookupQuery = false`, `selectTool(...)` ([L1654](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L1654)) khớp từ đơn `listing` trong `VENDOR_LISTING` ([L139](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L139)) và chọn tool `vendor_optimize_listing`.
  2. Vì không có `serviceId` đính kèm và cũng không khớp tên dịch vụ nào trong DB, nhánh [L995-L998](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L995-L998) chỉ kiểm tra `normalized.length() > 20` rồi **lấy nguyên câu hỏi của người dùng gán làm `title` và `description` của bài đăng nháp**:
     ```java
     if (normalized.length() > 20) {
         args.put("title", strippedMessage);
         args.put("description", strippedMessage);
     }
     ```
     Log tái hiện thực tế xác nhận:
     `args={"title":"What does DANASEA recommend for “Prepare a listing”?","description":"What does DANASEA recommend for “Prepare a listing”?"}`
  3. [VendorListingOptimizerUseCase.java#L98-L181](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/VendorListingOptimizerUseCase.java#L98-L181) đem chính chuỗi câu hỏi 52–56 ký tự này đi chấm điểm bài đăng tour: chỉ đạt 1 tiêu chí độ dài (`rawTitle.length() >= 15 && rawDesc.length() >= 50` → `+20`), thiếu 4 tiêu chí còn lại (`MISSING_MEETING_POINT`, `MISSING_SAFETY_EQUIPMENT`, `MISSING_AGE_CONSTRAINTS`, `MISSING_DURATION`) → trả đúng **20/100 điểm** + tiêu đề gợi ý mặc định `"Da Nang Marine Adventure Experience – Meeting Point & Safety Gear"`.
  4. Cuối cùng, `attachRelevantSopIfNeeded` ([L1121](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L1121), [L2724-L2727](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L2724-L2727)) gọi `search_knowledge` bằng query cứng `"prepare a listing use listing optimizer insurance age safety documents"` chỉ để **nối thêm dòng chân trang** `"Verified SOP reference: Prepare a listing, Use Listing Optimizer."` và card nguồn (`Policy · Booking for a group and accepting a waiver` lọt vào do query cứng có từ `safety`), chứ **không hề dùng nội dung SOP để trả lời**.

---

### Ca 3: “Stop a departure, handle an interruption or request urgent assistance”
- **Tài liệu chuẩn lẽ ra phải dùng:** [departure-and-incidents.en.md](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/resources/rag/knowledge/vendor/departure-and-incidents.en.md#L15-L21).
- **Chuỗi lỗi trong mã:**
  1. `sopLookupQuery = false` (không khớp `SOP_PROCEDURAL_QUERY`) và `selectTool(...)` trả về `null` (không khớp tool nghiệp vụ nào của Vendor).
  2. Đi vào nhánh `if (tool == null)` tại [L827-L844](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L827-L844):
     - Nhánh `else if (facts == null && sopLookupQuery)` bị bỏ qua.
     - Nhánh `else` gọi `attachRelevantSopIfNeeded(intentNormalized, false, null, ...)` → `resolveSopQueryForTurn` ([L2719-L2745](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L2719-L2745)) **không có bất kỳ điều kiện nào cho tình huống dừng ca / gián đoạn / hỗ trợ khẩn cấp** → trả `null`.
  3. Do `facts == null`, hệ thống gọi `generateText(false, true, context, today, null, routeHolder)` ([L843](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L843), [L2080-L2116](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L2080-L2116)).
  4. Hàm `generateText` gọi `llmClient.generateText(...)` **không bật tool-calling** (nên LLM không thể tự gọi `search_knowledge`) và **không có đoạn trích SOP nào trong prompt**.
  5. Hệ quả: LLM tự bịa (hallucinate) hoàn toàn thông tin không tồn tại trong tài liệu DANASEA như *"DANASEA 24/7 Vendor Emergency Hotline"* và *"Operations tab"*, bỏ sót toàn bộ 5 bước quy trình an toàn, ghi nhận nguyên nhân/nguồn dự báo, thông báo tách từng booking để bảo vệ thông tin khách, xử lý phần dịch vụ đã cung cấp khi gián đoạn và bàn giao sau sự cố.

---

### Ca 4: “Respond to reviews”
- **Tài liệu chuẩn lẽ ra phải dùng:** [reviews-and-settlement.en.md](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/resources/rag/knowledge/vendor/reviews-and-settlement.en.md#L3-L7).
- **Chuỗi lỗi trong mã:**
  1. `sopLookupQuery = false`.
  2. Trong `selectTool(...)` ([L1634-L1639](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L1634-L1639)), `VENDOR_REVIEW` ([L100](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L100)) bắt mọi câu có từ `reviews?` → khớp `"reviews"` và chọn `vendor_review_coaching`.
  3. Hệ thống chạy phân tích thống kê 57 đánh giá thực tế trong DB của vendor (4 trụ cột + lộ trình huy hiệu `TOP_RATED` + `+2% Safety Rebate`) qua [CopilotReportAnswer.java#L552-L580](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/CopilotReportAnswer.java#L552-L580), thay vì trả lời hướng dẫn SOP cách phản hồi đánh giá.
  4. Thêm vào đó, `resolveSopQueryForTurn` ([L2729](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L2729)) chỉ gắn SOP cho `vendor_review_reply_draft`, không gắn cho `vendor_review_coaching` nên kết quả cũng không hiển thị nguồn SOP.

---

### Ca 5: “Review settlements and request payouts”
- **Tài liệu chuẩn lẽ ra phải dùng:** [reviews-and-settlement.en.md](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/resources/rag/knowledge/vendor/reviews-and-settlement.en.md#L13-L17).
- **Chuỗi lỗi trong mã (Lỗi đụng độ từ loại nghiêm trọng):**
  1. `sopLookupQuery = false`.
  2. Trong `resolveOperationalRuleReply(...)`, `VENDOR_PAYOUT_REFUND_QUERY` ([L246](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L246)) chỉ khớp `payout` số ít (không khớp `payouts` số nhiều) và đòi kèm điều kiện `VENDOR_REFUND_RECEIVED` → bị bỏ qua.
  3. Sang `selectTool(...)` ([L1634](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L1634)), **động từ tiếng Anh `"Review"`** trong `"Review settlements..."` (nghĩa là *kiểm tra/rà soát kỳ quyết toán*) bị khớp nhầm vào regex `VENDOR_REVIEW = CopilotRequest.words("reviews?|...")` vốn dành cho **danh từ "đánh giá của khách hàng"**!
  4. Vì vậy câu hỏi về quyết toán và yêu cầu chi trả bị định tuyến nhầm sang `vendor_review_coaching` và trả về y hệt thẻ phân tích 57 đánh giá 4 trụ cột của Ca 4.

---

## 4. Phát hiện mở rộng (Cùng nguyên nhân)

Khi chạy kiểm chứng nốt 4 mục SOP Vendor còn lại theo cùng mẫu `"What does DANASEA recommend for “<tiêu đề mục>”?"`:
- **3/4 mục còn lại cũng bị lỗi y hệt Ca 3** (`toolsUsed=[]`, `hasSopFactsInPrompt=false`, LLM trả lời tự do không có RAG):
  - `"Complete your partner profile"`
  - `"Before opening or changing a departure"`
  - `"Respond to a dispute"`
- Chỉ duy nhất `"Check-in and no-shows"` vượt qua nhờ ăn may khớp nhánh `CHECKIN_CONFLICT` trong `resolveSopQueryForTurn` ([L2739](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L2739)).
- Tổng cộng **8/9 mục SOP Vendor** bị lỗi khi người dùng hỏi theo cách tự nhiên `"What does DANASEA recommend for ..."` (và tương tự với tiếng Việt như `"DANASEA khuyến nghị gì cho ..."`).

---

## 5. Đề xuất hướng khắc phục

Nếu bạn muốn triển khai sửa lỗi, các điểm cần điều chỉnh tập trung tại [RoleCopilotUseCase.java](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java):

1. **Mở rộng nhận diện câu hỏi tra cứu SOP trong `isGeneralSopLookup` / `SOP_PROCEDURAL_QUERY`:**
   - Bổ sung các mẫu hỏi khuyến nghị/hướng dẫn chuẩn cả EN & VI (ví dụ: `what does danasea recommend|recommend(?:s|ation)?|advise|guidance|guide|best practices?|how (?:should|do) (?:i|we|vendors?)|how to|khuyen nghi|de xuat|nen lam gi|cach xu ly|quy tac`), đồng thời giữ guard loại trừ khi câu hỏi thực sự hỏi số liệu/thao tác trên dữ liệu sống của shop (có khoảng thời gian, mã đơn/dịch vụ, hoặc yêu cầu chấm điểm/phân tích dữ liệu cụ thể).
2. **Sửa đụng độ từ loại ở `VENDOR_REVIEW` (Ca 5):**
   - Không để động từ `"review <settlements|payouts|orders|...>"` khớp thành `vendor_review_coaching` (ví dụ: loại trừ khi đi kèm đối tượng tài chính/vận hành như `settlements?|payouts?|disputes?|listings?|documents?|schedule`, hoặc chỉ kích hoạt coaching khi nhắc rõ đánh giá khách hàng / điểm số / sao / phân tích review).
3. **Siết điều kiện fallback `vendor_optimize_listing` (Ca 1 & 2):**
   - Không tự động lấy nguyên chuỗi câu hỏi dài > 20 ký tự gán vào `title` và `description` khi câu mang dạng câu hỏi (`?`, `what does`, `how to`, `recommend`...) và không có bản nháp bài đăng thực sự hay `serviceId` đính kèm.
4. **Cải thiện nhánh `tool == null` khi `isKnowledgeEnabled` đang bật (Ca 3 & 3 mục SOP mở rộng):**
   - Thay vì gọi `generateText(..., facts = null)` không có RAG và không có tool, nên thử `lookupKnowledgeFacts(strippedMessage, ...)` trước (nếu có hit vượt ngưỡng thì truyền vào `generateText` kèm dẫn nguồn `KNOWLEDGE_SOURCES`) hoặc cho đi qua `executeCopilotToolLoop` có cấp tool `search_knowledge`. Bổ sung thêm các mẫu SOP bị thiếu (`stop departure / interruption / urgent assistance`, `settlements / payouts`, `partner profile`, `respond to dispute`) vào `resolveSopQueryForTurn`.
5. **Bổ sung bộ kiểm thử hồi quy (Regression Tests)** trong [RoleCopilotKnowledgeTest.java](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/test/java/com/danasea/backend/modules/ai/RoleCopilotKnowledgeTest.java) phủ toàn bộ 9 mục SOP Vendor (cả mẫu `"What does DANASEA recommend for ..."` và câu hỏi thực tế không chứa từ `"procedure"`), kèm cặp kiểm thử đối nghịch để đảm bảo không ảnh hưởng các luồng `vendor_optimize_listing` và `vendor_review_coaching` khi vendor thực sự muốn tối ưu bài đăng hoặc xem báo cáo đánh giá.

---

# Phần 2: Phân tích lỗi Admin Copilot (4 ca tiếp theo)

## 1. Kết luận tổng quan (Phần tiếp theo — Admin Copilot)

- **Tầng dữ liệu & truy xuất RAG vẫn ĐÚNG 4/4 (kể cả khi `Accept-Language=vi` nhưng hỏi bằng tiếng Anh):**
  - Chạy qua [KnowledgeTextNormalizer.java](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/knowledge/KnowledgeTextNormalizer.java#L281-L330) và cơ chế fallback locale của [PostgresKnowledgeRetrievalAdapter.java](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/knowledge/PostgresKnowledgeRetrievalAdapter.java#L65-L87), **cả 4/4 ca đều trả đúng TOP-1** section kỳ vọng (`score` từ `7.5` đến `21.0`).
- **3 nguyên nhân gốc tại tầng định tuyến trong [RoleCopilotUseCase.java](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java):**
  1. **Cổng `SOP_PROCEDURAL_QUERY` bỏ sót `recommend` (Ca 1, 2, 3):** Tương tự luồng Vendor, khiến `sopLookupQuery = false` và đẩy câu hỏi sang `selectTool(...)`.
  2. **Lỗi chặn cứng MỚI tại `isGeneralSopLookup` dòng [L3185](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L3185) (`!isContentModerationQuery(...)`) (Ca 2 & Ca 4):** Mọi câu chứa từ `kiem duyet` hoặc `moderate`/`moderation` đều bị **cấm tuyệt đối** vào nhánh tra cứu SOP — kể cả khi đã có từ `"hướng dẫn"` (Ca 4) hay `"procedure"` — rồi bị `extractQuotedText` bóc luôn tiêu đề SOP trong dấu ngoặc kép `“...”` đưa đi kiểm duyệt như nội dung bài đăng!
  3. **Regex chọn tool Admin quá rộng (Ca 1 & Ca 3):** Từ đơn `weather` trong `ADMIN_CANCELLATION` và `refunds` trong `ADMIN_REVENUE` bắt nhầm câu hỏi SOP thành truy vấn thống kê hủy đơn / doanh thu 30 ngày.

---

## 2. Kết quả chạy kiểm chứng thực tế (Tái hiện 100%)

### A. Kiểm chứng trực tiếp trên lớp `RoleCopilotUseCase` đã biên dịch (`actorRole="ADMIN"`)

| Ca | Câu hỏi thử nghiệm | `lang` | `toolsUsed` thực tế | `artifacts` | `llmCalled` / Có SOP? | Kết quả tái hiện |
| --- | --- | --- | --- | --- | --- | --- |
| **1** | `What does DANASEA recommend for “Handle weather alerts”?` | `VI` / `EN` | `[admin_booking_cancellation_breakdown]` | `ADMIN_CANCELLATION_BREAKDOWN_CARD` | `false` | Khớp 100%: `Kỳ 21/11/2026 – 20/12/2026 có 0/0 đơn hủy...` |
| **2** | `What does DANASEA recommend for “Assess risk and moderate content”?` | `VI` / `EN` | `[admin_text_assessment]` | `COPILOT_CONTENT_ASSESSMENT_CARD` | `false` | Khớp 100%: `args={"persist":false,"text":"Assess risk and moderate content"}` → `Đã hoàn tất kiểm tra nhanh nội dung...` |
| **3** | `What does DANASEA recommend for “Check refunds and reconcile transactions”?` | `VI` / `EN` | `[admin_revenue_timeseries, search_knowledge]` | `ADMIN_REVENUE_CHART_CARD`, `KNOWLEDGE_SOURCES` | `false` | Khớp 100%: `Số liệu toàn sàn kỳ ... GMV 0 ₫...` + footer `Đối chiếu SOP đã duyệt: Báo cáo và quyết toán...` |
| **4** | `DANASEA hướng dẫn gì về việc “Đánh giá rủi ro và kiểm duyệt”?` | `VI` | `[admin_text_assessment]` | `COPILOT_CONTENT_ASSESSMENT_CARD` | `false` | Khớp 100%: `args={"persist":false,"text":"Đánh giá rủi ro và kiểm duyệt"}` → `Đã hoàn tất kiểm tra nhanh nội dung...` |
| *Đối chứng* | `What is the DANASEA procedure for “Assess risk and moderate content”?` | `EN` | `[admin_text_assessment]` | `COPILOT_CONTENT_ASSESSMENT_CARD` | `false` | **VẪN LỖI** dù đã dùng từ `"procedure"` — chứng minh dòng L3185 chặn cứng! |

### B. Kiểm chứng tầng truy xuất RAG (`KnowledgeTextNormalizer` + `PostgresKnowledgeRetrievalAdapter`)

| Ca | `requestedLocale` | Trạng thái & `resolvedLocale` | Kết quả TOP-1 | Điểm | Khớp mong chờ? |
| --- | --- | --- | --- | --- | --- |
| **1** | `vi` (hoặc `en`) | `LOCALE_FALLBACK_AVAILABLE` (`en`) / `OK` (`en`) | `admin-weather-vendor-reporting#weather-alerts` | `9.0` | Đúng TOP-1 |
| **2** | `vi` (hoặc `en`) | `LOCALE_FALLBACK_AVAILABLE` (`en`) / `OK` (`en`) | `admin-cases-refunds-risk#risk-moderation` | `10.0` | Đúng TOP-1 (duy nhất) |
| **3** | `vi` (hoặc `en`) | `LOCALE_FALLBACK_AVAILABLE` (`en`) / `OK` (`en`) | `admin-cases-refunds-risk#refund-reconciliation` | `7.5` | Đúng TOP-1 (duy nhất) |
| **4** | `vi` | `OK` (`vi`) | `admin-cases-refunds-risk#risk-moderation` | `21.0` | Đúng TOP-1 |

---

## 3. Phân tích chi tiết nguyên nhân gốc từng trường hợp

### Ca 1: `What does DANASEA recommend for “Handle weather alerts”?`
- **Tài liệu chuẩn lẽ ra phải dùng:** [weather-vendor-and-reporting.en.md#L3-L8](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/resources/rag/knowledge/admin/weather-vendor-and-reporting.en.md#L3-L8).
- **Chuỗi lỗi trong mã:**
  1. `isGeneralSopLookup(...)` ([L3161-L3187](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L3161-L3187)) trả `false` vì `SOP_PROCEDURAL_QUERY` ([L200-L203](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L200-L203)) không có `recommend`.
  2. Vào `selectTool(...)` nhánh Admin ([L1614](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L1614)):
     `CopilotRequest.matches(ADMIN_CANCELLATION, text)` khớp trúng từ đơn **`weather`** trong `ADMIN_CANCELLATION` ([L80](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L80): `huy|ly do|thoi tiet|cancel|cancellations?|weather`) → chọn **`admin_booking_cancellation_breakdown`**.
  3. Vì câu hỏi không có mốc thời gian, [CopilotRequest.java#L421](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/CopilotRequest.java#L421) mặc định lấy 30 ngày gần nhất (`today.minusDays(29) .. today`) và trả báo cáo hủy đơn (`0/0 đơn hủy`).
  4. `resolveSopQueryForTurn` ([L2689-L2717](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L2689-L2717)) cũng không gắn SOP cho `admin_booking_cancellation_breakdown`, nên không hiển thị cả nguồn SOP.

---

### Ca 2 & Ca 4: “Assess risk and moderate content” (EN) và “Đánh giá rủi ro và kiểm duyệt” (VI)
- **Tài liệu chuẩn lẽ ra phải dùng:** [cases-refunds-and-risk.en.md#L21-L23](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/resources/rag/knowledge/admin/cases-refunds-and-risk.en.md#L21-L23) và [cases-refunds-and-risk.md#L21-L23](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/resources/rag/knowledge/admin/cases-refunds-and-risk.md#L21-L23).
- **Chuỗi lỗi trong mã (Lỗi chặn cứng đặc biệt — ảnh hưởng cả câu có từ `"hướng dẫn"` / `"procedure"`):**
  1. Ở **Ca 4**, cụm `"hướng dẫn"` **ĐÃ khớp** `SOP_PROCEDURAL_QUERY`! Tuy nhiên dòng [L3185](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L3185) của `isGeneralSopLookup(...)` có điều kiện loại trừ cứng:
     ```java
     && !isContentModerationQuery(intentNormalized, strippedMessage)
     ```
  2. Regex `CONTENT_MODERATION_KEYWORDS_AND_LINKS` ([L151-L156](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L151-L156)) chứa trực tiếp từ khóa **`kiem duyet`** và **`moderate|moderation`** mà không phân biệt giữa *"hỏi quy trình kiểm duyệt"* với *"yêu cầu kiểm duyệt một văn bản/bài đăng cụ thể"*. Do đó cả Ca 2 (`moderate`) và Ca 4 (`kiem duyet`) đều có `isContentModerationQuery = true` → **bị đá khỏi `isGeneralSopLookup` ngay cả khi có `"hướng dẫn"` hay `"procedure"`!**
  3. Chuyển sang `selectTool(...)` nhánh Admin ([L1594](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L1594)): `if (isContentModerationQuery(text, rawMessage)) return "admin_text_assessment";` đứng ở **ưu tiên thứ 2**, lập tức chọn tool kiểm duyệt văn bản **`admin_text_assessment`**.
  4. Tại [L911-L929](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L911-L929):
     ```java
     String quoted = extractQuotedText(message);
     ...
     args.put("text", quoted != null ? quoted : message);
     ```
     Hàm `extractQuotedText` dùng `QUOTED_SNIPPET` ([L159](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L159)) bóc luôn **chính tiêu đề SOP trong dấu ngoặc kép `“...”`** (`"Assess risk and moderate content"` / `"Đánh giá rủi ro và kiểm duyệt"`) làm văn bản cần kiểm duyệt, truyền vào [AssessTextUseCase.java](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/AssessTextUseCase.java#L39-L60) → không thấy SĐT/link ngoài → `NO_RULE_SIGNAL` → trả `"Đã hoàn tất kiểm tra nhanh nội dung, chưa phát hiện dấu hiệu vi phạm quy tắc tự động..."`.

---

### Ca 3: `What does DANASEA recommend for “Check refunds and reconcile transactions”?`
- **Tài liệu chuẩn lẽ ra phải dùng:** [cases-refunds-and-risk.en.md#L15-L19](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/resources/rag/knowledge/admin/cases-refunds-and-risk.en.md#L15-L19).
- **Chuỗi lỗi trong mã:**
  1. `isGeneralSopLookup(...)` trả `false` do `SOP_PROCEDURAL_QUERY` không có `recommend`.
  2. Vào `selectTool(...)` nhánh Admin ([L1613](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L1613)):
     `CopilotRequest.matches(ADMIN_REVENUE, text)` khớp trúng từ **`refunds`** trong `ADMIN_REVENUE` ([L78-L79](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L78-L79): `...|tien hoan|so tien hoan|refunds|^tien$`) → chọn **`admin_revenue_timeseries`** (thống kê GMV/tiền thu/hoàn tiền/hoa hồng toàn sàn 30 ngày mặc định).
  3. Sau khi chạy tool, `attachRelevantSopIfNeeded` ([L1121](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L1121)) đi vào nhánh `"admin_revenue_timeseries".equals(tool)` của `resolveSopQueryForTurn` ([L2712-L2715](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L2712-L2715)), chạy RAG với **query cứng lệch chủ đề** `"bao cao quyet toan gmv doanh so chi tra payout"` chỉ để ghép dòng chân trang `"Đối chiếu SOP đã duyệt: Báo cáo và quyết toán, Kiểm tra hoàn tiền và đối soát."` và 5 nguồn vào cuối báo cáo GMV — hoàn toàn không trả lời nội dung SOP.

---

## 4. Phát hiện mở rộng trên toàn bộ 8 mục SOP Admin & vấn đề ngôn ngữ

1. **8/8 mục SOP Admin bằng tiếng Anh** với mẫu `"What does DANASEA recommend for “<tiêu đề>”?"` **đều lỗi (0/8 đạt)**:
   - **3/8 bị gọi nhầm tool nghiệp vụ** (chính là Ca 1, Ca 2, Ca 3 ở trên).
   - **5/8 mục còn lại rơi vào `tool == null` → gọi `generateText(..., facts=null)` không RAG, không tool (LLM tự bịa y hệt Vendor Ca 3)**:
     - `"Review vendors and listings"`
     - `"Reporting and settlements"`
     - `"Handle privacy requests and withdraw knowledge articles"`
     - `"Receive and route cases"`
     - `"Assess disputes"`
2. **8/8 mục SOP Admin bằng tiếng Việt** với mẫu `"DANASEA hướng dẫn gì về việc “<tiêu đề>”?"`:
   - **7/8 mục đi ĐÚNG `search_knowledge`** (nhờ có từ `"hướng dẫn"` khớp `SOP_PROCEDURAL_QUERY`).
   - **Duy nhất 1/8 mục bị lỗi chính là Ca 4** (`“Đánh giá rủi ro và kiểm duyệt”`) vì bị dòng [L3185](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L3185) (`!isContentModerationQuery`) chặn cứng.
3. **Lưu ý về ngôn ngữ phản hồi (EN hỏi nhưng VI trả lời ở Ca 1–3):**
   - [AdminAiController.java#L161-L164](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/presentation/controllers/AdminAiController.java#L161-L164) đọc `SupportedLanguage` từ header `Accept-Language` của giao diện (`vi`), không theo ngôn ngữ của câu hỏi. Do đó khi hỏi tiếng Anh trên giao diện tiếng Việt, các nhánh tool fast-path trả hoàn toàn tiếng Việt; và kể cả sau khi định tuyến đúng vào RAG, `generateText` ([L2101](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L2101)) vẫn sẽ yêu cầu LLM trả lời bằng tiếng Việt nếu header là `vi` (trừ khi đổi ngôn ngữ UI sang EN hoặc suy luận ngôn ngữ trả lời theo câu hỏi).

---

## 5. Đề xuất bổ sung cho hướng khắc phục (tiếp nối Phần 1)

1. **Gỡ chặn cứng `!isContentModerationQuery(...)` trong `isGeneralSopLookup` ([L3185](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L3185)) cho câu hỏi SOP thuần (Ca 2 & Ca 4):**
   - Chỉ coi là yêu cầu chạy tool `admin_text_assessment` / `vendor_text_assessment` (và chặn SOP lookup) khi có **tín hiệu nội dung thực sự cần kiểm duyệt**: có số điện thoại/link/email ngoài (`containsContactLiteral`), có đính kèm dịch vụ (`attachmentType == SERVICE`), có yêu cầu tạo/lưu case (`PERSIST_MODERATION`), hoặc câu hỏi mang ý định kiểm tra đoạn văn cụ thể (`"kiểm tra nội dung sau"`, `"có vi phạm không"`, `"can I post..."`) — **KHÔNG** coi việc trích dẫn tên mục SOP trong dấu ngoặc kép (như `“Đánh giá rủi ro và kiểm duyệt”` / `“Assess risk and moderate content”`) là nội dung bài đăng cần kiểm duyệt.
2. **Thu hẹp regex `ADMIN_CANCELLATION` ([L80](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L80)) và `ADMIN_REVENUE` ([L78-L79](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L78-L79)) (Ca 1 & Ca 3):**
   - Khi câu hỏi là tra cứu SOP/khuyến nghị (không có mốc thời gian, không hỏi số liệu/thống kê/tổng hợp kỳ), ưu tiên `isGeneralSopLookup` trước `selectTool`.
   - Ngoài ra, riêng `ADMIN_CANCELLATION` không nên kích hoạt chỉ vì xuất hiện từ đơn `weather` đi kèm `alert(s)` (`"weather alerts"` là quy trình/cảnh báo thời tiết, không phải báo cáo thống kê hủy đơn). Tương tự `ADMIN_REVENUE` không nên kích hoạt chỉ vì `refunds` đi kèm `reconcile transactions` khi không có ý định hỏi số liệu/báo cáo doanh thu.
3. **Bổ sung Regression Tests Admin SOP** trong [RoleCopilotKnowledgeTest.java](file:///Users/capkimkhanh/Documents/DUT4_1/PBL6/backend/src/test/java/com/danasea/backend/modules/ai/RoleCopilotKnowledgeTest.java) phủ toàn bộ **8/8 mục SOP Admin** (cả EN `"What does DANASEA recommend for ..."` và VI `"DANASEA hướng dẫn gì về việc ..."`), kèm ca đối nghịch đảm bảo yêu cầu kiểm duyệt nội dung thật (chứa SĐT/link hoặc dán đoạn mô tả cần check) vẫn gọi đúng `admin_text_assessment` / `vendor_text_assessment`.

