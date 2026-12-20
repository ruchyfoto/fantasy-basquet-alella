-- Owner-only reads used by the Fantasy market and card album.
-- No table, rule, permission on existing resources, or row changes.
BEGIN;

CREATE FUNCTION public.get_my_market_quota() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH mine AS (
    SELECT id FROM public.fantasy_teams WHERE owner_id = auth.uid() ORDER BY id LIMIT 1
  ), active_round AS (
    SELECT id, round_number FROM public.fantasy_rounds
    WHERE is_active ORDER BY round_number DESC LIMIT 1
  ), stats AS (
    SELECT r.id,
           (SELECT count(*) FROM public.fantasy_transfers t WHERE t.fantasy_team_id = m.id AND t.transfer_type = 'buy') AS lifetime,
           public.count_fantasy_round_buys(m.id, r.id) AS buys,
           r.round_number = 1 AND NOT EXISTS (
             SELECT FROM public.team_round_results res WHERE res.round_id = r.id
           ) AS preseason
    FROM mine m CROSS JOIN active_round r
  )
  SELECT jsonb_build_object('round_id', id,
                            'remaining', CASE WHEN preseason OR lifetime < 10 THEN NULL ELSE greatest(0, 2 - buys) END,
                            'mode', CASE WHEN preseason THEN 'preseason' WHEN lifetime < 10 THEN 'starter' ELSE 'regular' END)
  FROM stats
$$;
REVOKE ALL ON FUNCTION public.get_my_market_quota() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_market_quota() TO authenticated;

CREATE FUNCTION public.get_my_pack_progress() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN auth.uid() IS NOT NULL THEN jsonb_build_object(
    'date', (now() AT TIME ZONE 'Europe/Madrid')::date,
    'games', coalesce((SELECT to_jsonb(p.extra_games) FROM public.card_packs p
                      WHERE p.user_id = auth.uid() AND p.extra_day = (now() AT TIME ZONE 'Europe/Madrid')::date), '[]'::jsonb)
  ) END
$$;
REVOKE ALL ON FUNCTION public.get_my_pack_progress() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_pack_progress() TO authenticated;

COMMIT;
