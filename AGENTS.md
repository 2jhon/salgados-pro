# Changelog em Andamento (Sessão Atual)

Abaixo mantemos o rastro do que foi desenvolvido na sessão atual para facilitar a geração de relatórios de commit futuros e não perdermos o contexto do progresso.

## Implementado Recentes:
1. **Painel de Inteligência (BI - Store Insights):** 
   - Criação de tabelas, view `vw_store_analytics_summary` e hook `useAnalytics`.
   - Adicionada aba "Inteligência / BI" em `Settings.tsx` exibindo pageviews originais, cliques em produtos e conversões.
2. **Corrida Geral a Bugs Críticos de Renderização em Componentes:**
   - Erros atenuados de inicialização de UI (`Marketplace`, ícones em falta em `Settings`, erro interno envolvendo o uso prematuro do `activeView`).
3. **Logs Sem Gerentes Duplicados:**
   - Alteração visual em `ManagerActivity.tsx`: A normalização removeu discrepâncias de nomes de gerentes que batiam diferentemente por espaçamentos (fantasmas em logs), cruzando com o ID real da Equipe.
4. **Resiliência Infinita do Total de Engajamento:** 
   - O Frontend parou de depender invisivelmente do `head: true` ou do RLS limitante para reobter os seguidores/likes em `getStoreSummary` (`useAnalytics.ts`), passando a contornar e extrair os arrays locais e entregar 100% histórico do número verdadeiro à aba BI.
5. **Formulários de Avaliação / Comentários da Loja:** 
   - Morte do gatilho *One-Click* (onde apenas tocava as estrelas silenciosamente) em prol de formulário estendido com Textarea, rascunho de nota (`ratingDraft`) e botões cancela/envia.
6. **Otimização de Performance (SWR e Caching):**
   - Implementação massiva do modelo stale-while-revalidate (`TX_CACHE_TTL` etc.) no componente principal `App.tsx` e em `useTransactions.ts` - prevenindo que a listagem de mais de mil notas re-renderize ou force fetch no Supabase repetitivamente toda hora.
7. **Modularização e Clean Code Extremo do `Home.tsx`:**
   - `Home.tsx` diminuído de 1250 linhas para ~600, isolando Modais de UX robustas:
   - Extraída Modal de Dívidas / Contas em Aberto para `MyNotesModal.tsx`.
   - Extraído Cardágio / BI de Inteligência de Receita para `StoreInsights.tsx`.
   - Modais secundárias injetadas limpas (`NoteDetailsModal`, `QuickAccessModal`, `ReportModal`).
8. **Reestruturação e Correção da Aba Vitrine no Painel:**
   - A aba "Vitrine" dentro das configurações agora gerencia os produtos e cardápio corretamente utilizando o `MarketplaceManager`, com a navegação isolada para `Inteligência / BI`. O perfil de usuário e de loja agora ficam visíveis separadamente e não sobrepõem as funcionalidades da vitrine.

9. **Restauração da UI Antiga da Aba SISTEMA:**
   - A aba 'Sistema' em `Settings.tsx` foi inteiramente reescrita para refletir com precisão a estrutura solicitada da interface de "IMPRESSORA TÉRMICA", "SONS DO SISTEMA", "GERENCIAR DADOS" e a "ZONA DE PERIGO" clássica.
   - Acesso root secreto aos painéis de super usuário sob o botão de footer ("A C E S S O  R O O T") reconectado com a lógica de desbloqueio em múltiplos cliques ocultos.

10. **Correções no Painel de Parceiros (Clientes/Fornecedores):**
    - Foi substituído o uso do `window.confirm` bloqueado em iframes por uma UI modal de exclusão nativa Tailwind para permitir exclusão segura de parceiros e clientes sem travamentos.
    - O Total Movimentado e o Histórico de Clientes/Fornecedores no painel (que estava sendo exibido vazio ou 0 por basear-se no cache impreciso das 15 notas recentes), agora efetua um Fetch reativo sob-demanda diretamente do Supabase capturando 100% da vida útil do relacionamento do parceiro com a loja.

