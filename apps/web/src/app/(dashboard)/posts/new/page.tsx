import React, { Suspense } from 'react';
import { PostComposer } from '@/features/composer/post-composer';
import { LoadingBlock } from '@/components/ui/primitives';

export default function NewPostPage() {
  return (
    <Suspense fallback={<LoadingBlock label="Opening composer..." />}>
      <PostComposer />
    </Suspense>
  );
}
