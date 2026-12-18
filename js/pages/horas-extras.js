// Calculadora de hora extra e freelancer: horário de entrada e saída × valor da hora = quanto pagar.
// A lista fica guardada neste aparelho até você limpar (não vai para o banco).
import { sb } from '../api.js';
import { h, icon, brl, num, card, kpi, field, input, select, seg, combo, toast, hojeISO, diaSemana, dataBR, parseNum, empty } from '../ui.js';
import { pageHeader } from './_painel.js';

const CHAVE = 'pedacito:horas-extras';
// Valores da hora (dez/2026). Freelancer: sábado e domingo é fim de semana.
const TIPOS = [
  { value: 'Hora extra', label: 'Hora extra', valor: 17.49 },
  { value: 'Folga trabalhada', label: 'Folga trabalhada', valor: 23.33 },
  { value: 'Freelancer semana', label: 'Freela (semana)', valor: 12 },
  { value: 'Freelancer fim de semana', label: 'Freela (fim de semana)', valor: 15 },
];
const valorDo = (tipo) => TIPOS.find((t) => t.value === tipo)?.valor || 0;
const fimDeSemana = (iso) => { if (!iso) return false; const [y, m, d] = iso.split('-').map(Number); const w = new Date(y, m - 1, d).getDay(); return w === 0 || w === 6; };
const virgula = (v) => v.toFixed(2).replace('.', ',');
const ler = (k, padrao) => { try { return JSON.parse(localStorage.getItem(k)) ?? padrao; } catch { return padrao; } };
const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento: segue só na tela */ } };

const minutos = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
// Tempo trabalhado; se a saída for antes da entrada, passou da meia-noite.
export function calcular({ entrada, saida, intervalo = 0, valorHora = 0 }) {
  const a = minutos(entrada); const b = minutos(saida);
  if (a == null || b == null) return null;
  const virou = b <= a;
  const total = (virou ? b + 1440 : b) - a - (Number(intervalo) || 0);
  const mins = Math.max(0, total);
  return { mins, horas: mins / 60, virou, valor: Math.round((mins / 60) * (Number(valorHora) || 0) * 100) / 100 };
}
export const duracao = (mins) => `${Math.floor(mins / 60)}h${String(Math.round(mins % 60)).padStart(2, '0')}`;

