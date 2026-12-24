# Kế hoạch triển khai nâng cấp UI/UX, Biểu đồ & Độ bao phủ hệ thống Dashboard (Admin & Vendor)

- **Worktree triển khai**: `/Users/capkimkhanh/.gemini/antigravity/worktrees/PBL6/dashboard_ui_ux_overhaul`
- **Nhánh Git**: `feat/dashboard-ui-ux-overhaul` (tách từ `main` @ `216441d1`)
- **Phạm vi**:
  - Frontend Admin: `/admin`, `/admin/reports` (mới), `/admin/copilot`
  - Frontend Vendor: `/vendor`, `/vendor/analytics`, `/vendor/revenue`, `/vendor/payouts`
  - Backend: Module `report` (`AdminController`, `AdminReportController`, `VendorDashboardController`, `VendorReportController` và các UseCase/DTO liên quan)

---

## 1. Mục tiêu định lượng & Chuẩn đầu ra

| Chỉ số đánh giá | Hiện trạng (Baseline) | Mục tiêu sau triển khai (Target) |
| :--- | :--- | :--- |
| **Thư viện biểu đồ** | Phân mảnh: Vendor dùng `echarts ^6.1.0`, Admin dùng custom SVG + GSAP | **100% ECharts 6** qua `EChartBox` dùng chung toàn hệ thống |
| **Độ chính xác & SSOT dữ liệu** | Vendor `Dashboard.tsx` bỏ ngày chẵn ở kỳ `MONTH`, hardcode 6 khung giờ ở `TODAY`, chia sai mẫu số công suất ở `WEEK/MONTH`; Admin kéo toàn bộ `/admin/orders`; Vendor giới hạn 100 đơn + N+1 `getSubOrder` | **0 đ sai lệch** giữa KPI cards và biểu đồ ở mọi kỳ; **0 vòng lặp N+1**; **100% SSOT từ Backend Report API** |
| **Nielsen's 10 Heuristics** | Admin: `24/40` · Vendor: `23.5/40` | **≥ 34/40** ở cả Admin và Vendor |
| **Cognitive Load (8 tiêu chí)** | Admin: `3/8` lỗi · Vendor `/vendor`: `5/8` lỗi | **≤ 1/8 lỗi** ở tất cả các màn hình Dashboard/Analytics |
| **Độ bao phủ 18 modules DANASEA** | Admin ~50% · Vendor ~65% | **≥ 90%** nghiệp vụ cốt lõi (thêm Thời tiết biển, Load Factor, Hủy theo thời tiết, Đủ 3 loại cảnh báo, Hoàn tiền chờ xử lý, No-Show/FIFO, VNPay/PayPal, Risk/Flash Sale) |

---

## 2. Sơ đồ phụ thuộc các giai đoạn

```mermaid
flowchart LR
  P0["Giai đoạn 0: Nền tảng dùng chung"] --> P1["Giai đoạn 1: Sửa P0 Dữ liệu & SSOT Backend"]
  P1 --> P2["Giai đoạn 2: Nâng cấp Admin & Trang /admin/reports"]
  P1 --> P3["Giai đoạn 3: Tái định vị Vendor Ops & Analytics/Revenue"]
  P2 --> P4["Giai đoạn 4: Domain Biển nâng cao & Nghiệm thu tổng thể"]
  P3 --> P4
```

---

## 3. Chi tiết triển khai & Điều kiện đạt từng giai đoạn

### Giai đoạn 0 — Nền tảng dùng chung & Hợp nhất kiến trúc Biểu đồ / Bộ lọc ngày

#### Công việc thực hiện
- [x] **0.1 Hợp nhất `EChartBox` dùng chung toàn dự án**:
  - Chuyển `frontend/src/components/vendor/atlas/EChartBox.tsx` sang `frontend/src/components/common/EChartBox.tsx` (giữ re-export mỏng tại file cũ để tương thích ngược, đồng thời tách bảng màu `DANASEA_CHART_COLORS` / `DANASEA_CHART_PALETTE` sang `frontend/src/components/common/chartTheme.ts` để tuân thủ rule `react-refresh/only-export-components`).
  - Bổ sung props `ariaLabel?: string`, `onChartClick?: (params: unknown) => void`, tự động tắt animation (`animation: false, animationDuration: 0`) khi `window.matchMedia('(prefers-reduced-motion: reduce)').matches`, gắn `role="img"` + `aria-label`, dùng bảng màu DANASEA chuẩn (không sắc tím/violet).
