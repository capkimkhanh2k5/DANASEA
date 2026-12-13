# DataRAG DANASEA

Kho tri thức biên soạn ngày 13/12/2026, đối chiếu mã DANASEA tại `ae0b33eb9ac7bff53dd2a3fea1d4c6da6c81c87d`. Phạm vi gồm các luồng nghiệp vụ trong repo ảnh hưởng đến câu trả lời của AI Customer, Vendor và Admin. Các nhận định về hành vi mô tả mã và tài liệu đối chiếu, cần kiểm tra riêng với cấu hình triển khai, bằng chứng vận hành và pháp nhân thực tế.

## Đọc và duyệt

- [Rà soát chính sách](POLICY-REVIEW.md) ghi điểm lệch, bản diễn đạt thay thế và điều kiện chốt.
- [Nguồn nghiên cứu](SOURCES.md) ghi mục đích sử dụng văn bản chính thức và thông lệ nền tảng khác.
- [Kiểm kê dữ liệu](DATA-INVENTORY.md) chỉ định nguồn, đối tượng truy cập, phương thức lấy và tài liệu tương ứng theo từng phân hệ.
- [Danh mục tài liệu](manifest.json) ghi nhận 14 cẩm nang đã được duyệt nội dung ngày 13/12/2026. Trạng thái `approved` áp dụng cho bản cẩm nang trong repo. Trạng thái `indexable: false` áp dụng đến khi xác minh điều kiện của từng mục, ngày hiệu lực, nguồn dẫn và quyền truy cập. Các phát hiện trong rà soát chính sách vẫn được xử lý theo [kế hoạch](IMPLEMENTATION-PLAN.md).
- [Kế hoạch triển khai](IMPLEMENTATION-PLAN.md) gồm thứ tự sửa chính sách, nghiệm thu nguồn, xây pilot, đo và mở rộng.
- [Bộ ca đánh giá nâng cao](evaluation/README.md) chỉ dùng để kiểm thử.

## Độ phủ tiếng Anh

- Customer có 3/6 chủ đề đã có bản VI/EN gồm đặt tour và check-in, hủy/hoàn tiền và hỗ trợ, thời tiết biển. Dịch tiếp hướng dẫn tham gia và bảo tồn, cách tìm và đánh giá trải nghiệm để mở rộng phạm vi pilot tiếng Anh. Với tài khoản và quyền riêng tư, đồng bộ bản EN khi thông báo và kênh liên hệ đã được xác minh theo POL-08.
- Vendor có 3 chủ đề và Admin có 2 chủ đề hiện bằng tiếng Việt. Ưu tiên bản EN của SOP được dùng trong luồng hoặc ca nghiệm thu tiếng Anh của vai trò tương ứng.
- Khi có câu hỏi ngoài phạm vi bản EN đã duyệt, trợ lý nên nói rõ và chỉ đưa lựa chọn xem nguồn VI nếu người dùng đồng ý.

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
