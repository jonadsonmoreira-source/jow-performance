create function jow_private.efficiency_ranking(p_month date)
returns table (colocacao bigint, nome text, unidade text, percentual numeric, foto text, propria boolean,
  contatos bigint, meta_contatos integer, videos bigint, meta_videos integer, destaque text)
language sql stable security definer set search_path = '' as $$
  with viewer as (
    select c.id from public.colaboradoras c where c.usuario = auth.uid()
  ), allowed as (
    select 1
    where auth.uid() is not null
      and (exists (select 1 from viewer) or auth.jwt()->'app_metadata'->>'jow_role' = 'admin')
      and p_month = date_trunc('month', p_month)::date
      and p_month <= date_trunc('month', now() at time zone 'America/Sao_Paulo')::date
  ), daily as (
    select d.colaboradora, sum(d.contatos) as contacts, sum(d.videos) as videos
    from public.diarios d, allowed
    where d.dia >= p_month
      and d.dia < p_month + interval '1 month'
      and d.dia <= (now() at time zone 'America/Sao_Paulo')::date
    group by d.colaboradora
  ), results as (
    select c.id, c.nome, u.nome as unidade,
      coalesce(f.contatos, d.contacts, 0) as contatos, u.meta_inicial as meta_contatos,
      coalesce(f.videos, d.videos, 0) as videos,
      2 * ((extract(isodow from p_month)::int - 1
        + extract(day from (p_month + interval '1 month' - interval '1 day'))::int + 6) / 7) as meta_videos
    from public.colaboradoras c
    join public.unidades u on u.id = c.unidade
    left join public.fechamentos f on f.colaboradora = c.id and f.mes = p_month
    left join daily d on d.colaboradora = c.id
    cross join allowed
    where c.usuario is not null and u.meta_inicial > 0
      and (coalesce(f.contatos, d.contacts, 0) > 0 or coalesce(f.videos, d.videos, 0) > 0)
  ), progress as (
    select r.*,
      least(1, r.contatos::numeric / r.meta_contatos) as contact_progress,
      least(1, r.videos::numeric / r.meta_videos) as video_progress
    from results r
  ), scores as (
    select p.*, round(50 * (p.contact_progress + p.video_progress), 1) as percentual,
      case when p.contact_progress > p.video_progress then 'contatos'
           when p.video_progress > p.contact_progress then 'videos'
           else 'equilibrio' end as destaque
    from progress p
  ), ranks as (
    select s.*, dense_rank() over (order by s.percentual desc) as colocacao,
      exists (select 1 from viewer v where v.id = s.id) as propria
    from scores s
  )
  select r.colocacao, r.nome, r.unidade, r.percentual, p.photo, r.propria,
    r.contatos, r.meta_contatos, r.videos, r.meta_videos, r.destaque
  from ranks r left join jow_private.profile_photos p on p.colaboradora = r.id
  where r.colocacao <= 3 or r.propria
  order by r.colocacao, r.nome, r.id
$$;

create function public.jow_efficiency_ranking(p_month date)
returns table (colocacao bigint, nome text, unidade text, percentual numeric, foto text, propria boolean,
  contatos bigint, meta_contatos integer, videos bigint, meta_videos integer, destaque text)
language sql stable security invoker set search_path = '' as $$
  select * from jow_private.efficiency_ranking(p_month)
$$;

revoke execute on function jow_private.efficiency_ranking(date), public.jow_efficiency_ranking(date) from public, anon;
grant execute on function jow_private.efficiency_ranking(date), public.jow_efficiency_ranking(date) to authenticated;
