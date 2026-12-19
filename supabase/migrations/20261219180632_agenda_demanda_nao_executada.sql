alter table public.agenda_demandas
  add column justificativa_nao_executada text,
  add constraint agenda_justificativa_nao_executada_valida check (
    justificativa_nao_executada is null
    or (concluida is false and length(justificativa_nao_executada) <= 1000
      and justificativa_nao_executada ~ '[^[:space:]]')
  );