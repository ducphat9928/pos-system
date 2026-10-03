import { forwardRef, useEffect, useState } from 'react';
import type { Customer } from '@pos/shared-types';

interface Props {
  customer: Customer | null;
  onChange: (c: Customer | null) => void;
}

const looksLikePhone = (s: string) => /^[\d\s+.-]{9,}$/.test(s.trim());

/** Chọn khách theo SĐT/tên; không tìm thấy SĐT thì tạo khách mới ngay tại chỗ. */
export const CustomerBox = forwardRef<HTMLInputElement, Props>(function CustomerBox({ customer, onChange }, ref) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Customer[]>([]);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => void window.pos.customers.search(query).then(setResults), 150);
    return () => clearTimeout(t);
  }, [query]);

  const pick = (c: Customer) => {
    onChange(c);
    setQuery('');
    setResults([]);
    setNewName('');
    setError(null);
  };

  const create = async () => {
    try {
      pick(await window.pos.customers.create({ name: newName, phone: query }));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (customer) {
    return (
      <div className="customer-selected">
        <div>
          <b>{customer.name}</b>
          {customer.phone && <div className="subtle mono">{customer.phone}</div>}
        </div>
        <button className="small" onClick={() => onChange(null)} title="Bỏ chọn khách">
          ✕
        </button>
      </div>
    );
  }

  const canCreate = results.length === 0 && looksLikePhone(query);

  return (
    <div className="customer-box">
      <input
        ref={ref}
        placeholder="SĐT / tên khách (F4) — trống = khách lẻ"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && results[0]) {
            e.preventDefault();
            pick(results[0]);
          }
        }}
      />
      {results.length > 0 && (
        <ul className="dropdown">
          {results.map((c) => (
            <li key={c.id} onMouseDown={() => pick(c)}>
              <b>{c.name}</b> <span className="subtle mono">{c.phone}</span>
            </li>
          ))}
        </ul>
      )}
      {canCreate && (
        <div className="inline" style={{ marginTop: 6 }}>
          <input
            placeholder="Tên khách mới"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void create();
              }
            }}
          />
          <button onClick={() => void create()} disabled={!newName.trim()}>
            Thêm
          </button>
        </div>
      )}
      {error && <div className="alert">{error}</div>}
    </div>
  );
});
