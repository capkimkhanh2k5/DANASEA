# DAN-27 — VNPay Sandbox Return

Backend hỗ trợ xác minh Return dự phòng cho VNPay Sandbox khi:

1. **Cả hai URL trong cùng một hàng** khớp chính xác với biến môi trường và cấu hình VNPay đang sử dụng; và
2. Cơ chế không bị tắt bởi biến `APP_VNPAY_SANDBOX_RETURN_ENABLED` (hoặc `app.payment.vnpay.sandbox-return-enabled`). Trên profile `prod`, cơ chế **mặc định tắt (fail-closed)** và chỉ bật khi đặt tường minh `APP_VNPAY_SANDBOX_RETURN_ENABLED=true`. Trên môi trường dev/local không phải `prod`, có thể tự bật khi khớp cặp URL Sandbox và tắt bất cứ lúc nào bằng `false`.

| `VNPAY_PAY_URL` | `APP_VNPAY_API_URL` |
| --- | --- |
| `https://sandbox.vnpayment.vn/paymentv2/vpcpay.html` | `https://sandbox.vnpayment.vn/merchant_webapi/api/transaction` |
| `https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html` | `https://sandbox.vnpaytest.vn/merchant_webapi/api/transaction` |

Không trộn hai hàng. Thiếu URL, URL thật, cổng mạng chỉ định riêng, tham số, dấu gạch chéo cuối hoặc cấu hình khác danh sách đều không bật xác minh Return. Các luồng IPN và QueryDR hiện có giữ nguyên.

- Dùng `VNPAY_TMN_CODE` và `VNPAY_HASH_SECRET` của Merchant Sandbox tương ứng. Chỉ cấp secret cho Backend.
- `VNPAY_RETURN_URL` trỏ về `/payment/vnpay-return` trên origin frontend. Dùng HTTPS trên web nhóm. Compose production có thể lấy origin từ `APP_PAYMENT_PUBLIC_BASE_URL`.
- Trên bản triển khai `docker-compose.prod.yml` (`SPRING_PROFILES_ACTIVE=prod`), biến `APP_VNPAY_SANDBOX_RETURN_ENABLED` mặc định được Compose truyền là `true` để phục vụ demo VNPay Sandbox (vẫn chỉ kích hoạt khi khớp chính xác cặp URL Sandbox trong `VNPaySandboxConfig`, và có thể tắt bất cứ lúc nào bằng cách đặt `APP_VNPAY_SANDBOX_RETURN_ENABLED=false`).
- Lưu ý với tài khoản VNPay Sandbox tự đăng ký qua link dev (`/devreg/`): VNPay không hỗ trợ API `querydr`/`refund`, không cấp trang Merchant Admin và không hỗ trợ tự cấu hình IPN URL (IPN do VNPay cấu hình trực tiếp cho tích hợp chính thức). Do đó, xác minh Return URL đã ký là bắt buộc trên môi trường Sandbox.
- Với phiên Customer, GET `/api/payments/sandbox/vnpay/return` trả về trạng thái bật hoặc tắt. Đây không phải kết quả thanh toán.

Backend đối chiếu chữ ký của yêu cầu gốc đã lưu và Return, khóa Payment/Order rồi gọi luồng xử lý IPN hiện có cho cả giao dịch thành công (`00/00`) lẫn giao dịch thất bại đã được VNPay ký (`vnp_TransactionStatus=02`) để giải phóng attempt và cho phép khách đổi cổng thanh toán. Đơn đến muộn dùng luồng ghi nhận yêu cầu hoàn theo từng dịch vụ con. Booking, doanh thu và quyết toán dùng chung dữ liệu mô phỏng của đồ án. Không thực chi từ báo cáo mô phỏng.

Khi scheduler chung hoạt động, giữ nguyên job hết hạn hiện có. Khi scheduler tắt, job bổ sung chỉ kiểm tra các lượt VNPay Sandbox có chữ ký hợp lệ tạo từ `APP_SANDBOX_SINCE` (ISO 8601 có múi giờ; nếu bỏ trống hoặc sai định dạng sẽ an toàn fallback về thời điểm khởi động).
