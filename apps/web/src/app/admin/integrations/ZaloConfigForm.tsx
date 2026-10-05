'use client';

import { useActionState } from 'react';
import { Alert, Badge, Button, DigitsInput, Field, Input } from '@pos/ui';
import { saveZaloConfig } from './actions';

export interface ZaloAppConfig {
  app: 'admin' | 'portal' | 'pos' | 'tech';
  label: string;
  enabled: boolean;
  appId: string;
  hasSecret: boolean;
}

/** Một dòng cấu hình: bật / tắt, App ID, Secret key (để trống = giữ secret đã lưu). */
export function ZaloConfigForm({ config }: { config: ZaloAppConfig }) {
  const [state, action, pending] = useActionState(saveZaloConfig.bind(null, config.app), null);
  const fields = state && !state.ok ? state.fields : undefined;
  return (
    <form noValidate action={action} className="zalo-config">
      <div className="zalo-config__head">
        <b>{config.label}</b>
        {config.enabled ? <Badge tone="success">Đang bật</Badge> : <Badge>Tắt</Badge>}
      </div>
      <div className="zalo-config__row">
        <Field label="App ID" error={fields?.['appId']}>
          <DigitsInput name="appId" defaultValue={config.appId} placeholder="vd 1234567890123456789" maxLength={30} />
        </Field>
        <Field label="Secret key" error={fields?.['secret']} hint={config.hasSecret ? 'Đã lưu — để trống nếu không đổi' : undefined}>
          <Input name="secret" type="password" autoComplete="off" placeholder={config.hasSecret ? '••••••••' : ''} />
        </Field>
      </div>
      <div className="zalo-config__foot">
        <label className="zalo-config__toggle">
          <input type="checkbox" name="enabled" defaultChecked={config.enabled} /> Bật đăng nhập Zalo
        </label>
        <Button type="submit" size="sm" loading={pending}>
          Lưu
        </Button>
      </div>
      {state && !state.ok && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="success">Đã lưu</Alert>}
    </form>
  );
}
