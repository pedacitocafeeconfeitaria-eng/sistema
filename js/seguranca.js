// Segurança da sessão da gestão: verificação em duas etapas (2FA) e saída automática por inatividade.
import { sb } from './api.js';

// ---------- saída automática ----------
export const MINUTOS_INATIVO = 60; // sem mexer no sistema por 1 hora, a gestão é desconectada
const ATIV_KEY = 'pedacito_gestao_ultima_atividade';
const ler = () => { try { return Number(localStorage.getItem(ATIV_KEY)) || 0; } catch { return 0; } };
export function marcarAtividade() { try { localStorage.setItem(ATIV_KEY, String(Date.now())); } catch { /* sem armazenamento */ } }
// Aparelho fixo e seguro (ex.: o notebook onde rodam as rotinas automáticas): não desconecta por inatividade
const CONF_KEY = 'pedacito_aparelho_confiavel';
export const aparelhoConfiavel = { get: () => { try { return localStorage.getItem(CONF_KEY) === '1'; } catch { return false; } },
  set: (v) => { try { if (v) localStorage.setItem(CONF_KEY, '1'); else localStorage.removeItem(CONF_KEY); } catch { /* sem armazenamento */ } } };
export const inativoDemais = () => { if (aparelhoConfiavel.get()) return false; const t = ler(); return t > 0 && Date.now() - t > MINUTOS_INATIVO * 60 * 1000; };

let ultimaGravacao = 0;
export function vigiarInatividade(aoExpirar) {
  const mexeu = () => { const agora = Date.now(); if (agora - ultimaGravacao > 30000) { ultimaGravacao = agora; marcarAtividade(); } };
  ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((ev) => addEventListener(ev, mexeu, { passive: true }));
  const conferir = async () => {
    if (!inativoDemais()) return;
    const { data } = await sb.auth.getSession();
    if (data.session) aoExpirar();
  };
  setInterval(conferir, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') conferir(); });
}

// ---------- verificação em duas etapas ----------
// Situação da sessão: precisa digitar o código? precisa ativar o 2FA (quando o administrador exige)?
export async function situacao2fa() {
  const { data: nivel } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  const precisaCodigo = !!nivel && nivel.nextLevel === 'aal2' && nivel.currentLevel !== 'aal2';
  let exigir = false; let tem = nivel?.nextLevel === 'aal2';
  const { data: seg, error } = await sb.rpc('minha_seguranca');
  if (!error && seg) { exigir = !!seg.exigir_2fa; tem = !!seg.tem_2fa; }
  return { precisaCodigo, precisaAtivar: exigir && !tem, ativo: tem, exigir };
}

export async function fatoresVerificados() {
  const { data, error } = await sb.auth.mfa.listFactors();
  if (error) throw new Error(error.message);
  return (data?.totp || []).filter((f) => f.status === 'verified');
}

// Confere o código de 6 dígitos do aplicativo autenticador
export async function confirmarCodigo(codigo, factorId) {
  const id = factorId || (await fatoresVerificados())[0]?.id;
  if (!id) throw new Error('Nenhum aplicativo autenticador ativado nesta conta.');
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: id, code: String(codigo).replace(/\D/g, '') });
  if (error) throw new Error(/invalid|expired/i.test(error.message) ? 'Código incorreto ou vencido. Confira o aplicativo e tente de novo.' : error.message);
}