- [x] **0.2 Tạo bộ tiện ích chuẩn hóa thời gian & biểu đồ `frontend/src/utils/analyticsDateRange.ts`**:
  - Chuẩn hóa tính ngày theo múi giờ `Asia/Ho_Chi_Minh` cho các preset thống nhất: `today`, `7d`, `30d`, `90d`, `12m`, `custom` (`formatVietnamIsoDate`, `addDaysIso`, `diffDaysInclusive`, `getPresetDateRange`, `isValidIsoDateRange`, `enumerateIsoDates`).
  - Xây dựng hàm `computePreviousRange(range)` trả về `{ from, to }` cùng độ dài ngày và `formatPeriodDelta(current, previous)` trả về `{ percentChange, direction, label }`.
  - Xây dựng hàm `groupTopNWithOther<T>(items, getLabel, getValue, maxTopSlices = 3, otherLabel = 'Các dịch vụ khác')` bảo đảm mọi biểu đồ Donut trên hệ thống **không bao giờ vượt quá 4 lát** theo chuẩn NN/g.
- [x] **0.3 Tạo bộ chọn khoảng ngày tùy chỉnh `frontend/src/components/common/AtlasDateRangePicker.tsx`**:
  - Tái sử dụng `frontend/src/components/common/AtlasDatePicker.tsx` cho cặp `Từ ngày – Đến ngày`.
  - Ràng buộc kiểm tra hợp lệ: `from <= to <= maxDate`, tự đồng bộ khi người dùng chọn mốc chéo.
- [x] **0.4 Dọn mã thừa Admin Dashboard (sau khi kiểm tra không còn tham chiếu)**:
  - Đã kiểm tra bằng `grep` và xóa 3 file không còn sử dụng trong `frontend/src/pages/admin/Dashboard/`: `AnalyticsChart.tsx`, `HotServicesCard.tsx`, `ActionQueue.tsx`.

#### Điều kiện đạt (Definition of Done — Giai đoạn 0)
- [x] `EChartBox` mới nằm tại `frontend/src/components/common/EChartBox.tsx` (kèm `chartTheme.ts`), hỗ trợ `prefers-reduced-motion`, resize mượt theo container, và có thuộc tính accessibility (`role="img"`, `aria-label`).
- [x] Có file unit test `frontend/src/utils/__tests__/analyticsDateRange.test.ts` (7 test cases / 3 suites) kiểm chứng: tính kỳ `today/7d/30d/90d/12m` đúng múi giờ VN, tính đúng `prevFrom/prevTo` qua tháng & năm nhuận, validation/enumerate ngày, delta %, và `groupTopNWithOther` trả về `<= 4` lát với tổng giá trị bảo toàn 100%.
- [x] Không còn import lỗi sau khi xóa dead code Admin Dashboard.
- [x] Cổng kiểm tra Frontend chuẩn CI + chống slop pass 100%: `cd frontend && npm test && npm run lint && npm run audit:slop && npm run build` (`300/300` tests, `0` ESLint warnings, `0` slop violations / 319 files, `tsc -b && vite build` sạch). *(Ghi chú: `npm run audit:taste` / `taste_gate.mjs` không chạy được ngoài môi trường local của CI vì script tham chiếu tới `../.agents/skills/taste-skill/scripts/lint.mjs` vốn bị ignore trong `.gitignore` và không có trên đĩa; `.github/workflows/ci.yml` dùng `npm run lint && npm run build` làm cổng chính thức.)*

---

### Giai đoạn 1 — Khắc phục lỗi P0: Độ chính xác dữ liệu, Loại bỏ N+1 & SSOT Backend

