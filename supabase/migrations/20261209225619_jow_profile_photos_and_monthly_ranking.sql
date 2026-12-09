create schema if not exists jow_private;
revoke all on schema jow_private from public;
grant usage on schema jow_private to authenticated;

create table jow_private.profile_photos (
  colaboradora uuid primary key references public.colaboradoras(id) on delete cascade,
  photo text not null check (
    length(photo) <= 150000
    and photo ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]*={0,2}$'
  )
);
alter table jow_private.profile_photos enable row level security;

create function jow_private.profile_photo(p_photo text, p_save boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  person_id uuid;
begin
  select c.id into strict person_id from public.colaboradoras c where c.usuario = auth.uid();
  if p_save then
    if p_photo is null then
      delete from jow_private.profile_photos where colaboradora = person_id;
    else
      insert into jow_private.profile_photos (colaboradora, photo)
      values (person_id, p_photo)
      on conflict (colaboradora) do update set photo = excluded.photo;
    end if;
  end if;
  return (select photo from jow_private.profile_photos where colaboradora = person_id);
end
$$;

create function jow_private.monthly_ranking(p_month date)
returns table (colocacao bigint, nome text, unidade text, percentual numeric, foto text, propria boolean)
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
    select d.colaboradora, sum(d.contatos) as contacts
    from public.diarios d, allowed
    where d.dia >= p_month
      and d.dia < p_month + interval '1 month'
      and d.dia <= (now() at time zone 'America/Sao_Paulo')::date
    group by d.colaboradora
  ), scores as (
    select c.id, c.nome, u.nome as unidade,
      round(coalesce(f.contatos, d.contacts)::numeric * 100 / nullif(u.meta_inicial, 0), 1) as percentual
    from public.colaboradoras c
    join public.unidades u on u.id = c.unidade
    left join public.fechamentos f on f.colaboradora = c.id and f.mes = p_month
    left join daily d on d.colaboradora = c.id
    cross join allowed
    where c.usuario is not null and u.meta_inicial > 0 and coalesce(f.contatos, d.contacts) > 0
  ), ranks as (
    select s.*, dense_rank() over (order by s.percentual desc) as colocacao,
      exists (select 1 from viewer v where v.id = s.id) as propria
    from scores s
  )
  select r.colocacao, r.nome, r.unidade, r.percentual, p.photo, r.propria
  from ranks r left join jow_private.profile_photos p on p.colaboradora = r.id
  where r.colocacao <= 3 or r.propria
  order by r.colocacao, r.nome, r.id
$$;

create function public.jow_profile_photo(p_photo text, p_save boolean)
returns text language sql security invoker set search_path = '' as $$
  select jow_private.profile_photo(p_photo, p_save)
$$;

create function public.jow_monthly_ranking(p_month date)
returns table (colocacao bigint, nome text, unidade text, percentual numeric, foto text, propria boolean)
language sql stable security invoker set search_path = '' as $$
  select * from jow_private.monthly_ranking(p_month)
$$;

revoke execute on function jow_private.profile_photo(text, boolean), jow_private.monthly_ranking(date),
  public.jow_profile_photo(text, boolean), public.jow_monthly_ranking(date) from public, anon;
grant execute on function jow_private.profile_photo(text, boolean), jow_private.monthly_ranking(date),
  public.jow_profile_photo(text, boolean), public.jow_monthly_ranking(date) to authenticated;
