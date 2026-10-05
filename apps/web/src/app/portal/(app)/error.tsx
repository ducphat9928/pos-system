'use client';

import { SupportErrorView } from '@/components/SupportErrorView';

export default function PortalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <SupportErrorView error={error} reset={reset} reportHref="/portal/support" />;
}
