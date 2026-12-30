-- =====================================================================
-- AI Automation Agency: complete database setup.
--
-- Paste this whole file into Supabase > SQL Editor > Run.
-- It is safe to run more than once, on a new project or an existing one:
-- it only adds what is missing and never deletes leads.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------- Google connection ----------------------------------------
CREATE TABLE IF NOT EXISTS public.user_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE UNIQUE,
    google_access_token TEXT NOT NULL,
    google_refresh_token TEXT,
    google_token_expiry TIMESTAMPTZ,
    google_scopes TEXT[],
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ---------- Leads -----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    business_name TEXT,
    website TEXT,
    email TEXT,
    contact_page TEXT,
    company_name TEXT,
    search_keyword TEXT,
    country TEXT,
    google_query TEXT,
    google_page_number INTEGER,
    domain TEXT,
    date_collected TIMESTAMPTZ DEFAULT NOW(),
    timestamp TIMESTAMPTZ DEFAULT NOW(),
    status TEXT DEFAULT 'Collected',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (user_id, email)
);

ALTER TABLE public.leads
    ADD COLUMN IF NOT EXISTS contact_phone TEXT,
    ADD COLUMN IF NOT EXISTS address TEXT,
    ADD COLUMN IF NOT EXISTS lead_status TEXT,
    ADD COLUMN IF NOT EXISTS email_source TEXT,
    ADD COLUMN IF NOT EXISTS email_source_url TEXT,
    ADD COLUMN IF NOT EXISTS campaign_id TEXT,
    ADD COLUMN IF NOT EXISTS spreadsheet_id TEXT,
    ADD COLUMN IF NOT EXISTS sheet_row_index INTEGER,
    ADD COLUMN IF NOT EXISTS generated_subject TEXT,
    ADD COLUMN IF NOT EXISTS generated_body TEXT,
    ADD COLUMN IF NOT EXISTS n8n_delivery_id TEXT,
    ADD COLUMN IF NOT EXISTS scraping_status TEXT DEFAULT 'Pending',
    ADD COLUMN IF NOT EXISTS email_status TEXT DEFAULT 'Pending',
    ADD COLUMN IF NOT EXISTS email_generation_status TEXT DEFAULT 'Pending',
    ADD COLUMN IF NOT EXISTS campaign_status TEXT DEFAULT 'Pending',
    ADD COLUMN IF NOT EXISTS reply_status TEXT DEFAULT 'Pending',
    ADD COLUMN IF NOT EXISTS followup_status TEXT DEFAULT 'Pending',
    ADD COLUMN IF NOT EXISTS sent_time TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS delivered_time TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS first_open_time TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_open_time TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS click_time TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS reply_time TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS meeting_time TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_updated TIMESTAMPTZ DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS open_count INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS click_count INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS follow_up_count INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS delivery_status TEXT DEFAULT 'Pending',
    ADD COLUMN IF NOT EXISTS open_status TEXT DEFAULT 'Unopened',
    ADD COLUMN IF NOT EXISTS click_status TEXT DEFAULT 'Not Clicked',
    ADD COLUMN IF NOT EXISTS ai_analysis_status TEXT DEFAULT 'Pending',
    ADD COLUMN IF NOT EXISTS ai_reply_status TEXT DEFAULT 'Pending',
    ADD COLUMN IF NOT EXISTS conversation_status TEXT DEFAULT 'Pending',
    ADD COLUMN IF NOT EXISTS meeting_status TEXT DEFAULT 'No Meeting',
    ADD COLUMN IF NOT EXISTS error_message TEXT;

