-- The IP address and browser of comments and reviews are kept only for a while
-- (GDPR art. 5.1.e, core 0.131): the core setting commentIpMonths (12 by
-- default, 0 keeps them) empties them on older comments.
CREATE OR REPLACE FUNCTION cleitext_forget_comment_ips() RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, public
  AS $$
DECLARE
  s record;
  months integer;
  total integer := 0;
  n integer;
BEGIN
  FOR s IN SELECT id FROM public.sites WHERE status <> 'archived' LOOP
    PERFORM set_config('app.site_id', s.id::text, true);
    SELECT CASE WHEN jsonb_typeof(value) = 'number' THEN value::text::integer END
      INTO months
      FROM public.settings
     WHERE site_id = s.id AND namespace = 'core' AND key = 'commentIpMonths';
    months := coalesce(months, 12);
    CONTINUE WHEN months <= 0;
    UPDATE public.comments SET ip = NULL, user_agent = NULL
     WHERE site_id = s.id AND (ip IS NOT NULL OR user_agent IS NOT NULL)
       AND created_at < now() - make_interval(months => months);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
  END LOOP;
  PERFORM set_config('app.site_id', '', true);
  RETURN total;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION cleitext_forget_comment_ips() FROM PUBLIC;
