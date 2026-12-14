"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");

const DEFAULT_ROOT = path.resolve(__dirname, "..");
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_BRIDGE_BODY_BYTES = 65536;

const ALLOWED_FILES = new Set([
  "index.html",
  "styles.css",
  "app.js",
  "radar.js",
  "gemini-assistant.js",
  "assistente-local.js",
  "dados.exemplo.json",
  "google-apps-script/code.gs"
]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".gs": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

const CSP_VALUE =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
  "connect-src 'self' https://generativelanguage.googleapis.com https://remotive.com https://jobicy.com https://api.github.com http://127.0.0.1:3848; " +
  "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

const RADAR_SOURCES = [
  { kind: "remotar", label: "remotar:suporte", url: "https://api.remotar.com.br/jobs?search=suporte&limit=20" },
  { kind: "remotar", label: "remotar:suporte_tec", url: "https://api.remotar.com.br/jobs?search=suporte%20tecnico&limit=20" },
  { kind: "remotar", label: "remotar:help_desk", url: "https://api.remotar.com.br/jobs?search=help%20desk&limit=15" },
  { kind: "remotar", label: "remotar:qa_junior", url: "https://api.remotar.com.br/jobs?search=qa%20junior&limit=15" },
  { kind: "remotar", label: "remotar:sistemas", url: "https://api.remotar.com.br/jobs?search=analista%20de%20sistemas&limit=15" },
  { kind: "jobicy", label: "jobicy:brazil", url: "https://jobicy.com/api/jobs?count=25&geo=brazil" },
  { kind: "jobicy", label: "jobicy:support", url: "https://jobicy.com/api/jobs?count=15&tag=support" },
  { kind: "jobicy", label: "jobicy:qa", url: "https://jobicy.com/api/jobs?count=15&tag=qa" },
  { kind: "remotive", label: "remotive:support", url: "https://remotive.com/api/remote-jobs?category=customer-support&limit=20" },
  { kind: "remotive", label: "remotive:qa", url: "https://remotive.com/api/remote-jobs?category=qa&limit=10" },
  { kind: "github", label: "github:qa-brasil", url: "https://api.github.com/repos/qa-brasil/vagas/issues?state=open&per_page=10" },
  { kind: "github", label: "github:frontendbr", url: "https://api.github.com/repos/frontendbr/vagas/issues?state=open&per_page=10" },
  { kind: "github", label: "github:backend-br", url: "https://api.github.com/repos/backend-br/vagas/issues?state=open&per_page=10" }
];

function sendResponse(res, statusCode, contentType, body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ""), "utf8");
  res.writeHead(statusCode, {
    "Content-Type": contentType,
    "Content-Length": buf.length,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": CSP_VALUE,
    Connection: "close"
  });
  res.end(buf);
}

function sendJson(res, statusCode, data) {
  const jsonText = typeof data === "string" ? data : JSON.stringify(data);
  sendResponse(res, statusCode, "application/json; charset=utf-8", jsonText);
}

function readRequestBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    const fail = (status, message) => {
      if (settled) return;
      settled = true;
      const err = new Error(message);
      err.statusCode = status;
      reject(err);
    };

    const declaredLen = Number(req.headers["content-length"]);
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      req.resume();
      fail(413, "Payload excede o limite");
      return;
    }

    req.on("data", (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        fail(413, "Payload excede o limite");
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString("utf8"));
    });

    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      err.statusCode = 400;
      reject(err);
    });
  });
}

function writeAtomic(filePath, content) {
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, content, "utf8");
  fs.renameSync(tmpPath, filePath);
}

function cleanJobText(raw, maxLen = 900) {
  if (!raw || typeof raw !== "string") return "";
  let clean = raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length > maxLen) {
    clean = clean.slice(0, maxLen);
  }
  return clean;
}

