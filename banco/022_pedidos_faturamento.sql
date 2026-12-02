-- =====================================================================
-- Ticket médio no Painel: a receita "FATURAMENTO" do dia passa a levar o
-- número de vendas do Raffinato (lancamentos.pedidos = vendas_dia.qtd_vendas).
-- Só preenche quando o dia ainda não tem pedidos informados, para não contar duas vezes.
-- =====================================================================
create or replace function _pedidos_do_dia(p_data date, p_loja text, p_qtd int) returns void
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  -- receita criada pela importação do Raffinato: sempre acompanha o Raffinato
  update lancamentos set pedidos = p_qtd
   where loja = p_loja and tipo = 'RECEITA' and categoria = 'FATURAMENTO' and vencimento = p_data and origem = 'raffinato';
  if found then return; end if;
  -- faturamento lançado de outro jeito (planilha, manual): só se o dia ainda está sem pedidos
  if coalesce((select sum(coalesce(pedidos, 0)) from lancamentos
                where loja = p_loja and tipo = 'RECEITA' and categoria = 'FATURAMENTO' and vencimento = p_data and status <> 'CANCELADO'), 0) = 0 then
    select id into v_id from lancamentos
     where loja = p_loja and tipo = 'RECEITA' and categoria = 'FATURAMENTO' and vencimento = p_data and status <> 'CANCELADO'
     order by valor desc, id limit 1;
    if v_id is not null then update lancamentos set pedidos = p_qtd where id = v_id; end if;
  end if;
end $$;

create or replace function _vendas_dia_pedidos() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform _pedidos_do_dia(new.data, new.loja, new.qtd_vendas);
  return new;
end $$;
drop trigger if exists vendas_dia_pedidos on vendas_dia;
create trigger vendas_dia_pedidos after insert or update on vendas_dia for each row execute function _vendas_dia_pedidos();

-- A receita é criada depois do vendas_dia dentro de importar_vendas_dia: o gatilho abaixo cobre esse caso.
create or replace function _lanc_faturamento_pedidos() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_qtd int;
begin
  if new.tipo = 'RECEITA' and new.categoria = 'FATURAMENTO' and new.origem = 'raffinato' and coalesce(new.pedidos, 0) = 0 then
    select qtd_vendas into v_qtd from vendas_dia where data = new.vencimento and loja = new.loja;
    if v_qtd is not null then new.pedidos := v_qtd; end if;
  end if;
  return new;
end $$;
drop trigger if exists lanc_faturamento_pedidos on lancamentos;
create trigger lanc_faturamento_pedidos before insert on lancamentos for each row execute function _lanc_faturamento_pedidos();

-- Preenche o que já foi importado
select _pedidos_do_dia(data, loja, qtd_vendas) from vendas_dia;
