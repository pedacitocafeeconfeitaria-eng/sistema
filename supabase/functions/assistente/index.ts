// Assistente IA da gestão (Gemini).
// - Só responde para quem está logado como administrador (eu_admin()).
// - Consulta o banco com o login de quem pergunta (as regras de acesso valem).
// - Só LÊ dados. Não altera nada.
// - Não tem nenhuma ferramenta de colaboradores/RH. Folha e pró-labore entram só como totais.
// Segredos (Edge Functions > Secrets): GEMINI_API_KEY (obrigatório), GEMINI_MODEL (opcional).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const API = 'https://generativelanguage.googleapis.com/v1beta';
let modeloEscolhido: string | null = null;

// ---------- utilitários ----------
type SB = ReturnType<typeof createClient>;
const LOJAS: Record<string, string> = { VILLA: 'Villa Schlosser', SOUZA_CRUZ: 'Souza Cruz' };
const lojaDB = (l?: string) => (!l ? null : /souza/i.test(l) ? 'SOUZA_CRUZ' : /villa|gourmet/i.test(l) ? 'VILLA' : null);
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const norm = (s: string) => (s || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const hoje = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const diasAtras = (n: number) => new Date(Date.now() - 3 * 3600e3 - n * 86400e3).toISOString().slice(0, 10);
const periodo = (a: any) => ({ de: a.de || diasAtras(30), ate: a.ate || hoje() });

async function tudo(q: () => any, max = 20000) {
  const out: any[] = [];
  for (let de = 0; de < max; de += 1000) {
    const { data, error } = await q().range(de, de + 999);
    if (error) throw new Error(error.message);
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}
function agrupar<T>(arr: T[], chave: (x: T) => string, acc: (g: any, x: T) => void) {
  const m = new Map<string, any>();
  for (const x of arr) { const k = chave(x); if (!m.has(k)) m.set(k, { chave: k }); acc(m.get(k), x); }
  return [...m.values()];
}
// Grupo do DRE (mesmo critério da tela DRE)
function grupoPadrao(tipo: string, cat: string) {
  const c = norm(cat);
  if (tipo === 'RECEITA') return 'RECEITA';
  if (c.startsWith('IMPOSTO')) return 'DEDUCOES';
  if (['FORNECEDOR', 'INSUMO', 'MATERIA PRIMA', 'MATERIA-PRIMA'].includes(c)) return 'CMV';
  if (c.startsWith('FUNCION') || c.startsWith('FOLHA')) return 'PESSOAL';
  if (/^PRO.?LABORE/.test(c)) return 'PROLABORE';
  if (/^EMPR.STIMO|^DESPESA BANC|^JUROS/.test(c)) return 'FINANCEIRO';
  if (/^AQUISI|^INVESTIMENTO/.test(c)) return 'INVESTIMENTOS';
  return 'OPERACIONAL';
}
async function mapaGrupos(sb: SB) {
  const { data } = await sb.from('categorias_financeiras').select('tipo,nome,grupo_dre');
  const m = new Map((data || []).map((x: any) => [`${x.tipo}|${norm(x.nome)}`, x.grupo_dre]));
  return (tipo: string, cat: string) => m.get(`${tipo}|${norm(cat)}`) || grupoPadrao(tipo, cat);
}
const SENSIVEL = new Set(['PESSOAL', 'PROLABORE']);

// ---------- ferramentas (só leitura) ----------
const F = {
  async vendas(sb: SB, a: any) {
    const { de, ate } = periodo(a); const loja = lojaDB(a.loja);
    const rows = await tudo(() => { let q = sb.from('vendas_dia').select('data,loja,total,bruto,desconto,qtd_vendas,ticket_medio,origens,pagamentos').gte('data', de).lte('data', ate).order('data'); if (loja) q = q.eq('loja', loja); return q; });
    const porLoja = agrupar(rows, (x: any) => LOJAS[x.loja] || x.loja, (g, x: any) => { g.total = r2((g.total || 0) + Number(x.total)); g.vendas = (g.vendas || 0) + x.qtd_vendas; g.dias = (g.dias || 0) + 1; });
    porLoja.forEach((g) => { g.ticket_medio = g.vendas ? r2(g.total / g.vendas) : 0; g.media_dia = r2(g.total / g.dias); });
    return { periodo: { de, ate }, por_loja: porLoja, dias: a.por_dia ? rows.map((x: any) => ({ data: x.data, loja: LOJAS[x.loja], total: x.total, vendas: x.qtd_vendas, ticket: x.ticket_medio })) : undefined };
  },
  async produtos_vendidos(sb: SB, a: any) {
    const { de, ate } = periodo(a); const loja = lojaDB(a.loja);
    const rows = await tudo(() => { let q = sb.from('vendas').select('produto_nome,quantidade,valor_total,loja').gte('data', de).lte('data', ate); if (loja) q = q.eq('loja', loja); if (a.busca) q = q.ilike('produto_nome', `%${a.busca}%`); return q; }, 60000);
    const g = agrupar(rows, (x: any) => x.produto_nome, (g, x: any) => { g.qtd = r2((g.qtd || 0) + Number(x.quantidade)); g.valor = r2((g.valor || 0) + Number(x.valor_total)); });
    g.sort((x, y) => (a.ordenar === 'quantidade' ? y.qtd - x.qtd : y.valor - x.valor));
    return { periodo: { de, ate }, total_produtos: g.length, produtos: (a.menos_vendidos ? g.reverse() : g).slice(0, a.limite || 30).map((x) => ({ produto: x.chave, quantidade: x.qtd, valor: x.valor })) };
  },
  async compras(sb: SB, a: any) {
    const { de, ate } = periodo(a); const loja = lojaDB(a.loja);
    const notas = await tudo(() => { let q = sb.from('notas_fiscais').select('id,loja,numero,data_emissao,data_entrada,valor_total,tipo_doc,status,fornecedores(nome)').gte('data_entrada', de).lte('data_entrada', ate).order('data_entrada'); if (loja) q = q.eq('loja', loja); return q; });
    let lista = notas.map((n: any) => ({ id: n.id, data: n.data_entrada, loja: LOJAS[n.loja], fornecedor: n.fornecedores?.nome || '—', numero: n.numero, valor: Number(n.valor_total), tipo: n.tipo_doc, status: n.status }));
    if (a.fornecedor) lista = lista.filter((n) => norm(n.fornecedor).includes(norm(a.fornecedor)));
    const porForn = agrupar(lista, (n) => n.fornecedor, (g, n) => { g.valor = r2((g.valor || 0) + n.valor); g.notas = (g.notas || 0) + 1; }).sort((x, y) => y.valor - x.valor);
    return { periodo: { de, ate }, total: r2(lista.reduce((s, n) => s + n.valor, 0)), qtd_notas: lista.length, por_fornecedor: porForn.slice(0, 40).map((g) => ({ fornecedor: g.chave, valor: g.valor, notas: g.notas })), notas: a.listar_notas ? lista.slice(-100) : undefined };
  },
  async itens_comprados(sb: SB, a: any) {
    const { de, ate } = periodo(a); const loja = lojaDB(a.loja);
    const rows = await tudo(() => { let q = sb.from('nota_itens').select('descricao,quantidade,unidade,valor_unit,valor_total,fator,insumos(nome,unidade),notas_fiscais!inner(data_entrada,loja,fornecedores(nome))').gte('notas_fiscais.data_entrada', de).lte('notas_fiscais.data_entrada', ate); if (loja) q = q.eq('notas_fiscais.loja', loja); return q; }, 40000);
    let itens = rows.map((x: any) => ({ item: x.insumos?.nome || x.descricao, unidade: x.insumos?.unidade || x.unidade, qtd: Number(x.quantidade) * (Number(x.fator) || 1), valor: Number(x.valor_total) || 0, fornecedor: x.notas_fiscais?.fornecedores?.nome, data: x.notas_fiscais?.data_entrada, loja: LOJAS[x.notas_fiscais?.loja] }));
    if (a.busca) itens = itens.filter((x) => norm(x.item).includes(norm(a.busca)));
    const g = agrupar(itens, (x) => x.item, (g, x) => { g.unidade = x.unidade; g.qtd = (g.qtd || 0) + x.qtd; g.valor = r2((g.valor || 0) + x.valor); g.compras = (g.compras || 0) + 1; (g.forn ||= new Set()).add(x.fornecedor); g.ultima = !g.ultima || x.data > g.ultima ? x.data : g.ultima; }).sort((x, y) => y.valor - x.valor);
    return { periodo: { de, ate }, itens: g.slice(0, a.limite || 40).map((x) => ({ item: x.chave, unidade: x.unidade, quantidade: r2(x.qtd), valor: x.valor, preco_medio: x.qtd ? r2(x.valor / x.qtd) : null, vezes_comprado: x.compras, fornecedores: [...x.forn].filter(Boolean), ultima_compra: x.ultima })), detalhes: a.busca ? itens.slice(-60) : undefined };
  },
  async estoque(sb: SB, a: any) {
    const loja = lojaDB(a.loja);
    let q = sb.from('estoque_saldo').select('nome,categoria,unidade,loja,saldo,estoque_minimo,custo_unitario,status');
    if (loja) q = q.eq('loja', loja);
    if (a.status) q = q.eq('status', a.status);
    if (a.busca) q = q.ilike('nome', `%${a.busca}%`);
    const { data, error } = await q.order('nome').limit(400);
    if (error) throw new Error(error.message);
    const valor = (data || []).reduce((s: number, x: any) => s + Math.max(0, Number(x.saldo)) * (Number(x.custo_unitario) || 0), 0);
    return { valor_estimado_em_estoque: r2(valor), itens: (data || []).map((x: any) => ({ ...x, loja: LOJAS[x.loja], saldo: r2(x.saldo), valor: r2(Math.max(0, x.saldo) * (x.custo_unitario || 0)) })) };
  },
  async giro_estoque(sb: SB, a: any) {
    // Entradas x saídas/perdas por insumo: mostra o que foi comprado demais ou está parado
    const { de, ate } = periodo({ de: a.de || diasAtras(60), ate: a.ate }); const loja = lojaDB(a.loja);
    const mov = await tudo(() => { let q = sb.from('estoque_movimentos').select('insumo_id,tipo,quantidade,custo_unit,insumos(nome,unidade)').gte('data', de).lte('data', ate); if (loja) q = q.eq('loja', loja); return q; }, 60000);
    let g = agrupar(mov, (m: any) => m.insumos?.nome || String(m.insumo_id), (g, m: any) => {
      g.unidade = m.insumos?.unidade; const q = Number(m.quantidade);
      if (m.tipo === 'ENTRADA') { g.entrada = (g.entrada || 0) + q; g.valor_entrada = (g.valor_entrada || 0) + q * (Number(m.custo_unit) || 0); }
      else if (m.tipo === 'SAIDA' || m.tipo === 'TRANSFERENCIA') g.saida = (g.saida || 0) + q;
      else if (m.tipo === 'PERDA') g.perda = (g.perda || 0) + q;
      else if (m.tipo === 'AJUSTE') g.ajuste = (g.ajuste || 0) + q;
    });
    if (a.busca) g = g.filter((x) => norm(x.chave).includes(norm(a.busca)));
    const dias = Math.max(1, (Date.parse(ate) - Date.parse(de)) / 86400e3 + 1);
    const out = g.map((x) => {
      const consumo = (x.saida || 0) + (x.perda || 0) - Math.min(0, x.ajuste || 0);
      return { item: x.chave, unidade: x.unidade, entrou: r2(x.entrada || 0), saiu: r2(x.saida || 0), perdas: r2(x.perda || 0), ajustes_contagem: r2(x.ajuste || 0), valor_comprado: r2(x.valor_entrada || 0), consumo_medio_dia: r2(consumo / dias), comprado_vs_consumido: consumo ? r2((x.entrada || 0) / consumo) : null };
    }).sort((x, y) => y.valor_comprado - x.valor_comprado);
    return { periodo: { de, ate }, obs: 'comprado_vs_consumido > 1.3 sugere compra acima do consumo. Ajustes de contagem negativos indicam consumo não registrado ou perda.', itens: out.slice(0, a.limite || 50) };
  },
  async historico_precos(sb: SB, a: any) {
    const { data: ins } = await sb.from('insumos').select('id,nome,unidade').ilike('nome', `%${a.busca || ''}%`).limit(5);
    const out = [];
    for (const i of ins || []) {
      const { data } = await sb.from('precos_historico').select('data,preco,origem').eq('insumo_id', i.id).gte('data', a.de || diasAtras(365)).order('data');
      out.push({ insumo: i.nome, unidade: i.unidade, precos: (data || []).slice(-40) });
    }
    return { resultados: out };
  },
  async contas(sb: SB, a: any) {
    const grupo = await mapaGrupos(sb);
    const de = a.de || hoje(); const ate = a.ate || diasAtras(-30); const loja = lojaDB(a.loja);
    const rows = await tudo(() => { let q = sb.from('lancamentos').select('loja,tipo,categoria,descricao,valor,vencimento,pagamento,status,fornecedores(nome)').eq('tipo', a.tipo || 'DESPESA').gte('vencimento', de).lte('vencimento', ate).neq('status', 'CANCELADO').order('vencimento'); if (loja) q = q.eq('loja', loja); if (a.status) q = q.eq('status', a.status); return q; });
    const lista = rows.map((x: any) => {
      const sens = SENSIVEL.has(grupo(x.tipo, x.categoria));
      return { vencimento: x.vencimento, loja: LOJAS[x.loja] || 'Grupo', categoria: x.categoria, descricao: sens ? '(pessoal, sem detalhe)' : x.descricao, fornecedor: sens ? null : x.fornecedores?.nome, valor: Number(x.valor), status: x.status, pago_em: x.pagamento };
    });
    const atrasadas = lista.filter((x) => x.status !== 'PAGO' && x.vencimento < hoje());
    return { periodo: { de, ate }, total: r2(lista.reduce((s, x) => s + x.valor, 0)), total_em_aberto: r2(lista.filter((x) => x.status !== 'PAGO').reduce((s, x) => s + x.valor, 0)), atrasadas: atrasadas.length, por_categoria: agrupar(lista, (x) => x.categoria, (g, x) => { g.valor = r2((g.valor || 0) + x.valor); }).sort((x, y) => y.valor - x.valor), lancamentos: lista.slice(0, 150) };
  },
  async dre(sb: SB, a: any) {
    const grupo = await mapaGrupos(sb);
    const ano = Number(a.ano) || Number(hoje().slice(0, 4)); const loja = lojaDB(a.loja);
    const rows = await tudo(() => { let q = sb.from('lancamentos').select('loja,tipo,categoria,valor,vencimento,competencia,status,origem').gte('vencimento', `${ano - 1}-11-01`).lte('vencimento', `${ano + 1}-02-28`).neq('status', 'CANCELADO').or('origem.is.null,origem.not.in.(legado_boleto,estoque)'); if (loja) q = q.eq('loja', loja); return q; }, 60000);
    const meses: Record<string, any> = {};
    for (const x of rows) {
      const ref = (x.competencia || x.vencimento || '').slice(0, 7);
      if (!ref.startsWith(String(ano))) continue;
      if (a.mes && Number(ref.slice(5, 7)) !== Number(a.mes)) continue;
      const g = grupo(x.tipo, x.categoria);
      const m = (meses[ref] ||= { grupos: {}, categorias: {} });
      m.grupos[g] = r2((m.grupos[g] || 0) + Number(x.valor));
      if (!SENSIVEL.has(g)) m.categorias[`${g} · ${x.categoria}`] = r2((m.categorias[`${g} · ${x.categoria}`] || 0) + Number(x.valor));
    }
    for (const m of Object.values(meses) as any[]) {
      const G = (k: string) => m.grupos[k] || 0;
      const rec = G('RECEITA');
      m.receita_liquida = r2(rec - G('DEDUCOES'));
      m.lucro_bruto = r2(m.receita_liquida - G('CMV'));
      m.ebitda = r2(m.lucro_bruto - G('PESSOAL') - G('PROLABORE') - G('OPERACIONAL'));
      m.resultado_liquido = r2(m.ebitda - G('FINANCEIRO'));
      m.cmv_pct = rec ? r2((G('CMV') / rec) * 100) : null;
      m.pessoal_pct = rec ? r2(((G('PESSOAL') + G('PROLABORE')) / rec) * 100) : null;
    }
    return { ano, loja: loja ? LOJAS[loja] : 'Grupo (as duas lojas)', regime: 'competência', obs: 'Folha e pró-labore aparecem só como totais.', meses };
  },
  async desperdicio(sb: SB, a: any) {
    const { de, ate } = periodo(a); const loja = lojaDB(a.loja);
    const rows = await tudo(() => { let q = sb.from('desperdicio_registros').select('data,loja,origem,item_nome,quantidade,motivo,valor').gte('data', de).lte('data', ate); if (loja) q = q.eq('loja', loja); return q; });
    const porItem = agrupar(rows, (x: any) => x.item_nome, (g, x: any) => { g.qtd = r2((g.qtd || 0) + Number(x.quantidade)); g.valor = r2((g.valor || 0) + (Number(x.valor) || 0)); }).sort((x, y) => y.valor - x.valor);
    const porMotivo = agrupar(rows, (x: any) => x.motivo || 'sem motivo', (g, x: any) => { g.valor = r2((g.valor || 0) + (Number(x.valor) || 0)); g.registros = (g.registros || 0) + 1; });
    return { periodo: { de, ate }, total: r2(rows.reduce((s: number, x: any) => s + (Number(x.valor) || 0), 0)), por_item: porItem.slice(0, 30), por_motivo: porMotivo };
  },
  async encomendas(sb: SB, a: any) {
    const de = a.de || hoje(); const ate = a.ate || diasAtras(-14);
    const { data, error } = await sb.from('encomendas').select('numero,tipo,loja,cliente_nome,data_entrega,hora_entrega,entrega_tipo,detalhes,total,sinal,status,observacao,encomenda_itens(descricao,quantidade)').gte('data_entrega', de).lte('data_entrega', ate).order('data_entrega').limit(150);
    if (error) throw new Error(error.message);
    // sem telefone, endereço ou atendente
    return { periodo: { de, ate }, encomendas: (data || []).map((e: any) => ({ ...e, loja: LOJAS[e.loja] || e.loja })) };
  },
};

const S = (props: Record<string, any>, req: string[] = []) => ({ type: 'OBJECT', properties: props, required: req });
const P = {
  de: { type: 'STRING', description: 'Data inicial AAAA-MM-DD' },
  ate: { type: 'STRING', description: 'Data final AAAA-MM-DD' },
  loja: { type: 'STRING', description: 'Villa ou Souza Cruz. Omitir = as duas lojas.' },
  busca: { type: 'STRING', description: 'Parte do nome para filtrar' },
  limite: { type: 'INTEGER' },
};
const TOOLS = [{
  functionDeclarations: [
    { name: 'vendas', description: 'Faturamento por loja no período (total, nº de vendas, ticket médio, média por dia). por_dia=true traz dia a dia.', parameters: S({ de: P.de, ate: P.ate, loja: P.loja, por_dia: { type: 'BOOLEAN' } }) },
    { name: 'produtos_vendidos', description: 'Ranking de produtos vendidos (Raffinato) no período.', parameters: S({ de: P.de, ate: P.ate, loja: P.loja, busca: P.busca, limite: P.limite, ordenar: { type: 'STRING', description: 'valor ou quantidade' }, menos_vendidos: { type: 'BOOLEAN' } }) },
    { name: 'compras', description: 'Notas fiscais/compras no período: total, por fornecedor; listar_notas=true traz as notas.', parameters: S({ de: P.de, ate: P.ate, loja: P.loja, fornecedor: { type: 'STRING' }, listar_notas: { type: 'BOOLEAN' } }) },
    { name: 'itens_comprados', description: 'O que foi comprado (itens das notas) no período: quantidade, valor, preço médio, fornecedores.', parameters: S({ de: P.de, ate: P.ate, loja: P.loja, busca: P.busca, limite: P.limite }) },
    { name: 'estoque', description: 'Saldo atual de estoque por insumo e loja. status: ZERADO, CRITICO ou OK.', parameters: S({ loja: P.loja, status: { type: 'STRING' }, busca: P.busca }) },
    { name: 'giro_estoque', description: 'Entradas x saídas x perdas por insumo no período (padrão 60 dias). Usar para achar compras em excesso e calcular sugestão de compra pelo consumo médio.', parameters: S({ de: P.de, ate: P.ate, loja: P.loja, busca: P.busca, limite: P.limite }) },
    { name: 'historico_precos', description: 'Histórico de preço de um insumo (compras e cotações).', parameters: S({ busca: P.busca, de: P.de }, ['busca']) },
    { name: 'contas', description: 'Contas a pagar (tipo DESPESA, padrão) ou a receber (RECEITA) por vencimento. Padrão: hoje até +30 dias. status: PENDENTE, PREVISTO, PAGO.', parameters: S({ de: P.de, ate: P.ate, loja: P.loja, status: { type: 'STRING' }, tipo: { type: 'STRING' } }) },
    { name: 'dre', description: 'DRE gerencial por mês (competência): receita, deduções, CMV, pessoal, operacional, financeiro, resultado e %.', parameters: S({ ano: { type: 'INTEGER' }, mes: { type: 'INTEGER' }, loja: P.loja }) },
    { name: 'desperdicio', description: 'Desperdício/perdas registradas no período, por item e por motivo.', parameters: S({ de: P.de, ate: P.ate, loja: P.loja }) },
    { name: 'encomendas', description: 'Encomendas (bolos, eventos) com entrega no período. Padrão: hoje a +14 dias.', parameters: S({ de: P.de, ate: P.ate }) },
  ],
}];

const SISTEMA = () => `Você é o assistente de gestão da Pedacito Café e Confeitaria, falando com o administrador (Leonardo).
Hoje é ${hoje()} (horário de Brasília). Duas lojas: Villa Schlosser (também chamada Pedacito Gourmet, público A/B) e Souza Cruz (Pedacito Café, público B/C), em Brusque/SC.
Responda em português do Brasil, direto e curto, em tom de conversa. Use valores em R$ com vírgula decimal.
SEMPRE consulte as ferramentas antes de afirmar números; nunca invente dados. Se faltar dado, diga o que falta.
Você só lê dados: não consegue lançar, editar ou apagar nada no sistema. Se pedirem, explique onde fazer na tela.
Você não tem acesso a dados de colaboradores (nomes, salários, férias, documentos). Folha e pró-labore só aparecem como totais no DRE.
Para análises: compare com o período anterior, aponte o que chama atenção e termine com 1 a 3 ações práticas.
Referências de food service: CMV saudável entre 28% e 35% da receita; folha entre 25% e 35%.
Sugestão de compra: consumo médio diário × dias até a próxima entrega + estoque mínimo − saldo atual.
Se receber uma foto (caderno, nota, lista), leia o conteúdo com atenção e transcreva/organize o que for pedido.`;

// Lista de modelos Flash (do mais novo para o mais antigo). Se um estiver lotado, tenta o próximo.
let candidatos: string[] | null = null;
async function modelos(key: string) {
  if (candidatos) return candidatos;
  const pref = Deno.env.get('GEMINI_MODEL');
  const lista: string[] = [];
  try {
    const r = await fetch(`${API}/models?pageSize=300&key=${key}`);
    const { models = [] } = await r.json();
    const ver = (n: string) => parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || '0');
    models
      .filter((m: any) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m: any) => String(m.name).replace('models/', ''))
      .filter((n: string) => /flash/.test(n) && !/image|tts|audio|live|embed|thinking|exp|computer/.test(n))
      .sort((a: string, b: string) => (ver(b) - ver(a)) || (/lite/.test(a) ? 1 : 0) - (/lite/.test(b) ? 1 : 0) || (/preview/.test(a) ? 1 : 0) - (/preview/.test(b) ? 1 : 0))
      .forEach((n: string) => lista.push(n));
  } catch { /* segue com os apelidos */ }
  // 'gemini-flash-latest' (o Flash estável) primeiro: os mais novos vivem lotados na faixa grátis
  candidatos = [...new Set([pref, 'gemini-flash-latest', ...lista.filter((n) => /lite/.test(n)).slice(0, 1), ...lista.filter((n) => !/lite/.test(n)).slice(0, 2), 'gemini-flash-lite-latest'].filter(Boolean) as string[])];
  return candidatos;
}
let preferido = 0; // índice do último modelo que respondeu

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const key = Deno.env.get('GEMINI_API_KEY');
    if (!key) return json({ erro: 'A chave do Gemini ainda não foi configurada no Supabase.' }, 500);
    const auth = req.headers.get('Authorization') || '';
    // chave publicável (a mesma do navegador): quem decide o acesso é o login de quem pergunta
    const pub = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY') || 'sb_publishable_TZSk5oqSDbrctX3JOcI0aw_LJ3yMRqL';
    const sb = createClient(Deno.env.get('SUPABASE_URL') || 'https://ntyabaimgkgligqhhvfx.supabase.co', pub, { global: { headers: { Authorization: auth } } });
    const { data: admin, error: eAdm } = await sb.rpc('eu_admin');
    if (eAdm || admin !== true) return json({ erro: 'O assistente é só para administradores.' }, 403);

    const body = await req.json();
    if (body.diag) {
      // diagnóstico: quais modelos a chave enxerga e quanto cada um demora para um "oi"
      const lista = await modelos(key); const teste = [];
      for (const m of lista.slice(0, 6)) {
        const t0 = Date.now();
        try {
          const r = await fetch(`${API}/models/${m}:generateContent?key=${key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000), body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Responda só: ok' }] }] }) });
          const o = await r.json().catch(() => ({}));
          teste.push({ m, status: r.status, ms: Date.now() - t0, msg: o?.error?.message?.slice(0, 120) });
        } catch (e) { teste.push({ m, erro: String(e).slice(0, 80), ms: Date.now() - t0 }); }
      }
      return json({ modelos: lista, teste });
    }
    // mensagens: [{ papel: 'user'|'model', texto, imagens?: [{ mime, base64 }] }]
    const contents: any[] = (body.mensagens || []).slice(-20).map((m: any) => ({
      role: m.papel === 'model' ? 'model' : 'user',
      parts: [
        ...(m.imagens || []).map((i: any) => ({ inlineData: { mimeType: i.mime || 'image/jpeg', data: i.base64 } })),
        { text: m.texto || '(foto enviada)' },
      ],
    }));
    const usadas: string[] = [];
    const lista = await modelos(key);
    let idx = preferido; let mdl = lista[idx];
    for (let volta = 0; volta < 8; volta++) {
      let r: Response; let out: any;
      for (;;) {
        try {
          r = await fetch(`${API}/models/${mdl}:generateContent?key=${key}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30000),
            body: JSON.stringify({ systemInstruction: { parts: [{ text: SISTEMA() }] }, contents, tools: TOOLS, generationConfig: { temperature: 0.3 } }),
          });
          out = await r.json().catch(() => ({}));
        } catch { r = new Response(null, { status: 503 }); out = { error: { message: 'demorou demais' } }; }
        // lotado, fora do ar, sem cota ou inexistente: tenta o próximo modelo
        if (!r.ok && [404, 429, 500, 503].includes(r.status) && idx + 1 < lista.length) { idx++; mdl = lista[idx]; continue; }
        break;
      }
      if (!r.ok) {
        const msg = out?.error?.message || `Erro ${r.status}`;
        return json({ erro: r.status === 429 ? 'O limite grátis do Gemini foi atingido por agora. Tente de novo em alguns minutos.' : r.status === 503 ? 'O Gemini está sobrecarregado agora. Tente de novo em um minuto.' : `Gemini: ${msg}`, modelos: lista }, 502);
      }
      preferido = idx;
      const cand = out.candidates?.[0]?.content;
      if (!cand) return json({ erro: 'O Gemini não respondeu. Tente reformular a pergunta.' }, 502);
      const chamadas = (cand.parts || []).filter((p: any) => p.functionCall);
      if (!chamadas.length) {
        const texto = (cand.parts || []).map((p: any) => p.text || '').join('').trim();
        return json({ texto: texto || '(sem resposta)', ferramentas: usadas, modelo: mdl });
      }
      contents.push(cand);
      const respostas = [];
      for (const p of chamadas) {
        const { name, args } = p.functionCall;
        usadas.push(name);
        let resultado: unknown;
        try { resultado = await (F as any)[name]?.(sb, args || {}) ?? { erro: 'ferramenta desconhecida' }; }
        catch (e) { resultado = { erro: String((e as Error).message || e) }; }
        respostas.push({ functionResponse: { name, response: { resultado } } });
      }
      contents.push({ role: 'user', parts: respostas });
    }
    return json({ erro: 'A pergunta exigiu consultas demais. Tente algo mais específico.' }, 500);
  } catch (e) {
    return json({ erro: String((e as Error).message || e) }, 500);
  }
});
