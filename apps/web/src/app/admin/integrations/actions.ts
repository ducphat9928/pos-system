'use server';

import { revalidatePath } from 'next/cache';
import { backend, toActionError, type ActionResult } from '@/lib/backend';

export async function saveZaloConfig(app: string, _prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  try {
    await backend(`/admin/integrations/zalo/${encodeURIComponent(app)}`, {
      method: 'PUT',
      body: {
        enabled: form.get('enabled') === 'on',
        appId: String(form.get('appId') ?? '').trim(),
        secret: String(form.get('secret') ?? '').trim() || undefined,
      },
    });
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath('/admin/integrations');
  return { ok: true };
}
