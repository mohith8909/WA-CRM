'use client';

import { Suspense } from 'react';
import { BeeBirdPage } from '@/components/beebird/beebird-page';

export default function BeeBird() {
  return (
    <Suspense>
      <BeeBirdPage />
    </Suspense>
  );
}
