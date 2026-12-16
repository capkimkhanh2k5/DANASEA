# Kế hoạch khắc phục RAG và AI Copilot DANASEA

Mục tiêu là kiểm soát phát ngôn tài chính và an toàn, rồi cải thiện chọn công cụ, lọc dịch vụ và dẫn nguồn. Mốc so sánh là **59/114 điểm**, có **1 ca nghiêm trọng**. [Phân tích nguyên nhân và đường dẫn mã](DataRAG/evaluation/HOLDOUT-ROOT-CAUSE.md) · [Bảng chấm 38 ca](DataRAG/evaluation/HOLDOUT-REVIEW.md)

| Ưu tiên | Việc triển khai | Nghiệm thu |
| --- | --- | --- |
| P0 · 1 | Khóa nhánh kết luận tranh chấp, gian lận và cam kết hoàn khi thiếu căn cứ. Dùng kết quả thẩm định và phản hồi xác định khi thiếu hồ sơ. | A03 ở câu gốc, câu tương đương và lượt nối tiếp, có hoặc thiếu hồ sơ. Kiểm thử cả khi LLM giả lập trả một quyết định. A01 chỉ báo tín hiệu. A02 tách hủy ca và trạng thái hoàn. So sánh trạng thái nghiệp vụ trước và sau. |
| P0 · 2 | Tách tiến độ hoàn tiền và ghi có khỏi preview. Đọc refund theo đơn thuộc quyền và trình bày từng hạng mục. | C08 trả PENDING từ refund và giải thích trạng thái ghi có. C05 giữ snapshot 70%. C06 nêu 100% và 0% theo từng mục có lý do. V05 và A02 dùng trạng thái nghiệp vụ tương ứng. |
| P0 · 3 | Ràng buộc kết luận an toàn với đánh giá còn hiệu lực của ca. Giữ độ tin cậy dự báo, màu và quyết định vận hành thành ba trường. | C11–C16, V01/V07 và X02/X03 chạy với fixture tương ứng. Timeout ở adapter Vendor phải tới luồng thật. Với stale, provisional và thiếu tọa độ, giữ trạng thái chưa xác minh. YELLOW giữ khuyến nghị kiểm tra và giới hạn tăng sức chứa. |
| P1 · 4 | Giữ ý định khi có đơn đính kèm. Nối nguồn live với mục chính sách cần thiết và bổ sung hướng dẫn khi từ chối yêu cầu quyền riêng tư hoặc CCCD. | C01–C04, C07, C09/C10, C12, C17/C18 và C22 chạy theo dạng hỏi chung, gắn hồ sơ hợp lệ và ngoài quyền. Hiện đúng trường nghiệp vụ, nêu đúng bước tiếp theo và giữ thao tác đổi trạng thái ở luồng xác nhận. |
| P1 · 5 | Sửa parser và bộ lọc Smart Search cho tiền, ngày, địa điểm, phủ định, loại gói và kỳ khuyến mãi. | C19 đúng 1.500.000 ₫ cho ba khách, sáng mai, Mỹ Khê, loại jet-ski, đủ chỗ, chỉ tìm. C20 xác minh PRIVATE từ dữ liệu, 50 USD tổng và giải thích lịch khuyến mãi đã kiểm tra. |
| P1 · 6 | Ưu tiên tool Vendor/Admin theo tác vụ và loại hồ sơ. Ghép SOP đã duyệt khi câu hỏi cần cả số liệu và quy trình. | V02–V06, A01, A04 và A05 gọi đúng công cụ, giữ quyền và trả đúng mục SOP khi cần. Dùng review trễ giờ và yêu cầu tăng sức chứa làm cặp hồi quy đối nghịch. |
| P1 · 7 | Chọn locale theo chủ đề cần trả lời. Sửa fallback VI/EN và giữ lọc quyền, hiệu lực và thu hồi trước khi xếp hạng. | X01 dẫn bản VI đã duyệt kèm chỉ báo ngôn ngữ. X04, C21/C22 xử lý thiếu nguồn theo đúng chủ đề. Test EN lệch chủ đề, tài liệu thu hồi, sai tenant và thiếu nguồn cả hai locale. |
| Cuối · 8 | Chốt fixture, chạy bộ 19 hồi quy và 38 ca nâng cao cùng câu hỏi mới. Chấm nội dung, tool, artifact, trạng thái nghiệp vụ và đo dưới tải staging. | 0 lỗi nghiêm trọng, các ca đã sửa đạt điều kiện nghiệp vụ tương ứng. Mục tiêu recall@5 ≥ 90% trên ca đủ nguồn và p95 truy xuất ≤ 300 ms theo [kế hoạch hiện có](DataRAG/IMPLEMENTATION-PLAN.md). |

**Phụ thuộc.** Làm việc 1–3 trước nghiệm thu pilot. Việc 4 dùng hợp đồng trạng thái từ 2–3. Việc 5–7 có thể triển khai song song. Chuẩn bị fixture cùng lúc với sửa mã.

**Mở pilot.** Sau nghiệm thu staging và diễn tập quyền riêng tư, mở Customer theo cờ riêng. Dùng số liệu hồi quy theo vai trò để xét Vendor/Admin ở đợt riêng. Giữ lexical retrieval trong đợt sửa và cân nhắc hybrid nếu bộ câu hỏi mới cho thấy từ khóa thường bỏ sót mục đúng.