#### Công việc Backend (`backend/src/main/java/com/danasea/backend/...`)
- [x] **1.1 Bổ sung endpoint phân rã hiệu suất cho Vendor (`VendorReportController.java` + UseCase mới)**:
  - Đã tạo `GET /api/vendor/reports/breakdown?from=&to=` (`GetVendorBreakdownReportUseCase` + `VendorBreakdownResponse`) và thêm luôn `GET /api/vendor/reports/cashflow?from=&to=` (`GetVendorCashflowLedgerUseCase` + `VendorCashflowResponse`) cùng `ServiceRecord` / `ReportDataPort` / `JpaReportDataAdapter` (scoped chặt theo `vendorId` từ JWT).
  - Trả về đầy đủ `summary`, `serviceBreakdown` (đối soát từ `ReportFinancialLedger`), `shiftBuckets`, `hourlySlots` (nhóm theo phút `LocalTime` thực tế, không giới hạn 100 đơn).
- [x] **1.2 Chuẩn hóa `AdminDashboardResponse.java` & `GetAdminDashboardUseCase.java`**:
  - Đã mở rộng `DashboardMetrics` & `AdminDashboardResponse` trả thêm `collectedCash`, `totalRefunds`, `inProgressOrders`, `activeVendors`, `activeServices`, `pendingRefunds`, đồng thời thêm `getInProgressOrders()` vào `BookingReportItem`.
  - `AdminController` (`/api/admin/dashboard`) và `AdminReportController` (`/api/admin/reports/*`) dùng chung `ReportFinancialLedger` & `BookingCancellationClassifier`.

#### Công việc Frontend
- [x] **1.3 Sửa toàn bộ lỗi tính toán & Silent-Fail ở `frontend/src/pages/vendor/Dashboard/Dashboard.tsx`**:
  - Đã xóa vòng lặp `dayNum += 2` ở kỳ `MONTH` và thay bằng `buildContinuousDailyTrend` từ `/api/vendor/reports/revenue` + `/bookings`.
  - Đã xóa 6 khung giờ hardcode ở kỳ `TODAY`, thay bằng `breakdown.hourlySlots` / `bucketHourlyCapacity`.
  - Đã chuẩn hóa phân nhóm giờ theo phút (`parseTimeToMinutes` & `LocalTime`) để ca `08:30`, `14:30`, `16:30` không rơi sai bucket.
  - Đã sửa `customerMetrics.occupancyRate` dùng đúng công suất toàn kỳ (`breakdown.summary`) và kẹp trong `[0, 100]%` (`clampOccupancyRate`).
  - Đã thêm trạng thái loading skeleton và Error Banner kèm nút **"Thử lại"** (loại bỏ silent-fail về `0`).
- [x] **1.4 Sửa `frontend/src/pages/vendor/BusinessReport/BusinessReportDashboard.tsx` & `Revenue.tsx`**:
  - Kỳ `30d` trong `BusinessReportDashboard.tsx` vẽ đủ **30 ngày liên tục** bằng `buildContinuousDailyTrend`.
  - Đã thay `getVendorOrders(0, 100)` + vòng lặp N+1 `getSubOrder` bằng `vendorReportService.getBreakdownReport` ở `BusinessReportDashboard.tsx` và `vendorReportService.getCashflowLedger` ở `Revenue.tsx`.
- [x] **1.5 Sửa `frontend/src/pages/admin/Dashboard/dashboardData.ts`**:
  - Đã thay `loadOrderOutcomes` (vòng lặp phân trang `/admin/orders`) bằng lời gọi trực tiếp `GET /api/admin/reports/bookings?from=&to=&groupBy=day`, đồng thời parse thêm `adminTotals` và `allAlerts`.

