// Compras: pedidos (do rascunho ao recebimento), fornecedores, cotações e sugestão de compra.
import { sb, carregarSessao } from '../api.js';
import { h, card, kpi, field, input, select, table, toast, loading, alertBox, icon, brl, num, dataBR, hojeISO, combo, parseNum } from '../ui.js';
import { pageHeader } from './_painel.js';
import { paginaLista, drawer, ok, abas } from '../crud.js';
import { textoLista, linkWhatsApp, imprimirLista, LS_FONE } from './_lista.js';

const LOJAS = [{ value: 'VILLA', label: 'Villa Schlosser' }, { value: 'SOUZA_CRUZ', label: 'Souza Cruz' }];
const lojaNome = (l) => (l === 'VILLA' ? 'Villa' : l === 'SOUZA_CRUZ' ? 'Souza Cruz' : '—');
const STATUS = { RASCUNHO: ['Rascunho', ''], ENVIADO: ['Enviado', 'info'], RECEBIDO_PARCIAL: ['Recebido parcial', 'warn'], RECEBIDO: ['Recebido', 'ok'], CANCELADO: ['Cancelado', 'danger'] };
const FORMAS = ['Boleto', 'Pix', 'Dinheiro', 'Cartão', 'Débito', 'Transferência', 'À vista'];

export async function render(main, { match }) {
  const aba = match[1] || 'lista';
  pageHeader(main, { title: 'Compras', sub: 'Pedidos, recebimento, fornecedores e cotações' });
  main.append(abas([['lista', 'Lista de compras'], ['pedidos', 'Pedidos'], ['sugestao', 'Sugestão de compra'], ['custos', 'Frete e taxas'], ['fornecedores', 'Fornecedores'], ['cotacoes', 'Cotações e preços']], aba, (id) => { location.hash = `/gestao/compras/${id}`; }));
  const area = h('div', { style: { marginTop: '16px' } }, loading('Carregando...'));
  main.append(area);
  if (aba === 'lista') return listaCompras(area);
  const cad = await cadastrosBase();
  if (aba === 'pedidos') return pedidos(area, cad);
  if (aba === 'sugestao') return sugestao(area, cad);
  if (aba === 'custos') return custosCompra(area, cad);
  if (aba === 'fornecedores') return fornecedores(area);
  if (aba === 'cotacoes') return cotacoes(area, cad);
}

async function cadastrosBase() {
  const [forn, ins, contas] = await Promise.all([
    sb.from('fornecedores').select('id,nome,whatsapp,telefone,prazo_pagto,forma_pagto,taxa_boleto').eq('ativo', true).order('nome').then(ok),
    sb.from('insumos').select('id,nome,unidade,custo_unitario,categoria,estoque_minimo,fornecedor_pref').eq('ativo', true).order('nome').then(ok),
    sb.from('contas_bancarias').select('id,nome').eq('ativo', true).order('nome').then(ok),
  ]);
  return { forn, ins, contas, fornNome: new Map(forn.map((f) => [f.id, f.nome])), insMap: new Map(ins.map((i) => [i.id, i])) };
}

