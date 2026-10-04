import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { shopTypePreset, type PlanFeatures, type ShopTypePreset } from '@pos/shared-types';
import type { LicenseState } from '@shared/ipc';

interface Ctx {
  /** null khi đang đọc lần đầu. */
  license: LicenseState | null;
  activate: (code: string, serverUrl?: string) => Promise<void>;
  refresh: () => Promise<void>;
  applyUnlock: (code: string) => Promise<void>;
  /** Khoá mềm: dùng tạm đến hết hôm nay. */
  softLockToday: () => Promise<void>;
}

const LicenseContext = createContext<Ctx | null>(null);

const RECHECK_MS = 60_000;

export function LicenseProvider({ children }: { children: ReactNode }) {
  const [license, setLicense] = useState<LicenseState | null>(null);

  useEffect(() => {
    const load = () => void window.pos.license.get().then(setLicense);
    load();
    // Tính lại giai đoạn hết hạn định kỳ (qua ngày mới, main vừa làm mới ngầm…).
    const t = setInterval(load, RECHECK_MS);
    const off = window.posEvents.onLicenseChanged(load); // gia hạn / đổi gói / thu hồi máy → cập nhật ngay
    return () => {
      clearInterval(t);
      off();
    };
  }, []);

  const activate = useCallback(async (code: string, serverUrl?: string) => {
    setLicense(await window.pos.license.activate(code, serverUrl));
  }, []);

  const refresh = useCallback(async () => {
    setLicense(await window.pos.license.refresh());
  }, []);

  const applyUnlock = useCallback(async (code: string) => {
    setLicense(await window.pos.license.applyUnlock(code));
  }, []);

  const softLockToday = useCallback(async () => {
    setLicense(await window.pos.license.useSoftLockToday());
  }, []);

  return (
    <LicenseContext.Provider value={{ license, activate, refresh, applyUnlock, softLockToday }}>{children}</LicenseContext.Provider>
  );
}

export function useLicense(): Ctx {
  const ctx = useContext(LicenseContext);
  if (!ctx) throw new Error('useLicense phải nằm trong <LicenseProvider>');
  return ctx;
}

/** Tính năng theo gói; chưa có license thì tất cả tắt. */
export function useFeature(key: keyof PlanFeatures): boolean {
  const { license } = useLicense();
  return license?.status === 'active' && license.claims.features[key];
}

/** Cách hiển thị theo loại hình cửa hàng (Admin chọn) — màn mở đầu, gọi "Bàn" hay "Ghế". Chưa có license = mặc định. */
export function useShopType(): ShopTypePreset {
  const { license } = useLicense();
  return shopTypePreset(license?.status === 'active' ? license.claims.tenant.shopType : null);
}
