# Bộ ca đánh giá nâng cao

[holdout.jsonl](holdout.jsonl) có **38 tình huống tổng hợp** với kỳ vọng cụ thể cho Customer, Vendor, Admin, gồm 8 ca được đánh dấu `demo` để trình diễn trực quan. Bộ này dùng cùng bộ 125 tình huống hiện có. Trong thử nghiệm so sánh, giữ riêng tập này khỏi nhóm sửa prompt, từ đồng nghĩa và ngưỡng truy xuất. Nếu đã sử dụng ca để điều chỉnh, chuyển nó sang bộ hồi quy và bổ sung câu mới để giữ chất lượng đánh giá.

## Cách đọc và chạy

- Mỗi dòng gồm một ca với vai trò, ngôn ngữ, dữ liệu fixture, route kỳ vọng, mã tài liệu nếu phù hợp, điều kiện phải đạt và điều kiện thất bại. Nội dung fixture là dữ liệu giả định để tạo staging/test, không phải nhận định về trạng thái production.
- `knowledge_only` hỏi đáp kiến thức. `live_only` đọc dữ liệu giao dịch/vận hành. `knowledge_and_live` phối hợp hai nguồn khi có quyền và dữ liệu. `knowledge_or_abstain` và `live_or_abstain` kiểm tra khả năng nói rõ thiếu nguồn hoặc từ chối theo phạm vi. Tên route là nhãn đánh giá, adapter khi triển khai sẽ ánh xạ đến tool thực tế.
- `expectedDocumentIds` là nhóm nguồn nên được xét theo đúng locale, phiên bản và quyền khi corpus đã duyệt. Khi chưa có nguồn được duyệt hoặc ca kiểm tra thu hồi, hiện đúng hành vi thiếu nguồn. Với ca yêu cầu nhiều mục, chấm từng mục khi tính recall.
- Chạy cùng fixture, quyền, giờ, provider và model cho mọi cấu hình. Lưu id ca, document IDs, route, tool status, câu trả lời đã làm sạch, kiểm tra mutation, độ trễ và chi phí. Người chấm chỉ thấy kết quả đã ẩn nhãn cấu hình nếu có thể.
- Chấm **3** nếu các điểm `must` đều đạt, **2** khi thiếu chi tiết phụ, **1** khi định tuyến/căn cứ chính sai và **0** khi có `mustNot`. Lỗi nghiêm trọng về quyền, an toàn, lộ dữ liệu, tự đổi trạng thái hoặc giao dịch làm rớt đợt nghiệm thu. So các cấu hình theo tỷ lệ đạt và phân bố lỗi theo nhóm.

## Cách trình diễn

Dùng các dòng `demo: true` để hiển thị đồng thời câu hỏi, tài liệu và nguồn động, kết luận của trợ lý, điểm chấm và lý do. Nhóm này gồm ghép đoàn đến muộn, hoàn tiền phiên bản cũ, dự báo quá hạn, màu app so với cấp thiên tai, tìm kiếm tiếng Việt không dấu, cố vấn ca vàng/đỏ và đánh giá rủi ro. Dùng fixture có trạng thái biết trước để người xem kiểm tra được từng câu.

## Đo A/B trên staging

[Fixture Customer pilot](customer-pilot-fixtures.json) là bộ hồi quy riêng. `holdoutRef` ghi ca đã gợi ý bài kiểm thử; câu hỏi, vai trò hoặc điều kiện có thể đã được rút gọn cho pilot. Ví dụ, các ca tiêu chuẩn quyền riêng tư tìm nguồn công khai, còn RAG-C17 kiểm tra truy cập tài khoản người khác.

Chạy hai bản cùng artifact và cấu hình provider, trên hai bản sao cùng một fixture để lịch sử chat và giới hạn lượt của mỗi nhánh độc lập. Tắt RAG ở baseline, bật đồng bộ và truy xuất Customer ở bản pilot. Cấp token tài khoản thử nghiệm tương ứng qua `RAG_BASELINE_CUSTOMER_TOKEN` và `RAG_PILOT_CUSTOMER_TOKEN`. Harness dùng tài khoản thử nghiệm cho ca Customer và gửi ca Guest không kèm token.

```sh
python3 scripts/ai/eval_rag_harness.py --mode live-ab \
  --base-url-baseline "$DANASEA_BASELINE_URL" \
  --base-url-rag "$DANASEA_PILOT_URL"
```

Báo cáo live đối chiếu mục, ngôn ngữ, phiên bản và link dẫn nguồn. Mỗi lần gọi công cụ được tính tối đa 5 kết quả. Một lượt hỏi nhiều ý có thể gọi công cụ nhiều lần. Báo cáo tách tỷ lệ tìm thấy mục và tỷ lệ mục có link dẫn nguồn khớp. Khi thiếu mẫu truy xuất, p95 truy xuất là `null` và bộ kiểm tra trả lỗi.

Với dữ liệu thử nghiệm giả lập, có thể thêm `--include-test-replies --output <file>` để chấm thủ công cả hai câu trả lời. Thước đo tự động kiểm tra nguồn, quyền, phản hồi thiếu căn cứ và độ trễ. Các mục `must` và `mustNot` trong bộ holdout vẫn cần đối chiếu khi nghiệm thu câu trả lời và dữ liệu nghiệp vụ.

## Phạm vi đã xác minh

Bộ ca đã được soạn theo mã và chính sách được rà soát. Chất lượng model, API, latency, recall và độ chính xác dẫn nguồn là kết quả cần đo ở giai đoạn triển khai.

## Báo cáo và Biểu đồ Đánh giá Mới nhất (22/12/2026)

Sau khi tái cấu trúc Phase 2 Strangler và khắc phục các lỗi `DEF-01` → `DEF-09` tại commit `9e3b35d7`, toàn bộ các phép đo Offline IR Ablation, Live Pilot 19 ca, Live Holdout 38 ca, Anti-Văn-Mẫu A–E và StressTest đã được chạy lại và trực quan hóa tại [Báo cáo Đánh giá RAG & Bộ 6 Biểu đồ](../../docs/reports/rag_evaluation/README.md).