export async function render(main) {
  pageHeader(main, { title: 'Hora extra e freelancer', sub: 'Coloque o horário que a pessoa trabalhou e veja quanto pagar' });

  let lista = ler(CHAVE, []);
  const { data: func } = await sb.from('funcionarios').select('nome,ativo').order('nome').then((r) => r, () => ({ data: [] }));
  const nomes = (func || []).filter((f) => f.ativo).map((f) => ({ value: f.nome, label: f.nome }));

  const f = { nome: '', tipo: 'Hora extra', data: hojeISO(), entrada: '', saida: '', intervalo: '', valorHora: virgula(valorDo('Hora extra')) };

  // ---------- Formulário ----------
  const inpData = input({ type: 'date', value: f.data, onInput: (e) => { f.data = e.target.value; if (/^Freelancer/.test(f.tipo)) escolherTipo(fimDeSemana(f.data) ? 'Freelancer fim de semana' : 'Freelancer semana'); atualizar(); } });
  const inpEntrada = input({ type: 'time', onInput: (e) => { f.entrada = e.target.value; atualizar(); } });
  const inpSaida = input({ type: 'time', onInput: (e) => { f.saida = e.target.value; atualizar(); } });
  const inpIntervalo = select([{ value: '', label: 'Sem intervalo' }, { value: '15', label: '15 min' }, { value: '30', label: '30 min' }, { value: '60', label: '1 hora' }, { value: '90', label: '1h30' }, { value: '120', label: '2 horas' }],
    { onChange: (e) => { f.intervalo = e.target.value; atualizar(); } });
  const inpValor = input({ inputmode: 'decimal', value: f.valorHora, onInput: (e) => { f.valorHora = e.target.value; atualizar(); } });
  const escolherNome = (nome) => {
    f.nome = (nome || '').trim();
    atualizar();
  };
  const campoNome = combo({ options: nomes, placeholder: 'Nome do colaborador ou freelancer', onSelect: (o) => escolherNome(o?.label), onCreate: (t) => { campoNome.setValue(t); escolherNome(t); }, createLabel: 'Usar o nome' });
  campoNome.querySelector('input').addEventListener('change', (e) => escolherNome(e.target.value));

  const segTipo = h('div', { class: 'calc-tipos' });
  function escolherTipo(tipo) {
    f.tipo = tipo; f.valorHora = virgula(valorDo(tipo)); inpValor.value = f.valorHora;
    segTipo.replaceChildren(seg(TIPOS, tipo, (v) => {
      // freela: o dia escolhido decide se é semana ou fim de semana
      if (/^Freelancer/.test(v)) v = fimDeSemana(f.data) ? 'Freelancer fim de semana' : 'Freelancer semana';
      escolherTipo(v); atualizar();
    }, { compact: true }));
  }
  escolherTipo(f.tipo);
  const resultado = h('div', { class: 'calc-resultado' });
  const areaLista = h('div', { class: 'lista-pagamento' });
  const btnAdd = h('button', { class: 'btn block', onClick: adicionar }, icon('plus'), 'Adicionar à lista de pagamento');

  function atualizar() {
    const r = calcular({ entrada: f.entrada, saida: f.saida, intervalo: f.intervalo, valorHora: parseNum(f.valorHora) });
    btnAdd.disabled = !r || !r.mins || !parseNum(f.valorHora) || !f.nome;
    if (!r) { resultado.replaceChildren(h('div', { class: 'muted' }, 'Preencha a entrada e a saída para calcular.')); return; }
    const vh = parseNum(f.valorHora);
    resultado.replaceChildren(
      h('div', { class: 'calc-conta' }, `${duracao(r.mins)} (${num(r.horas)} h) × ${brl(vh)}`),
      h('div', { class: 'calc-total tabular' }, brl(r.valor)),
      h('div', { class: 'muted' }, [f.nome || 'Sem nome', f.tipo, f.data ? `${diaSemana(f.data)}, ${dataBR(f.data)}` : null].filter(Boolean).join(' · ')),
      r.virou ? h('div', { class: 'alert warn', style: { marginTop: '10px' } }, `A saída é antes da entrada, então contei como se tivesse passado da meia-noite (${f.entrada} até ${f.saida} do dia seguinte).`) : null,
      r.horas > 12 ? h('div', { class: 'alert warn', style: { marginTop: '10px' } }, `Deu ${duracao(r.mins)} de trabalho. Confira o horário de saída antes de pagar.`) : null);
  }

  function adicionar() {
    const vh = parseNum(f.valorHora);
    const r = calcular({ entrada: f.entrada, saida: f.saida, intervalo: f.intervalo, valorHora: vh });
    if (!r || !f.nome) return;
    lista.push({ id: Date.now(), nome: f.nome, tipo: f.tipo, data: f.data, entrada: f.entrada, saida: f.saida, intervalo: Number(f.intervalo) || 0, valorHora: vh, mins: r.mins, valor: r.valor });
    gravar(CHAVE, lista);
    toast(`${f.nome}: ${brl(r.valor)} adicionado.`, 'ok');
    // mantém nome, tipo e valor (para lançar outro dia da mesma pessoa); limpa os horários
    f.entrada = ''; f.saida = ''; inpEntrada.value = ''; inpSaida.value = '';
    atualizar(); desenharLista();
  }

  main.append(h('div', { class: 'grid calc-grid' },
    card({ title: 'Calcular', desc: 'O valor da hora vem pelo tipo e pode ser ajustado. Saída depois da meia-noite também funciona.' },
      h('div', { class: 'form-stack' },
        field('Pessoa', campoNome),
        field('Tipo', segTipo),
        h('div', { class: 'muted', style: { fontSize: '12.5px', marginTop: '-6px' } }, 'Hora extra R$ 17,49 · Folga trabalhada R$ 23,33 · Freela R$ 12 na semana e R$ 15 no sábado e domingo'),
        h('div', { class: 'form-row' }, field('Dia', inpData), field('Valor da hora (R$)', inpValor)),
        h('div', { class: 'form-row' }, field('Entrou às', inpEntrada), field('Saiu às', inpSaida)),
        field('Intervalo (descontado)', inpIntervalo),
        resultado, btnAdd)),
    areaLista));

  // ---------- Lista de pagamento ----------
  function textoResumo() {
    const porPessoa = agrupar();
    const linhas = ['*Pagamentos de hora extra / freelancer*', ''];
    for (const p of porPessoa) {
      linhas.push(`*${p.nome}* (${p.tipo}): ${brl(p.valor)}`);
      for (const x of p.itens) linhas.push(`  ${dataBR(x.data)} ${diaSemana(x.data).split('-')[0]}: ${x.entrada}–${x.saida}${x.intervalo ? ` (−${x.intervalo} min)` : ''} = ${duracao(x.mins)} × ${brl(x.valorHora)} = ${brl(x.valor)}`);
      linhas.push('');
    }
    linhas.push(`*Total: ${brl(lista.reduce((s, x) => s + x.valor, 0))}*`);
    return linhas.join('\n');
  }
  function agrupar() {
    const m = new Map();
    for (const x of [...lista].sort((a, b) => (a.data || '').localeCompare(b.data || ''))) {
      const k = x.nome;
      if (!m.has(k)) m.set(k, { nome: x.nome, tipo: x.tipo, itens: [], valor: 0, mins: 0 });
      const p = m.get(k); p.itens.push(x); p.valor += x.valor; p.mins += x.mins;
      if (p.tipo !== x.tipo) p.tipo = 'Hora extra e freelancer';
    }
    return [...m.values()].sort((a, b) => b.valor - a.valor);
  }
  function desenharLista() {
    const grupos = agrupar();
    const total = lista.reduce((s, x) => s + x.valor, 0);
    const acoes = lista.length ? h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
      h('button', { class: 'btn ghost small', onClick: async () => { try { await navigator.clipboard.writeText(textoResumo()); toast('Resumo copiado. É só colar no WhatsApp.', 'ok'); } catch { toast('Não consegui copiar neste aparelho.', 'error'); } } }, icon('clipboard'), 'Copiar resumo'),
      h('a', { class: 'btn ghost small', href: `https://wa.me/?text=${encodeURIComponent(textoResumo())}`, target: '_blank', rel: 'noopener' }, 'WhatsApp'),
      h('button', { class: 'btn danger-text small', onClick: () => { if (!confirm('Limpar toda a lista de pagamento?')) return; lista = []; gravar(CHAVE, lista); desenharLista(); } }, icon('trash'), 'Limpar')) : null;
    areaLista.replaceChildren(
      h('div', { class: 'grid g2', style: { marginBottom: '16px' } },
        kpi({ label: 'Total a pagar', value: brl(total), tone: 'expense', hint: `${grupos.length} pessoa${grupos.length === 1 ? '' : 's'}` }),
        kpi({ label: 'Horas na lista', value: duracao(lista.reduce((s, x) => s + x.mins, 0)), tone: 'info' })),
      card({ title: 'Lista de pagamento', desc: 'Fica salva neste aparelho até você limpar.', actions: acoes },
        grupos.length ? h('div', { class: 'form-stack' }, grupos.map((p) => h('div', { class: 'calc-pessoa' },
          h('div', { class: 'calc-pessoa-head' },
            h('div', {}, h('b', {}, p.nome), h('div', { class: 'muted', style: { fontSize: '12.5px' } }, `${p.tipo} · ${duracao(p.mins)}`)),
            h('b', { class: 'tabular' }, brl(p.valor))),
          p.itens.map((x) => h('div', { class: 'calc-linha' },
            h('div', {}, h('div', {}, `${diaSemana(x.data).split('-')[0]}, ${dataBR(x.data)}`), h('div', { class: 'muted', style: { fontSize: '12.5px' } }, `${x.entrada} às ${x.saida}${x.intervalo ? ` · −${x.intervalo} min` : ''} · ${duracao(x.mins)} × ${brl(x.valorHora)}`)),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '4px' } },
              h('span', { class: 'tabular' }, brl(x.valor)),
              h('button', { class: 'btn danger-text small', title: 'Remover', 'aria-label': 'Remover', onClick: () => { lista = lista.filter((y) => y.id !== x.id); gravar(CHAVE, lista); desenharLista(); } }, icon('trash')))))))) : empty('Nenhum pagamento na lista ainda.')));
  }

  atualizar(); desenharLista();
}
