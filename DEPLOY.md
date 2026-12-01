# Passo a Passo de Deploy — Meu Dia (Assistente Diário)

## Por que o Render não é necessário aqui?

Este projeto é um **aplicativo front-end 100% estático** (`index.html`, `styles.css`, `app.js` e `dados.exemplo.json`).  
O script `server.ps1` serve apenas para rodar localmente no seu Windows e gravar no arquivo `dados.json` do seu computador.

- **Vercel** ou **Firebase Hosting** já publicam sites estáticos gratuitamente com HTTPS e CDN global, sem precisar configurar servidor.
- **Quando você precisaria do Render (ou de um backend)?** Apenas se um dia criasse uma API própria em Node.js/Python com banco de dados centralizado (ex.: PostgreSQL). Se quiser sincronizar dados na nuvem entre celular e PC sem manter servidor, o próprio **Firebase Firestore** já resolve direto do front-end.

---

## Opção 1 (Recomendada — sem instalar nada): Deploy na Vercel via GitHub

A Vercel conecta direto no seu repositório do GitHub e atualiza o site automaticamente a cada `git push`.

1. Acesse [https://vercel.com](https://vercel.com) e clique em **Continue with GitHub** usando sua conta (`Muliiroo`).
2. No painel da Vercel, clique em **Add New... → Project**.
3. Localize o repositório **`assistente-diario`** e clique em **Import**.
4. Na tela de configuração:
   - **Framework Preset**: deixe como **`Other`**
   - **Root Directory**: `./`
   - **Build Command**: deixe vazio (não há etapa de build)
   - **Output Directory**: deixe vazio (ou `.`)
5. Clique em **Deploy**.

Em poucos segundos você receberá uma URL pública no formato `https://assistente-diario-...vercel.app`.  
O arquivo `vercel.json` já está pronto no projeto com cabeçalhos de segurança e URLs limpas.

---

## Opção 2: Deploy no Firebase Hosting

Se preferir hospedar no Google Firebase (especialmente útil caso queira integrar autenticação e banco Firestore no futuro):

1. **Instale o Node.js LTS** (necessário para a CLI do Firebase) em [https://nodejs.org](https://nodejs.org).
2. Abra o PowerShell e instale o Firebase CLI globalmente:
   ```powershell
   npm install -g firebase-tools
   ```
3. Faça login na sua conta Google:
   ```powershell
   firebase login
   ```
4. Crie um projeto no [Firebase Console](https://console.firebase.google.com/) (ex.: `meu-dia-assistente`).
5. Na pasta `assistente-diario`, associe o projeto (o arquivo `firebase.json` já está configurado):
   ```powershell
   firebase use --add
   ```
   *(Ou rode `firebase init hosting`, escolhendo o projeto existente, diretório público `.`, e recusando sobrescrever o `index.html` e o `firebase.json`.)*
6. Publique o site:
   ```powershell
   firebase deploy --only hosting
   ```

Ao final, o terminal mostrará a URL pública em `https://<seu-projeto>.web.app`.

---

## Conceito de `.gitignore` e comandos úteis

O arquivo `.gitignore` lista arquivos e pastas que o Git **não deve rastrear nem enviar para o GitHub** — como dados pessoais (`dados.json`), chaves secretas (`.env`), caches de deploy (`.vercel/`, `.firebase/`) e `node_modules/`.

Comandos úteis no dia a dia:

```powershell
# Ver quais arquivos serão enviados no commit (dados.json nunca deve aparecer)
git status

# Confirmar que dados.json está realmente protegido pelo .gitignore
git check-ignore -v dados.json
```
