'use client';

// CSS không import ở đây — app tự import '@pos/ui/styles.css' một lần ở gốc.
// Hàm thuần cho Server Component: import từ '@pos/ui/utils'.

export { BrandLogo, BrandMark } from './Brand';
export { Button, IconButton, type ButtonProps, type ButtonVariant } from './Button';
export { cx } from './cx';
export { Alert, Badge, EmptyState, type Tone } from './Feedback';
export { Field, FormGrid } from './Field';
export { useDebouncedValue } from './hooks/useDebouncedValue';
export { useFieldErrors } from './hooks/useFieldErrors';
export { hasOpenModal, useHotkeys } from './hooks/useHotkeys';
export { PAGE_SIZES, usePagination } from './hooks/usePagination';
export { CustomerDisplay } from './CustomerDisplay';
export { Checkbox, cleanDigits, DigitsInput, Input, MoneyInput, NumberInput, PhoneInput, Select, Textarea } from './Input';
export { Kbd } from './Kbd';
export { Card, PageHeader, Row, Segmented, Stack, Stat, TableWrap, Tabs } from './Layout';
export { Modal } from './Modal';
export { Pager, type PagerProps } from './Pager';
export { QrImage } from './QrImage';
export { RangeSelect, type RangeOption } from './RangeSelect';
export { formatVnd, parseVnd } from './money';
export { ToastProvider, useToast } from './Toast';
export { VietQrImage } from './VietQrImage';
