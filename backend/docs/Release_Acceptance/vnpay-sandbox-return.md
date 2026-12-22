# DAN-27 — VNPay Sandbox Return

Backend tự bật xác minh Return dự phòng khi **cả hai URL trong cùng một hàng** khớp chính xác với biến môi trường và cấu hình VNPay đang sử dụng. Không cần thêm biến môi trường hay thay đổi Docker Compose.

| `VNPAY_PAY_URL` | `APP_VNPAY_API_URL` |
| --- | --- |
| `https://sandbox.vnpayment.vn/paymentv2/vpcpay.html` | `https://sandbox.vnpayment.vn/merchant_webapi/api/transaction` |
| `https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html` | `https://sandbox.vnpaytest.vn/merchant_webapi/api/transaction` |

Không trộn hai hàng. Thiếu URL, URL thật, cổng mạng chỉ định riêng, tham số, dấu gạch chéo cuối hoặc cấu hình khác danh sách đều không bật xác minh Return. Các luồng IPN và QueryDR hiện có giữ nguyên.

- Dùng `VNPAY_TMN_CODE` và `VNPAY_HASH_SECRET` của Merchant Sandbox tương ứng. Chỉ cấp secret cho Backend.
- `VNPAY_RETURN_URL` trỏ về `/payment/vnpay-return` trên origin frontend. Dùng HTTPS trên web nhóm. Compose production có thể lấy origin từ `APP_PAYMENT_PUBLIC_BASE_URL`.
- Với phiên Customer, GET `/api/payments/sandbox/vnpay/return` trả về trạng thái bật hoặc tắt. Đây không phải kết quả thanh toán.

Backend đối chiếu chữ ký của yêu cầu gốc đã lưu và Return, khóa Payment/Order rồi gọi luồng xử lý IPN hiện có. Đơn đến muộn dùng luồng ghi nhận yêu cầu hoàn theo từng dịch vụ con. Booking, doanh thu và quyết toán dùng chung dữ liệu mô phỏng của đồ án. Không thực chi từ báo cáo mô phỏng.

Khi scheduler chung hoạt động, giữ nguyên job hết hạn hiện có. Khi scheduler tắt, job bổ sung chỉ kiểm tra các lượt VNPay Sandbox có chữ ký hợp lệ tạo từ `APP_SANDBOX_SINCE` (ISO 8601 có múi giờ, mặc định lúc khởi động).
