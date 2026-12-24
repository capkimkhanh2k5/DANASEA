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
- [ ] **1.1 Bổ sung endpoint phân rã hiệu suất cho Vendor (`VendorReportController.java` + UseCase mới)**:
  - Tạo endpoint `GET /api/vendor/reports/breakdown?from=&to=` (scoped chặt theo `vendorId` từ JWT).
  - Trả về 2 mảng đã tổng hợp từ DB (không giới hạn 100 đơn):
    1. `serviceBreakdown`: `serviceId`, `serviceName`, `status`, `revenue` (collectedCash), `netPayout`, `paidOrderCount`, `cancelledCount`, `cancellationRate`, `bookedSeats`, `totalCapacity`, `occupancyRate`, `viewCount`, `avgRating`, `ratingCount`, `conversionRate`, `noShowCount`, `earlyDispatchCount`.
    2. `timeSlotBreakdown`: nhóm theo khung giờ khởi hành thực tế (và bucket `Sáng / Trưa / Chiều-Tối`), gồm `slotLabel`, `orders`, `revenue`, `bookedSeats`, `totalCapacity`, `occupancyRate`.
- [ ] **1.2 Chuẩn hóa `AdminDashboardResponse.java` & `GetAdminDashboardUseCase.java`**:
  - Mở rộng `AdminDashboardResponse` trả thêm các chỉ số đã có sẵn hoặc dễ tổng hợp từ `ReportDataPort`: `totalGmv`, `collectedCash`, `totalCommission`, `totalNetPayout`, `totalRefunds`, `activeVendors`, `activeServices`, `pendingRefunds`, `inProgressOrders` (bổ sung cho `newOrders`, `completedOrders`, `cancelledOrders`).
  - Bảo đảm `AdminController` (`/api/admin/dashboard`) và `AdminReportController` (`/api/admin/reports/bookings`, `/revenue`, `/vendors`) dùng chung nguồn `ReportFinancialLedger` & `BookingCancellationClassifier`.

#### Công việc Frontend
- [ ] **1.3 Sửa toàn bộ lỗi tính toán & Silent-Fail ở `frontend/src/pages/vendor/Dashboard/Dashboard.tsx`**:
  - Xóa vòng lặp `dayNum += 2` ở kỳ `MONTH` (thay bằng dữ liệu ngày liên tục từ `/api/vendor/reports/revenue`).
  - Xóa 6 khung giờ hardcode ở kỳ `TODAY`; thay bằng các ca khởi hành thực tế trong ngày từ slots/breakdown.
  - Sửa logic phân nhóm `HOURLY`: tính theo tổng phút (`hour * 60 + minute`) để ca `08:30`, `14:30`, `16:30` không bị rơi sai bucket.
  - Sửa `customerMetrics.occupancyRate` ở kỳ `WEEK` và `MONTH`: chia cho **tổng capacity của toàn khoảng ngày** (lấy từ breakdown/slots trong kỳ), tuyệt đối không chia cho capacity của riêng hôm nay.
  - Thêm Loading Skeleton cho các thẻ KPI & biểu đồ + Error Banner có nút **"Thử lại"** (xóa bỏ silent-fail `.catch(() => 0)`).
- [ ] **1.4 Sửa `frontend/src/pages/vendor/BusinessReport/BusinessReportDashboard.tsx` & `Revenue.tsx`**:
  - Sửa kỳ `30d` trong `BusinessReportDashboard.tsx`: vẽ đủ **30 điểm dữ liệu theo ngày** thay vì gom 4 tuần làm mất 2 ngày.
  - Thay thế `vendorOrderService.getVendorOrders(0, 100)` + vòng lặp 100 request `vendorOrderService.getSubOrder(so.id)` bằng endpoint `GET /api/vendor/reports/breakdown` ở `BusinessReportDashboard.tsx`.
  - Xóa vòng lặp N+1 `getSubOrder` ở `Revenue.tsx` (hoặc dùng API phân trang sổ cái từ backend nếu `getVendorOrders` chưa đủ trường `commissionAmount`/`vendorPayoutAmount`).
- [ ] **1.5 Sửa `frontend/src/pages/admin/Dashboard/dashboardData.ts`**:
  - Thay thế hàm `loadOrderOutcomes` (đang chạy vòng lặp phân trang kéo toàn bộ `/admin/orders` về client) bằng lời gọi trực tiếp `GET /api/admin/reports/bookings?from=&to=&groupBy=day`.

