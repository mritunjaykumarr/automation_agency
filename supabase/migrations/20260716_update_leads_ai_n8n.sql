-- Add AI generation and n8n delivery columns to leads table
ALTER TABLE public.leads 
  ADD COLUMN IF NOT EXISTS generated_subject TEXT,
  ADD COLUMN IF NOT EXISTS generated_body TEXT,
  ADD COLUMN IF NOT EXISTS email_status TEXT DEFAULT 'Pending',
  ADD COLUMN IF NOT EXISTS n8n_delivery_id TEXT;
