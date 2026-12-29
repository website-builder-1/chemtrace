CREATE SEQUENCE public.invoice_number_seq;

CREATE TABLE public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number text NOT NULL UNIQUE,
  user_id uuid NOT NULL,
  request_key text NOT NULL,
  content_hash text NOT NULL,
  molecule_name text NOT NULL,
  route_name text NOT NULL,
  location text NOT NULL,
  batch_size_mg integer NOT NULL,
  currency text NOT NULL,
  lines jsonb NOT NULL,
  totals jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, request_key, content_hash)
);
CREATE INDEX invoices_user_request_idx ON public.invoices (user_id, request_key, created_at DESC);

GRANT SELECT, INSERT ON public.invoices TO authenticated;
GRANT ALL ON public.invoices TO service_role;

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own invoices, admins read all" ON public.invoices
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));

CREATE POLICY "Users save own invoices" ON public.invoices
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

-- The invoice number and save time are always issued by the database, never chosen by the browser.
CREATE FUNCTION public.assign_invoice_number() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.invoice_number := 'CT-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.invoice_number_seq')::text, 6, '0');
  NEW.created_at := now();
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.assign_invoice_number() FROM public, anon, authenticated;

CREATE TRIGGER invoices_assign_number BEFORE INSERT ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.assign_invoice_number();