function formatOffsetIso(date = new Date()) {
  const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, "0");
  const tzOffsetMin = -date.getTimezoneOffset();
  const sign = tzOffsetMin >= 0 ? "+" : "-";
  const absMin = Math.abs(tzOffsetMin);
  const hh = pad(absMin / 60);
  const mm = pad(absMin % 60);
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${hh}:${mm}`
  );
}

async function invokeRadarSearch() {
  const settled = await Promise.allSettled(
    RADAR_SOURCES.map(async (src) => {
      const resp = await fetch(src.url, {
        method: "GET",
        headers: {
          "User-Agent": "MeuDiaRadar/2.0",
          Accept: "application/json"
        },
        signal: AbortSignal.timeout(9000)
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      return await resp.json();
    })
  );

  const seenIds = new Set();
  const jobs = [];
  const counts = { remotar: 0, jobicy: 0, remotive: 0, github: 0 };
  const errors = [];

  for (let i = 0; i < RADAR_SOURCES.length; i++) {
    const src = RADAR_SOURCES[i];
    const outcome = settled[i];
    if (!outcome || outcome.status !== "fulfilled") {
      errors.push(src.label);
      continue;
    }

    const payload = outcome.value;
    try {
      if (src.kind === "remotar") {
        const items = Array.isArray(payload?.data) ? payload.data : [];
        for (const item of items) {
          if (!item || !item.id || !item.title) continue;
          const id = `rmt_${String(item.id)}`;
          if (seenIds.has(id)) continue;

          const link = item.externalLink ? String(item.externalLink) : `https://remotar.com.br/job/${String(item.id)}`;
          if (!/^https?:\/\//i.test(link)) continue;
          seenIds.add(id);

          const compName =
            (item.company && item.company.name && String(item.company.name)) ||
            (item.companyDisplayName && String(item.companyDisplayName)) ||
            "Empresa via Remotar";
          const typeRaw = String(item.type || "").toLowerCase();
          let modelLabel = typeRaw === "hybrid" ? "Híbrido" : typeRaw === "onsite" ? "Presencial" : "Remoto";
          const cityState = [item.city, item.state].map((s) => String(s || "").trim()).filter(Boolean);
          const locLabel = cityState.length ? cityState.join("/") : modelLabel;
          if (modelLabel === "Híbrido" && /São Paulo|\bSP\b/i.test(locLabel)) {
            modelLabel = "Híbrido (SP)";
          }

          const tags = [];
          if (Array.isArray(item.jobTags)) {
            for (const tg of item.jobTags) {
              if (tg && tg.name) tags.push(String(tg.name));
            }
          }
          if (Array.isArray(item.jobCategories)) {
            for (const ct of item.jobCategories) {
              if (ct && ct.name) tags.push(String(ct.name));
            }
          }

          jobs.push({
            id,
            source: "remotar",
            platform: "Remotar",
            type: "CLT",
            company: compName.trim(),
            title: String(item.title).trim(),
            model: modelLabel,
            location: locLabel,
            description: cleanJobText(`${item.description || ""} ${item.jobRequirements || ""}`, 900),
            tags,
            salary: item.jobSalary ? String(item.jobSalary) : "",
            publishedAt: item.createdAt ? String(item.createdAt) : "",
            url: link
          });
          counts.remotar++;
        }
      } else if (src.kind === "jobicy") {
        const items = Array.isArray(payload?.jobs) ? payload.jobs : [];
        for (const item of items) {
          if (!item || !item.id || !item.jobTitle) continue;
          const id = `jby_${String(item.id)}`;
          if (seenIds.has(id)) continue;

          const link = String(item.url || "");
          if (!/^https?:\/\//i.test(link)) continue;
          seenIds.add(id);

          const jobTypeStr = Array.isArray(item.jobType) ? item.jobType.join(", ") : String(item.jobType || "");
          const isFreela = /contract|freelance|part-time/i.test(jobTypeStr);
          let salaryStr = "";
          if (item.annualSalaryMin || item.annualSalaryMax) {
            const cur = item.salaryCurrency ? String(item.salaryCurrency) : "USD";
            salaryStr = `${cur} ${item.annualSalaryMin || ""}-${item.annualSalaryMax || ""}`;
          }

          const descText = item.jobDescription ? String(item.jobDescription) : String(item.jobExcerpt || "");
          jobs.push({
            id,
            source: "jobicy",
            platform: "Jobicy",
            type: isFreela ? "FREELA" : "CLT",
            company: item.companyName ? String(item.companyName).trim() : "Empresa Remota",
            title: cleanJobText(String(item.jobTitle), 180),
            model: "Remoto",
            location: item.jobGeo ? String(item.jobGeo).trim() : "Remoto",
            description: cleanJobText(descText, 900),
            tags: [jobTypeStr, String(item.jobLevel || "")].filter((s) => s.trim().length > 0),
            salary: salaryStr,
            publishedAt: item.pubDate ? String(item.pubDate) : "",
            url: link
          });
          counts.jobicy++;
        }
      } else if (src.kind === "remotive") {
        const items = Array.isArray(payload?.jobs) ? payload.jobs : [];
        for (const item of items) {
          if (!item || !item.id || !item.title) continue;
          const id = `rmv_${String(item.id)}`;
          if (seenIds.has(id)) continue;

          const link = String(item.url || "");
          if (!/^https?:\/\//i.test(link)) continue;
          seenIds.add(id);

          const jobTypeStr = String(item.job_type || "");
          const isFreela = /contract|freelance/i.test(jobTypeStr);
          const tagsList = Array.isArray(item.tags)
            ? item.tags.map((t) => String(t || "")).filter((t) => t.trim().length > 0)
            : [];

          jobs.push({
            id,
            source: "remotive",
            platform: "Remotive",
            type: isFreela ? "FREELA" : "CLT",
            company: item.company_name ? String(item.company_name).trim() : "Empresa Remota",
            title: String(item.title).trim(),
            model: "Remoto",
            location: item.candidate_required_location ? String(item.candidate_required_location).trim() : "Internacional",
            description: cleanJobText(String(item.description || ""), 900),
            tags: tagsList,
            salary: item.salary ? String(item.salary) : "",
            publishedAt: item.publication_date ? String(item.publication_date) : "",
            url: link
          });
          counts.remotive++;
        }
      } else if (src.kind === "github") {
        const items = Array.isArray(payload) ? payload : [];
        const repoTag = src.label.split(":")[1] || "github";
        for (const item of items) {
          if (!item || item.pull_request || !item.id || !item.title) continue;
          const id = `gh_${String(item.id)}`;
          if (seenIds.has(id)) continue;

          const link = String(item.html_url || "");
          if (!/^https?:\/\//i.test(link)) continue;
          seenIds.add(id);

          const labels = Array.isArray(item.labels)
            ? item.labels.map((l) => String(l?.name || "")).filter((s) => s.trim().length > 0)
            : [];
          const titleStr = String(item.title).trim();
          const combined = `${titleStr} ${labels.join(" ")}`;
          const isRemote = /remoto|remote|home office/i.test(combined);
          const isSP = /s[aã]o paulo|\bsp\b/i.test(combined);
          const modelLabel = isRemote ? "Remoto" : isSP ? "Híbrido (SP)" : "Brasil";
          const isFreela = /freela|freelance|pj/i.test(combined);

          jobs.push({
            id,
            source: "github",
            platform: `GitHub (${repoTag})`,
            type: isFreela ? "FREELA" : "CLT",
            company: `Comunidade ${repoTag}`,
            title: titleStr,
            model: modelLabel,
            location: isSP ? "São Paulo" : isRemote ? "Remoto" : "Brasil",
            description: cleanJobText(String(item.body || ""), 900),
            tags: labels,
            salary: "",
            publishedAt: item.created_at ? String(item.created_at) : "",
            url: link
          });
          counts.github++;
        }
      }
    } catch (_) {
      errors.push(src.label);
    }
  }

  return {
    ok: true,
    fetchedAt: formatOffsetIso(),
    sources: counts,
    errors,
    jobs
  };
}