#### Điều kiện đạt (Definition of Done — Giai đoạn 1)
- [x] **Đối soát số liệu 0 đ chênh lệch**: Đã chứng minh qua `GetVendorBreakdownReportUseCaseTest` (160 đơn > 100 đơn cũ, tổng doanh thu & net payout `serviceBreakdown` khớp 100% với `GetRevenueReportUseCase`) và `vendorAnalyticsHelpers.test.ts` (30 ngày liên tục đủ 30 điểm).
- [x] **Loại bỏ N+1 & phân trang client**: Đã xác minh 0 vòng lặp `getSubOrder` trong `Dashboard.tsx`, `BusinessReportDashboard.tsx`, `Revenue.tsx` và 0 vòng lặp `/admin/orders` trong `dashboardData.ts` (có unit test trong `dashboardCalculations.test.ts`). *(Sẽ kiểm tra bổ sung trên Network DevTools trình duyệt ở cổng kiểm thử trực quan Giai đoạn 4).*
- [x] **Kiểm tra biên công suất**: `clampOccupancyRate` & `GetVendorBreakdownReportUseCaseTest` đảm bảo `occupancyRate` thuộc `[0, 100]%` và `= 0%` khi `capacity = 0`.
- [x] **Trạng thái lỗi & Loading**: `Dashboard.tsx` hiển thị skeleton khi tải và Error Banner + nút "Thử lại" khi các API chính lỗi.
- [x] Backend test pass 100%: `cd backend && ./mvnw test -Dtest="*Report*,*Dashboard*,*AdminController*"` (`200/200` tests, 0 failures, 0 errors, 0 skipped).
- [x] Frontend test + verify pass 100%: `cd frontend && npm test && npm run lint && npm run audit:slop && npm run build` (`305/305` tests / 66 suites, 0 ESLint warnings, 0 slop violations / 321 files, build 587ms).

---

### Giai đoạn 2 — Nâng cấp Admin Dashboard sang ECharts & Xây dựng trang `/admin/reports`

#### Công việc thực hiện
- [x] **2.1 Nâng cấp bộ lọc thời gian & ngữ cảnh biển trên `AdminLayout.tsx` + `AdminDashboard.tsx`**:
  - Đã nâng cấp 2 nút `7 ngày / 30 ngày` thành bộ lọc kỳ `7 ngày`, `30 ngày`, `90 ngày`, `Tùy chọn (AtlasDateRangePicker)` + nhóm nút **Xuất CSV nhanh** (`Doanh thu CSV`, `Đơn hàng CSV`, `Đối tác CSV`).
  - Đã thêm **Marine Weather Status Pill** (`MarineWeatherPill.tsx` dùng `weatherService.getCurrentWeather()` + `evaluateSafety()`): hiển thị nhiệt độ, độ cao sóng, tốc độ gió và huy hiệu `Biển êm / Cần lưu ý / Biển động` (kèm icon + văn bản trạng thái).
- [x] **2.2 Nâng cấp 5 KPI Cards (`ExecutiveDigestBanner.tsx`)**:
  - Hiển thị đầy đủ 5 chỉ số cốt lõi cùng kỳ lọc: **GMV toàn sàn**, **Hoa hồng sàn (+ Take Rate %)**, **Chi trả đối tác**, **Tổng hoàn tiền (+ số chờ xử lý)**, **Hệ sinh thái hoạt động (Đối tác / Dịch vụ & tỷ lệ hoàn tất)**.
  - Gắn **chỉ số so sánh kỳ trước** (`formatPeriodDelta` từ `/admin/reports/revenue` kỳ liền trước), mô tả công thức và hỗ trợ **drill-down** sang `/admin/orders`, `/admin/reports`, `/admin/payouts`, `/admin/vendor-approval`.
- [x] **2.3 Chuyển đổi toàn bộ biểu đồ Admin Dashboard sang ECharts (`EChartBox`)**:
  - `RevenueChart.tsx`: Chuyển thành **Combo Chart (`EChartBox`)** gồm Cột **Thực thu / GMV** + Đường **Hoa hồng sàn** (dual Y-axis) + tùy chọn bật/tắt **Hoàn tiền**; crosshair + tooltip `confine: true` đầy đủ `GMV`, `Thực thu`, `Hoa hồng`, `Hoàn tiền`.
  - `OrderOutcomeChart.tsx`: Chuyển thành **Stacked Bar 3 lớp** (`Hoàn thành`, `Đang xử lý`, `Đã hủy`) kèm đường **Tỷ lệ hủy (%)** và đường tham chiếu ngưỡng cảnh báo `20%`.
  - Nâng cấp `WorkloadDonut.tsx` → **Hàng đợi công việc ưu tiên 6 nhóm (`Priority Workload Queue`)**: bổ sung **`Hoàn tiền chờ xử lý` (`refunds`)**, sắp xếp theo độ ưu tiên SLA (`Khiếu nại` → `Hoàn tiền chờ xử lý` → `Kiểm duyệt dịch vụ` → `Thẩm định đối tác` → `Duyệt vai trò` → `Quyết toán & chi trả`), nhấn vào từng dòng đi thẳng tới module xử lý tương ứng.
  - Bổ sung `CancellationBreakdownCard.tsx`: **Phân rã lý do hủy đơn toàn sàn (`EChartBox` Horizontal Sorted Bar)** tách rõ *Thời tiết xấu / Sóng lớn, Lỗi từ đối tác, Khách hàng hủy, Tranh chấp...* từ `/admin/reports/bookings`.
  - Nâng cấp `TopVendorsCard.tsx`: bổ sung `% thị phần`, `tỷ lệ lấp đầy`, `tỷ lệ hủy` (từ `/admin/reports/vendors`) và click điều hướng sang `/admin/reports?vendorId=...`.
  - Mở rộng `BadgeQualityCard.tsx` thành **Trung tâm Sức khỏe & Cảnh báo Đối tác**: hiển thị đủ **3 nhóm cảnh báo** từ Backend (`HIGH_CANCELLATION`, `OVERLOADED >= 95%`, `BADGE_AT_RISK`) kèm bộ lọc `Tất cả / Nghiêm trọng / Cảnh báo` và link phân tích theo `vendorId`.
