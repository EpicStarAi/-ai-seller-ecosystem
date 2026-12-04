-- Atomically reserve a draft before sending it to Telegram.
ALTER TABLE public.autoposting_posts
  ADD COLUMN IF NOT EXISTS publishing_started_at timestamptz;

ALTER TABLE public.autoposting_posts
  DROP CONSTRAINT IF EXISTS autoposting_posts_status_check;

ALTER TABLE public.autoposting_posts
  ADD CONSTRAINT autoposting_posts_status_check
  CHECK (status = ANY (ARRAY[
    'pending_review'::text,
    'approved'::text,
    'publishing'::text,
    'rejected'::text,
    'rejected_auto'::text,
    'published'::text,
    'failed'::text
  ]));

CREATE INDEX IF NOT EXISTS autoposting_posts_publishing_started_idx
  ON public.autoposting_posts (publishing_started_at)
  WHERE status = 'publishing';

COMMENT ON COLUMN public.autoposting_posts.publishing_started_at IS
  'Timestamp when a publisher atomically claimed the post. Stale publishing rows require reconciliation before retry.';
