-- 1. mark_password_changed() let any signed-in user clear their own must_change_password flag without
--    changing the password. The app never calls it: the flag is cleared by the admin-users function
--    after a real password change.
REVOKE EXECUTE ON FUNCTION public.mark_password_changed() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_password_changed() TO service_role;

-- 2. A disabled account holds no role. Row-level security reads the role through has_role(), so a
--    disabled moderator or admin loses staff access at once instead of when their session expires.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
     AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user_id AND disabled)
$$;

-- 3. has_role() is only for signed-in sessions and server code. Every policy that calls it is
--    "to authenticated"; refuse to continue if one is not.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE roles && ARRAY['public', 'anon']::name[] AND concat(qual, ' ', with_check) ~ '(^|[^A-Za-z0-9_.]|public\.)has_role\(') THEN
    RAISE EXCEPTION 'a policy that calls has_role still applies to anon: add TO authenticated before this revoke';
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;