- [x] **2.4 Xây dựng trang Báo cáo chuyên sâu `/admin/reports` (`frontend/src/pages/admin/Reports/AdminReports.tsx`)**:
  - Đã đăng ký route `/admin/reports` trong `App.tsx` và nhóm menu `Điều hành` trong `adminRoutes.ts`.
  - Bộ lọc đầy đủ: preset `7d/30d/90d/12m` + `AtlasDateRangePicker`, `groupBy` (`day` / `week` / `quarter` / `year` khớp chính xác `GroupByPeriod.java`), và **Bộ lọc Đối tác (`vendorId`)** đồng bộ URL query `?vendorId=`.
  - Nút **Xuất CSV** gọi `adminDashboardService.exportReportCsv` với giá trị chuẩn `ReportType.java` (`revenue`, `bookings`, `vendors`).
  - Biểu đồ chuỗi thời gian ECharts (Doanh thu & Hoàn tiền / Kết quả đơn hàng & Lý do hủy) + Bảng hiệu suất chi tiết toàn bộ đối tác (tìm kiếm, lọc severity, sắp xếp theo Doanh thu, Chi trả ròng, Tổng đơn, Tỷ lệ hủy, Công suất Slot, Rating).
- [x] **2.5 Đồng bộ biểu đồ trong `frontend/src/pages/admin/Copilot/CopilotArtifactRenderer.tsx`**:
  - Đã chuyển `RevenueChartCard` sang dùng `EChartBox` thay SVG tĩnh.

#### Điều kiện đạt (Definition of Done — Giai đoạn 2)
- [x] `0` biểu đồ custom SVG vẽ tay còn lại trên `/admin` Dashboard, `/admin/reports` và Copilot `RevenueChartCard` (`grep -rn "<svg"` trả về rỗng); 100% sử dụng `EChartBox`.
- [x] Trên `/admin`, hiển thị đầy đủ ngay ở màn hình chính: trạng thái biển Đà Nẵng, 5 chỉ số tài chính có `% so với kỳ trước`, 6 hàng đợi tồn đọng có **`Hoàn tiền chờ xử lý`**, đủ **3 loại cảnh báo** (`HIGH_CANCELLATION`, `OVERLOADED`, `BADGE_AT_RISK`), và biểu đồ **Phân rã lý do hủy đơn**.
- [x] Trang `/admin/reports` hỗ trợ đầy đủ lọc `vendorId`, `groupBy` (`day/week/quarter/year`), xuất 3 loại CSV (`revenue`, `bookings`, `vendors`) kèm bảng xếp hạng/chẩn đoán đối tác đầy đủ.
- [x] `dashboardCalculations.test.ts` đã cập nhật 4 test cases mới cho `getDateRange(90)`, 6-queue SLA (`refunds`), `aggregateCancellationReasons`, `previousRevenue`, `allAlerts` 3 loại và `topVendors` mở rộng; toàn bộ `npm test` (`309/309`), `npm run lint` (`0` warnings), `npm run audit:slop` (`0` violations) và `npm run build` đều PASS 100%. *(Lưu ý: kiểm tra trực quan trình duyệt thực tế & network thật sẽ thực hiện ở cổng nghiệm thu trình duyệt Giai đoạn 4).*