// ---------------------------------------------------------------- LISTA DE COMPRAS
// O que o pessoal pede pelo formulário /lista. Dá para marcar comprado e mandar a lista pro comprador no WhatsApp.
async function listaCompras(area) {
  let loja = 'TODAS';
  let itens = [];
  async function carregar() {
    try {
      itens = ok(await sb.from('lista_compras').select('*').or(`comprado.eq.false,criado_em.gt.${new Date(Date.now() - 3 * 864e5).toISOString()}`).order('criado_em', { ascending: false }).limit(500));
      desenhar();
    } catch (e) { area.replaceChildren(alertBox(e.message)); }
  }
  // Adicionar item (gestão): fica fora do desenhar() para não perder o que está sendo digitado na atualização automática.
  const LS_LOJA = 'pedacito.lista.loja';
  let lojaNova = 'VILLA'; try { lojaNova = localStorage.getItem(LS_LOJA) || 'VILLA'; } catch (e) { /* */ }
  let meuNome = null; carregarSessao().then((u) => { meuNome = u?.username || null; }).catch(() => {});
  const dl = h('datalist', { id: 'lista-insumos' });
  sb.from('insumos').select('nome').eq('ativo', true).order('nome').limit(2000).then(({ data }) => { dl.replaceChildren(...(data || []).map((i) => h('option', { value: i.nome }))); });
  const itemIn = input({ placeholder: 'Ex.: Leite condensado', list: 'lista-insumos', autocomplete: 'off' });
  const qtdIn = input({ placeholder: 'Ex.: 6 latas' });
  const lojaNovaSel = select(LOJAS, { onChange: (e) => { lojaNova = e.target.value; try { localStorage.setItem(LS_LOJA, lojaNova); } catch (x) { /* */ } } });
  lojaNovaSel.value = lojaNova;
  const addBtn = h('button', { class: 'btn', onClick: () => adicionar() }, icon('plus'), 'Adicionar');
  async function adicionar() {
    const item = itemIn.value.trim();
    if (!item) { itemIn.focus(); return toast('Escreva o item.', 'error'); }
    addBtn.disabled = true;
    try {
      const novo = ok(await sb.from('lista_compras').insert({ loja: lojaNova, item, quantidade: qtdIn.value.trim() || null, pedido_por: meuNome }).select('*').single());
      itens.unshift(novo); itemIn.value = ''; qtdIn.value = ''; itemIn.focus(); desenhar();
      toast(`${item} adicionado na lista da ${lojaNome(lojaNova)}.`, 'ok');
    } catch (e) { toast(e.message, 'error'); }
    addBtn.disabled = false;
  }
  [itemIn, qtdIn].forEach((el) => el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); adicionar(); } }));
  const cardNovo = card({ title: 'Adicionar item', desc: 'Entra na lista da loja escolhida, igual ao que a equipe pede pelo formulário.' },
    dl,
    h('div', { class: 'form-row', style: { alignItems: 'flex-end', flexWrap: 'wrap' } },
      field('Item', itemIn), field('Quantidade', qtdIn), field('Loja', lojaNovaSel),
      h('div', { class: 'field' }, addBtn)));

  let fone = ''; try { fone = localStorage.getItem(LS_FONE) || ''; } catch (e) { /* sem storage */ }
  const foneIn = input({ type: 'tel', placeholder: '(47) 99999-9999', value: fone, onInput: (e) => { fone = e.target.value; try { localStorage.setItem(LS_FONE, fone); } catch (x) { /* */ } } });

  function desenhar() {
    const vis = itens.filter((i) => loja === 'TODAS' || i.loja === loja);
    const pend = vis.filter((i) => !i.comprado);
    const comp = vis.filter((i) => i.comprado);
    const enviar = () => { window.open(linkWhatsApp(textoLista(vis), fone), '_blank', 'noopener'); };
    const copiar = async () => { try { await navigator.clipboard.writeText(textoLista(vis)); toast('Lista copiada. É só colar no WhatsApp.', 'ok'); } catch (e) { drawer('Lista de compras', h('textarea', { class: 'textarea', rows: 16, value: textoLista(vis) })); } };
    const compartilhar = navigator.share ? async () => { try { await navigator.share({ title: 'Lista de compras', text: textoLista(vis) }); } catch (e) { /* cancelado */ } } : null;
    const marcar = async (it, v) => { it.comprado = v; desenhar(); try { ok(await sb.from('lista_compras').update({ comprado: v }).eq('id', it.id)); } catch (e) { toast(e.message, 'error'); carregar(); } };
    const linha = (it) => h('div', { class: `check-item${it.comprado ? ' done' : ''}` },
      h('input', { type: 'checkbox', checked: it.comprado, onChange: (e) => marcar(it, e.target.checked) }),
      h('div', { style: { flex: 1, minWidth: 0 } },
        h('div', {}, h('span', { class: 'ci-name' }, it.item), it.quantidade ? h('span', { class: 'muted', style: { marginLeft: '8px' } }, it.quantidade) : ''),
        h('div', { style: { marginTop: '4px', display: 'flex', gap: '8px', alignItems: 'center', fontSize: '12px' } },
          h('span', { class: 'badge' }, lojaNome(it.loja)),
          it.pedido_por ? h('span', { class: 'muted' }, it.pedido_por) : '',
          h('span', { class: 'muted' }, new Date(it.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })))),
      h('button', { class: 'btn ghost small danger-text', title: 'Excluir item', onClick: async () => {
        if (!confirm(`Excluir "${it.item}" da lista?`)) return;
        try { ok(await sb.from('lista_compras').delete().eq('id', it.id)); itens = itens.filter((x) => x !== it); desenhar(); } catch (e) { toast(e.message, 'error'); }
      } }, icon('trash')));
    area.replaceChildren(
      h('div', { class: 'grid g4', style: { marginBottom: '14px' } },
        kpi({ label: 'Para comprar', value: num(pend.length), tone: 'expense' }),
        kpi({ label: 'Villa', value: num(pend.filter((i) => i.loja === 'VILLA').length) }),
        kpi({ label: 'Souza Cruz', value: num(pend.filter((i) => i.loja === 'SOUZA_CRUZ').length) }),
        kpi({ label: 'Comprados (3 dias)', value: num(comp.length), tone: 'revenue' })),
      cardNovo,
      h('div', { style: { height: '14px' } }),
      card({ title: 'Enviar para o comprador', desc: 'Manda os itens pendentes, separados por loja, no WhatsApp.' },
        h('div', { class: 'form-row', style: { alignItems: 'flex-end', flexWrap: 'wrap' } },
          field('Loja', (() => { const s = select([{ value: 'TODAS', label: 'As duas lojas' }, ...LOJAS], { onChange: (e) => { loja = e.target.value; desenhar(); } }); s.value = loja; return s; })()),
          field('WhatsApp do comprador', foneIn)),
        h('div', { class: 'form-row', style: { marginTop: '10px', flexWrap: 'wrap' } },
          h('button', { class: 'btn', disabled: !pend.length, onClick: enviar }, 'Enviar no WhatsApp'),
          h('button', { class: 'btn ghost', disabled: !pend.length, onClick: copiar }, icon('copy'), 'Copiar lista'),
          compartilhar ? h('button', { class: 'btn ghost', disabled: !pend.length, onClick: compartilhar }, 'Compartilhar…') : null,
          h('button', { class: 'btn ghost', disabled: !pend.length, onClick: () => imprimirLista(vis) }, icon('download'), 'PDF / imprimir')),
        h('div', { class: 'muted', style: { fontSize: '12.5px', marginTop: '8px' } }, 'Sem número, o WhatsApp abre para você escolher o contato. O número fica salvo neste aparelho.')),
      h('div', { style: { height: '14px' } }),
      card({ title: `Itens (${pend.length} pendentes)`, actions: h('a', { class: 'btn ghost small', href: '#/lista', target: '_blank' }, 'Abrir formulário da equipe') },
        pend.length || comp.length ? h('div', { class: 'form-stack', style: { gap: '8px' } }, [...pend, ...comp].map(linha)) : h('div', { class: 'muted' }, 'Nenhum item na lista.')));
  }
  await carregar();
  const timer = setInterval(() => { if (!document.body.contains(area)) return clearInterval(timer); if (!document.hidden && !cardNovo.contains(document.activeElement)) carregar(); }, 20000);
}

// ---------------------------------------------------------------- FRETE E TAXAS
// Quanto se paga de frete e de taxa de emissão de boleto nas compras, por fornecedor e por nota.
const RE_FRETE = /FRETE|TRANSPORTE|ENTREGA/i;
const RE_TAXA = /BOLETO|TARIFA|TAXA (DE )?(EMISS|COBRAN|BANC)|DESP\.? ?BANC/i;
export function custosNota(n) {
  const extra = (n.nota_itens || []).filter((i) => !i.insumo_id && i.estoque_lancado);
  const fItens = extra.filter((i) => RE_FRETE.test(i.descricao)).reduce((a, i) => a + Number(i.valor_total || 0), 0);
  const tItens = extra.filter((i) => !RE_FRETE.test(i.descricao) && RE_TAXA.test(i.descricao)).reduce((a, i) => a + Number(i.valor_total || 0), 0);
  const frete = Number(n.frete || 0) + fItens, taxa = Number(n.taxa_boleto || 0) + tItens, outras = Number(n.outras_despesas || 0);
  return { frete, taxa, outras, extras: frete + taxa + outras };
}

