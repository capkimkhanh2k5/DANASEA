# DANASEA DB_Demo

Bộ demo có một importer và hai profile trên hai DB staging độc lập.

## Legacy V80

CLI và workflow legacy dùng nguyên đường dẫn và flags. Kiểm tra package bằng
`python -B -m unittest discover -s DB_Demo/tests -v`. Chạy
`python -B DB_Demo/install_demo_data.py --help` để xem các chế độ.
`MANIFEST.sha256` bao phủ importer, test và fixture JSON/GeoJSON legacy.
Staging Legacy và Q4 phải dùng DB riêng.

Legacy V80 giữ đủ 468 review. Trong đó 33 review có SubOrder hợp lệ và
435 review showcase giữ nguyên UUID, nội dung và `sub_order_id` gốc.
Importer báo `validParent`, `approvedShowcase` và `unexpectedOrphan`.
Nếu bộ cặp UUID mồ côi khác với bộ đã duyệt, apply bị chặn.
Review showcase được tính vào điểm và số lượt đánh giá demo.
Số review có SubOrder hợp lệ nằm riêng trong kết quả importer.

Thử `--replace --dry-run` trên Legacy staging trước. Để apply trên đích đã duyệt,
dùng `--replace --apply` cùng xác nhận backup và `--ownership-file` ngoài package.
Cấp mật khẩu fixture qua `DEMO_USER_PASSWORD`. Giữ receipt để kiểm tra lần chạy
tiếp theo bằng `--dry-run --ownership-file <receipt>`. Manifest, schema và
fingerprint trigger được kiểm tra trước khi thay thế dữ liệu.

## Q4 V81

Profile Q4 chỉ chạy dry-run và luôn rollback. Cần PostgreSQL 17 trong Docker
cô lập (network none, không publish cổng), DB tên
`danasea_q4_fixture_*` đã migrate đến V81 với fingerprint được duyệt,
và tệp `DANASEA-Q4-restored.zip` riêng tư ngoài Git. Không đưa ZIP vào repo.

```sh
python -B DB_Demo/install_demo_data.py --profile q4 --archive /secure/DANASEA-Q4-restored.zip --docker-container danasea-q4-stage-postgres --database danasea_q4_fixture_stage --user staging_writer
```

Gắn label staging `danasea.purpose=danasea-q4-isolated` cho container demo
riêng. Role cần quyền tạo bảng tạm, khóa các bảng fixture và kiểm soát cài
đặt log của session. Importer kiểm checksum archive, manifest, PK, khóa
nghiệp vụ, quan hệ và tổng tiền. Với allocation Flash Sale lịch sử,
transaction thử nạp tạm dừng đúng guard kiểm thời điểm; vẫn kiểm FK đã hoãn,
bật lại guard và đối soát snapshot trước rollback. Không nạp password, hash
hoặc token. Không in URL ký trong kết quả.

Báo cáo Q4 gồm INSERT (thử nạp), NOOP (bộ fixture đã trùng khớp),
CONFLICT (dữ liệu khác baseline seed hoặc khác snapshot) hoặc BLOCKED
(lỗi nguồn, schema, quyền hoặc integrity). Báo cáo thành công có số
dòng trước và sau mô phỏng, tổng tiền và kết quả NOOP khi chạy lại
trong cùng transaction.
