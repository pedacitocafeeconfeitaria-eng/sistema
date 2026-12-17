// Moldura comum dos formulários públicos.
import { h, brand, icon } from '../ui.js';
import { api, sessaoEquipe } from '../api.js';

// "Você: Ana · Trocar pessoa" — quem está identificado pelo PIN neste aparelho
export function quemBar() {
  const s = sessaoEquipe.get();
  if (!s) return null;
  return h('div', { class: 'quem-bar' }, h('span', {}, 'Você: ', h('b', {}, s.nome)),
    h('button', { class: 'link-btn', onClick: async () => { await api.post('/api/public/sair').catch(() => {}); window.dispatchEvent(new Event('pedacito:pin')); } }, 'Não é você? Trocar'));
}
export const nomeSessao = () => sessaoEquipe.get()?.nome || '';

export function publicLayout(root, { title, subtitle }) {
  const body = h('div', { class: 'public-body' });
  root.append(h('div', { class: 'public' },
    h('header', { class: 'public-hero' }, h('div', { class: 'inner' },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' } },
        brand(), h('a', { class: 'back', href: '/', 'data-link': true }, '← Início')),
      h('h1', {}, title), subtitle ? h('p', {}, subtitle) : null, quemBar())),
    body));
  return body;
}

export function successCard(title, text, onNew, extra) {
  return h('div', { class: 'card' }, h('div', { class: 'success-box' },
    h('div', { class: 'success-icon' }, icon('check')),
    h('h2', { style: { fontSize: '22px' } }, title),
    text ? h('p', { class: 'muted', style: { margin: 0, maxWidth: '440px' } }, text) : null,
    extra || null,
    h('button', { class: 'btn', onClick: onNew, style: { marginTop: '8px' } }, 'Novo registro')));
}

export const LOJAS = ['Villa Schlosser', 'Souza Cruz'];
export const TURNOS = ['Manhã', 'Tarde'];
export const TIPOS = ['Doce', 'Salgado', 'Bebida', 'Bolo Inteiro', 'Cuca Inteira'];

// Lembra o nome e a loja de quem preencheu por último neste aparelho.
export const lembrar = {
  get: () => { try { return JSON.parse(localStorage.getItem('pedacito.form') || '{}'); } catch { return {}; } },
  set: (o) => { try { localStorage.setItem('pedacito.form', JSON.stringify({ ...lembrar.get(), ...o })); } catch { /* sem espaço */ } },
};

// Rascunho automático: guarda o que foi preenchido neste aparelho até o envio dar certo.
// ler() devolve o estado a salvar; aplicar(dados) devolve-o à tela. Escuta qualquer digitação ou toque dentro de `alvo`.
export function rascunhoAuto(chave, alvo, { ler, aplicar, temConteudo }) {
  const k = `pedacito.rascunho.${chave}`;
  let pausado = false;
  const guardar = () => {
    if (pausado) return;
    try {
      const d = ler();
      if (d == null) return; // tela sem formulário aberto (ex.: aba Agenda): não mexe no rascunho
      if (temConteudo(d)) localStorage.setItem(k, JSON.stringify({ d, ts: Date.now() }));
      else localStorage.removeItem(k);
    } catch { /* sem espaço no aparelho */ }
  };
  for (const ev of ['input', 'change', 'click']) alvo.addEventListener(ev, () => setTimeout(guardar, 0));
  let ts = null;
  try {
    const s = JSON.parse(localStorage.getItem(k) || 'null');
    if (s && s.d && temConteudo(s.d)) { aplicar(s.d); ts = s.ts; }
  } catch { /* rascunho inválido: ignora */ }
  return {
    restaurado: ts,
    aviso: () => {
      if (!ts) return null;
      const d = new Date(ts); const p = (n) => String(n).padStart(2, '0');
      return h('div', { class: 'alert info rascunho-aviso' }, `Recuperamos o que você estava preenchendo em ${p(d.getDate())}/${p(d.getMonth() + 1)} às ${p(d.getHours())}:${p(d.getMinutes())}. Confira e envie quando terminar.`);
    },
    // só chamar depois que o servidor confirmou o envio
    limpar: () => { pausado = true; ts = null; try { localStorage.removeItem(k); } catch { /* ignora */ } setTimeout(() => { pausado = false; }, 50); },
  };
}
