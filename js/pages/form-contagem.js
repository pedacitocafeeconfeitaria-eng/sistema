// Contagem de estoque: a equipe conta o que tem na loja; o sistema ajusta o saldo.
// O que já foi digitado fica guardado no aparelho (rascunho por loja) até a contagem ser salva,
// para não perder nada se a tela recarregar ou o celular travar no meio da contagem.
import { api } from '../api.js';
import { h, card, field, input, select, toast, num, alertBox, loading, icon } from '../ui.js';
import { publicLayout, successCard, LOJAS, lembrar, nomeSessao } from './_public.js';

const chaveRascunho = (loja) => `pedacito.contagem.rascunho.${loja}`;
const rascunho = {
  get: (loja) => { try { return JSON.parse(localStorage.getItem(chaveRascunho(loja)) || 'null'); } catch { return null; } },
  set: (loja, contado, obs) => {
    try {
      if (!contado.size && !obs) localStorage.removeItem(chaveRascunho(loja));
      else localStorage.setItem(chaveRascunho(loja), JSON.stringify({ itens: Object.fromEntries(contado), obs, ts: Date.now() }));
    } catch { /* sem espaço no aparelho: segue sem rascunho */ }
  },
  limpar: (loja) => { try { localStorage.removeItem(chaveRascunho(loja)); } catch { /* ignora */ } },
};
const horaBR = (ts) => { const d = new Date(ts); const p = (n) => String(n).padStart(2, '0'); return `${p(d.getDate())}/${p(d.getMonth() + 1)} às ${p(d.getHours())}:${p(d.getMinutes())}`; };