11. **Consolidação do Banco da "Fábrica" sob a Nova Paginação Infinita:**
    - Antes a paginação limitava a leitura de notas antigas, sumindo com notas pendentes antigas. Resolvido o bug aplicando uma dupla busca em `useTransactions.ts` que captura o histórico fatiado (leve) mas faz *bypass* e traz SEMPRE todas as notas pendentes (`is_pending = true`). A fábrica não "apaga" mais as pendências da história.

12. **Resgate Perfeito da Integração Base-URL do Mercado Pago (Vercel/Render):**
    - Corrigido o erro gerador de URLs doentes com barras triplas (`https:////`) que estava travando o botão do Checkout (`invalid redirect_uri`) nas nuvens!
    - Garantido também que o painel identifique os tokens perfeitamente pelo hook `useStoreProfiles`, mostrando "Conectado" corretamente ao retornar!
    - **ATUALIZAÇÃO CRÍTICA (PERSISTÊNCIA RLS):** Contornado o salvamento fantasma dos tokens causados pela falta da Service Role Key no Backend Node. Realizada arquitetura de "Client-Side Token Propagation" interceptando as chaves OAuth1.0 da tela filha para a tela mãe via `postMessage`, atualizando o DB de forma nativa e segura com o token JWT do próprio usuário da sessão autenticada.
    - **LÓGICA MOBILE & DESBLOQUEIO DE PARÂMETROS:** O script do lado do cliente (`App.tsx`) ignorava o redirecionamento `/mp_auth=` em algumas execuções prematuras, corrigido separando a dependência do `companyProfile` garantindo acionamento universal via URL. Ajustado o método híbrido de permissões do PostgREST assegurando que o `Upsert` mantenha os campos `NOT NULL` do histórico ao salvar novos tokens do ML. Notificações detalhadas injetadas no front para avisar sobre link incorretos na dashboard do banco laranja em conexões cruzadas PC/Mobile.

13. **Detalhamento Interativo de Vendas vs Gastos (Painel Principal):**
    - Os cartões centrais de Resumo Diário (Vendas Hoje / Gastos Hoje) agora são interativos (toque para expandir).
    - Desdobramento em lista do total acumulado segmentado pela Origem/Seção (ex: "Fábrica: R$ X" e "Barraca 1: R$ Y") para rápida identificação e análise de receita/despesa descentralizada.

14. **Blindagem Definitiva do Retorno OAuth do Mercado Pago (Bypass Cross-Origin):**
    - Remoção da propriedade `noopener` do link de integração no painel para forçar a preservação do objeto `window.opener` em diferentes navegadores e dispositivos.
    - Como plano B infalível (fallback), o botão "Voltar para o Painel" do servidor agora encapsula o payload das chaves da API diretamente na Query String (`?mp_auth=...`). O `App.tsx` global captura isso via `URLSearchParams` ao recarregar a tela inicial e finaliza a sincronização do token independentemente de falhas no popup!

15. **Retomada de Pagamento de Anúncios na Vitrine:**
    - Antes os anúncios que dependiam de pagamento (não isentos) ficavam presos como "Em Análise" se o usuário fechasse o popup do Mercado Pago antes de concluir.
    - Implementada correção visual nos status (`ad.status` mapeado corretamente para `paymentStatus` e `isApproved`), passando a informar "Pendente Pagto".
    - Injetada ação dedicada "Pagar" ao passar o mouse sobre o anúncio salvo na lista, reutilizando o gateway `useSettingsLogic`/Mercado Pago para emitir um novo link de Checkout sem perda do anúncio gerado via IA.

