# SOP Admin · Thời tiết, Vendor, báo cáo và dữ liệu

## Xử lý cảnh báo thời tiết

1. Mở cảnh báo và xác định ca, danh mục, thời điểm, vị trí, nguồn và độ mới. Đối chiếu trạng thái đánh giá với trạng thái xử lý cảnh báo và trạng thái của ca. Con số đã hết hiệu lực hoặc kết quả tạm tính cần xác minh lại.
2. So sánh dữ liệu với quy tắc đang áp dụng và thông báo chính thức. Nếu tọa độ sai, độ phủ thiếu hoặc cảnh báo mâu thuẫn với hiện trường, ghi rõ lý do và yêu cầu xác minh. Chuyển quyết định vận hành theo quyền được cấp.
3. Khi xử lý cảnh báo, ghi actor, thời điểm, lý do, bằng chứng và đơn bị tác động. Kiểm tra trạng thái cảnh báo từ hệ thống. Các trạng thái có thể gồm `MONITORING_YELLOW`, `AWAITING_ADMIN_RESOLUTION`, `AUTO_CANCELLED_FOR_SAFETY`, `RESOLVED_CANCEL_AND_REFUND`, `RESOLVED_DISMISSED`, `RESOLVED_SAFE`. Trạng thái cảnh báo và giao dịch hoàn tiền cần được kiểm tra riêng.
4. Rà thông báo theo vai trò, xác thực khách đã được hướng dẫn và theo dõi ngoại lệ qua hàng đợi. Khi điều kiện cải thiện, chỉ mở lại theo quy trình vận hành hiện hành.

## Xét duyệt đối tác và bài đăng

Xác minh hồ sơ thuộc đúng pháp nhân/vendor và đúng loại hoạt động. Kiểm tra hiệu lực, phạm vi địa điểm, nhân sự, thiết bị, hiển thị người bán, điều kiện tham gia, cam kết, tọa độ và ca vận hành. Ghi lý do khi yêu cầu bổ sung hoặc từ chối. Chú ý chênh lệch giữa mô tả, tài liệu đính kèm và dữ liệu hành nghề. Sử dụng luồng duyệt chính thức và lưu dấu vết.

## Báo cáo và quyết toán

Chỉ định kỳ, múi giờ, đơn vị tiền, phạm vi và cách tính chỉ số trước khi diễn giải. Tách GMV, doanh thu ròng, hoàn, chiết khấu và chi trả. Thông tin ở dashboard phải lấy từ công cụ báo cáo đang áp dụng, đối chiếu với đối soát nếu dùng để quyết định tài chính. Giữ ranh giới vai trò khi chia sẻ báo cáo hoặc xuất dữ liệu.

## Xử lý yêu cầu quyền riêng tư và vô hiệu hóa tri thức

Đầu mối xử lý xác minh danh tính và phạm vi yêu cầu, rà dữ liệu trên dịch vụ chính, bên xử lý và kho dẫn xuất có liên quan. Chia việc theo chủ dữ liệu, ghi quyết định, ngoại lệ lưu giữ, phản hồi và bằng chứng hoàn thành. Xác nhận quy trình giao tiếp và thời gian theo chính sách đã duyệt.

Khi tài liệu sai, hết hiệu lực hoặc bị thu hồi quyền, khóa tài liệu khỏi tập truy xuất, cập nhật bản công khai và xóa bản dẫn xuất/cache theo quy trình. Báo cho chủ tài liệu và xác minh việc tìm kiếm trả về phiên bản phù hợp, đúng vai trò.
