// Segurança da conta: ativar/desativar a verificação em duas etapas e (administrador) exigir de todos.
import { sb } from '../api.js';
import { h, card, field, input, toast, loading, alertBox } from '../ui.js';
import { pageHeader } from './_painel.js';
import { situacao2fa, fatoresVerificados, confirmarCodigo, MINUTOS_INATIVO, aparelhoConfiavel, marcarAtividade } from '../seguranca.js';
import { refreshSession } from '../app.js';

const codigoInput = () => input({ inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 6, placeholder: '000000', style: { maxWidth: '160px', letterSpacing: '4px', fontSize: '18px' } });

export async function render(main, { session }) {
  pageHeader(main, { title: 'Segurança da conta', sub: 'Verificação em duas etapas e saída automática' });
  const area = h('div', {}, loading('Carregando...'));
  main.append(area);
  const admin = session.user.role === 'admin';

  async function carregar() {
    area.replaceChildren(loading('Carregando...'));
    try {
      const [sit, fatores] = await Promise.all([situacao2fa(), fatoresVerificados()]);
      const blocos = [];
      if (sit.precisaAtivar) blocos.push(alertBox('O administrador exige a verificação em duas etapas. Ative abaixo para voltar a usar o sistema.', 'warn'));
      blocos.push(fatores.length ? blocoAtivo(fatores[0]) : blocoAtivar());
      if (admin) blocos.push(blocoExigir(sit, fatores.length > 0));
      blocos.push(blocoSaida());
      area.replaceChildren(h('div', { class: 'form-stack', style: { gap: '16px', maxWidth: '760px' } }, blocos));
    } catch (e) { area.replaceChildren(alertBox(e.message)); }
  }

  function blocoSaida() {
    const caixa = h('input', { type: 'checkbox', checked: aparelhoConfiavel.get(), onChange: () => {
      aparelhoConfiavel.set(caixa.checked); marcarAtividade();
      toast(caixa.checked ? 'Este aparelho não será mais desconectado por inatividade.' : 'Este aparelho volta a desconectar depois de 1 hora parado.', 'ok');
    } });
    return card({ title: 'Saída automática', desc: `Se o sistema ficar ${MINUTOS_INATIVO} minutos sem uso, a sessão da gestão é encerrada e é preciso entrar de novo. Os formulários da equipe não são afetados.` },
      h('label', { style: { display: 'flex', gap: '10px', alignItems: 'flex-start', cursor: 'pointer' } }, caixa,
        h('span', {}, h('b', {}, 'Não desconectar este aparelho. '), h('span', { class: 'muted' }, 'Marque só no computador fixo e seguro onde rodam as rotinas automáticas (ex.: o notebook). Não marque em celular nem em computador da loja.'))));
  }

  function blocoAtivo(fator) {
    let confirmando = false;
    const btn = h('button', { class: 'btn ghost', onClick: async () => {
      if (!confirmando) { confirmando = true; btn.textContent = 'Toque de novo para confirmar'; return; }
      btn.disabled = true;
      try {
        const { error } = await sb.auth.mfa.unenroll({ factorId: fator.id });
        if (error) throw new Error(/aal2|AAL2/.test(error.message) ? 'Saia e entre de novo com o código antes de desativar.' : error.message);
        await sb.auth.refreshSession();
        toast('Verificação em duas etapas desativada.', 'ok');
        await refreshSession(); carregar();
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    } }, 'Desativar');
    return card({ title: 'Verificação em duas etapas: ativa', desc: 'Ao entrar, além da senha, o sistema pede o código de 6 dígitos do seu aplicativo autenticador. Mesmo que alguém descubra sua senha, não entra.' },
      alertBox(`Ativada em ${new Date(fator.created_at).toLocaleDateString('pt-BR')}.`, 'ok'),
      h('div', { style: { marginTop: '12px' } }, btn));
  }

  function blocoAtivar() {
    const corpo = h('div', { class: 'form-stack' },
      h('p', {}, 'Você vai precisar de um aplicativo autenticador no celular: Google Authenticator, Microsoft Authenticator ou o app Senhas do iPhone.'),
      h('button', { class: 'btn', onClick: comecar }, 'Ativar verificação em duas etapas'));
    async function comecar() {
      corpo.replaceChildren(loading('Preparando...'));
      try {
        // limpa tentativas anteriores que não foram concluídas
        const { data: todos } = await sb.auth.mfa.listFactors();
        for (const f of (todos?.all || []).filter((x) => x.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: f.id });
        const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Pedacito ${new Date().toISOString().slice(0, 10)}` });
        if (error) throw new Error(error.message);
        const cod = codigoInput();
        const err = h('div');
        const btn = h('button', { class: 'btn', onClick: async () => {
          err.replaceChildren(); btn.disabled = true;
          try {
            await confirmarCodigo(cod.value, data.id);
            toast('Pronto! Verificação em duas etapas ativada.', 'ok');
            await refreshSession(); carregar();
          } catch (e) { err.append(alertBox(e.message)); btn.disabled = false; }
        } }, 'Confirmar e ativar');
        corpo.replaceChildren(
          h('p', {}, h('b', {}, '1. '), 'Abra o aplicativo autenticador e leia este QR code (no computador, aponte a câmera do celular para a tela).'),
          h('img', { src: data.totp.qr_code, alt: 'QR code da verificação em duas etapas', style: { width: '200px', height: '200px', background: '#fff', borderRadius: '12px', padding: '8px' } }),
          h('p', { class: 'muted', style: { fontSize: '13.5px' } }, 'No celular, sem como ler o QR code? Copie esta chave no aplicativo: ', h('b', { style: { wordBreak: 'break-all', userSelect: 'all' } }, data.totp.secret)),
          h('p', {}, h('b', {}, '2. '), 'Digite o código de 6 dígitos que aparecer no aplicativo:'),
          field('Código', cod), err, btn);
        cod.focus();
      } catch (e) { corpo.replaceChildren(alertBox(e.message)); }
    }
    return card({ title: 'Verificação em duas etapas: desativada', desc: 'Protege sua conta mesmo se alguém descobrir sua senha.' }, corpo);
  }

  function blocoExigir(sit, euTenho) {
    const btn = h('button', { class: sit.exigir ? 'btn ghost' : 'btn', disabled: !euTenho && !sit.exigir, onClick: async () => {
      btn.disabled = true;
      const { error } = await sb.rpc('definir_exigir_2fa', { p_valor: !sit.exigir });
      if (error) { toast(error.message, 'error'); btn.disabled = false; return; }
      toast(sit.exigir ? 'Não é mais obrigatório.' : 'Agora todos da gestão precisam ativar.', 'ok');
      carregar();
    } }, sit.exigir ? 'Deixar de exigir' : 'Exigir de todos da gestão');
    return card({ title: 'Exigir de todos os usuários da gestão', desc: 'Quando ligado, quem tem login na gestão só acessa os dados depois de ativar a verificação em duas etapas. Os formulários da equipe (PIN) não mudam.' },
      alertBox(sit.exigir ? 'Ligado: todos da gestão precisam usar o código.' : (euTenho ? 'Desligado.' : 'Ative na sua conta primeiro para poder exigir dos outros.'), sit.exigir ? 'ok' : 'info'),
      h('div', { style: { marginTop: '12px' } }, btn));
  }

  carregar();
}
