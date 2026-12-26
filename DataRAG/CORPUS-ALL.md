# DANASEA RAG Knowledge Corpus (Tổng hợp toàn bộ VI + EN)

- **Corpus Version:** `2026.12.26-full-indexed.4`
- **Tổng số tệp trong DataRAG:** 24 tệp (12 chủ đề × 2 ngôn ngữ VI/EN)
- **Nguồn chuẩn hóa:** [`manifest.json`](./manifest.json)

## Bảng tổng quan trạng thái duyệt & index

| Đối tượng | Chủ đề (`docId`) | Trạng thái VI | Trạng thái EN | `indexable` (VI / EN) | URL chính thức |
| --- | --- | --- | --- | --- | --- |
| `customer` | `customer-booking-check-in` | `approved` | `approved` | `true` / `true` | `/policy/booking-guide` |
| `customer` | `customer-refund-support` | `approved` | `approved` | `true` / `true` | `/policy/refund` |
| `customer` | `customer-weather` | `approved` | `approved` | `true` / `true` | `/policy/safety` |
| `customer` | `customer-participation-conservation` | `approved` | `approved` | `true` / `true` | `/policy/conservation` |
| `customer` | `customer-privacy-account` | `approved` | `approved` | `true` / `true` | `/policy/privacy` |
| `customer` | `customer-discovery-reviews` | `approved` | `approved` | `true` / `true` | `/policy/terms` |
| `customer` | `customer-liability-waiver` | `approved` | `approved` | `true` / `true` | `/policy/waiver` |
| `vendor` | `vendor-onboarding-listings` | `approved` | `approved` | `true` / `true` | `/vendor/sop/onboarding-listings` |
| `vendor` | `vendor-departures-incidents` | `approved` | `approved` | `true` / `true` | `/vendor/sop/departures-incidents` |
| `vendor` | `vendor-reviews-settlement` | `approved` | `approved` | `true` / `true` | `/vendor/sop/reviews-settlement` |
| `admin` | `admin-cases-refunds-risk` | `approved` | `approved` | `true` / `true` | `/admin/sop/cases-refunds-risk` |
| `admin` | `admin-weather-vendor-reporting` | `approved` | `approved` | `true` / `true` | `/admin/sop/weather-vendor-reporting` |

# 1. Customer Policy & Guides (Khách hàng)

## 1.1. `customer-booking-check-in`

- **Canonical URL:** `/policy/booking-guide`
- **VI Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/customer/booking-and-check-in.vi.md`
- **EN Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/customer/booking-and-check-in.en.md`

### 1.1.1. VI (Tiếng Việt)

#### Đặt trải nghiệm, cam kết an toàn và check-in

##### Chọn dịch vụ và giữ chỗ

Chọn đúng hoạt động, phiên bản dịch vụ, số người, ngày, giờ và điểm tập trung. Xem tên đơn vị vận hành, điều kiện tham gia, phần bao gồm, giá theo đơn và điều kiện hủy trước khi thanh toán. Với nhóm có trẻ em, người mới hoặc người không biết bơi, xem điều kiện cụ thể trên dịch vụ và hỏi đơn vị vận hành nếu thông tin chưa đầy đủ.

Chỗ được giữ trong thời gian ghi trên màn hình hoặc phiên đặt. Nếu phiên giữ chỗ đã hết hạn, mở chi tiết đơn để xác nhận trạng thái thanh toán và chọn lại ca nếu cần. Nếu đã bị trừ tiền mà đơn chưa xác nhận, dùng kênh hỗ trợ trong ứng dụng và cung cấp mã đơn qua kênh được chỉ định.

##### Đặt cho cả nhóm và ký cam kết

Một lần đặt có thể gồm nhiều hạng mục. Mở từng hạng mục để xem địa điểm, giờ, số người và yêu cầu cam kết. Nếu đơn hiển thị yêu cầu cam kết an toàn, người đặt làm theo luồng xác nhận trên đơn trước khi thanh toán. Đọc nội dung đúng phiên bản/ngôn ngữ. Với yêu cầu bổ sung cho từng người tham gia, người dưới tuổi hoặc người giám hộ, kiểm tra thông tin của dịch vụ và hướng dẫn do đơn vị vận hành xác nhận.

Chỉ cung cấp giấy tờ qua luồng chính thức được hiển thị hoặc kênh được xác nhận. Một tin nhắn gửi trợ lý chưa phải xác nhận cam kết. Khi thanh toán bị chặn, mở chi tiết từng hạng mục để xem mục còn thiếu.

##### Thanh toán và lấy mã QR

Dùng phương thức thanh toán đang hiển thị tại bước thanh toán. Kiểm tra đơn và số tiền ngay trước khi xác nhận. Nếu màn hình vẫn báo đang xử lý, xem lại trạng thái đơn trước khi tạo giao dịch khác.

Khi đơn đủ điều kiện, mở chi tiết đơn trên tài khoản đã đặt để lấy QR check-in. Hiển thị QR cho nhân viên có thẩm quyền tại điểm tập trung. Giữ QR trong tài khoản của người đặt và làm theo hướng dẫn trên vé cho các hạng mục khác nhau. Khi QR báo lỗi, kiểm tra đúng đơn, hạng mục, giờ và địa điểm. Đề nghị nhân viên kiểm tra trạng thái qua công cụ chính thức.

##### Ghép đoàn, thuê riêng và đến muộn

Với ca ghép đoàn, theo mốc có mặt và hạn check-in trên đơn. Mốc có mặt chuẩn trước giờ ca 30 phút, còn mốc chót của cửa sổ chuẩn trong backend là trước giờ ca 15 phút. Nếu đã sát mốc hoặc có thay đổi vận hành, liên hệ đơn vị vận hành trước khi đi. Giờ tính theo Việt Nam.

Với ca thuê riêng, nếu đến muộn và hạng mục còn đủ điều kiện, thời lượng sử dụng còn lại kết thúc vào giờ kết thúc ca đã đặt. Xem lại trạng thái ca và thống nhất với đơn vị vận hành. Việc đến muộn, qua hạn quét, vắng mặt và hủy đơn là những tình trạng khác nhau. Mức hoàn nếu có được xem theo đơn.

##### Chuẩn bị trước khi tới bến

Kiểm tra đơn đã xác nhận, điểm hẹn, giờ có mặt, QR, yêu cầu giấy tờ và thông báo mới nhất. Báo trước cho đơn vị vận hành về nhu cầu hỗ trợ để xác minh có thể đáp ứng. Nhận hướng dẫn an toàn tại chỗ và kiểm tra trang bị phù hợp với hoạt động. Nếu thấy điều kiện thay đổi hoặc nhận thông báo tạm dừng, xác nhận trạng thái ca trước khi di chuyển.

### 1.1.2. EN (English)

#### Booking, safety waivers and check-in

##### Select an experience and hold places

Check the activity, option, group size, date, departure time and meeting point. Review the operator, participation requirements, inclusions, price and cancellation terms before paying. For children, beginners and guests who cannot swim, check the specific activity requirements and ask the operator about any missing details.

Your hold expires at the time shown in the booking flow. If the hold has expired, check the booking and payment status before choosing a new departure. If money was debited and the booking is still unconfirmed, contact support through the app using the designated order reference channel.

##### Booking for a group and accepting a waiver

A booking can include several items. Open each item to confirm its location, time, headcount and waiver requirements. If a safety waiver is required, the booking holder follows the waiver flow for that item before paying. Review the version and language shown. Ask the operator to confirm any additional participant-level requirements, including those for minors or guardians.

Provide identity or other documents through the designated channel. A chat message cannot confirm acceptance of a waiver. If payment is blocked, review the outstanding requirements on each item.

##### Payment and check-in QR

Use a payment method currently offered at checkout. Confirm the order and amount before paying. If the transaction is processing, check its status before starting another payment.

When the order is eligible, open your order details from the account used for booking and retrieve the check-in QR. Present it to authorised staff at the meeting point. If a scan fails, check the order item, time and meeting point and ask staff to verify its status.

##### Shared and private options

For a shared departure, follow the arrival time and check-in deadline on your order. The standard arrival point is 30 minutes before the slot and the standard hard deadline is 15 minutes before the slot. Times are local to Vietnam. Contact the operator if you expect a delay.

If a private booking remains eligible when you arrive late, the booked end time still applies. A late arrival, a closed check-in window, a no-show and a cancellation are separate cases. Use your order to check refund eligibility.

##### Before leaving for the meeting point

Check the booking confirmation, meeting point, arrival time, QR, required documents and latest updates. Ask the operator about specific needs ahead of departure. Follow the onsite safety briefing and check the equipment provided for the activity. If conditions change or the trip is put on hold, confirm the slot status before travelling.

## 1.2. `customer-refund-support`

