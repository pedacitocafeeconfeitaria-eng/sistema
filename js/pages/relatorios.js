// Relatórios: benchmarking de mercado e outros relatórios gerados pelos agentes do Claude.
// Lista (#/gestao/relatorios) e leitura (#/gestao/relatorios/ID). O texto vem em markdown
// e é montado como elementos da página (nunca como HTML cru).
import { sb } from '../api.js';
import { h, card, table, loading, alertBox, empty, dataBR } from '../ui.js';
import { pageHeader } from './_painel.js';

const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

export async function render(main, { match }) {
  const id = match && match[1];
  if (id) return detalhe(main, id);
  pageHeader(main, { title: 'Relatórios', sub: 'Benchmarking de mercado e outros relatórios, do mais recente ao mais antigo' });
  const area = h('div', {}, loading('Carregando relatórios...'));
  main.append(area);
  try {
    const rows = await sb.from('relatorios').select('id,tipo,titulo,data_ref,resumo').order('data_ref', { ascending: false }).order('id', { ascending: false }).then(ok);
    if (!rows.length) { area.replaceChildren(empty('Nenhum relatório ainda. O benchmarking semanal entra aqui toda segunda-feira.')); return; }
    const [ultimo, ...antigos] = rows;
    area.replaceChildren(
      card({ title: ultimo.titulo, desc: `${ultimo.tipo} · ${dataBR(ultimo.data_ref)} · mais recente`, actions: h('a', { class: 'btn small', href: `/gestao/relatorios/${ultimo.id}`, 'data-link': true }, 'Abrir relatório') },
        ultimo.resumo ? h('p', { class: 'rel-resumo' }, ultimo.resumo) : null),
      antigos.length ? h('div', { style: { marginTop: '16px' } }, card({ title: 'Relatórios anteriores' }, table([
        { label: 'Data', render: (r) => dataBR(r.data_ref) },
        { label: 'Relatório', render: (r) => h('a', { href: `/gestao/relatorios/${r.id}`, 'data-link': true }, r.titulo) },
        { label: 'Tipo', key: 'tipo' },
      ], antigos))) : null);
  } catch (e) { area.replaceChildren(alertBox(e.message)); }
}

async function detalhe(main, id) {
  const area = h('div', {}, loading('Abrindo relatório...'));
  main.append(area);
  try {
    const r = await sb.from('relatorios').select('*').eq('id', id).maybeSingle().then(ok);
    area.remove();
    if (!r) { main.append(alertBox('Relatório não encontrado.', 'warn')); return; }
    pageHeader(main, { title: r.titulo, sub: `${r.tipo} · ${dataBR(r.data_ref)}`, actions: [
      h('a', { class: 'btn ghost small', href: '/gestao/relatorios', 'data-link': true }, '← Todos os relatórios'),
      r.link_doc ? h('a', { class: 'btn small', href: r.link_doc, target: '_blank', rel: 'noopener' }, 'Versão completa') : null,
    ] });
    main.append(h('div', { class: 'card rel-doc' }, markdown(r.conteudo || '')));
  } catch (e) { area.replaceChildren(alertBox(e.message)); }
}

// ---------- markdown simples → elementos (títulos, listas, tarefas, tabelas, negrito, links) ----------
function inline(txt) {
  const out = [];
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
  let last = 0, m;
  while ((m = re.exec(txt))) {
    if (m.index > last) out.push(txt.slice(last, m.index));
    if (m[1] != null) out.push(h('b', {}, inline(m[1])));
    else out.push(h('a', { href: m[3], target: '_blank', rel: 'noopener' }, m[2]));
    last = re.lastIndex;
  }
  if (last < txt.length) out.push(txt.slice(last));
  return out;
}

const linhaTabela = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function markdown(src) {
  const linhas = String(src).replace(/\r/g, '').split('\n');
  const frag = h('div', { class: 'md' });
  let i = 0;
  while (i < linhas.length) {
    const l = linhas[i];
    if (!l.trim()) { i++; continue; }
    const t = l.match(/^(#{1,4})\s+(.*)/);
    if (t) { frag.append(h(`h${Math.min(Math.max(t[1].length, 2), 5)}`, {}, inline(t[2]))); i++; continue; }
    if (/^\s*\|/.test(l) && linhas[i + 1] && /^\s*\|?\s*:?-{3,}/.test(linhas[i + 1])) {
      const cab = linhaTabela(l); i += 2;
      const corpo = [];
      while (i < linhas.length && /^\s*\|/.test(linhas[i])) corpo.push(linhaTabela(linhas[i++]));
      frag.append(h('div', { class: 'table-wrap' }, h('table', { class: 'tbl cards' },
        h('thead', {}, h('tr', {}, cab.map((c) => h('th', {}, inline(c))))),
        h('tbody', {}, corpo.map((row) => h('tr', {}, cab.map((c, k) => h('td', { 'data-label': c }, inline(row[k] || '')))))))));
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      const ordenada = /^\s*\d+\./.test(l);
      const lista = h(ordenada ? 'ol' : 'ul', {});
      while (i < linhas.length && /^\s*([-*]|\d+\.)\s+/.test(linhas[i])) {
        let item = linhas[i++].replace(/^\s*([-*]|\d+\.)\s+/, '');
        const tarefa = item.match(/^\[( |x)\]\s+(.*)/i);
        if (tarefa) lista.append(h('li', { class: 'tarefa' }, h('input', { type: 'checkbox', checked: tarefa[1].toLowerCase() === 'x', disabled: true }), ' ', inline(tarefa[2])));
        else lista.append(h('li', {}, inline(item)));
      }
      frag.append(lista);
      continue;
    }
    const par = [linhas[i++].trim()];
    while (i < linhas.length && linhas[i].trim() && !/^(#{1,4}\s|\s*\||\s*([-*]|\d+\.)\s+)/.test(linhas[i])) par.push(linhas[i++].trim());
    frag.append(h('p', {}, inline(par.join(' '))));
  }
  return frag;
}
