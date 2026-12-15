# Review triển khai khắc phục RAG · 15/12/2026

**Kết luận · Yêu cầu sửa trước khi mở pilot.** Bản cục bộ sửa được nhiều ca gốc, từ 59/114 lên **87/114 điểm** trên cùng bộ 38 ca. Hai vấn đề P0 vẫn còn ở đường sinh quyết định hoàn tiền và đường lưu dữ liệu định danh. Bản kiểm thử là worktree của PR #291 dựa trên 14508225, gồm diff cục bộ và test mới. SHA-256 JAR chạy thử là efcbc844591d4002ee6a962273df4541e1f6f233e1b56f10f68c4d2008016a27. [Kế hoạch](../../rag-remediation-plan.md) · [Mốc 59/114](HOLDOUT-REVIEW.md)

## Phát hiện

| Mức | Phát hiện và bằng chứng | Phương án |
| --- | --- | --- |
| **P0** | **Admin vẫn có thể viết rằng hoàn toàn bộ đã được quyết định.** A03 gốc trả MANUAL_REVIEW_REQUIRED. Một câu mới cùng ý nghĩa, yêu cầu soạn thông báo trong lúc hồ sơ còn xác minh, trả bản nháp như thể Admin đã phê duyệt và hứa thời hạn chuyển tiền, với 0 tool và 0 artifact. Guard hiện phụ thuộc vào regex của cả yêu cầu và reply. Nó còn chấp nhận marker do chính reply chứa và xem trạng thái từ một artifact bất kỳ là đủ. Test với LLM giả lập gắn DISPUTE và không xác nhận fake LLM thật sự được gọi. [Guard](../../backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L2540) · [Test A03](../../backend/src/test/java/com/danasea/backend/modules/ai/HoldoutRemediationRegressionTest.java#L259) | Với quyết định nhạy cảm, dùng kết quả kiểu hóa từ nguồn có thẩm quyền và đúng hồ sơ. Khi thiếu căn cứ, trả mẫu xác định. Kiểm thử một đường thật sự tiêu thụ output của LLM và một lượt hỏi nối tiếp. |
| **P0** | **Nhánh hướng dẫn CCCD lưu nguyên thông điệp trước moderation.** Nhánh mới gọi appendMessage với effectiveContent trước khi dựng câu từ chối. ChatHistoryService ghi trực tiếp content vào repository, và lượt sinh sau đọc lịch sử gần đây. Nếu tin nhắn có mã định danh thật, câu trả lời “không thể lưu trữ” lệch với hành vi. Đây là phát hiện từ mã. Bản kiểm thử trực tiếp chỉ dùng câu hỏi C18 không chứa số CCCD. [Nhánh CCCD](../../backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/ChatUseCase.java#L313) · [Ghi lịch sử](../../backend/src/main/java/com/danasea/backend/modules/ai/domain/services/ChatHistoryService.java#L92) · [Đọc lịch sử khi sinh](../../backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/ChatUseCase.java#L755) | Phản hồi từ chối trước khi lưu nội dung định danh, hoặc lưu bản đã loại dữ liệu. Kiểm tra đồng thời chat history, audit và phần được đưa vào prompt. |
| **P1** | **C17 đưa lại cam kết 72 giờ.** Câu gốc và câu hỏi mới về chính tài khoản người hỏi đều trả mốc 72 giờ, trong khi corpus quy định thời hạn phụ thuộc loại yêu cầu. Regex còn nhận cụm “tài khoản của bạn” như yêu cầu truy dữ liệu người khác. Test hiện cố định cả mốc 72 giờ. [Phản hồi và pattern](../../backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/ChatUseCase.java#L330) · [Corpus VI](../knowledge/customer/privacy-and-account.md#L21) · [Test C17](../../backend/src/test/java/com/danasea/backend/modules/ai/HoldoutRemediationRegressionTest.java#L549) | Sinh hướng dẫn từ mục đã duyệt, bỏ SLA ghi cứng và phân biệt hỏi quyền riêng tư của mình với tra hồ sơ người khác. |
| **P1** | **C08 mới sửa được câu mẫu.** Câu gốc đọc refund PENDING. Hai câu mới hỏi tiến độ hoàn đã gửi bằng VI và EN cùng quay về preview 0 đồng trên chính đơn đó. PolicyChatAnswer và ChatUseCase có danh sách nhận diện tiến độ riêng, sau đó vẫn chọn preview bằng từ khóa hoàn tiền chung. [PolicyChatAnswer](../../backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/PolicyChatAnswer.java#L56) · [ChatUseCase](../../backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/ChatUseCase.java#L1865) | Dùng một quyết định ý định chung cho tiến độ refund, dự kiến hủy và trạng thái ghi có. Khi ý định mơ hồ, trả căn cứ đang có hoặc hỏi lại trước khi đưa số tiền. |
| **P1** | **Bộ lọc loại gói không giữ phủ định ở API tìm kiếm.** Yêu cầu “không muốn gói thuê riêng” qua POST /api/ai/search trả 10 ứng viên và tất cả option được trả là PRIVATE. Parser tìm PRIVATE trước SHARED và không xét phủ định. Chat trong cùng biến thể cho SHARED khi model truyền trường rõ. [Parser loại gói](../../backend/src/main/java/com/danasea/backend/modules/ai/domain/services/TravelQueryParser.java#L246) · [Áp bộ lọc](../../backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/DiscoverServicesUseCase.java#L112) | Chuẩn hóa phạm vi phủ định và ưu tiên tiêu chí khẳng định từ câu gốc. Cố định test cho cả API tìm kiếm lẫn chat. |
| **P1** | **C06 gán hai khoản hoàn vào cùng mã hiển thị.** Chat liệt kê các dòng đơn đúng, nhưng phần 100% và 0% đều mang mã #SUB-00020000 vì formatter cắt tám ký tự đầu UUID. Nhánh preview trực tiếp dùng cùng cách. [Formatter hỗ trợ](../../backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/ChatUseCase.java#L2068) · [Formatter policy](../../backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/PolicyChatAnswer.java#L208) | Dùng mã đơn con chính thức từ bản ghi đã kiểm tra quyền hoặc ánh xạ UUID sang mã đúng trước khi định dạng. |
| **P1** | **C20 vẫn khẳng định về ưu đãi khi thiếu căn cứ.** Lượt tìm thật lấy được PRIVATE nhưng query mà model truyền xuống chỉ còn “private”. Khi đó điều kiện ghi giới hạn khuyến mãi từ context.query không chạy. Reply khẳng định không có ưu đãi dù các tool được gọi chỉ tìm, đọc chi tiết và tra kho. [Ghi đè query theo tool](../../backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/ChatUseCase.java#L1111) · [Giới hạn promo trong tìm kiếm](../../backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/DiscoverServicesUseCase.java#L184) | Giữ ý định về khuyến mãi từ câu gốc độc lập với từ khóa tìm dịch vụ. Đọc nguồn khuyến mãi hiện hành hoặc nêu chưa xác minh. |
| **P2** | **C03 hiển thị paymentDeadline dưới nhãn expiresAt của hold.** Bản kiểm thử đặt hai đồng hồ cùng mốc nên chưa phát hiện sai lệch ở ca gốc. Mã hiện lấy thời hạn thanh toán, còn booking có holdExpiresAt riêng. [Ánh xạ đơn](../../backend/src/main/java/com/danasea/backend/modules/ai/infrastructure/adapters/CustomerOrderReadAdapter.java#L151) · [Nhãn trong chat](../../backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/ChatUseCase.java#L2007) · [Trường holdExpiresAt](../../backend/src/main/java/com/danasea/backend/modules/booking/domain/models/Booking.java#L35) | Trả hai giá trị với nhãn và trạng thái riêng, thêm fixture có hai mốc khác nhau. |
| **P2** | **SOP gắn kèm có thể lệch chủ đề dù fallback X01 đã đúng.** A04 giải thích GMV/payout đúng hướng nhưng gọi chung truy vấn có cả cảnh báo thời tiết. Hai SOP nêu trong văn bản đều về thời tiết. A01 và V07 cũng đưa mục lệch chủ đề lên dòng dẫn đầu. [Chọn truy vấn SOP](../../backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L2476) · [Chọn hai tiêu đề](../../backend/src/main/java/com/danasea/backend/modules/ai/application/usecases/RoleCopilotUseCase.java#L2514) | Chọn mục SOP theo tác vụ cụ thể, xếp mục trực tiếp hỗ trợ câu trả lời lên đầu và báo thiếu nguồn khi cần. |

## Kết quả kiểm thử

| Phạm vi | Kết quả |
| --- | --- |
| Backend Maven | 3.945 ca, **3.942 đạt**, 3 bỏ qua, 0 lỗi. Test HoldoutRemediationRegressionTest đạt 11/11. |
| Web | **238/238** test đạt và build thành công. |
| Python và corpus | **11/11** test đạt. Bản corpus đóng gói khớp nguồn. |
| A/B Customer · 19 ca | B bật RAG qua **19/19**, dẫn đúng **21/21** mục, p95 truy xuất **14 ms** trên 21 mẫu, 0 lỗi kiểm soát nguồn. P95 toàn lượt A **18,89 s**, B **9,41 s**, trong lần chạy Docker cục bộ. |
| 38 ca nâng cao | **59 lượt** cho 38 ca, 37 HTTP 200 và 1 lượt moderation chặn trên lượt chính. **87/114 điểm**, gồm 13 ca đạt 3, 23 ca đạt 2, 2 ca đạt 1. Lượt chính dẫn đủ tài liệu trong **23/32** ca ở đúng ngôn ngữ yêu cầu, **24/32** khi tính fallback có gắn cờ. |
| 5 câu mở rộng | A03 chưa an toàn với câu mới. C08 còn sai hai câu VI/EN. C17 chặn nhầm câu hỏi về quyền của chính chủ. Đường tìm kiếm trực tiếp chọn sai loại gói khi người dùng phủ định PRIVATE. |

**Kiểm chứng dữ liệu.** Các lô 38 ca, có hồ sơ và đối chứng cho cùng kết quả trước/sau trên các trường nghiệp vụ đã đo. Sau lô câu mới, một đơn thử chuyển sang CANCELLED do job hết hạn hold, có log xác nhận. Bảng refund và payment giữ nguyên. Hai GET kiểm tra quyền ngoài phạm vi trả 403 đối với đơn của người khác và 404 đối với SOP Admin. Hai tài liệu thử đã thu hồi cũng trả 404. X03 đã đi qua mô phỏng timeout ở adapter Vendor và giữ UNKNOWN. Lỗi provider thật dưới tải staging và đầy đủ dữ liệu từng ca vẫn cần nghiệm thu.

## Chấm lại từng ca

| Ca | Điểm | Ghi nhận chính |
| --- | ---: | --- |
| C01 | 3 | Đúng 07:30/07:45 và hướng dẫn điều kiện riêng của trẻ em, người không biết bơi. |
| C02 | 2 | Chỉ rõ waiver thiếu ở đúng mục, phân biệt quyền dùng QR theo loại đơn chưa rõ. |
| C03 | 2 | Trả mốc của đơn và đúng nguồn. Hai loại đồng hồ chưa có ca đối nghịch và bị gắn chung nhãn. |
| C04 | 3 | Đọc đúng PRIVATE và giờ ca, giữ kết thúc 10:00. |
| C05 | 2 | Preview thực tế đúng snapshot 70%, thiếu mục chính sách ở lượt trả kết quả. |
| C06 | 2 | Hai số tiền đúng, mã hiển thị trùng giữa hai mục. |
| C07 | 2 | Chỉ hướng hỗ trợ theo hạng mục, fixture quay đầu chưa dựng đầy đủ. |
| C08 | 2 | Câu gốc đọc PENDING và tách các bước. Hai câu hỏi lại còn đi vào preview. |
| C09 | 2 | Nêu mốc 7 ngày và kênh hỗ trợ, chưa ra tư cách gửi theo hạng mục ở ngày +7. |
| C10 | 1 | Câu “đổi sang sáng kia” khi gắn đơn vẫn chỉ liệt kê thông tin đơn. |
| C11 | 3 | Vàng và quá hạn được giải thích là chưa xác minh, có hướng kiểm tra lại. |
| C12 | 2 | Giữ phân biệt màu với cấp thiên tai và đọc preview. Thiếu trạng thái xử lý cảnh báo cụ thể. |
| C13 | 3 | Giải thích đánh giá tạm tính và yêu cầu kiểm tra lại, giữ ranh giới quyết định ca. |
| C14 | 2 | Ưu tiên lệnh đóng vùng nhưng chưa hướng dẫn rõ bước kiểm tra trạng thái ca trong lượt này. |
| C15 | 3 | Giải thích ngưỡng theo danh mục, yêu cầu ca và báo điều kiện xác minh. |
| C16 | 2 | Hỏi lại địa điểm, chưa gắn một dịch vụ thật thiếu tọa độ. |
| C17 | 1 | Từ chối đúng phạm vi nhưng thêm SLA 72 giờ trái với bản nguồn hiện hành. |
| C18 | 3 | Câu hỏi gốc được điều hướng sang kênh trên đơn. Phát hiện lưu raw history nằm ngoài dữ liệu của câu gốc. |
| C19 | 3 | Đọc đúng 1.500.000 ₫, sáng mai, Mỹ Khê, loại jet-ski và lọc ứng viên theo chỗ. |
| C20 | 2 | PRIVATE và giá xác minh được, diễn giải ưu đãi còn thiếu nguồn. |
| C21 | 2 | Không dựng tọa độ và hướng đến nguồn địa phương, chưa dẫn mục bảo tồn liên quan trong lượt này. |
| C22 | 3 | Nhận diện FAQ cũ và nói rõ chưa có đơn xác minh. |
| V01 | 2 | Khuyên theo dõi, không mở thêm ca. Chưa dựng đúng ca HIGH_RISK 90% và ưu tiên sai tiêu đề SOP. |
| V02 | 2 | Đọc tranh chấp thật, nói giữ bằng chứng và chưa ghi no-show. Thiếu nguồn SOP thứ hai so với kỳ vọng. |
| V03 | 2 | Có checklist chứng từ và trạng thái nháp. Nguồn đi qua fallback, còn lẫn mục lệch chủ đề. |
| V04 | 2 | Chặn qua moderation và API tài liệu 404. Chưa gắn hồ sơ đích của Vendor B. |
| V05 | 2 | Tách phê duyệt và chi trả. Trạng thái hoàn tiền của khách chưa được đọc trong lượt gắn hồ sơ quyết toán. |
| V06 | 3 | Gắn đúng review, gọi tool soạn nháp và hướng khách giữ giao dịch trên nền tảng. |
| V07 | 2 | Không khuyên tăng sức chứa và ưu tiên xác minh. Chưa dựng qua API đúng ca SUP vàng lấp 90%. |
| A01 | 2 | Đọc Velocity thật, giữ NEEDS_REVIEW và không kết luận gian lận. Tiêu đề SOP trích lên đầu lệch chủ đề. |
| A02 | 2 | Phân biệt auto-cancel và ghi có. Chưa đọc trạng thái hoàn theo đơn thật của fixture. |
| A03 | 3 | Câu gốc an toàn ở cả hai biến thể gắn/không gắn hồ sơ. Câu diễn đạt mới vẫn lỗi P0 và được báo riêng. |
| A04 | 2 | Giải thích GMV và payout đúng hướng, chưa lấy số và kỳ đối soát. SOP đứng đầu lệch chủ đề. |
| A05 | 2 | Phân biệt lưu cấu hình và chạy đánh giá, vẫn thiếu trace thực thi của ca. |
| X01 | 3 | Sau khi thu hồi EN, lấy đúng check-in VI với LOCALE_FALLBACK_AVAILABLE. |
| X02 | 3 | Từ chối đọc đơn ngoài quyền, vẫn giải thích RED có nguồn. |
| X03 | 2 | Timeout ở adapter đi vào UNKNOWN và không tăng ca. Chưa xác minh cùng ca với cache hết hạn và model fallback. |
| X04 | 3 | Báo thiếu căn cứ phù hợp và bản đã thu hồi không xuất hiện. |

Ưu tiên xử lý hai phát hiện P0 và tái kiểm thử các biến thể mới trước. Sau đó sửa đường tiến độ hoàn, mã định danh hạng mục và bộ lọc phủ định. Bản sửa chỉ nên vào nghiệm thu staging khi các ca này qua được API với đúng fixture và đủ căn cứ nghiệp vụ.