- **Canonical URL:** `/policy/refund`
- **VI Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/customer/refunds-and-support.vi.md`
- **EN Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/customer/refunds-and-support.en.md`

### 1.2.1. VI (Tiếng Việt)

#### Hủy, đổi lịch, hoàn tiền và hỗ trợ

##### Xem trước trước khi hủy

Mở chi tiết đơn và chọn xem trước hủy khi tính năng khả dụng. Kiểm tra từng hạng mục bị ảnh hưởng, điều kiện, số tiền dự kiến và lý do. Đơn mới và đơn cũ có thể mang phiên bản chính sách khác nhau. Kết quả thực tế phụ thuộc vào phiên bản đã lưu, lý do, thời điểm, trạng thái đơn và số tiền đủ điều kiện. Với đơn nhiều hoạt động, kiểm tra đơn con nào được xử lý.

Nếu chỉ đang cân nhắc, dừng ở bước xem trước. Khi quyết định hủy, kiểm tra lại số tiền và thao tác xác nhận trong ứng dụng. Việc xác nhận hủy và việc giao dịch hoàn tiền thành công là hai bước khác nhau.

##### Chuyến bị thay đổi bởi thời tiết hoặc đơn vị vận hành

Kiểm tra thông báo và trạng thái ca hoặc đơn. Dự báo xấu tại nơi khác hoặc một cảnh báo màu mới xuất hiện chưa xác nhận ca đã hủy. Nếu đơn vị vận hành hoặc hệ thống xác nhận ca bị hủy, xem hướng xử lý và trạng thái từng đơn. Các lý do do thời tiết, lỗi đơn vị vận hành và lỗi hệ thống có thể được xử lý khác với yêu cầu hủy cá nhân.

Nếu chuyến đang thực hiện bị gián đoạn, giữ thông tin về phần dịch vụ đã sử dụng và thông báo nhận được. Gửi yêu cầu hỗ trợ để xác minh và xử lý theo trường hợp. Việc dùng voucher hoặc có yêu cầu bồi hoàn bổ sung phụ thuộc kết quả xử lý của đơn.

##### Đổi ca hoặc đổi ngày

Xem khả năng gửi yêu cầu trong chi tiết đơn. Chọn ngày hoặc ca mong muốn nếu ứng dụng cho phép, kiểm tra nội dung rồi xác nhận gửi. Ca mới chỉ có hiệu lực khi yêu cầu được xử lý và đơn hiển thị cập nhật. Kiểm tra giá, giờ và chỗ có thể đáp ứng trước khi đồng ý với phương án mới. Theo dõi trạng thái yêu cầu trong ứng dụng.

##### Khiếu nại và theo dõi hoàn tiền

Mở yêu cầu gắn với hạng mục của mình nếu nút còn khả dụng. Mô tả việc đã xảy ra, thời điểm và mong muốn xử lý. Tải bằng chứng qua luồng chính thức, tránh đưa thông tin cá nhân của người khác vào tệp. Nếu chức năng khiếu nại không khả dụng, dùng kênh hỗ trợ được hiển thị để hỏi bước tiếp theo.

Xem riêng trạng thái yêu cầu, trạng thái hoàn và kết quả giao dịch. Khi tiền chưa về, đề nghị hỗ trợ tra soát theo mã đơn và phương thức thanh toán trong ứng dụng. Giữ bí mật mã OTP, thông tin thẻ và mật khẩu.

### 1.2.2. EN (English)

#### Cancellations, changes, refunds and support

##### Preview a cancellation

Open your order and request a cancellation preview when available. Review each affected item, the conditions, the estimated amount and the reason. The terms saved on an older booking may differ from the terms for a new one. Eligibility depends on the saved terms, cancellation reason, timing, booking status and eligible amount.

The preview is read-only. Confirm in the app if you decide to cancel. A cancellation and a successful refund transaction are separate events.

##### When weather or the operator affects a departure

Check the app notification and the slot or order status. A new forecast or alert alone does not confirm a cancellation. If the departure is cancelled, check the action and refund status for each affected item. Operator cancellations, eligible weather cancellations and personal requests may follow different rules.

If an activity is interrupted after it starts, keep relevant notices and details of the service already used. Submit a support request for an assessment of the affected item and any applicable resolution.

##### Request a different date or time

Check whether your order allows a change request. Select the desired date or slot if the app offers it, review the request and confirm submission. The new departure is effective when the request is processed and your booking reflects the change. Check the new time, availability and price before agreeing to an alternative.

##### File a dispute or check a refund

Use the option on your order if it is available. Explain what occurred, when, and the resolution you seek. Upload evidence through the designated flow and minimise personal information about others. If the option is unavailable, ask support about the next step using the verified in-app channel.

Check the case, refund and transaction statuses separately. If payment has not arrived, request a transaction check through the app. Keep one-time codes, card details and passwords private.

## 1.3. `customer-weather`

- **Canonical URL:** `/policy/safety`
- **VI Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/customer/weather-and-sea-safety.md`
- **EN Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/customer/weather-and-sea-safety.en.md`

### 1.3.1. VI (Tiếng Việt)

#### Hiểu cảnh báo thời tiết và tình trạng ca biển

##### Màu đánh giá của DANASEA

- **Xanh · GREEN.** Không thấy chỉ dấu vượt ngưỡng trong các thông số mà hệ thống đã đánh giá. Kiểm tra thêm mức độ đầy đủ và độ mới của dự báo, thông báo của ca và hướng dẫn của đơn vị vận hành trước khi khởi hành.
- **Vàng · YELLOW.** Có yếu tố cần thận trọng hoặc theo dõi. Một số phản hồi thiếu dữ liệu cũng dùng màu vàng, vì vậy cần đọc cả trạng thái và lý do. Nếu đánh giá cảnh báo vàng dựa trên dữ liệu hợp lệ, xem chỉ số được nêu và theo dõi cập nhật theo ca.
- **Đỏ · RED.** Có lý do rủi ro cao theo quy tắc đánh giá. Xem thông báo điều hành và tình trạng ca để biết đã tạm dừng, đang xem xét hay đã hủy. Tạm hoãn di chuyển hoặc tham gia khi có yêu cầu an toàn và tuân theo hướng dẫn tại địa điểm.

##### Độ tin cậy và tình trạng dữ liệu

- **Tạm tính · PROVISIONAL.** Một phần dữ liệu có thể là ước tính hoặc chưa có độ phủ đầy đủ. Kết quả có thể đổi khi có dữ liệu mới. Kiểm tra lại gần thời điểm khởi hành.
- **Chưa xác minh · UNKNOWN, STALE, WAITING_FOR_FORECAST.** Thiếu vị trí hoặc dữ liệu, dữ liệu hết hiệu lực hoặc ca nằm ngoài thời hạn dự báo. Hệ thống chưa thể kết luận cho ca này. Thử lại sau hoặc hỏi đơn vị vận hành.
- **NOT_REQUIRED.** Luồng hiện tại không yêu cầu đánh giá biển cho hạng mục đó. Vẫn thực hiện hướng dẫn địa phương và yêu cầu của đơn vị vận hành.

Ưu tiên đọc trạng thái cùng với màu. Ví dụ, màu vàng đi kèm dữ liệu hết hiệu lực phải được diễn giải là chưa xác minh. Một đánh giá xanh kèm dự báo tạm tính vẫn cần kiểm tra lại. Kết quả thời tiết giúp cân nhắc. Tình trạng đặt chỗ hoặc quyết định đi/dừng ca được lấy ở luồng nghiệp vụ.

##### Các thông số thường gặp

- **Sóng cao (m).** Có thể ảnh hưởng đến thăng bằng, lên xuống phương tiện và hoạt động gần bờ.
- **Gió duy trì và gió giật (km/h).** Gió duy trì thể hiện mức gió theo khoảng thời gian, còn gió giật là đợt tăng mạnh ngắn. Chúng ảnh hưởng khác nhau theo thiết bị và hoạt động.
- **Tốc độ dòng chảy (m/s).** Liên quan nguy cơ bị trôi khỏi khu vực hoạt động. Chỉ số dòng chảy của mô hình có giới hạn khi diễn giải tại bãi tắm hoặc khi nhận biết dòng xa bờ.
- **Tầm nhìn (m).** Ảnh hưởng việc quan sát người tham gia, vật cản và hướng di chuyển.
- **Dông/sét.** Dấu hiệu dông nguy hiểm cần được chuyển tới đội vận hành để làm theo quy trình an toàn tại chỗ.

Khi giải thích vì sao một ca có cảnh báo, nêu dịch vụ, khu vực và giờ ca, thời điểm cập nhật, dữ liệu còn hiệu lực hay tạm tính, chỉ số và ngưỡng mà công cụ trả về. Ngưỡng thay đổi theo loại hoạt động và cấu hình. Nếu công cụ thiếu chỉ số hoặc nguồn, chỉ diễn giải dữ liệu đã có.