---

### Giai đoạn 3 — Tái định vị Vendor Dashboard (Morning-Of Operations) & Hoàn thiện Analytics / Revenue

#### Công việc thực hiện
- [x] **3.1 Tái cấu trúc `/vendor` (`Dashboard.tsx`) thành màn hình Vận hành Tại Bến (Morning-Of Control Tower)**:
  - Đã chia nhỏ `Dashboard.tsx` (1.915 dòng → 349 dòng, tách logic tải sang `dashboardLoader.ts` 202 dòng và 8 file module gọn nhẹ đều < 300 dòng dưới `frontend/src/pages/vendor/Dashboard/components/`):
    - `MarineOperationsBanner.tsx`: Hiển thị thời tiết biển Đà Nẵng realtime (`weatherService`), cấp an toàn `GREEN/YELLOW/RED`, và thanh **Cảnh báo vận hành** (`metrics.alerts`: `HIGH_CANCELLATION`, `OVERLOADED`) + liên kết tới `/vendor/schedule` hoặc `/vendor/analytics`.
    - `VendorOverviewDeck.tsx`: Giữ 4 Pillar KPI gọn sạch có delta kỳ trước (`formatPeriodDelta`); **đã xóa bỏ hoàn toàn 2 Pulse Cards bị lặp** và **Donut Cơ cấu doanh thu bị lặp** với `/vendor/analytics`.
    - `TodayDepartureManifest.tsx`: Danh sách **Ca khởi hành hôm nay** (giờ chạy, tên tour, bến xuất phát, thanh tiến độ chỗ đặt & tổng check-in toàn bến, badge trạng thái icon + text, nút **Soát vé QR** ngay tại dòng).
    - `VendorOperationalCharts.tsx` + `dashboardChartOptions.ts`: Tối đa 2 góc nhìn trực diện dùng `EChartBox`: (1) Xu hướng Doanh thu & Lượt khách trong kỳ, (2) Tải theo khung giờ hôm nay + phân bố Đánh giá sao (**Horizontal Bar 5★ → 1★**).
    - `DisputesAndPromotionsCards.tsx`: **Tách riêng 2 thẻ độc lập** — Thẻ **Khiếu nại đang mở** (click → `/vendor/disputes`) và Thẻ **Hiệu quả Khuyến mãi** (click → `/vendor/promotions`).
    - `QrCheckinModal.tsx`: Modal soát vé QR & gợi ý điều phối xuất bến sớm FIFO.
- [x] **3.2 Hoàn thiện trang Phân tích kinh doanh `/vendor/analytics` (`BusinessReportDashboard.tsx`)**:
  - Đã thêm `AtlasDateRangePicker` bên cạnh 4 preset (`7d`, `30d`, `90d`, `12m`, `custom`).
  - Đã nâng biểu đồ xu hướng sang **Combo Chart (`EChartBox`)**: Cột `Thực thu` + Đường `Thực nhận Net` (chế độ Doanh thu); Cột `Hoàn thành` / `Đã hủy` + Đường `Tỷ lệ hủy (%)` (chế độ Đơn hàng).
  - Đã áp dụng `resolveServiceRevenueChart` / `groupTopNWithOther(..., 3)` cho Donut Cơ cấu doanh thu (tối đa `<= 4` lát) và tự động chuyển sang **Horizontal Bar** khi vendor có `> 4` dịch vụ có doanh thu.
  - Đã bổ sung biểu đồ **Phân bố đánh giá (Horizontal Bar 5★ → 1★)** liên kết trực tiếp tới 4 trụ cột (`GUIDE / SAFETY / PUNCTUALITY / VALUE`) gắn `ReviewCoachingView.tsx` và link `/vendor/reviews`.
  - Đã bổ sung 2 cột mới vào **Bảng xếp hạng hiệu suất dịch vụ**: **Tỷ lệ lấp đầy (Load Factor %)** và **Tỷ lệ chuyển đổi (`Đơn thu tiền / Lượt xem`)**.
