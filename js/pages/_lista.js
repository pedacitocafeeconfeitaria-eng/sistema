// Lista de compras: texto para WhatsApp e impressão (usado na gestão e no formulário da equipe).
import { h } from '../ui.js';

export const LS_FONE = 'pedacito.lista.whatsapp';
export function textoLista(itens, { titulo = 'Lista de compras – Pedacito' } = {}) {
  const pend = itens.filter((i) => !i.comprado);
  const grupos = [['VILLA', 'Villa Schlosser'], ['SOUZA_CRUZ', 'Souza Cruz'], [null, 'Sem loja']]
    .map(([l, nome]) => [nome, pend.filter((i) => (i.loja || null) === l)]).filter(([, g]) => g.length);
  const linhas = [`*${titulo}*`, new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })];
  for (const [nome, g] of grupos) {
    linhas.push('', `*${nome}* (${g.length} ${g.length === 1 ? 'item' : 'itens'})`);
    g.forEach((i) => linhas.push(`• ${i.item}${i.quantidade ? ' – ' + i.quantidade : ''}`));
  }
  if (!grupos.length) linhas.push('', 'Nada pendente na lista.');
  return linhas.join('\n');
}
export function linkWhatsApp(txt, fone) {
  const f = String(fone || '').replace(/\D/g, '');
  return `https://wa.me/${f ? (f.startsWith('55') ? f : '55' + f) : ''}?text=${encodeURIComponent(txt)}`;
}

export function imprimirLista(itens) {
  const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const pend = itens.filter((i) => !i.comprado);
  const bloco = (l, nome) => { const g = pend.filter((i) => i.loja === l); return g.length ? `<h2>${nome} <small>(${g.length})</small></h2><ul>${g.map((i) => `<li><span class="box"></span><b>${esc(i.item)}</b>${i.quantidade ? ' – ' + esc(i.quantidade) : ''}</li>`).join('')}</ul>` : ''; };
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Lista de compras – Pedacito</title><style>body{font-family:system-ui,Arial,sans-serif;margin:24px;color:#222}h1{font-size:20px;margin:0}p{color:#666;margin:4px 0 16px}h2{font-size:16px;border-bottom:1px solid #ccc;padding-bottom:4px;margin-top:20px}small{color:#888;font-weight:normal}ul{list-style:none;padding:0;margin:0}li{padding:6px 0;border-bottom:1px dotted #ddd;font-size:14px}.box{display:inline-block;width:12px;height:12px;border:1.5px solid #555;margin-right:10px;vertical-align:-1px}</style></head><body><h1>Lista de compras – Pedacito</h1><p>${new Date().toLocaleString('pt-BR')}</p>${bloco('VILLA', 'Villa Schlosser')}${bloco('SOUZA_CRUZ', 'Souza Cruz')}${bloco(null, 'Sem loja')}</body></html>`;
  const f = h('iframe', { style: { position: 'fixed', width: '0', height: '0', border: '0', right: '0', bottom: '0' } });
  document.body.append(f);
  f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close();
  setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); }, 300);
}