16. **Blindagem de Redirecionamento e Webhooks Mercado Pago (IFRAME/CHECKOUT):**
    - Corrigido o erro crônico de "página não encontrada" dentro do iframe no fechamento do Checkout do Mercado Pago, gerado pelo bloqueio da header `x-forwarded-host`. A URL base (baseUrl/returnUrl) agora é capturada dinamicamente do cliente (`window.location.origin`) assegurando o retorno cirúrgico do comprador de volta à loja.
    - Implementado rastreamento de URL de retorno explícito em todos os gateways (`create-preference`, `create-ad-preference`, `create-plan-preference`).
    - Desenvolvido processador de Webhooks (IPNs) robusto (`/api/mercadopago/plan-webhook`) ativando Planos Premium (`SUBSCRIPTION`) e Impulsionamentos de Vitrine (`AD_BOOST`) em tempo real no Supabase quando recebem status de aprovação. Os anúncios agora mudam de estado automaticamente de 'PENDING' para `isApproved = true`.

17. **Integração Robusta com WhatsApp (Evolution API v2):**
    - Implementado painel de controle do Robô WhatsApp com pareamento via QR Code em tempo real.
    - Resolvidos erros de "Invalid Integration" e instâncias órfãs utilizando o driver `WHATSAPP-BAILEYS`.
    - UI do QR Code otimizada para dispositivos móveis com aumento de escala e botão de "Reiniciar Instância" para limpeza de cache do servidor.
    - Garantida a persistência das preferências de notificação (Habilitar Robô, Avisos de Pix e IA) integrando os campos `wa_enabled`, `wa_notify_on_payment` e `wa_notify_on_new_order` ao fluxo de salvamento do Supabase via `useStoreProfiles`.

18. **Resolução Definitiva da Quitação de Notas via Pix MP:**
    - Diagnosticada e suprimida a falha onde a "Nota não abatia" após o pagamento. 
    - **Ação 1**: Passamos a injetar proativamente o `notification_url` (Endpoint de Webhook) dentro da própria criação da Preferência em `/api/mercadopago/create-note-preference` (e afins), informando o MP exatamente onde notificar a quitação e contornando a falta de configuração manual por parte dos lojistas na dashboard da API.
    - **Ação 2**: Substituímos a dependência do método SQL `rpc('process_note_payment')` no lado do servidor por um fluxo `update` JS explícito (fallback inteligente) usando a Service Role para dar baixa ativamente na tabela `transactions`, evitando travamentos por funções de banco ausentes, perimetrando o sucesso e mantendo disparo exato das notificações de WhatsApp.

19. **Roteamento Duplo de Comprovantes via WhatsApp Expresso (Evolution API):**
    - Refatoração cirúrgica no handler do webhook (`server.ts`). Quando uma nota avulsa é quitada pelo PIX, o robô agora recupera ativamente o ID/Nome do Cliente no banco.
    - Dispara notificação de CONFIRMAÇÃO DE PAGAMENTO com o nome do cliente e valor para o dono do restaurante/loja.
    - Dispara COMPROVANTE ELETRÔNICO diretamente para o WhatsApp do cliente final (recuperando o prefixo do país), fechando o ciclo transacional de forma profissional.

20. **Proteção e Limpeza Total do Histórico de Estoque:**
    - Adicionado recurso de "Limpar Histórico" no painel de controle do `Stock.tsx` bloqueado restritamente ao perfil `OWNER` (Dono/Administrador), impedindo que gerentes zerem o rastreamento logístico.
    - Implementada proteção de confirmação em duplo-estágio interativa anti-acidente com botão Tailwind "Certeza? Clique novamente".

21. **Correção dos Filtros Temporais Diários (Fuso-Horários GMT-3):**
    - Diagnosticada falha onde notas realizadas tarde da noite pulavam de dia nas métricas (Manager Activity, StoreInsights e Factory).
    - Métodos nativos de datas em `useTransactions.ts` e afins foram transicionados para comparar rigidamente dias do calendário local do usuário (via `.getFullYear()`, `.getDate()` etc), matando o viés do fuso UTC.

