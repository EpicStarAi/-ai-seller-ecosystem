-- 018_broadcasts_funnels.sql
-- Broadcasts (17 kinds) and AI auto-funnels (Отклик AI analog).

CREATE TABLE IF NOT EXISTS public.broadcasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  kind text NOT NULL CHECK (kind IN (
    'dm_subscribers','chat_groups','inviting','neuro_commenting','reactions',
    'story_views','voice_listens','geo','audience_parse','chat_join',
    'test_send','own_stories','prepared_messages','private_groups',
    'direct_no_base','bot_repost','by_username'
  )),
  channel_id uuid REFERENCES public.telegram_channels(id) ON DELETE SET NULL,
  message_text text NOT NULL DEFAULT '' CHECK (char_length(message_text) <= 4096),
  media_urls text[] NOT NULL DEFAULT '{}',
  inline_buttons jsonb NOT NULL DEFAULT '[]'::jsonb,
  delay_seconds integer NOT NULL DEFAULT 0 CHECK (delay_seconds BETWEEN 0 AND 86400),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','queued','running','paused','completed','cancelled','failed')),
  total_recipients integer NOT NULL DEFAULT 0,
  sent_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  scheduled_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS broadcasts_org_created_idx ON public.broadcasts (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS broadcasts_org_status_idx ON public.broadcasts (organization_id, status);

CREATE TABLE IF NOT EXISTS public.broadcast_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broadcast_id uuid NOT NULL REFERENCES public.broadcasts(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','paused','completed','cancelled','failed')),
  started_at timestamptz,
  finished_at timestamptz,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS broadcast_runs_broadcast_idx ON public.broadcast_runs (broadcast_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.broadcast_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broadcast_id uuid NOT NULL REFERENCES public.broadcasts(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  recipient_key text NOT NULL,
  recipient_type text NOT NULL DEFAULT 'telegram_user' CHECK (recipient_type IN ('telegram_user','chat','username')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','skipped')),
  error text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (broadcast_id, recipient_key)
);
CREATE INDEX IF NOT EXISTS broadcast_recipients_broadcast_status_idx ON public.broadcast_recipients (broadcast_id, status);

CREATE TABLE IF NOT EXISTS public.funnels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  slug text NOT NULL CHECK (char_length(slug) BETWEEN 1 AND 64),
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused','archived')),
  capture_form jsonb NOT NULL DEFAULT '{}'::jsonb,
  landing_html text NOT NULL DEFAULT '',
  ai_prompt text NOT NULL DEFAULT '',
  voice_enabled boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, slug)
);
CREATE INDEX IF NOT EXISTS funnels_org_created_idx ON public.funnels (organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.funnel_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  funnel_id uuid NOT NULL REFERENCES public.funnels(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0),
  title text NOT NULL DEFAULT '' CHECK (char_length(title) <= 200),
  message_text text NOT NULL DEFAULT '' CHECK (char_length(message_text) <= 4096),
  media_urls text[] NOT NULL DEFAULT '{}',
  inline_buttons jsonb NOT NULL DEFAULT '[]'::jsonb,
  delay_seconds integer NOT NULL DEFAULT 0 CHECK (delay_seconds BETWEEN 0 AND 86400),
  loop_to_step integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (funnel_id, position)
);
CREATE INDEX IF NOT EXISTS funnel_steps_funnel_pos_idx ON public.funnel_steps (funnel_id, position);

CREATE TABLE IF NOT EXISTS public.funnel_subscribers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  funnel_id uuid NOT NULL REFERENCES public.funnels(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  telegram_user_id bigint NOT NULL,
  chat_id bigint NOT NULL,
  username text,
  first_name text,
  current_step integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','stopped','blocked')),
  consent_at timestamptz,
  last_sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (funnel_id, chat_id)
);
CREATE INDEX IF NOT EXISTS funnel_subscribers_funnel_status_idx ON public.funnel_subscribers (funnel_id, status);

CREATE TABLE IF NOT EXISTS public.funnel_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  funnel_id uuid NOT NULL REFERENCES public.funnels(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  subscriber_id uuid REFERENCES public.funnel_subscribers(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('join','step_sent','button_click','broadcast','completed','stopped','error')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS funnel_events_funnel_created_idx ON public.funnel_events (funnel_id, created_at DESC);

ALTER TABLE public.broadcasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.broadcasts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.broadcast_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.broadcast_runs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.broadcast_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.broadcast_recipients FORCE ROW LEVEL SECURITY;
ALTER TABLE public.funnels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.funnels FORCE ROW LEVEL SECURITY;
ALTER TABLE public.funnel_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.funnel_steps FORCE ROW LEVEL SECURITY;
ALTER TABLE public.funnel_subscribers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.funnel_subscribers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.funnel_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.funnel_events FORCE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY['broadcasts','broadcast_runs','broadcast_recipients','funnels','funnel_steps','funnel_subscribers','funnel_events']) LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_tenant_isolation ON public.%I', t, t);
    EXECUTE format('CREATE POLICY %I_tenant_isolation ON public.%I FOR ALL TO authenticated USING (organization_id IN (SELECT m.organization_id FROM public.memberships m WHERE m.user_id = auth.uid())) WITH CHECK (organization_id IN (SELECT m.organization_id FROM public.memberships m WHERE m.user_id = auth.uid()))', t, t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.broadcasts, public.broadcast_runs, public.broadcast_recipients, public.funnels, public.funnel_steps, public.funnel_subscribers, public.funnel_events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE, REFERENCES, TRIGGER, TRUNCATE ON public.broadcasts, public.broadcast_runs, public.broadcast_recipients, public.funnels, public.funnel_steps, public.funnel_subscribers, public.funnel_events TO service_role;

COMMENT ON TABLE public.broadcasts IS 'Broadcasts of 17 kinds (3seller parity).';
COMMENT ON TABLE public.funnels IS 'AI auto-funnels (Отклик AI analog): steps, capture form, AI landing.';
