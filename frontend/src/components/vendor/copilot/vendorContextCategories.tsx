import React from 'react';
import {
  ShoppingBag,
  Compass,
  Star,
  Scale,
  RotateCcw,
  Calendar,
  Anchor,
  CreditCard,
} from 'lucide-react';
import type { VendorContextType } from '../../../store/useVendorCopilotStore';

export interface CategoryOption {
  type: VendorContextType;
  label: string;
  icon: React.ReactNode;
}

export const CATEGORY_OPTIONS: CategoryOption[] = [
  { type: 'ORDER', label: 'Đơn hàng', icon: <ShoppingBag className="w-4 h-4" /> },
  { type: 'SERVICE', label: 'Dịch vụ / Tour', icon: <Compass className="w-4 h-4" /> },
  { type: 'SLOT', label: 'Ca khởi hành', icon: <Calendar className="w-4 h-4" /> },
  { type: 'REVIEW', label: 'Đánh giá', icon: <Star className="w-4 h-4" /> },
  { type: 'DISPUTE', label: 'Khiếu nại', icon: <Scale className="w-4 h-4" /> },
  { type: 'EQUIPMENT', label: 'Thiết bị / Cano', icon: <Anchor className="w-4 h-4" /> },
  { type: 'REFUND', label: 'Hoàn tiền', icon: <RotateCcw className="w-4 h-4" /> },
  { type: 'PAYOUT', label: 'Quyết toán ví', icon: <CreditCard className="w-4 h-4" /> },
];
