import { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronDown } from 'lucide-react';
import { normalizeSearchText } from '../../../utils/searchQuery';

export function VendorPicker({ choices, value, select }: {
  choices: { id: string; name: string }[];
  value: string;
  select: (id: string) => void;
}) {
  const [query, setQuery] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const open = query !== null;
  const results = choices.filter(v => normalizeSearchText(v.name).includes(normalizeSearchText(query ?? '')));
  const name = choices.find(v => v.id === value)?.name ?? '';
  const list = useRef<HTMLUListElement>(null);
  const close = () => { setQuery(null); setIndex(0); };
  const choose = (id: string) => { select(id); close(); };

  useEffect(() => {
    if (open) list.current?.children[index]?.scrollIntoView({ block: 'nearest' });
  }, [index, open]);

  return (
    <div className="fs-picker">
      <input id="policy-vendor-select" className="admin-flash-sales__input" role="combobox"
        autoComplete="off" aria-autocomplete="list" aria-controls="fs-vendors" aria-expanded={open}
        aria-activedescendant={open && results[index] ? 'fs-vendor-' + index : undefined}
        value={query ?? name} disabled={!choices.length}
        placeholder={choices.length ? 'Tìm đối tác…' : 'Chưa có dữ liệu đối tác'}
        onFocus={() => setQuery('')} onClick={() => { if (!open) setQuery(''); }}
        onBlur={close} onChange={e => { setQuery(e.target.value); setIndex(0); }}
        onKeyDown={e => {
          if (open && e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            close();
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) setQuery('');
            else if (results.length) setIndex((index + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
          } else if (open && e.key === 'Enter') {
            e.preventDefault();
            if (results[index]) choose(results[index].id);
          }
        }}
      />
      <ChevronDown size={16} aria-hidden />
      {open && (
        <ul ref={list} id="fs-vendors" role="listbox" aria-label="Đối tác">
          {results.map((vendor, i) => (
            <li key={vendor.id} role="option" id={'fs-vendor-' + i} aria-selected={value === vendor.id}
              data-active={i === index} onMouseDown={e => e.preventDefault()} onClick={() => choose(vendor.id)}>
              {vendor.name}
            </li>
          ))}
          {!results.length && <li role="presentation">Không tìm thấy đối tác</li>}
        </ul>
      )}
    </div>
  );
}

type FieldProps = { id: string; value: string; onValue: (value: string) => void };

function groupDigits(value: string) {
  const [whole, fraction] = value.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (fraction === undefined ? '' : ',' + fraction);
}

export function MoneyField({ onValue, value, percent, ...props }: FieldProps & {
  percent?: boolean; min: number; step: string; required?: boolean; placeholder?: string; className: string;
}) {
  if (percent) return <input {...props} type="number" max={100} value={value} onChange={e => onValue(e.target.value)} />;
  return (
    <input {...props} type="text" inputMode={props.step === 'any' ? 'decimal' : 'numeric'}
      value={groupDigits(value)}
      onKeyDown={e => {
        const input = e.currentTarget;
        const pos = input.selectionStart;
        if (pos == null || pos !== input.selectionEnd) return;
        if (e.key === 'Backspace' && input.value[pos - 1] === '.') input.setSelectionRange(pos - 1, pos - 1);
        if (e.key === 'Delete' && input.value[pos] === '.') input.setSelectionRange(pos + 1, pos + 1);
      }}
      onChange={e => {
        const input = e.currentTarget;
        const before = input.value.slice(0, input.selectionStart ?? 0).replaceAll('.', '').length;
        const raw = input.value.replaceAll('.', '').replace(',', '.');
        if (!/^\d*(?:\.\d*)?$/.test(raw) || (raw.includes('.') && props.step !== 'any')) return;
        const formatted = groupDigits(raw);
        input.value = formatted;
        let caret = 0;
        for (let n = 0; n < before && caret < formatted.length; caret++) {
          if (formatted[caret] !== '.') n++;
        }
        input.setSelectionRange(caret, caret);
        onValue(raw);
      }}
      ref={input => {
        if (!input) return;
        const check = document.createElement('input');
        check.type = 'number';
        check.min = String(props.min);
        check.step = props.step;
        check.value = value;
        input.setCustomValidity(value && (!check.value || !check.validity.valid)
          ? check.validationMessage || 'Nhập số tiền hợp lệ.' : '');
      }}
    />
  );
}

export function LocalTimeField({ id, value, onValue, disabled }: FieldProps & { disabled?: boolean }) {
  const picker = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const display = value.replace(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}).*$/, '$3/$2/$1 $4');
  return (
    <div className="fs-date">
      <input disabled={disabled} id={id} className="admin-flash-sales__input" required placeholder="dd/MM/yyyy HH:mm"
        value={draft ?? display} aria-invalid={draft !== null} maxLength={16} aria-describedby={id + '-hint'}
        onChange={e => {
          const text = e.target.value;
          const match = /^(\d{2})\/(\d{2})\/(\d{4}) ([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
          const local = match ? match[3] + '-' + match[2] + '-' + match[1] + 'T' + match[4] + ':' + match[5] : '';
          const valid = local && Number.isFinite(Date.parse(local + 'Z')) &&
            new Date(local + 'Z').toISOString().slice(0, 16) === local;
          setDraft(valid ? null : text);
          onValue(valid ? local : '');
        }}
      />
      <input disabled={disabled} type="datetime-local" tabIndex={-1} aria-hidden="true" ref={picker} value={value}
        onChange={e => { setDraft(null); onValue(e.target.value); }} />
      <button disabled={disabled} type="button" aria-label={id.endsWith('start') ? 'Chọn ngày giờ bắt đầu' : 'Chọn ngày giờ kết thúc'}
        onClick={() => picker.current?.showPicker?.()}>
        <CalendarDays size={17} aria-hidden />
      </button>
      <span id={id + '-hint'} className={draft !== null ? 'fs-invalid' : 'sr-only'}>
        {draft !== null ? 'Nhập ngày giờ hợp lệ, ví dụ 28/12/2026 08:00.' : 'Ngày/tháng/năm, giờ 24 giờ Việt Nam'}
      </span>
    </div>
  );
}