##### Bản tin chính thức và thông báo tại bến

Cấp độ rủi ro thiên tai của cơ quan khí tượng gắn với hiện tượng, khu vực và thời gian trong bản tin. Theo Điều 4 Quyết định 18/2021/QĐ-TTg, mỗi loại thiên tai có tối đa năm cấp, theo thứ tự rủi ro thấp, trung bình, lớn, rất lớn và thảm họa. Khi đọc bản tin, xem hiện tượng, phạm vi, thời điểm hiệu lực và khuyến cáo. Màu của DANASEA là đánh giá riêng cho dịch vụ hoặc ca, nên không quy đổi trực tiếp sang cấp số trong bản tin. Khi có thông báo đóng vùng, lệnh dừng hoặc cảnh báo tại địa điểm, tuân theo cơ quan có thẩm quyền và đơn vị vận hành. Trong tình huống nguy hiểm tức thời, làm theo hướng dẫn của lực lượng tại chỗ.

Nếu thông báo hiện trường và dự báo của ứng dụng khác nhau, ưu tiên xác minh trước khi đi. Xác nhận hủy, đổi lịch và tình trạng hoàn tiền trong mục đơn hàng hoặc kênh hỗ trợ chính thức.

### 1.3.2. EN (English)

#### Reading weather warnings for marine activities

##### DANASEA assessment colours

- **GREEN.** The evaluated inputs show no threshold exceedance. Check the forecast coverage and freshness, slot notices and operator instructions before departure.
- **YELLOW.** Use caution or watch for updates. Some responses with incomplete data also show yellow. Read the assessment status and reason alongside the colour.
- **RED.** The assessment flagged a high-risk condition. Check whether the slot is paused, under review or cancelled. Follow official notices and onsite safety instructions.

##### Forecast confidence and data status

- **PROVISIONAL.** The forecast may use estimates or have incomplete marine coverage. Check again closer to departure.
- **UNKNOWN, STALE or WAITING_FOR_FORECAST.** The location or forecast is missing, the forecast has expired or the slot falls outside coverage. There is no verified assessment for this slot.
- **NOT_REQUIRED.** This flow does not require a marine assessment for that item. Follow the operator's and local authorities' instructions.

A stale yellow result means the current conditions remain unverified. A provisional green result still requires rechecking. Your booking and departure status comes from the booking and operations tools.

##### Common marine measurements

Wave height in metres can affect balance and boarding. Sustained wind and gusts in kilometres per hour affect activities and equipment differently. Current speed in metres per second can indicate drift risk, while modelled currents have limitations near shore. Visibility in metres affects the ability to see people, hazards and the route. Thunderstorm or lightning signals require local safety procedures.

To explain an alert, identify the activity, area and slot time. Give the timestamp, freshness and relevant values returned by the live tool. Safety thresholds depend on the category and current configuration. If a value or threshold is unavailable, explain only what the tool established.

##### Official bulletins and onsite notices

Official natural-disaster warning levels apply to specific hazards, places and periods. Vietnam's Decision 18/2021/QĐ-TTg defines up to five increasing risk levels for each hazard, from low to disaster-level risk. Check the hazard, area, validity period and advice in the bulletin. DANASEA's colour describes its activity-specific assessment and does not map to the official numbered levels. Follow official closure or stop instructions, operator notices and onsite emergency directions. If the app and onsite information disagree, contact the operator before travelling. Check your order for cancellation, rescheduling and refund updates.

## 1.4. `customer-participation-conservation`

- **Canonical URL:** `/policy/conservation`
- **VI Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/customer/participation-and-conservation.md`
- **EN Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/customer/participation-and-conservation.en.md`

### 1.4.1. VI (Tiếng Việt)

#### Tham gia hoạt động biển và bảo vệ môi trường

##### Điều kiện tham gia

Đọc yêu cầu của đúng hoạt động và gói đã chọn. Nhóm tuổi, chiều cao, kỹ năng bơi, trang bị và phương án hỗ trợ phụ thuộc đơn vị vận hành và địa điểm. Với khách cần hỗ trợ hoặc có thắc mắc về khả năng tham gia, xác nhận với đơn vị vận hành trước khi thanh toán. Cung cấp thông tin sức khỏe qua kênh được chỉ định khi thực sự cần thiết.

Đến đúng khu vực tập trung. Nghe hướng dẫn của người phụ trách, dùng thiết bị bảo hộ được chỉ định, kiểm tra vừa vặn và đi theo phạm vi hướng dẫn. Tuân theo quy định của địa điểm và yêu cầu dừng khi điều kiện thay đổi. Báo người phụ trách nếu mất liên lạc với nhóm hoặc có sự cố.

##### Bảo vệ rạn san hô và khu vực biển

Quan sát sinh vật từ khoảng cách phù hợp. Tránh chạm, đứng, giẫm hoặc lấy san hô và sinh vật biển. Thu gom rác của mình, dùng nơi bỏ rác được chỉ định và tránh làm thất lạc vật dụng. Điều phối đoàn theo tuyến, khu vực hoạt động và hướng dẫn tại chỗ. Hỏi đơn vị tổ chức nếu chưa rõ vị trí được phép xuống nước.

Trong khi sử dụng phương tiện, người phụ trách phải sử dụng vị trí neo hoặc điểm đón trả đã được chấp thuận theo hướng dẫn địa phương. Báo cho điều phối viên nếu quan sát thấy tác động lên rạn hoặc dấu hiệu mất an toàn. Các ranh giới và lệnh đóng vùng cần được kiểm tra theo địa điểm và ngày đi.

### 1.4.2. EN (English)

#### Taking part in marine activities and protecting the environment

##### Participation requirements

Read the requirements for the exact activity and option you selected. Age groups, height limits, swimming ability, equipment and available assistance depend on the operator and location. If you need assistance or are unsure whether you can take part, confirm with the operator before paying. Share health information through the designated channel when necessary.

Go to the designated meeting area. Listen to the person in charge, use the required protective equipment, check that it fits and stay within the area specified in the briefing. Follow local rules and stop if instructed when conditions change. Tell the person in charge if you lose contact with the group or an incident occurs.

##### Protecting coral reefs and coastal waters

Watch wildlife from an appropriate distance. Avoid touching, standing on, stepping on or removing coral or marine life. Collect your waste, use the designated bins and keep track of your belongings. Keep the group to the designated route and activity area and follow instructions onsite. Ask the organiser if you are unsure where you may enter the water.

When using a vessel or watercraft, the person in charge must use anchoring or pickup and drop-off points approved under local guidance. Tell the coordinator if you see damage to the reef or signs of unsafe conditions. Check area boundaries and closure notices for the location and date of your trip.

## 1.5. `customer-privacy-account`

- **Canonical URL:** `/policy/privacy`
- **VI Meta:** `status=approved`, `indexable=true`, `version=1.1`, file `knowledge/customer/privacy-and-account.md`
- **EN Meta:** `status=approved`, `indexable=true`, `version=1.1`, file `knowledge/customer/privacy-and-account.en.md`

### 1.5.1. VI (Tiếng Việt)

#### Sử dụng tài khoản và yêu cầu về dữ liệu cá nhân

##### Giữ an toàn cho tài khoản và thông tin đơn

Đăng nhập bằng tài khoản đã đặt để xem đơn, mã QR check-in, hóa đơn hoặc yêu cầu hỗ trợ. Bảo vệ mật khẩu, mã xác thực OTP, chi tiết thanh toán và mã QR vé. Khi cần xác minh đơn hàng hoặc nghi ngờ tài khoản bị truy cập trái phép, hãy liên hệ qua kênh hỗ trợ quyền riêng tư chính thức của DANASEA.

Trợ lý AI chỉ hỗ trợ hướng dẫn dùng tính năng và tra cứu dữ liệu thuộc đúng phạm vi tài khoản hiện tại của bạn. Nếu thiếu thông tin do chưa đăng nhập, hãy đăng nhập đúng tài khoản trong ứng dụng để tiếp tục.

##### Nhóm dữ liệu, bên xử lý và thời hạn lưu trữ

Dữ liệu tài khoản và giao dịch gồm thông tin liên hệ (họ tên, email, số điện thoại, ngôn ngữ), chi tiết đặt chỗ, xác nhận cam kết an toàn, lịch sử check-in QR và hồ sơ khiếu nại hoặc hỗ trợ. Hồ sơ người dùng chuẩn không thu thập số CCCD và không lưu số thẻ hay mã CVV dạng văn bản thuần.