22. **Unificação Global do Hook de Clientes (Parceiros/Fábrica em Tempo Real):**
    - Diagnosticada duplicação de instâncias ativas do estado `useCustomers`. A aba de 'Parceiros' no painel possuía contexto isolado em `useSettingsLogic`, o que fazia a atualização local não refletir instantaneamente na aba da 'Fábrica' que usava o estado matriz.
    - Todos os comportamentos (`addCustomer`, `removeCustomer`, `updateCustomer`) foram extraídos da refatoração e injetados de forma passiva nas propriedades do módulo de `Settings.tsx`, forçando 100% da reatividade instantânea no Frontend sem depender cegamente do callback de WebSocket (Supabase Realtime) que vinha causando `delay`.
    - Garantido o alinhamento com a mesma chave lower-case `cleanWid` (`workspace_id`) estritamente, prevenindo perda de rastreio de Realtime filters em contas mistas.

23. **Totalizadores DRE na Área de Produtos (Inteligência de Vendas vs Gastos):**
    - Adicionado suporte a visualização avançada com totalizadores reais na aba "Produtos" (`ProductInsights.tsx`). Agora o sistema cálcula perfeitamente a dedução entre "Vendas" vs "Gastos", entregando o "Líquido" em tempo real aos proprietários ao abrir o detalhamento.

24. **Geração e Download de Relatório PDF de Produtos e Desempenho:**
    - Injetada a ferramenta (`jspdf` e `jspdf-autotable`) na visualização dos Produtos (`ProductInsights.tsx`).
    - Desenvolvido botão "PDF" com proteção de autorização (visível estritamente para perfis de acesso `OWNER`). O PDF gera formato com colunas separadas para Lançamentos de Vendas vs Gastos da "Fábrica" ou "Barracas/Loja" com precisão.

25. **Correção do Bug de Desaparecimento de Abas (Estrutura):**
    - Diagnosticada falha onde a "Aba de Sistema" sobreescrevia o cache e array do banco de dados quando os gerentes/donos alteravam sons ou configs globais. Isso ocorria pois o componente \`SystemTab.tsx\` injetava o array truncado (\`allowedSections\`) sem a aba de \`Estoque\`.
    - Refatorado \`App.tsx\` e \`Settings.tsx\` para isolar \`SYSTEM_SETTINGS\` perfeitamente da navegação e formulários, enquanto garantimos o repasse total do \`sections\` para que o \`saveConfig\` nunca delete as demais abas.

26. **Lançamento do Fechamento de Estoque (DRE / CMV Inteligente):**
    - O \`ProductInsights.tsx\` (Painel de Inteligência de Produtos na aba Movimento/Fábrica/Barraca) agora recebe ativamente o esquema completo das lojas (\`sections\`).
    - Através da amarração dinâmica, o sistema descobre o \`costPrice\` (Preço de Custo) configurado na aba de Estoque, multiplica pelos itens vendidos, e entrega instantaneamente o Custo da Mercadoria Vendida (CMV) e o **Lucro Líquido Real**.
    - Isso unifica e resolve o dilema de precificação cruzada (Fábrica vs Barraca), permitindo que o dono veja exatamente o retorno da produção. Os dados também foram injetados no PDF de exportação.

27. **Adequação do Campo de Preço de Custo na Área de Configurações (Estrutura):**
    - Adicionado o campo \`R$ Custo (Unid)\` no formulário de gerenciar itens dentro de \`Settings.tsx\`.
    - Os proprietários agora podem inserir o Custo do item diretamente na Configuração de Estruturas sem precisar se deslocar até a aba de Estoque para editar o valor separadamente.
    - O \`useSettingsLogic.ts\` foi modificado para suportar o estado de \`costPrice\` e sincronizá-lo com o \`ConfigItem\`.
    - Refatoração do layout responsivo de Grid para suportar 5 inputs numéricos de forma elegante e limpa.

28. **Correção Visual de Cores em Anúncios Patrocinados (Vitrine):**
    - Removido o filtro CSS \`mix-blend-overlay\` e \`opacity-60\` das imagens de capa dos anúncios patrocinados na tela \`Marketplace.tsx\`.
    - Isso resolve o problema visual onde as imagens ficavam com aspecto "lavado" e herdavam a cor de fundo do contêiner (ex: filtro azulado), garantindo agora 100% de nitidez e fidelidade à foto original do produto.

29. **Restauração do Layout de Acesso Rápido da Tela Inicial (Etapa 1):**
    - Ajustado o componente `QuickAccessGrid.tsx` para exibir os cartões em 2 colunas no celular (`grid grid-cols-2 gap-3 sm:gap-4`), posicionando `FÁBRICA` e `BARRACA` lado a lado.
    - Proporções, tipografia e ícone de marca d'água calibrados para garantir harmonia visual e responsividade, reproduzindo com fidelidade a interface histórica.

30. **Setas Verticais de Ordenação de Abas em Estrutura (Etapa 2):**
    - Adicionados os botões verticais de subir/descer (`↑` e `↓`) em cada card na lista de "Minhas Abas" dentro de `StructureTab.tsx`.
    - Integrado o recálculo do campo `order` sequencial e sincronização imediata no banco de dados via `saveConfig` (`app_config.sort_order`).
    - Exibição do indicador numérico de posição (`#1`, `#2`, etc.) e desativação contextual dos limites superior e inferior (topo/fundo da lista).

