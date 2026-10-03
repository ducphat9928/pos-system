'use client';

import { LogOut } from 'lucide-react';
import { Button } from '@pos/ui';
import { logout } from '../actions';

/** Client component: icon không truyền được từ Server Component sang Button. */
export function LogoutButton() {
  return (
    <form action={logout}>
      <Button type="submit" variant="ghost" size="sm" icon={LogOut}>
        Thoát
      </Button>
    </form>
  );
}
