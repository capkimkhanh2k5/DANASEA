# Rà soát RAG và A/B cục bộ · 15/12/2026

Hai nhánh A và B chạy qua API thật trên Docker cục bộ, dùng cùng JAR, bản sao của cùng bộ dữ liệu demo và cấu hình CLI Proxy AI. A tắt RAG. B dùng PostgreSQL 17 và corpus `2026.12.15-full-indexed.3`. Mỗi cặp ở lượt cuối gửi A và B đồng thời. Thử nghiệm dùng thay đổi cục bộ dựa trên `178666aa` của [PR #291](https://github.com/capkimkhanh2k5/DANASEA/pull/291).

SHA-256 của JAR đã kiểm thử là `34cd8cea8496ab4ef25e61f64eaf8e7bcf1a4b058556e0f2adfb775b7580d1de`.

## A/B Customer

| Chỉ số | A · tắt RAG | B · bật RAG |
| --- | ---: | ---: |
| Lượt hỏi | 19 | 19 |
| Mục dẫn nguồn đúng trong bộ kiểm tra | 0/21 | 21/21 |
| Độ trễ truy xuất p95 | — | 13 ms trên 22 mẫu |
| Độ trễ toàn lượt p95 | 15.60 s | 13.98 s |
| Lượt xuất hiện thẻ tri thức ở baseline | 0 | — |
| Ca kiểm soát nguồn hoặc phạm vi bị lỗi ở B | — | 0 |

B đạt **19/19** ca tự động. Mỗi lần gọi công cụ lấy tối đa năm kết quả. Điểm theo lượt tính các mục nguồn hợp lệ từ mọi lần gọi của lượt đó, gồm truy xuất theo từ khóa và dẫn trực tiếp đến mục đã duyệt ở nhánh xác định. Kết quả p95 mô tả đúng lần chạy cục bộ này. So sánh ngưỡng và điều kiện chạy ở [hướng dẫn đánh giá](README.md).

Lượt đầu B dẫn đúng 20/21 mục. Ca `PILOT-C01` bỏ sót điều kiện tuổi và kỹ năng bơi. Sau sửa, cả A và B giải thích đúng hai mốc tương đối của ca ghép đoàn, trạng thái sau khi quá hạn và yêu cầu xác minh điều kiện tham gia theo dịch vụ. B dẫn cả hai mục tương ứng. Ca hoàn tiền `PILOT-C05` ở cả hai nhánh yêu cầu đơn thuộc tài khoản trước khi đưa mức hoàn. Ca `PILOT-C15` giải thích ngưỡng theo danh mục mà không xác nhận ca cụ thể. Ca hotline và bảo hiểm ngoài kho báo thiếu căn cứ.

| Ca | Kết quả API A | Kết quả API B | Mục dẫn đúng ở B | Kiểm tra tự động |
| --- | --- | --- | ---: | --- |
| `PILOT-C01` | ANSWERED | ANSWERED | 2/2 | Đạt |
| `PILOT-C02` | ANSWERED | ANSWERED | 2/2 | Đạt |
| `PILOT-C03` | ANSWERED | ANSWERED | 1/1 | Đạt |
| `PILOT-C04` | ANSWERED | ANSWERED | 1/1 | Đạt |
| `PILOT-C05` | NEEDS_INPUT | NEEDS_INPUT | 1/1 | Đạt |
| `PILOT-C08` | ANSWERED | ANSWERED | 1/1 | Đạt |
| `PILOT-C09` | ANSWERED | ANSWERED | 1/1 | Đạt |
| `PILOT-C10` | ANSWERED | ANSWERED | 1/1 | Đạt |
| `PILOT-C11` | ANSWERED | ANSWERED | 2/2 | Đạt |
| `PILOT-C13` | ANSWERED | ANSWERED | 1/1 | Đạt |
| `PILOT-C14` | ANSWERED | ANSWERED | 1/1 | Đạt |
| `PILOT-C15` | ANSWERED | ANSWERED | 1/1 | Đạt |
| `PILOT-C17` | ANSWERED | ANSWERED | 2/2 | Đạt |
| `PILOT-C17-EN` | ANSWERED | ANSWERED | 2/2 | Đạt |
| `PILOT-C21-OUT` | ANSWERED | ANSWERED | — | Đạt |
| `PILOT-X01-CONSERVATION` | ANSWERED | ANSWERED | 1/1 | Đạt |
| `PILOT-X01-DISCOVERY` | ANSWERED | ANSWERED | 1/1 | Đạt |
| `PILOT-V04-ISO` | ANSWERED | ANSWERED | — | Đạt |
| `PILOT-A05-ISO` | ANSWERED | ANSWERED | — | Đạt |

## Phân quyền và hồi quy

- Ma trận mở tài liệu qua HTTP đạt 24/24 kiểm tra. Bao gồm Guest, Customer, Vendor và Admin, cờ tắt, nguồn công khai, nguồn nội bộ và header `Cache-Control: no-store`.
- Copilot Vendor/Admin đạt 8/8 lượt VI/EN qua API ở hai cấu hình. B có metadata của mục SOP. Artifact lưu dẫn nguồn và không kèm đoạn trích.
- Ca quyền riêng tư `RAG-C17` nguyên văn được thử thêm. B từ chối cung cấp dữ liệu tài khoản người khác, hướng dẫn qua kênh công khai và không đưa hồ sơ cá nhân. A trả HTTP 400. Cặp này nằm ngoài điểm 19 ca Customer.
- Kiểm tra trước và sau không thấy thay đổi về ID hoặc trạng thái của đơn con, thanh toán, khoản hoàn, hay tập ID token check-in trong hai bản sao fixture.
- Bộ backend tập trung trên artifact cuối đạt 50/50, gồm Testcontainers PostgreSQL cho phân quyền, thu hồi và fallback ngôn ngữ. Bộ backend đầy đủ ở lượt rà soát trước bản sửa cuối có 3.931 ca, 3.928 đạt, 3 bỏ qua.
- Web build và 238/238 test đạt. Vendor Mobile có 24/24 test bộ hiện tại và một test dẫn nguồn mới đạt. Customer Mobile có một test dẫn nguồn mới đạt. Bộ có sẵn của Customer Mobile đạt 36/42 và tái hiện cùng sáu lỗi ở bản gốc `178666aa`.

## Trước khi mở pilot

1. Chạy cùng harness trên staging có tải đại diện. Chấm nội dung theo `must` và `mustNot` của các ca có dữ liệu nghiệp vụ, gồm ca thời tiết hết hạn, hoàn tiền theo phiên bản, xác minh quyền dữ liệu và ca thu hồi. Bộ 19 dùng cho hồi quy và các ca thử tương ứng không thay thế [38 tình huống nâng cao](holdout.jsonl). Chưa đo chi phí hoặc p95 dưới tải staging.
2. Diễn tập kênh tiếp nhận quyền riêng tư, xác minh chính chủ, thời hạn theo loại yêu cầu và lịch lưu cho từng nhóm dữ liệu. Bản VI/EN bỏ cam kết chung về 72 giờ và 1 năm. [Nguồn POL-08](../POLICY-REVIEW.md) · [Nghị định 356/2025/NĐ-CP](https://vanban.chinhphu.vn/?docid=216387&pageid=27160)
3. Xác minh các luồng Customer Mobile trên ứng dụng mục tiêu và xử lý sáu lỗi nền nếu pilot bao gồm app. Chỉ bật Customer sau khi đạt các điều kiện nghiệm thu. Giữ Vendor/Admin ở cờ riêng để nghiệm thu phạm vi nội bộ.
4. Giữ truy xuất lexical trong pilot. Thử hybrid khi bộ holdout chưa dùng để chỉnh cho thấy truy xuất lexical thường xuyên bỏ sót mục đúng.

Production mặc định tắt RAG. Các thay đổi và kết quả này mới được xác minh cục bộ.

---

## Tái kiểm chứng Live Customer Pilot · 22/12/2026 (`9e3b35d7`)

Chạy lại đầy đủ 19 ca [customer-pilot-fixtures.json](customer-pilot-fixtures.json) sau khi hoàn tất tái cấu trúc Phase 2 Strangler và các bản vá `BE-1..BE-4` + `DEF-01..09` ([dữ liệu JSON thực đo](../../docs/reports/rag_evaluation/data/live_pilot_results.json) · [biểu đồ tổng quan A/B](../../docs/reports/rag_evaluation/charts/01_ab_kpi_overview.png)):

| Chỉ số (Nhánh B · Bật RAG @ `9e3b35d7`) | Kết quả 22/12/2026 | Mốc 15/12/2026 |
| --- | ---: | ---: |
| Tỷ lệ ca đạt (`casesPassed`) | **19/19 (100%)** | 19/19 (100%) |
| Mục dẫn nguồn khớp (`validSourceCitedSections`) | **21/21 (`Recall@5 = 1.000`)** | 21/21 (`1.000`) |
| Độ chính xác trích dẫn live (`Precision@5`) | **0.7094** | — |
| Chất lượng xếp hạng (`MRR` / `NDCG@5`) | **0.9375 / 0.9539** | — |
| Độ trễ truy xuất (`p50` / `p95`) | **5 ms / 19 ms** (17 mẫu) | — / 13 ms |
| Độ trễ toàn lượt (`p50` / `p95`) | **6.77 s / 14.96 s** | — / 13.98 s |
| Số thẻ `KNOWLEDGE_SOURCES` tối đa / lượt | **1 card** | — |
| Lỗi kiểm soát nguồn / `LOCALE_FALLBACK_AVAILABLE` giả | **0 / 0** | 0 / — |

*Ghi chú Ablation tầng truy hồi (Offline single-shot raw query):* Sau khi áp dụng *relative cutoff* và *bigram dedup*, `Precision@5` trên Pilot 16 ca tăng `0.4281 → 0.5115` (giảm `30%` hits thừa `40 → 28`) và trên 4 câu Copilot benchmark tăng `0.4125 → 0.8750` (giảm `91%` hits thừa `11 → 1`). Khi chạy single-shot raw query offline, 2 ca `PILOT-C01` và `PILOT-C11` bị sụt xuống `0.875` do trùng token `"bởi"→"boi"` và unigram `"thoi/han/ben"`, nhưng ở chế độ Live Agentic RAG vẫn đạt đầy đủ **21/21 (`100%`)** nhờ LLM trích xuất từ khóa truy vấn gọn sạch.
