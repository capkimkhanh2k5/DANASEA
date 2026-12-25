export type MetricDefinitionKey =
  | 'GMV'
  | 'COLLECTED_CASH'
  | 'COMMISSION'
  | 'TAKE_RATE'
  | 'NET_PAYOUT'
  | 'LOAD_FACTOR'
  | 'NO_SHOW_RATE'
  | 'FIFO_DISPATCH';

export interface MetricDefinition {
  key: MetricDefinitionKey;
  label: string;
  formula: string;
  description: string;
  example?: string;
}

export const METRIC_DEFINITIONS: Record<MetricDefinitionKey, MetricDefinition> = {
  GMV: {
    key: 'GMV',
    label: 'GMV (Tổng giá trị đặt chỗ)',
    formula: 'Tổng giá niêm yết × Số khách của đơn đã xác nhận',
    description:
      'Phản ánh quy mô giao dịch gốc trên toàn sàn trước khi trừ ưu đãi nền tảng và hoàn tiền.',
    example: 'Đơn 2 vé × 500.000đ = 1.000.000đ GMV.',
  },
  COLLECTED_CASH: {
    key: 'COLLECTED_CASH',
    label: 'Thực thu tiền mặt (Collected Cash)',
    formula: 'Tiền khách thanh toán thành công (SUCCESS)',
    description:
      'Tổng dòng tiền thực tế đã ghi nhận qua cổng thanh toán (VNPay, PayPal, MoMo...) sau voucher.',
  },
  COMMISSION: {
    key: 'COMMISSION',
    label: 'Hoa hồng sàn (Platform Commission)',
    formula: 'Doanh thu tính phí × Tỷ lệ hoa hồng bậc hạng',
    description:
      'Khoản phí nền tảng trích theo thỏa thuận đối tác trên các đơn hợp lệ, chưa trừ hoàn tiền nếu đơn bị hủy hoàn.',
  },
  TAKE_RATE: {
    key: 'TAKE_RATE',
    label: 'Take Rate (%)',
    formula: 'Hoa hồng sàn ÷ Thực thu × 100%',
    description:
      'Tỷ suất thu phí bình quân của nền tảng trên mỗi đồng tiền thực thu.',
  },
  NET_PAYOUT: {
    key: 'NET_PAYOUT',
    label: 'Thực nhận đối tác (Net Payout)',
    formula: 'Thực thu − Hoa hồng sàn − Hoàn tiền',
    description:
      'Số tiền ròng Vendor thực sự được quyết toán sau khi khấu trừ phí sàn và các khoản hoàn trả khách.',
  },
  LOAD_FACTOR: {
    key: 'LOAD_FACTOR',
    label: 'Hệ số lấp đầy chỗ (Load Factor)',
    formula: 'Số ghế đã đặt ÷ Tổng sức chứa ca mở × 100%',
    description:
      'Thước đo hiệu suất khai thác tài nguyên biển (ca tàu/dù bay/lặn) trong kỳ, luôn giới hạn trong [0, 100]%.',
  },
  NO_SHOW_RATE: {
    key: 'NO_SHOW_RATE',
    label: 'Tỷ lệ vắng mặt (No-Show Rate)',
    formula: 'Đơn No-Show ÷ (Check-in + No-Show) × 100%',
    description:
      'Tỷ lệ khách đã thanh toán nhưng không đến bến đúng giờ trong số các chuyến đã qua giờ xuất bến.',
  },
  FIFO_DISPATCH: {
    key: 'FIFO_DISPATCH',
    label: 'Điều phối đi sớm (FIFO Early Dispatch)',
    formula: 'Số đơn có actualSlotId khác slotId ban đầu',
    description:
      'Số lượt khách được nhân viên bến linh hoạt ghép lên ca trống sớm hơn giờ đặt ban đầu để tối ưu tải bến.',
  },
};
