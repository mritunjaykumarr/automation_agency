-- Shared trigger function. Defined here because this migration runs first.
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Create leads table to store scraped business leads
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
    -- Prevent duplicate emails for a single user
    UNIQUE (user_id, email)
);

-- Enable RLS
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;

-- Clean up existing policies if they exist to prevent duplication errors
DROP POLICY IF EXISTS "Users can insert their own leads" ON public.leads;
DROP POLICY IF EXISTS "Users can select their own leads" ON public.leads;
DROP POLICY IF EXISTS "Users can update their own leads" ON public.leads;
DROP POLICY IF EXISTS "Users can delete their own leads" ON public.leads;

-- RLS Policies
CREATE POLICY "Users can insert their own leads"
    ON public.leads
    FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can select their own leads"
    ON public.leads
    FOR SELECT
    USING (auth.uid() = user_id);

CREATE POLICY "Users can update their own leads"
    ON public.leads
    FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own leads"
    ON public.leads
    FOR DELETE
    USING (auth.uid() = user_id);

-- Trigger to update updated_at timestamp
DROP TRIGGER IF EXISTS update_leads_updated_at ON public.leads;
CREATE TRIGGER update_leads_updated_at
    BEFORE UPDATE ON public.leads
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();
