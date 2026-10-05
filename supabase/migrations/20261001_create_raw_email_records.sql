-- Preserve every extracted email candidate independently from the chosen outreach lead.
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

ALTER TABLE public.raw_email_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can select their raw email records" ON public.raw_email_records;
CREATE POLICY "Users can select their raw email records"
    ON public.raw_email_records FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert their raw email records" ON public.raw_email_records;
CREATE POLICY "Users can insert their raw email records"
    ON public.raw_email_records FOR INSERT WITH CHECK (auth.uid() = user_id);