#### Điều kiện đạt (Definition of Done — Giai đoạn 1)
- [ ] **Đối soát số liệu 0 đ chênh lệch**: Tổng doanh thu chuỗi thời gian trên biểu đồ khớp chính xác 100% với KPI Tổng doanh thu trên cả Admin và Vendor ở mọi kỳ (`TODAY`, `7d`, `30d`, `90d`, `12m`), kể cả trong kịch bản test có **> 150 đơn hàng** (vượt ngưỡng 100 đơn cũ).
- [ ] **Kiểm tra Network**: Mở DevTools khi vào `/vendor/analytics` và `/admin` chỉ phát sinh các request báo cáo tổng hợp (`<= 10` request), **0** vòng lặp `getSubOrder` N+1 và **0** vòng lặp phân trang `/admin/orders`.
- [ ] **Kiểm tra biên công suất**: `occupancyRate` luôn thuộc `[0, 100]%` khi `totalCapacity > 0` và `= 0%` khi `totalCapacity === 0` ở cả `TODAY`, `WEEK`, `MONTH`.
- [ ] **Kiểm tra trạng thái lỗi**: Giả lập API lỗi 500 trên `/vendor` → hiển thị rõ thông báo lỗi + nút "Thử lại", không hiển thị giả `0 đ`.
- [ ] Backend test pass 100%: `cd backend && mvn test -Dtest="*Report*,*Dashboard*,*AdminController*"`.
- [ ] Frontend test + verify pass 100%: `cd frontend && npm test && npm run lint && npm run audit:slop && npm run build`.

---

### Giai đoạn 2 — Nâng cấp Admin Dashboard sang ECharts & Xây dựng trang `/admin/reports`

#### Công việc thực hiện
- [ ] **2.1 Nâng cấp bộ lọc thời gian & ngữ cảnh biển trên `AdminLayout.tsx` + `AdminDashboard.tsx`**:
  - Thay 2 nút cứng `7 ngày / 30 ngày` bằng thanh chọn chuẩn: `7 ngày`, `30 ngày`, `90 ngày`, và `Tùy chọn (AtlasDateRangePicker)` + nút **Xuất CSV nhanh**.
  - Thêm **Marine Weather Status Pill** trên header Admin Dashboard (từ `weatherService.getCurrentWeather()` + `evaluateSafety()`): hiển thị nhiệt độ, độ cao sóng, tốc độ gió và huy hiệu `Biển êm / Cần lưu ý / Biển động` (luôn kèm icon + text, không chỉ dùng chấm màu).
- [ ] **2.2 Nâng cấp 4 KPI Cards (`ExecutiveDigestBanner.tsx`)**:
  - Hiển thị đầy đủ 5 chỉ số cốt lõi (hoặc 4 thẻ chính + sub-metric rõ ràng): **GMV toàn sàn**, **Hoa hồng thực thu (+ Take Rate %)**, **Tiền chi trả đối tác**, **Tổng Hoàn tiền**, **Hệ sinh thái (Active Vendors / Services)** — lấy từ cùng kỳ lọc (không phụ thuộc `adminAiService` cho số liệu vận hành).
  - Gắn **chỉ số so sánh kỳ trước** (`+X% so với kỳ trước`), tooltip giải thích công thức tính, và hỗ trợ click **drill-down** sang `/admin/orders` hoặc `/admin/payouts`.
