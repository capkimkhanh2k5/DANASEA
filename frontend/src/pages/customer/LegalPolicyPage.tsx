import { useMemo } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useLanguageStore } from '../../store/useLanguageStore';

export type PolicyTab =
  | 'terms'
  | 'privacy'
  | 'refund'
  | 'safety'
  | 'conservation'
  | 'booking-guide'
  | 'waiver'
  | 'about';

interface PolicyMeta {
  id: PolicyTab;
  titleVi: string;
  titleEn: string;
}

const POLICY_NAV: PolicyMeta[] = [
  {
    id: 'terms',
    titleVi: 'Điều khoản sử dụng và hướng dẫn khám phá dịch vụ DANASEA',
    titleEn: 'DANASEA platform terms of use, discovery & reviews',
  },
  {
    id: 'privacy',
    titleVi: 'Thông báo quyền riêng tư và xử lý dữ liệu cá nhân',
    titleEn: 'Privacy notice & personal data handling',
  },
  {
    id: 'refund',
    titleVi: 'Hủy đơn, đổi lịch, hoàn tiền và hỗ trợ',
    titleEn: 'Cancellations, changes, refunds and support',
  },
  {
    id: 'safety',
    titleVi: 'Hiểu cảnh báo thời tiết và tình trạng ca biển',
    titleEn: 'Reading weather warnings for marine activities',
  },
  {
    id: 'conservation',
    titleVi: 'Tham gia hoạt động biển và bảo vệ môi trường',
    titleEn: 'Marine participation & coral reef conservation',
  },
  {
    id: 'booking-guide',
    titleVi: 'Đặt trải nghiệm, cam kết an toàn và check-in',
    titleEn: 'Booking, safety waivers and check-in',
  },
  {
    id: 'waiver',
    titleVi: 'Cam kết an toàn biển và miễn trừ trách nhiệm',
    titleEn: 'Marine safety acknowledgment & liability waiver',
  },
  {
    id: 'about',
    titleVi: 'Thông tin nền tảng và nguyên tắc vận hành DANASEA',
    titleEn: 'DANASEA platform overview & operating principles',
  },
];

const photos = {
  conservation: { src: '/images/scenes/coral-dive.webp', vi: 'Rạn san hô dưới mặt nước', en: 'Coral reef beneath the surface' },
  about: { src: '/images/scenes/mykhe-danang-1.webp', vi: 'Bờ biển Mỹ Khê, Đà Nẵng', en: 'My Khe Beach, Da Nang' },
};

const documentStyle = 'space-y-9 sm:space-y-11 [&>p:first-child]:text-slate-600 sm:[&>p:first-child]:text-lg sm:[&>p:first-child]:leading-8';
const sectionStyle = 'scroll-mt-24 space-y-4';
const headingStyle = 'text-xl leading-snug font-semibold tracking-tight text-pretty text-slate-900 sm:text-2xl';
const stepStyle = 'scroll-mt-24 space-y-5 border-t border-slate-200 pt-7 sm:pt-9 [&>h2]:text-balance [&>p]:leading-[1.85]';

