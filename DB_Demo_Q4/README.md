# DANASEA Q4 — dữ liệu demo công khai

Chỉ dùng cho PostgreSQL demo mới, cô lập. Gói giữ 35 bảng, 9.486 dòng,
UUID, các quan hệ, lịch sử giao dịch, số liệu tài chính và 72 URL ảnh dịch vụ
công khai. Không dùng dữ liệu này để xác minh doanh nghiệp hoặc chuyển tiền.

## Dữ liệu đã loại bỏ hoặc thay thế

- 38 tài khoản dùng tên theo vai trò và địa chỉ thuộc miền dành riêng
  `danasea.example`. Bỏ điện thoại, avatar và thông tin liên hệ cá nhân.
  Không có tài khoản Google thật, mật khẩu, hash hoặc token phiên.
- 17 Vendor có các trường ngân hàng, MST, địa chỉ và lý do từ chối để trống.
  Bỏ địa chỉ, tọa độ và tên cá nhân trong nội dung dịch vụ. Giữ tên thương
  hiệu công khai phục vụ minh họa.
- 27 hồ sơ Vendor và 24 chứng nhận an toàn giữ UUID, loại, quan hệ và trạng
  thái lịch sử. `file_url` là NULL. Các hồ sơ này không có bản xem trước.
- Bỏ ghi chú chi trả, tham chiếu ngân hàng, dữ liệu cổng thanh toán và
  thông tin riêng tư trong các trường liên hệ. Chi tiết số trường thay đổi
  nằm trong `data/profile.json` tại khóa `sanitization`.
- Lịch sử giữ mốc thời gian gốc. 25 đơn hủy chưa thanh toán giữ lý do NULL
  theo snapshot, dù Flyway V80 có bước điền lý do cho dữ liệu đã tồn tại
  ở thời điểm chạy migration.

## Import

Cần Python 3.10+, psql và PostgreSQL 17. Chuẩn bị DB trống tên
`danasea_q4_fixture_*` với lịch sử Flyway khớp `data/profile.json` gồm V80
PAYMENT_TIMEOUT và V81 đồng bộ constraint quyết toán. V81 là migration
riêng, không có trong gói dữ liệu này. Importer kiểm tra fingerprint trước khi ghi.
Tắt scheduler, email và tích hợp thanh toán trên môi trường demo.

Chạy trong thư mục `DB_Demo_Q4`. Lệnh mặc định chạy kiểm tra rồi rollback.

```sh
python -m pip install -r requirements.txt
python -B import_fixture.py --db danasea_q4_fixture_stage --user q4_fixture_writer
```

Thêm `--docker-container NAME` khi dùng PostgreSQL Docker với network none
và không mở cổng. Đặt `DEMO_USER_PASSWORD` qua môi trường riêng nếu cần
đăng nhập. Mật khẩu phải dài 12–72 byte UTF-8. Importer tạo BCrypt cho
38 tài khoản demo hoặc để trống nếu biến chưa được đặt. Không ghi giá trị
này vào Git. Chỉ thêm `--apply` sau khi dry-run thành công. Chạy lại với
dữ liệu nguyên vẹn trả `unchanged`.

Importer kiểm tra SHA-256, FK, quan hệ review, tổng tiền và trạng thái
Flash Sale. Với allocation lịch sử đã CONSUMED, importer tạm dừng riêng
trigger kiểm tra cửa sổ đặt chỗ trong transaction có khóa bảng, kiểm tra
FK, bật lại trigger và đối chiếu lịch sử trước commit. Lỗi sẽ rollback.