- [ ] **2.3 Chuyển đổi toàn bộ biểu đồ Admin Dashboard sang ECharts (`EChartBox`)**:
  - `RevenueChart.tsx`: Chuyển thành **Combo Chart (ECharts)** gồm Cột **Thực thu / GMV** + Đường **Hoa hồng sàn** + tùy chọn bật/tắt **Hoàn tiền**; crosshair dọc; tooltip đầy đủ `GMV`, `Thực thu`, `Hoa hồng`, `Hoàn tiền`.
  - `OrderOutcomeChart.tsx`: Chuyển thành **Stacked Bar 3 lớp** (`Hoàn thành`, `Đang xử lý`, `Đã hủy`) kèm **Line phụ hoặc Badge Tỷ lệ hủy (%)** và đường tham chiếu ngưỡng cảnh báo `20%`.
  - Thay `WorkloadDonut.tsx` → **Priority Workload Queue (Horizontal Bar / Action List 6 nhóm)**: bổ sung **`Hoàn tiền chờ xử lý` (`refunds`)**, sắp xếp theo độ khẩn cấp (`Khiếu nại` → `Hoàn tiền` → `Dịch vụ` → `Đối tác` → `Vai trò` → `Quyết toán`), nhấn vào từng dòng đi thẳng tới màn hình xử lý tương ứng.
  - Bổ sung card **Phân rã lý do hủy toàn sàn (ECharts Horizontal Sorted Bar)** ngay trên Dashboard chính (tách rõ *Thời tiết xấu, Lỗi đối tác, Khách hủy, Quá hạn thanh toán...* từ `/admin/reports/bookings`).
  - Nâng cấp `TopVendorsCard.tsx`: bổ sung `% thị phần` bằng số, `tỷ lệ lấp đầy`, `tỷ lệ hủy` (từ `/admin/reports/vendors`) và click để mở `/admin/reports?vendorId=...`.
  - Mở rộng `BadgeQualityCard.tsx` thành **Trung tâm Sức khỏe & Cảnh báo Đối tác**: hiển thị đủ **3 nhóm cảnh báo** từ Backend (`HIGH_CANCELLATION`, `OVERLOADED >= 95%`, `BADGE_AT_RISK`) kèm bộ lọc `Tất cả / Nghiêm trọng (CRITICAL) / Cảnh báo (WARNING)`.
- [ ] **2.4 Xây dựng trang Báo cáo chuyên sâu `/admin/reports` (`frontend/src/pages/admin/Reports/AdminReports.tsx`)**:
  - Đăng ký route `/admin/reports` trong `App.tsx` và nhóm menu `Điều hành` trong `adminRoutes.ts`.
  - Bộ lọc đầy đủ: `AtlasDateRangePicker`, `groupBy` (`day` / `week` / `month`), **Bộ lọc Đối tác (`vendorId`)**.
  - Nút **Xuất CSV** gọi `adminDashboardService.exportReportCsv` cho cả 3 loại (`revenue`, `booking`, `vendor`).
  - Biểu đồ chuỗi thời gian ECharts (Doanh thu & Hoàn tiền / Đơn hàng & Lý do hủy) + Bảng hiệu suất chi tiết toàn bộ đối tác (tìm kiếm, sắp xếp theo Doanh thu, Tỷ lệ hủy, Công suất Slot, Rating, Mức độ cảnh báo).
- [ ] **2.5 Đồng bộ biểu đồ trong `frontend/src/pages/admin/Copilot/CopilotArtifactRenderer.tsx`**:
  - Chuyển `RevenueChartCard` sang dùng `EChartBox` thay SVG tĩnh.

#### Điều kiện đạt (Definition of Done — Giai đoạn 2)
- [ ] 0% biểu đồ custom SVG vẽ tay còn lại trên `/admin` Dashboard; 100% sử dụng `EChartBox`.
- [ ] Trên `/admin`, người dùng nhìn thấy trong 5 giây đầu: trạng thái biển Đà Nẵng, 5 chỉ số tài chính có `% so với kỳ trước`, 6 hàng đợi tồn đọng có **`Hoàn tiền`**, đủ **3 loại cảnh báo** (`HIGH_CANCELLATION`, `OVERLOADED`, `BADGE_AT_RISK`), và biểu đồ **Lý do hủy theo thời tiết**.
- [ ] Trang `/admin/reports` hoạt động đầy đủ: lọc được theo từng `vendorId`, đổi được `groupBy` (`day/week/month`), tải xuống 3 loại file `.csv` không lỗi ký tự tiếng Việt.
- [ ] `dashboardCalculations.test.ts` cập nhật và thêm test mới cho `HIGH_CANCELLATION` / `OVERLOADED` / `refunds` / delta calculation đều pass; `cd frontend && npm test && npm run lint && npm run audit:slop && npm run build` pass 100%.

---

### Giai đoạn 3 — Tái định vị Vendor Dashboard (Morning-Of Operations) & Hoàn thiện Analytics / Revenue