export function LegalPolicyPage() {
  const { tab } = useParams<{ tab?: string }>();
  const location = useLocation();
  const { language } = useLanguageStore();

  const isEn = useMemo(() => {
    const queryLang = new URLSearchParams(location.search).get('lang');
    if (queryLang === 'en') return true;
    if (queryLang === 'vi') return false;
    return language === 'en';
  }, [location.search, language]);

  const activeTab: PolicyTab = useMemo(() => {
    if (location.pathname === '/terms') return 'terms';
    if (location.pathname === '/privacy') return 'privacy';
    if (tab && POLICY_NAV.some((t) => t.id === tab)) return tab as PolicyTab;
    return 'refund';
  }, [location.pathname, tab]);

  const currentMeta = useMemo(() => {
    return POLICY_NAV.find((t) => t.id === activeTab) || POLICY_NAV[0];
  }, [activeTab]);

  const photo = activeTab === 'conservation' || activeTab === 'about' ? photos[activeTab] : null;
  return (
    <div className="min-h-screen bg-white pt-16 text-slate-800 sm:pt-[68px]">
      <main lang={isEn ? 'en' : 'vi'} className="mx-auto max-w-[848px] px-5 pt-9 pb-16 sm:px-8 sm:py-14 lg:py-16">
        <article className="mx-auto min-w-0 max-w-[784px] [overflow-wrap:anywhere]">
          <h1 className="mb-6 text-[28px] leading-[1.25] font-bold tracking-tight text-balance text-slate-900 sm:mb-8 sm:text-[36px] lg:text-[40px]">
            {isEn ? currentMeta.titleEn : currentMeta.titleVi}
          </h1>
          {photo && (
            <img src={photo.src} alt={isEn ? photo.en : photo.vi}
              className="mb-8 aspect-[16/9] w-full rounded-xl object-cover sm:aspect-[5/2] sm:mb-10" />
          )}
          <div className="text-base leading-[1.8] text-slate-700 [&_strong]:text-slate-900">
            {activeTab === 'terms' && <TermsDocument isEn={isEn} />}
            {activeTab === 'privacy' && <PrivacyDocument isEn={isEn} />}
            {activeTab === 'refund' && <RefundDocument isEn={isEn} />}
            {activeTab === 'safety' && <SafetyDocument isEn={isEn} />}
            {activeTab === 'conservation' && <ConservationDocument isEn={isEn} />}
            {activeTab === 'booking-guide' && <BookingGuideDocument isEn={isEn} />}
            {activeTab === 'waiver' && <WaiverDocument isEn={isEn} />}
            {activeTab === 'about' && <AboutDocument isEn={isEn} />}
          </div>

          <div className="mt-12 border-t border-slate-200 pt-6 text-sm leading-6 text-slate-600">
            <p>
              {isEn
                ? 'These platform guidelines reflect current DANASEA application behavior. Order-specific terms, hold expiration times, payment providers, and cancellation eligibility are displayed directly on your booking and order details inside the app.'
                : 'Các nội dung trên phản ánh nguyên tắc vận hành hiện hành trên ứng dụng DANASEA. Điều kiện cụ thể theo từng đơn, thời điểm hết hạn giữ chỗ, cổng thanh toán khả dụng và điều kiện hủy/hoàn được hiển thị trực tiếp trong phiên đặt và chi tiết đơn hàng của bạn.'}
            </p>
          </div>
        </article>
      </main>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------
// 1. TERMS, DISCOVERY & REVIEWS DOCUMENT
// -------------------------------------------------------------------------------------------------
function TermsDocument({ isEn }: { isEn: boolean }) {
  if (isEn) {
    return (
      <div className={documentStyle}>
        <p>
          DANASEA connects guests with third-party marine experience operators in Da Nang. By browsing, comparing, booking, or submitting reviews on the Platform, you agree to check each listing&apos;s specific terms, live availability, and order details before confirming payment.
        </p>

        <section id="scope-and-roles" className={sectionStyle}>
          <h2 className={headingStyle}>1. Platform Role &amp; Service Operators</h2>
          <p>
            1.1 DANASEA provides search, reservation, payment integration, check-in, and operational weather monitoring tools connecting guests with listed operators. Unless explicitly stated otherwise, marine activities are delivered by the named operator on the service listing.
          </p>
          <p>
            1.2 Guests must maintain accurate account information, keep login credentials and one-time codes private, and follow safety briefings and operator instructions onsite.
          </p>
        </section>

        <section id="discovery-search" className={sectionStyle}>
          <h2 className={headingStyle}>2. Finding Experiences That Fit Your Trip</h2>
          <p>
            2.1 When searching with the assistant or filters, specify your preferred activity, area, date or time window, number of participants, and budget (clarifying whether the budget is per person or for the entire group, and the currency). Mention constraints such as beginner-friendly options, non-swimmers, or shared vs. private departures.
          </p>
          <p>
            2.2 Service descriptions help identify candidate experiences, while live dates, remaining seats, prices, participation requirements, and weather status must still be verified against current booking data.
          </p>
        </section>

        <section id="compare-promos-itinerary" className={sectionStyle}>
          <h2 className={headingStyle}>3. Comparing Options, Promotions &amp; Itineraries</h2>
          <p>
            3.1 Always compare options for the same date and party size, checking inclusions, duration, meeting point, weather conditions, and the total amount shown at checkout.
          </p>
          <p>
            3.2 Promotions, vouchers, and flash sales depend on current campaign validity, quota, eligible options, and terms at the moment of checkout. Suggested or saved itineraries do not reserve inventory until you complete booking confirmation and payment.
          </p>
        </section>

        <section id="booking-and-refund-terms" className={sectionStyle}>
          <h2 className={headingStyle}>4. Holds, Waivers, Cancellations &amp; Disputes</h2>
          <p>
            4.1 Booking holds remain valid until the expiration timestamp shown in your booking session. Where an activity requires a safety waiver, acceptance is completed per sub-order before checkout using the version displayed in the app.
          </p>
          <p>
            4.2 Cancellation refunds depend on the policy snapshot saved on your order, the cancellation reason, and timing; always check the read-only cancellation preview inside your order before confirming. In-app dispute eligibility is governed by your order state and applicable filing windows, separate from statutory consumer rights under Vietnamese law.
          </p>
        </section>

        <section id="reviews-guidelines" className={sectionStyle}>
          <h2 className={headingStyle}>5. Reading &amp; Submitting Reviews</h2>
          <p>
            5.1 Review summaries reflect verified reviews accessible in the system and separate reported guest observations from unverified causes. When no eligible reviews exist yet, check the service details or ask the operator directly.
          </p>
          <p>
            5.2 Once an item is eligible for review after completion, share honest feedback from your own experience without posting other guests&apos; personal information or off-platform solicitation links. Use the report option if content violates platform guidelines.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className={documentStyle}>
      <p>
        DANASEA là nền tảng kết nối du khách với các đơn vị vận hành trải nghiệm biển tại Đà Nẵng. Khi truy cập, tìm kiếm, so sánh, đặt chỗ hoặc gửi đánh giá trên nền tảng, quý khách đồng ý đối chiếu điều kiện cụ thể của từng dịch vụ, chỗ trống hiện hành và thông tin hiển thị ngay trên đơn hàng.
      </p>

      <section id="scope-and-roles" className={sectionStyle}>
        <h2 className={headingStyle}>1. Vai trò nền tảng và đơn vị vận hành</h2>
        <p>
          1.1 DANASEA cung cấp công cụ tìm kiếm, giữ chỗ, tích hợp thanh toán, check-in QR và theo dõi điều kiện thời tiết biển cho các trải nghiệm do đơn vị vận hành đăng tải. Trừ khi có thông báo khác, dịch vụ tại bến do đúng đơn vị vận hành nêu trên trang dịch vụ trực tiếp thực hiện.
        </p>
        <p>
          1.2 Người dùng có trách nhiệm bảo mật thông tin đăng nhập, mã OTP và tuân thủ hướng dẫn an toàn của đơn vị vận hành cũng như cơ quan chức năng tại hiện trường.
        </p>
      </section>

      <section id="discovery-search" className={sectionStyle}>
        <h2 className={headingStyle}>2. Tìm theo nhu cầu chuyến đi</h2>
        <p>
          2.1 Khi tìm trải nghiệm hoặc hỏi trợ lý, hãy nêu rõ hoạt động quan tâm, khu vực, ngày hoặc khung giờ, số người và ngân sách (nêu rõ ngân sách tính cho cả nhóm hay mỗi người và đơn vị tiền tệ), cùng các lưu ý như người mới, không biết bơi hoặc nhu cầu ghép đoàn/thuê riêng.
        </p>
        <p>
          2.2 Nội dung mô tả dịch vụ giúp tìm ứng viên phù hợp, nhưng ngày giờ, chỗ trống, giá thực tế theo số người và trạng thái thời tiết luôn phải đối chiếu theo dữ liệu hiện hành tại thời điểm đặt.
        </p>
      </section>

      <section id="compare-promos-itinerary" className={sectionStyle}>
        <h2 className={headingStyle}>3. So sánh, ưu đãi và lịch trình</h2>
        <p>
          3.1 Khi so sánh các lựa chọn, hãy đối chiếu trên cùng ngày và cùng số lượng khách, kiểm tra phần bao gồm, thời lượng, điểm đón, điều kiện thời tiết, điều kiện tham gia và tổng giá thực tế tại bước thanh toán.
        </p>
        <p>
          3.2 Ưu đãi, voucher và flash sale phụ thuộc vào thời gian hiệu lực, quota còn lại, gói áp dụng và điều kiện tại thời điểm thanh toán. Lịch trình gợi ý hoặc đã lưu chỉ là phương án sắp xếp và không tự giữ chỗ tồn kho trước khi bạn xác nhận đặt chỗ.
        </p>
      </section>

      <section id="booking-and-refund-terms" className={sectionStyle}>
        <h2 className={headingStyle}>4. Giữ chỗ, cam kết, hủy đơn và khiếu nại</h2>
        <p>
          4.1 Chỗ được giữ đến thời điểm hết hạn hiển thị trực tiếp trong phiên đặt. Với các hạng mục yêu cầu cam kết an toàn, người đặt hoàn thành xác nhận theo đúng phiên bản và ngôn ngữ hiển thị trên từng hạng mục của đơn trước khi thanh toán.
        </p>
        <p>
          4.2 Mức hoàn khi hủy phụ thuộc phiên bản chính sách gắn trên đơn, lý do và thời điểm xử lý; hãy mở xem trước hủy trong chi tiết đơn trước khi xác nhận. Khả năng gửi khiếu nại trong ứng dụng tuân theo trạng thái và cửa sổ kỹ thuật hiển thị trên đơn, tách biệt với các quyền khiếu nại theo quy định pháp luật hiện hành.
        </p>
      </section>

      <section id="reviews-guidelines" className={sectionStyle}>
        <h2 className={headingStyle}>5. Đọc và gửi đánh giá</h2>
        <p>
          5.1 Bản tóm tắt đánh giá dựa trên các đánh giá hợp lệ hiện có trong hệ thống và tách biệt nội dung khách phản ánh với các suy đoán chưa được xác minh. Nếu dịch vụ chưa có đánh giá hợp lệ, hãy kiểm tra thông tin mô tả và liên hệ đơn vị vận hành để xác minh thêm.
        </p>
        <p>
          5.2 Khi đơn đủ điều kiện đánh giá sau khi hoàn thành, quý khách chia sẻ phản hồi trung thực từ trải nghiệm thực tế, không đăng thông tin cá nhân của người khác hoặc nội dung chèo kéo giao dịch ngoài sàn. Sử dụng tính năng báo cáo khi phát hiện nội dung không phù hợp.
        </p>
      </section>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------
// 2. PRIVACY NOTICE (POL-08)
// -------------------------------------------------------------------------------------------------
function PrivacyDocument({ isEn }: { isEn: boolean }) {
  if (isEn) {
    return (
      <div className={documentStyle}>
        <p>
          This Privacy Notice explains how DANASEA processes, retains, and handles personal data in alignment with Vietnam&apos;s Law on Personal Data Protection No. 91/2025/QH15, Decree No. 356/2025/ND-CP, and applicable platform regulations.
        </p>

        <section id="account-security" className={sectionStyle}>
          <h2 className={headingStyle}>1. Protecting Your Account &amp; Order Details</h2>
          <p>
            1.1 Never share passwords, one-time verification codes (OTP), payment card details, or QR tickets outside official application flows.
          </p>
          <p>
            1.2 Booking, order status, and check-in QR codes are only accessible to the authenticated account owner or authorized platform staff for operational verification. If you suspect unauthorized access, contact the privacy and support channel promptly.
          </p>
        </section>

        <section id="data-categories" className={sectionStyle}>
          <h2 className={headingStyle}>2. Categories, Third-Party Processors &amp; Retention</h2>
          <p>
            2.1 <strong>Account, Booking &amp; Support Data:</strong> Account contact fields (name, email, phone, locale), bookings, safety waiver acceptance records, QR check-in history, and support/dispute records used to confirm departures and handle support requests. Standard user profiles do not collect national ID (CCCD) numbers or store payment card numbers/CVV in plain text.
          </p>
          <p>
            2.2 <strong>Integrated Third-Party Services &amp; AI Processing:</strong> Depending on the feature you use, necessary data is processed through integrated services including payment gateways (VNPay, PayOS, ZaloPay, PayPal), Google OAuth2 sign-in, Cloudinary media storage, transactional email delivery, marine weather lookup by coordinates (without personal user data), and AI assistant inference. Do not submit CCCD, passport numbers, health records, or card details into chat messages.
          </p>
          <p>
            2.3 <strong>Retention:</strong> Retention depends on the data category, the processing purpose, and legal obligations. Transaction, payment, or invoice records may need to be retained as required by applicable rules. Contact the privacy channel to ask which period applies to your data.
          </p>
        </section>

        <section id="data-requests" className={sectionStyle}>
          <h2 className={headingStyle}>3. Exercising Data Subject Rights</h2>
          <p>
            3.1 Under applicable Vietnamese data protection law, you may inspect or update profile details in your account, manage personalization preferences, or submit a request to access, restrict, or delete personal data by emailing{' '}
            <a href="mailto:support@danasea.vn" className="font-semibold text-sky-700 underline">
              support@danasea.vn
            </a>
            . The privacy team will explain the verification process. Response and completion periods depend on the request and applicable rules, including Article 5 of Decree No. 356/2025/ND-CP.
          </p>
          <p>
            3.2 Requests relating to another person&apos;s account cannot be fulfilled through the AI assistant or without valid legal authorization.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className={documentStyle}>
      <p>
        Thông báo quyền riêng tư này mô tả cách DANASEA tiếp nhận, lưu trữ và xử lý dữ liệu cá nhân theo Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15, Nghị định số 356/2025/NĐ-CP và các quy định vận hành hiện hành của nền tảng.
      </p>

      <section id="account-security" className={sectionStyle}>
        <h2 className={headingStyle}>1. Giữ an toàn cho tài khoản và thông tin đơn</h2>
        <p>
          1.1 Không chia sẻ mật khẩu, mã xác thực OTP, thông tin thẻ thanh toán hoặc mã QR vé ra ngoài các luồng chính thức của ứng dụng.
        </p>
        <p>
          1.2 Thông tin chi tiết đơn hàng, lịch sử giao dịch và mã QR chỉ hiển thị cho đúng chủ tài khoản đã xác thực hoặc nhân sự có thẩm quyền kiểm tra vận hành. Khi nghi ngờ truy cập trái phép, hãy liên hệ ngay qua kênh hỗ trợ quyền riêng tư.
        </p>
      </section>

      <section id="data-categories" className={sectionStyle}>
        <h2 className={headingStyle}>2. Nhóm dữ liệu, bên xử lý và thời hạn lưu trữ</h2>
        <p>
          2.1 <strong>Dữ liệu tài khoản, đơn đặt và hỗ trợ:</strong> Họ tên, email, số điện thoại, ngôn ngữ hiển thị, đơn đặt chỗ, xác nhận cam kết an toàn, lịch sử check-in QR và hồ sơ khiếu nại/hỗ trợ. Hồ sơ người dùng chuẩn không thu thập số CCCD và không lưu số thẻ/CVV dạng văn bản thuần.
        </p>
        <p>
          2.2 <strong>Dịch vụ tích hợp thứ ba và xử lý AI:</strong> Tùy tính năng sử dụng, dữ liệu cần thiết được xử lý qua cổng thanh toán (VNPay, PayOS, ZaloPay, PayPal), đăng nhập Google OAuth2, lưu trữ ảnh Cloudinary, dịch vụ gửi email giao dịch, tra cứu thời tiết theo tọa độ (không gửi PII người dùng) và mô hình Trợ lý AI. Không nhập số CCCD/Hộ chiếu, hồ sơ sức khỏe hoặc thông tin thẻ vào khung chat.
        </p>
        <p>
          2.3 <strong>Thời hạn lưu giữ:</strong> Thời hạn lưu giữ phụ thuộc vào loại dữ liệu, mục đích xử lý và nghĩa vụ pháp lý. Chứng từ giao dịch, thanh toán hoặc hóa đơn có thể cần được lưu theo quy định áp dụng. Qua kênh quyền riêng tư, bạn có thể hỏi thời hạn áp dụng cho dữ liệu của mình.
        </p>
      </section>

      <section id="data-requests" className={sectionStyle}>
        <h2 className={headingStyle}>3. Gửi yêu cầu về dữ liệu cá nhân</h2>
        <p>
          3.1 Theo quy định pháp luật về bảo vệ dữ liệu cá nhân, bạn có thể xem hoặc cập nhật hồ sơ cá nhân, bật/tắt cá nhân hóa gợi ý trong cài đặt tài khoản, hoặc gửi yêu cầu truy cập, hạn chế xử lý hay xóa dữ liệu tới{' '}
          <a href="mailto:support@danasea.vn" className="font-semibold text-sky-700 underline">
            support@danasea.vn
          </a>
          . Bộ phận phụ trách sẽ hướng dẫn xác minh chính chủ. Thời hạn phản hồi và xử lý phụ thuộc vào loại yêu cầu và quy định áp dụng, gồm Điều 5 Nghị định 356/2025/NĐ-CP.
        </p>
        <p>
          3.2 Hệ thống không cung cấp dữ liệu tài khoản của người khác qua trợ lý hoặc khi không có thẩm quyền hợp lệ.
        </p>
      </section>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------
// 3. REFUND, RESCHEDULE, DISPUTE & SUPPORT DOCUMENT (POL-02, POL-03, POL-04)
// -------------------------------------------------------------------------------------------------
function RefundDocument({ isEn }: { isEn: boolean }) {
  if (isEn) {
    return (
      <div className={documentStyle}>
        <p>
          DANASEA evaluates cancellation and refund eligibility per booking item based on the policy version saved on your order, the cancellation reason, and timing. Always inspect your order details and cancellation preview in the app before taking action.
        </p>

        <section id="cancellation-preview" className={sectionStyle}>
          <h2 className={headingStyle}>1. Preview a Cancellation</h2>
          <p>
            1.1 Open your order and request a cancellation preview when available. Review each affected sub-order, applicable conditions, estimated refund amount, and reason. Older orders may carry a different saved policy version (for example, legacy tiered terms) than newly placed orders.
          </p>
          <p>
            1.2 The preview is strictly read-only. If you are still deciding, stop at preview. Confirming a cancellation and completing a refund transaction through the payment gateway are separate steps, and promotional voucher values depend on the net eligible amount paid.
          </p>
        </section>

        <section id="weather-and-operator-changes" className={sectionStyle}>
          <h2 className={headingStyle}>2. When Weather or the Operator Affects a Departure</h2>
          <p>
            2.1 Check your app notifications and the slot or order status. A weather forecast or colour alert alone does not confirm that a departure has been cancelled.
          </p>
          <p>
            2.2 If the departure is cancelled by the operator or platform safety workflow, review the resolution and refund status for each affected item. If an activity is interrupted after starting, keep notices and details of the service portion used and submit a support request for case-by-case review; any voucher or partial adjustment depends on the verified order outcome.
          </p>
        </section>

        <section id="reschedule-request" className={sectionStyle}>
          <h2 className={headingStyle}>3. Request a Different Date or Time</h2>
          <p>
            3.1 Check your order details to see whether submitting a schedule change or support request is available. Select your desired date or slot if offered, review the request summary, and submit it for review.
          </p>
          <p>
            3.2 Submitting a request does not immediately modify or reserve a new slot. A new departure takes effect only after the request is reviewed and approved against availability and pricing, and your order reflects the updated departure.
          </p>
        </section>

        <section id="dispute-and-refund-status" className={sectionStyle}>
          <h2 className={headingStyle}>4. File a Dispute or Check a Refund</h2>
          <p>
            4.1 Open your order details to check whether in-app dispute filing is available for your item (the platform&apos;s technical filing window runs from the experience date up to day +7 inclusive under current backend checks, subject to order status). Describe what occurred, upload evidence through the official flow without exposing third-party personal data, or use the published in-app support channel if the option is unavailable. In-app dispute handling is separate from your statutory rights under Vietnamese law.
          </p>
          <p>
            4.2 Track the support/dispute case status, refund record status, and payment gateway settlement separately. Settlement timing depends on the payment provider and bank processing; if funds have not arrived, request a transaction check through the app using your order code.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className={documentStyle}>
      <p>
        DANASEA tính toán điều kiện hủy và hoàn tiền theo từng hạng mục (đơn con) dựa trên phiên bản chính sách đã lưu tại thời điểm đặt đơn, lý do và thời điểm xử lý. Luôn kiểm tra chi tiết đơn và màn hình xem trước hủy trong ứng dụng trước khi xác nhận.
      </p>

      <section id="cancellation-preview" className={sectionStyle}>
        <h2 className={headingStyle}>1. Xem trước khi hủy</h2>
        <p>
          1.1 Mở chi tiết đơn hàng và chọn tính năng xem trước hủy khi khả dụng để kiểm tra từng hạng mục bị ảnh hưởng, điều kiện áp dụng, số tiền hoàn dự kiến và lý do. Đơn cũ và đơn mới có thể mang phiên bản chính sách khác nhau; hệ thống luôn áp dụng theo phiên bản đã lưu trên đơn đó.
        </p>
        <p>
          1.2 Bước xem trước chỉ đọc dữ liệu và không làm thay đổi đơn. Nếu mới đang cân nhắc, hãy dừng ở bước xem trước. Việc xác nhận hủy đơn và việc giao dịch hoàn tiền về tài khoản qua cổng thanh toán là hai bước riêng biệt; số tiền đủ điều kiện hoàn căn cứ vào phần thanh toán thực tế sau khấu trừ ưu đãi (nếu có).
        </p>
      </section>

      <section id="weather-and-operator-changes" className={sectionStyle}>
        <h2 className={headingStyle}>2. Chuyến bị thay đổi bởi thời tiết hoặc đơn vị vận hành</h2>
        <p>
          2.1 Kiểm tra thông báo trong ứng dụng và trạng thái ca hoặc đơn hàng. Bản thân một bản tin dự báo hoặc cảnh báo màu mới xuất hiện chưa xác nhận ca đã bị hủy.
        </p>
        <p>
          2.2 Nếu hệ thống hoặc đơn vị vận hành xác nhận hủy ca, hãy xem hướng xử lý và trạng thái hoàn tiền cho từng hạng mục bị ảnh hưởng. Trường hợp chuyến bị gián đoạn khi đang diễn ra, hãy lưu thông báo và thông tin phần dịch vụ đã sử dụng rồi gửi yêu cầu hỗ trợ để được xác minh và xử lý theo từng trường hợp; mọi hình thức hoàn một phần hoặc voucher (nếu có) phụ thuộc kết quả duyệt trên đơn.
        </p>
      </section>

      <section id="reschedule-request" className={sectionStyle}>
        <h2 className={headingStyle}>3. Đổi ca hoặc đổi ngày</h2>
        <p>
          3.1 Kiểm tra trong chi tiết đơn xem hạng mục có hỗ trợ gửi yêu cầu đổi lịch hay không. Chọn ngày hoặc ca mong muốn nếu ứng dụng cho phép, kiểm tra nội dung rồi gửi yêu cầu.
        </p>
        <p>
          3.2 Việc gửi yêu cầu không tự động giữ chỗ hay đổi ca ngay lập tức. Ca mới chỉ có hiệu lực sau khi yêu cầu được tiếp nhận, kiểm tra giá/chỗ trống và được phê duyệt, đồng thời đơn hàng hiển thị thông tin ca mới.
        </p>
      </section>

      <section id="dispute-and-refund-status" className={sectionStyle}>
        <h2 className={headingStyle}>4. Khiếu nại và theo dõi hoàn tiền</h2>
        <p>
          4.1 Mở chi tiết đơn hàng để xem khả năng gửi khiếu nại trực tiếp trên ứng dụng (cửa sổ kỹ thuật hiện hành cho phép gửi từ ngày trải nghiệm đến hết ngày +7 tùy trạng thái đơn). Mô tả rõ sự việc, tải bằng chứng qua luồng chính thức và tránh đưa thông tin cá nhân của khách khác; nếu nút khiếu nại không khả dụng, hãy dùng kênh hỗ trợ công bố trong ứng dụng. Quy trình khiếu nại trên ứng dụng tách biệt với các quyền khiếu nại theo pháp luật.
        </p>
        <p>
          4.2 Theo dõi tách biệt trạng thái yêu cầu hỗ trợ/khiếu nại, trạng thái lệnh hoàn tiền và kết quả ghi có từ cổng thanh toán hoặc ngân hàng. Nếu trạng thái đã hoàn nhưng tiền chưa về tài khoản, gửi yêu cầu tra soát theo mã đơn qua kênh hỗ trợ trong ứng dụng và tuyệt đối giữ bí mật OTP, thẻ và mật khẩu.
        </p>
      </section>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------
// 4. WEATHER & MARITIME SAFETY DOCUMENT (POL-03, POL-11, POL-13)
// -------------------------------------------------------------------------------------------------
function SafetyDocument({ isEn }: { isEn: boolean }) {
  if (isEn) {
    return (
      <div className={documentStyle}>
        <p>
          DANASEA evaluates marine weather risk per activity category, location, departure time, and valid forecast data. Always read both the alert colour and the data status alongside operator notices before departing.
        </p>

        <section id="assessment-colours" className={sectionStyle}>
          <h2 className={headingStyle}>1. DANASEA Assessment Colours</h2>
          <p>
            1.1 <strong>GREEN:</strong> Evaluated inputs show no threshold exceedance under the active category configuration. Still verify forecast coverage, freshness, slot status, and onsite operator guidance before departing.
          </p>
          <p>
            1.2 <strong>YELLOW:</strong> Caution or closer monitoring is required. Some incomplete or stale responses may also carry a yellow indicator, so always check the assessment status and reason alongside the colour. A valid yellow alert means caution—not unconditional clearance.
          </p>
          <p>
            1.3 <strong>RED:</strong> High-risk condition under category safety rules or fatal thunderstorm codes. Check whether the slot is paused, under review, or cancelled in your order and follow official and onsite stop instructions.
          </p>
        </section>

        <section id="forecast-confidence" className={sectionStyle}>
          <h2 className={headingStyle}>2. Forecast Confidence &amp; Data Status</h2>
          <p>
            2.1 <strong>PROVISIONAL:</strong> Part of the assessment relies on model-estimated marine data or partial coverage (for example, longer-range slots). Revalidate closer to departure.
          </p>
          <p>
            2.2 <strong>UNKNOWN, STALE, or WAITING_FOR_FORECAST:</strong> Location coordinates or forecast data are missing, the forecast has expired, or the slot is outside the direct forecast horizon. No verified safety conclusion can be drawn—check again later or confirm with the operator.
          </p>
          <p>
            2.3 <strong>NOT_REQUIRED:</strong> The current workflow does not require a marine slot assessment for that item. Follow local authority rules and operator safety briefings.
          </p>
        </section>

        <section id="marine-measurements" className={sectionStyle}>
          <h2 className={headingStyle}>3. Common Marine Measurements</h2>
          <p>
            3.1 Evaluation metrics include wave height (m), sustained wind speed and wind gusts (km/h), ocean current speed (m/s—subject to nearshore model limitations), visibility (m), and WMO thunderstorm/weather codes.
          </p>
          <p>
            3.2 Safety thresholds vary by activity category and active system configuration rather than a single global cutoff. When reading a slot assessment, always check the service category, area, departure time, timestamp, freshness, and actual values returned by the live tool.
          </p>
        </section>

        <section id="official-bulletins" className={sectionStyle}>
          <h2 className={headingStyle}>4. Official Bulletins &amp; Onsite Notices</h2>
          <p>
            4.1 Official natural-disaster risk levels under Vietnam&apos;s Decision 18/2021/QD-TTg define up to five levels tied to a specific hazard, geographic area, and validity window. DANASEA&apos;s category colour cannot be converted directly into official disaster risk levels.
          </p>
          <p>
            4.2 When competent authorities or onsite harbor staff issue a closure, suspension, or warning notice, always follow official and onsite instructions first even if the app forecast appears green or pending.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className={documentStyle}>
      <p>
        DANASEA đánh giá rủi ro thời tiết biển theo danh mục hoạt động, vị trí, khung giờ ca và dữ liệu dự báo còn hiệu lực. Luôn đọc đồng thời màu đánh giá, trạng thái độ tin cậy dữ liệu và thông báo điều hành trước khi di chuyển.
      </p>

      <section id="assessment-colours" className={sectionStyle}>
        <h2 className={headingStyle}>1. Màu đánh giá của DANASEA</h2>
        <p>
          1.1 <strong>Xanh · GREEN:</strong> Không thấy chỉ dấu vượt ngưỡng trong các thông số đã đánh giá theo cấu hình hiện hành của danh mục. Vẫn cần kiểm tra độ phủ, độ mới của dự báo, trạng thái ca và hướng dẫn của đơn vị vận hành trước giờ khởi hành.
        </p>
        <p>
          1.2 <strong>Vàng · YELLOW:</strong> Có yếu tố cần thận trọng hoặc theo dõi sát. Một số phản hồi thiếu dữ liệu hoặc quá hạn cũng có thể gắn màu vàng, vì vậy phải đọc cả trạng thái và lý do đi kèm. Cảnh báo vàng hợp lệ mang nghĩa cần thận trọng, không mặc định là an toàn tuyệt đối.
        </p>
        <p>
          1.3 <strong>Đỏ · RED:</strong> Có chỉ số rủi ro cao hoặc mã dông nguy hiểm theo quy tắc an toàn. Xem thông báo điều hành và trạng thái ca để biết ca đang tạm dừng, đang xem xét hay đã hủy, và tuân thủ hướng dẫn dừng tại địa điểm.
        </p>
      </section>

      <section id="forecast-confidence" className={sectionStyle}>
        <h2 className={headingStyle}>2. Độ tin cậy và tình trạng dữ liệu</h2>
        <p>
          2.1 <strong>Tạm tính · PROVISIONAL:</strong> Một phần dữ liệu dựa trên ước tính mô hình hoặc chưa có độ phủ hải văn đầy đủ. Kết quả có thể thay đổi và cần kiểm tra lại gần giờ khởi hành.
        </p>
        <p>
          2.2 <strong>Chưa xác minh · UNKNOWN, STALE, WAITING_FOR_FORECAST:</strong> Thiếu tọa độ hoặc dữ liệu, dự báo đã hết hiệu lực, hoặc ca nằm ngoài chân trời dự báo trực tiếp. Hệ thống chưa thể kết luận cho ca này; hãy kiểm tra lại sau hoặc xác minh với đơn vị vận hành.
        </p>
        <p>
          2.3 <strong>NOT_REQUIRED:</strong> Hạng mục không yêu cầu đánh giá thời tiết biển riêng cho ca. Vẫn tuân thủ hướng dẫn của địa phương và đơn vị tổ chức.
        </p>
      </section>

      <section id="marine-measurements" className={sectionStyle}>
        <h2 className={headingStyle}>3. Các thông số thường gặp</h2>
        <p>
          3.1 Các thông số đánh giá gồm chiều cao sóng (m), tốc độ gió duy trì và gió giật (km/h), dòng chảy (m/s — mô hình có giới hạn gần bờ), tầm nhìn (m) và mã thời tiết dông sét WMO.
        </p>
        <p>
          3.2 Ngưỡng áp dụng thay đổi theo từng danh mục trải nghiệm và cấu hình hiện hành chứ không dùng một con số cố định cho mọi dịch vụ. Khi đọc giải thích cảnh báo, luôn đối chiếu dịch vụ, khu vực, giờ ca, thời điểm cập nhật, độ mới và chỉ số do công cụ trả về.
        </p>
      </section>

      <section id="official-bulletins" className={sectionStyle}>
        <h2 className={headingStyle}>4. Bản tin chính thức và thông báo tại bến</h2>
        <p>
          4.1 Cấp độ rủi ro thiên tai của cơ quan khí tượng theo Điều 4 Quyết định 18/2021/QĐ-TTg gồm tối đa 5 cấp gắn với hiện tượng, khu vực và thời gian cụ thể trong bản tin. Màu đánh giá của DANASEA là đánh giá riêng cho dịch vụ/ca và không quy đổi trực tiếp sang cấp số trong bản tin chính thức.
        </p>
        <p>
          4.2 Khi có lệnh đóng vùng, tạm dừng hoặc cảnh báo tại hiện trường từ cơ quan có thẩm quyền hoặc đơn vị vận hành, luôn ưu tiên tuân thủ hướng dẫn tại chỗ ngay cả khi ứng dụng vẫn hiển thị màu xanh hoặc đang cập nhật.
        </p>
      </section>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------
// 5. PARTICIPATION & CONSERVATION DOCUMENT (POL-06, POL-10)
// -------------------------------------------------------------------------------------------------
function ConservationDocument({ isEn }: { isEn: boolean }) {
  if (isEn) {
    return (
      <div className={documentStyle}>
        <p>
          Participating responsibly in Da Nang marine experiences helps protect both guests and coastal ecosystems. Always confirm activity-specific participation criteria and follow onsite guidance from instructors and local authorities.
        </p>

        <section id="participation-requirements" className={sectionStyle}>
          <h2 className={headingStyle}>1. Participation Requirements</h2>
          <p>
            1.1 Check the specific requirements of the activity and option you selected. Age ranges, height limits, swimming ability, protective gear, and support arrangements depend on the operator and site. If traveling with children, beginners, or non-swimmers, confirm suitability with the operator before payment.
          </p>
          <p>
            1.2 Arrive at the designated meeting point, listen to the safety briefing, wear fitted protective equipment provided, stay within the briefed zone, and stop immediately if conditions change or the coordinator instructs.
          </p>
        </section>

        <section id="coral-and-marine-protection" className={sectionStyle}>
          <h2 className={headingStyle}>2. Protecting Coral Reefs &amp; Coastal Waters</h2>
          <p>
            2.1 Observe marine wildlife from a respectful distance. Do not touch, stand on, step on, break, or remove coral or marine organisms. Keep personal trash and belongings secured and dispose of waste in designated onshore bins.
          </p>
          <p>
            2.2 Operators and vessel crews must use approved mooring or pickup/drop-off points under local guidance. Exact GPS boundaries and active restricted zones vary by site and date—verify current local notices rather than relying on static estimates.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className={documentStyle}>
      <p>
        Tuân thủ điều kiện tham gia và quy tắc ứng xử thân thiện môi trường giúp bảo đảm an toàn cho du khách và bảo vệ hệ sinh thái biển Đà Nẵng. Luôn kiểm tra yêu cầu của đúng dịch vụ đã chọn và nghe theo hướng dẫn trực tiếp tại điểm trải nghiệm.
      </p>

      <section id="participation-requirements" className={sectionStyle}>
        <h2 className={headingStyle}>1. Điều kiện tham gia</h2>
        <p>
          1.1 Đọc kỹ điều kiện của đúng hoạt động và gói đã chọn. Giới hạn tuổi, chiều cao, yêu cầu biết bơi, trang bị và phương án hỗ trợ phụ thuộc vào đơn vị vận hành và địa điểm. Nếu đi cùng trẻ em, người mới hoặc người chưa biết bơi, hãy xác nhận với đơn vị vận hành trước khi thanh toán; chỉ cung cấp thông tin sức khỏe qua kênh được chỉ định khi thực sự cần thiết.
        </p>
        <p>
          1.2 Đến đúng điểm tập trung, nghe hướng dẫn của người phụ trách, kiểm tra vừa vặn thiết bị bảo hộ, di chuyển trong phạm vi được phổ biến và tuân thủ yêu cầu dừng nếu điều kiện thay đổi.
        </p>
      </section>

      <section id="coral-and-marine-protection" className={sectionStyle}>
        <h2 className={headingStyle}>2. Bảo vệ rạn san hô và khu vực biển</h2>
        <p>
          2.1 Quan sát sinh vật biển từ khoảng cách phù hợp; không chạm, đứng, giẫm đạp hoặc lấy san hô và sinh vật biển. Thu gom rác cá nhân, tránh làm rơi vật dụng xuống biển và bỏ rác đúng nơi quy định trên bờ.
        </p>
        <p>
          2.2 Phương tiện phải neo đậu và đón trả tại vị trí được phép theo hướng dẫn địa phương. Ranh giới cụ thể và lệnh đóng vùng có thể thay đổi theo địa điểm và ngày đi, nên luôn kiểm tra thông báo địa phương và hỏi đơn vị tổ chức khi cần xác minh vị trí được phép xuống nước.
        </p>
      </section>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------
// 6. BOOKING, WAIVERS & CHECK-IN GUIDE (POL-01, POL-05, POL-06, POL-07)
// -------------------------------------------------------------------------------------------------
function BookingGuideDocument({ isEn }: { isEn: boolean }) {
  if (isEn) {
    return (
      <div className={documentStyle}>
        <p>
          Follow the booking, safety waiver, payment, and check-in guidelines below to make sure your reservation details match current system status.
        </p>

        <section id="select-and-hold" className={stepStyle}>
          <h2 className={headingStyle}><span className="text-sky-800">{isEn ? 'Step' : 'Bước'} 1.</span>{' '}Select an Experience &amp; Hold Places</h2>
          <p>
            1.1 Check the activity, service option, guest count, date, departure time, and meeting point. Review the operator, participation requirements, inclusions, price, and cancellation terms before paying.
          </p>
          <p>
            1.2 Places are held until the expiration time displayed during your active booking session. If the hold expires before payment confirmation, check your order status and slot availability before paying again or selecting a new departure.
          </p>
        </section>

        <section id="group-and-waiver" className={stepStyle}>
          <h2 className={headingStyle}><span className="text-sky-800">{isEn ? 'Step' : 'Bước'} 2.</span>{' '}Booking for a Group &amp; Accepting a Waiver</h2>
          <p>
            2.1 A single booking can contain multiple items (sub-orders). Open each item to verify location, time, headcount, and safety waiver requirements. Where a waiver is required, the booking holder completes the waiver acceptance flow on that item in the displayed version and language before checkout.
          </p>
          <p>
            2.2 A chat message cannot accept a waiver or submit ID documents on your behalf. Confirm any participant-level, minor, guardian, or identification requirements through the official order flow and directly with the operator.
          </p>
        </section>

        <section id="payment-and-qr" className={stepStyle}>
          <h2 className={headingStyle}><span className="text-sky-800">{isEn ? 'Step' : 'Bước'} 3.</span>{' '}Payment &amp; Check-In QR</h2>
          <p>
            3.1 Complete payment using an active payment method displayed at checkout. Always verify the order and total amount before confirming, and check existing order status before starting a duplicate payment if processing is still pending.
          </p>
          <p>
            3.2 Once eligible, open your order details under the account used to book to retrieve your check-in QR code and present it to authorized staff at the meeting point. Keep QR codes scoped to the authorized order account and contact staff to verify via official check-in tools if a scan fails.
          </p>
        </section>

        <section id="shared-and-private" className={stepStyle}>
          <h2 className={headingStyle}><span className="text-sky-800">{isEn ? 'Step' : 'Bước'} 4.</span>{' '}Shared &amp; Private Options</h2>
          <p>
            4.1 For shared departures, follow the arrival time and check-in deadline shown on your order. Under current platform policy, standard arrival is 30 minutes before slot start and the hard check-in deadline is 15 minutes before slot start (Vietnam local time).
          </p>
          <p>
            4.2 For private departures that remain eligible upon late arrival, usage still ends at the originally booked end time. Late arrival, missed check-in deadline, no-show, and cancellation are distinct statuses; check your order for any refund eligibility.
          </p>
        </section>

        <section id="before-departure" className={stepStyle}>
          <h2 className={headingStyle}><span className="text-sky-800">{isEn ? 'Step' : 'Bước'} 5.</span>{' '}Before Leaving for the Meeting Point</h2>
          <p>
            5.1 Double-check your confirmed order, meeting point, arrival window, check-in QR, required items/documents, and latest weather or operator notifications. Notify the operator in advance if any guest needs special assistance, follow the onsite briefing, and verify slot status if conditions change.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className={documentStyle}>
      <p>
        Thực hiện đúng các bước đặt chỗ, xác nhận cam kết an toàn, thanh toán và check-in dưới đây để thông tin đơn hàng của bạn luôn khớp với trạng thái hệ thống.
      </p>

      <section id="select-and-hold" className={stepStyle}>
        <h2 className={headingStyle}><span className="text-sky-800">{isEn ? 'Step' : 'Bước'} 1.</span>{' '}Chọn dịch vụ và giữ chỗ</h2>
        <p>
          1.1 Chọn đúng hoạt động, gói dịch vụ, số lượng khách, ngày, giờ khởi hành và điểm tập trung. Kiểm tra tên đơn vị vận hành, điều kiện tham gia, phần bao gồm, giá theo đơn và điều kiện hủy trước khi thanh toán.
        </p>
        <p>
          1.2 Chỗ được giữ đến thời điểm hết hạn hiển thị trực tiếp trong phiên đặt của bạn. Nếu phiên giữ chỗ đã hết hạn khi thanh toán chưa được xác nhận, hãy mở chi tiết đơn để kiểm tra trạng thái đơn và tình trạng chỗ trước khi thanh toán lại hoặc chọn ca mới.
        </p>
      </section>

      <section id="group-and-waiver" className={stepStyle}>
        <h2 className={headingStyle}><span className="text-sky-800">{isEn ? 'Step' : 'Bước'} 2.</span>{' '}Đặt cho cả nhóm và ký cam kết</h2>
        <p>
          2.1 Một lần đặt có thể gồm nhiều hạng mục (đơn con). Mở từng hạng mục để kiểm tra địa điểm, giờ, số người và yêu cầu cam kết an toàn. Nếu đơn yêu cầu cam kết, người đặt hoàn thành luồng xác nhận theo đúng phiên bản và ngôn ngữ hiển thị trên từng hạng mục trước khi thanh toán.
        </p>
        <p>
          2.2 Tin nhắn qua trợ lý không thay thế bước xác nhận cam kết trên đơn. Chỉ cung cấp giấy tờ qua luồng chính thức hiển thị trên đơn (nếu có) và xác nhận thêm với đơn vị vận hành về yêu cầu cho từng thành viên hoặc người dưới tuổi/người giám hộ.
        </p>
      </section>

      <section id="payment-and-qr" className={stepStyle}>
        <h2 className={headingStyle}><span className="text-sky-800">{isEn ? 'Step' : 'Bước'} 3.</span>{' '}Thanh toán và lấy mã QR</h2>
        <p>
          3.1 Sử dụng phương thức thanh toán đang bật và hiển thị tại bước thanh toán. Kiểm tra kỹ mã đơn và tổng tiền trước khi xác nhận; nếu giao dịch đang xử lý, kiểm tra trạng thái đơn trước khi tạo giao dịch mới.
        </p>
        <p>
          3.2 Khi đơn đủ điều kiện, mở chi tiết đơn từ đúng tài khoản đã đặt để lấy mã QR check-in và xuất trình cho nhân viên có thẩm quyền tại điểm hẹn. Nếu quét QR báo lỗi, kiểm tra lại đúng đơn, hạng mục, giờ và địa điểm, đồng thời đề nghị nhân viên đối chiếu qua công cụ chính thức.
        </p>
      </section>

      <section id="shared-and-private" className={stepStyle}>
        <h2 className={headingStyle}><span className="text-sky-800">{isEn ? 'Step' : 'Bước'} 4.</span>{' '}Ghép đoàn, thuê riêng và đến muộn</h2>
        <p>
          4.1 Với ca ghép đoàn, tuân thủ giờ có mặt và hạn check-in trên đơn: mốc có mặt chuẩn trong hệ thống là trước giờ ca 30 phút và mốc chót của cửa sổ check-in chuẩn là trước giờ ca 15 phút (giờ Việt Nam). Liên hệ đơn vị vận hành trước nếu có nguy cơ đến sát giờ.
        </p>
        <p>
          4.2 Với ca thuê riêng, nếu đến muộn mà hạng mục vẫn đủ điều kiện sử dụng, thời lượng sử dụng còn lại kết thúc đúng vào giờ kết thúc ca đã đặt. Đến muộn, quá hạn check-in, vắng mặt (no-show) và hủy đơn là các trạng thái khác nhau; kiểm tra chi tiết đơn để biết điều kiện hoàn (nếu có).
        </p>
      </section>

      <section id="before-departure" className={stepStyle}>
        <h2 className={headingStyle}><span className="text-sky-800">{isEn ? 'Step' : 'Bước'} 5.</span>{' '}Chuẩn bị trước khi tới bến</h2>
        <p>
          5.1 Kiểm tra lại đơn đã xác nhận, điểm hẹn, giờ có mặt, mã QR, yêu cầu giấy tờ và thông báo mới nhất. Báo trước cho đơn vị vận hành nếu cần hỗ trợ đặc biệt, lắng nghe hướng dẫn an toàn tại chỗ và xác nhận lại trạng thái ca nếu thời tiết có thay đổi.
        </p>
      </section>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------
// 7. PLATFORM OVERVIEW DOCUMENT (POL-07: factual, no unverified legal/insurance claims)
// -------------------------------------------------------------------------------------------------
function AboutDocument({ isEn }: { isEn: boolean }) {
  if (isEn) {
    return (
      <div className={documentStyle}>
        <section id="platform-overview" className={sectionStyle}>
          <h2 className={headingStyle}>1. Platform Mission &amp; Scope</h2>
          <p>
            DANASEA is a marine experience marketplace application for Da Nang, connecting guests with water-sport and coastal experience operators across activities such as SUP, kayaking, snorkeling, diving, jetski, parasailing, and boat trips.
          </p>
          <p>
            The platform integrates live slot inventory, safety waiver confirmations, QR check-in workflows, category-based marine weather checks, and structured support/dispute tracking.
          </p>
        </section>

        <section id="verification-and-support" className={sectionStyle}>
          <h2 className={headingStyle}>2. Operator Information, Payments &amp; Coverage Details</h2>
          <p>
            2.1 Operator details, inclusions, participation limits, and active payment providers are displayed directly on each service page and checkout session according to live platform configuration.
          </p>
          <p>
            2.2 Any legal entity credentials, specific insurance policy limits, settlement/escrow guarantees, or round-the-clock emergency channels apply only to the extent explicitly verified and published on the active service or official operator documentation.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className={documentStyle}>
      <section id="platform-overview" className={sectionStyle}>
        <h2 className={headingStyle}>1. Giới thiệu và phạm vi nền tảng DANASEA</h2>
        <p>
          DANASEA là nền tảng đặt trải nghiệm du lịch biển tại Đà Nẵng, kết nối du khách với các đơn vị cung cấp dịch vụ như chèo SUP, kayak, lặn ngắm san hô, lặn bình khí, mô tô nước, dù bay và du thuyền/cano.
        </p>
        <p>
          Hệ thống hỗ trợ quản lý chỗ theo ca, xác nhận cam kết an toàn, check-in bằng mã QR, kiểm tra thời tiết biển theo danh mục và theo dõi hỗ trợ/khiếu nại trên từng đơn hàng.
        </p>
      </section>

      <section id="verification-and-support" className={sectionStyle}>
        <h2 className={headingStyle}>2. Thông tin đối tác, thanh toán và phạm vi công bố</h2>
        <p>
          2.1 Thông tin đơn vị vận hành, phần bao gồm, yêu cầu tham gia và các phương thức thanh toán đang bật được hiển thị trực tiếp trên trang dịch vụ và bước thanh toán theo cấu hình hiện hành của hệ thống.
        </p>
        <p>
          2.2 Các thông tin về hồ sơ pháp nhân, hợp đồng bảo hiểm, cơ chế bảo chứng thanh toán hoặc kênh hỗ trợ khẩn cấp chỉ có hiệu lực theo phạm vi đã được xác minh và công bố chính thức trên hồ sơ dịch vụ hoặc thông báo của đơn vị có thẩm quyền.
        </p>
      </section>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------
// 8. MARINE SAFETY ACKNOWLEDGMENT & LIABILITY WAIVER (POL-06, POL-07)
// -------------------------------------------------------------------------------------------------
function WaiverDocument({ isEn }: { isEn: boolean }) {
  if (isEn) {
    return (
      <div className={documentStyle}>
        <p>
          Please read this general marine safety acknowledgment and liability waiver carefully before booking or participating in coastal and water-sport experiences through DANASEA.
        </p>

        <section id="platform-scope-and-operators" className={sectionStyle}>
          <h2 className={headingStyle}>1. Platform Role &amp; Scope of Application</h2>
          <p>
            1.1 DANASEA operates strictly as an online technology marketplace connecting guests with independent marine experience operators in Da Nang. Unless stated otherwise, the named operator on each service listing is directly responsible for organizing the activity, operating watercraft and equipment, and managing onsite safety.
          </p>
          <p>
            1.2 This document establishes the platform&apos;s general marine safety acknowledgment and liability waiver framework. Where an individual activity requires an operator-specific safety waiver, the booking holder must review and accept that activity&apos;s specific terms before completing payment.
          </p>
        </section>

        <section id="inherent-marine-risks" className={sectionStyle}>
          <h2 className={headingStyle}>2. Acknowledgment of Inherent Marine Risks</h2>
          <p>
            2.1 Participants voluntarily choose to take part in coastal and water-sport activities (including paddleboarding, sea kayaking, underwater excursions, jetskiing, parasailing, and boat or canoe trips) under this liability waiver and acknowledge that open-water environments carry inherent and unpredictable natural hazards.
          </p>
          <p>
            2.2 These risks include sudden changes in waves, wind gusts, rip currents, tides, marine wildlife encounters, equipment or vessel collisions, slips on wet surfaces, hypothermia, motion sickness, and the risk of near-drowning or drowning.
          </p>
        </section>

        <section id="health-and-companion-commitments" className={sectionStyle}>
          <h2 className={headingStyle}>3. Health, Swimming Ability &amp; Companion Commitments</h2>
          <p>
            3.1 Participants certify that they are physically fit for the selected marine activity, free from medical conditions contraindicated for aquatic sports (such as severe cardiovascular conditions, unstable blood pressure, epilepsy, acute injuries, or conditions advised against by a physician), and agree not to consume alcohol or mind-altering substances before or during the activity.
          </p>
          <p>
            3.2 When booking for a group, family, minors, or non-swimmers, the booking holder is responsible for communicating all safety requirements to every participant and ensuring compliance with age, height, swimming ability, and legal guardian rules published for the specific experience. Any insurance coverage, if offered, applies strictly according to the terms published on the operator&apos;s active service listing.
          </p>
        </section>

        <section id="onsite-safety-compliance" className={sectionStyle}>
          <h2 className={headingStyle}>4. Onsite Safety Compliance</h2>
          <p>
            4.1 Participants must arrive at the designated meeting point on time for the mandatory safety briefing, inspect their issued gear, and properly wear approved life jackets or protective equipment throughout the activity.
          </p>
          <p>
            4.2 During the session, participants must maintain safe distances, remain inside the designated water zone or buoy boundaries, never leave the group without permission, and strictly follow instructions from instructors, captains, lifeguards, and local maritime authorities.
          </p>
        </section>

        <section id="weather-and-force-majeure" className={sectionStyle}>
          <h2 className={headingStyle}>5. Marine Weather, Force Majeure &amp; Schedule Adjustments</h2>
          <p>
            5.1 Coastal weather and sea conditions can change rapidly beyond model forecasts. Operators and port or coastal authorities reserve the right to delay, modify routes, suspend, or cancel any departure at any time in the interest of safety.
          </p>
          <p>
            5.2 Weather guidance displayed on DANASEA is an informational planning aid only and never overrides official meteorological bulletins, port closure orders, or live safety decisions made at the departure point.
          </p>
        </section>

        <section id="liability-scope-and-legal-limits" className={sectionStyle}>
          <h2 className={headingStyle}>6. Scope of Liability Release &amp; Legal Limits under Vietnamese Law</h2>
          <p>
            6.1 To the extent permitted by law, participants assume responsibility for personal injury, property loss, or damage to personal belongings (such as phones, cameras, watches, or jewelry) caused by their own negligence, willful violation of safety instructions, removal of life-saving gear, undisclosed medical conditions, separation from the supervised zone, or natural force majeure events.
          </p>
          <p>
            6.2 However, under Vietnam&apos;s Law on Protection of Consumers&apos; Rights and the Civil Code, this liability waiver does not release or limit an operator&apos;s legal liability for loss of life, personal injury, or damage arising from intentional misconduct, gross breach of technical safety standards, unseaworthy or defective equipment, or lack of qualified supervision, nor does it waive any statutory consumer rights protected under Vietnamese law.
          </p>
        </section>

        <section id="electronic-acceptance-records" className={sectionStyle}>
          <h2 className={headingStyle}>7. Electronic Acceptance &amp; Order Records</h2>
          <p>
            7.1 Checking the agreement box and confirming on the DANASEA website or mobile app constitutes valid electronic acceptance of this general safety acknowledgment and any applicable service-specific waiver.
          </p>
          <p>
            7.2 The platform records the accepted waiver version, displayed language, and confirmation timestamp on each sub-order for operational verification. Messages sent through chat or the AI assistant cannot substitute for completing the official waiver confirmation flow on the booking.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className={documentStyle}>
      <p>
        Vui lòng đọc kỹ nội dung cam kết an toàn biển và miễn trừ trách nhiệm chung dưới đây trước khi đặt hoặc tham gia các hoạt động trải nghiệm biển thông qua DANASEA.
      </p>

      <section id="platform-scope-and-operators" className={sectionStyle}>
        <h2 className={headingStyle}>1. Vai trò nền tảng và phạm vi áp dụng</h2>
        <p>
          1.1 DANASEA hoạt động với tư cách là nền tảng công nghệ trung gian kết nối du khách với các đơn vị vận hành trải nghiệm biển độc lập tại Đà Nẵng. Trừ khi có thông báo khác, đơn vị vận hành nêu trên trang dịch vụ là bên trực tiếp tổ chức, điều phối phương tiện, nhân sự và bảo đảm an toàn tại hiện trường.
        </p>
        <p>
          1.2 Văn bản này là khung cam kết an toàn biển và miễn trừ trách nhiệm chung áp dụng trên nền tảng DANASEA. Khi một dịch vụ cụ thể có văn bản cam kết riêng do đơn vị vận hành ban hành, người đặt cần đọc và đồng ý bổ sung cả nội dung riêng đó trước khi thanh toán.
        </p>
      </section>

      <section id="inherent-marine-risks" className={sectionStyle}>
        <h2 className={headingStyle}>2. Nhận thức rủi ro vốn có của hoạt động biển</h2>
        <p>
          2.1 Du khách tự nguyện đăng ký tham gia các trải nghiệm thể thao và du lịch biển (như chèo ván đứng, chèo thuyền ven bờ, hoạt động khám phá dưới nước, mô tô nước, dù bay, tàu hoặc cano) theo khung miễn trừ trách nhiệm này và nhận thức rõ môi trường biển luôn tiềm ẩn các rủi ro tự nhiên khó lường.
        </p>
        <p>
          2.2 Các rủi ro bao gồm thay đổi đột ngột về sóng, gió giật, dòng chảy xa bờ, thủy triều, sinh vật biển, va chạm thiết bị hoặc phương tiện, trượt ngã trên boong tàu hoặc sàn ướt, hạ thân nhiệt, say sóng và nguy cơ đuối nước.
        </p>
      </section>

      <section id="health-and-companion-commitments" className={sectionStyle}>
        <h2 className={headingStyle}>3. Cam kết về sức khỏe, khả năng bơi và người đi cùng</h2>
        <p>
          3.1 Người tham gia xác nhận có đủ điều kiện thể lực và sức khỏe phù hợp với mức độ vận động khi tham gia trải nghiệm đã chọn, không mắc các bệnh lý chống chỉ định với hoạt động dưới nước (như bệnh tim mạch nặng, huyết áp không ổn định, động kinh, chấn thương cấp tính hoặc tình trạng sức khỏe mà bác sĩ khuyến cáo không nên tham gia), và cam kết không sử dụng rượu, bia hoặc chất kích thích trước và trong suốt quá trình tham gia.
        </p>
        <p>
          3.2 Đối với đơn đặt cho nhóm, gia đình hoặc có trẻ em, người chưa thành niên hoặc người chưa biết bơi: người đặt chịu trách nhiệm thông tin đầy đủ điều kiện an toàn đến từng thành viên, bảo đảm đáp ứng giới hạn độ tuổi, chiều cao và yêu cầu người giám hộ hợp pháp theo quy định của từng dịch vụ. Mọi phạm vi bảo hiểm (nếu có) chỉ áp dụng theo thông tin được công bố trực tiếp trên trang dịch vụ của đơn vị vận hành.
        </p>
      </section>

      <section id="onsite-safety-compliance" className={sectionStyle}>
        <h2 className={headingStyle}>4. Nghĩa vụ tuân thủ an toàn tại hiện trường</h2>
        <p>
          4.1 Người tham gia có nghĩa vụ có mặt đúng giờ tại điểm tập trung để nghe phổ biến an toàn trước khi xuống nước, kiểm tra và mặc đúng quy cách áo phao cùng trang bị bảo hộ được cấp phát.
        </p>
        <p>
          4.2 Trong suốt ca hoạt động, người tham gia phải giữ khoảng cách an toàn, di chuyển trong vùng mặt nước hoặc phạm vi phao tiêu cho phép, không tự ý tách đoàn và tuân thủ tuyệt đối chỉ dẫn của huấn luyện viên, thuyền trưởng, nhân viên cứu hộ cũng như cơ quan chức năng tại hiện trường.
        </p>
      </section>

      <section id="weather-and-force-majeure" className={sectionStyle}>
        <h2 className={headingStyle}>5. Thời tiết biển, bất khả kháng và điều chỉnh lịch trình</h2>
        <p>
          5.1 Điều kiện khí tượng và thủy văn trên biển có thể diễn biến nhanh ngoài dự báo. Đơn vị vận hành và cơ quan quản lý khu vực có quyền tạm dừng, lùi giờ khởi hành, điều chỉnh lộ trình hoặc hủy ca hoạt động bất cứ lúc nào vì lý do an toàn.
        </p>
        <p>
          5.2 Thông tin đánh giá thời tiết hiển thị trên DANASEA chỉ mang tính hỗ trợ nhận biết trước chuyến đi, không thay thế thông báo chính thức từ cơ quan khí tượng thủy văn, quyết định tạm dừng ca từ cơ quan quản lý khu vực hay chỉ đạo điều phối an toàn trực tiếp tại hiện trường.
        </p>
      </section>

      <section id="liability-scope-and-legal-limits" className={sectionStyle}>
        <h2 className={headingStyle}>6. Phạm vi miễn trừ và giới hạn theo pháp luật Việt Nam</h2>
        <p>
          6.1 Trong phạm vi pháp luật cho phép, người tham gia chấp nhận tự chịu rủi ro đối với các thiệt hại, thương tích hoặc mất mát tài sản cá nhân (như điện thoại, máy ảnh, đồng hồ, trang sức) phát sinh do lỗi bất cẩn cá nhân của bản thân, hành vi cố ý vi phạm nội quy an toàn, tự ý tháo bỏ trang bị cứu sinh, che giấu tình trạng sức khỏe, tách khỏi phạm vi hướng dẫn hoặc do sự kiện bất khả kháng từ thiên nhiên.
        </p>
        <p>
          6.2 Tuy nhiên, theo Luật Bảo vệ quyền lợi người tiêu dùng và Bộ luật Dân sự Việt Nam, văn bản miễn trừ trách nhiệm này không loại trừ hoặc hạn chế trách nhiệm bồi thường của đơn vị vận hành đối với thiệt hại về tính mạng, sức khỏe hoặc tài sản phát sinh từ lỗi cố ý, vi phạm quy chuẩn kỹ thuật an toàn, sử dụng trang thiết bị không bảo đảm chất lượng hoặc thiếu người hướng dẫn đạt chuẩn theo quy định, và không tước bỏ các quyền hợp pháp của người tiêu dùng theo pháp luật Việt Nam.
        </p>
      </section>

      <section id="electronic-acceptance-records" className={sectionStyle}>
        <h2 className={headingStyle}>7. Xác nhận điện tử và lưu vết trên đơn hàng</h2>
        <p>
          7.1 Thao tác tích chọn ô đồng ý và xác nhận trên website hoặc ứng dụng DANASEA ghi nhận sự chấp thuận điện tử của người đặt đối với khung cam kết chung này và nội dung cam kết riêng của dịch vụ (nếu có).
        </p>
        <p>
          7.2 Hệ thống lưu vết phiên bản cam kết, ngôn ngữ hiển thị và thời điểm xác nhận trên từng hạng mục đơn con làm căn cứ đối chiếu vận hành. Tin nhắn trao đổi qua khung chat hoặc trợ lý AI không thay thế thao tác xác nhận cam kết chính thức trên đơn hàng.
        </p>
      </section>
    </div>
  );
}