async function custosCompra(area, cad) {
  const hoje = hojeISO();
  let mes = hoje.slice(0, 7), loja = 'TODAS', notas = [];
  async function carregar() {
    area.replaceChildren(loading('Carregando notas...'));
    const [a, m] = mes.split('-').map(Number);
    const ini = `${mes}-01`, fim = new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 10);
    try {
      notas = ok(await sb.from('notas_fiscais').select('id,numero,loja,fornecedor_id,data_emissao,data_entrada,valor_total,frete,taxa_boleto,outras_despesas,tipo_doc,pedido_id,nota_itens(descricao,valor_total,insumo_id,estoque_lancado)')
        .gte('data_entrada', ini).lt('data_entrada', fim).order('data_entrada', { ascending: false }).limit(2000));
      desenhar();
    } catch (e) { area.replaceChildren(alertBox(e.message)); }
  }
  function desenhar() {
    const vis = notas.filter((n) => loja === 'TODAS' || n.loja === loja).map((n) => ({ ...n, c: custosNota(n) }));
    const soma = (k) => vis.reduce((a, n) => a + n.c[k], 0);
    const compras = vis.reduce((a, n) => a + Number(n.valor_total || 0), 0);
    const pct = (v) => (compras > 0 ? `${(v / compras * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% das compras` : undefined);
    const porForn = new Map();
    for (const n of vis) {
      const k = n.fornecedor_id || 0; const f = porForn.get(k) || { fornecedor_id: k, notas: 0, compras: 0, frete: 0, taxa: 0, outras: 0, comFrete: 0, comTaxa: 0 };
      f.notas++; f.compras += Number(n.valor_total || 0); f.frete += n.c.frete; f.taxa += n.c.taxa; f.outras += n.c.outras;
      if (n.c.frete > 0) f.comFrete++; if (n.c.taxa > 0) f.comTaxa++; porForn.set(k, f);
    }
    const forns = [...porForn.values()].sort((a, b) => (b.frete + b.taxa + b.outras) - (a.frete + a.taxa + a.outras) || b.compras - a.compras);
    const nomeF = (id) => cad.fornNome.get(id) || 'Sem fornecedor';
    const mesIn = input({ type: 'month', value: mes, onChange: (e) => { if (e.target.value) { mes = e.target.value; carregar(); } } });
    const lojaSel = select([{ value: 'TODAS', label: 'As duas lojas' }, ...LOJAS], { onChange: (e) => { loja = e.target.value; desenhar(); } }); lojaSel.value = loja;
    area.replaceChildren(
      h('div', { class: 'filters', style: { marginBottom: '14px' } }, field('Mês', mesIn), field('Loja', lojaSel)),
      h('div', { class: 'grid g4', style: { marginBottom: '14px' } },
        kpi({ label: 'Compras no mês', value: brl(compras), hint: `${num(vis.length)} nota(s)` }),
        kpi({ label: 'Frete', value: brl(soma('frete')), tone: 'expense', hint: pct(soma('frete')) }),
        kpi({ label: 'Taxa de boleto', value: brl(soma('taxa')), tone: 'expense', hint: pct(soma('taxa')) }),
        kpi({ label: 'Outras despesas', value: brl(soma('outras')), tone: 'expense', hint: pct(soma('outras')) || 'despesas acessórias da nota' })),
      card({ title: 'Por fornecedor', desc: 'Quem cobra mais frete e taxa. Vale negociar com quem está no topo.' }, table([
        { label: 'Fornecedor', render: (f) => h('b', {}, nomeF(f.fornecedor_id)) },
        { label: 'Notas', render: (f) => num(f.notas), right: true },
        { label: 'Compras', render: (f) => brl(f.compras), right: true },
        { label: 'Frete', render: (f) => (f.frete ? `${brl(f.frete)} (${f.comFrete})` : '—'), right: true },
        { label: 'Taxa boleto', render: (f) => (f.taxa ? `${brl(f.taxa)} (${f.comTaxa})` : '—'), right: true },
        { label: 'Outras', render: (f) => (f.outras ? brl(f.outras) : '—'), right: true },
        { label: '% sobre compras', render: (f) => (f.compras > 0 ? `${((f.frete + f.taxa + f.outras) / f.compras * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '—'), right: true },
      ], forns, { maxHeight: false, emptyText: 'Nenhuma nota neste mês.' })),
      h('div', { style: { height: '14px' } }),
      card({ title: 'Notas do mês', desc: 'Frete e outras despesas vêm do XML da nota. A taxa de boleto você informa aqui (ou cadastra no fornecedor, que já vem sugerida).' }, table([
        { label: 'Entrada', render: (n) => dataBR(n.data_entrada) },
        { label: 'Nota', render: (n) => h('div', {}, h('b', {}, n.numero || n.tipo_doc), h('div', { class: 'muted', style: { fontSize: '12px' } }, `${nomeF(n.fornecedor_id)} · ${lojaNome(n.loja)}`)) },
        { label: 'Valor', render: (n) => brl(n.valor_total), right: true },
        { label: 'Frete', render: (n) => (n.c.frete ? brl(n.c.frete) : '—'), right: true },
        { label: 'Taxa boleto', render: (n) => (n.c.taxa ? brl(n.c.taxa) : '—'), right: true },
        { label: 'Outras', render: (n) => (n.c.outras ? brl(n.c.outras) : '—'), right: true },
        { label: '', render: (n) => h('button', { class: 'btn ghost small', onClick: () => editarCustosNota(n, nomeF(n.fornecedor_id), carregar) }, 'Editar') },
      ], vis, { maxHeight: false, emptyText: 'Nenhuma nota neste mês.' })));
  }
  await carregar();
}

export function editarCustosNota(n, fornNome, depois) {
  const v = { frete: Number(n.frete || 0), taxa: Number(n.taxa_boleto || 0), outras: Number(n.outras_despesas || 0) };
  const campo = (k) => input({ inputMode: 'decimal', placeholder: '0,00', value: v[k] ? String(v[k]).replace('.', ',') : '', onInput: (e) => { v[k] = parseNum(e.target.value); } });
  const err = h('div');
  let fechar;
  fechar = drawer(`Frete e taxas – ${n.numero || n.tipo_doc || 'nota'}`, h('div', { class: 'form-stack' },
    h('div', { class: 'muted' }, `${fornNome} · ${brl(n.valor_total)}`),
    field('Frete (R$)', campo('frete')), field('Taxa de emissão de boleto (R$)', campo('taxa')), field('Outras despesas (R$)', campo('outras')),
    h('div', { class: 'muted', style: { fontSize: '12.5px' } }, 'Isto só registra quanto foi de frete e taxa. Não muda o valor da nota nem as contas a pagar.'),
    err,
    h('button', { class: 'btn', onClick: async () => {
      err.replaceChildren();
      try { ok(await sb.rpc('ajustar_custos_nota', { p_nota: n.id, p_frete: v.frete, p_taxa: v.taxa, p_outras: v.outras })); toast('Salvo.', 'ok'); fechar(); depois && depois(); }
      catch (e) { err.append(alertBox(e.message)); }
    } }, 'Salvar')));
}

// ---------------------------------------------------------------- PEDIDOS
async function pedidos(area, cad) {
  let filtro = 'abertos';
  async function carregar() {
    area.replaceChildren(loading('Carregando pedidos...'));
    try {
      const lista = ok(await sb.from('pedidos_compra').select('*, pedido_compra_itens(*)').order('id', { ascending: false }).limit(500));
      desenhar(lista);
    } catch (e) { area.replaceChildren(alertBox(e.message)); }
  }
  function desenhar(lista) {
    const abertos = lista.filter((p) => ['RASCUNHO', 'ENVIADO', 'RECEBIDO_PARCIAL'].includes(p.status));
    const vis = filtro === 'abertos' ? abertos : filtro === 'todos' ? lista : lista.filter((p) => p.status === filtro);
    const total = (p) => p.pedido_compra_itens.reduce((s, i) => s + Number(i.quantidade) * (Number(i.preco_previsto) || 0), 0) + (Number(p.frete) || 0) + (Number(p.taxa_boleto) || 0);
    const mes = hojeISO().slice(0, 7);
    area.replaceChildren(
      h('div', { class: 'grid g4', style: { marginBottom: '14px' } },
        kpi({ label: 'Pedidos em aberto', value: num(abertos.length), tone: 'info' }),
        kpi({ label: 'Aguardando entrega', value: brl(abertos.filter((p) => p.status === 'ENVIADO').reduce((s, p) => s + total(p), 0)), tone: 'warning' }),
        kpi({ label: 'Recebidos no mês', value: num(lista.filter((p) => (p.recebido_em || '').startsWith(mes)).length), tone: 'revenue' }),
        kpi({ label: 'Emergenciais no mês', value: num(lista.filter((p) => p.emergencial && p.data_pedido.startsWith(mes)).length), tone: 'expense', hint: 'meta: zero' })),
      h('div', { class: 'filters', style: { marginBottom: '14px' } },
        field('Mostrar', (() => { const s = select([{ value: 'abertos', label: 'Em aberto' }, { value: 'todos', label: 'Todos' }, ...Object.entries(STATUS).map(([v, [l]]) => ({ value: v, label: l }))], { onChange: (e) => { filtro = e.target.value; desenhar(lista); } }); s.value = filtro; return s; })()),
        h('div', { style: { marginLeft: 'auto' } }, h('button', { class: 'btn', onClick: () => editarPedido(cad, null, carregar) }, icon('plus'), 'Novo pedido'))),
      h('div', { class: 'card', style: { padding: '6px 10px' } }, table([
        { label: 'Pedido', render: (p) => h('div', {}, h('b', {}, p.numero || `#${p.id}`), p.emergencial ? h('span', { class: 'badge danger', style: { marginLeft: '6px' } }, 'Emergencial') : '') },
        { label: 'Fornecedor', render: (p) => cad.fornNome.get(p.fornecedor_id) || '—' },
        { label: 'Loja', render: (p) => lojaNome(p.loja) },
        { label: 'Data', render: (p) => dataBR(p.data_pedido) },
        { label: 'Entrega', render: (p) => dataBR(p.previsao) },
        { label: 'Itens', render: (p) => num(p.pedido_compra_itens.length), right: true },
        { label: 'Previsto', render: (p) => brl(total(p)), right: true },
        { label: 'Status', render: (p) => h('span', { class: `badge ${STATUS[p.status][1]}` }, STATUS[p.status][0]) },
        { label: '', render: (p) => h('div', { class: 'row-actions' },
          p.status === 'RASCUNHO' || p.status === 'ENVIADO' ? h('button', { class: 'btn ghost small', onClick: () => editarPedido(cad, p, carregar) }, 'Abrir') : null,
          p.status !== 'RASCUNHO' && p.status !== 'CANCELADO' && p.status !== 'RECEBIDO' ? h('button', { class: 'btn small', onClick: () => receber(cad, p, carregar) }, 'Receber') : null,
          h('button', { class: 'btn ghost small', title: 'Mensagem para WhatsApp', onClick: () => whatsapp(cad, p) }, 'WhatsApp')) },
      ], vis, { maxHeight: false, emptyText: 'Nenhum pedido aqui.' })));
  }
  await carregar();
}

function editarPedido(cad, ped, recarregar) {
  const p = ped ? { ...ped, itens: ped.pedido_compra_itens.map((i) => ({ ...i })) } : { loja: 'VILLA', data_pedido: hojeISO(), status: 'RASCUNHO', emergencial: false, itens: [] };
  const corpo = h('div', { class: 'form-stack' });
  let fechar;
  function linhaItem(it) {
    const ins = cad.insMap.get(it.insumo_id);
    const qtd = input({ inputMode: 'decimal', value: it.quantidade ?? '', style: { width: '90px' }, onInput: (e) => { it.quantidade = Number(e.target.value.replace(',', '.')) || null; tot(); } });
    const preco = input({ inputMode: 'decimal', value: it.preco_previsto ?? '', style: { width: '100px' }, onInput: (e) => { it.preco_previsto = Number(e.target.value.replace(',', '.')) || null; tot(); } });
    return h('div', { class: 'item-line' },
      h('div', { style: { flex: 1, minWidth: 0 } }, h('b', {}, ins?.nome || '?'), h('div', { class: 'muted', style: { fontSize: '12px' } }, `Último custo: ${ins?.custo_unitario ? brl(ins.custo_unitario) : '—'} / ${ins?.unidade || ''}`)),
      field('Qtd', qtd), field('Preço un.', preco),
      h('button', { class: 'icon-btn', type: 'button', onClick: () => { p.itens = p.itens.filter((x) => x !== it); desenhar(); } }, icon('trash')));
  }
  const totalEl = h('b');
  const tot = () => { totalEl.textContent = brl(p.itens.reduce((s, i) => s + (Number(i.quantidade) || 0) * (Number(i.preco_previsto) || 0), 0) + (Number(p.frete) || 0) + (Number(p.taxa_boleto) || 0)); };
  function desenhar() {
    const forn = select([{ value: '', label: 'Selecione' }, ...cad.forn.map((f) => ({ value: f.id, label: f.nome }))], { onChange: (e) => { p.fornecedor_id = Number(e.target.value) || null; const f = cad.forn.find((x) => x.id === p.fornecedor_id); if (!p.taxa_boleto && Number(f?.taxa_boleto) > 0) { p.taxa_boleto = Number(f.taxa_boleto); desenhar(); } } });
    forn.value = p.fornecedor_id || '';
    const loja = select(LOJAS, { onChange: (e) => { p.loja = e.target.value; } }); loja.value = p.loja;
    const add = combo({ options: cad.ins.filter((i) => !p.itens.some((x) => x.insumo_id === i.id)).map((i) => ({ value: i.id, label: i.nome, sub: `${i.categoria || ''} · ${i.unidade}` })), placeholder: 'Adicionar insumo…',
      onSelect: (o) => { if (!o) return; const i = cad.insMap.get(o.value); p.itens.push({ insumo_id: i.id, quantidade: null, preco_previsto: i.custo_unitario ? Number(i.custo_unitario) : null }); desenhar(); } });
    const err = h('div');
    const salvar = async (status) => {
      err.replaceChildren();
      if (!p.fornecedor_id) return err.append(alertBox('Escolha o fornecedor.'));
      if (!p.itens.length || p.itens.some((i) => !(i.quantidade > 0))) return err.append(alertBox('Adicione itens com quantidade.'));
      try {
        const cab = { loja: p.loja, fornecedor_id: p.fornecedor_id, data_pedido: p.data_pedido, previsao: p.previsao || null, emergencial: !!p.emergencial, observacao: p.observacao || null, status, frete: Number(p.frete) || 0, taxa_boleto: Number(p.taxa_boleto) || 0,
          valor_previsto: p.itens.reduce((s, i) => s + i.quantidade * (i.preco_previsto || 0), 0) + (Number(p.frete) || 0) + (Number(p.taxa_boleto) || 0) };
        let id = p.id;
        if (id) ok(await sb.from('pedidos_compra').update(cab).eq('id', id));
        else { const r = ok(await sb.from('pedidos_compra').insert(cab).select('id').single()); id = r.id; ok(await sb.from('pedidos_compra').update({ numero: `PC-${String(id).padStart(4, '0')}` }).eq('id', id)); }
        ok(await sb.from('pedido_compra_itens').delete().eq('pedido_id', id));
        ok(await sb.from('pedido_compra_itens').insert(p.itens.map((i) => ({ pedido_id: id, insumo_id: i.insumo_id, quantidade: i.quantidade, preco_previsto: i.preco_previsto }))));
        toast(status === 'ENVIADO' ? 'Pedido marcado como enviado.' : 'Pedido salvo.', 'ok');
        fechar(); recarregar();
        if (status === 'ENVIADO') whatsapp(cad, { ...p, id, numero: p.numero || `PC-${String(id).padStart(4, '0')}`, pedido_compra_itens: p.itens });
      } catch (e) { err.append(alertBox(e.message)); }
    };
    corpo.replaceChildren(
      h('div', { class: 'form-row' }, field('Fornecedor *', forn), field('Loja *', loja)),
      h('div', { class: 'form-row' },
        field('Data do pedido', input({ type: 'date', value: p.data_pedido, onInput: (e) => { p.data_pedido = e.target.value; } })),
        field('Entrega prevista', input({ type: 'date', value: p.previsao || '', onInput: (e) => { p.previsao = e.target.value; } }))),
      h('label', { class: 'check-inline' }, h('input', { type: 'checkbox', checked: p.emergencial, onChange: (e) => { p.emergencial = e.target.checked; } }), 'Compra emergencial (fora da programação)'),
      h('div', { class: 'form-section-title' }, 'Itens'),
      ...p.itens.map(linhaItem), add,
      h('div', { class: 'form-row' },
        field('Frete (R$)', input({ inputMode: 'decimal', placeholder: '0,00', value: p.frete ? String(p.frete).replace('.', ',') : '', onInput: (e) => { p.frete = parseNum(e.target.value); tot(); } })),
        field('Taxa de boleto (R$)', input({ inputMode: 'decimal', placeholder: '0,00', value: p.taxa_boleto ? String(p.taxa_boleto).replace('.', ',') : '', onInput: (e) => { p.taxa_boleto = parseNum(e.target.value); tot(); } }))),
      h('div', { class: 'alert info', style: { justifyContent: 'space-between' } }, h('span', {}, 'Total previsto (com frete e taxa)'), totalEl),
      field('Observação', input({ value: p.observacao || '', onInput: (e) => { p.observacao = e.target.value; } })),
      err,
      h('div', { class: 'form-row' },
        h('button', { class: 'btn ghost', type: 'button', onClick: () => salvar('RASCUNHO') }, 'Salvar rascunho'),
        h('button', { class: 'btn', type: 'button', onClick: () => salvar('ENVIADO') }, 'Enviar ao fornecedor')),
      p.id ? h('button', { class: 'btn ghost small danger-text', type: 'button', onClick: async () => { ok(await sb.from('pedidos_compra').update({ status: 'CANCELADO' }).eq('id', p.id)); toast('Pedido cancelado.', 'ok'); fechar(); recarregar(); } }, 'Cancelar pedido') : null);
    tot();
  }
  desenhar();
  fechar = drawer(ped ? `Pedido ${ped.numero || '#' + ped.id}` : 'Novo pedido de compra', corpo);
}

function whatsapp(cad, p) {
  const f = cad.forn.find((x) => x.id === p.fornecedor_id) || {};
  const itens = (p.pedido_compra_itens || p.itens || []).map((i) => { const ins = cad.insMap.get(i.insumo_id); return `• ${num(i.quantidade)} ${ins?.unidade || ''} – ${ins?.nome || ''}`; }).join('\n');
  const txt = `Olá${f.nome ? ', ' + f.nome : ''}! Pedido ${p.numero || ''} da Pedacito ${lojaNome(p.loja)}:\n\n${itens}\n\n${p.previsao ? `Entrega: ${dataBR(p.previsao)}\n` : ''}Obrigado!`;
  const fone = String(f.whatsapp || f.telefone || '').replace(/\D/g, '');
  const area = h('textarea', { class: 'textarea', rows: 10, value: txt });
  drawer('Mensagem do pedido', h('div', { class: 'form-stack' }, area,
    h('div', { class: 'form-row' },
      h('button', { class: 'btn ghost', onClick: async () => { await navigator.clipboard.writeText(area.value); toast('Mensagem copiada.', 'ok'); } }, icon('copy'), 'Copiar'),
      h('a', { class: 'btn', target: '_blank', rel: 'noopener', href: `https://wa.me/${fone ? (fone.startsWith('55') ? fone : '55' + fone) : ''}?text=${encodeURIComponent(txt)}` }, 'Abrir no WhatsApp')),
    fone ? null : h('div', { class: 'muted', style: { fontSize: '13px' } }, 'Cadastre o WhatsApp do fornecedor para abrir direto na conversa.')));
}

function receber(cad, p, recarregar) {
  const itens = p.pedido_compra_itens.map((i) => ({ item_id: i.id, insumo_id: i.insumo_id, qtd: Number(i.quantidade) - (Number(i.qtd_recebida) || 0), preco: Number(i.preco_previsto) || 0 }));
  const f = cad.forn.find((x) => x.id === p.fornecedor_id) || {};
  const st = { nf: '', forma: f.forma_pagto || 'Boleto', conta: '', nParc: 1, parcelas: [] };
  const corpo = h('div', { class: 'form-stack' });
  let fechar;
  const total = () => itens.reduce((s, i) => s + (Number(i.qtd) || 0) * (Number(i.preco) || 0), 0);
  function gerarParcelas() {
    const t = total(); const n = Math.max(1, st.nParc); const base = Math.floor((t / n) * 100) / 100;
    st.parcelas = Array.from({ length: n }, (_, k) => { const d = new Date(); d.setDate(d.getDate() + 28 * (k + 1)); return { valor: k === n - 1 ? Math.round((t - base * (n - 1)) * 100) / 100 : base, vencimento: d.toISOString().slice(0, 10), pago: st.forma !== 'Boleto' && n === 1 }; });
  }
  gerarParcelas();
  function desenhar() {
    const err = h('div');
    const forma = select(FORMAS, { onChange: (e) => { st.forma = e.target.value; gerarParcelas(); desenhar(); } }); forma.value = st.forma;
    const conta = select([{ value: '', label: '—' }, ...cad.contas.map((c) => ({ value: c.id, label: c.nome }))], { onChange: (e) => { st.conta = e.target.value; } }); conta.value = st.conta;
    const btn = h('button', { class: 'btn block', onClick: async () => {
      btn.disabled = true;
      try {
        const r = ok(await sb.rpc('receber_pedido', { p_pedido: p.id, p_itens: itens.map(({ item_id, qtd, preco }) => ({ item_id, qtd, preco })), p_nf: st.nf, p_parcelas: st.parcelas,
          p_forma: st.forma, p_conta: Number(st.conta) || null, p_responsavel: null }));
        toast(`Recebido: ${brl(r.total)} no estoque e ${r.parcelas} conta(s) a pagar lançada(s).`, 'ok'); fechar(); recarregar();
      } catch (e) { err.append(alertBox(e.message)); btn.disabled = false; }
    } }, icon('check'), 'Confirmar recebimento');
    corpo.replaceChildren(
      h('p', { class: 'muted', style: { margin: 0 } }, 'Confira o que chegou. Isso dá entrada no estoque, atualiza o custo dos insumos e lança as contas a pagar no financeiro.'),
      ...itens.map((it) => h('div', { class: 'item-line' },
        h('div', { style: { flex: 1 } }, h('b', {}, cad.insMap.get(it.insumo_id)?.nome || '?')),
        field('Qtd recebida', input({ inputMode: 'decimal', value: it.qtd, style: { width: '90px' }, onInput: (e) => { it.qtd = Number(e.target.value.replace(',', '.')) || 0; } })),
        field('Preço un. real', input({ inputMode: 'decimal', value: it.preco, style: { width: '100px' }, onInput: (e) => { it.preco = Number(e.target.value.replace(',', '.')) || 0; } })))),
      h('button', { class: 'btn ghost small', type: 'button', onClick: () => { gerarParcelas(); desenhar(); } }, 'Recalcular total e parcelas'),
      h('div', { class: 'alert info', style: { justifyContent: 'space-between' } }, h('span', {}, 'Total recebido'), h('b', {}, brl(total()))),
      field('Número da nota fiscal', input({ value: st.nf, placeholder: 'opcional', onInput: (e) => { st.nf = e.target.value; } })),
      h('div', { class: 'form-row' }, field('Forma de pagamento', forma), field('Conta / banco', conta)),
      field('Parcelas', (() => { const s = select(['1', '2', '3', '4', '5', '6'], { onChange: (e) => { st.nParc = Number(e.target.value); gerarParcelas(); desenhar(); } }); s.value = String(st.nParc); return s; })()),
      ...st.parcelas.map((pc, k) => h('div', { class: 'form-row' },
        field(`Parcela ${k + 1} – valor`, input({ inputMode: 'decimal', value: String(pc.valor).replace('.', ','), onInput: (e) => { pc.valor = Number(e.target.value.replace(/\./g, '').replace(',', '.')) || 0; } })),
        field('Vencimento', input({ type: 'date', value: pc.vencimento, onInput: (e) => { pc.vencimento = e.target.value; } })))),
      h('label', { class: 'check-inline' }, h('input', { type: 'checkbox', checked: st.parcelas.every((x) => x.pago), onChange: (e) => st.parcelas.forEach((x) => { x.pago = e.target.checked; }) }), 'Já foi pago'),
      err, btn);
  }
  desenhar();
  fechar = drawer(`Receber ${p.numero || '#' + p.id}`, corpo);
}

// ---------------------------------------------------------------- SUGESTÃO
async function sugestao(area, cad) {
  area.replaceChildren(loading('Calculando...'));
  const saldos = ok(await sb.from('estoque_saldo').select('*'));
  let loja = 'VILLA';
  function desenhar() {
    const lista = saldos.filter((s) => s.loja === loja && Number(s.estoque_minimo) > 0 && Number(s.saldo) <= Number(s.estoque_minimo) * 1.2)
      .map((s) => ({ ...s, sugerido: Math.max(Number(s.estoque_minimo) * 1.2, Number(s.estoque_minimo) + 1) - Number(s.saldo) }))
      .sort((a, b) => a.saldo / (a.estoque_minimo || 1) - b.saldo / (b.estoque_minimo || 1));
    const ls = select(LOJAS, { onChange: (e) => { loja = e.target.value; desenhar(); } }); ls.value = loja;
    area.replaceChildren(
      h('div', { class: 'filters', style: { marginBottom: '14px' } }, field('Loja', ls),
        h('div', { class: 'muted', style: { fontSize: '13px', alignSelf: 'center' } }, 'Insumos abaixo ou perto do estoque mínimo. A sugestão leva o estoque a 20% acima do mínimo.')),
      card({ title: `${lista.length} insumo(s) para repor` }, table([
        { label: 'Insumo', key: 'nome' }, { label: 'Categoria', key: 'categoria' },
        { label: 'Saldo', render: (s) => `${num(s.saldo)} ${s.unidade}`, right: true },
        { label: 'Mínimo', render: (s) => `${num(s.estoque_minimo)} ${s.unidade}`, right: true },
        { label: 'Comprar', render: (s) => h('b', {}, `${num(Math.ceil(s.sugerido))} ${s.unidade}`), right: true },
        { label: 'Custo est.', render: (s) => brl(Math.ceil(s.sugerido) * (Number(s.custo_unitario) || 0)), right: true },
        { label: 'Situação', render: (s) => h('span', { class: `badge ${s.status === 'ZERADO' ? 'danger' : s.status === 'CRITICO' ? 'warn' : ''}` }, s.status === 'ZERADO' ? 'Zerado' : s.status === 'CRITICO' ? 'Crítico' : 'Perto do mínimo') },
      ], lista, { maxHeight: false, emptyText: 'Tudo acima do mínimo. 🎉' })),
      h('p', { class: 'muted', style: { fontSize: '13px' } }, 'O saldo depende das entradas, saídas e contagens registradas. Para ficar preciso, faça contagens de estoque periódicas e cadastre o estoque mínimo dos insumos.'));
  }
  desenhar();
}

// ---------------------------------------------------------------- FORNECEDORES
async function fornecedores(area) {
  await paginaLista(area, {
    tabela: 'fornecedores', titulo: 'fornecedor', novoLabel: 'Novo fornecedor', ordem: ['nome', true],
    busca: ['nome', 'cnpj', 'contato', 'categoria'],
    filtros: [{ key: 'categoria', label: 'Categoria', opcoes: ['Hortifruti', 'Laticínios', 'Carnes e frios', 'Mercearia', 'Embalagens', 'Bebidas', 'Limpeza', 'Congelados', 'Serviços', 'Outros'] }],
    colunas: [
      { label: 'Fornecedor', render: (f) => h('div', {}, h('b', {}, f.nome), h('div', { class: 'muted', style: { fontSize: '12.5px' } }, [f.categoria, f.cnpj].filter(Boolean).join(' · '))) },
      { label: 'Contato', render: (f) => [f.contato, f.whatsapp || f.telefone].filter(Boolean).join(' · ') || '—' },
      { label: 'Entrega', key: 'dias_entrega' }, { label: 'Pagamento', render: (f) => [f.forma_pagto, f.prazo_pagto].filter(Boolean).join(' · ') || '—' },
      { label: 'Avaliação', render: (f) => (f.avaliacao ? '★'.repeat(f.avaliacao) : '—') },
      { label: 'Ativo', key: 'ativo', tipo: 'bool' },
    ],
    campos: [
      { key: 'nome', label: 'Nome', obrigatorio: true },
      { key: 'cnpj', label: 'CNPJ', largura: 'meia' },
      { key: 'categoria', label: 'Categoria', tipo: 'select', opcoes: ['Hortifruti', 'Laticínios', 'Carnes e frios', 'Mercearia', 'Embalagens', 'Bebidas', 'Limpeza', 'Congelados', 'Serviços', 'Outros'], largura: 'meia' },
      { key: 'contato', label: 'Pessoa de contato', largura: 'meia' },
      { key: 'whatsapp', label: 'WhatsApp', tipo: 'tel', largura: 'meia' },
      { key: 'telefone', label: 'Telefone', tipo: 'tel', largura: 'meia' },
      { key: 'email', label: 'E-mail', tipo: 'email', largura: 'meia' },
      { key: 'dias_entrega', label: 'Dias de entrega', placeholder: 'Ex.: seg, qua, sex', largura: 'meia' },
      { key: 'pedido_minimo', label: 'Pedido mínimo (R$)', tipo: 'money', largura: 'meia' },
      { key: 'forma_pagto', label: 'Forma de pagamento', tipo: 'select', opcoes: FORMAS, largura: 'meia' },
      { key: 'prazo_pagto', label: 'Prazo', placeholder: 'Ex.: 28 dias, semanal', largura: 'meia' },
      { key: 'pix', label: 'Chave PIX', largura: 'meia' },
      { key: 'taxa_boleto', label: 'Taxa de boleto (R$)', tipo: 'money', largura: 'meia', placeholder: 'Ex.: 3,50 — sugerida nas notas novas' },
      { key: 'avaliacao', label: 'Avaliação', tipo: 'stars', largura: 'meia' },
      { key: 'ativo', label: 'Situação', tipo: 'bool', texto: 'Fornecedor ativo' },
      { key: 'observacao', label: 'Observações', tipo: 'textarea' },
    ],
  });
}

// ---------------------------------------------------------------- COTAÇÕES
async function cotacoes(area, cad) {
  area.replaceChildren(loading('Carregando preços...'));
  const [cots, hist] = await Promise.all([
    sb.from('cotacoes').select('*').order('data', { ascending: false }).limit(3000).then(ok),
    sb.from('precos_historico').select('*').order('data', { ascending: false }).limit(5000).then(ok),
  ]);
  let insSel = null;
  const corpo = h('div');
  const escolher = combo({ options: cad.ins.map((i) => ({ value: i.id, label: i.nome, sub: i.categoria })), placeholder: 'Escolha um insumo para comparar preços…', onSelect: (o) => { insSel = o ? o.value : null; desenhar(); } });
  area.replaceChildren(h('div', { class: 'filters', style: { marginBottom: '14px' } }, h('div', { style: { minWidth: '320px' } }, field('Insumo', escolher)),
    h('div', { style: { marginLeft: 'auto' } }, h('button', { class: 'btn', onClick: () => novaCotacao() }, icon('plus'), 'Registrar cotação'))), corpo);

  function desenhar() {
    if (!insSel) {
      const ultimas = cots.slice(0, 50);
      corpo.replaceChildren(card({ title: 'Últimas cotações registradas' }, table([
        { label: 'Data', render: (c) => dataBR(c.data) }, { label: 'Insumo', render: (c) => cad.insMap.get(c.insumo_id)?.nome || '—' },
        { label: 'Fornecedor', render: (c) => cad.fornNome.get(c.fornecedor_id) || '—' }, { label: 'Preço', render: (c) => brl(c.preco), right: true }, { label: 'Obs.', key: 'observacao' },
      ], ultimas, { maxHeight: false, emptyText: 'Nenhuma cotação ainda. Registre os preços que os fornecedores passarem para comparar.' })));
      return;
    }
    const ins = cad.insMap.get(insSel);
    const minhas = cots.filter((c) => c.insumo_id === insSel);
    const porForn = new Map(); for (const c of minhas) if (!porForn.has(c.fornecedor_id)) porForn.set(c.fornecedor_id, c);
    const ranking = [...porForn.values()].sort((a, b) => a.preco - b.preco);
    const compras = hist.filter((x) => x.insumo_id === insSel && x.origem === 'compra').slice(0, 12);
    corpo.replaceChildren(h('div', { class: 'grid g2' },
      card({ title: `Melhor preço por fornecedor – ${ins.nome}`, desc: 'Última cotação de cada um' }, table([
        { label: '#', render: (c) => String(ranking.indexOf(c) + 1) }, { label: 'Fornecedor', render: (c) => cad.fornNome.get(c.fornecedor_id) },
        { label: 'Preço', render: (c) => h('b', { style: { color: ranking[0] === c ? 'var(--revenue)' : '' } }, brl(c.preco)), right: true },
        { label: 'Data', render: (c) => dataBR(c.data) }, { label: 'Validade', render: (c) => dataBR(c.validade) },
      ], ranking, { maxHeight: false, emptyText: 'Sem cotações para este insumo.' })),
      card({ title: 'Preços pagos nas compras', desc: `Custo atual de referência: ${ins.custo_unitario ? brl(ins.custo_unitario) : '—'} / ${ins.unidade}` }, table([
        { label: 'Data', render: (c) => dataBR(c.data) }, { label: 'Preço pago', render: (c) => brl(c.preco), right: true },
      ], compras, { maxHeight: false, emptyText: 'Sem compras registradas deste insumo.' }))));
  }
  function novaCotacao() {
    const c = { insumo_id: insSel, fornecedor_id: null, preco: null, data: hojeISO(), validade: null, observacao: '' };
    const err = h('div');
    const sI = select([{ value: '', label: 'Selecione' }, ...cad.ins.map((i) => ({ value: i.id, label: i.nome }))], { onChange: (e) => { c.insumo_id = Number(e.target.value); } }); sI.value = c.insumo_id || '';
    const sF = select([{ value: '', label: 'Selecione' }, ...cad.forn.map((f) => ({ value: f.id, label: f.nome }))], { onChange: (e) => { c.fornecedor_id = Number(e.target.value); } });
    let fechar;
    const form = h('form', { class: 'form-stack', onSubmit: async (e) => {
      e.preventDefault(); err.replaceChildren();
      if (!c.insumo_id || !c.fornecedor_id || !(c.preco > 0)) return err.append(alertBox('Preencha insumo, fornecedor e preço.'));
      try { const novo = ok(await sb.from('cotacoes').insert(c).select().single()); cots.unshift(novo); toast('Cotação registrada.', 'ok'); fechar(); insSel = c.insumo_id; desenhar(); } catch (ex) { err.append(alertBox(ex.message)); }
    } }, field('Insumo *', sI), field('Fornecedor *', sF),
    h('div', { class: 'form-row' },
      field('Preço por unidade (R$) *', input({ inputMode: 'decimal', onInput: (e) => { c.preco = Number(e.target.value.replace(/\./g, '').replace(',', '.')) || null; } })),
      field('Data', input({ type: 'date', value: c.data, onInput: (e) => { c.data = e.target.value; } }))),
    field('Válida até', input({ type: 'date', onInput: (e) => { c.validade = e.target.value || null; } })),
    field('Observação', input({ placeholder: 'Ex.: caixa com 12, frete grátis acima de R$ 300', onInput: (e) => { c.observacao = e.target.value; } })),
    err, h('button', { class: 'btn block', type: 'submit' }, 'Salvar cotação'));
    fechar = drawer('Registrar cotação', form);
  }
  desenhar();
}