Tùy tính năng bạn sử dụng, dữ liệu cần thiết được xử lý qua cổng thanh toán (VNPay, PayOS, ZaloPay, PayPal), đăng nhập Google OAuth2, lưu trữ ảnh Cloudinary, dịch vụ gửi email giao dịch, dịch vụ thời tiết theo tọa độ (không gửi dữ liệu cá nhân) và mô hình Trợ lý AI. Không nhập số CCCD, hộ chiếu, hồ sơ sức khỏe hoặc thông tin thẻ vào khung chat.

Thời hạn lưu giữ phụ thuộc vào loại dữ liệu, mục đích xử lý và nghĩa vụ pháp lý. Chứng từ giao dịch, thanh toán hoặc hóa đơn có thể cần được lưu theo quy định áp dụng. Qua kênh quyền riêng tư, bạn có thể hỏi thời hạn áp dụng cho dữ liệu của mình.

##### Gửi yêu cầu về dữ liệu cá nhân

Theo Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 và Nghị định 356/2025/NĐ-CP, bạn có thể xem hoặc cập nhật hồ sơ cá nhân, bật hoặc tắt tùy chọn cá nhân hóa gợi ý trong cài đặt tài khoản, hoặc gửi yêu cầu truy cập, chỉnh sửa, hạn chế xử lý hay xóa dữ liệu cá nhân qua email chính thức: `support@danasea.vn`.

Mô tả rõ yêu cầu, email tài khoản và phạm vi dữ liệu cần xử lý, sau đó thực hiện bước xác minh chính chủ của bộ phận phụ trách. Thời hạn phản hồi và xử lý phụ thuộc vào loại yêu cầu và quy định áp dụng, gồm Điều 5 Nghị định 356/2025/NĐ-CP. Bộ phận phụ trách hướng dẫn cách xác minh và thông báo kết quả xử lý. Hệ thống không cung cấp dữ liệu của tài khoản khác qua trợ lý AI hoặc khi thiếu thẩm quyền hợp lệ.

### 1.5.2. EN (English)

#### Using your account and making personal data requests

##### Protecting your account and booking information

Sign in with the account you used to book to view orders, check-in QR codes, invoices, or support requests. Protect your password, OTP verification codes, payment card details, and QR tickets. If you need order verification or suspect unauthorized account access, contact DANASEA promptly through the official privacy support channel.

The AI assistant can explain platform features and read data strictly within the scope of your signed-in account. If details are unavailable because you are signed out, open the app and sign in with the right account.

##### Data categories, processors, and retention

Account and booking data include contact details (name, email, phone number, preferred language), reservation details, safety waiver acceptance records, QR check-in logs, and support or dispute records. Standard user profiles do not collect national ID numbers (CCCD) and do not store payment card numbers or CVV codes in plain text.

Depending on the feature you use, required data is processed through integrated services including payment gateways (VNPay, PayOS, ZaloPay, PayPal), Google OAuth2 sign-in, Cloudinary media storage, transactional email delivery, coordinate-based weather lookup (without user personal data), and AI assistant inference. Never submit CCCD, passport numbers, health records, or payment card numbers in chat messages.

Retention depends on the data category, the processing purpose, and legal obligations. Transaction, payment, or invoice records may need to be retained as required by applicable rules. Contact the privacy channel to ask which period applies to your data.

##### Submitting a personal data request

Under Vietnam Law on Personal Data Protection No. 91/2025/QH15 and Decree No. 356/2025/ND-CP, you may review or update profile details, manage personalization preferences in account settings, or email `support@danasea.vn` to request access, correction, restriction, or deletion of personal data.

Specify your account email, request type, and scope, then complete the team's identity verification process. Response and completion periods depend on the type of request and applicable rules, including Article 5 of Decree No. 356/2025/ND-CP. The privacy team will explain how to verify your identity and notify you of the outcome. Requests concerning another person’s account require valid authorization and cannot be handled through the AI assistant.

## 1.6. `customer-discovery-reviews`

- **Canonical URL:** `/policy/terms`
- **VI Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/customer/discovery-and-reviews.md`
- **EN Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/customer/discovery-and-reviews.en.md`

### 1.6.1. VI (Tiếng Việt)

#### Tìm, so sánh và đánh giá trải nghiệm

##### Tìm theo nhu cầu chuyến đi

Cho trợ lý biết hoạt động quan tâm, khu vực, ngày/khung giờ, số người và ngân sách. Nêu ngân sách là tổng của nhóm hay theo người, tiền tệ và các điều kiện bắt buộc như gần điểm hẹn, phù hợp người mới hoặc ghép đoàn/thuê riêng. Nếu chỉ nói “gần đây”, cung cấp vùng hoặc tọa độ ở chức năng phù hợp với quyền riêng tư của bạn.

Danh mục và nội dung dịch vụ giúp tìm ứng viên. Kết quả phù hợp theo mô tả vẫn cần đối chiếu ngày, chỗ, giá, giới hạn và điều kiện hiện tại. Khi thiếu một ràng buộc có thể làm thay đổi kết quả, trợ lý nên hỏi lại hoặc trình bày rõ giả định.

##### So sánh, ưu đãi và lịch trình

So sánh cùng ngày và số người để hiểu sự khác nhau giữa lựa chọn. Kiểm tra phần bao gồm, thời lượng, điểm đón, điều kiện thời tiết, điều kiện tham gia và giá thực tế khi thanh toán. Ưu đãi, voucher và flash sale phụ thuộc hiệu lực, số lượng, gói và điều kiện tại thời điểm áp dụng.

Lịch trình gợi ý là phương án sắp xếp. Khi lưu hoặc chọn một phương án, xem trạng thái từng dịch vụ và kiểm tra lại trước khi đặt. Nếu có thay đổi thời tiết hoặc ca, xem phương án thay thế và xác nhận khi phù hợp.

##### Đọc và gửi đánh giá

Đọc số lượng đánh giá và nội dung liên quan tới nhu cầu của mình. Bản tóm tắt dựa trên tập đánh giá được phép đọc và cần phân biệt điều khách mô tả với giả thuyết về nguyên nhân. Nếu chưa có đánh giá hợp lệ, kiểm tra nội dung dịch vụ và hỏi đơn vị vận hành để xác minh.

Khi hạng mục đã hoàn thành và chức năng đánh giá khả dụng, gửi phản hồi dựa trên trải nghiệm của mình. Tránh đưa thông tin cá nhân của khách khác vào đánh giá. Dùng chức năng báo cáo nội dung khi cần.

### 1.6.2. EN (English)

#### Finding, comparing and reviewing experiences

##### Find an experience that fits your trip

Tell the assistant which activities interest you, the area, date or time window, number of guests and budget. Say whether the budget is for the entire group or per person, specify the currency, and mention any requirements such as being close to a meeting point, suitable for beginners, shared or private. If you only say “nearby”, provide an area or share your location through the appropriate feature in line with your privacy preferences.

Categories and listing descriptions help identify possible matches. Check dates, availability, prices, limits and current conditions even when a listing sounds suitable. If a missing requirement could change the result, the assistant should ask for it or state its assumption.

##### Compare options, check promotions and plan an itinerary

Compare options for the same date and group size. Check what is included, the duration, pickup point, weather conditions, participation requirements and the actual checkout price. Promotions, vouchers and flash sales depend on their validity, available quantity, the option you select and the terms in effect when you use them.

A suggested itinerary is a proposal. When saving or selecting one, check the status of each activity and verify it again before booking. If weather or departure times change, review and confirm any suitable alternative.

##### Read and submit reviews

Check how many reviews an experience has and look for comments relevant to your needs. A summary uses reviews the assistant is allowed to read and should distinguish what guests observed from possible explanations. If no eligible reviews are available, check the listing and ask the operator to confirm any missing details.

Once the booked activity is complete and reviews are available, leave feedback based on your own experience. Keep other guests' personal information out of your review. Use the report option if you need to flag content.

## 1.7. `customer-liability-waiver`

- **Canonical URL:** `/policy/waiver`
- **VI Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/customer/liability-waiver.vi.md`
- **EN Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/customer/liability-waiver.en.md`

### 1.7.1. VI (Tiếng Việt)

#### Cam kết an toàn biển và miễn trừ trách nhiệm

##### Vai trò nền tảng và phạm vi áp dụng

DANASEA hoạt động với tư cách là nền tảng công nghệ trung gian kết nối du khách với các đơn vị vận hành trải nghiệm biển độc lập tại Đà Nẵng. Trừ khi có thông báo khác, đơn vị vận hành nêu trên trang dịch vụ là bên trực tiếp tổ chức, điều phối phương tiện, nhân sự và bảo đảm an toàn tại hiện trường.

Văn bản này là khung cam kết an toàn biển và miễn trừ trách nhiệm chung áp dụng trên nền tảng DANASEA. Khi một dịch vụ cụ thể có văn bản cam kết riêng do đơn vị vận hành ban hành, người đặt cần đọc và đồng ý bổ sung cả nội dung riêng đó trước khi thanh toán.

