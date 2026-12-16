// Assistente IA (Gemini): só para administradores. Só consulta dados, não altera nada.
import { sb } from '../api.js';
import { SUPABASE_URL } from '../config.js';
import { h, icon, toast } from '../ui.js';
import { pageHeader } from './_painel.js';

const CHAVE = 'pedacito_assistente_conversa';
const SUGESTOES = [
  'Como foi o faturamento das duas lojas nos últimos 30 dias?',
  'Tem algo que compramos demais nos últimos 60 dias?',
  'O que preciso comprar essa semana para a Villa?',
  'Analisa o DRE do mês passado.',
  'Quais contas vencem nos próximos 7 dias?',
];

// Texto simples com **negrito**, listas e quebras de linha
function formatar(txt) {
  const el = h('div', { class: 'ia-texto' });
  let lista = null;
  for (const linha of String(txt).split('\n')) {
    const item = linha.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/);
    const alvo = item ? (lista ||= el.appendChild(h('ul'))) : (lista = null, el);
    const p = h(item ? 'li' : 'p');
    String(item ? item[1] : linha).split(/(\*\*[^*]+\*\*)/).forEach((t) => {
      if (/^\*\*.*\*\*$/.test(t)) p.append(h('strong', {}, t.slice(2, -2))); else if (t) p.append(t.replace(/^#+\s*/, ''));
    });
    if (item || linha.trim()) alvo.append(p);
  }
  return el;
}

// Reduz a foto (até 1600px, JPEG) para mandar rápido
function lerFoto(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', 0.85);
      URL.revokeObjectURL(img.src);
      res({ mime: 'image/jpeg', base64: url.split(',')[1], url });
    };
    img.onerror = () => rej(new Error('Não consegui abrir essa imagem.'));
    img.src = URL.createObjectURL(file);
  });
}

export async function render(main, { session }) {
  if (session.user.role !== 'admin') { main.append(h('div', { class: 'alert warn' }, 'O assistente é só para administradores.')); return; }
  pageHeader(main, { title: 'Assistente IA', sub: 'Pergunte sobre vendas, compras, estoque, contas e DRE. Ele só consulta, não altera nada.' });

  let conversa = [];
  try { conversa = JSON.parse(sessionStorage.getItem(CHAVE) || '[]'); } catch { conversa = []; }
  const salvar = () => { try { sessionStorage.setItem(CHAVE, JSON.stringify(conversa.map(({ imagens, ...m }) => ({ ...m, fotos: imagens?.length || m.fotos || 0 })))); } catch { /* sem armazenamento */ } };

  const lista = h('div', { class: 'ia-msgs' });
  const fotos = [];
  const previa = h('div', { class: 'ia-previa' });
  const campo = h('textarea', { class: 'textarea ia-campo', rows: 1, placeholder: 'Escreva sua pergunta...' });
  const arquivo = h('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' } });
  const btnFoto = h('button', { class: 'btn ghost ia-btn-foto', type: 'button', title: 'Anexar foto', onClick: () => arquivo.click() }, icon('camera'), 'Foto');
  const btnEnviar = h('button', { class: 'btn', type: 'submit' }, 'Enviar');
  const form = h('form', { class: 'ia-form', onSubmit: (e) => { e.preventDefault(); enviar(); } }, previa, h('div', { class: 'ia-linha' }, btnFoto, campo, btnEnviar), arquivo);
  const limpar = h('button', { class: 'btn ghost small', onClick: () => { conversa = []; salvar(); desenhar(); } }, 'Nova conversa');
  main.querySelector('.topbar-actions')?.append(limpar);
  main.append(h('div', { class: 'card ia-card' }, lista, form));

  function bolha(m) {
    const minha = m.papel === 'user';
    const b = h('div', { class: `ia-msg ${minha ? 'eu' : 'ia'}${m.erro ? ' erro' : ''}` });
    (m.imagens || []).forEach((i) => b.append(h('img', { class: 'ia-foto', src: i.url, alt: 'Foto enviada' })));
    if (!m.imagens && m.fotos) b.append(h('div', { class: 'muted small' }, `📷 ${m.fotos} foto(s)`));
    b.append(minha ? h('div', { class: 'ia-texto' }, m.texto) : formatar(m.texto));
    return b;
  }
  function desenhar() {
    lista.replaceChildren();
    if (!conversa.length) {
      lista.append(h('div', { class: 'ia-vazio' },
        h('div', { class: 'muted' }, 'Experimente perguntar:'),
        h('div', { class: 'ia-sugestoes' }, SUGESTOES.map((s) => h('button', { class: 'chip', type: 'button', onClick: () => { campo.value = s; enviar(); } }, s)))));
    }
    conversa.forEach((m) => lista.append(bolha(m)));
    lista.scrollTop = lista.scrollHeight;
  }
  function desenharPrevia() {
    previa.replaceChildren(...fotos.map((f, i) => h('div', { class: 'ia-mini' }, h('img', { src: f.url, alt: '' }),
      h('button', { type: 'button', 'aria-label': 'Remover foto', onClick: () => { fotos.splice(i, 1); desenharPrevia(); } }, '✕'))));
  }
  arquivo.addEventListener('change', async () => {
    for (const f of arquivo.files) { try { fotos.push(await lerFoto(f)); } catch (e) { toast(e.message, 'error'); } }
    arquivo.value = ''; desenharPrevia();
  });
  campo.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); enviar(); } });
  campo.addEventListener('input', () => { campo.style.height = 'auto'; campo.style.height = Math.min(160, campo.scrollHeight) + 'px'; });

  let ocupado = false;
  async function enviar() {
    const texto = campo.value.trim();
    if (ocupado || (!texto && !fotos.length)) return;
    ocupado = true; btnEnviar.disabled = true;
    conversa.push({ papel: 'user', texto: texto || 'O que tem nesta foto?', imagens: fotos.splice(0) });
    campo.value = ''; campo.style.height = ''; desenharPrevia(); desenhar();
    const pensando = h('div', { class: 'ia-msg ia pensando' }, h('div', { class: 'spinner' }), 'Consultando o sistema...');
    lista.append(pensando); lista.scrollTop = lista.scrollHeight;
    try {
      const { data: { session: s } } = await sb.auth.getSession();
      const r = await fetch(`${SUPABASE_URL}/functions/v1/assistente`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s?.access_token}` },
        body: JSON.stringify({ mensagens: conversa.filter((m) => !m.erro).map((m) => ({ papel: m.papel, texto: m.texto, imagens: (m.imagens || []).map(({ mime, base64 }) => ({ mime, base64 })) })) }),
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok || out.erro) throw new Error(out.erro || (r.status === 404 ? 'O assistente ainda não foi instalado no Supabase.' : `Erro ${r.status}`));
      conversa.push({ papel: 'model', texto: out.texto });
    } catch (e) {
      conversa.push({ papel: 'model', texto: e.message || 'Não consegui responder agora.', erro: true });
    }
    // fotos ficam só na tela; na conversa salva vai só a contagem
    salvar(); desenhar();
    ocupado = false; btnEnviar.disabled = false; campo.focus();
  }
  desenhar();
}
