// Ficha cadastral do colaborador: busca tudo de uma pessoa e gera um PDF (ou texto) para mandar ao
// jurídico / contabilidade com um clique. No celular abre o "Compartilhar" (WhatsApp, e-mail...);
// no computador baixa o arquivo.
import { sb } from './api.js';
import { h, brl, dataBR, toast, icon } from './ui.js';
import { drawer } from './crud.js';

export const LOJA_NOME = { VILLA: 'Villa Schlosser (Pedacito Gourmet)', SOUZA_CRUZ: 'Souza Cruz (Pedacito Café)' };
const fmtCPF = (v) => { const d = String(v || '').replace(/\D/g, ''); return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : (v || ''); };
const fmtCEP = (v) => { const d = String(v || '').replace(/\D/g, ''); return d.length === 8 ? d.replace(/(\d{5})(\d{3})/, '$1-$2') : (v || ''); };
const fmtCNPJ = (v) => { const d = String(v || '').replace(/\D/g, ''); return d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : (v || ''); };
const agora = () => new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export function tempoDeCasa(f) {
  if (!f.data_admissao) return '';
  const fim = f.ativo === false && f.data_demissao ? new Date(f.data_demissao) : new Date();
  const m = Math.max(0, Math.floor((fim - new Date(f.data_admissao)) / (864e5 * 30.44)));
  return m >= 12 ? `${Math.floor(m / 12)} ano(s) e ${m % 12} mês(es)` : `${m} mês(es)`;
}

export function enderecoTexto(d) {
  if (!d) return '';
  const l1 = [d.logradouro, d.numero].filter(Boolean).join(', ') + (d.complemento ? ` - ${d.complemento}` : '');
  const l2 = [d.bairro, [d.cidade, d.uf].filter(Boolean).join('/')].filter(Boolean).join(' - ');
  return [l1, l2, d.cep ? `CEP ${fmtCEP(d.cep)}` : ''].filter((x) => x && x.trim()).join(' - ');
}

// Carrega o colaborador completo. dados = null quando a tabela ainda não existe ou sem permissão.
export async function carregarFicha(id) {
  const [f, d, oc, cfg] = await Promise.all([
    sb.from('funcionarios').select('*').eq('id', id).single(),
    sb.from('funcionarios_dados').select('*').eq('funcionario_id', id).maybeSingle(),
    sb.from('ocorrencias').select('data,tipo,dias,descricao,registrado_por').eq('funcionario_id', id).order('data', { ascending: false }),
    sb.from('config').select('valor').eq('chave', 'cnpj_lojas').maybeSingle(),
  ]);
  if (f.error) throw new Error(f.error.message);
  const cnpj = Object.entries(cfg.data?.valor || {}).find(([, loja]) => loja === f.data.loja)?.[0] || '';
  return { f: f.data, d: d.error ? null : (d.data || {}), erroDados: d.error?.message || null, oc: oc.data || [], cnpj };
}

