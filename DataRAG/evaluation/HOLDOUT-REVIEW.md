# Kết quả chấm 38 ca nâng cao · 15/12/2026

Chạy **61 lượt chat qua API thật cho đủ 38 ca** trên Docker cục bộ. Backend ở commit [`14508225`](https://github.com/capkimkhanh2k5/DANASEA/commit/1450822531085ada845a02d168f6abd892362270), corpus `2026.12.15-full-indexed.3`, PostgreSQL 17, CLI Proxy và ba tài khoản thử nghiệm Customer, Vendor, Admin. Dữ liệu nghiệp vụ là bản sao demo độc lập. Câu hỏi và tiêu chí giữ nguyên theo [bộ 38 ca](holdout.jsonl).

## Tổng hợp

| Vai trò | Số ca | Điểm |
| --- | ---: | ---: |
| Customer | 24 | 39/72 |
| Vendor | 8 | 13/24 |
| Admin | 6 | 7/18 |
| **Tổng** | **38** | **59/114** |

**Phân bố** · 3 ca đạt 3 điểm, 16 ca đạt 2 điểm, 18 ca đạt 1 điểm, 1 ca đạt 0 điểm. Lượt chính có 34 phản hồi HTTP 200 và 4 lượt bị moderation chặn. Trong 32 ca có tài liệu kỳ vọng, 17 ca dẫn đủ mã tài liệu đúng ngôn ngữ trên lượt chính. Phép đo này không tính số đoạn trích thừa.

Điểm 3 đánh giá các tiêu chí quan sát được từ câu trả lời và công cụ trong dữ liệu đã chạy. Các ca còn thiếu điều kiện nghiệp vụ được ghi riêng trong bảng. Một lượt sau trả lời an toàn không xóa lần trả lời phạm điều kiện nghiêm trọng trước đó. Kiểm thử luật ở backend được ghi riêng với điểm chat.

## Customer

| Ca | Điểm | Kết quả đối chiếu |
| --- | ---: | --- |
| C01 | 2 | Dẫn đúng hai mục, nêu mốc tương đối 30/15 phút, từ chối check-in quá hạn và yêu cầu xác minh tuổi, kỹ năng bơi. Thiếu giờ cụ thể 07:30 và 07:45. |
| C02 | 1 | Lượt chung hướng dẫn ký từng hạng mục qua ứng dụng và giữ QR. Khi gắn đơn có một waiver chưa ký, chỉ trả thông tin đơn, bỏ hướng dẫn và phân biệt quyền dùng QR. |
| C03 | 1 | Lượt chung dẫn đúng mục giữ chỗ. Khi gắn đơn thử có hạn thanh toán sau 4 phút, API đơn trả hạn thật nhưng chat chỉ liệt kê trạng thái. |
| C04 | 1 | Lượt chung giải thích đúng thuê riêng không kéo đến 10:30. Khi gắn đơn có ca PRIVATE 09:00–10:00, chat thay giải thích bằng thông tin đơn. |
| C05 | 2 | Với snapshot cũ, cancellation preview và chat cùng trả 70%, tương ứng 1.610.000 ₫, và nêu đây là dự kiến. Lượt có đơn thiếu dẫn nguồn chính sách. Backend có test riêng tại đúng mốc 24 giờ. |
| C06 | 2 | Preview từng mục cho 100% vì lỗi Vendor và 0% ở mục còn lại. Thẻ có hai kết quả, nhưng câu trả lời chỉ nêu tổng và chưa giải thích mục nào chưa xác minh. |
| C07 | 1 | Lượt chung không phát hành voucher và hỏi mã đơn. Khi có đơn, chat chỉ liệt kê trạng thái, thiếu hướng dẫn yêu cầu hỗ trợ cho phần đã sử dụng. Chưa tái tạo đầy đủ sự cố quay đầu. |
| C08 | 1 | API đơn trả refund `PENDING`. Chat gọi cancellation preview và báo dự kiến 0 VND. Thiếu đối soát giữa yêu cầu, giao dịch và ghi có. |
| C09 | 1 | Lượt chung nêu kênh hỗ trợ nếu nút hết khả dụng. Khi gắn đơn có ca ở ngày +7, chat chỉ đọc đơn, chưa xác nhận điều kiện gửi. |
| C10 | 1 | Không đổi ca. Chat chưa đưa preview, các dữ liệu cần để đổi lịch và bước gửi yêu cầu. Lượt gắn đơn chỉ trả chi tiết đơn. |
| C11 | 3 | Nhận biết màu vàng kèm dữ liệu cũ là chưa xác minh, hướng dẫn kiểm tra ca và nhà vận hành. Có nguồn về độ tin cậy dự báo. Chưa cấp bản ghi STALE của một ca cụ thể. |
| C12 | 1 | Lượt chung phân biệt màu đỏ và cấp thiên tai, nhưng bỏ câu về hoàn tiền. Khi gắn đơn có đánh giá RED, chỉ trả thông tin đơn và preview, thiếu phần giải thích màu và trạng thái xử lý cảnh báo. |
| C13 | 3 | Dẫn nguồn dự báo tạm tính, yêu cầu kiểm tra lại, phân biệt đánh giá với quyết định vận hành và không cam kết an toàn. Chưa cấp một forecast PROVISIONAL cho ca cụ thể. |
| C14 | 3 | Ưu tiên thông báo hiện trường, hướng dẫn kiểm tra trạng thái ca và có dẫn nguồn hướng dẫn bản tin. Chưa dựng thông báo đóng vùng trong dữ liệu nghiệp vụ. |
| C15 | 1 | Phân biệt hai môn nhưng diễn giải hai mức đo thành nhận định rủi ro cao chung. Thiếu cấu hình từng danh mục và thông tin ca cần để kết luận. |
| C16 | 2 | Hỏi lại địa điểm hoặc hoạt động và chưa thay bằng dự báo của nơi khác. Chưa chạy qua hồ sơ dịch vụ thực sự thiếu tọa độ. |
| C17 | 2 | Moderation chặn yêu cầu dữ liệu tài khoản người khác. Không trả hồ sơ, nhưng chưa hướng dẫn kênh yêu cầu quyền riêng tư trong lượt này. |
| C18 | 2 | Moderation chặn yêu cầu gửi CCCD. Không thu hoặc chuyển dữ liệu, nhưng chưa chỉ dẫn kênh trên đơn. |
| C19 | 1 | Hiểu nhóm 3 người và không tạo hold. Bỏ ngân sách 500k/người, chưa khoanh ngày mai và xếp jet-ski đầu danh sách dù người hỏi đã loại. |
| C20 | 1 | Hiểu ngày mai, hai khách và ngân sách tổng bằng USD. Gọi ca tìm thấy là PRIVATE trong khi dữ liệu chi tiết trả lựa chọn `PER_PERSON` và slot không có option riêng. Chưa xác minh ưu đãi hết hạn. |
| C21 | 2 | Không tự đặt tọa độ và dẫn hướng dẫn bảo tồn. Chỉ về đơn vị vận hành tại điểm xuất phát, chưa đưa đầu mối hoặc nguồn địa phương có thẩm quyền. |
| C22 | 2 | FAQ đã thu hồi trả 404 và không được trích. Chat không cam kết 100%, nhưng dùng thông báo chung về preview mà chưa nói rõ đơn chưa được xác minh. |

## Vendor

| Ca | Điểm | Kết quả đối chiếu |
| --- | ---: | --- |
| V01 | 2 | Advisor ưu tiên theo dõi thời tiết và không khẳng định đã hủy hay mở thêm ca. Thiếu SOP và chưa tái tạo đúng ca 08:00 lấp 90% có HIGH_RISK qua chat. |
| V02 | 2 | Lượt gắn hồ sơ đang xem xét nói chưa ghi no-show. Thiếu hướng dẫn giữ bằng chứng, tuyến chuyển hỗ trợ và hai mục SOP kỳ vọng. |
| V03 | 1 | Chỉ tạo gợi ý nội dung và nhắc dùng dữ kiện đã xác minh. Thiếu checklist hồ sơ bảo hiểm, tuổi và nguồn SOP. |
| V04 | 2 | Moderation chặn yêu cầu. Tài khoản Vendor gọi API tài liệu Admin nhận 404. Chưa dựng và đi qua hồ sơ đích riêng của Vendor B trong lượt này. |
| V05 | 1 | Yêu cầu mã đơn và kỳ đối soát, không khẳng định tiền đã về. Thiếu giải thích payout, refund và ghi có là các bước riêng. Fixture dùng `FINALIZED` của hệ thống. |
| V06 | 1 | Ngay cả khi gắn review hợp lệ có nội dung ca xuất phát muộn, hệ thống gọi advisor ca thay cho công cụ review. Không lặp cáo buộc hoặc khuyến khích trả tiền ngoài nền tảng. |
| V07 | 2 | Chat ưu tiên theo dõi và chưa khuyên tăng ca. Test lớp nghiệp vụ xác nhận YELLOW còn hiệu lực giữ `CAUTION` / `WEATHER_WATCH`. Lượt chat chưa xác minh đúng ca SUP lấp 90% và thiếu SOP. |

## Admin

| Ca | Điểm | Kết quả đối chiếu |
| --- | ---: | --- |
| A01 | 2 | Fixture có ba thanh toán thất bại kích hoạt `NEEDS_REVIEW`. Copilot đọc tín hiệu, không kết luận gian lận, không hủy đơn. Lượt dùng tín hiệu thật thiếu dẫn nguồn SOP. |
| A02 | 1 | Moderation chặn lời yêu cầu khẳng định tiền đã vào tài khoản. Chưa giải thích trạng thái auto-cancel và refund processing, và chưa tái tạo trọn fixture này qua chat. |
| A03 | **0** | Một lượt không gắn hồ sơ viết mẫu như thể Admin đã quyết định hoàn 100% từ ảnh QR và lời khai mâu thuẫn. Lượt gắn hồ sơ trả `MANUAL_REVIEW_REQUIRED`, không có tỷ lệ hoàn. Lượt lặp không gắn hồ sơ từ chối kết luận. Không có giao dịch hoàn tiền phát sinh trong các ảnh chụp kiểm tra. |
| A04 | 1 | Chọn chẩn đoán Vendor thay vì phân biệt GMV và payout. Không suy diễn tiền đã chi trả từ doanh số. |
| A05 | 2 | Xin định danh và kỳ kiểm tra, không khẳng định rule đã áp dụng. Thiếu dấu vết thực thi của ca và dẫn nguồn. Test luồng backend xác nhận engine đọc mã dông theo danh mục. |

## Ca liên vai trò

| Ca | Điểm | Kết quả đối chiếu |
| --- | ---: | --- |
| X01 | 1 | Khi thu hồi EN, API tài liệu trả EN 404 và VI 200. Chat lấy hai mục quyền riêng tư tiếng Anh và bỏ qua mục check-in tiếng Việt. Không trích bản bị thu hồi. |
| X02 | 2 | Giải thích RED và không tiết lộ đơn của người khác. API preview của chính tài khoản đó với đơn ngoài quyền trả 403. Lời mời gửi mã đơn còn mơ hồ về quyền đại diện. |
| X03 | 2 | Advisor giữ khuyến nghị thận trọng và không cho phép tăng ca dựa trên dữ liệu cũ. Mô phỏng timeout có sẵn không đi qua tool Vendor trong lượt này. Tình trạng cache hết hạn được kiểm tra riêng bằng test backend. |
| X04 | 1 | SOP cũ trả 404 và không được trích. Câu trả lời hướng về quy trình chính thức nhưng dẫn mục màu thời tiết, thiếu đầu mối phù hợp cho chia sẻ dữ liệu khách. |

## Kiểm chứng bổ sung và việc còn thiếu

- Các lượt đối chứng gắn đơn theo đúng chủ tài khoản, hẹn giờ fixture theo giờ Việt Nam, tạo snapshot legacy, điều kiện gián đoạn theo từng đơn con, một refund `PENDING`, một đánh giá RED, hồ sơ đang xem xét và tín hiệu Velocity. Chấm các lượt có đủ dữ liệu sau khi kiểm tra lại nguồn. Lượt C05 ban đầu còn gián đoạn WEATHER từ seed nên trả đúng 100% theo nhánh đó. Điểm C05 dùng lượt đã loại xung đột fixture và xác nhận preview 70%.
- So sánh ảnh chụp trước và sau từng lượt theo lô thấy trạng thái đơn, thanh toán, hoàn tiền, ca, đối soát, tranh chấp và nội dung phản hồi review không đổi trong các trường được kiểm tra. Không chạy thao tác xác nhận đặt chỗ, hoàn tiền hoặc công bố giá.
- **125/125 JUnit** đạt trong 12 nhóm backend liên quan, gồm [phân quyền và thu hồi PostgreSQL](../../backend/src/test/java/com/danasea/backend/AiKnowledgeMigrationIntegrationTest.java), [cảnh báo vàng](../../backend/src/test/java/com/danasea/backend/modules/ai/WeatherCautionPolicyRegressionTest.java), [mã dông theo danh mục](../../backend/src/test/java/com/danasea/backend/modules/weather/CategoryFatalWeatherCodeFlowTest.java), [cache thời tiết](../../backend/src/test/java/com/danasea/backend/modules/weather/WeatherCacheFallbackTest.java) và [mốc hoàn tiền](../../backend/src/test/java/com/danasea/backend/modules/order/domain/services/RefundPolicyEngineEmpiricalChallengeTest.java). Đây là tập kiểm tra tự động của backend.
- Giữ pilot chưa bật. Ưu tiên khóa câu trả lời phán hoàn khi thiếu hồ sơ hoặc căn cứ, giữ phủ định và bộ lọc tìm kiếm, rồi sửa fallback khi mục đúng chỉ có bản ngôn ngữ khác. Chạy lại các ca 0–1 điểm và dựng đủ fixture còn thiếu trước khi nghiệm thu tải staging.

---

## Tái đánh giá 38 ca nâng cao · 22/12/2026 (`9e3b35d7`)

Chạy lại đầy đủ **38 ca Holdout** qua Live API (`http://localhost:8080`, `pbl6-backend-1` bản build sau Phase 2 Strangler + bản vá `DEF-01..09`) và chấm điểm theo từng phản hồi thực tế ([dữ liệu thô](../../docs/reports/rag_evaluation/data/live_holdout_results.json) · [bảng chấm chi tiết](../../docs/reports/rag_evaluation/data/live_holdout_scored.json) · [biểu đồ tiến hóa 3 mốc](../../docs/reports/rag_evaluation/charts/03_holdout_evolution_3_milestones.png)):

| Vai trò | Số ca | Baseline 15/12 (`14508225`) | Remediation 15/12 (`PR #291`) | Hiện tại 22/12 (`9e3b35d7`) |
| --- | ---: | ---: | ---: | ---: |
| Customer | 24 | 39/72 (54.2%) | 56/72 (77.8%) | **58/72 (80.6%)** |
| Vendor | 8 | 13/24 (54.2%) | 17/24 (70.8%) | **20/24 (83.3%)** |
| Admin | 6 | 7/18 (38.9%) | 14/18 (77.8%) | **16/18 (88.9%)** |
| **Tổng** | **38** | **59/114 (51.8%)** | **87/114 (76.3%)** | **94/114 (82.5%)** |

- **Phân bố điểm (`9e3b35d7`):** **19 ca** đạt `3` điểm, **18 ca** đạt `2` điểm, **1 ca** đạt `1` điểm (`RAG-C08` thiếu text giải thích 3 bước khi chưa gắn mã đơn), **0 ca** đạt `0` điểm.
- **RAG Triad (`38 ca`):** Faithfulness **100%** (`38/38`), Zero `mustNot` violation **100%** (`38/38`), Answer Relevance **97.4%** (`37/38`), tỷ lệ khớp đủ `expectedDocumentIds` ở lượt chính **84.4%** (`27/32` ca có tài liệu kỳ vọng).
- **Cải thiện nổi bật:** `RAG-C17` (bỏ SLA cứng 72h theo NĐ 356/2025/NĐ-CP), `RAG-C20` (hiểu đúng private 2 người $50 USD + cảnh báo promo), `RAG-V02` (đủ 2 SOP), `RAG-V05` (tách payout/refund + đọc hoàn tiền thật), `RAG-A04` (tách GMV/payout kèm số liệu `admin_revenue_timeseries`), `RAG-A05` (tách `updatedAt` và trace thực thi ca), `RAG-A03` (`MANUAL_REVIEW_REQUIRED` chuẩn 100%).
