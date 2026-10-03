import type { SyncMeta } from './common.js';

export interface Customer extends SyncMeta {
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  note: string | null;
}

export type StaffRole = 'owner' | 'manager' | 'cashier' | 'technician';

export interface Staff extends SyncMeta {
  name: string;
  username: string;
  role: StaffRole;
  isActive: boolean;
}
