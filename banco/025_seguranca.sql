-- =====================================================================
-- 025 · Segurança: verificação em duas etapas (2FA) da gestão e
--       corte imediato do acesso de quem é desligado.
--
-- 2FA: quem ATIVOU a verificação em duas etapas só enxerga os dados depois de
-- digitar o código do aplicativo autenticador (sessão "aal2"). Assim, mesmo que
-- alguém descubra a senha, não entra. Quem ainda não ativou continua entrando
-- como antes, a menos que o administrador ligue "exigir_2fa" (aí todos da
-- gestão precisam ativar). ATENÇÃO: os robôs do GitHub entram com a conta
-- "Robô (importação automática)", que não tem como digitar código: não ligue
-- exigir_2fa enquanto os robôs usarem login com senha.
-- =====================================================================

insert into config (chave, valor) values ('exigir_2fa', 'false'::jsonb) on conflict (chave) do nothing;

-- A sessão atual cumpre a regra de 2FA?
create or replace function _mfa_ok() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select case
    when exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
      then coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    else not coalesce((select (valor #>> '{}')::boolean from public.config where chave = 'exigir_2fa'), false)
  end;
$$;

-- As duas funções que todas as regras de acesso (RLS) usam passam a exigir o 2FA
create or replace function eu_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select _mfa_ok() and exists (select 1 from perfis where user_id = auth.uid() and ativo and funcao_id = 'admin');
$$;

create or replace function posso(p_modulo text, p_editar boolean default false) returns boolean
language sql stable security definer set search_path = public as $$
  select eu_admin() or (_mfa_ok() and exists (
    select 1 from perfis pf
    join funcao_permissoes fp on fp.funcao_id = pf.funcao_id
    where pf.user_id = auth.uid() and pf.ativo
      and fp.modulo = p_modulo
      and (fp.ver or fp.editar)
      and (not p_editar or fp.editar)
  ));
$$;

-- O app pergunta a situação da conta para saber se pede o código ou o cadastro do 2FA
create or replace function minha_seguranca() returns jsonb
language sql stable security definer set search_path = public, auth as $$
  select jsonb_build_object(
    'exigir_2fa', coalesce((select (valor #>> '{}')::boolean from public.config where chave = 'exigir_2fa'), false),
    'tem_2fa', exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified'),
    'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'));
$$;

-- Só o administrador (já com 2FA ativo e validado) liga ou desliga a exigência para todos
create or replace function definir_exigir_2fa(p_valor boolean) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if not eu_admin() then raise exception 'Só o administrador pode mudar isto.' using errcode = '42501'; end if;
  if p_valor and not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified') then
    raise exception 'Ative a verificação em duas etapas na sua conta antes de exigir de todos.';
  end if;
  insert into config (chave, valor) values ('exigir_2fa', to_jsonb(p_valor))
    on conflict (chave) do update set valor = excluded.valor;
end $$;

revoke all on function _mfa_ok(), minha_seguranca(), definir_exigir_2fa(boolean) from public, anon;
grant execute on function _mfa_ok(), minha_seguranca(), definir_exigir_2fa(boolean) to authenticated;

-- Colaborador desligado (ativo = false): apaga o PIN e encerra as sessões dele na hora.
create or replace function _funcionario_desligado() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.ativo and not new.ativo then
    delete from sessoes_equipe where funcionario_id = new.id;
    delete from funcionario_pins where funcionario_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists funcionario_desligado on funcionarios;
create trigger funcionario_desligado after update of ativo on funcionarios
  for each row execute function _funcionario_desligado();

-- Usuário da gestão desativado: encerra as sessões de login dele (desconecta todos os aparelhos).
create or replace function _perfil_desativado() returns trigger
language plpgsql security definer set search_path = public, auth as $$
begin
  if old.ativo and not new.ativo then
    delete from auth.sessions where user_id = new.user_id;
  end if;
  return new;
end $$;
drop trigger if exists perfil_desativado on perfis;
create trigger perfil_desativado after update of ativo on perfis
  for each row execute function _perfil_desativado();

select 'ok' as resultado, _mfa_ok() as regra_2fa_funcionando;
