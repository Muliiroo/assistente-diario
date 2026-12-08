// Enviador de vagas com 1 clique (local, http://127.0.0.1:3848)
// Recebe a vaga do painel, abre o navegador (perfil persistente), preenche e envia.
// Nunca resolve captcha nem inventa respostas: se travar, deixa a janela aberta para você.
const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const PORT = 3848;
const ROOT = __dirname;
const CONFIG_FILE = path.join(ROOT, "config.json");
const PROFILE_DIR = path.join(ROOT, "perfil-navegador");
const ALLOWED_ORIGINS = ["http://127.0.0.1:3847", "http://localhost:3847"];

function loadConfig() {
  if (!fs.existsSync(CONFIG_FILE)) {
    throw new Error("config.json não encontrado. Copie config.exemplo.json para config.json e preencha.");
  }
  return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
}

const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// campo -> palavras-chave (label / placeholder / name / id / aria-label)
const FIELD_RULES = [
  ["email", ["e-mail", "email"]],
  ["telefone", ["telefone", "celular", "phone", "whatsapp", "mobile"]],
  ["linkedin", ["linkedin"]],
  ["github", ["github"]],
  ["portfolio", ["portfolio", "portfólio", "website", "site pessoal"]],
  ["cpf", ["cpf"]],
  ["cep", ["cep", "zip", "codigo postal"]],
  ["endereco", ["endereco", "endereço", "logradouro", "rua"]],
  ["numero", ["numero", "número"]],
  ["bairro", ["bairro"]],
  ["uf", ["uf", "estado"]],
  ["cidade", ["cidade", "city", "localizacao", "localização", "location"]],
  ["salario", ["pretensao", "pretensão", "salario", "salário", "salary"]],
  ["nome", ["nome completo", "full name", "nome", "name"]],
  ["carta", ["carta", "apresentacao", "apresentação", "cover", "mensagem", "sobre voce", "sobre você"]]
];

function valueFor(key, cfg, job) {
  const p = cfg.perfil;
  switch (key) {
    case "email": return p.email;
    case "telefone": return p.telefone;
    case "linkedin": return p.linkedin;
    case "github": return p.github;
    case "portfolio": return p.portfolio || p.github;
    case "cidade": return (p.cidade || "").split(",")[0].trim();
    case "cpf": return p.cpf;
    case "cep": return p.cep;
    case "endereco": return p.endereco;
    case "numero": return p.numero;
    case "bairro": return p.bairro;
    case "uf": return p.uf;
    case "salario": return p.pretensaoSalarial;
    case "nome": return p.nome;
    case "carta": return (job.carta || cfg.cartaPadrao || "")
      .replaceAll("{empresa}", job.company || "")
      .replaceAll("{cargo}", job.title || "");
    default: return "";
  }
}

async function describeField(el) {
  return el.evaluate((n) => {
    const id = n.id;
    let label = "";
    if (id) {
      const l = document.querySelector(`label[for="${CSS.escape(id)}"]`);
      if (l) label = l.innerText;
    }
    if (!label) {
      const wrap = n.closest("label");
      if (wrap) label = wrap.innerText;
    }
    return [label, n.placeholder, n.name, n.id, n.getAttribute("aria-label"), n.type].filter(Boolean).join(" | ");
  });
}

function matchKey(desc) {
  const d = norm(desc);
  for (const [key, words] of FIELD_RULES) {
    if (words.some((w) => d.includes(norm(w)))) return key;
  }
  return null;
}

async function hasCaptcha(page) {
  return page.evaluate(() =>
    !!document.querySelector(
      'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], .g-recaptcha, .h-captcha, .cf-turnstile'
    )
  );
}

async function dismissCookies(page) {
  for (const re of [/ok, entendi/i, /aceitar/i, /accept/i, /concordo/i, /entendi/i]) {
    const b = page.locator("button, a").filter({ hasText: re }).locator("visible=true").first();
    if (await b.count()) { await b.click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(400); }
  }
}

async function clickApplyButton(page) {
  await dismissCookies(page);
  const names = [/inscrever-se/i, /candidatar/i, /candidate-se/i, /enviar candidatura/i, /apply/i, /quero me candidatar/i];
  for (const re of names) {
    const loc = page.locator("button, a, [role=button], input[type=submit]").filter({ hasText: re }).locator("visible=true").first();
    if (await loc.count()) {
      try {
        const ctx = page.context();
        const [np] = await Promise.all([
          ctx.waitForEvent("page", { timeout: 5000 }).catch(() => null),
          loc.click({ timeout: 4000 })
        ]);
        const target = np || page;
        await target.waitForLoadState("domcontentloaded").catch(() => {});
        await target.waitForTimeout(2000);
        return target;
      } catch { /* tenta o próximo */ }
    }
  }
  return page;
}

async function pickCvInput(files) {
  const n = await files.count();
  for (let i = 0; i < n; i++) {
    const d = norm(await files.nth(i).evaluate((e) => `${e.id} ${e.name} ${e.accept}`));
    if (/cv|curric|resume|pdf|arquivo/.test(d) && !/avatar|foto|photo/.test(d)) return files.nth(i);
  }
  return files.last();
}

