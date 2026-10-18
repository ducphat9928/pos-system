import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { shopTypeAllows, shopTypePreset, ucFirst, type PlanFeatures, type ShopTypePreset } from '@pos/shared-types';
import type { LicenseState, PosUser } from '@shared/ipc';

interface Ctx {
  /** null khi đang đọc lần đầu. */
  license: LicenseState | null;
  /** Người đăng nhập máy này; null = máy kích hoạt bằng mã (coi như chủ shop). */
  user: PosUser | null;
  activate: (code: string, serverUrl?: string) => Promise<void>;
  login: (email: string, password: string, serverUrl?: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  applyUnlock: (code: string) => Promise<void>;
  /** Khoá mềm: dùng tạm đến hết hôm nay. */
  softLockToday: () => Promise<void>;
}

const LicenseContext = createContext<Ctx | null>(null);

const RECHECK_MS = 60_000;

export function LicenseProvider({ children }: { children: ReactNode }) {
  const [license, setLicense] = useState<LicenseState | null>(null);
  const [user, setUser] = useState<PosUser | null>(null);

  useEffect(() => {
    const load = () => {
      void window.pos.license.get().then(setLicense);
      void window.pos.license.user().then(setUser);
    };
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
    setUser(await window.pos.license.user());
  }, []);

  const login = useCallback(async (email: string, password: string, serverUrl?: string) => {
    const next = await window.pos.license.login(email, password, serverUrl);
    setUser(await window.pos.license.user());
    setLicense(next);
  }, []);

  const logout = useCallback(async () => {
    setLicense(await window.pos.license.logout());
    setUser(null);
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
    <LicenseContext.Provider value={{ license, user, activate, login, logout, refresh, applyUnlock, softLockToday }}>{children}</LicenseContext.Provider>
  );
}

export function useLicense(): Ctx {
  const ctx = useContext(LicenseContext);
  if (!ctx) throw new Error('useLicense phải nằm trong <LicenseProvider>');
  return ctx;
}

/** Chủ shop (hoặc máy kích hoạt bằng mã): thấy Sản phẩm, Báo cáo, Cài đặt… Thu ngân chỉ bán hàng. */
export function useIsOwner(): boolean {
  const { user } = useLicense();
  return !user || user.role === 'owner';
}

/** Tính năng theo gói; chưa có license thì tất cả tắt. */
export function useFeature(key: keyof PlanFeatures): boolean {
  const { license } = useLicense();
  if (license?.status !== 'active' || !license.claims.features[key]) return false;
  // Gói F&B có in bếp / gọi món QR, nhưng loại hình không hợp (nail / spa) thì ẩn hết
  return shopTypeAllows(license.claims.tenant.shopType, key);
}

/** Cách hiển thị theo loại hình cửa hàng (Admin chọn) — màn mở đầu, gọi "Bàn" hay "Ghế". Chưa có license = mặc định. */
export function useShopType(): ShopTypePreset {
  const { license } = useLicense();
  return shopTypePreset(license?.status === 'active' ? license.claims.tenant.shopType : null);
}

/** Chữ hiển thị theo loại hình: chỗ ngồi ("bàn" / "ghế" / "phòng"), mặt hàng ("món" / "dịch vụ" / "sản phẩm"), nút gọi thêm. */
export function useShopWords() {
  const { seatLabel, itemLabel } = useShopType();
  return {
    seat: seatLabel.toLowerCase(),
    Seat: seatLabel,
    item: itemLabel,
    Item: ucFirst(itemLabel),
    /** "Gọi món" ở quán, "Thêm dịch vụ" ở tiệm nail / spa. */
    order: itemLabel === 'món' ? 'Gọi món' : `Thêm ${itemLabel}`,
  };
}
