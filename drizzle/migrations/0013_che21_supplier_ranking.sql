ALTER TABLE public.supplier_products ADD COLUMN lead_time_days integer;
ALTER TABLE public.supplier_products ADD CONSTRAINT supplier_products_lead_time_days_check CHECK (lead_time_days IS NULL OR lead_time_days >= 0);
COMMENT ON COLUMN public.supplier_products.lead_time_days IS 'Supplier lead time in days. NULL = unknown; never store 0 for unknown.';

ALTER TABLE public.profiles ADD COLUMN supplier_ranking text NOT NULL DEFAULT 'price';
ALTER TABLE public.profiles ADD CONSTRAINT profiles_supplier_ranking_check CHECK (supplier_ranking IN ('price', 'lead_time', 'region', 'purity'));
COMMENT ON COLUMN public.profiles.supplier_ranking IS 'The user''s default factor for ranking suppliers. Written only by the supplier-ranking function.';