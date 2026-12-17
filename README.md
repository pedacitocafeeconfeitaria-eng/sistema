# Pedacito · Sistema de gestão

Sistema interno da Pedacito Café e Confeitaria (Villa Schlosser e Souza Cruz).

- **App:** páginas estáticas (HTML/CSS/JS, sem etapa de build), publicadas pelo GitHub Pages.
- **Banco e login:** Supabase (região São Paulo). Quem pode ver/editar cada módulo é controlado no banco (RLS),
  pelas funções definidas em *Configurações*.
- `banco/`: scripts SQL do esquema, na ordem em que foram aplicados.

A chave em `js/config.js` é a chave **publicável** do Supabase, feita para ficar no navegador.
Nenhuma senha ou chave secreta fica neste repositório.

## Segurança

- **Verificação em duas etapas (gestão):** cada pessoa ativa em *Segurança da conta*. O banco só libera os dados
  depois do código do aplicativo autenticador (`banco/025_seguranca.sql`). O administrador pode exigir de todos.
- **Saída automática:** 60 minutos sem uso encerram a sessão da gestão naquele aparelho (`js/seguranca.js`).
- **Desligamentos:** colaborador desativado perde o PIN e as sessões na hora; usuário da gestão desativado é desconectado.
- **Backup diário:** `.github/workflows/backup.yml` salva o banco criptografado (30 dias, em *Actions*).
  Para restaurar: baixar o arquivo e rodar
  `gpg -d ARQUIVO.sql.gz.gpg | gunzip > banco.sql` (pede a BACKUP_SENHA).
