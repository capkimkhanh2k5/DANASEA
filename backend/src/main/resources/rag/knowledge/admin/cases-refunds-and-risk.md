# SOP Admin · Hỗ trợ, tranh chấp, rủi ro và hoàn tiền

## Tiếp nhận và phân tuyến

1. Dùng quyền vai trò hiện tại để chọn hàng đợi đúng loại. Phân biệt yêu cầu hỗ trợ/đổi lịch, tranh chấp của đơn, lỗi thanh toán, cảnh báo an toàn và hồ sơ đánh giá rủi ro.
2. Xác định mã đơn con, trạng thái ca, mốc thời gian theo giờ Việt Nam, lịch sử thanh toán, phiên bản quy tắc và các bên liên quan được phép truy cập. Kiểm tra cá nhân nào có quyền xử lý và ghi nhật ký nhận việc.
3. Nếu hồ sơ trùng hoặc đã có người xử lý, liên kết và phối hợp theo luồng hiện tại. Khi có nguy cơ an toàn khẩn cấp, ưu tiên quy trình điều hành ca và chỉ dẫn hiện trường.

## Thẩm định tranh chấp

Xem trình bày của khách, phản hồi vendor, lịch sử thao tác, dữ liệu check-in và tình trạng ca. Tách sự kiện xác minh được, lời trình bày của các bên và dữ liệu còn thiếu. Nếu chỉ có log quét, đối chiếu với phạm vi, thời gian và hồ sơ của đúng đơn. Tóm tắt cho người có quyền quyết định và ẩn dữ liệu không liên quan ngoài nhóm xử lý.

Với một ca đang xem xét, dùng trạng thái thực tế. Các trạng thái trong backend gồm `OPEN`, `UNDER_REVIEW`, `RESOLVED_REFUND`, `RESOLVED_PARTIAL` và `RESOLVED_REJECTED`. Trường hợp hoàn toàn phần, một phần hoặc bác yêu cầu cần có lý do và bằng chứng được ghi lại. Với nội dung khiếu nại thuộc cơ chế pháp lý bên ngoài, chuyển cho đầu mối có thẩm quyền.

## Kiểm tra hoàn tiền và đối soát

Lấy preview hoặc kết quả nghiệp vụ theo đơn, lý do, số tiền thực trả và các khoản hoàn trước đó. Khi xử lý đơn nhiều hạng mục, đối chiếu riêng từng đơn con. Xác minh nguồn thanh toán, tình trạng giao dịch và ảnh hưởng tới đối soát/ưu đãi. Dùng luồng có quyền và bước xác nhận cho mọi thao tác ghi. Nếu giao dịch đang xử lý hoặc lỗi, mở tra soát trước khi kích hoạt lại.

Thông báo kết quả theo những gì hệ thống xác minh. Tách tình trạng xử lý khiếu nại, kết quả chấp thuận hoàn, trạng thái giao dịch và thời điểm ghi có.

## Đánh giá rủi ro và kiểm duyệt

Tín hiệu về giao dịch hoặc nội dung chỉ định hướng việc xem xét. Ghi nguồn, phạm vi, thời điểm, thông tin loại trừ và phần chưa đầy đủ. Ưu tiên các hàng đợi chính thức và đóng hồ sơ theo kết luận của người có quyền. Trước khi áp dụng biện pháp với người bán hoặc người mua, kiểm tra quy tắc hiện hành, căn cứ, lịch sử thông báo và đường phản hồi.