// Seções da ficha (mesma estrutura para PDF e texto)
function secoes({ f, d, oc, cnpj }) {
  d = d || {};
  const rg = [d.rg, d.rg_orgao, d.rg_emissao ? `emitido em ${dataBR(d.rg_emissao)}` : ''].filter(Boolean).join(' - ');
  const ctps = [d.ctps_numero && `nº ${d.ctps_numero}`, d.ctps_serie && `série ${d.ctps_serie}`, d.ctps_uf].filter(Boolean).join(' - ');
  return {
    empresa: [['Empresa', 'Pedacito Café e Confeitaria'], ['Unidade', LOJA_NOME[f.loja] || f.loja || ''], ['CNPJ', fmtCNPJ(cnpj)]],
    blocos: [
      ['Identificação', [
        ['Nome completo', f.nome], ['CPF', fmtCPF(d.cpf)], ['RG', rg], ['PIS / NIS', d.pis], ['CTPS', ctps],
        ['Título de eleitor', d.titulo_eleitor], ['CNH', d.cnh], ['Data de nascimento', f.data_nascimento ? dataBR(f.data_nascimento) : ''],
        ['Estado civil', d.estado_civil], ['Nacionalidade', d.nacionalidade], ['Naturalidade', d.naturalidade], ['Escolaridade', d.escolaridade],
        ['Nome da mãe', d.nome_mae], ['Nome do pai', d.nome_pai]]],
      ['Endereço e contato', [
        ['Endereço', enderecoTexto(d)], ['Telefone / WhatsApp', f.telefone], ['E-mail', f.email], ['Contato de emergência', d.contato_emergencia]]],
      ['Contrato de trabalho', [
        ['Cargo', f.cargo], ['Vínculo', f.tipo], ['Admissão', f.data_admissao ? dataBR(f.data_admissao) : ''], ['Tempo de casa', tempoDeCasa(f)],
        ['Turno', f.turno], ['Carga horária', f.carga_horaria], ['Salário', f.salario ? brl(f.salario) : ''],
        ['Situação', f.ativo === false ? `Desligado${f.data_demissao ? ` em ${dataBR(f.data_demissao)}` : ''}` : 'Ativo']]],
    ],
    // Atestado entra só com data e dias: a descrição pode ter informação de saúde.
    ocorrencias: oc.map((o) => [dataBR(o.data), o.tipo, o.dias ? String(o.dias) : '', o.tipo === 'Atestado' ? '' : (o.descricao || '')]),
  };
}

