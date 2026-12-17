-- 024 · Dados pessoais dos colaboradores (CPF, RG, PIS, endereço, filiação...) e mês de referência dos documentos
--
-- Ficam numa tabela separada de "funcionarios" de propósito: a lista de colaboradores é lida por
-- outras telas (tarefas, financeiro, configurações), mas CPF, documentos e endereço só podem ser
-- vistos e alterados por quem EDITA a Gestão de pessoas (módulo 'rh') ou pelo administrador.
-- Quem só tem "ver" no RH não enxerga estes dados. A IA do sistema não lê esta tabela.
-- Uma linha por colaborador (funcionario_id é a chave). Apagar o colaborador apaga os dados.

create table if not exists funcionarios_dados (
  funcionario_id     bigint primary key references funcionarios(id) on delete cascade,
  cpf                text,
  rg                 text,
  rg_orgao           text,      -- órgão emissor / UF, ex.: SSP/SC
  rg_emissao         date,
  pis                text,      -- PIS / NIS / NIT
  ctps_numero        text,
  ctps_serie         text,
  ctps_uf            text,
  titulo_eleitor     text,
  cnh                text,
  estado_civil       text,
  nacionalidade      text default 'Brasileira',
  naturalidade       text,      -- cidade/UF de nascimento
  escolaridade       text,
  nome_mae           text,
  nome_pai           text,
  cep                text,
  logradouro         text,
  numero             text,
  complemento        text,
  bairro             text,
  cidade             text,
  uf                 text,
  contato_emergencia text,      -- nome, parentesco e telefone
  atualizado_em      timestamptz not null default now(),
  atualizado_por     uuid default auth.uid()
);

alter table funcionarios_dados enable row level security;
drop policy if exists ler on funcionarios_dados;
drop policy if exists gravar on funcionarios_dados;
create policy ler on funcionarios_dados for select to authenticated using (posso('rh', true));
create policy gravar on funcionarios_dados for all to authenticated using (posso('rh', true)) with check (posso('rh', true));

create or replace function _funcionarios_dados_atualizado() returns trigger language plpgsql as $$
begin new.atualizado_em := now(); new.atualizado_por := auth.uid(); return new; end $$;
drop trigger if exists funcionarios_dados_atualizado on funcionarios_dados;
create trigger funcionarios_dados_atualizado before update on funcionarios_dados
  for each row execute function _funcionarios_dados_atualizado();

-- Documentos do colaborador: mês de referência (cartão ponto, holerite, férias), no formato AAAA-MM
alter table documentos_pessoas add column if not exists competencia text;
create index if not exists documentos_pessoas_func on documentos_pessoas (funcionario_id, tipo, competencia);

select 'ok' as resultado, (select count(*) from funcionarios where ativo) colaboradores_ativos;
