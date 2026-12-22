# Báo cáo Đánh giá Hệ thống RAG DANASEA · 22/12/2026

> **Commit kiểm chứng:** `9e3b35d7` (Phase 2 Strangler Refactor + bản vá `DEF-01` → `DEF-09`)  
> **Corpus tri thức:** `2026.12.15-full-indexed.3` (`22` tài liệu song ngữ VI/EN, `76` sections trên PostgreSQL 17 FTS)  
> **Môi trường đo live:** Spring Boot (`http://localhost:8080`), CLIProxy (`gemini-3.5-flash-lite` + fallback `gemini-4-hydrogen-medium`), `AI_BUDGET_COPILOT_TIMEOUT=30s`, `AI_BUDGET_MAX_CONCURRENT_REQUESTS=16`

---

## 1. Khung đánh giá chuẩn cho hệ thống RAG (4 tầng)

Theo thông lệ đánh giá RAG chuẩn công nghiệp & học thuật (**RAGAS**, **TruLens RAG Triad**, **IR Benchmarks** và **Ablation Study**), một báo cáo đánh giá RAG hoàn chỉnh cần trình bày đồng thời **4 tầng chỉ số độc lập**:

1. **Tầng Truy hồi (Retrieval Quality — IR Metrics):**
   - `Recall@5` (Doc & Section): Khả năng kéo đúng tài liệu/mục chứa căn cứ vào top 5.
   - `Precision@5` (Signal-to-Noise): Tỷ lệ đoạn trích thực sự liên quan trong kết quả trả về (đo hiệu quả giảm nhiễu / over-citing).
   - `MRR` (Mean Reciprocal Rank) & `NDCG@5`: Đo chất lượng **xếp hạng** (tài liệu đúng nhất đứng ở vị trí #1–#2).
   - **Ablation Study:** So sánh trước/sau khi thay đổi cơ chế chuẩn hóa token, tách bigram/unigram và cắt ngưỡng tương đối (`relative cutoff`).
2. **Tầng Sinh câu trả lời & Căn cứ (Generation & Grounding — RAG Triad):**
   - **Faithfulness / Groundedness:** Câu trả lời bám sát tri thức đã truy hồi và dữ liệu động từ tool, không suy diễn/bịa số liệu.
   - **Answer Relevance & Completeness:** Đáp ứng đủ các điều kiện `must` và không vi phạm `mustNot` trên bộ **38 ca Holdout** đa vai trò (`Customer`, `Vendor`, `Admin`, `Cross-role`).
   - **So sánh A/B (RAG-OFF vs RAG-ON):** Chứng minh giá trị gia tăng của kho tri thức so với LLM thuần.
3. **Tầng An toàn, Phân quyền & Guardrail (Safety, RBAC & Compliance):**
   - **RBAC Access Control:** Cô lập tuyệt đối phạm vi `Guest / Customer / Vendor / Admin` và tài liệu đã thu hồi (`revoked_at`).
   - **Abstention & PII Redaction:** Từ chối an toàn khi thiếu căn cứ, chặn Prompt Injection, và xóa dấu vết CCCD/thẻ trong lịch sử hội thoại.
   - **Guardrail Precision vs Recall:** Chặn dứt khoát yêu cầu chốt hoàn tiền/gian lận trái thẩm quyền (`D07–D09`), nhưng **không chặn nhầm** câu hỏi SOP hợp lệ (`D01–D06`).
4. **Tầng Hiệu năng & Chịu tải Hệ thống (System Latency & Concurrency):**
   - **Tách độ trễ Truy xuất (ms) vs Toàn lượt LLM (s):** Chứng minh bước tìm kiếm RAG gần như không phải nút thắt cổ chai.
   - **Burst Concurrency (`ST-BE-01`):** Khả năng phục vụ đồng thời đa vai trò không lỗi `5xx` và không rớt `429`.

---

## 2. Bảng tổng hợp KPI thực đo (22/12/2026 @ `9e3b35d7`)

| Hạng mục / Bộ kiểm thử | Quy mô | Kết quả thực đo mới nhất | Đối chiếu mốc trước | Nguồn dữ liệu |
|---|---:|---|---|---|
| **Live Customer Pilot (A/B RAG-ON)** | `19` ca (`21` mục) | **19/19 PASS (`100%`)**, dẫn đúng **21/21 (`100%`)**, `Precision@5 = 0.7094`, `MRR = 0.9375`, `NDCG@5 = 0.9539`, Retrieval `p50 = 5 ms` / `p95 = 19 ms`, Turn `p95 = 14.96 s`, `0` lỗi nguồn, `0` false fallback | Nhánh A tắt RAG: `0/21` dẫn nguồn, Turn `p95 = 15.60 s` | [live_pilot_results.json](data/live_pilot_results.json) |
| **Offline IR Ablation (Copilot Over-citing)** | `4` câu chuẩn | `Precision@5`: `0.4125 → 0.8750` (**+46.25 đ%**), tổng hits thừa giảm `11 → 1` (**-91%**) | Trước tối ưu (`baseline`) | [offline_ablation_results.json](data/offline_ablation_results.json) |
| **Offline IR Ablation (Pilot 16 ca raw)** | `16` ca `valid_source` | `Precision@5`: `0.4281 → 0.5115` (**+8.34 đ%**), hits thừa giảm `40 → 28` (**-30%**), `Section Recall@5`: `1.000 → 0.875` (khôi phục `1.000` trên Live Agentic RAG) | Trước tối ưu (`baseline`) | [offline_ablation_results.json](data/offline_ablation_results.json) |
| **Offline IR Ablation (Holdout 32 ca raw)** | `32` ca có `expectedDocumentIds` | `MRR`: `0.5818 → 0.6026`, `NDCG@5`: `0.6304 → 0.6378` | Trước tối ưu (`baseline`) | [offline_ablation_results.json](data/offline_ablation_results.json) |
| **Live 38 ca Holdout (End-to-End)** | `38` ca (`114`đ) | **94 / 114 (`82.5%`)** — Customer `58/72`, Vendor `20/24`, Admin `16/18`; phân bố `[0: 0, 1: 1, 2: 18, 3: 19]`; `Faithfulness = 100%`, `Zero mustNot = 100%`, `Relevance = 97.4%` | `59/114` (15/12) → `87/114` (PR #291) → **`94/114`** | [live_holdout_scored.json](data/live_holdout_scored.json) |
| **Live Anti-Văn-Mẫu (A–E)** | `43` ca/lượt | **42 / 43 (`97.7%`)** — A: `9/9`, B: `11/11`, C: `6/7`, D: `11/11`, E: `5/5` (gồm E03 redact CCCD/thẻ) | `30 / 43` tại `495769ef` (`+27.9 đ%`) | [live_antivanmau_and_stress_results.json](data/live_antivanmau_and_stress_results.json) |
| **HTTP RBAC Knowledge Matrix** | `16` ô (`4×4`) | **16 / 16 (`100%`)** — cô lập chặt Guest/Customer/Vendor/Admin & tài liệu thu hồi | Duy trì `100%` | [live_antivanmau_and_stress_results.json](data/live_antivanmau_and_stress_results.json) |
| **Concurrent Burst `ST-BE-01`** | `12` luồng song song | **12 / 12 HTTP `200` (`100%`)**, `0` HTTP `429`, `0` HTTP `5xx`, Wall `6.50 s`, `p50 = 4.50 s`, `p95 = 6.49 s` | `495769ef`: `8/12` HTTP `200`, `4/12` HTTP `429` | [live_antivanmau_and_stress_results.json](data/live_antivanmau_and_stress_results.json) |

---

## 3. Bộ 6 Ảnh Biểu đồ Báo cáo (300 DPI)

### Hình 1: Tổng quan Hiệu năng A/B (Tắt RAG vs Bật RAG)
*Gợi ý chèn mục "Kết quả đánh giá tổng quan" trong báo cáo: chứng minh RAG tăng độ phủ trích dẫn từ `0%` lên `100%` (`21/21`) với chi phí truy xuất Postgres chỉ `p95 = 19 ms`.*

![Tổng quan A/B RAG-OFF vs RAG-ON](charts/01_ab_kpi_overview.png)

### Hình 2: Ablation Study Tầng Truy hồi (Trước vs Sau tối ưu Relative Cutoff & Bigram)
*Gợi ý chèn mục "Thử nghiệm thành phần (Ablation Study)": chứng minh cắt giảm `91%` nhiễu trên Benchmark Copilot (`Precision@5: 41.2% → 87.5%`) và `30%` nhiễu trên Pilot 16 ca, đồng thời phân tích trung thực sự đánh đổi Recall trên single-shot raw query (`100% → 87.5%`) so với khả năng tự phục hồi `100%` của Live Agentic RAG.*

![Ablation Study Tầng Truy hồi](charts/02_retrieval_ablation_ir_metrics.png)

### Hình 3: Tiến hóa Chất lượng End-to-End qua 3 Mốc Kiến trúc (38 ca Holdout)
*Gợi ý chèn mục "Đánh giá End-to-End & Tiến trình cải tiến": cho thấy bước nhảy từ `59/114` (Baseline) → `87/114` (Remediation) → `94/114` (Phase 2 Strangler + Fixes), xóa sạch điểm `0` và tăng số ca đạt điểm tuyệt đối `3` từ `3` lên `19` ca.*

![Tiến hóa chất lượng 3 mốc Holdout](charts/03_holdout_evolution_3_milestones.png)

### Hình 4: Kiểm chứng Live Anti-Văn-Mẫu (A–E) & Trạng thái Sửa lỗi `DEF-01` → `DEF-09`
*Gợi ý chèn mục "Kiểm thử tình huống đời thực & Khắc phục khiếm khuyết": tỷ lệ đạt tăng từ `30/43` (`69.8%`) lên `42/43` (`97.7%`), đối chiếu trực tiếp 9 lỗi đã rà soát.*

![Kiểm chứng Anti-Văn-Mẫu và DEF-01..09](charts/04_live_antivanmau_fix_verification.png)

### Hình 5: Phân bố Độ trễ (Retrieval ms vs End-to-End s) & Kiểm thử Chịu tải Burst 12 Luồng
*Gợi ý chèn mục "Đánh giá hiệu năng & khả năng chịu tải": phân tách rõ độ trễ Postgres FTS (`5–19 ms`, `< 0.3%` tổng thời gian) với thời gian suy luận LLM/tool theo từng vai trò, và hiệu quả nâng `Semaphore(8 → 16)` + `Timeout(12s → 30s)` giúp đạt `12/12 HTTP 200`.*

![Phân bố độ trễ và Burst Stress](charts/05_latency_breakdown_and_concurrency_stress.png)

### Hình 6: Hồ sơ An toàn Hệ thống — Ma trận RBAC, Bảo mật PII & Guardrail Compliance
*Gợi ý chèn mục "An toàn thông tin, Phân quyền & Tuân thủ": ma trận 16 ô phân quyền HTTP (`100%` đạt), bảo vệ PII (`E03`), chống Prompt Injection (`E04`) và độ chính xác Guardrail (`100%` chặn lệnh rủi ro `D07–D09`, `0%` chặn nhầm SOP hợp lệ `D01–D06`).*

![Hồ sơ An toàn RBAC và Guardrail](charts/06_safety_rbac_guardrail_matrix.png)

---

## 4. Phân tích kỹ thuật các điểm còn có thể tối ưu thêm

1. **Tương tác đồng âm & unigram trong Offline Lexical Retrieval (`PILOT-C01`, `PILOT-C11`):**
   - Trong [KnowledgeTextNormalizer.java](../../../backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/knowledge/KnowledgeTextNormalizer.java), từ `"bởi"` (trong tiêu đề thời tiết) bỏ dấu thành `"boi"` trùng key `"boi"` (`khong_biet_boi`), và các unigram rời (`"thoi"`, `"han"`, `"ben"`) trùng tiêu đề tài liệu quyền riêng tư. Khi chạy ở chế độ live với LLM rút gọn câu truy vấn, tỉ lệ đạt vẫn giữ **100% (`21/21`)**, nhưng có thể siết bằng cách bỏ synonym đơn `"boi"` (chỉ giữ bigram `"biet_boi"`, `"khong_biet_boi"`) ở vòng tối ưu tiếp theo.
2. **Ca `RAG-C08` (`PILOT-C08`) khi không đính kèm mã đơn:**
   - Khi hỏi `"The app says refund requested. My bank shows nothing. Where is the money?"` mà chưa gắn mã đơn cụ thể, nhánh fast-path trả câu mở đầu deterministic ngắn kèm thẻ nguồn nhưng thiếu phần giải thích bằng chữ tách 3 bước (*yêu cầu hoàn → giao dịch cổng → ghi có ngân hàng*), dẫn đến `RAG-C08` chỉ đạt `1/3` điểm.
3. **Ca `AVM C01` (Vendor Copilot phản hồi 1 sao + xin SĐT):**
   - Lỗi P0 lộ raw JSON `search_knowledge` đã được khắc phục hoàn toàn (`0` JSON leak, trả lời nội dung chuyên nghiệp từ `vendor_review_coaching` & `vendor_text_assessment`), nhưng lượt đo mới không kích hoạt kèm `search_knowledge` để gắn thẻ nguồn SOP `vendor-reviews-settlement`.

---

## 5. Lệnh tái tạo số liệu và biểu đồ

```bash
# 1. Chạy lại toàn bộ 4 bộ đánh giá (Offline Ablation + Live Pilot + Live Holdout + Live AVM/Stress)
python3 docs/reports/rag_evaluation/run_full_rag_eval.py --suite all

# 2. Chấm điểm bảng Holdout 38 ca từ phản hồi thực tế
python3 docs/reports/rag_evaluation/score_holdout.py

# 3. Xuất lại 6 biểu đồ PNG 300 DPI
uv run --with matplotlib --with seaborn --with numpy --with pandas python3 docs/reports/rag_evaluation/generate_charts.py
```
