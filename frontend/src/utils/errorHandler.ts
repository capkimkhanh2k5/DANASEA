import axios from 'axios';
import { checkinFallback } from './checkinFallback';
import { useLanguageStore } from '../store/useLanguageStore';

export function checkinErrorMessage(error: unknown, en = useLanguageStore.getState().language === 'en') {
  const data = axios.isAxiosError(error) ? error.response?.data : undefined;
  const message = typeof data?.message === 'string' ? data.message.trim() : '';
  const code = data?.code ?? data?.errorCode;
  const fallback = checkinFallback(code, en);
  if (fallback) return message || fallback;
  return extractErrorMessage(error);
}

function isEnglishContext(): boolean {
  const isBackoffice =
    typeof window !== 'undefined' &&
    (window.location.pathname.startsWith('/vendor') || window.location.pathname.startsWith('/admin'));
  return !isBackoffice && useLanguageStore.getState().language === 'en';
}

/**
 * Extract a concise, user-friendly error message from Backend or Axios errors,
 * localized to the active language on customer routes (and Vietnamese on backoffice portals).
 */
export function extractErrorMessage(error: unknown, fallbackMessage?: string): string {
  const isEn = isEnglishContext();
  const resolvedFallback =
    fallbackMessage ?? (isEn ? 'Something went wrong. Please try again!' : 'Đã có lỗi xảy ra. Vui lòng thử lại!');

  if (axios.isAxiosError(error)) {
    const data = error.response?.data;

    // 1. Backend ErrorResponse shape { code, message }
    if (data && typeof data === 'object') {
      const rawMsg = (
        ('message' in data && typeof data.message === 'string' && data.message) ||
        ('error' in data && typeof data.error === 'string' && data.error) ||
        ('details' in data && typeof data.details === 'string' && data.details) ||
        ''
      ).trim();

      if (rawMsg) {
        if (rawMsg === 'An unexpected error occurred.' || rawMsg.includes('unexpected error')) {
          return isEn
            ? 'The server is busy or encountered an unexpected error. Please try again later.'
            : 'Hệ thống máy chủ đang bận hoặc gặp sự cố không mong muốn. Vui lòng thử lại sau.';
        }
        if (!isEn) {
          if (rawMsg.includes('departure already exists at this date and start time')) {
            return 'Ca khởi hành tại ngày và giờ này đã tồn tại trên hệ thống.';
          }
          if (rawMsg.includes('Cannot create a slot in the past')) {
            return 'Không thể tạo ca khởi hành trong quá khứ hoặc đã qua giờ bắt đầu.';
          }
          if (rawMsg.includes('Start date must be before or equal to end date')) {
            return 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.';
          }
          if (rawMsg.includes('Batch date range cannot exceed 31 days')) {
            return 'Khoảng ngày tạo ca không được vượt quá 31 ngày.';
          }
          if (rawMsg.includes('No matching days of week found')) {
            return 'Không có ngày nào phù hợp với các thứ đã chọn trong khoảng ngày.';
          }
          if (rawMsg.includes('Duplicate start time in slot templates')) {
            return 'Trùng giờ bắt đầu trong danh sách các ca mẫu.';
          }
          if (rawMsg.includes('operating schedule exception blocks this slot')) {
            return 'Một ngoại lệ lịch hoạt động đang chặn ca khởi hành này.';
          }
        }
        return rawMsg;
      }
    }

    // 2. Fallback map by HTTP status code when backend provides no message
    switch (error.response?.status) {
      case 400:
        return isEn
          ? 'Invalid request or current state does not allow this action.'
          : 'Yêu cầu không hợp lệ hoặc trạng thái dữ liệu không cho phép thao tác này.';
      case 401:
        return isEn
          ? 'Your session has expired. Please sign in again.'
          : 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.';
      case 403:
        return isEn
          ? 'You do not have permission to perform this action.'
          : 'Bạn không có quyền thực hiện thao tác này.';
      case 404:
        return isEn
          ? 'The requested resource was not found.'
          : 'Dữ liệu không tồn tại trên hệ thống.';
      case 409:
        return isEn
          ? 'Duplicate data or state conflict occurred.'
          : 'Dữ liệu bị trùng lặp hoặc xảy ra xung đột trạng thái.';
      case 500:
        return isEn
          ? 'DANASEA server is temporarily busy. Please try again later.'
          : 'Hệ thống máy chủ DANASEA đang bận. Vui lòng thử lại sau.';
      default:
        break;
    }
  }

  // 3. Plain JS Error (excluding raw Axios technical messages)
  if (error instanceof Error && error.message) {
    if (
      !error.message.includes('status code') &&
      !error.message.includes('AxiosError') &&
      !error.message.includes('Network Error')
    ) {
      return error.message;
    }
  }

  return resolvedFallback;
}