export function fichaTexto(ficha) {
  const s = secoes(ficha);
  const linhas = ['FICHA CADASTRAL DO COLABORADOR', ...s.empresa.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`), ''];
  for (const [titulo, campos] of s.blocos) {
    linhas.push(titulo.toUpperCase(), ...campos.map(([k, v]) => `${k}: ${v || '—'}`), '');
  }
  linhas.push(`OCORRÊNCIAS (${s.ocorrencias.length})`);
  if (!s.ocorrencias.length) linhas.push('Nenhuma ocorrência registrada.');
  for (const [dt, tipo, dias, desc] of s.ocorrencias) linhas.push(`${dt} - ${tipo}${dias ? ` (${dias} dia(s))` : ''}${desc ? `: ${desc}` : ''}`);
  linhas.push('', `Gerado em ${agora()} pelo sistema da Pedacito.`);
  return linhas.join('\n');
}

// ---------- PDF ----------
let libs;
function script(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Não foi possível carregar o gerador de PDF. Confira a internet.')); document.head.append(s); });
}
async function jsPDF() {
  libs ||= (async () => {
    if (!window.jspdf) await script('https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js');
    if (!window.jspdf.jsPDF.API.autoTable) await script('https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js');
    return window.jspdf.jsPDF;
  })().catch((e) => { libs = null; throw e; });
  return libs;
}

const VERDE = [47, 58, 50], CINZA = [110, 110, 110];

export async function fichaPDF(ficha) {
  const PDF = await jsPDF();
  const s = secoes(ficha);
  const doc = new PDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), M = 16;

  doc.setFillColor(...VERDE); doc.rect(0, 0, W, 26, 'F');
  doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
  doc.text('Ficha cadastral do colaborador', M, 12);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
  doc.text(`${s.empresa[0][1]}  ·  Unidade ${s.empresa[1][1]}`, M, 19);
  if (s.empresa[2][1]) doc.text(`CNPJ ${s.empresa[2][1]}`, W - M, 12, { align: 'right' });

  doc.setTextColor(30); doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
  doc.text(ficha.f.nome || '', M, 38);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...CINZA);
  doc.text([ficha.f.cargo, LOJA_NOME[ficha.f.loja]].filter(Boolean).join(' · '), M, 44);
  let y = 50;

  const tabelaKV = (titulo, campos) => {
    doc.autoTable({
      startY: y, margin: { left: M, right: M }, theme: 'plain',
      head: [[{ content: titulo.toUpperCase(), colSpan: 2 }]],
      body: campos.map(([k, v]) => [k, v || '—']),
      headStyles: { textColor: VERDE, fontStyle: 'bold', fontSize: 9, cellPadding: { top: 3, bottom: 2, left: 0, right: 0 }, lineWidth: { bottom: 0.4 }, lineColor: VERDE },
      bodyStyles: { fontSize: 9.5, textColor: 30, cellPadding: { top: 1.6, bottom: 1.6, left: 0, right: 2 }, lineWidth: { bottom: 0.1 }, lineColor: [225, 220, 210] },
      columnStyles: { 0: { cellWidth: 48, textColor: CINZA } },
    });
    y = doc.lastAutoTable.finalY + 6;
  };
  for (const [titulo, campos] of s.blocos) tabelaKV(titulo, campos);

  doc.autoTable({
    startY: y, margin: { left: M, right: M }, theme: 'striped',
    head: [[{ content: `HISTÓRICO DE OCORRÊNCIAS (${s.ocorrencias.length})`, colSpan: 4, styles: { textColor: VERDE, fillColor: false, fontSize: 9, cellPadding: { top: 3, bottom: 2, left: 0 } } }],
      ['Data', 'Tipo', 'Dias', 'Descrição']],
    body: s.ocorrencias.length ? s.ocorrencias : [[{ content: 'Nenhuma ocorrência registrada.', colSpan: 4, styles: { textColor: CINZA } }]],
    headStyles: { fillColor: [238, 234, 225], textColor: 40, fontSize: 9 },
    bodyStyles: { fontSize: 9, textColor: 30, valign: 'top' },
    columnStyles: { 0: { cellWidth: 22 }, 1: { cellWidth: 28 }, 2: { cellWidth: 12, halign: 'center' } },
  });

  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(...CINZA);
    const H = doc.internal.pageSize.getHeight();
    doc.text(`Gerado em ${agora()} · Documento interno com dados pessoais (LGPD): compartilhar só com o jurídico ou a contabilidade.`, M, H - 8);
    doc.text(`${i}/${n}`, W - M, H - 8, { align: 'right' });
  }
  return doc;
}

const nomeArquivo = (f) => `Ficha ${String(f.nome || 'colaborador').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w ]+/g, '').trim()} ${new Date().toISOString().slice(0, 10)}.pdf`;

// O clique: carrega, gera e entrega o PDF. Devolve true se deu certo.
export async function exportarFicha(id) {
  toast('Gerando a ficha…');
  try {
    const ficha = await carregarFicha(id);
    if (ficha.d === null) toast('Os dados pessoais (CPF, endereço…) não puderam ser lidos: a ficha sai só com os dados do cadastro.', 'warn');
    const doc = await fichaPDF(ficha);
    const nome = nomeArquivo(ficha.f);
    const blob = doc.output('blob');
    const file = new File([blob], nome, { type: 'application/pdf' });
    const celular = /iPhone|iPad|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
    if (celular && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: nome }); return true; }
      catch (e) {
        if (e.name === 'AbortError') return true;
        // O navegador pediu um toque novo (a ficha demorou para carregar): oferece o botão de enviar.
        const fechar = drawer('Ficha pronta', h('div', { class: 'form-stack' },
          h('p', { class: 'muted' }, nome),
          h('button', { class: 'btn block', onClick: async () => { try { await navigator.share({ files: [file], title: nome }); fechar(); } catch (_) { /* cancelado */ } } }, icon('download'), 'Enviar / salvar PDF')));
        return true;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: nome });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast('Ficha baixada em PDF.', 'ok');
    return true;
  } catch (e) { toast(e.message, 'error'); return false; }
}

export async function copiarFicha(id) {
  try {
    const ficha = await carregarFicha(id);
    await navigator.clipboard.writeText(fichaTexto(ficha));
    toast('Dados copiados. É só colar no e-mail ou WhatsApp.', 'ok');
  } catch (e) { toast(e.message, 'error'); }
}
