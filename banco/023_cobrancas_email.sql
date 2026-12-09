-- 023 · Boletos e cobranças sem NF-e vindos do e-mail (robô "Notas do e-mail" no GitHub Actions)
--
-- registrar_cobranca(p) lança UMA cobrança como conta a pagar PENDENTE, com as mesmas regras da
-- Parte A3 da tarefa "Notas do e-mail e fotos para o sistema":
--   * loja: a que a própria cobrança nomeia (p.loja_texto) ou, senão, pelo CNPJ do pagador no mapa cnpj_lojas,
--     ou pela loja fixa do credor (config credor_lojas, pelo termo);
--     sem como saber, não lança e devolve {loja_desconhecida: true};
--   * não duplica: recusa se o código do documento ou (e-mail + valor) já estiverem na observação de algum
--     lançamento, ou se já existir despesa da mesma loja com o mesmo valor e vencimento até 10 dias de diferença;
--   * categoria, subcategoria, forma e descrição copiadas do último lançamento do mesmo credor
--     (pelo CNPJ do fornecedor ou pelo começo da descrição); sem histórico: CUSTO OPERACIONAL / Boleto;
--   * nunca lança como PAGO. Com p.teste = true só devolve o que faria, sem gravar.
--
-- p = {email_id, codigo?, credor, termo?, cnpj_credor?, loja_texto?, cnpjs?: [..], valor, vencimento (AAAA-MM-DD),
--      referencia?, descricao_padrao?, fixo?: {descricao, categoria, subcategoria, forma}, obs_extra?, aguardar_nota?, teste?}
-- Quem pode: administrador, quem edita o Financeiro ou quem edita Notas fiscais (o usuário robô).

insert into config (chave, valor) values ('credor_lojas', '{"ACIBR": "SOUZA_CRUZ", "PORTOSEG": "VILLA"}'::jsonb)
on conflict (chave) do update set valor = config.valor || excluded.valor;