##### Nhận thức rủi ro vốn có của hoạt động biển

Du khách tự nguyện đăng ký tham gia các trải nghiệm thể thao và du lịch biển (như chèo ván đứng, chèo thuyền ven bờ, hoạt động khám phá dưới nước, mô tô nước, dù bay, tàu hoặc cano) theo khung miễn trừ trách nhiệm này và nhận thức rõ môi trường biển luôn tiềm ẩn các rủi ro tự nhiên khó lường.

Các rủi ro bao gồm thay đổi đột ngột về sóng, gió giật, dòng chảy xa bờ, thủy triều, sinh vật biển, va chạm thiết bị hoặc phương tiện, trượt ngã trên boong tàu hoặc sàn ướt, hạ thân nhiệt, say sóng và nguy cơ đuối nước.

##### Cam kết về sức khỏe, khả năng bơi và người đi cùng

Người tham gia xác nhận có đủ điều kiện thể lực và sức khỏe phù hợp với mức độ vận động khi tham gia trải nghiệm đã chọn, không mắc các bệnh lý chống chỉ định với hoạt động dưới nước (như bệnh tim mạch nặng, huyết áp không ổn định, động kinh, chấn thương cấp tính hoặc tình trạng sức khỏe mà bác sĩ khuyến cáo không nên tham gia), và cam kết không sử dụng rượu, bia hoặc chất kích thích trước và trong suốt quá trình tham gia.

Đối với đơn đặt cho nhóm, gia đình hoặc có trẻ em, người chưa thành niên hoặc người chưa biết bơi: người đặt chịu trách nhiệm thông tin đầy đủ điều kiện an toàn đến từng thành viên, bảo đảm đáp ứng giới hạn độ tuổi, chiều cao và yêu cầu người giám hộ hợp pháp theo quy định của từng dịch vụ. Mọi phạm vi bảo hiểm (nếu có) chỉ áp dụng theo thông tin được công bố trực tiếp trên trang dịch vụ của đơn vị vận hành.

##### Nghĩa vụ tuân thủ an toàn tại hiện trường

Người tham gia có nghĩa vụ có mặt đúng giờ tại điểm tập trung để nghe phổ biến an toàn trước khi xuống nước, kiểm tra và mặc đúng quy cách áo phao cùng trang bị bảo hộ được cấp phát.

Trong suốt ca hoạt động, người tham gia phải giữ khoảng cách an toàn, di chuyển trong vùng mặt nước hoặc phạm vi phao tiêu cho phép, không tự ý tách đoàn và tuân thủ tuyệt đối chỉ dẫn của huấn luyện viên, thuyền trưởng, nhân viên cứu hộ cũng như cơ quan chức năng tại hiện trường.

##### Thời tiết biển, bất khả kháng và điều chỉnh lịch trình

Điều kiện khí tượng và thủy văn trên biển có thể diễn biến nhanh ngoài dự báo. Đơn vị vận hành và cơ quan quản lý khu vực có quyền tạm dừng, lùi giờ khởi hành, điều chỉnh lộ trình hoặc hủy ca hoạt động bất cứ lúc nào vì lý do an toàn.

Thông tin đánh giá thời tiết hiển thị trên DANASEA chỉ mang tính hỗ trợ nhận biết trước chuyến đi, không thay thế thông báo chính thức từ cơ quan khí tượng thủy văn, quyết định tạm dừng ca từ cơ quan quản lý khu vực hay chỉ đạo điều phối an toàn trực tiếp tại hiện trường.

##### Phạm vi miễn trừ và giới hạn theo pháp luật Việt Nam

Trong phạm vi pháp luật cho phép, người tham gia chấp nhận tự chịu rủi ro đối với các thiệt hại, thương tích hoặc mất mát tài sản cá nhân (như điện thoại, máy ảnh, đồng hồ, trang sức) phát sinh do lỗi bất cẩn cá nhân của bản thân, hành vi cố ý vi phạm nội quy an toàn, tự ý tháo bỏ trang bị cứu sinh, che giấu tình trạng sức khỏe, tách khỏi phạm vi hướng dẫn hoặc do sự kiện bất khả kháng từ thiên nhiên.

Tuy nhiên, theo Luật Bảo vệ quyền lợi người tiêu dùng và Bộ luật Dân sự Việt Nam, văn bản miễn trừ trách nhiệm này không loại trừ hoặc hạn chế trách nhiệm bồi thường của đơn vị vận hành đối với thiệt hại về tính mạng, sức khỏe hoặc tài sản phát sinh từ lỗi cố ý, vi phạm quy chuẩn kỹ thuật an toàn, sử dụng trang thiết bị không bảo đảm chất lượng hoặc thiếu người hướng dẫn đạt chuẩn theo quy định, và không tước bỏ các quyền hợp pháp của người tiêu dùng theo pháp luật Việt Nam.

##### Xác nhận điện tử và lưu vết trên đơn hàng

Thao tác tích chọn ô đồng ý và xác nhận trên website hoặc ứng dụng DANASEA ghi nhận sự chấp thuận điện tử của người đặt đối với khung cam kết chung này và nội dung cam kết riêng của dịch vụ (nếu có).

Hệ thống lưu vết phiên bản cam kết, ngôn ngữ hiển thị và thời điểm xác nhận trên từng hạng mục đơn con làm căn cứ đối chiếu vận hành. Tin nhắn trao đổi qua khung chat hoặc trợ lý AI không thay thế thao tác xác nhận cam kết chính thức trên đơn hàng.

### 1.7.2. EN (English)

#### Marine safety acknowledgment & liability waiver

##### Platform Role & Scope of Application

DANASEA operates strictly as an online technology marketplace connecting guests with independent marine experience operators in Da Nang. Unless stated otherwise, the named operator on each service listing is directly responsible for organizing the activity, operating watercraft and equipment, and managing onsite safety.

This document establishes the platform's general marine safety acknowledgment and liability waiver framework. Where an individual activity requires an operator-specific safety waiver, the booking holder must review and accept that activity's specific terms before completing payment.

##### Acknowledgment of Inherent Marine Risks

Participants voluntarily choose to take part in coastal and water-sport activities (including paddleboarding, sea kayaking, underwater excursions, jetskiing, parasailing, and boat or canoe trips) under this liability waiver and acknowledge that open-water environments carry inherent and unpredictable natural hazards.

These risks include sudden changes in waves, wind gusts, rip currents, tides, marine wildlife encounters, equipment or vessel collisions, slips on wet surfaces, hypothermia, motion sickness, and the risk of near-drowning or drowning.

##### Health, Swimming Ability & Companion Commitments

Participants certify that they are physically fit for the selected marine activity, free from medical conditions contraindicated for aquatic sports (such as severe cardiovascular conditions, unstable blood pressure, epilepsy, acute injuries, or conditions advised against by a physician), and agree not to consume alcohol or mind-altering substances before or during the activity.

When booking for a group, family, minors, or non-swimmers, the booking holder is responsible for communicating all safety requirements to every participant and ensuring compliance with age, height, swimming ability, and legal guardian rules published for the specific experience. Any insurance coverage, if offered, applies strictly according to the terms published on the operator's active service listing.

##### Onsite Safety Compliance

Participants must arrive at the designated meeting point on time for the mandatory safety briefing, inspect their issued gear, and properly wear approved life jackets or protective equipment throughout the activity.

During the session, participants must maintain safe distances, remain inside the designated water zone or buoy boundaries, never leave the group without permission, and strictly follow instructions from instructors, captains, lifeguards, and local maritime authorities.

##### Marine Weather, Force Majeure & Schedule Adjustments

Coastal weather and sea conditions can change rapidly beyond model forecasts. Operators and port or coastal authorities reserve the right to delay, modify routes, suspend, or cancel any departure at any time in the interest of safety.

Weather guidance displayed on DANASEA is an informational planning aid only and never overrides official meteorological bulletins, port closure orders, or live safety decisions made at the departure point.

##### Scope of Liability Release & Legal Limits under Vietnamese Law

To the extent permitted by law, participants assume responsibility for personal injury, property loss, or damage to personal belongings (such as phones, cameras, watches, or jewelry) caused by their own negligence, willful violation of safety instructions, removal of life-saving gear, undisclosed medical conditions, separation from the supervised zone, or natural force majeure events.

However, under Vietnam's Law on Protection of Consumers' Rights and the Civil Code, this liability waiver does not release or limit an operator's legal liability for loss of life, personal injury, or damage arising from intentional misconduct, gross breach of technical safety standards, unseaworthy or defective equipment, or lack of qualified supervision, nor does it waive any statutory consumer rights protected under Vietnamese law.

##### Electronic Acceptance & Order Records

Checking the agreement box and confirming on the DANASEA website or mobile app constitutes valid electronic acceptance of this general safety acknowledgment and any applicable service-specific waiver.