#### Công việc thực hiện
- [ ] **3.1 Tái cấu trúc `/vendor` (`Dashboard.tsx`) thành màn hình Vận hành Tại Bến (Morning-Of Control Tower)**:
  - Chia nhỏ `Dashboard.tsx` (hiện 2.225 dòng) thành các component chuyên biệt gọn nhẹ (< 300 dòng/file) trong `frontend/src/pages/vendor/Dashboard/components/`:
    - `MarineOperationsBanner.tsx`: Hiển thị thời tiết biển Đà Nẵng realtime (`weatherService`), cấp an toàn `GREEN/YELLOW/RED`, và thanh **Cảnh báo vận hành** (`metrics.alerts`: `HIGH_CANCELLATION`, `OVERLOADED`) + liên kết tới `/vendor/schedule`.
    - `VendorOverviewDeck.tsx`: Giữ 4 Pillar KPI gọn sạch có delta kỳ trước; **xóa bỏ hoàn toàn 2 Pulse Cards bị lặp**; **xóa bỏ Donut Cơ cấu doanh thu bị lặp** với `/vendor/analytics`.
    - `TodayDepartureManifest.tsx`: Danh sách **Ca khởi hành hôm nay** (giờ chạy, tên tour, bến xuất phát, thanh tiến độ `đã check-in / đã đặt / tổng chỗ`, badge trạng thái `Đang chạy / Sắp chạy / Kín chỗ`, nút **Soát vé QR** mở modal ngay tại dòng).
    - `VendorOperationalCharts.tsx`: Tối đa 2 góc nhìn trực diện không rối tab: (1) Xu hướng Doanh thu & Lượt khách trong kỳ, (2) Tải theo khung giờ hôm nay + phân bố Đánh giá sao (**Horizontal Bar 5★ → 1★**).
    - **Tách riêng 2 thẻ bị ghép sai**: Thẻ **Khiếu nại đang mở** (click → `/vendor/disputes`) và Thẻ **Hiệu quả Khuyến mãi** (click → `/vendor/promotions`).
- [ ] **3.2 Hoàn thiện trang Phân tích kinh doanh `/vendor/analytics` (`BusinessReportDashboard.tsx`)**:
  - Thêm bộ lọc `AtlasDateRangePicker` bên cạnh 4 preset (`7d`, `30d`, `90d`, `12m`).
  - Nâng biểu đồ xu hướng doanh thu sang **Combo Chart (Cột Thực thu + Đường Thực nhận Net)**; ở chế độ Đơn hàng thêm line hoặc tooltip **Tỷ lệ hủy (%)**.
  - Áp dụng `groupTopNWithOther(..., 3)` cho Donut Cơ cấu doanh thu (bảo đảm ≤ 4 lát) và tự động chuyển sang **Horizontal Bar** khi vendor có > 4 dịch vụ có doanh thu.
  - Bổ sung biểu đồ **Phân bố đánh giá (Horizontal Bar 5★ → 1★)** liên kết trực tiếp tới 4 trụ cột (`GUIDE / SAFETY / PUNCTUALITY / VALUE`) trong `ReviewCoachingView.tsx`.
  - Bổ sung 2 cột mới vào **Bảng xếp hạng hiệu suất dịch vụ**: **Tỷ lệ lấp đầy (Load Factor %)** và **Tỷ lệ chuyển đổi (`Đơn thu tiền / Lượt xem`)**.
- [ ] **3.3 Nâng cấp trang Dòng tiền `/vendor/revenue` (`Revenue.tsx`)**:
  - Đồng bộ bộ chọn thời gian (`today`, `7d`, `30d`, `custom`) bằng `AtlasDateRangePicker`.
  - Bổ sung biểu đồ **ECharts Waterfall / Stacked Cashflow** phía trên bảng sổ cái để trực quan hóa hành trình dòng tiền: `GMV → Giảm giá → Thực thu → Hoàn tiền → Hoa hồng → Đang ký quỹ → Khả dụng rút`.

#### Điều kiện đạt (Definition of Done — Giai đoạn 3)
- [ ] `Dashboard.tsx` sau tách module dễ bảo trì; không còn Pulse Cards lặp, không còn Donut trùng với `/vendor/analytics`, click thẻ Khiếu nại điều hướng đúng `/vendor/disputes`.
- [ ] Khi mở `/vendor`, trong **5 giây đầu** Vendor thấy ngay: Thời tiết biển hôm nay, Cảnh báo vận hành (nếu có), Danh sách ca sắp xuất bến kèm tiến độ Check-in và nút Soát vé QR.
- [ ] Trên toàn bộ khu vực Vendor: không có Donut nào > 4 lát; biểu đồ sao dùng Horizontal Bar 5★ → 1★; bảng hiệu suất dịch vụ ở `/vendor/analytics` hiển thị đầy đủ Load Factor & Conversion Rate.
- [ ] Unit tests cho logic grouping Donut, occupancy rate, waterfall summary và `cd frontend && npm test && npm run lint && npm run audit:slop && npm run build` pass 100%.

---

### Giai đoạn 4 — Bổ sung Domain Du lịch Biển nâng cao (P3) & Nghiệm thu tổng thể (Final Gate)

