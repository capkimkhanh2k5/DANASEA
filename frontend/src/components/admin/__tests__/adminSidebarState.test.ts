import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

(globalThis as typeof globalThis & { React?: typeof React }).React = React;
import {
  ADMIN_SIDEBAR_STORAGE_KEY,
  readAdminSidebarExpanded,
  resolveAdminSidebarExpanded,
  resolveDesktopSidebarWidth,
  writeAdminSidebarExpanded,
  type SidebarStorageLike,
} from '../adminSidebarState.ts';
import { AdminNavigation } from '../AdminNavigation.tsx';

function createMemoryStorage(initial: Record<string, string> = {}): SidebarStorageLike {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('adminSidebarState — click-toggle persistence and layout width', () => {
  it('defaults to collapsed (false) when storage is empty or unavailable', () => {
    assert.equal(readAdminSidebarExpanded(null), false);
    assert.equal(readAdminSidebarExpanded(createMemoryStorage()), false);
    assert.equal(readAdminSidebarExpanded(createMemoryStorage({ [ADMIN_SIDEBAR_STORAGE_KEY]: 'false' })), false);
  });

  it('restores expanded state (true) across refresh when persisted', () => {
    const storage = createMemoryStorage();
    writeAdminSidebarExpanded(true, storage);
    assert.equal(storage.getItem(ADMIN_SIDEBAR_STORAGE_KEY), 'true');
    assert.equal(readAdminSidebarExpanded(storage), true);

    writeAdminSidebarExpanded(false, storage);
    assert.equal(storage.getItem(ADMIN_SIDEBAR_STORAGE_KEY), 'false');
    assert.equal(readAdminSidebarExpanded(storage), false);
  });

  it('resolves desktop sidebar and spacer width accurately', () => {
    assert.equal(resolveDesktopSidebarWidth(false), 68);
    assert.equal(resolveDesktopSidebarWidth(true), 260);
    assert.equal(resolveAdminSidebarExpanded(false, false), false);
    assert.equal(resolveAdminSidebarExpanded(false, true), true);
    assert.equal(resolveAdminSidebarExpanded(true, false), true);
  });
});

describe('AdminLayout & AdminNavigation — click-toggle sidebar regression', () => {
  it('removes desktop hover-expand/hover-collapse logic and implements Gemini-style logo swap toggle', () => {
    const layoutSource = fs.readFileSync(
      path.resolve(import.meta.dirname, '../../../layouts/AdminLayout.tsx'),
      'utf8'
    );
    assert.equal(layoutSource.includes('isHovered'), false);
    assert.equal(layoutSource.includes('setIsHovered'), false);
    assert.ok(layoutSource.includes('aria-label="Mở thanh bên"'));
    assert.ok(layoutSource.includes('aria-label="Thu gọn thanh bên"'));
    assert.ok(layoutSource.includes('resolveDesktopSidebarWidth(isPinned)'));
    assert.ok(layoutSource.includes('group-hover:opacity-0'));
    assert.ok(layoutSource.includes('group-focus-visible:opacity-100'));
    assert.ok(layoutSource.includes("showToggleTooltip(e.currentTarget, 'Mở thanh bên')"));
    assert.ok(layoutSource.includes("showToggleTooltip(e.currentTarget, 'Thu gọn thanh bên')"));
  });

  it('renders collapsed icon links without native clipping and expanded menu with group labels', () => {
    const collapsedHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/admin/orders'] },
        React.createElement(AdminNavigation, { isExpanded: false, onNavigate: () => {} })
      )
    );
    assert.ok(collapsedHtml.includes('aria-label="Đơn hàng &amp; thanh toán"'));
    assert.equal(collapsedHtml.includes('>Điều hành</span>'), false);

    const expandedHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/admin/orders'] },
        React.createElement(AdminNavigation, { isExpanded: true, onNavigate: () => {} })
      )
    );
    assert.ok(expandedHtml.includes('>Điều hành</span>'));
    assert.ok(expandedHtml.includes('Đơn hàng &amp; thanh toán'));
  });
});
