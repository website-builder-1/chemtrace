REVOKE ALL ON public.access_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.access_requests TO authenticated;
GRANT UPDATE (status, handled_at, handled_by) ON public.access_requests TO authenticated;