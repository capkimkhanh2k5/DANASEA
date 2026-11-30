import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError } from 'axios';
import { extractErrorMessage } from '../errorHandler.ts';
import { useLanguageStore } from '../../store/useLanguageStore.ts';

function makeAxiosError(status?: number, data?: unknown): AxiosError {
  const err = new AxiosError('Request failed with status code ' + (status ?? 500));
  if (status !== undefined) {
    err.response = {
      status,
      statusText: '',
      headers: {},
      config: {} as never,
      data,
    };
  }
  return err;
}

describe('extractErrorMessage localization', () => {
  afterEach(() => {
    useLanguageStore.getState().setLanguage('vi');
  });

  it('returns English HTTP fallback and unexpected-error messages when language is en', () => {
    useLanguageStore.getState().setLanguage('en');

    assert.equal(
      extractErrorMessage(makeAxiosError(401, {})),
      'Your session has expired. Please sign in again.'
    );
    assert.equal(
      extractErrorMessage(makeAxiosError(500, { message: 'An unexpected error occurred.' })),
      'The server is busy or encountered an unexpected error. Please try again later.'
    );
    assert.equal(
      extractErrorMessage(new Error('Network Error')),
      'Something went wrong. Please try again!'
    );
  });

  it('returns Vietnamese messages when language is vi', () => {
    useLanguageStore.getState().setLanguage('vi');

    assert.equal(
      extractErrorMessage(makeAxiosError(401, {})),
      'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.'
    );
    assert.equal(
      extractErrorMessage(makeAxiosError(400, { message: 'Cannot create a slot in the past' })),
      'Không thể tạo ca khởi hành trong quá khứ hoặc đã qua giờ bắt đầu.'
    );
    assert.equal(
      extractErrorMessage(new Error('Network Error')),
      'Đã có lỗi xảy ra. Vui lòng thử lại!'
    );
  });
});
