'use client';

import { SupportErrorView } from '@/components/SupportErrorView';

export default function SiteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <SupportErrorView error={error} reset={reset} />;
}
