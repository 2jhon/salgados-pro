# Log de Alterações para Commit

Este arquivo serve para registrar todas as mudanças feitas no projeto entre uma publicação e outra. 
Use estas informações para preencher a descrição do seu commit ao publicar o aplicativo.

---

## 📝 Mudanças Pendentes (Aguardando Commit)
*   **Correção de Login (Sincronização de Senhas):** Implementada função `sync_user_auth` no banco de dados e lógica no `useUsers.ts` para garantir que o PIN dos gerentes esteja sempre sincronizado com o sistema de autenticação do Supabase. Isso resolve o erro de "Credenciais Inválidas" que ocorria após a troca de senha.
*   **Melhoria na Migração de Usuários:** O sistema agora tenta recuperar automaticamente contas com senhas dessincronizadas durante o login.
*   **Resiliência com a Evolution API:** O sistema agora lida graciosamente com quedas e erros internos do servidor de WhatsApp (como instabilidades no banco de dados da Evolution no Railway). Paramos de exibir logs imensos e crash logs pro usuário (ex: `PrismaClientKnownRequestError`), inserindo um status robusto de `"Serviço Indisponível"` no painel e interrompendo o loop infinito de polling de conexão proativamente.
*   **Sincronização em Tempo Real (Sockets)**: Resolvido o defeito onde Notas Quitadas apagavam da tela do cliente mas continuavam pendentes no Painel Administrativo. A emissão global agora compartilha o Workspace ID nativo no pacote binário de update para interagir corretamente com o PostgREST.
*   **Emissão de Comprovantes via WhatsApp Resolvida:** Refatorado o body payload do gatilho `evoApi`. Evoluímos as diretrizes do webhook para se tornarem estritamente compatíveis com as especificações da API v2 nativa, garantindo que cliente e administrador sejam contatados com 100% de precisão nos comprovantes gerados.

---

## 🕒 Histórico de Commits Anteriores
*   **15/04/2026** - Publicação inicial da versão estável.