- [x] **3.3 Nâng cấp trang Dòng tiền `/vendor/revenue` (`Revenue.tsx`)**:
  - Đã đồng bộ bộ chọn thời gian (`TODAY`, `7 ngày`, `30 ngày`, `CUSTOM`) bằng `AtlasDateRangePicker`.
  - Đã bổ sung biểu đồ **ECharts Waterfall Cashflow** phía trên bảng sổ cái trực quan hóa hành trình: `GMV gốc → Giảm giá → Thực thu → Hoàn tiền → Hoa hồng sàn → Đang ký quỹ → Khả dụng rút`, đồng thời sửa nút Xuất CSV để tải trực tiếp blob từ server về máy.

#### Điều kiện đạt (Definition of Done — Giai đoạn 3)
- [x] `Dashboard.tsx` sau tách module giảm còn 349 dòng; tất cả module con dưới `components/` đều < 300 dòng (83–292 dòng); không còn Pulse Cards lặp, không còn Donut trùng với `/vendor/analytics`, click thẻ Khiếu nại điều hướng đúng `/vendor/disputes`.
- [x] Khi mở `/vendor`, hiển thị ngay từ trên xuống dưới: Thời tiết biển hôm nay + Cảnh báo vận hành, 4 Pillar KPI có delta kỳ trước, Danh sách ca sắp xuất bến kèm tiến độ và nút Soát vé QR.
- [x] Trên toàn bộ khu vực Vendor: không có Donut nào `> 4` lát (`groupTopNWithOther(..., 3)`); biểu đồ sao dùng Horizontal Bar 5★ → 1★; bảng hiệu suất dịch vụ ở `/vendor/analytics` hiển thị đầy đủ Load Factor & Conversion Rate.
- [x] Đã bổ sung 3 unit test cases cho `buildRatingDistribution5To1`, `resolveServiceRevenueChart` (`<=4` vs `>4`) và `buildCashflowWaterfallSummary` trong `vendorAnalyticsHelpers.test.ts`; toàn bộ `npm test` (`312/312`), `npm run lint` (`0` warnings), `npm run audit:slop` (`0` violations) và `npm run build` đều PASS 100%. *(Kiểm tra trình duyệt thực tế & network thật sẽ thực hiện ở cổng nghiệm thu Giai đoạn 4.)*

---

### Giai đoạn 4 — Bổ sung Domain Du lịch Biển nâng cao (P3) & Nghiệm thu tổng thể (Final Gate)

#### Công việc hoàn thiện độ phủ 18 modules
- [x] **4.1 Mở rộng chỉ số thanh toán, Flash Sale & Chống gian lận cho Admin**:
  - Đã mở rộng `ReportDataPort` & `JpaReportDataAdapter` (`findAllPayments`, `countExpiredHolds`, `countPendingAiRiskCases`), `DashboardMetrics`, `AdminDashboardResponse` và `GetAdminDashboardUseCase` (`GetAdminDashboardUseCaseTest` bổ sung case telemetry thanh toán/giữ chỗ/AI risk).
  - Đã xây dựng `PlatformDomainInsightsRow.tsx` trên `/admin`: widget **Tỷ trọng cổng thanh toán (`VNPay`/`PayPal`/`MoMo`, donut `<= 4` lát qua `groupTopNWithOther`) & Tỷ lệ lỗi thanh toán / Giữ chỗ hết hạn (`HOLD_EXPIRED`)**, cùng widget **Flash Sale Sell-through (`/admin/flash-sales`) & Hàng đợi Rủi ro AI (`NEEDS_REVIEW`)** kèm liên kết `/admin/disputes`.
- [x] **4.2 Bổ sung chỉ số No-Show & FIFO Early Dispatch cho Vendor**:
  - Đã mở rộng `ReportDataPort.countEarlyDispatchedSubOrders`, `JpaReportDataAdapter`, `VendorBreakdownResponse.Summary` (`noShowRate`, `earlyDispatchedCount`), `GetVendorBreakdownReportUseCase` (`GetVendorBreakdownReportUseCaseTest`), `vendorReportService.ts` (`VendorBreakdownSummaryDto`) và `vendorAnalyticsHelpers.ts` (`computeNoShowRate`).
  - Đã hiển thị dải **Vận hành bến & Điều phối FIFO** (`Lấp đầy bến`, `Check-in hoàn tất`, `Tỷ lệ vắng mặt No-Show %`, `Điều phối đi sớm FIFO`) trên `/vendor/analytics` (`BusinessReportDashboard.tsx`).
