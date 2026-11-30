# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Customer (Du khách):** Khách du lịch và người dân tại Đà Nẵng tìm kiếm, so sánh và đặt trực tuyến các hoạt động thể thao biển (SUP, Jetski, lặn ngắm san hô, cano, dù bay) theo khung giờ thực tế.
- **Vendor (Đơn vị vận hành bến bãi):** Chủ điểm dịch vụ / đơn vị cung cấp tour biển tại các bãi biển Đà Nẵng (Mỹ Khê, Sơn Trà, Bãi Rạng, Non Nước) quản lý gói dịch vụ, khung giờ, tồn chỗ, thiết bị, bản đồ điểm đón và đối soát doanh thu.
- **Admin (Vận hành nền tảng):** Quản trị hệ thống kiểm duyệt vendor, duyệt dịch vụ, điều phối Flash Sale / khuyến mãi toàn sàn và xử lý tranh chấp / hoàn tiền. *(Phạm vi chuẩn hoá UI/UX ưu tiên tập trung Web Customer & Vendor).*

## Product Purpose

DANASEA là sàn thương mại dịch vụ & đặt chỗ OTA chuyên biệt cho thể thao biển Đà Nẵng. Hệ thống giải quyết việc tìm kiếm minh bạch giá (bao gồm Flash Sale và voucher), giữ chỗ theo slot thời gian thực, thanh toán trực tuyến qua VNPay và vận hành an toàn bến bãi.

## Positioning

Khác với các sàn du lịch tổng hợp, DANASEA tích hợp **kiểm soát an toàn cảng vụ / thời tiết**, **tách đơn tự động đa vendor (multi-vendor sub-orders)** trong cùng một giỏ hàng thanh toán, và **AI Copilot** hỗ trợ gợi ý lịch trình thực tế từ tồn chỗ và điều kiện thời tiết biển.

## Operating Context

- **Khám phá & Đặt chỗ (Customer):** Trang chủ -> Tìm kiếm & lọc theo khu vực biển/danh mục/ngày/số khách (`/search`) -> Chi tiết trải nghiệm (`/tour/:id`) với chọn gói dropdown, lịch khởi hành, slot giờ, miễn trừ trách nhiệm -> Giỏ hàng (`/cart`) -> Thanh toán (`/checkout`, hỗ trợ VNPay và mã giảm giá).
- **Vận hành dịch vụ (Vendor):** Dashboard (`/vendor`) -> Tạo/sửa dịch vụ (`/vendor/services/new`) với chọn điểm tập kết trên bản đồ tương tác Leaflet + Geoapify -> Quản lý lịch ca (`/vendor/schedule`), đơn hàng (`/vendor/orders`), khuyến mãi, doanh thu và đối soát.
- **Ngôn ngữ:** Hỗ trợ song ngữ Việt (`vi`) và Anh (`en`) đồng bộ trên giao diện khách hàng.

## Capabilities and Constraints

- **Backend bất biến (Rule 1):** Không chỉnh sửa source Java trong `backend/src/main/java`; Frontend bám sát DTO, enum trạng thái (`PUBLISHED`, `APPROVED`, `DRAFT`) và mã lỗi từ Spring Boot API (`localhost:8080`).
- **Dữ liệu thật (Rule 14):** Tuyệt đối không dùng mảng mock/fallback cứng; trạng thái rỗng từ DB phải render Empty State chuẩn.
- **Xác thực chất lượng (Rule 2 & 10):** Mọi thay đổi frontend phải vượt qua `npm run verify` (ESLint `--max-warnings 0`, `audit:taste`, `tsc -b`, `vite build`) và `impeccable detect` với 0 lỗi.
- **Toạ độ & Bản đồ:** Vendor chọn vị trí bằng tìm kiếm địa chỉ hoặc ghim trực tiếp trên bản đồ; toạ độ số (`latitude`, `longitude`) lưu ngầm vào dữ liệu, không hiển thị số kỹ thuật lên UI.

## Brand Commitments

- **Tên thương hiệu:** DANASEA
- **Ngôn ngữ truyền tải:** Trực diện, chuẩn vận hành thực tế (fact-first), loại bỏ hoàn toàn văn phong AI sáo rỗng, phụ đề giải nghĩa thừa và thành phần điều hướng trùng lặp.
- **Tài sản hình ảnh:** Sử dụng ảnh/video thật của dịch vụ từ database/fixtures `DB_Demo/` và `frontend/public/images/`.

## Evidence on Hand

- `frontend/` (React 19 + TypeScript + Vite + Tailwind v4) — Web Customer, Vendor, Admin.
- `backend/` (Spring Boot) — REST APIs, VNPay, hold slot Lua/Redis, AI Copilot.
- `DB_Demo/` — Bộ dữ liệu demo chuẩn của dự án.
- `AGENTS.md` & `.agents/rules/harness_verification.md` — Bộ quy chuẩn kỹ thuật và kiểm duyệt 5 repo.