async function fillForm(page, cfg, job) {
  const filled = [];
  const unknown = [];

  const inputs = page.locator("input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=file]):not([type=checkbox]):not([type=radio]), textarea, select");
  const total = await inputs.count();
  for (let i = 0; i < total; i++) {
    const el = inputs.nth(i);
    if (!(await el.isVisible().catch(() => false))) continue;
    if (!(await el.isEditable().catch(() => false))) continue;
    const desc = await describeField(el);
    const required = await el.evaluate((n) => n.required || n.getAttribute("aria-required") === "true");
    const current = await el.inputValue().catch(() => "");
    if (current) continue;
    const key = matchKey(desc);
    const val = key ? valueFor(key, cfg, job) : "";
    if (key && val) {
      await el.fill(String(val)).catch(() => {});
      filled.push(key);
    } else if (required) {
      unknown.push(desc.split("|")[0].trim() || "(campo obrigatório sem nome)");
    }
  }

  const files = page.locator("input[type=file]");
  if (await files.count()) {
    if (cfg.curriculoPdf && fs.existsSync(cfg.curriculoPdf)) {
      await (await pickCvInput(files)).setInputFiles(cfg.curriculoPdf).catch(() => {});
      filled.push("curriculo");
    } else {
      unknown.push("Currículo (configure curriculoPdf em config.json)");
    }
  }
  return { filled, unknown };
}

async function clickSubmit(page) {
  const names = [/enviar candidatura/i, /enviar/i, /candidatar/i, /submit/i, /finalizar/i, /apply/i];
  for (const re of names) {
    const btn = page.getByRole("button", { name: re }).last();
    if (await btn.count()) {
      try {
        await btn.click({ timeout: 4000 });
        await page.waitForTimeout(3000);
        return true;
      } catch { /* continua */ }
    }
  }
  return false;
}

async function looksSuccessful(page) {
  const txt = norm(await page.evaluate(() => document.body.innerText).catch(() => ""));
  return ["candidatura enviada", "candidatura realizada", "recebemos sua candidatura", "obrigado por se candidatar",
    "application submitted", "thank you for applying", "inscricao realizada", "candidatura foi enviada"]
    .some((w) => txt.includes(w));
}

let busy = false;

async function enviarVaga(job) {
  const cfg = loadConfig();
  if (!job?.url || !/^https?:\/\//i.test(job.url)) {
    return { status: "erro", mensagem: "Vaga sem URL válida." };
  }
  const profileDir = cfg.navegador === "chrome" ? path.join(ROOT, "perfil-chrome") : PROFILE_DIR;
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    channel: cfg.navegador || undefined,
    viewport: null
  });
  const page = context.pages()[0] || (await context.newPage());
  let keepOpen = false;
  try {
    await page.goto(job.url, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(2000);

    const target = await clickApplyButton(page);
    await target.bringToFront();

    const { filled, unknown } = await fillForm(target, cfg, job);
    if (unknown.length) {
      keepOpen = true;
      return {
        status: "precisa_de_voce",
        mensagem: `Preenchi (${filled.join(", ") || "nada"}), mas faltam campos: ${unknown.join("; ")}. Complete na janela aberta e envie.`
      };
    }
    if (!filled.length) {
      keepOpen = true;
      return { status: "precisa_de_voce", mensagem: "Não encontrei formulário (talvez precise de login). Faça login/envio na janela aberta." };
    }

    if (await hasCaptcha(target)) {
      keepOpen = true;
      return { status: "preenchido", mensagem: `Preenchi (${filled.join(", ")}). Este site exige captcha: resolva-o, marque os termos e clique em enviar na janela aberta.` };
    }

    if (cfg.confirmarAntesDeEnviar === true) {
      keepOpen = true;
      return { status: "preenchido", mensagem: "Formulário preenchido. Revise e envie na janela aberta." };
    }

    const clicked = await clickSubmit(target);
    if (!clicked) {
      keepOpen = true;
      return { status: "precisa_de_voce", mensagem: "Formulário preenchido, mas não achei o botão de envio. Finalize na janela aberta." };
    }
    if (await looksSuccessful(target)) {
      return { status: "enviado", mensagem: `Candidatura enviada (${filled.join(", ")}).` };
    }
    keepOpen = true;
    return { status: "incerto", mensagem: "Cliquei em enviar, mas não consegui confirmar. Verifique a janela aberta." };
  } catch (err) {
    keepOpen = true;
    return { status: "erro", mensagem: String(err.message || err) };
  } finally {
    if (!keepOpen) await context.close().catch(() => {});
    else context.on("close", () => {});
  }
}

function send(res, code, body, origin) {
  const headers = { "Content-Type": "application/json; charset=utf-8" };
  if (ALLOWED_ORIGINS.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Allow-Methods"] = "POST, GET, OPTIONS";
  }
  res.writeHead(code, headers);
  res.end(JSON.stringify(body));
}

http.createServer((req, res) => {
  const origin = req.headers.origin || "";
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return send(res, 403, { error: "Origem não autorizada" }, origin);
  if (req.method === "OPTIONS") return send(res, 204, {}, origin);
  if (req.method === "GET" && req.url === "/status") return send(res, 200, { ok: true, ocupado: busy }, origin);

  if (req.method === "POST" && req.url === "/enviar") {
    if (busy) return send(res, 409, { status: "erro", mensagem: "Já existe um envio em andamento." }, origin);
    let body = "";
    req.on("data", (c) => { body += c; if (body.length > 200000) req.destroy(); });
    req.on("end", async () => {
      busy = true;
      try {
        const { job } = JSON.parse(body || "{}");
        send(res, 200, await enviarVaga(job), origin);
      } catch (e) {
        send(res, 500, { status: "erro", mensagem: String(e.message || e) }, origin);
      } finally {
        busy = false;
      }
    });
    return;
  }
  send(res, 404, { error: "não encontrado" }, origin);
}).listen(PORT, "127.0.0.1", () => console.log(`Enviador pronto em http://127.0.0.1:${PORT}`));
