-- Migration: Create campaigns table and update leads for stage-based execution

-- 1. Create campaigns table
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

-- Enable RLS for campaigns
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;

-- Policies for campaigns
CREATE POLICY "Users can insert their own campaigns"
    ON public.campaigns FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can select their own campaigns"
    ON public.campaigns FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can update their own campaigns"
    ON public.campaigns FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own campaigns"
    ON public.campaigns FOR DELETE USING (auth.uid() = user_id);

-- Trigger to update updated_at on campaigns
CREATE OR REPLACE FUNCTION update_campaigns_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_campaigns_updated_at ON public.campaigns;
CREATE TRIGGER update_campaigns_updated_at
    BEFORE UPDATE ON public.campaigns
    FOR EACH ROW
    EXECUTE FUNCTION update_campaigns_updated_at();

-- 2. Update leads table to add foreign key and new status fields
-- We already have campaign_id as TEXT from a previous migration
ALTER TABLE public.leads
ADD COLUMN IF NOT EXISTS scraping_status TEXT DEFAULT 'Pending',
ADD COLUMN IF NOT EXISTS email_status TEXT DEFAULT 'Pending',
ADD COLUMN IF NOT EXISTS email_generation_status TEXT DEFAULT 'Pending',
ADD COLUMN IF NOT EXISTS campaign_status TEXT DEFAULT 'Pending',
ADD COLUMN IF NOT EXISTS reply_status TEXT DEFAULT 'Pending',
ADD COLUMN IF NOT EXISTS followup_status TEXT DEFAULT 'Pending';

-- Reset any NULL statuses to Pending
UPDATE public.leads SET scraping_status = 'Pending' WHERE scraping_status IS NULL;
UPDATE public.leads SET email_status = 'Pending' WHERE email_status IS NULL;
UPDATE public.leads SET email_generation_status = 'Pending' WHERE email_generation_status IS NULL;