31. **Botão Seletor de Tamanho / Densidade (||.) (Etapa 3):**
    - Criado o componente `DensitySelector.tsx` e o hook `useDensity.ts` com persistência local via `localStorage` (`salgados_app_density`).
    - Adicionado o botão com o ícone representativo `||.` na barra de topo (ao lado da biometria, notificações e logout), com suporte tanto ao tema padrão quanto a cabeçalhos com capa imersiva.
    - Implementada a alternância fluida entre os modos Normal e Compacto (`data-density="compact"`), otimizando espaçamentos, paddings e tamanhos de cards para acomodar mais informações na tela sem perda de legibilidade.

32. **Carrossel Horizontal na Barraca com Seta > e Grid 2x2 (Etapa 4):**
    - Transformada a listagem de produtos da Barraca (`Stall.tsx`) no formato carrossel horizontal contínuo com rolagem suave (`scroll-smooth snap-x snap-mandatory`).
    - Adicionada a seta de navegação `>` (botão flutuante na lateral do carrossel e controles de navegação no cabeçalho de cada categoria) para rolagem ágil dos itens.
    - Reestruturado o miolo de cada card com o grid 2x2 interno:
      - **Vendido**: Quantidade vendida calculada dinamicamente (`Levou/Entrou - Voltou/Restou`).
      - **Saldo R$**: Total vendido em R$ recalculado em tempo real com respeito às preferências de privacidade (`hideSalesValues`).
      - **Entrou**: Campo de entrada numérica para a quantidade que entrou na barraca, com suporte a quantidade padrão.
      - **Restou**: Campo de entrada numérica para o saldo retornado/que sobrou no final do turno.

33. **Carrossel Horizontal na Fábrica com Ações Rápidas de Brinde e Perda (Etapa 5):**
    - Implementada a rolagem horizontal suave com encaixe magnético (`scroll-smooth snap-x snap-mandatory`) por categoria de produtos na Fábrica (`Factory.tsx`).
    - Adicionadas setas de navegação direta (`>` e `<`) tanto no cabeçalho das categorias quanto em botões flutuantes para rolagem ágil.
    - Injetados os botões circulares de ação rápida diretamente no topo de cada cartão de produto:
      - **Brinde**: Botão circular com ícone de presente (`Gift`), permitindo conceder ou incrementar brindes com um toque, exibindo badge com a quantidade ativa e painel expansível de ajuste fino ou remoção.
      - **Perda**: Botão circular de alerta (`AlertTriangle`) acionando imediatamente o modal de registro de perda/quebra com cálculo do valor estimado.
    - Card reestruturado com input destacado de quantidade de produção/venda e exibição em tempo real do Total R$ faturado no lote.