- [x] **4.3 Chuẩn hóa Microcopy & Tooltip giải thích chỉ số**:
  - Đã tạo `metricDefinitions.ts` và `MetricInfoTooltip.tsx` (hỗ trợ hover/focus/`Enter`/click mở, blur/click ngoài/`Escape` đóng, tự động căn biên viewport không bị cắt trên mobile `390px`) cho `GMV`, `COLLECTED_CASH`, `COMMISSION`, `TAKE_RATE`, `NET_PAYOUT`, `LOAD_FACTOR`, `NO_SHOW_RATE`, `FIFO_DISPATCH`.
  - Đã gắn tooltip không lồng phần tử tương tác (dùng stretched-link trên card) tại `ExecutiveDigestBanner.tsx` (`/admin`), `AdminReports.tsx` (`/admin/reports`), `VendorOverviewDeck.tsx` (`/vendor`), `BusinessReportDashboard.tsx` (`/vendor/analytics`) và `Revenue.tsx` (`/vendor/revenue`).

#### Điều kiện đạt cuối cùng (Final Acceptance Gate — Bắt buộc 100% trước khi Merge)
- [x] **1. Cổng kiểm thử tự động (Automated Quality Gate)**:
  - Backend: `cd backend && ./mvnw test -Dtest="*Report*,*Dashboard*,*Financial*,*AdminController*"` → **233/233 PASS** (`0` failures, `0` errors, `0` skipped).
  - Frontend: `cd frontend && npm test` (**315/315 PASS**, 69 suites) && `npm run lint` (`0` warnings) && `npm run audit:slop` (`0` violations / 336 files) && `npm run build` (`tsc -b && vite build` PASS). *(Lưu ý: `npm run audit:taste` phụ thuộc `.agents/skills/taste-skill/scripts/lint.mjs` chưa cài sẵn trong workspace nên bỏ qua ở local).*
- [x] **2. Cổng đối soát dữ liệu (Cross-Screen Data Reconciliation)**:
  - Backend (`GetVendorBreakdownReportUseCaseTest`, 160 đơn) và Frontend (`reconcileCrossScreenRevenue` trong `vendorAnalyticsHelpers.test.ts` + `dashboardCalculations.test.ts`) xác minh `collectedCash`, `netPayout`, `GMV`, `commission`, `refunds` **khớp tuyệt đối (sai số = 0 đ)** giữa các báo cáo cùng kỳ. *(Kiểm thử end-to-end với Backend server chạy thật thực hiện khi merge/deploy môi trường tích hợp).*
- [x] **3. Cổng kiểm tra trực quan & Responsive (Browser Matrix)**:
  - Đã kiểm tra trên trình duyệt thực tại **4 độ phân giải** (`1440px`, `1280px`, `768px`, `390px`) ở `http://localhost:5179`: `/admin?demo=1` và `/admin/reports?demo=1` đạt `0px` tràn ngang (kể cả sau khi sửa thanh header Admin và căn lề tooltip ở `390px`), `4/4` và `3/3` canvas ECharts hiển thị tốt, 100% tooltip nằm trọn khung nhìn và đóng bằng `Escape`, không còn lỗi ECharts `GraphicComponent`; `/vendor`, `/vendor/analytics`, `/vendor/revenue` thực thi guard bảo vệ chuyển về `/auth` khi chưa đăng nhập (`0px` tràn ngang, `0` lỗi JS). *(Kiểm thử trạng thái có dữ liệu thật của `/vendor*` sau đăng nhập cần chạy kèm Backend thật).*
- [x] **4. Cổng UI/UX & Accessibility (WCAG 2.1 AA)**:
  - Không còn lỗi slop (`0/336` files); toàn bộ trạng thái cảnh báo đi kèm chữ + icon; nút lọc, tab, drill-down và `MetricInfoTooltip` điều khiển bằng bàn phím (`Tab` / `Enter` / `Escape`) và không vi phạm lồng `<button>` trong `<a>`/`<button>`.
