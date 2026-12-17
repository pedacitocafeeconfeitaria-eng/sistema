// Cozinha: registro de produção e de desperdício (substitui cozinhapedacito.lovable.app).
import { api } from '../api.js';
import { h, card, field, input, select, seg, combo, toast, brl, hojeISO, diaSemana, parseNum, icon, alertBox } from '../ui.js';
import { publicLayout, successCard, LOJAS, TURNOS, lembrar, nomeSessao } from './_public.js';

const CATEGORIAS = ['Doce', 'Salgado', 'Bolo Inteiro', 'Cuca Inteira'];

// Rascunho: o que foi preenchido fica guardado no aparelho até o envio dar certo.
const CHAVE = 'pedacito.cozinha.rascunho';
const rascunho = {
  get: () => { try { return JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch { return null; } },
  set: (st) => { try { localStorage.setItem(CHAVE, JSON.stringify({ tipo: st.tipo, data: st.data, loja: st.loja, turno: st.turno, itens: st.itens, ts: Date.now() })); } catch { /* sem espaço */ } },
  limpar: () => { try { localStorage.removeItem(CHAVE); } catch { /* ignora */ } },
};
const temConteudo = (itens) => (itens || []).some((it) => it.produto || it.quantidade || it.observacao || it.motivo || it.valor);
const horaBR = (ts) => { const d = new Date(ts); const p = (n) => String(n).padStart(2, '0'); return `${p(d.getDate())}/${p(d.getMonth() + 1)} às ${p(d.getHours())}:${p(d.getMinutes())}`; };

export async function render(root) {
  const body = publicLayout(root, { title: 'Produção e Desperdício', subtitle: 'Selecione o tipo de registro e preencha os dados.' });
  const mem = lembrar.get();
  const st = { tipo: '', nome: nomeSessao() || mem.nome || '', data: hojeISO(), loja: mem.loja || '', turno: '', itens: [] };
  let produtos = [];
  let carregando = false;
  let restaurado = null;
  const r0 = rascunho.get();
  if (r0 && r0.tipo && temConteudo(r0.itens)) {
    Object.assign(st, { tipo: r0.tipo, data: r0.data || st.data, loja: r0.loja || st.loja, turno: r0.turno || '', itens: r0.itens });
    restaurado = { n: r0.itens.filter((it) => it.produto || it.quantidade).length, ts: r0.ts };
  }
  const guardar = () => { if (st.tipo && temConteudo(st.itens)) rascunho.set(st); else rascunho.limpar(); };

  let atualizaRodape = () => {};
  const novoItem = () => (st.tipo === 'producao' ? { categoria: '', produto: '', valorUnitario: 0, quantidade: '', observacao: '' } : { produto: '', quantidade: '', valor: '', motivo: '' });

  async function carregarProdutos(force = false) {
    carregando = true;
    draw();
    try {
      const r = await api.get(`/api/public/produtos-venda${force ? '?force=1' : ''}`);
      produtos = r.produtos;
      if (force) toast(`${produtos.length} produtos carregados.`, 'ok');
    } catch (e) {
      toast(e.message, 'error');
    }
    carregando = false;
    draw();
  }

  const content = h('div', { class: 'form-stack' });
  body.append(content);

  function draw() {
    content.replaceChildren(
      restaurado ? h('div', { class: 'alert info' }, `Recuperamos o registro que você estava preenchendo em ${horaBR(restaurado.ts)}. Confira e envie quando terminar.`) : null,
      card({}, h('div', { class: 'form-section-title' }, 'Tipo de registro'),
        seg([{ value: 'producao', label: 'Produção' }, { value: 'desperdicio', label: 'Desperdício' }], st.tipo, (v) => {
          if (v === st.tipo) return;
          if (temConteudo(st.itens) && !confirm('Trocar o tipo de registro apaga os produtos preenchidos. Continuar?')) return draw();
          st.tipo = v;
          st.itens = [novoItem()];
          guardar();
          if (v === 'producao' && !produtos.length) carregarProdutos();
          draw();
        })),
      st.tipo ? identificacao() : h('p', { class: 'muted', style: { textAlign: 'center' } }, 'Selecione o tipo de registro para continuar.'),
      st.tipo ? itensCard() : null,
      st.tipo ? enviar() : null);
  }

  function identificacao() {
    const loja = select([{ value: '', label: 'Selecione a loja' }, ...LOJAS], { onChange: (e) => { st.loja = e.target.value; guardar(); } });
    loja.value = st.loja;
    const turno = select([{ value: '', label: 'Selecione o turno' }, ...TURNOS], { onChange: (e) => { st.turno = e.target.value; guardar(); } });
    turno.value = st.turno;
    const dia = h('span', { class: 'cz-dia' }, diaSemana(st.data));
    return card({}, h('div', { class: 'form-section-title' }, 'Identificação'),
      h('div', { class: 'form-stack' },
        field('Nome', input({ value: st.nome, placeholder: 'Seu nome', readOnly: !!nomeSessao(), autocomplete: 'name', onInput: (e) => { st.nome = e.target.value; } })),
        h('div', { class: 'form-row cz-row3' },
          h('label', { class: 'field' }, h('span', {}, 'Data ', dia), input({ type: 'date', value: st.data, onChange: (e) => { st.data = e.target.value; dia.textContent = diaSemana(st.data); guardar(); } })),
          field('Loja', loja), field('Turno', turno))));
  }

  function itensCard() {
    const titulo = st.tipo === 'producao' ? 'Produção' : 'Desperdício';
    return card({},
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' } },
        h('div', { class: 'form-section-title', style: { margin: 0 } }, titulo),
        st.tipo === 'producao' ? h('button', { class: 'link-btn', type: 'button', disabled: carregando, onClick: () => carregarProdutos(true) }, carregando ? 'Carregando produtos...' : '↻ Atualizar produtos') : null),
      h('div', { class: 'form-stack' }, st.itens.map((it, i) => (st.tipo === 'producao' ? itemProducao(it, i) : itemDesperdicio(it, i)))),
      h('button', { class: 'btn ghost block', type: 'button', style: { marginTop: '14px', borderStyle: 'dashed' }, onClick: () => { st.itens.push(novoItem()); draw(); const cs = content.querySelectorAll('.item-card'); cs[cs.length - 1]?.scrollIntoView({ block: 'center', behavior: 'smooth' }); } }, icon('plus'), 'Adicionar produto'));
  }

  function cabecalhoItem(i) {
    return h('div', { class: 'item-head' }, `Produto #${i + 1}`,
      st.itens.length > 1 ? h('button', { class: 'btn danger-text small', type: 'button', onClick: () => { st.itens.splice(i, 1); guardar(); draw(); } }, 'Remover') : null);
  }

  function itemProducao(it, i) {
    const valor = input({ value: it.valorUnitario && it.quantidade ? brl(it.valorUnitario * parseNum(it.quantidade)) : '', readOnly: true, placeholder: 'Automático', tabIndex: -1 });
    const atualizaValor = () => { valor.value = it.valorUnitario && parseNum(it.quantidade) ? brl(it.valorUnitario * parseNum(it.quantidade)) : ''; atualizaRodape(); };
    // sem categoria escolhida, a busca mostra todos os produtos; a categoria é preenchida sozinha
    const lista = () => produtos.filter((p) => !it.categoria || p.tipo === it.categoria).map((p) => ({ value: p.produto, label: p.produto, sub: `${p.tipo} · ${brl(p.valor)}`, valor: p.valor, tipo: p.tipo }));
    const cb = combo({
      options: lista(), value: it.produto, disabled: carregando && !produtos.length,
      placeholder: carregando && !produtos.length ? 'Carregando produtos...' : 'Digite para buscar o produto',
      onSelect: (o) => { it.produto = o ? o.value : ''; it.valorUnitario = o ? o.valor : 0; if (o && !it.categoria) { it.categoria = o.tipo; cat.value = o.tipo; } atualizaValor(); guardar(); },
    });
    const cat = select([{ value: '', label: 'Todas as categorias' }, ...CATEGORIAS], { onChange: (e) => { it.categoria = e.target.value; it.produto = ''; it.valorUnitario = 0; guardar(); draw(); } });
    cat.value = it.categoria;
    const obsCampo = field('Observação (opcional)', input({ value: it.observacao, placeholder: 'Algum detalhe relevante', onInput: (e) => { it.observacao = e.target.value; guardar(); } }));
    const obsBtn = h('button', { class: 'link-btn cz-obs-btn', type: 'button', onClick: () => { obsBtn.replaceWith(obsCampo); obsCampo.querySelector('input').focus(); } }, '+ Adicionar observação');
    return h('div', { class: 'item-card' }, cabecalhoItem(i),
      field('Produto', cb),
      h('div', { class: 'form-row cz-row3' },
        field('Quantidade', input({ type: 'number', inputMode: 'decimal', min: '0', step: '0.01', value: it.quantidade, placeholder: '0', onInput: (e) => { it.quantidade = e.target.value; atualizaValor(); guardar(); } })),
        field('Valor (R$)', valor),
        field('Categoria', cat)),
      it.observacao ? obsCampo : obsBtn);
  }

  function itemDesperdicio(it, i) {
    return h('div', { class: 'item-card' }, cabecalhoItem(i),
      field('Produto', input({ value: it.produto, placeholder: 'Ex: Massa pão francês, Recheio bolo', onInput: (e) => { it.produto = e.target.value; guardar(); } })),
      h('div', { class: 'form-row' },
        field('Quantidade', input({ type: 'number', inputMode: 'decimal', min: '0', step: '0.01', value: it.quantidade, placeholder: '0', onInput: (e) => { it.quantidade = e.target.value; guardar(); atualizaRodape(); } })),
        field('Valor (R$) — opcional', input({ type: 'number', inputMode: 'decimal', min: '0', step: '0.01', value: it.valor, placeholder: '0,00', onInput: (e) => { it.valor = e.target.value; guardar(); atualizaRodape(); } }))),
      field('Motivo', input({ value: it.motivo, placeholder: 'Ex: Queimou, erro de preparo, sobra', onInput: (e) => { it.motivo = e.target.value; guardar(); } })));
  }

  function enviar() {
    const err = h('div');
    const rotulo = st.tipo === 'producao' ? 'Registrar produção' : 'Registrar desperdício';
    const resumo = h('div', { class: 'contagem-progresso' });
    const sub = h('div', { class: 'contagem-salvo' });
    atualizaRodape = () => {
      const preenchidos = st.itens.filter((it) => it.produto && parseNum(it.quantidade) > 0);
      const total = st.tipo === 'producao'
        ? preenchidos.reduce((a, it) => a + (it.valorUnitario || 0) * parseNum(it.quantidade), 0)
        : preenchidos.reduce((a, it) => a + parseNum(it.valor), 0);
      resumo.textContent = `${preenchidos.length} produto(s)${total ? ` · ${brl(total)}` : ''}`;
      sub.textContent = temConteudo(st.itens) ? 'Guardado neste aparelho até enviar' : 'Preencha os produtos acima';
    };
    const problema = () => {
      if (!st.nome.trim()) return 'Informe seu nome.';
      if (!st.loja) return 'Selecione a loja.';
      if (!st.turno) return 'Selecione o turno.';
      for (const [i, it] of st.itens.entries()) {
        if (!it.produto.trim()) return `Produto #${i + 1}: escolha o produto.`;
        if (!(parseNum(it.quantidade) > 0)) return `Produto #${i + 1}: informe a quantidade.`;
      }
      return '';
    };
    const btn = h('button', { class: 'btn coral contagem-salvar', type: 'button', onClick: async () => {
      err.replaceChildren();
      const p = problema();
      if (p) return err.append(alertBox(p));
      btn.disabled = true;
      btn.textContent = 'Enviando...';
      try {
        const url = st.tipo === 'producao' ? '/api/public/producao' : '/api/public/desperdicio-cozinha';
        await api.post(url, { nome: st.nome, data: st.data, loja: st.loja, turno: st.turno, produtos: st.itens });
        lembrar.set({ nome: st.nome, loja: st.loja });
        rascunho.limpar(); // só apaga depois que o servidor confirmou
        restaurado = null;
        content.replaceChildren(successCard(st.tipo === 'producao' ? 'Produção registrada!' : 'Desperdício registrado!', 'Os dados foram salvos no sistema.', () => { st.itens = [novoItem()]; draw(); }));
      } catch (e) {
        err.append(alertBox(`${e.message} O registro continua guardado neste aparelho; tente enviar de novo.`));
        btn.disabled = false;
        btn.textContent = rotulo;
      }
    } }, rotulo);
    atualizaRodape();
    return h('div', { class: 'contagem-rodape' }, err,
      h('div', { class: 'contagem-rodape-linha' }, h('div', { class: 'contagem-rodape-info' }, resumo, sub), btn));
  }

  draw();
  if (st.tipo === 'producao') carregarProdutos();
}
