import React, { Suspense } from 'react';
import { PostComposer } from '@/features/composer/post-composer';
import { LoadingBlock } from '@/components/ui/primitives';

export default async function EditPostPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense fallback={<LoadingBlock label="Loading post..." />}>
      <PostComposer postId={id} />
    </Suspense>
  );
}