34. **Calibração Visual Rigorosa do Seletor de Tamanho (3 Níveis: `...`, `||.`, `|||`):**
    - Refatoração completa do hook `useDensity.ts` e do componente `DensitySelector.tsx` para suporte fiel aos 3 níveis:
      - **Nível 1 (Pequeno `...`)**: Alta densidade de tela, cartões com largura compacta de 195px, imagens reduzidas para 40px, fontes e inputs menores para acomodar até 2 ou mais itens inteiros simultâneos na viewport do celular.
      - **Nível 2 (Médio `||.`)**: Densidade equilibrada e padrão, cartões com largura de 280px e elementos balanceados para uso diário ágil.
      - **Nível 3 (Grande `|||`)**: Modo foco e ampliação, cartões largos com 380px (até 92vw), fotos ampliadas para 80px, títulos e subtotais grandes (26px), e campos numéricos em destaque total para facilidade extrema de toque e visualização.
    - Sincronização direta com variáveis CSS globais e classes utilitárias automáticas (`product-scale-*`) tanto na **Barraca** (`Stall.tsx`) quanto na **Fábrica** (`Factory.tsx`), tornando a transição de tamanho nítida, perceptível e imediata.

35. **Ordenação de Categorias e Itens na Modal "Gerenciar Aba" (Estrutura):**
    - Implementadas as setas de reordenação de **Categorias** no cabeçalho de cada seção (`↑` verde e `↓` vermelho) permitindo subir ou descer blocos inteiros de produtos/despesas de posição.
    - Implementadas as setas de reordenação de **Itens** (`ChevronUp` e `ChevronDown`) logo abaixo da imagem em miniatura de cada produto, permitindo mover o produto dentro da sua respectiva categoria.
    - Integrado o agrupamento dinâmico via `useMemo` com persistência instantânea no Supabase através do `saveConfig` em `useSettingsLogic.ts`.

36. **Sincronização Rigorosa da Ordem de Categorias nas Telas Operacionais (Barraca e Fábrica):**
    - Identificado que `Stall.tsx` e `Factory.tsx` estavam forçando um `sort` alfabético (`localeCompare`), o que sobrescrevia a ordem personalizada das categorias configurada pelo usuário.
    - Removida a ordenação forçada A-Z e aplicada a preservação estrita da ordem sequencial definida na estrutura (`section.items`), garantindo que tanto as categorias quanto os itens apareçam na Barraca e na Fábrica na ordem exata definida pelo proprietário.

37. **Lançamento do Fechamento de Estoque & Auditoria por Operador (`Stock.tsx`):**
    - Adicionada a aba "Fechamento de Estoque" na central de Estoque com filtros por período: Diário (Hoje), Semanal, Mensal e Geral.
    - **KPIs do Balanço**: Métricas consolidadas em tempo real de Entradas/Produção (+), Saídas/Vendas (-), Perdas/Quebras com prejuízo estimado em R$, e Balanço Líquido do fluxo de mercadorias.
    - **Painel de Responsabilidade & Lançamentos por Operador**: Rastreia exatamente quais colaboradores mais abasteceram ou movimentaram estoque no período, com badge de "Maior Abastecedor" para o líder de adições e detalhamento de ações.
    - **Balanço por Produto**: Tabela de conferência item a item com entradas, saídas, perdas e saldo físico em estoque.
    - **Exportação em PDF**: Emissão instantânea do relatório executivo de Fechamento de Estoque (`jspdf` e `jspdf-autotable`) com cabeçalho, tabelas de operadores e inventário.