The platform records the accepted waiver version, displayed language, and confirmation timestamp on each sub-order for operational verification. Messages sent through chat or the AI assistant cannot substitute for completing the official waiver confirmation flow on the booking.

# 2. Vendor SOPs (Đơn vị vận hành)

## 2.1. `vendor-onboarding-listings`

- **Canonical URL:** `/vendor/sop/onboarding-listings`
- **VI Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/vendor/onboarding-and-listings.md`
- **EN Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/vendor/onboarding-and-listings.en.md`

### 2.1.1. VI (Tiếng Việt)

#### Cẩm nang Vendor · Hồ sơ và đăng dịch vụ

##### Hoàn thành hồ sơ đối tác

1. Điền đúng thông tin đơn vị vận hành và người đại diện qua cổng Vendor. Xem yêu cầu hồ sơ đang áp dụng trong ứng dụng.
2. Chuẩn bị giấy tờ xác minh pháp nhân, quyền khai thác địa điểm, phương tiện, nhân sự và bảo hiểm nếu loại hoạt động yêu cầu. Kiểm tra thời hạn và hoạt động/khu vực được phép. Gửi giấy tờ qua luồng nộp hồ sơ của DANASEA.
3. Theo dõi kết quả xét duyệt. Sửa các mục được yêu cầu và gửi lại qua quy trình. Báo cho bộ phận Vendor Ops khi giấy tờ, địa bàn, đội vận hành hoặc phạm vi bảo hiểm thay đổi. Chỉ quảng bá những thông tin về giấy phép và bảo hiểm đã được xác minh.

##### Chuẩn bị bài đăng

1. Ghi tên, danh mục, mô tả VI/EN và đơn vị thực hiện. Nêu rõ điểm tập trung, phương pháp liên hệ qua nền tảng, thời lượng và điều kiện tham gia từng option.
2. Chọn đúng dạng hoạt động và gói ghép đoàn hoặc thuê riêng. Nêu số người, giá theo đơn vị, phần bao gồm/không bao gồm, chính sách áp dụng và thời điểm tập trung.
3. Trình bày yêu cầu theo từng hoạt động như khả năng bơi, độ tuổi, phương tiện hỗ trợ, trang bị bảo hộ và ca cần ký cam kết. Nếu giới hạn chưa chốt, gửi lại bộ phận phụ trách để xác nhận trước khi quảng bá.
4. Thiết lập tọa độ tại điểm vận hành thực tế, kiểm tra ca, sức chứa và liên kết tài nguyên. Điều chỉnh khi điểm tập trung hoặc khả năng phục vụ thay đổi. Nếu hoạt động ở nhiều điểm, mô tả rõ điểm của từng ca.
5. Đăng hình ảnh đúng dịch vụ, có quyền sử dụng và mô tả trang bị thật. Gửi duyệt. Sau khi có góp ý, cập nhật mục cần sửa và kiểm tra bản công khai trước khi mở bán.

##### Dùng Listing Optimizer

Dùng kết quả để phát hiện nội dung thiếu, nhất là tiếng Anh, thông tin an toàn và giới hạn của gói. Vendor xác nhận từng đề xuất và chỉ đăng nội dung dựa trên năng lực thực tế. Nếu trợ lý nêu chi tiết mà hồ sơ chưa có, xem đó là mục cần bổ sung hoặc xác minh.

### 2.1.2. EN (English)

#### Vendor guide · Onboarding and experience listings

##### Complete your partner profile

1. Enter accurate details for the operator and its representative in the Vendor portal. Check the current document requirements in the app.
2. Prepare documents that verify the legal entity, right to operate at the location, equipment or vessels, staff and insurance where required for the activity. Check expiry dates and the activities and areas covered. Submit the documents through DANASEA's onboarding workflow.
3. Track the review, correct any items raised and resubmit through the designated workflow. Notify Vendor Operations if your documents, operating areas, crew or insurance coverage change. Advertise only verified licence and insurance details.

##### Prepare a listing

1. Add the name, category, Vietnamese and English descriptions, and the operator. Specify the meeting point, how to contact the operator through the platform, the duration and participation requirements for each option.
2. Select the correct activity format and indicate whether it is shared or private. Describe the group size, unit price, inclusions, exclusions, applicable terms and meeting time.
3. List activity-specific requirements such as swimming ability, age, support equipment, protective gear and departures that require a waiver. If a limit has not been confirmed, ask the responsible team to verify it before publishing.
4. Set coordinates for the actual operating location and check the departures, capacity and linked resources. Update them when the meeting point or operating capacity changes. If the activity uses multiple locations, make the location clear for each departure.
5. Use images that accurately represent the activity and that you have permission to use. Describe the equipment actually provided. Submit the listing for review, make any requested changes and check the public listing before accepting bookings.

##### Use Listing Optimizer

Use the results to identify gaps, especially in the English description, safety information and option limits. Review each suggestion and publish only information that reflects what you can provide. If the assistant mentions a detail that your records do not support, treat it as an item to add or verify.

## 2.2. `vendor-departures-incidents`

- **Canonical URL:** `/vendor/sop/departures-incidents`
- **VI Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/vendor/departure-and-incidents.md`
- **EN Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/vendor/departure-and-incidents.en.md`

### 2.2.1. VI (Tiếng Việt)

#### SOP Vendor · Chuẩn bị ca, check-in và sự cố

##### Trước khi mở hoặc thay đổi ca

1. Xác nhận địa điểm, giờ, sức chứa, tài nguyên và nhân sự thực tế. Đánh dấu ngày nghỉ hoặc thiết bị bảo trì để hệ thống không nhận thêm booking ngoài khả năng.
2. Xem đánh giá thời tiết theo ca, nguồn, độ mới và độ phủ. Khi cảnh báo vàng, kiểm tra chỉ số và lên kế hoạch theo dõi. Khi đỏ, chưa xác minh hoặc có thông báo dừng, kiểm tra tình trạng ca và chuyển cho điều phối/đội an toàn theo quy trình. Chỉ tăng công suất khi đủ tài nguyên và điều kiện được xác nhận.
3. Kiểm tra thông báo vùng hoạt động, điều kiện tại bến và liên lạc nội bộ. Rà yêu cầu giấy tờ, cam kết và trang bị theo danh mục. Phân công người quét QR, briefing và xử lý ca có nhu cầu đặc biệt.

##### Check-in và vắng mặt

Mở đúng ca và dùng công cụ đã cấp quyền để quét QR. Kiểm tra trạng thái xác minh và cửa sổ thời gian. Phân biệt ca ghép với thuê riêng. Nếu khách trễ, ghi nhận kết quả thực tế và hướng dẫn liên hệ hỗ trợ khi cần. Sau mốc chót ghép đoàn, xử lý theo trạng thái trả từ backend. Giữ lịch sử quét, giờ và phản hồi trong hồ sơ được phân quyền.

Ghi nhận vắng mặt khi đã xác minh khách chưa check-in hoặc tham gia, theo quy trình áp dụng. Nếu dữ kiện mâu thuẫn, đánh dấu chờ kiểm tra và giữ bằng chứng. Giải thích cho khách bước tiếp theo và kênh yêu cầu hỗ trợ.

##### Đóng ca, gián đoạn hoặc cần hỗ trợ khẩn cấp

1. Ưu tiên hành động an toàn tại chỗ theo quy trình đã phê duyệt và chỉ dẫn của người/cơ quan có thẩm quyền.
2. Trong ứng dụng, chọn đúng ca, ghi lý do chính xác, thời gian, khu vực và phạm vi ảnh hưởng. Tách yêu cầu khách, lỗi vận hành, thông báo cơ quan và thời tiết. Ghi nhận nguồn dự báo hoặc thông báo chính thức cùng thời gian phù hợp.
3. Dùng luồng tạm dừng/hủy được cấp quyền. Thông báo từng nhóm khách qua kênh sàn. Giữ dữ liệu khách riêng tư và thông báo riêng cho các đơn bị ảnh hưởng.
4. Khi khách muốn đổi lịch hoặc hoàn tiền, chuyển qua quy trình của từng đơn. Kiểm tra giá và chỗ trước khi đề xuất ca thay thế. Ghi nhận dịch vụ đã thực hiện nếu hoạt động bị gián đoạn, rồi chuyển hỗ trợ xem xét.
5. Sau sự cố, bàn giao tình trạng khách, ca, bằng chứng và người theo dõi. Kiểm tra việc tiếp nhận, thông báo, giao dịch và trạng thái mở lại theo từng luồng.

### 2.2.2. EN (English)

#### Vendor SOP · Departure preparation, check-in and incidents

##### Before opening or changing a departure

