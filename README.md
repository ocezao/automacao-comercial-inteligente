# Automação comercial inteligente

[![Validação em main](https://github.com/ocezao/automacao-comercial-inteligente/actions/workflows/validacao.yml/badge.svg?branch=main)](https://github.com/ocezao/automacao-comercial-inteligente/actions/workflows/validacao.yml)

Fluxo n8n para priorizar pedidos de atendimento no WhatsApp e atualizar uma linha por remetente no Google Sheets. A pontuação combina intenção de compra, preço e urgência.

[Nó de qualificação](https://github.com/ocezao/automacao-comercial-inteligente/commit/4a6228ff55189a5d3e9736c48a2aac0655fb1d1f) · [Demonstração local](https://github.com/ocezao/automacao-comercial-inteligente/commit/bb9f4e9168d76ecec976b2ca138035028270a308) · [Testes](test/qualificacao.test.cjs) · [Execução de referência](https://github.com/ocezao/automacao-comercial-inteligente/actions/runs/49121144536)

## Quatro mensagens, dois contatos

O atendimento, a memória de conversa e a integração com o WhatsApp vieram da base original. Nesta versão, uma regra determinística qualifica a mensagem em paralelo com o envio da resposta. Assim, a classificação pode ser reproduzida sem consultar o modelo.

Execute `node demo.cjs` na raiz com Node.js 22 ou superior. O [exemplo](demo.cjs) carrega o código do próprio nó do workflow. Um mapa em memória representa as atualizações por remetente.

| Contato | Mensagem | Pontos | Resultado |
| --- | --- | ---: | --- |
| A | Qual o preço? | 30 | Cria como interessado |
| A, agora sem pontuação no telefone | Quero contratar hoje | 70 | Atualiza para prioritário |
| B | Quero fechar o orçamento agora | 100 | Cria como prioritário |
| B | Não quero contratar agora | 0 | Atualiza para não contatar |

A simulação verifica o estado final dos dois contatos. A resposta automática segue em outro ramo do fluxo. A classificação de recusa, sozinha, não impede o envio dessa resposta.

## Como funciona

O [workflow importável](whatsapp-ai-agent-lead-capture.json) recebe o desafio GET e as notificações POST da API do WhatsApp. O agente usa um modelo compatível com OpenAI e memória por remetente. Um pedido de atendimento humano pode seguir para o Slack, desativado por padrão. Mensagens sem texto recebem uma orientação específica.

```mermaid
flowchart TD
    W[Webhook WhatsApp] --> V{Verificação GET?}
    V -->|Sim| C[Validar token e devolver desafio]
    V -->|Não| A[Confirmar recebimento e extrair mensagem]
    A --> T{Texto?}
    T -->|Não| F[Orientação de formato]
    T -->|Sim| L[Agente com memória]
    L --> H[Preparar resposta e eventual encaminhamento]
    H --> R[WhatsApp Cloud API]
    F --> R
    H --> Q[Qualificação em JavaScript]
    Q --> S[Google Sheets por sender_wa_id]
```

## Qualificação e deduplicação

O novo nó `Qualificar contato` remove a formatação do número, valida de 8 a 15 dígitos, normaliza acentos e calcula uma pontuação por mensagem. Intenção de compra vale 50 pontos, consulta de preço vale 30 e urgência vale 20. A partir de 30 o contato vira `interessado` e a partir de 70 vira `prioritario`. Uma expressão de recusa prevalece e define `nao_contatar` com zero pontos.

| Mensagem sintética | Pontos | Classificação |
| --- | ---: | --- |
| Olá | 0 | informativo |
| Qual o preço? | 30 | interessado |
| Quero fechar o orçamento agora | 100 | prioritario |
| Não quero contratar agora | 0 | nao_contatar |

A operação `appendOrUpdate` usa `sender_wa_id` como chave e guarda a última mensagem. O nó neutraliza prefixos de fórmulas antes da gravação. A pontuação é uma heurística, sujeita a falsos positivos. A marcação de recusa descreve a mensagem atual. Para campanhas, mantenha um registro persistente de descadastro. Gravações simultâneas em Sheets podem competir. Para unicidade transacional, use um banco com restrição única.

## Instalação e configuração

Com Node.js 22 ou superior e Docker Compose v2, execute em um terminal POSIX.

```sh
git clone https://github.com/ocezao/automacao-comercial-inteligente.git
cd automacao-comercial-inteligente
node --test
node demo.cjs
cp .env.example .env
```

Defina `N8N_ENCRYPTION_KEY` em `.env` com uma chave longa e aleatória e guarde-a para reabrir as credenciais. `GENERIC_TIMEZONE` vem configurada para São Paulo. Execute `docker compose up -d` e abra http://localhost:5678. Uma instalação existente do n8n também pode importar o JSON.

1. Importe o fluxo. Edite o token de verificação, o bloco `SYSTEM_PROMPT` e as credenciais dos nós de IA e WhatsApp. Mantenha os segredos no gerenciador de credenciais do n8n.
2. Crie a aba `Leads` com os cabeçalhos `timestamp`, `sender_wa_id`, `name`, `last_message`, `score` e `stage`. Formate a coluna do remetente como texto. Conecte a credencial Google e selecione a planilha.
3. Para um ensaio, execute o nó de qualificação com `{"senderId":"5511999990000","senderName":"Teste","messageText":"Qual o preço?"}`. Confira a saída antes de conectar canais reais.
4. Para receber a Meta, configure uma URL HTTPS e valide a assinatura do corpo POST antes de encaminhá-lo ao webhook. O desafio GET verifica o cadastro inicial. Veja também [os passos de integração originais](docs/SETUP.md). A estrutura da planilha desta versão é a indicada acima.

## Testes e segurança

Os oito testes de `node --test` passaram. Eles executam o JavaScript extraído do JSON, verificam as conexões do fluxo, a chave de atualização, a pontuação e o tratamento de fórmulas. O ensaio local usou apenas dados sintéticos. Importação no n8n, mensagens reais, modelo, Slack e gravações concorrentes no Sheets precisam de validação com as respectivas contas.

Limite a retenção de mensagens e o acesso à planilha. O fluxo processa a primeira mensagem do evento e a memória em janela tem duração limitada.

## Origem, licença e manutenção

Adaptação independente de [automaziot/n8n-whatsapp-ai-agent](https://github.com/automaziot/n8n-whatsapp-ai-agent), a partir do [commit fb6923f](https://github.com/automaziot/n8n-whatsapp-ai-agent/commit/fb6923fc15c06655f8493796c4a3ae93ad859be7). O histórico da branch de origem e o aviso de copyright de Automaziot AI (automaziot.ai) estão preservados. Distribuição sob a [licença MIT](LICENSE). Ao redistribuir cópias ou partes substanciais, inclua o aviso de copyright e o texto da licença.

**Mantenedor da adaptação** — Cesar Augusto Machado · [GitHub](https://github.com/ocezao) · [LinkedIn](https://www.linkedin.com/in/cesarmachadoia/)

Desenvolvimento assistido por IA. As mudanças desta versão estão descritas acima e registradas nos commits posteriores à base original.
