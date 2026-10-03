import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { ShopSettings } from '@shared/ipc';

interface Ctx {
  /** null khi đang tải lần đầu. */
  settings: ShopSettings | null;
  save: (s: ShopSettings) => Promise<ShopSettings>;
}

const SettingsContext = createContext<Ctx | null>(null);

/** Thông tin cửa hàng dùng chung toàn app (tên trên sidebar, tài khoản VietQR, hoá đơn). */
export function ShopSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<ShopSettings | null>(null);

  useEffect(() => {
    void window.pos.settings.get().then(setSettings);
  }, []);

  const save = useCallback(async (s: ShopSettings) => {
    const saved = await window.pos.settings.update(s);
    setSettings(saved);
    return saved;
  }, []);

  return <SettingsContext.Provider value={{ settings, save }}>{children}</SettingsContext.Provider>;
}

export function useShopSettings(): Ctx {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useShopSettings phải nằm trong <ShopSettingsProvider>');
  return ctx;
}

/** Đã cấu hình đủ để nhận chuyển khoản VietQR chưa. */
export function hasBankAccount(s: ShopSettings | null): s is ShopSettings {
  return !!s?.bankBin && !!s.bankAccountNo;
}