#### Công việc hoàn thiện độ phủ 18 modules
- [ ] **4.1 Mở rộng chỉ số thanh toán, Flash Sale & Chống gian lận cho Admin**:
  - Bổ sung endpoint hoặc trường thống kê nhẹ từ Backend (hoặc tổng hợp từ `ReportDataPort.findPayments` / FlashSale / AI risk queue):
    - Widget **Tỷ trọng cổng thanh toán (VNPay vs PayPal)** & **Tỷ lệ lỗi thanh toán / Hết hạn giữ chỗ (`HOLD_EXPIRED`)**.
    - Widget **Flash Sale Sell-through & Hàng đợi Rủi ro AI (Velocity 3/5/3 — `NEEDS_REVIEW`)** kèm liên kết xử lý nhanh sang `/admin/flash-sales` và `/admin/orders`.
- [ ] **4.2 Bổ sung chỉ số No-Show & FIFO Early Dispatch cho Vendor**:
  - Hiển thị **Tỷ lệ No-Show (%)** và **Số lượt điều phối xuất bến sớm FIFO** trên `/vendor/analytics` (lấy từ `serviceBreakdown` / `BookingReport`).
- [ ] **4.3 Chuẩn hóa Microcopy & Tooltip giải thích chỉ số**:
  - Gắn icon `?` (tooltip truy cập được bằng bàn phím/focus) giải thích rõ định nghĩa `GMV`, `Thực thu`, `Hoa hồng sàn`, `Thực nhận (Net)`, `Load Factor`, `Take Rate` trên cả Admin và Vendor.

#### Điều kiện đạt cuối cùng (Final Acceptance Gate — Bắt buộc 100% trước khi Merge)
- [ ] **1. Cổng kiểm thử tự động (Automated Quality Gate)**:
  - Backend: `cd backend && mvn test -Dtest="*Report*,*Dashboard*,*Financial*"` → **100% PASS**.
  - Frontend: `cd frontend && npm test && npm run lint && npm run audit:slop && npm run build` → **100% PASS** (0 ESLint warnings, pass `full_slop_audit.mjs`, pass `tsc -b`, build thành công). *(Nếu chạy đủ môi trường có `taste-skill` + dev server `localhost:3000`, chạy thêm `npm run audit:taste`.)*
- [ ] **2. Cổng đối soát dữ liệu (Cross-Screen Data Reconciliation)**:
  - Chọn cùng một khoảng thời gian (ví dụ 30 ngày gần nhất):
    - Tổng `collectedCash`, `netPayout`, `commission`, `refunds` trên `/vendor`, `/vendor/analytics`, `/vendor/revenue` **khớp tuyệt đối (sai số = 0 đ)**.
    - Tổng `GMV`, `commission`, `refunds`, `completedOrders`, `cancelledOrders` trên `/admin` và `/admin/reports` **khớp tuyệt đối**.
- [ ] **3. Cổng kiểm tra trực quan & Responsive (Browser Matrix)**:
  - Kiểm tra trên trình duyệt thực tại **4 độ phân giải**: `1440px` (Desktop), `1280px` (Laptop), `768px` (Tablet), `390px` (Mobile) → Không tràn ngang (`horizontal overflow = 0`), không chồng chữ trục X/Y, tooltip không bị cắt mép màn hình.
  - Kiểm tra đủ **4 trạng thái** trên từng màn hình (`/admin`, `/admin/reports`, `/vendor`, `/vendor/analytics`, `/vendor/revenue`): **Loading (Skeleton)**, **Populated Data**, **Empty State (0 dữ liệu)**, **API Error + Nút Thử lại**.
- [ ] **4. Cổng UI/UX & Accessibility (WCAG 2.1 AA)**:
  - Đánh giá lại **Nielsen's 10 Heuristics**: Admin **≥ 34/40**, Vendor **≥ 34/40**.
  - Đánh giá lại **Cognitive Load Checklist**: Admin **≤ 1/8 lỗi**, Vendor Dashboard **≤ 1/8 lỗi**, Vendor Analytics **≤ 1/8 lỗi**.
  - Mọi trạng thái màu (Cảnh báo biển `GREEN/YELLOW/RED`, trạng thái ca, cảnh báo rủi ro) đều đi kèm nhãn chữ + icon; tất cả nút lọc, tab, drill-down và tooltip điều khiển được bằng bàn phím (`Tab` / `Enter` / `Escape`).