export async function render(root) {
  const body = publicLayout(root, { title: 'Contagem de estoque', subtitle: 'Conte o que tem na loja e digite a quantidade de cada item.' });
  const mem = lembrar.get();
  const st = { nome: nomeSessao() || mem.nome || '', loja: mem.loja || '', q: '', cat: '', obs: '' };
  const contado = new Map();
  let itens = [];
  let restaurado = null; // { n, ts } quando um rascunho foi recuperado
  const content = h('div', { class: 'form-stack' });
  body.append(content);

  const guardar = () => rascunho.set(st.loja, contado, st.obs);

  async function carregar() {
    if (!st.loja) return desenhar();
    content.replaceChildren(loading('Carregando itens da loja...'));
    try { itens = (await api.get(`/api/public/saldos?loja=${encodeURIComponent(st.loja)}`)).itens; } catch (e) { toast(e.message, 'error'); }
    // recupera o que foi digitado antes nesta loja (só itens que ainda existem)
    contado.clear(); restaurado = null;
    const r = rascunho.get(st.loja);
    if (r) {
      const ids = new Set(itens.map((i) => String(i.insumo_id)));
      for (const [id, q] of Object.entries(r.itens || {})) {
        const item = itens.find((i) => String(i.insumo_id) === id);
        if (ids.has(id) && item) contado.set(item.insumo_id, q);
      }
      if (!st.obs && r.obs) st.obs = r.obs;
      if (contado.size) restaurado = { n: contado.size, ts: r.ts };
    }
    desenhar();
  }

  function desenhar() {
    const nome = input({ value: st.nome, placeholder: 'Seu nome', readOnly: !!nomeSessao(), autocomplete: 'name', onInput: (e) => { st.nome = e.target.value; } });
    const loja = select([{ value: '', label: 'Selecione' }, ...LOJAS], { onChange: (e) => { st.loja = e.target.value; st.obs = ''; carregar(); } });
    loja.value = st.loja;
    const cab = card({}, h('div', { class: 'form-row' }, field('Nome *', nome), field('Loja *', loja)));
    if (!st.loja) return content.replaceChildren(cab, h('p', { class: 'muted', style: { textAlign: 'center' } }, 'Escolha a loja para ver os itens.'));
    const catDe = (i) => i.categoria || 'Sem categoria';
    const cats = [...new Set(itens.map(catDe))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const lista = h('div', { class: 'contagem-lista' });
    const resumo = h('div', { class: 'contagem-progresso' });
    const barraFill = h('div', { class: 'contagem-barra-fill' });
    const salvo = h('div', { class: 'contagem-salvo' });
    const atualizaResumo = () => {
      resumo.textContent = `${contado.size} de ${itens.length} contados`;
      barraFill.style.width = itens.length ? `${Math.round((contado.size / itens.length) * 100)}%` : '0';
      salvo.textContent = contado.size ? 'Guardado neste aparelho até salvar' : 'Ainda nada contado';
    };
    const desenharLista = () => {
      const q = st.q.toLowerCase();
      const vis = itens.filter((i) => (!q || i.nome.toLowerCase().includes(q)) && (!st.cat || catDe(i) === st.cat));
      if (!vis.length) return lista.replaceChildren(h('p', { class: 'muted', style: { textAlign: 'center', padding: '16px 0' } }, 'Nenhum item encontrado. Confira a busca ou a categoria.'));
      const grupos = new Map();
      for (const i of vis) { const c = catDe(i); if (!grupos.has(c)) grupos.set(c, []); grupos.get(c).push(i); }
      const blocos = [];
      for (const c of [...grupos.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR'))) {
        const doGrupo = grupos.get(c);
        blocos.push(h('div', { class: 'contagem-grupo' }, h('span', {}, c), h('span', { class: 'contagem-grupo-n' }, `${doGrupo.length}`)));
        for (const i of doGrupo) {
          const linha = h('div', { class: `contagem-linha${contado.has(i.insumo_id) ? ' ok' : ''}` });
          const campo = input({ inputMode: 'decimal', enterkeyhint: 'next', 'aria-label': `Quantidade contada de ${i.nome} (${i.unidade})`,
            value: contado.has(i.insumo_id) ? String(contado.get(i.insumo_id)).replace('.', ',') : '', placeholder: '—', class: 'input contagem-campo',
            onInput: (e) => {
              const v = e.target.value.trim();
              if (v === '') contado.delete(i.insumo_id); else contado.set(i.insumo_id, Number(v.replace(',', '.')));
              linha.classList.toggle('ok', contado.has(i.insumo_id));
              atualizaResumo(); guardar();
            },
            onKeydown: (e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              const todos = [...lista.querySelectorAll('.contagem-campo')];
              const prox = todos[todos.indexOf(e.target) + 1];
              if (prox) { prox.focus(); prox.scrollIntoView({ block: 'center', behavior: 'smooth' }); } else e.target.blur();
            } });
          linha.append(
            h('div', { class: 'contagem-info' }, h('div', { class: 'contagem-nome' }, i.nome),
              h('div', { class: 'contagem-meta' }, `sistema: ${num(i.saldo)} ${i.unidade}`)),
            h('div', { class: 'contagem-qtd' }, campo, h('span', { class: 'contagem-un' }, i.unidade)));
          blocos.push(linha);
        }
      }
      lista.replaceChildren(...blocos);
    };
    const busca = input({ value: st.q, placeholder: 'Buscar item…', type: 'search', onInput: (e) => { st.q = e.target.value; desenharLista(); } });
    const cat = select([{ value: '', label: 'Todas' }, ...cats], { onChange: (e) => { st.cat = e.target.value; desenharLista(); } }); cat.value = st.cat;
    const err = h('div');
    const btn = h('button', { class: 'btn coral contagem-salvar', onClick: async () => {
      err.replaceChildren();
      if (!st.nome.trim()) { err.append(alertBox('Informe seu nome no topo da tela.')); return nome.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      if (!contado.size) return err.append(alertBox('Digite a quantidade de pelo menos um item.'));
      btn.disabled = true; btn.textContent = 'Salvando...';
      try {
        const r = await api.post('/api/public/contagem', { loja: st.loja, nome: st.nome, obs: st.obs, itens: [...contado].map(([insumo_id, quantidade]) => ({ insumo_id, quantidade })) });
        lembrar.set({ nome: st.nome, loja: st.loja });
        rascunho.limpar(st.loja); // só apaga o rascunho depois que o servidor confirmou
        st.obs = '';
        content.replaceChildren(successCard('Contagem salva!', `${r.itens} item(ns) contado(s). ${r.ajustes} saldo(s) foram corrigidos no sistema.`, () => { contado.clear(); carregar(); }));
      } catch (e) {
        // falhou: o rascunho continua guardado no aparelho
        err.append(alertBox(`${e.message} Sua contagem continua guardada neste aparelho; tente salvar de novo.`));
        btn.disabled = false; btn.replaceChildren(icon('check'), 'Salvar contagem');
      }
    } }, icon('check'), 'Salvar contagem');
    const avisoRascunho = restaurado && h('div', { class: 'alert info', style: { marginBottom: '12px' } },
      `Recuperamos ${restaurado.n} item(ns) que você já tinha contado em ${horaBR(restaurado.ts)}. É só continuar de onde parou.`);
    const barra = h('div', { class: 'contagem-rodape' },
      err,
      h('div', { class: 'contagem-rodape-linha' },
        h('div', { class: 'contagem-rodape-info' }, resumo, h('div', { class: 'contagem-barra' }, barraFill), salvo),
        btn));
    content.replaceChildren(cab,
      card({}, avisoRascunho,
        h('div', { class: 'alert info', style: { marginBottom: '12px' } }, 'Conte o que está fisicamente na loja. Deixe em branco o que não contou — só os itens preenchidos são ajustados.'),
        h('div', { class: 'form-row' }, field('Buscar', busca), field('Categoria', cat)), lista),
      card({}, field('Observação', input({ value: st.obs, placeholder: 'Ex.: contagem parcial da geladeira', onInput: (e) => { st.obs = e.target.value; guardar(); } }))),
      barra);
    desenharLista(); atualizaResumo();
  }
  carregar();
}
