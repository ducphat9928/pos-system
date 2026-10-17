import { forwardRef, useEffect, useState } from 'react';
import { User, UserPlus, X } from 'lucide-react';
import type { Customer } from '@pos/shared-types';
import type { MemberSummary } from '@shared/loyalty';
import { formatVnd, useDebouncedValue } from '@pos/ui';
import { Alert, Badge, Button, Field, IconButton, Input, Kbd, Row, Stack } from '@pos/ui';

interface Props {
  customer: Customer | null;
  onChange: (c: Customer | null) => void;
  /** Hạng + điểm của khách đang chọn (shop bật tích điểm). */
  member?: MemberSummary | null;
}

const looksLikePhone = (s: string) => /^[\d\s+.-]{9,}$/.test(s.trim());

/** Chọn khách theo SĐT/tên; SĐT chưa có thì tạo khách mới ngay tại chỗ. Bỏ trống = khách lẻ. */
export const CustomerPicker = forwardRef<HTMLInputElement, Props>(function CustomerPicker({ customer, onChange, member }, ref) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Customer[]>([]);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const q = useDebouncedValue(query.trim());

  useEffect(() => {
    if (!q) return setResults([]);
    let cancelled = false;
    void window.pos.customers.search(q).then((r) => !cancelled && setResults(r));
    return () => {
      cancelled = true;
    };
  }, [q]);

  const pick = (c: Customer) => {
    onChange(c);
    setQuery('');
    setResults([]);
    setNewName('');
    setError(null);
    setNameError(null);
  };

  const create = async () => {
    if (!newName.trim()) return setNameError('Nhập tên khách mới');
    try {
      pick(await window.pos.customers.create({ name: newName, phone: query }));
    } catch (e) {
      const msg = (e as Error).message;
      if (/^Tên khách/.test(msg)) setNameError(msg);
      else setError(msg);
    }
  };

  if (customer) {
    return (
      <div className="customer-card">
        <div className="customer-card__avatar">{customer.name.charAt(0).toUpperCase()}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>{customer.name}</div>
          {customer.phone && <div className="muted mono" style={{ fontSize: 12.5 }}>{customer.phone}</div>}
          {member && (
            <div className="customer-card__loyalty">
              {member.tier && <Badge tone={member.tier.discountPercent ? 'primary' : 'neutral'}>{member.tier.name}</Badge>}
              <span>
                <b>{formatVnd(member.points)}</b> điểm
              </span>
            </div>
          )}
        </div>
        <IconButton size="sm" icon={X} label="Bỏ chọn khách" onClick={() => onChange(null)} />
      </div>
    );
  }

  const canCreate = q !== '' && results.length === 0 && looksLikePhone(query);

  return (
    <Stack gap={8}>
      <div style={{ position: 'relative' }}>
        <Input
          ref={ref}
          icon={User}
          right={<Kbd>F4</Kbd>}
          placeholder="Khách lẻ — nhập SĐT, tên hoặc quét thẻ"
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
        {results.length > 0 && query.trim() && (
          <ul className="ui-popover">
            {results.map((c) => (
              <li key={c.id} className="ui-option" onMouseDown={() => pick(c)}>
                <div className="customer-card__avatar sm">{c.name.charAt(0).toUpperCase()}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 500 }}>{c.name}</div>
                  <div className="muted mono" style={{ fontSize: 12 }}>
                    {c.phone}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {canCreate && (
        <Row style={{ alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Field error={nameError}>
              <Input
                size="sm"
                placeholder="Tên khách mới"
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  setNameError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void create();
                  }
                }}
              />
            </Field>
          </div>
          <Button size="sm" variant="primary" icon={UserPlus} onClick={() => void create()}>
            Thêm
          </Button>
        </Row>
      )}
      {error && <Alert>{error}</Alert>}
    </Stack>
  );
});
