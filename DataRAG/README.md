# DataRAG DANASEA

Kho tri thức biên soạn ngày 13/12/2026, đối chiếu mã DANASEA tại `ae0b33eb9ac7bff53dd2a3fea1d4c6da6c81c87d`. Phạm vi gồm các luồng nghiệp vụ trong repo ảnh hưởng đến câu trả lời của AI Customer, Vendor và Admin. Các nhận định về hành vi mô tả mã và tài liệu đối chiếu, cần kiểm tra riêng với cấu hình triển khai, bằng chứng vận hành và pháp nhân thực tế.

## Đọc và duyệt

- [Rà soát chính sách](POLICY-REVIEW.md) ghi điểm lệch, bản diễn đạt thay thế và điều kiện chốt.
- [Nguồn nghiên cứu](SOURCES.md) ghi mục đích sử dụng văn bản chính thức và thông lệ nền tảng khác.
- [Kiểm kê dữ liệu](DATA-INVENTORY.md) chỉ định nguồn, đối tượng truy cập, phương thức lấy và tài liệu tương ứng theo từng phân hệ.
- [Danh mục tài liệu](manifest.json) ghi nhận 22 bản VI/EN đã duyệt và được chọn để lập chỉ mục. Xem [trạng thái đưa vào RAG](#trạng-thái-đưa-vào-rag) để biết khi nào một bản được dùng làm nguồn trả lời.
- [Kế hoạch triển khai](IMPLEMENTATION-PLAN.md) gồm thứ tự sửa chính sách, nghiệm thu nguồn, xây pilot, đo và mở rộng.
- [Bộ ca đánh giá nâng cao](evaluation/README.md) chỉ dùng để kiểm thử.
- [Kết quả A/B cục bộ](evaluation/PILOT-REVIEW.md) ghi từng ca, kiểm tra quyền và phần việc trước khi mở pilot.

## Độ phủ tiếng Anh

- Đủ bản VI/EN cho 11 chủ đề gồm 6 Customer, 3 Vendor và 2 Admin. Hai phiên bản theo ngôn ngữ dùng cùng mã tài liệu và phạm vi truy cập.
- Hai bản về quyền riêng tư và trang chính sách dùng cùng ba mục. Theo dõi xác minh kênh tiếp nhận và quy trình xử lý tại [POL-08](POLICY-REVIEW.md).
- Khi truy vấn không tìm được mục phù hợp trong ngôn ngữ yêu cầu, backend có thể trả nguồn đã duyệt bằng ngôn ngữ còn lại và đánh dấu `LOCALE_FALLBACK_AVAILABLE`.

## Trạng thái đưa vào RAG

- `status: approved` ghi nhận nội dung của một bản tài liệu đã được duyệt. Bản dịch có trạng thái riêng.
- Bộ đồng bộ đưa tài liệu vào PostgreSQL theo manifest. Truy xuất kiểm tra `status: approved`, `indexable: true`, ngày hiệu lực, trạng thái thu hồi và quyền truy cập trước khi xếp hạng. Production mặc định tắt; phạm vi Customer, Vendor và Admin có cờ riêng.
- Khi chuẩn bị cho người dùng thật, ngày hiệu lực giúp chọn đúng phiên bản, URL giúp mở đúng nguồn và phạm vi truy cập quyết định ai có thể nhận đoạn trích. Ví dụ, tài liệu Customer có thể dẫn đến mục hướng dẫn công khai, còn SOP Admin cần đường dẫn nội bộ và quyền tương ứng. Các phát hiện trong rà soát chính sách được xử lý theo [kế hoạch](IMPLEMENTATION-PLAN.md).

## Nguyên tắc trả lời

| Loại câu hỏi | Nguồn ưu tiên |
| --- | --- |
| Cách thực hiện, khái niệm, tài liệu chuẩn bị | Mục cẩm nang đã được duyệt, đúng ngôn ngữ, phiên bản và phạm vi |
| Giá, lịch, chỗ trống, thanh toán, đơn, hoàn tiền, ngưỡng hoặc dự báo theo ca | API nghiệp vụ hiện tại có kiểm tra quyền và thời điểm |
| Phương án xử lý tranh chấp, phản hồi rủi ro, thao tác ghi | Người có quyền xác nhận qua quy trình nghiệp vụ và nhật ký hiện hành |
| Câu hỏi thiếu dữ liệu hoặc tài liệu xung đột | Nêu mục thông tin còn thiếu hoặc dẫn đến kênh hỗ trợ đã xác minh |

Ví dụ. Câu hỏi “Vì sao ca biển có màu vàng và đơn của tôi hoàn bao nhiêu?” cần ba căn cứ. Cẩm nang giải thích ý nghĩa màu, công cụ thời tiết đọc ca và độ mới, công cụ preview đọc điều kiện hoàn tiền của đơn đã xác thực. Trả màu và tình trạng dữ liệu trước, sau đó nêu kết quả preview nếu lấy được. Một cảnh báo thời tiết chưa xác nhận việc hủy ca hay hoàn tiền thành công.

## Quản lý phiên bản

Biên tập theo mục độc lập và giữ tiêu đề, mã tài liệu, ngôn ngữ, chủ đề và phạm vi trong manifest. Khi duyệt tài liệu, ghi người/nhóm duyệt, phiên bản, ngày hiệu lực, nguồn công khai hoặc nội bộ được phép mở và tài liệu bị thay thế. Khi bản công khai và backend mâu thuẫn, mở đầu việc cho chủ nghiệp vụ, dừng sử dụng mục bị ảnh hưởng và sửa ở nguồn chuẩn. Tài liệu cũ phục vụ truy vết. Những quy tắc đã gắn vào đơn cũ được giải thích qua dữ liệu của đơn.