create or replace function registrar_cobranca(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_valor numeric := round((p->>'valor')::numeric, 2);
  v_venc date := (p->>'vencimento')::date;
  v_email text := nullif(trim(p->>'email_id'), '');
  v_cod text := nullif(regexp_replace(coalesce(p->>'codigo', ''), '\s', '', 'g'), '');
  v_loja text; v_cnpj text; v_forn bigint; v_termo text; ant record; v_id bigint;
  v_desc text; v_cat text; v_sub text; v_forma text; v_obs text; v_dup jsonb; mapa jsonb;
begin
  if not (eu_admin() or posso('financeiro', true) or posso('notas', true)) then
    raise exception 'Sem permissão para lançar contas a pagar';
  end if;
  if v_valor is null or v_valor <= 0 or v_venc is null then raise exception 'Cobrança sem valor ou vencimento'; end if;
  if v_email is null then raise exception 'Informe o e-mail de origem'; end if;
  select null::text as descricao, null::text as categoria, null::text as subcategoria, null::text as forma_pagamento, null::text as origem into ant;

  -- loja: o que a cobrança diz > CNPJ do pagador
  v_loja := case upper(coalesce(p->>'loja_texto', ''))
              when 'VILLA' then 'VILLA' when 'SOUZA_CRUZ' then 'SOUZA_CRUZ' else null end;
  if v_loja is null then
    select valor into mapa from config where chave = 'cnpj_lojas';
    select mapa->>regexp_replace(c, '\D', '', 'g') into v_loja
      from jsonb_array_elements_text(coalesce(p->'cnpjs', '[]')) c
     where mapa ? regexp_replace(c, '\D', '', 'g') limit 1;
  end if;
  -- credor que nunca diz a unidade: loja fixa combinada com o Leonardo (config credor_lojas, ex.: ACIBR → Souza Cruz)
  if v_loja is null and nullif(trim(p->>'termo'), '') is not null then
    select valor->>upper(trim(p->>'termo')) into v_loja from config where chave = 'credor_lojas';
  end if;
  if v_loja is null then return jsonb_build_object('ok', false, 'loja_desconhecida', true); end if;

  -- já está no sistema?
  select jsonb_agg(jsonb_build_object('id', id, 'descricao', descricao, 'vencimento', vencimento, 'status', status)) into v_dup
    from (select id, descricao, vencimento, status from lancamentos
           where (v_cod is not null and observacao ilike '%' || v_cod || '%')
              or (observacao ilike '%' || v_email || '%' and abs(valor - v_valor) < 0.01)
              or (loja = v_loja and tipo = 'DESPESA' and abs(valor - v_valor) < 0.01 and abs(vencimento - v_venc) <= 10)
           order by id limit 3) x;
  if v_dup is not null then return jsonb_build_object('ok', false, 'ja_estava', true, 'loja', v_loja, 'existentes', v_dup); end if;

  -- categoria do último lançamento do mesmo credor
  v_cnpj := regexp_replace(coalesce(p->>'cnpj_credor', ''), '\D', '', 'g');
  if v_cnpj <> '' then
    select id into v_forn from fornecedores where regexp_replace(coalesce(cnpj, ''), '\D', '', 'g') = v_cnpj limit 1;
  end if;
  if v_forn is not null then
    select descricao, categoria, subcategoria, forma_pagamento, origem into ant from lancamentos
     where fornecedor_id = v_forn and tipo = 'DESPESA' order by vencimento desc, id desc limit 1;
  end if;
  v_termo := upper(nullif(trim(p->>'termo'), ''));
  if ant.categoria is null and v_termo is not null and length(v_termo) >= 4 then
    select descricao, categoria, subcategoria, forma_pagamento, origem into ant from lancamentos
     where tipo = 'DESPESA' and upper(descricao) like v_termo || '%' order by vencimento desc, id desc limit 1;
  end if;

  -- Boleto de fornecedor que costuma mandar NF-e: nas primeiras 48 h espera a nota chegar (a conta sai dela),
  -- para não lançar duas vezes. Depois disso, entra pelo boleto mesmo.
  if coalesce((p->>'aguardar_nota')::boolean, false) and ant.origem = 'nota' then
    return jsonb_build_object('ok', false, 'aguardando_nota', true, 'loja', v_loja);
  end if;

  if p ? 'fixo' then
    v_desc := p#>>'{fixo,descricao}'; v_cat := p#>>'{fixo,categoria}'; v_sub := p#>>'{fixo,subcategoria}'; v_forma := p#>>'{fixo,forma}';
  elsif ant.categoria is not null then
    -- descrição de parcela de nota ("X NF 123 (1/3)") não serve: usa o nome do credor
    v_desc := case when ant.origem = 'nota' or ant.descricao ~ ' NF \d' then coalesce(p->>'descricao_padrao', upper(p->>'credor')) else ant.descricao end;
    v_cat := ant.categoria; v_sub := ant.subcategoria; v_forma := coalesce(ant.forma_pagamento, 'Boleto');
  else
    v_desc := coalesce(p->>'descricao_padrao', upper(p->>'credor')); v_cat := 'CUSTO OPERACIONAL'; v_sub := null; v_forma := 'Boleto';
  end if;
  v_desc := left(coalesce(nullif(trim(v_desc), ''), 'COBRANÇA POR E-MAIL'), 120);

  v_obs := concat_ws(' · ', nullif(p->>'credor', ''),
                     case when nullif(p->>'referencia', '') is not null then 'ref. ' || (p->>'referencia') end,
                     case when v_cod is not null then 'doc ' || v_cod end,
                     nullif(p->>'obs_extra', ''),
                     'e-mail ' || v_email, 'lançado pelo robô');

  if coalesce((p->>'teste')::boolean, false) then
    return jsonb_build_object('ok', true, 'teste', true, 'loja', v_loja, 'descricao', v_desc, 'categoria', v_cat,
                              'subcategoria', v_sub, 'forma', v_forma, 'valor', v_valor, 'vencimento', v_venc, 'observacao', v_obs);
  end if;

  insert into lancamentos (loja, tipo, categoria, subcategoria, descricao, fornecedor_id, valor, competencia, vencimento,
                           status, forma_pagamento, parcela, origem, observacao)
  values (v_loja, 'DESPESA', v_cat, v_sub, v_desc, v_forn, v_valor, v_venc, v_venc, 'PENDENTE', v_forma, '1/1', 'sistema', v_obs)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'loja', v_loja, 'descricao', v_desc, 'categoria', v_cat,
                            'subcategoria', v_sub, 'forma', v_forma, 'valor', v_valor, 'vencimento', v_venc);
end $$;

revoke all on function registrar_cobranca(jsonb) from public, anon;
grant execute on function registrar_cobranca(jsonb) to authenticated;