function getGoogleBridgeConfig(googleBridgeFile) {
  if (!fs.existsSync(googleBridgeFile)) return null;
  try {
    const raw = fs.readFileSync(googleBridgeFile, "utf8");
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

async function invokeGoogleBridgeRequest(googleBridgeFile, action, httpMethod = "GET", jsonBody = "") {
  const cfg = getGoogleBridgeConfig(googleBridgeFile);
  if (!cfg || !String(cfg.webAppUrl || "").trim() || !String(cfg.token || "").trim()) {
    return {
      status: 400,
      body: JSON.stringify({
        ok: false,
        error: "Ponte Google nao configurada. Preencha URL e Token na aba Gmail & Sheets."
      })
    };
  }

  const baseUrl = String(cfg.webAppUrl);
  const sep = baseUrl.includes("?") ? "&" : "?";
  const targetUrl = `${baseUrl}${sep}action=${encodeURIComponent(action)}&token=${encodeURIComponent(String(cfg.token))}`;

  try {
    const init = {
      method: httpMethod,
      redirect: "follow",
      signal: AbortSignal.timeout(18000)
    };
    if (httpMethod === "POST") {
      init.headers = { "Content-Type": "application/json; charset=utf-8" };
      init.body = jsonBody;
    }
    const resp = await fetch(targetUrl, init);
    const respText = await resp.text();
    if (!respText || !respText.trim()) {
      return {
        status: 502,
        body: JSON.stringify({ ok: false, error: "Resposta vazia do Google Apps Script." })
      };
    }
    return { status: resp.status, body: respText };
  } catch (err) {
    const errMsg = String(err && err.message ? err.message : err).replace(/"/g, "'");
    return {
      status: 502,
      body: JSON.stringify({ ok: false, error: `Falha ao conectar ao Google Apps Script: ${errMsg}` })
    };
  }
}

async function isExistingMeuDiaServer(port) {
  try {
    const resp = await fetch(`http://127.0.0.1:${port}/api/dados`, {
      method: "GET",
      signal: AbortSignal.timeout(1500)
    });
    if (!resp.ok) return false;
    const data = await resp.json();
    return Boolean(
      data &&
        typeof data === "object" &&
        !Array.isArray(data) &&
        (Object.prototype.hasOwnProperty.call(data, "perfil") ||
          Object.prototype.hasOwnProperty.call(data, "tarefas"))
    );
  } catch (_) {
    return false;
  }
}

function createServerInstance(rootDir) {
  const resolvedRoot = path.resolve(rootDir || DEFAULT_ROOT);
  const rootWithSep = resolvedRoot.replace(/[\\/]+$/, "") + path.sep;
  const dataFile = path.join(resolvedRoot, "dados.json");
  const googleBridgeFile = path.join(resolvedRoot, "google-bridge.json");

  let activePort = 0;
  let allowedHosts = new Set();
  let allowedOrigins = new Set();

  const server = http.createServer(async (req, res) => {
    try {
      const hostHeader = String(req.headers.host || "").trim().toLowerCase();
      const originHeader = String(req.headers.origin || "").trim().replace(/\/+$/, "").toLowerCase();

      if (!hostHeader || !allowedHosts.has(hostHeader)) {
        sendJson(res, 403, { error: "Host nao autorizado" });
        return;
      }

      if (originHeader && !allowedOrigins.has(originHeader)) {
        sendJson(res, 403, { error: "Origem nao autorizada" });
        return;
      }

      const method = String(req.method || "GET").toUpperCase();
      const rawUrl = String(req.url || "/");
      const reqPath = rawUrl.split("?")[0];
      const contentTypeHeader = String(req.headers["content-type"] || "").trim().toLowerCase();

      if (reqPath === "/api/dados") {
        if (method === "GET") {
          const jsonText = fs.existsSync(dataFile) ? fs.readFileSync(dataFile, "utf8") : "{}";
          sendResponse(res, 200, "application/json; charset=utf-8", jsonText);
        } else if (method === "POST") {
          if (!contentTypeHeader.startsWith("application/json")) {
            sendJson(res, 415, { error: "Content-Type invalido" });
            return;
          }
          const bodyText = await readRequestBody(req, MAX_BODY_BYTES);
          JSON.parse(bodyText); // Valida antes de gravar
          writeAtomic(dataFile, bodyText);
          sendJson(res, 200, { ok: true });
        } else {
          sendJson(res, 405, { error: "Method not allowed" });
        }
        return;
      }

      if (reqPath === "/api/radar/buscar") {
        if (method === "GET") {
          const result = await invokeRadarSearch();
          sendJson(res, 200, result);
        } else {
          sendJson(res, 405, { error: "Method not allowed" });
        }
        return;
      }

      if (reqPath === "/api/google/config") {
        if (method === "GET") {
          const cfg = getGoogleBridgeConfig(googleBridgeFile);
          sendJson(res, 200, {
            ok: true,
            configured: Boolean(cfg && String(cfg.webAppUrl || "").trim() && String(cfg.token || "").trim()),
            webAppUrl: cfg && cfg.webAppUrl ? String(cfg.webAppUrl) : ""
          });
        } else if (method === "POST") {
          if (!contentTypeHeader.startsWith("application/json")) {
            sendJson(res, 415, { ok: false, error: "Content-Type invalido" });
            return;
          }
          const bodyText = await readRequestBody(req, MAX_BRIDGE_BODY_BYTES);
          const parsed = JSON.parse(bodyText);
          const urlVal = String(parsed?.webAppUrl || "").trim();
          let tokenVal = String(parsed?.token || "").trim();
          const prevCfg = getGoogleBridgeConfig(googleBridgeFile);
          if (!tokenVal && prevCfg && prevCfg.token) {
            tokenVal = String(prevCfg.token);
          }
          if (!/^https:\/\//i.test(urlVal)) {
            sendJson(res, 400, { ok: false, error: "URL do App da Web deve comecar com https://" });
            return;
          }
          if (!tokenVal) {
            sendJson(res, 400, { ok: false, error: "Informe o Token Secreto definido em Code.gs." });
            return;
          }
          writeAtomic(googleBridgeFile, JSON.stringify({ webAppUrl: urlVal, token: tokenVal }));
          sendJson(res, 200, { ok: true, configured: true, webAppUrl: urlVal });
        } else {
          sendJson(res, 405, { error: "Method not allowed" });
        }
        return;
      }

      if (reqPath === "/api/google/ping" || reqPath === "/api/google/gmail" || reqPath === "/api/google/calendar") {
        if (method !== "GET") {
          sendJson(res, 405, { error: "Method not allowed" });
          return;
        }
        const actionName = reqPath.replace("/api/google/", "");
        const bridgeRes = await invokeGoogleBridgeRequest(googleBridgeFile, actionName, "GET", "");
        const statusCode = bridgeRes.status === 200 ? 200 : 502;
        sendResponse(res, statusCode, "application/json; charset=utf-8", bridgeRes.body);
        return;
      }

      if (reqPath === "/api/google/sync-sheets") {
        if (method !== "POST") {
          sendJson(res, 405, { error: "Method not allowed" });
          return;
        }
        if (!contentTypeHeader.startsWith("application/json")) {
          sendJson(res, 415, { ok: false, error: "Content-Type invalido" });
          return;
        }
        const bodyText = await readRequestBody(req, MAX_BODY_BYTES);
        JSON.parse(bodyText);
        const bridgeRes = await invokeGoogleBridgeRequest(googleBridgeFile, "sync_sheets", "POST", bodyText);
        const statusCode = bridgeRes.status === 200 ? 200 : 502;
        sendResponse(res, statusCode, "application/json; charset=utf-8", bridgeRes.body);
        return;
      }

      // Arquivos estáticos na lista branca
      const normPath = reqPath === "/" ? "/index.html" : reqPath;
      const relPosix = normPath.replace(/^\/+/, "").replace(/\\/g, "/");
      if (!ALLOWED_FILES.has(relPosix.toLowerCase())) {
        sendResponse(res, 404, "text/plain; charset=utf-8", "Arquivo nao encontrado");
        return;
      }

      const fullPath = path.resolve(resolvedRoot, relPosix);
      if (
        !fullPath.toLowerCase().startsWith(rootWithSep.toLowerCase()) ||
        !fs.existsSync(fullPath) ||
        !fs.statSync(fullPath).isFile()
      ) {
        sendResponse(res, 404, "text/plain; charset=utf-8", "Arquivo nao encontrado");
        return;
      }

      const ext = path.extname(fullPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || "application/octet-stream";
      const fileBytes = fs.readFileSync(fullPath);
      sendResponse(res, 200, contentType, fileBytes);
    } catch (err) {
      const status = err && err.statusCode ? err.statusCode : 500;
      const msg = status === 413 ? "Payload excede o limite" : "Erro interno ao processar requisicao";
      sendJson(res, status, { ok: false, error: msg });
    }
  });

  server.requestTimeout = 30000;

  function updateAllowedOrigins(port) {
    activePort = port;
    allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
    allowedOrigins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
  }

  return { server, updateAllowedOrigins, getPort: () => activePort };
}

function listenOnPort(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener("listening", onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener("error", onError);
      const addr = server.address();
      resolve(addr && typeof addr === "object" ? addr.port : port);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, "127.0.0.1");
  });
}

async function startLocalServer({ rootDir = DEFAULT_ROOT, preferredPort = 3847 } = {}) {
  const { server, updateAllowedOrigins } = createServerInstance(rootDir);

  try {
    const port = await listenOnPort(server, preferredPort);
    updateAllowedOrigins(port);
    return {
      url: `http://127.0.0.1:${port}/`,
      port,
      server,
      reusedExisting: false,
      close: () =>
        new Promise((resolve) => {
          server.close(() => resolve());
        })
    };
  } catch (err) {
    if (err && err.code === "EADDRINUSE" && preferredPort > 0) {
      const reusable = await isExistingMeuDiaServer(preferredPort);
      if (reusable) {
        return {
          url: `http://127.0.0.1:${preferredPort}/`,
          port: preferredPort,
          server: null,
          reusedExisting: true,
          close: async () => {}
        };
      }
      // Porta ocupada por outro serviço: sobe em porta livre atribuída pelo SO
      const fallbackPort = await listenOnPort(server, 0);
      updateAllowedOrigins(fallbackPort);
      return {
        url: `http://127.0.0.1:${fallbackPort}/`,
        port: fallbackPort,
        server,
        reusedExisting: false,
        close: () =>
          new Promise((resolve) => {
            server.close(() => resolve());
          })
      };
    }
    throw err;
  }
}

module.exports = { startLocalServer };

if (require.main === module) {
  startLocalServer()
    .then((info) => {
      console.log(
        `Meu Dia servidor local ativo em ${info.url}` +
          (info.reusedExisting ? " (reutilizando instancia existente)" : "")
      );
    })
    .catch((err) => {
      console.error("Falha ao iniciar servidor local:", err);
      process.exit(1);
    });
}