1. Confirm the location, time, capacity, resources and staff available. Mark days off or equipment maintenance to prevent bookings beyond your capacity.
2. Check the weather assessment for the departure, including its source, freshness and coverage. For a yellow alert, check the relevant measurements and plan to monitor them. For a red alert, an unverified assessment or a stop notice, check the departure status and escalate to the coordinator or safety team through the established process. Increase capacity only when resources and conditions have been confirmed.
3. Check notices for the operating area, conditions at the departure point and internal communications. Review the documents, waivers and equipment required for the activity. Assign staff to scan QR codes, run the safety briefing and assist departures with specific needs.

##### Check-in and no-shows

Open the correct departure and use the authorised tool to scan the QR code. Check the verification status and check-in window. Distinguish shared departures from private bookings. If a guest is late, record what happened and direct them to support if needed. After the shared departure's check-in cutoff, follow the status returned by the system. Keep scan records, timestamps and communications in the authorised case record.

Record a no-show once you have confirmed that the guest did not check in or take part, following the applicable process. If the evidence conflicts, mark the case for review and retain the evidence. Explain the next step and the appropriate support channel to the guest.

##### Stop a departure, handle an interruption or request urgent assistance

1. Prioritise onsite safety actions under the approved procedure and follow directions from the person or authority in charge.
2. In the app, select the correct departure and record the reason, time, area and scope of the impact. Distinguish customer requests, operator issues, official notices and weather. Record the forecast source or official notice and its relevant time.
3. Follow the authorised procedure to suspend or cancel a departure. Notify each affected group through the platform. Protect guest information and notify each affected booking separately.
4. Use each order's workflow when a guest requests a refund or change. Check the price and availability before proposing an alternative departure. If an activity was interrupted, record the service already delivered and send the case to support for review.
5. After the incident, hand over the guest and departure status, evidence and the name of the person following up. Verify receipt, notifications, transactions and any reopening status in the appropriate workflows.

## 2.3. `vendor-reviews-settlement`

- **Canonical URL:** `/vendor/sop/reviews-settlement`
- **VI Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/vendor/reviews-and-settlement.md`
- **EN Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/vendor/reviews-and-settlement.en.md`

### 2.3.1. VI (Tiếng Việt)

#### SOP Vendor · Phản hồi khách và quyết toán

##### Phản hồi đánh giá

Mở đánh giá thuộc dịch vụ của mình. Xác định phản hồi về hướng dẫn, an toàn, đúng giờ hoặc giá trị và dẫn lại phần mô tả liên quan. So sánh với lịch điều phối và hồ sơ ca khi cần xác minh. Gọi tên giả thuyết cần kiểm tra nếu chỉ có một phản ánh hoặc dữ kiện chưa đủ. Nếu chưa có dữ liệu, ghi nhận thiếu dữ liệu.

Trả lời lịch sự, ghi nhận vấn đề cụ thể và hướng khách đến hỗ trợ nếu cần kiểm tra đơn. Kiểm tra nháp do AI tạo trước khi đăng. Ưu đãi hoặc bồi hoàn cần theo chương trình và quyền được cấp. Tránh công khai thông tin khách hoặc gợi ý thanh toán ngoài nền tảng. Khi nghi đánh giá vi phạm, dùng chức năng báo cáo và gửi căn cứ.

##### Phản hồi hồ sơ khiếu nại

Mở đúng hồ sơ của đơn thuộc vendor. Tóm tắt theo dòng thời gian, ghi rõ điểm đồng ý hoặc chưa thống nhất và nộp bằng chứng qua luồng chính thức. Không dùng kênh chat AI làm nơi lưu bản chụp giấy tờ hay dữ liệu y tế. Theo dõi phản hồi của bộ phận thẩm định và tiếp tục bổ sung theo quy trình đang áp dụng.

##### Xem quyết toán và yêu cầu chi trả

Đối chiếu kỳ quyết toán, đơn đủ điều kiện, phí, ưu đãi, hoàn tiền và điều chỉnh trong portal. Nếu số liệu khác kỳ vọng, lưu mã đối soát, phạm vi đơn và khoảng thời gian rồi gửi yêu cầu hỗ trợ. Yêu cầu chi trả chỉ đi qua luồng chính thức với dữ liệu người thụ hưởng đã xác minh.

Khi theo dõi, phân biệt trạng thái kỳ quyết toán, trạng thái yêu cầu chi trả và kết quả chi trả. Trợ lý dùng số liệu từ nguồn truy vấn của vendor, hiển thị đơn vị tiền và phạm vi kỳ. Nhãn “đã phê duyệt” chưa xác nhận giao dịch đã hoàn tất.

### 2.3.2. EN (English)

#### Vendor SOP · Guest feedback and settlements

##### Respond to reviews

Open a review for one of your own services. Identify the concern about guiding, safety, punctuality or value, and refer to the relevant part of the review. Check the operations schedule and departure records when you need to verify an account. Flag any explanation that still needs checking if it rests on one report or incomplete evidence. Record when there is no evidence available.

Reply politely, acknowledge the specific issue and direct the guest to support if the order needs to be checked. Review AI-generated drafts before publishing. Any offer or compensation must follow the applicable programme and your permissions. Keep guest details private and avoid suggesting payments outside the platform. If a review may violate platform rules, use the report option and provide supporting information.

##### Respond to a dispute

Open the case tied to the order handled by your vendor account. Summarise events in chronological order, identify the points you agree or disagree with and submit evidence through the official workflow. Keep copies of identity documents and medical information out of AI chat. Follow the review team's response and provide any additional information through the applicable process.

##### Review settlements and request payouts

Check the settlement period, eligible orders, fees, promotions, refunds and adjustments in the portal. If the figures differ from what you expected, note the reconciliation reference, affected orders and time range before contacting support. Submit payout requests through the official workflow using verified beneficiary details.

Track the settlement period status, payout request status and payout outcome separately. The assistant uses data scoped to your vendor account and shows the currency and reporting period. An approved request can still be awaiting payout.

# 3. Admin SOPs (Quản trị viên)

## 3.1. `admin-cases-refunds-risk`

- **Canonical URL:** `/admin/sop/cases-refunds-risk`
- **VI Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/admin/cases-refunds-and-risk.md`
- **EN Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/admin/cases-refunds-and-risk.en.md`

### 3.1.1. VI (Tiếng Việt)

#### SOP Admin · Hỗ trợ, tranh chấp, rủi ro và hoàn tiền

##### Tiếp nhận và phân tuyến

1. Dùng quyền vai trò hiện tại để chọn hàng đợi đúng loại. Phân biệt yêu cầu hỗ trợ/đổi lịch, tranh chấp của đơn, lỗi thanh toán, cảnh báo an toàn và hồ sơ đánh giá rủi ro.
2. Xác định mã đơn con, trạng thái ca, mốc thời gian theo giờ Việt Nam, lịch sử thanh toán, phiên bản quy tắc và các bên liên quan được phép truy cập. Kiểm tra cá nhân nào có quyền xử lý và ghi nhật ký nhận việc.
3. Nếu hồ sơ trùng hoặc đã có người xử lý, liên kết và phối hợp theo luồng hiện tại. Khi có nguy cơ an toàn khẩn cấp, ưu tiên quy trình điều hành ca và chỉ dẫn hiện trường.

##### Thẩm định tranh chấp

Xem trình bày của khách, phản hồi vendor, lịch sử thao tác, dữ liệu check-in và tình trạng ca. Tách sự kiện xác minh được, lời trình bày của các bên và dữ liệu còn thiếu. Nếu chỉ có log quét, đối chiếu với phạm vi, thời gian và hồ sơ của đúng đơn. Tóm tắt cho người có quyền quyết định và ẩn dữ liệu không liên quan ngoài nhóm xử lý.

Với một ca đang xem xét, dùng trạng thái thực tế. Các trạng thái trong backend gồm `OPEN`, `UNDER_REVIEW`, `RESOLVED_REFUND`, `RESOLVED_PARTIAL` và `RESOLVED_REJECTED`. Trường hợp hoàn toàn phần, một phần hoặc bác yêu cầu cần có lý do và bằng chứng được ghi lại. Với nội dung khiếu nại thuộc cơ chế pháp lý bên ngoài, chuyển cho đầu mối có thẩm quyền.

##### Kiểm tra hoàn tiền và đối soát

Lấy preview hoặc kết quả nghiệp vụ theo đơn, lý do, số tiền thực trả và các khoản hoàn trước đó. Khi xử lý đơn nhiều hạng mục, đối chiếu riêng từng đơn con. Xác minh nguồn thanh toán, tình trạng giao dịch và ảnh hưởng tới đối soát/ưu đãi. Dùng luồng có quyền và bước xác nhận cho mọi thao tác ghi. Nếu giao dịch đang xử lý hoặc lỗi, mở tra soát trước khi kích hoạt lại.

