-- Store the phone number collected from the business's own website.
ALTER TABLE public.leads
ADD COLUMN IF NOT EXISTS contact_phone TEXT;
