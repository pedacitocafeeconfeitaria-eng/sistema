-- 026 · Relatórios
-- Relatórios gerados fora do sistema (ex.: benchmarking de mercado semanal feito pelos agentes do Claude).
-- Ficam só para quem tem o módulo "relatorios" (o administrador sempre vê).

create table if not exists relatorios (
  id          bigint generated always as identity primary key,
  tipo        text not null default 'Benchmarking de mercado',
  titulo      text not null,
  data_ref    date not null default current_date,
  resumo      text,
  conteudo    text not null,          -- markdown
  link_doc    text,                   -- versão completa/editável (Claude Docs)
  autor       text not null default 'Claude',
  criado_em   timestamptz not null default now()
);

create index if not exists relatorios_data_idx on relatorios (data_ref desc);

alter table relatorios enable row level security;
drop policy if exists ler on relatorios;
drop policy if exists gravar on relatorios;
create policy ler on relatorios for select to authenticated using (posso('relatorios'));
create policy gravar on relatorios for all to authenticated using (posso('relatorios', true)) with check (posso('relatorios', true));

revoke all on relatorios from anon;
grant select, insert, update, delete on relatorios to authenticated;