Thông báo kết quả theo những gì hệ thống xác minh. Tách tình trạng xử lý khiếu nại, kết quả chấp thuận hoàn, trạng thái giao dịch và thời điểm ghi có.

##### Đánh giá rủi ro và kiểm duyệt

Tín hiệu về giao dịch hoặc nội dung chỉ định hướng việc xem xét. Ghi nguồn, phạm vi, thời điểm, thông tin loại trừ và phần chưa đầy đủ. Ưu tiên các hàng đợi chính thức và đóng hồ sơ theo kết luận của người có quyền. Trước khi áp dụng biện pháp với người bán hoặc người mua, kiểm tra quy tắc hiện hành, căn cứ, lịch sử thông báo và đường phản hồi.

### 3.1.2. EN (English)

#### Admin SOP · Support, disputes, risk and refunds

##### Receive and route cases

1. Use your role's current permissions to select the appropriate queue. Distinguish support or rescheduling requests, order disputes, payment issues, safety alerts and risk assessments.
2. Identify the sub-order reference, departure status, timeline in Vietnam time, payment history, rule version and the parties whose records you are authorised to access. Check who may handle the case and record who accepts it.
3. If the case is a duplicate or already assigned, link it and coordinate through the existing workflow. For an immediate safety risk, prioritise departure operations and onsite instructions.

##### Assess disputes

Review the customer's account, the vendor's response, action history, check-in data and departure status. Separate verified facts, each party's account and missing information. If scan logs are the only evidence, check their scope, time and connection to the correct order. Summarise the case for the authorised decision-maker and withhold unrelated data from anyone outside the handling team.

Use the actual status while the case is under review. Backend statuses include `OPEN`, `UNDER_REVIEW`, `RESOLVED_REFUND`, `RESOLVED_PARTIAL` and `RESOLVED_REJECTED`. Document the reasons and evidence for a full refund, partial refund or rejection. Route complaints handled through an external legal process to the appropriate contact.

##### Check refunds and reconcile transactions

Retrieve the preview or recorded outcome for the order, including the reason, amount actually paid and any previous refunds. Check each sub-order separately in a multi-item order. Verify the payment source, transaction status and impact on settlement or promotions. Use the authorised workflow and its confirmation step for any action that changes records. If a transaction is pending or has failed, start a reconciliation review before retrying it.

Report outcomes only as verified in the system. Distinguish the dispute status, refund approval, transaction status and the time funds are credited.

##### Assess risk and moderate content

Use transaction or content signals to guide review. Record the source, scope, time, exclusions and missing information. Prioritise the official queues and close the case according to the authorised reviewer's decision. Before taking action against a seller or buyer, check the current rules, evidence, notification history and the available route for a response.

## 3.2. `admin-weather-vendor-reporting`

- **Canonical URL:** `/admin/sop/weather-vendor-reporting`
- **VI Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/admin/weather-vendor-and-reporting.md`
- **EN Meta:** `status=approved`, `indexable=true`, `version=1.0`, file `knowledge/admin/weather-vendor-and-reporting.en.md`

### 3.2.1. VI (Tiếng Việt)

#### SOP Admin · Thời tiết, Vendor, báo cáo và dữ liệu

##### Xử lý cảnh báo thời tiết

1. Mở cảnh báo và xác định ca, danh mục, thời điểm, vị trí, nguồn và độ mới. Đối chiếu trạng thái đánh giá với trạng thái xử lý cảnh báo và trạng thái của ca. Con số đã hết hiệu lực hoặc kết quả tạm tính cần xác minh lại.
2. So sánh dữ liệu với quy tắc đang áp dụng và thông báo chính thức. Nếu tọa độ sai, độ phủ thiếu hoặc cảnh báo mâu thuẫn với hiện trường, ghi rõ lý do và yêu cầu xác minh. Chuyển quyết định vận hành theo quyền được cấp.
3. Khi xử lý cảnh báo, ghi actor, thời điểm, lý do, bằng chứng và đơn bị tác động. Kiểm tra trạng thái cảnh báo từ hệ thống. Các trạng thái có thể gồm `MONITORING_YELLOW`, `AWAITING_ADMIN_RESOLUTION`, `AUTO_CANCELLED_FOR_SAFETY`, `RESOLVED_CANCEL_AND_REFUND`, `RESOLVED_DISMISSED`, `RESOLVED_SAFE`. Trạng thái cảnh báo và giao dịch hoàn tiền cần được kiểm tra riêng.
4. Rà thông báo theo vai trò, xác thực khách đã được hướng dẫn và theo dõi ngoại lệ qua hàng đợi. Khi điều kiện cải thiện, chỉ mở lại theo quy trình vận hành hiện hành.

##### Xét duyệt đối tác và bài đăng

Xác minh hồ sơ thuộc đúng pháp nhân/vendor và đúng loại hoạt động. Kiểm tra hiệu lực, phạm vi địa điểm, nhân sự, thiết bị, hiển thị người bán, điều kiện tham gia, cam kết, tọa độ và ca vận hành. Ghi lý do khi yêu cầu bổ sung hoặc từ chối. Chú ý chênh lệch giữa mô tả, tài liệu đính kèm và dữ liệu hành nghề. Sử dụng luồng duyệt chính thức và lưu dấu vết.

##### Báo cáo và quyết toán

Chỉ định kỳ, múi giờ, đơn vị tiền, phạm vi và cách tính chỉ số trước khi diễn giải. Tách GMV, doanh thu ròng, hoàn, chiết khấu và chi trả. Thông tin ở dashboard phải lấy từ công cụ báo cáo đang áp dụng, đối chiếu với đối soát nếu dùng để quyết định tài chính. Giữ ranh giới vai trò khi chia sẻ báo cáo hoặc xuất dữ liệu.

##### Xử lý yêu cầu quyền riêng tư và vô hiệu hóa tri thức

Đầu mối xử lý xác minh danh tính và phạm vi yêu cầu, rà dữ liệu trên dịch vụ chính, bên xử lý và kho dẫn xuất có liên quan. Chia việc theo chủ dữ liệu, ghi quyết định, ngoại lệ lưu giữ, phản hồi và bằng chứng hoàn thành. Xác nhận quy trình giao tiếp và thời gian theo chính sách đã duyệt.

Khi tài liệu sai, hết hiệu lực hoặc bị thu hồi quyền, khóa tài liệu khỏi tập truy xuất, cập nhật bản công khai và xóa bản dẫn xuất/cache theo quy trình. Báo cho chủ tài liệu và xác minh việc tìm kiếm trả về phiên bản phù hợp, đúng vai trò.

### 3.2.2. EN (English)

#### Admin SOP · Weather alerts, vendor approval, reporting and data requests

##### Handle weather alerts

1. Open the alert and identify the departure, activity category, time, location, data source and freshness. Check the assessment status, alert handling status and departure status separately. Recheck expired measurements or provisional results.
2. Compare the data with the rule currently in effect and any official notices. If coordinates are incorrect, coverage is incomplete or the alert conflicts with onsite conditions, record the issue and ask for verification. Route the operational decision according to the assigned permissions.
3. When handling an alert, record who acted, the time, reason, evidence and affected orders. Verify the alert status in the system. Possible statuses include `MONITORING_YELLOW`, `AWAITING_ADMIN_RESOLUTION`, `AUTO_CANCELLED_FOR_SAFETY`, `RESOLVED_CANCEL_AND_REFUND`, `RESOLVED_DISMISSED` and `RESOLVED_SAFE`. Verify refund transactions separately from alert status.
4. Review notices by role, confirm guests received appropriate guidance and track exceptions in the queue. If conditions improve, reopen the departure only through the current operations procedure.

##### Review vendors and listings

Verify that the record belongs to the correct legal entity or vendor and applies to the stated activity. Check validity, locations covered, staffing, equipment, how the seller is displayed, participation conditions, waivers, coordinates and departures. Record the reason when requesting additional information or rejecting an application. Check for discrepancies between descriptions, attachments and professional records. Use the official review workflow and retain its audit trail.

##### Reporting and settlements

Specify the period, timezone, currency, scope and metric definition before interpreting a figure. Distinguish GMV, net revenue, refunds, discounts and payouts. Use the current reporting tool for dashboard figures and reconcile them if they will inform financial decisions. Respect role permissions when sharing reports or exporting data.

##### Handle privacy requests and withdraw knowledge articles

The responsible team verifies the requester's identity and scope, then checks relevant data in the primary service, with processors and in derived stores. Assign actions to the data owners and record the decisions, retention exceptions, response and evidence of completion. Verify communication procedures and timelines against the approved policy.

If an article is incorrect, expires or loses access authorisation, remove it from retrieval, update any public version and remove derived copies or caches through the applicable procedure. Notify the document owner and verify that search returns the appropriate version for the user's role.
