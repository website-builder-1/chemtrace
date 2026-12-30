DROP POLICY IF EXISTS "Public read" ON public.benchmark_runs;
DROP POLICY IF EXISTS "Public read" ON public.benchmark_cases;

REVOKE ALL ON public.benchmark_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.benchmark_runs TO authenticated;
GRANT ALL ON public.benchmark_runs TO service_role;

CREATE POLICY "Admins read benchmark runs" ON public.benchmark_runs
  FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));

CREATE INDEX IF NOT EXISTS benchmark_runs_created_at_idx ON public.benchmark_runs (created_at DESC);

REVOKE ALL ON public.benchmark_cases FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE public.benchmark_cases IS 'DEPRECATED: the benchmark set is now versioned in code (supabase/functions/benchmark-run/dataset.ts). Kept for reference only.';