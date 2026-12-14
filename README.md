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

### 1. Modo App Desktop (Windows)
Para usar como um aplicativo nativo no computador (com janela própria, ícone na Área de Trabalho/Menu Iniciar, bandeja do sistema, notificações de lembretes e atalho global `Ctrl+Alt+M` para Captura Rápida):
- Execute uma vez o instalador:
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop\instalar-app.ps1
  ```
- O runtime do Electron é instalado fora da pasta do OneDrive (em `%LOCALAPPDATA%\MeuDiaApp`) e cria o atalho **Meu Dia** na Área de Trabalho e no Menu Iniciar.
- Ao fechar a janela, o aplicativo continua na bandeja do Windows sincronizando com `dados.json` e disparando lembretes da agenda. Você também pode abrir manualmente via `desktop\abrir-app.vbs` e habilitar **Iniciar com o Windows** no menu da bandeja.

### 2. Modo Local (sincronizado com `dados.json`)
No Windows, dê um duplo clique em `abrir-painel.bat` (ou execute `server.ps1`).  
O painel abre em `http://127.0.0.1:3847/` e sincroniza automaticamente em tempo real com o arquivo `dados.json` local.

### 3. Modo Web (Vercel / Firebase Hosting)
Ao abrir pela internet:
- Na primeira visita, o painel carrega os dados fictícios de `dados.exemplo.json`.
- Todas as alterações ficam salvas automaticamente no navegador (`localStorage`).
- Use os botões **Exportar (`⤓`)** e **Importar (`⤒`)** na barra lateral para fazer backup ou transferir seu `dados.json` entre dispositivos.

## Privacidade e `.gitignore`

O arquivo `dados.json` (onde ficam seus dados pessoais locais) **está listado no `.gitignore`** e nunca é enviado para o Git ou GitHub. No repositório público fica apenas `dados.exemplo.json` com informações fictícias de demonstração.

## Deploy na Web

Veja o passo a passo completo em [`DEPLOY.md`](./DEPLOY.md) para publicar na **Vercel** (recomendado, direto pelo GitHub) ou no **Firebase Hosting**.
