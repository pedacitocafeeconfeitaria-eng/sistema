-- =====================================================================
-- Frete e taxa de emissão de boleto das compras.
-- notas_fiscais.frete e outras_despesas já vêm do XML (vFrete, vOutro).
-- Aqui entram: taxa de boleto na nota, frete/taxa previstos no pedido
-- e a taxa padrão de boleto de cada fornecedor (sugerida nas notas novas).
-- =====================================================================
alter table notas_fiscais add column if not exists taxa_boleto numeric(14,2) not null default 0;
alter table pedidos_compra add column if not exists frete numeric(14,2) not null default 0;
alter table pedidos_compra add column if not exists taxa_boleto numeric(14,2) not null default 0;
alter table fornecedores add column if not exists taxa_boleto numeric(14,2) default 0;

-- Nota nova: herda frete/taxa do pedido de origem; sem pedido, usa a taxa padrão do fornecedor.
create or replace function _nota_custos_padrao() returns trigger
language plpgsql security definer set search_path = public as $$
declare ped pedidos_compra; v_taxa numeric;
begin
  if new.pedido_id is not null then
    select * into ped from pedidos_compra where id = new.pedido_id;
    if coalesce(new.frete, 0) = 0 then new.frete := coalesce(ped.frete, 0); end if;
    if coalesce(new.taxa_boleto, 0) = 0 then new.taxa_boleto := coalesce(ped.taxa_boleto, 0); end if;
  end if;
  if coalesce(new.taxa_boleto, 0) = 0 and new.fornecedor_id is not null and coalesce(new.tipo_doc, '') <> 'RECIBO' then
    select taxa_boleto into v_taxa from fornecedores where id = new.fornecedor_id;
    new.taxa_boleto := coalesce(v_taxa, 0);
  end if;
  return new;
end $$;
drop trigger if exists nota_custos_padrao on notas_fiscais;
create trigger nota_custos_padrao before insert on notas_fiscais for each row execute function _nota_custos_padrao();

-- Corrigir frete, taxa de boleto e outras despesas de uma nota.
create or replace function ajustar_custos_nota(p_nota bigint, p_frete numeric, p_taxa numeric, p_outras numeric)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not posso('notas', true) and not posso('compras', true) then raise exception 'Sem permissão para notas'; end if;
  if coalesce(p_frete, 0) < 0 or coalesce(p_taxa, 0) < 0 or coalesce(p_outras, 0) < 0 then raise exception 'Valores não podem ser negativos.'; end if;
  update notas_fiscais set frete = coalesce(p_frete, 0), taxa_boleto = coalesce(p_taxa, 0), outras_despesas = coalesce(p_outras, 0)
   where id = p_nota;
  if not found then raise exception 'Nota não encontrada.'; end if;
end $$;
revoke all on function ajustar_custos_nota(bigint, numeric, numeric, numeric) from public, anon;
grant execute on function ajustar_custos_nota(bigint, numeric, numeric, numeric) to authenticated;