CREATE INDEX IF NOT EXISTS leads_user_created_idx ON public.leads (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS leads_user_domain_idx ON public.leads (user_id, domain);

-- ---------- Every email address seen while crawling ------------------
CREATE TABLE IF NOT EXISTS public.raw_email_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    campaign_id TEXT NOT NULL,
    email TEXT,
    validation_status TEXT NOT NULL DEFAULT 'without_email',
    validation_reason TEXT,
    is_duplicate BOOLEAN NOT NULL DEFAULT FALSE,
    source_website TEXT NOT NULL,
    source_page TEXT,
    business_name TEXT,
    discovered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS raw_email_records_campaign_idx
    ON public.raw_email_records (user_id, campaign_id, discovered_at DESC);

-- ---------- Campaigns -------------------------------------------------
CREATE TABLE IF NOT EXISTS public.campaigns (
    id TEXT PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    name TEXT NOT NULL,
    country TEXT,
    keywords TEXT,
    spreadsheet_id TEXT,
    sheet_id TEXT,
    status TEXT DEFAULT 'Running',
    automation_mode TEXT DEFAULT 'Manual',
    scraping_status TEXT DEFAULT 'Running',
    ai_status TEXT DEFAULT 'Pending',
    email_generation_status TEXT DEFAULT 'Pending',
    email_campaign_status TEXT DEFAULT 'Pending',
    reply_status TEXT DEFAULT 'Pending',
    followup_status TEXT DEFAULT 'Pending',
    meeting_status TEXT DEFAULT 'Pending',
    total_leads INTEGER DEFAULT 0,
    valid_emails INTEGER DEFAULT 0,
    invalid_emails INTEGER DEFAULT 0,
    duplicate_emails INTEGER DEFAULT 0,
    ai_pending INTEGER DEFAULT 0,
    ai_completed INTEGER DEFAULT 0,
    emails_generated INTEGER DEFAULT 0,
    emails_sent INTEGER DEFAULT 0,
    replies_received INTEGER DEFAULT 0,
    meetings_scheduled INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ---------- Settings that must survive a server restart --------------
-- (automatic/manual mode, daily send limit, emails sent in the last 24h)
CREATE TABLE IF NOT EXISTS public.user_settings (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ---------- Sender identity used in emails (optional) ----------------
CREATE TABLE IF NOT EXISTS public.user_profiles (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name TEXT,
    title TEXT,
    agency_name TEXT,
    portfolio_url TEXT,
    calendly_url TEXT,
    email TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.user_profiles
    ADD COLUMN IF NOT EXISTS phone TEXT,
    ADD COLUMN IF NOT EXISTS postal_address TEXT;

-- ---------- Who may sign in ------------------------------------------
-- Owners (OWNER_EMAILS on the server, default info@thedevscales.online)
-- add and remove people from Settings. Everyone else is refused.
CREATE TABLE IF NOT EXISTS public.allowed_users (
    email TEXT PRIMARY KEY CHECK (email = lower(email)),
    note TEXT,
    added_by TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ---------- Email warm-up --------------------------------------------
-- One row per warm-up email sent between members, with where it landed.
CREATE TABLE IF NOT EXISTS public.warmup_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sender_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    recipient_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    from_email TEXT NOT NULL,
    to_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    rfc_message_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'sent',
    rescued BOOLEAN NOT NULL DEFAULT FALSE,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    checked_at TIMESTAMPTZ,
    recipient_thread_id TEXT,
    reply_due_at TIMESTAMPTZ,
    replied_at TIMESTAMPTZ,
    reply_rfc_id TEXT,
    reply_status TEXT
);
CREATE INDEX IF NOT EXISTS warmup_messages_sender_idx ON public.warmup_messages (sender_user_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS warmup_messages_recipient_idx ON public.warmup_messages (recipient_user_id, status);

-- ---------- Emails sent per From address ------------------------------
-- '' in from_email is the account's main Gmail address.
CREATE TABLE IF NOT EXISTS public.sender_usage (
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    from_email TEXT NOT NULL DEFAULT '',
    sent_count INTEGER NOT NULL DEFAULT 0,
    last_sent_at TIMESTAMPTZ,
    PRIMARY KEY (user_id, from_email)
);

CREATE OR REPLACE FUNCTION public.bump_sender_usage(p_user UUID, p_email TEXT)
RETURNS VOID LANGUAGE sql AS $$
    INSERT INTO public.sender_usage (user_id, from_email, sent_count, last_sent_at)
    VALUES (p_user, lower(coalesce(p_email, '')), 1, NOW())
    ON CONFLICT (user_id, from_email)
    DO UPDATE SET sent_count = public.sender_usage.sent_count + 1, last_sent_at = NOW();
$$;
REVOKE ALL ON FUNCTION public.bump_sender_usage(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bump_sender_usage(UUID, TEXT) TO service_role;

-- ---------- Row level security and triggers --------------------------
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['user_tokens','leads','raw_email_records','campaigns','user_settings','user_profiles','allowed_users','warmup_messages','sender_usage'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    END LOOP;

    -- Users may read their own rows. All writes go through the backend, which
    -- uses the service role. user_tokens is deliberately not readable here.
    FOREACH t IN ARRAY ARRAY['leads','raw_email_records','campaigns','user_settings','user_profiles'] LOOP
        EXECUTE format('DROP POLICY IF EXISTS "Owner can read" ON public.%I', t);
        EXECUTE format('CREATE POLICY "Owner can read" ON public.%I FOR SELECT USING (auth.uid() = user_id)', t);
    END LOOP;

    FOREACH t IN ARRAY ARRAY['user_tokens','leads','campaigns','user_settings','user_profiles'] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS set_updated_at ON public.%I', t);
        EXECUTE format('CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()', t);
    END LOOP;
END $$;

-- Tell the Supabase API about the new columns straight away.
NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- Phone notifications (Web Push)
-- One row per phone or browser that turned notifications on.
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON public.push_subscriptions (user_id);
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_subscriptions FROM anon, authenticated;

-- Server-only values the app makes itself (the push keys). Only the service role can read them.
CREATE TABLE IF NOT EXISTS public.app_secrets (
    name TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.app_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_secrets FROM anon, authenticated;

-- Replies from leads: the AI-written answer waits here for review, then goes out
-- in the lead's working hours. Only the server (service role) reads or writes it.
CREATE TABLE IF NOT EXISTS public.reply_drafts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    campaign_id TEXT NOT NULL,
    row_index INTEGER,
    lead_id TEXT,
    lead_email TEXT NOT NULL,
    business_name TEXT,
    their_message TEXT,
    subject TEXT,
    thread_id TEXT,
    message_id TEXT,
    intent TEXT,
    draft TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'sending', 'sent', 'dismissed', 'failed')),
    zone TEXT,
    place TEXT,
    send_at TIMESTAMPTZ,
    sent_at TIMESTAMPTZ,
    error TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS reply_drafts_user_status ON public.reply_drafts (user_id, status);
CREATE INDEX IF NOT EXISTS reply_drafts_due ON public.reply_drafts (status, send_at);
ALTER TABLE public.reply_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reply_drafts FROM anon, authenticated;
