# Meu Dia — Assistente Diário

Central de controle pessoal em HTML, CSS e JavaScript puro para organizar rotina, tarefas, hábitos, metas, agenda, projetos, finanças e diário em um só lugar.

## Funcionalidades

- **Visão Geral**: foco do dia, resumo de tarefas, hábitos, saldo do mês e próximos compromissos.
- **Tarefas & Ações**: filtros por status e prioridade, criação rápida e vínculo com projetos.
- **Hábitos & Metas**: acompanhamento dos últimos 7 dias, sequência (*streak*) e barras de progresso para metas.
- **Agenda & Lembretes**: compromissos, blocos de foco e lembretes por data e horário.
- **Projetos & Estudos**: acompanhamento por área (`pessoal`, `trabalho`, `estudos`) e próximo passo.
- **Radar de Vagas & Freelas**: busca ativa multi-fontes (Remotar BR, Jobicy, Remotive, GitHub Vagas BR e busca Web opcional via Gemini), pontuação automática de compatibilidade (`0–100%`) pelo perfil, assistente IA para propostas, timer de microbloco e rastreador de candidaturas integrado às metas e ao diário.
- **Finanças Pessoais**: receitas, despesas e orçamento mensal.
- **Diário & Ideias**: registros rápidos com humor, tipo e tags, além de atalho `Ctrl+K` para **Captura Rápida**.

## Como usar

### 1. Modo Local (sincronizado com `dados.json`)
No Windows, dê um duplo clique em `abrir-painel.bat` (ou execute `server.ps1`).  
O painel abre em `http://127.0.0.1:3847/` e sincroniza automaticamente em tempo real com o arquivo `dados.json` local.

### 2. Modo Web (Vercel / Firebase Hosting)
Ao abrir pela internet:
- Na primeira visita, o painel carrega os dados fictícios de `dados.exemplo.json`.
- Todas as alterações ficam salvas automaticamente no navegador (`localStorage`).
- Use os botões **Exportar (`⤓`)** e **Importar (`⤒`)** na barra lateral para fazer backup ou transferir seu `dados.json` entre dispositivos.

## Privacidade e `.gitignore`

O arquivo `dados.json` (onde ficam seus dados pessoais locais) **está listado no `.gitignore`** e nunca é enviado para o Git ou GitHub. No repositório público fica apenas `dados.exemplo.json` com informações fictícias de demonstração.

## Deploy na Web

Veja o passo a passo completo em [`DEPLOY.md`](./DEPLOY.md) para publicar na **Vercel** (recomendado, direto pelo GitHub) ou no **Firebase Hosting**.
