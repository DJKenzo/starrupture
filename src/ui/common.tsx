import { useEffect, useId, useState } from 'react';
import { items, type ItemId } from '../data/gameData';
import { itemName, itemNameEn, itemSearchText } from '../core/db';
import { fmt } from '../core/factory';
import { itemNamesDe } from '../data/i18n';

/** useState backed by localStorage (fails silently when storage is unavailable). */
export function usePersistent<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  }, [key, value]);
  return [value, setValue];
}


/** Searchable item picker (text input + datalist). */
export function ItemPicker({
  value,
  onChange,
  filter,
  placeholder = 'Item suchen…',
}: {
  value: ItemId | '';
  onChange: (id: ItemId) => void;
  filter?: (id: ItemId) => boolean;
  placeholder?: string;
}) {
  const listId = useId();
  const label = value ? itemName(value) : '';
  const [text, setText] = useState(label);
  // follows the selected item as well as the language switch
  useEffect(() => setText(label), [label]);
  const options = items
    .filter((i) => !filter || filter(i.id))
    .map((i) => ({ id: i.id, label: itemName(i.id) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'de'));

  const exactMatch = (t: string) =>
    options.find((i) => [i.label, itemNameEn(i.id), itemNamesDe[i.id] ?? ''].some((n) => n.toLowerCase() === t));

  /** Leaving the field (or Enter) accepts a unique partial match, otherwise restores the selection. */
  const commit = () => {
    const t = text.trim().toLowerCase();
    const partial = t ? options.filter((i) => itemSearchText(i.id).includes(t)) : [];
    const hit = exactMatch(t) ?? (partial.length === 1 ? partial[0] : undefined);
    if (hit) onChange(hit.id);
    setText(hit ? hit.label : label);
  };

  return (
    <>
      <input
        className="item-picker"
        list={listId}
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          const hit = exactMatch(e.target.value.trim().toLowerCase());
          if (hit) onChange(hit.id);
        }}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        onBlur={commit}
        onFocus={(e) => e.target.select()}
      />
      <datalist id={listId}>
        {options.map((i) => (
          <option key={i.id} value={i.label} label={itemNameEn(i.id) !== i.label ? itemNameEn(i.id) : undefined} />
        ))}
      </datalist>
    </>
  );
}

/**
 * Number field that may be empty while typing. Only valid values are reported;
 * leaving the field with an invalid value restores the last valid one.
 */
export function NumberInput({
  value,
  onChange,
  min = 0,
  integer,
  className,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  integer?: boolean;
  className?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText((t) => (t !== '' && Number(t) === value ? t : String(value))), [value]);
  return (
    <input
      type="number"
      className={className}
      min={min}
      step={integer ? 1 : 'any'}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const v = Number(e.target.value);
        if (e.target.value !== '' && v >= min && (!integer || Number.isInteger(v))) onChange(v);
      }}
      onBlur={() => setText(String(value))}
    />
  );
}

/** "→ Stator (2/min)": where an item is delivered to. */
export function DestChip({ item, rate }: { item: ItemId; rate: number }) {
  return (
    <span className="chip">
      → {itemName(item)} <span className="muted">({fmt(rate, 2)}/min)</span>
    </span>
  );
}

/** Building material as text, e.g. "640 Einfaches Baumaterial". */
export function costText(cost: { total: Map<ItemId, number>; unknown: boolean }): string {
  const parts = [...cost.total].map(([item, n]) => `${fmt(n)} ${itemName(item)}`);
  if (cost.unknown) parts.push('unbekannte Kosten');
  return parts.join(' + ') || '–';
}

export function Rate({ v, unit = '/min' }: { v: number; unit?: string }) {
  return (
    <span className="num">
      {fmt(v, 2)}
      <small>{unit}</small>
    </span>
  );
}

export function UtilBar({ value, status }: { value: number; status?: string }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div className={`util util-${status ?? (value >= 0.999 ? 'ok' : 'partial')}`} title={`${fmt(pct)} %`}>
      <div className="util-fill" style={{ width: `${pct}%` }} />
      <span>{fmt(pct, 0)} %</span>
    </div>
  );
}

export function ItemChip({ item, rate, onClick }: { item: ItemId; rate?: number; onClick?: () => void }) {
  return (
    <span className={`chip${onClick ? ' clickable' : ''}`} onClick={onClick}>
      {itemName(item)}
      {rate !== undefined && (
        <>
          {' '}
          <b>{fmt(rate, 2)}</b>
        </>
      )}
    </span>
  );
}

export function downloadJson(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function pickJsonFile(): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return;
      f.text()
        .then((t) => resolve(JSON.parse(t)))
        .catch(reject);
    };
    input.click();
  });
}

export const uid = () => Math.random().toString(36).slice(2, 10);
