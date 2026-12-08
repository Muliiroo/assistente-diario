(() => {
  "use strict";

  const GEMINI_KEY_LS = "murilo_gemini_key_v1";
  const GEMINI_KEY_SS = "murilo_gemini_key_session_v1";
  const GEMINI_MODEL_LS = "murilo_gemini_model_v1";

  const DEFAULT_PROFILE_DATA = {
    resumo:
      "Graduando em ADS pela FMU (dez/2026), 4a 8m na SPDM (atendimento de alto volume — 8 atend./h — e tratamento de ocorrências no sistema da Secretaria de Saúde de SP). Foco em Suporte Técnico N1, Help Desk, Suporte a Sistemas/Implantação, QA Júnior e Dev Web Jr.",
    cargosAlvo: [
      "Suporte Técnico N1",
      "Help Desk",
      "Suporte a Sistemas",
      "Implantação",
      "Analista de Suporte",
      "QA Júnior",
      "Qualidade de Software",
      "Desenvolvedor Web Júnior"
    ],
    habilidades: [
      "Suporte Técnico",
      "Atendimento ao cliente",
      "Chamados / SLA",
      "Sistemas de Saúde (SPDM)",
      "SQL",
      "JavaScript",
      "HTML5",
      "CSS3",
      "APIs REST",
      "Testes Manuais / QA",
      "Excel / Google Sheets",
      "Power BI",
      "Git / GitHub",
      "PowerShell"
    ],
    diferenciais: [
      "4a 8m SPDM (Saúde SP)",
      "8 atendimentos/hora",
      "ADS FMU Dez/2026",
      "Certificados DIO QA",
      "Power BI Completo (Udemy, 10h)"
    ],
    modalidades: ["Remoto", "Híbrido (SP)", "Presencial (SP)"],
    localizacao: "São Paulo, SP",
    evitar: [
      "Sênior",
      "Senior",
      "Especialista",
      "Gerente",
      "Manager",
      "Diretor",
      "Lead",
      "Arquiteto",
      "Vendas",
      "SDR",
      "RH",
      "Marketing",
      "Designer",
      "SAP"
    ],
    compatibilidadeMinima: 45,
    buscaAutomaticaAoAbrir: true
  };

  const DEFAULT_RADAR = {
    perfil: structuredClone(DEFAULT_PROFILE_DATA),
    ultimaBuscaEm: "",
    ultimaBuscaResumo: "",
    ocultadasIds: [],
    vagas: [],
    candidaturas: []
  };

  let bridge = null;
  let currentMode = "ALL";
  let filterRole = "ALL";
  let filterLoc = "ALL";
  let filterTime = "r86400";
  let filterStatus = "ativas";
  let searchQuery = "";
  let minScoreFilter = 45;
  let isSearching = false;
  let isSearchingWeb = false;
  let lastAnalyzedResult = null;
  let lastPitchInteractionId = null;
  let topThreeUrls = [];

  // Timer 25 min
  let timerSeconds = 25 * 60;
  let timerInterval = null;
  let autoCheckInterval = null;

  /* ---------- Helpers ---------- */
  function norm(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function safeHref(url) {
    const trimmed = String(url || "").trim();
    return /^https?:\/\/\S+$/i.test(trimmed) ? bridge.esc(trimmed) : "#";
  }

  function splitCsv(value) {
    return String(value || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function stripHtml(raw, maxLen = 900) {
    const clean = String(raw || "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/\s+/g, " ")
      .trim();
    return clean.length > maxLen ? clean.slice(0, maxLen) : clean;
  }

  function getRadar() {
    const state = bridge.getState();
    if (!state.radar || typeof state.radar !== "object") {
      state.radar = structuredClone(DEFAULT_RADAR);
    }
    return state.radar;
  }

  function getProfile() {
    const radar = getRadar();
    return radar.perfil || DEFAULT_PROFILE_DATA;
  }

  function normalizeList(val, fallback) {
    if (Array.isArray(val)) {
      return val.map((x) => String(x || "").trim()).filter(Boolean);
    }
    return [...fallback];
  }

  function normalizeRadar(raw) {
    const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const p = src.perfil && typeof src.perfil === "object" ? src.perfil : {};
    const out = structuredClone(DEFAULT_RADAR);

    out.perfil = {
      resumo:
        typeof p.resumo === "string" && p.resumo.trim()
          ? p.resumo.trim()
          : DEFAULT_PROFILE_DATA.resumo,
      cargosAlvo: normalizeList(p.cargosAlvo, DEFAULT_PROFILE_DATA.cargosAlvo),
      habilidades: normalizeList(p.habilidades, DEFAULT_PROFILE_DATA.habilidades),
      diferenciais: normalizeList(p.diferenciais, DEFAULT_PROFILE_DATA.diferenciais),
      modalidades: normalizeList(p.modalidades, DEFAULT_PROFILE_DATA.modalidades),
      localizacao:
        typeof p.localizacao === "string" && p.localizacao.trim()
          ? p.localizacao.trim()
          : DEFAULT_PROFILE_DATA.localizacao,
      evitar: normalizeList(p.evitar, DEFAULT_PROFILE_DATA.evitar),
      compatibilidadeMinima: Number.isFinite(Number(p.compatibilidadeMinima))
        ? Math.max(0, Math.min(95, Number(p.compatibilidadeMinima)))
        : DEFAULT_PROFILE_DATA.compatibilidadeMinima,
      buscaAutomaticaAoAbrir:
        typeof p.buscaAutomaticaAoAbrir === "boolean"
          ? p.buscaAutomaticaAoAbrir
          : DEFAULT_PROFILE_DATA.buscaAutomaticaAoAbrir
    };

    out.ultimaBuscaEm = typeof src.ultimaBuscaEm === "string" ? src.ultimaBuscaEm : "";
    out.ultimaBuscaResumo = typeof src.ultimaBuscaResumo === "string" ? src.ultimaBuscaResumo : "";
    out.ocultadasIds = Array.isArray(src.ocultadasIds)
      ? src.ocultadasIds.map((id) => String(id)).slice(0, 400)
      : [];
    out.vagas = Array.isArray(src.vagas) ? src.vagas : [];
    out.candidaturas = Array.isArray(src.candidaturas) ? src.candidaturas : [];
    return out;
  }

  /* ---------- Motor de Compatibilidade ---------- */
  function detectCategory(titleNorm, bodyNorm, jobType, currentCategory) {
    if (jobType === "FREELA") {
      if (/(html|css|javascript|landing|front|site|web|pagina)/.test(titleNorm + " " + bodyNorm)) {
        return "Freela Web (HTML/CSS/JS)";
      }
      return "Freela Suporte / Dados";
    }
    if (/(suporte a sistemas|suporte de sistemas|implantacao|application support|systems support|erp|tasy|mv)/.test(titleNorm)) {
      return "Suporte a Sistemas / Implantação";
    }
    if (/(qa|qualidade|teste|testes|tester|quality assurance)/.test(titleNorm)) {
      return "QA & Qualidade de Software";
    }
    if (/(front-?end|frontend|web|javascript|desenvolvedor|developer)/.test(titleNorm) && !/(suporte|support|help desk)/.test(titleNorm)) {
      return "Dev Web Júnior (HTML/CSS/JS)";
    }
    if (/(suporte|help desk|helpdesk|service desk|atendimento|support)/.test(titleNorm)) {
      return "Suporte Técnico / Help Desk";
    }
    return currentCategory || "Suporte Técnico / Help Desk";
  }

  function scoreJobForProfile(job, perfilInput) {
    const perfil = perfilInput || DEFAULT_PROFILE_DATA;
    const titleN = norm(job.title);
    const tagsArr = Array.isArray(job.tags)
      ? job.tags
      : typeof job.tags === "string" && job.tags.trim()
        ? [job.tags.trim()]
        : [];
    const bodyN = norm([job.description, job.note, tagsArr.join(" ")].join(" "));
    const fullN = `${titleN} ${bodyN} ${norm(job.company)} ${norm(job.location)} ${norm(job.model)}`;
    const locN = norm(`${job.location || ""} ${job.model || ""}`);

    let score = 14;
    const reasons = [];

    // 1. Aderência do cargo / título (até +42)
    let titleMatchPts = 0;
    const matchedTargets = [];
    for (const target of perfil.cargosAlvo || []) {
      const tNorm = norm(target);
      if (!tNorm) continue;
      if (titleN.includes(tNorm)) {
        titleMatchPts = Math.max(titleMatchPts, 40);
        matchedTargets.push(target);
      } else {
        const tokens = tNorm.split(" ").filter((w) => w.length > 2 && !["de", "da", "do", "em", "junior", "n1"].includes(w));
        if (tokens.length >= 2 && tokens.every((tk) => titleN.includes(tk))) {
          titleMatchPts = Math.max(titleMatchPts, 34);
          matchedTargets.push(target);
        }
      }
    }

    if (titleMatchPts === 0) {
      if (/(suporte tecnico|help desk|helpdesk|service desk|technical support|it support|support engineer|suporte a sistemas|suporte de sistemas|implantacao)/.test(titleN)) {
        titleMatchPts = 38;
        reasons.push("Cargo direto de Suporte / Help Desk");
      } else if (/(analista de suporte|tecnico de suporte|customer support|client support|support analyst|application support)/.test(titleN)) {
        titleMatchPts = 34;
        reasons.push("Atuação alinhada a Suporte");
      } else if (/(qa|qualidade de software|quality assurance|analista de testes|tester)/.test(titleN)) {
        titleMatchPts = 32;
        reasons.push("Frente QA / Qualidade");
      } else if (/(desenvolvedor web|front-?end|frontend|analista de sistemas)/.test(titleN)) {
        titleMatchPts = 26;
        reasons.push("Frente Web / Sistemas");
      } else if (/(suporte|support|atendimento|chamado|sla|planilha|excel)/.test(bodyN)) {
        titleMatchPts = 14;
      }
    } else {
      reasons.push(`Alvo: ${matchedTargets[0]}`);
    }
    score += Math.min(42, titleMatchPts);

    // 2. Senioridade (-42 a +16)
    if (/\b(junior|jr|n1|nivel 1|assistente|estagio|trainee|entry|associate|i)\b/.test(titleN)) {
      score += 16;
      reasons.push("Nível Júnior / N1");
    } else if (/\b(senior|sr|especialista|specialist|lead|tech lead|manager|gerente|diretor|director|head|staff|principal|chief|arquiteto|architect)\b/.test(titleN)) {
      score -= 42;
    } else if (/\b(pleno|mid-?level|ii|iii)\b/.test(titleN)) {
      score -= 10;
    } else {
      score += 4;
    }

    // 3. Skills e diferencial SPDM/Saúde (até +28)
    let skillPts = 0;
    const matchedSkills = [];
    const skillChecks = [
      { label: "Atendimento / Chamados", re: /(atendimento|chamado|ticket|sla|help desk|service desk|zendesk|freshdesk|movidesk|jira|glpi)/ },
      { label: "Suporte a Sistemas", re: /(sistema|implantacao|erp|ocorrencia|triagem|onboarding|treinamento)/ },
      { label: "SQL / Dados", re: /\b(sql|banco de dados|mysql|postgres|excel|planilha|sheets|power bi)\b/ },
      { label: "Web JS/HTML/CSS", re: /(javascript|html|css|rest|api|frontend|front-end)/ },
      { label: "QA / Testes", re: /(teste|testes|qa|qualidade|bug|homologacao|cypress|selenium)/ },
      { label: "Git / Automação", re: /\b(git|github|powershell|automacao|windows|linux|redes)\b/ }
    ];

    for (const sk of skillChecks) {
      if (sk.re.test(fullN)) {
        skillPts += 5;
        matchedSkills.push(sk.label);
      }
    }
    for (const customSkill of perfil.habilidades || []) {
      const sNorm = norm(customSkill);
      if (sNorm.length >= 3 && !sNorm.includes("/") && fullN.includes(sNorm)) {
        skillPts += 2;
      }
    }

    if (/(saude|hospital|clinica|healthtech|tasy|mv sistemas|prontuario|sus|spdm|medico)/.test(fullN)) {
      skillPts += 10;
      reasons.push("Diferencial Saúde (SPDM)");
    } else if (matchedSkills.length) {
      reasons.push(matchedSkills.slice(0, 2).join(" + "));
    }
    score += Math.min(28, skillPts);

    // 4. Modalidade e localização (-35 a +14)
    const acceptsBrazilOrRemote = /(brazil|brasil|latam|latin america|anywhere|worldwide|global|remoto|remote|sao paulo|\bsp\b|hibrido)/.test(locN);
    const foreignRestricted = /(usa only|us only|united states|europe only|uk only|germany|deutsch|france|canada only|emea|apac|estonia|poland|london|berlin)/.test(locN);

    if (acceptsBrazilOrRemote) {
      if (/(brazil|brasil|sao paulo|\bsp\b)/.test(locN)) {
        score += 14;
        reasons.push("Brasil / SP");
      } else {
        score += 9;
        reasons.push("Remoto compatível");
      }
    } else if (foreignRestricted) {
      score -= 35;
    }

    // 5. Termos a evitar e ruído fora da área (-45)
    let penalty = 0;
    for (const avoid of perfil.evitar || []) {
      const aNorm = norm(avoid);
      if (!aNorm) continue;
      if (titleN.includes(aNorm)) {
        penalty += 22;
      }
    }
    if (/(recursos humanos|\brh\b|\bsdr\b|\bbdr\b|pre-vendas|paid media|marketing|ux designer|product designer|advogado|juridico|\behs\b|sap hcm|enfermeir|fisioterap|rust|golang|\bios\b|swift|kotlin|android|flutter|ruby on rails|\bc\+\+\b)/.test(titleN)) {
      penalty += 38;
    }
    score -= Math.min(50, penalty);

    // 6. Recência (+4 até 3d, +2 até 7d)
    if (job.publishedAt) {
      const ts = Date.parse(job.publishedAt);
      if (Number.isFinite(ts)) {
        const ageDays = (Date.now() - ts) / 86400000;
        if (ageDays <= 3) score += 4;
        else if (ageDays <= 7) score += 2;
      }
    }

    const finalScore = Math.max(0, Math.min(100, Math.round(score)));
    const detectedType =
      job.type === "FREELA" || /(freela|freelance|contrato|temporario|project)/.test(titleN)
        ? "FREELA"
        : "CLT";
    const category = detectCategory(titleN, bodyN, detectedType, job.category);

    return {
      score: finalScore,
      reasons: reasons.slice(0, 4),
      category,
      type: detectedType
    };
  }

  function enrichJob(rawJob, perfil) {
    const normalizedTags = Array.isArray(rawJob.tags)
      ? rawJob.tags.map((t) => String(t || "").trim()).filter(Boolean)
      : typeof rawJob.tags === "string" && rawJob.tags.trim()
        ? [rawJob.tags.trim()]
        : [];
    const normalizedJob = { ...rawJob, tags: normalizedTags };
    const scored = scoreJobForProfile(normalizedJob, perfil);
    return {
      ...normalizedJob,
      type: normalizedJob.source === "manual" || normalizedJob.source === "gemini" ? normalizedJob.type : scored.type,
      category: normalizedJob.source === "manual" || normalizedJob.source === "gemini" ? normalizedJob.category : scored.category,
      compatibilidade: scored.score,
      motivosMatch: scored.reasons
    };
  }

  function recalculateAllScores() {
    const radar = getRadar();
    const perfil = getProfile();
    radar.vagas = radar.vagas.map((j) => enrichJob(j, perfil));
  }

  /* ---------- Fallback busca direta no navegador (Modo Web / Vercel / Firebase) ---------- */
  async function fetchDirectFromBrowser() {
    const endpoints = [
      { kind: "jobicy", url: "https://jobicy.com/api/jobs?count=20&geo=brazil" },
      { kind: "jobicy", url: "https://jobicy.com/api/jobs?count=15&tag=support" },
      { kind: "remotive", url: "https://remotive.com/api/remote-jobs?category=customer-support&limit=18" },
      { kind: "remotive", url: "https://remotive.com/api/remote-jobs?category=qa&limit=10" },
      { kind: "github", repo: "qa-brasil", url: "https://api.github.com/repos/qa-brasil/vagas/issues?state=open&per_page=10" },
      { kind: "github", repo: "frontendbr", url: "https://api.github.com/repos/frontendbr/vagas/issues?state=open&per_page=10" }
    ];

    const settled = await Promise.allSettled(
      endpoints.map(async (ep) => {
        const r = await fetch(ep.url, { headers: { Accept: "application/json" } });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return { ep, data: await r.json() };
      })
    );

    const out = [];
    const seen = new Set();

    for (const res of settled) {
      if (res.status !== "fulfilled") continue;
      const { ep, data } = res.value;
      if (ep.kind === "jobicy" && Array.isArray(data?.jobs)) {
        for (const item of data.jobs) {
          const id = `jby_${item.id}`;
          if (!item.id || !item.jobTitle || seen.has(id)) continue;
          seen.add(id);
          const jt = Array.isArray(item.jobType) ? item.jobType.join(", ") : String(item.jobType || "");
          out.push({
            id,
            source: "jobicy",
            platform: "Jobicy",
            type: /contract|freelance|part-time/i.test(jt) ? "FREELA" : "CLT",
            company: item.companyName || "Empresa Remota",
            title: stripHtml(item.jobTitle, 180),
            model: "Remoto",
            location: item.jobGeo || "Remoto",
            description: stripHtml(item.jobDescription || item.jobExcerpt, 900),
            tags: [jt, item.jobLevel].filter(Boolean),
            salary: "",
            publishedAt: item.pubDate || "",
            url: item.url
          });
        }
      } else if (ep.kind === "remotive" && Array.isArray(data?.jobs)) {
        for (const item of data.jobs) {
          const id = `rmv_${item.id}`;
          if (!item.id || !item.title || seen.has(id)) continue;
          seen.add(id);
          const jt = String(item.job_type || "");
          out.push({
            id,
            source: "remotive",
            platform: "Remotive",
            type: /contract|freelance/i.test(jt) ? "FREELA" : "CLT",
            company: item.company_name || "Empresa Remota",
            title: item.title,
            model: "Remoto",
            location: item.candidate_required_location || "Internacional",
            description: stripHtml(item.description, 900),
            tags: Array.isArray(item.tags) ? item.tags : [],
            salary: item.salary || "",
            publishedAt: item.publication_date || "",
            url: item.url
          });
        }
      } else if (ep.kind === "github" && Array.isArray(data)) {
        for (const item of data) {
          if (!item || item.pull_request || !item.id || !item.title) continue;
          const id = `gh_${item.id}`;
          if (seen.has(id)) continue;
          seen.add(id);
          const labels = Array.isArray(item.labels) ? item.labels.map((l) => l.name).filter(Boolean) : [];
          const text = `${item.title} ${labels.join(" ")}`;
          const isRemote = /remoto|remote|home office/i.test(text);
          const isSP = /s[aã]o paulo|\bsp\b/i.test(text);
          out.push({
            id,
            source: "github",
            platform: `GitHub (${ep.repo})`,
            type: /freela|freelance|pj/i.test(text) ? "FREELA" : "CLT",
            company: `Comunidade ${ep.repo}`,
            title: item.title,
            model: isRemote ? "Remoto" : isSP ? "Híbrido (SP)" : "Brasil",
            location: isSP ? "São Paulo" : isRemote ? "Remoto" : "Brasil",
            description: stripHtml(item.body, 900),
            tags: labels,
            salary: "",
            publishedAt: item.created_at || "",
            url: item.html_url
          });
        }
      }
    }

    return {
      jobs: out,
      sources: { jobicy: "web", remotive: "web", github: "web" },
      errors: []
    };
  }

  /* ---------- Mesclagem & Busca Ativa ---------- */
  function mergeIncomingJobs(incomingJobs, options = {}) {
    const radar = getRadar();
    const perfil = getProfile();
    const minScoreToKeep = options.keepAll ? 0 : Math.max(30, (perfil.compatibilidadeMinima || 45) - 10);
    const hiddenSet = new Set(radar.ocultadasIds || []);

    const byId = new Map();
    const byKey = new Map();

    for (const existing of radar.vagas) {
      byId.set(existing.id, existing);
      byKey.set(`${norm(existing.company)}::${norm(existing.title)}`, existing.id);
    }

    let addedCount = 0;
    let highMatchAdded = 0;

    for (const raw of incomingJobs) {
      if (!raw || !raw.title || !/^https?:\/\//i.test(String(raw.url || ""))) continue;
      const id = String(raw.id || `v_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      if (hiddenSet.has(id)) continue;

      const dedupKey = `${norm(raw.company)}::${norm(raw.title)}`;
      const enriched = enrichJob({ ...raw, id }, perfil);

      if (enriched.compatibilidade < minScoreToKeep) continue;

      const existingId = byId.has(id) ? id : byKey.get(dedupKey);
      if (existingId && byId.has(existingId)) {
        const prev = byId.get(existingId);
        byId.set(existingId, {
          ...enriched,
          id: prev.id,
          favorita: Boolean(prev.favorita),
          status: prev.status || "nova",
          note: prev.note || enriched.note || ""
        });
      } else {
        const newItem = {
          ...enriched,
          favorita: Boolean(raw.favorita),
          status: raw.status || "nova",
          encontradaEm: raw.encontradaEm || bridge.todayISO()
        };
        byId.set(id, newItem);
        byKey.set(dedupKey, id);
        addedCount++;
        if (newItem.compatibilidade >= 70) highMatchAdded++;
      }
    }

    const allMerged = Array.from(byId.values());
    const pinned = allMerged.filter(
      (j) => j.favorita || j.status === "candidatado" || j.source === "manual" || j.source === "gemini"
    );
    const pinnedIds = new Set(pinned.map((j) => j.id));
    const autoPool = allMerged
      .filter((j) => !pinnedIds.has(j.id))
      .sort((a, b) => (b.compatibilidade || 0) - (a.compatibilidade || 0))
      .slice(0, 80);

    radar.vagas = [...pinned, ...autoPool].sort((a, b) => {
      if (Boolean(a.favorita) !== Boolean(b.favorita)) return a.favorita ? -1 : 1;
      return (b.compatibilidade || 0) - (a.compatibilidade || 0);
    });

    return { addedCount, highMatchAdded, total: radar.vagas.length };
  }

  async function buscarVagasAtivas({ silent = false, useGeminiWeb = false } = {}) {
    if (useGeminiWeb) {
      return buscarVagasWebGemini();
    }
    if (isSearching) return;
    isSearching = true;
    updateSearchButtons();
    setStatusMsg("radar-api-status", "Buscando vagas ativas compatíveis em Remotar BR, Jobicy, Remotive e GitHub...");

    try {
      let result;
      if (bridge.isLocalServerHost()) {
        try {
          const res = await fetch("/api/radar/buscar", { cache: "no-store" });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          result = await res.json();
        } catch (_) {
          result = await fetchDirectFromBrowser();
        }
      } else {
        result = await fetchDirectFromBrowser();
      }

      const incoming = Array.isArray(result?.jobs) ? result.jobs : [];
      const stats = mergeIncomingJobs(incoming);

      const radar = getRadar();
      radar.ultimaBuscaEm = new Date().toISOString();
      const srcObj = result?.sources || {};
      const srcSummary = Object.entries(srcObj)
        .map(([k, v]) => `${k}: ${v}`)
        .join(" · ");
      radar.ultimaBuscaResumo = `${incoming.length} analisadas · +${stats.addedCount} novas (${srcSummary || "APIs"})`;

      await bridge.saveData(
        silent
          ? stats.addedCount > 0
            ? `Radar: +${stats.addedCount} nova(s) vaga(s) compatível(is)!`
            : ""
          : `Busca concluída: ${stats.addedCount} nova(s) vaga(s) compatível(is)!`
      );

      setStatusMsg(
        "radar-api-status",
        `Última varredura: ${incoming.length} oportunidades avaliadas, ${stats.addedCount} novas adicionadas (${stats.highMatchAdded} com alta compatibilidade ≥ 70%).`
      );
    } catch (err) {
      if (!silent) {
        setStatusMsg("radar-api-status", err?.message || "Erro ao buscar vagas online.", true);
      }
    } finally {
      isSearching = false;
      updateSearchButtons();
    }
  }

  async function buscarVagasWebGemini() {
    if (isSearchingWeb) return;
    if (!ensureGeminiReady("radar-api-status")) return;

    isSearchingWeb = true;
    updateSearchButtons();
    const model = getGeminiModel();
    setStatusMsg("radar-api-status", `Buscando vagas abertas na web brasileira (LinkedIn, Gupy, Workana, 99Freelas) com ${model} + Google Search...`);

    try {
      const perfil = getProfile();
      const focusEl = document.getElementById("radar-web-query");
      const focusQuery = focusEl ? focusEl.value.trim() : "";

      const res = await window.GeminiRadar.searchWebOpportunities({
        apiKey: getGeminiApiKey(),
        model,
        profile: getCandidateProfileText(),
        mode: currentMode,
        focusQuery
      });

      const normalized = (res.vagas || []).map((v, idx) => ({
        ...v,
        id: `gemweb_${Date.now()}_${idx}`,
        source: "gemini",
        description: v.note || "",
        publishedAt: bridge.todayISO(),
        tags: [v.platform, v.category].filter(Boolean)
      }));

      const stats = mergeIncomingJobs(normalized, { keepAll: true });
      const radar = getRadar();
      radar.ultimaBuscaEm = new Date().toISOString();
      radar.ultimaBuscaResumo = `Busca Web IA (${model}): +${stats.addedCount} vagas reais`;

      await bridge.saveData(`Busca Web IA: ${stats.addedCount} nova(s) vaga(s) encontrada(s)!`);
      setStatusMsg(
        "radar-api-status",
        `Busca Web IA concluída (${model}): ${normalized.length} oportunidades retornadas, ${stats.addedCount} novas adicionadas.`
      );
    } catch (err) {
      setStatusMsg("radar-api-status", err?.message || "Falha na busca web com Gemini.", true);
    } finally {
      isSearchingWeb = false;
      updateSearchButtons();
    }
  }

  function maybeAutoSearch() {
    const radar = getRadar();
    const perfil = getProfile();
    if (!perfil.buscaAutomaticaAoAbrir) return;

    const lastTs = Date.parse(radar.ultimaBuscaEm || "");
    const twoHours = 2 * 60 * 60 * 1000;
    if (!Number.isFinite(lastTs) || Date.now() - lastTs > twoHours || radar.vagas.length === 0) {
      buscarVagasAtivas({ silent: true });
    }
  }

  function updateSearchButtons() {
    const btnMain = document.getElementById("btn-radar-search-now");
    const btnOv = document.getElementById("btn-overview-radar-search");
    const btnWeb = document.getElementById("btn-radar-search-web");

    if (btnMain) {
      btnMain.disabled = isSearching;
      btnMain.textContent = isSearching ? "Buscando vagas..." : "🔄 Buscar Vagas Compatíveis";
    }
    if (btnOv) {
      btnOv.disabled = isSearching;
      btnOv.textContent = isSearching ? "Buscando..." : "Buscar agora";
    }
    if (btnWeb) {
      btnWeb.disabled = isSearchingWeb;
      btnWeb.textContent = isSearchingWeb ? "Pesquisando Web IA..." : "✨ Buscar na Web (Gemini)";
    }
  }

  /* ---------- Gemini Config & Ações ---------- */
  function getGeminiApiKey() {
    const inputEl = document.getElementById("radar-gemini-key");
    const val = inputEl ? inputEl.value.trim() : "";
    if (val) return val;
    return (localStorage.getItem(GEMINI_KEY_LS) || sessionStorage.getItem(GEMINI_KEY_SS) || "").trim();
  }

  function getGeminiModel() {
    const sel = document.getElementById("radar-gemini-model");
    return (sel && sel.value) || window.GeminiRadar?.DEFAULT_MODEL || "gemini-4-hydrogen";
  }

  function getCandidateProfileText() {
    const perfil = getProfile();
    return [
      perfil.resumo,
      `Cargos-alvo: ${(perfil.cargosAlvo || []).join(", ")}`,
      `Habilidades: ${(perfil.habilidades || []).join(", ")}`,
      `Diferenciais: ${(perfil.diferenciais || []).join(", ")}`,
      `Modalidades: ${(perfil.modalidades || []).join(", ")} (${perfil.localizacao || "São Paulo, SP"})`
    ].join("\n");
  }

  function setStatusMsg(elId, msg, isError = false) {
    const el = document.getElementById(elId);
    if (!el) return;
    el.textContent = msg || "";
    el.classList.toggle("error", Boolean(isError));
  }

  function updateGeminiKeyBadge() {
    const badge = document.getElementById("radar-gemini-badge");
    if (!badge) return;
    const hasKey = Boolean(getGeminiApiKey());
    badge.textContent = hasKey ? "Chave configurada" : "Configurar API Key";
    badge.classList.toggle("ready", hasKey);
  }

  function ensureGeminiReady(statusId) {
    if (!getGeminiApiKey()) {
      const box = document.getElementById("radar-gemini-config-box");
      if (box) box.classList.remove("hidden");
      setStatusMsg(statusId, "Informe sua Gemini API Key na configuração do Assistente IA abaixo.", true);
      box?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      return false;
    }
    return true;
  }

  function initGeminiFields() {
    const lsKey = localStorage.getItem(GEMINI_KEY_LS) || "";
    const ssKey = sessionStorage.getItem(GEMINI_KEY_SS) || "";
    const savedModel = localStorage.getItem(GEMINI_MODEL_LS) || window.GeminiRadar?.DEFAULT_MODEL || "gemini-4-hydrogen";

    const keyInput = document.getElementById("radar-gemini-key");
    const rememberChk = document.getElementById("radar-gemini-remember");
    const modelSel = document.getElementById("radar-gemini-model");

    if (keyInput) keyInput.value = lsKey || ssKey;
    if (rememberChk) rememberChk.checked = Boolean(lsKey);
    if (modelSel && window.GeminiRadar?.MODELS?.includes(savedModel)) {
      modelSel.value = savedModel;
    }
    updateGeminiKeyBadge();
  }

  function saveGeminiConfig() {
    const key = (document.getElementById("radar-gemini-key")?.value || "").trim();
    const remember = Boolean(document.getElementById("radar-gemini-remember")?.checked);
    const model = getGeminiModel();

    localStorage.setItem(GEMINI_MODEL_LS, model);
    if (key) {
      if (remember) {
        localStorage.setItem(GEMINI_KEY_LS, key);
        sessionStorage.removeItem(GEMINI_KEY_SS);
      } else {
        sessionStorage.setItem(GEMINI_KEY_SS, key);
        localStorage.removeItem(GEMINI_KEY_LS);
      }
    } else {
      localStorage.removeItem(GEMINI_KEY_LS);
      sessionStorage.removeItem(GEMINI_KEY_SS);
    }
    updateGeminiKeyBadge();
    setStatusMsg("radar-gemini-status", "Configuração do Gemini salva localmente no navegador.");
  }

  function clearGeminiKey() {
    const inputEl = document.getElementById("radar-gemini-key");
    if (inputEl) inputEl.value = "";
    localStorage.removeItem(GEMINI_KEY_LS);
    sessionStorage.removeItem(GEMINI_KEY_SS);
    updateGeminiKeyBadge();
    setStatusMsg("radar-gemini-status", "Chave Gemini removida do navegador.");
  }

  async function runGeminiAnalysis() {
    if (!ensureGeminiReady("radar-gemini-status")) return;
    if (!window.GeminiRadar) return;

    const btn = document.getElementById("btn-radar-gemini-analyze");
    const rawInput = document.getElementById("radar-gemini-job-input")?.value || "";
    const jobUrl = (document.getElementById("radar-gemini-job-url")?.value || "").trim();
    const useUrlContext = Boolean(document.getElementById("radar-gemini-use-url")?.checked);

    if (btn) {
      btn.disabled = true;
      btn.textContent = "Analisando...";
    }
    setStatusMsg("radar-gemini-status", `Analisando aderência com ${getGeminiModel()}...`);

    try {
      const result = await window.GeminiRadar.analyzeOpportunity({
        apiKey: getGeminiApiKey(),
        model: getGeminiModel(),
        profile: getCandidateProfileText(),
        rawInput,
        jobUrl,
        useUrlContext
      });

      lastAnalyzedResult = { analysis: result.analysis, url: jobUrl };
      renderAnalysisResult(result.analysis);

      if (result.analysis.proposta_personalizada) {
        const pitchEl = document.getElementById("radar-pitch-box");
        if (pitchEl) pitchEl.value = result.analysis.proposta_personalizada;
        lastPitchInteractionId = result.interactionId;
        setStatusMsg("radar-refine-status", `Proposta gerada pela análise Gemini (${getGeminiModel()}).`);
      }
      setStatusMsg(
        "radar-gemini-status",
        `Análise concluída com ${getGeminiModel()}${result.usedUrlContext ? " (link lido via URL Context)" : ""}.`
      );
    } catch (err) {
      setStatusMsg("radar-gemini-status", err?.message || "Erro ao analisar oportunidade.", true);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "✨ Analisar & Gerar Proposta";
      }
    }
  }

  function renderAnalysisResult(analysis) {
    const container = document.getElementById("radar-analysis-result");
    if (!container) return;
    const esc = bridge.esc;
    const score = analysis.aderencia;
    const tier = score >= 75 ? "high" : score >= 50 ? "mid" : "low";
    const isFreela = analysis.tipo === "FREELA";

    const listHtml = (arr, emptyText) =>
      arr && arr.length ? arr.map((x) => `<li>${esc(x)}</li>`).join("") : `<li>${esc(emptyText)}</li>`;

    container.innerHTML = `
      <div class="radar-analysis-head">
        <div>
          <div class="item-title">${esc(analysis.cargo)}</div>
          <div class="kpi-sub">${esc(analysis.empresa)}</div>
          <div class="item-meta" style="margin-top:6px">
            <span class="pill ${isFreela ? "pill-accent" : "pill-baixa"}">${isFreela ? "FREELA" : "CLT"}</span>
            <span class="pill pill-neutral">${esc(analysis.categoria)}</span>
            <span class="pill pill-neutral">${esc(analysis.modelo)}</span>
          </div>
        </div>
        <div style="text-align:right">
          <div class="kpi-sub">ADERÊNCIA</div>
          <div class="match-badge ${tier}">${score}%</div>
        </div>
      </div>
      <div class="match-bar"><div class="match-bar-fill ${tier}" style="width:${score}%"></div></div>
      <p style="font-size:13.5px">${esc(analysis.resumo_fit)}</p>
      <div class="radar-analysis-cols">
        <div class="radar-analysis-col">
          <h4>Pontos Fortes</h4>
          <ul>${listHtml(analysis.pontos_fortes, "Nenhum destaque identificado.")}</ul>
        </div>
        <div class="radar-analysis-col">
          <h4>Lacunas / Alertas</h4>
          <ul>${listHtml(analysis.lacunas_ou_alertas, "Sem lacunas críticas.")}</ul>
        </div>
        <div class="radar-analysis-col">
          <h4>Perguntas Estratégicas</h4>
          <ul>${listHtml(analysis.perguntas_estrategicas, "Sem perguntas extras.")}</ul>
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px">
        <button type="button" class="btn btn-primary btn-sm" data-radar-action="save-analyzed">Salvar Vaga no Radar</button>
        <button type="button" class="btn btn-ghost btn-sm" data-radar-action="scroll-pitch">Editar Proposta Abaixo ↓</button>
      </div>
    `;
    container.classList.remove("hidden");
  }

  /* ---------- Pitch / Mensagens ---------- */
  function buildPitch(type = "CLT", company = "[Empresa / Cliente]", role = "Suporte Técnico / Sistemas") {
    if (type === "FREELA") {
      return `Olá! Tudo bem? Estou concluindo Análise e Desenvolvimento de Sistemas (ADS - FMU, dez/2026) e tenho mais de 4 anos de experiência prática com atendimento ao usuário, tratamento de ocorrências em sistemas, organização de dados/planilhas e desenvolvimento web (HTML, CSS e JavaScript). Tenho disponibilidade imediata para assumir o projeto "${role}" (${company}) com comunicação clara e entrega organizada. Podemos alinhar os detalhes de escopo e prazo?`;
    }
    return `Olá! Estou concluindo em dezembro de 2026 a graduação em Análise e Desenvolvimento de Sistemas (ADS) pela FMU, com disponibilidade imediata para atuar em horário comercial (CLT — presencial/híbrido em SP ou remoto). Tenho 4 anos e 8 meses de experiência na SPDM com atendimento de alto volume ao público (média de 8 atend./h) e registro, análise e tratamento de ocorrências no sistema da Secretaria de Saúde de São Paulo. Tenho grande interesse na vaga de ${role} na ${company} e fico à disposição para conversar.`;
  }

  function setPitchTemplate(type) {
    lastPitchInteractionId = null;
    const box = document.getElementById("radar-pitch-box");
    if (box) box.value = buildPitch(type);
    setStatusMsg("radar-refine-status", "");
  }

  async function generatePitchWithGemini(jobId, btnEl) {
    const radar = getRadar();
    const job = radar.vagas.find((j) => j.id === jobId);
    if (!job || !window.GeminiRadar) return;
    if (!ensureGeminiReady("radar-refine-status")) return;

    const orig = btnEl ? btnEl.textContent : "✨ Proposta IA";
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = "Gerando...";
    }
    setStatusMsg("radar-refine-status", `Gerando proposta para "${job.title}" com ${getGeminiModel()}...`);

    try {
      const res = await window.GeminiRadar.generatePitchForJob({
        apiKey: getGeminiApiKey(),
        model: getGeminiModel(),
        profile: getCandidateProfileText(),
        job
      });
      const box = document.getElementById("radar-pitch-box");
      if (box) box.value = res.text;
      lastPitchInteractionId = res.interactionId;
      setStatusMsg("radar-refine-status", `Proposta gerada para "${job.company}". Você pode refinar abaixo.`);
      document.getElementById("radar-pitch-panel")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (err) {
      setStatusMsg("radar-refine-status", err?.message || "Erro ao gerar proposta.", true);
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = orig;
      }
    }
  }

  async function runPitchRefine(presetInstruction) {
    if (!ensureGeminiReady("radar-refine-status")) return;
    if (!window.GeminiRadar) return;

    const customInput = document.getElementById("radar-refine-input");
    const instruction = presetInstruction || (customInput ? customInput.value.trim() : "");
    const currentPitch = document.getElementById("radar-pitch-box")?.value || "";
    if (!instruction) {
      setStatusMsg("radar-refine-status", "Digite um ajuste ou escolha um atalho acima.", true);
      return;
    }

    const btns = document.querySelectorAll("[data-radar-refine]");
    btns.forEach((b) => { b.disabled = true; });
    setStatusMsg("radar-refine-status", `Refinando mensagem com ${getGeminiModel()}...`);

    try {
      const res = await window.GeminiRadar.refinePitch({
        apiKey: getGeminiApiKey(),
        model: getGeminiModel(),
        profile: getCandidateProfileText(),
        currentPitch,
        instruction,
        previousInteractionId: lastPitchInteractionId
      });
      const box = document.getElementById("radar-pitch-box");
      if (box) box.value = res.text;
      lastPitchInteractionId = res.interactionId;
      if (!presetInstruction && customInput) customInput.value = "";
      setStatusMsg("radar-refine-status", "Mensagem refinada com sucesso!");
    } catch (err) {
      setStatusMsg("radar-refine-status", err?.message || "Erro ao refinar mensagem.", true);
    } finally {
      btns.forEach((b) => { b.disabled = false; });
    }
  }

  /* ---------- Integração com Metas, Tarefas e Diário ---------- */
  // Envio automático com 1 clique via robô local (enviador/, porta 3848)
  const ENVIADOR_URL = "http://127.0.0.1:3848";
  async function sendOneClick(jobId, btnEl) {
    const radar = getRadar();
    const job = radar.vagas.find((j) => j.id === jobId);
    if (!job) return;
    if (!confirm(`Enviar candidatura automaticamente?\n\n${job.title} — ${job.company}`)) return;
    const original = btnEl ? btnEl.textContent : "";
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = "Enviando..."; }
    try {
      const resp = await fetch(`${ENVIADOR_URL}/enviar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ job: { id: job.id, url: job.url, title: job.title, company: job.company } })
      });
      const result = await resp.json();
      if (result.status === "enviado") {
        await registerApplication(jobId);
        alert("✅ " + result.mensagem);
      } else {
        alert("⚠️ " + (result.mensagem || "Não foi possível concluir.") +
          "\n\nSe você concluir o envio manualmente, use 'Registrar Envio'.");
      }
    } catch (e) {
      alert("Robô enviador offline. Abra enviador\\iniciar-enviador.bat e tente de novo.");
    } finally {
      if (btnEl) { btnEl.disabled = false; btnEl.textContent = original; }
    }
  }

  async function registerApplication(jobId) {
    const radar = getRadar();
    const state = bridge.getState();
    const job = radar.vagas.find((j) => j.id === jobId);
    if (!job) return;

    job.status = "candidatado";

    radar.candidaturas.unshift({
      id: bridge.uid("cand"),
      vagaId: job.id,
      data: bridge.todayISO(),
      empresa: job.company,
      cargo: job.title,
      categoria: job.category || "Suporte Técnico / Help Desk",
      modelo: job.model || "Remoto",
      plataforma: job.platform || "Radar",
      status: job.type === "FREELA" ? "Proposta Enviada" : "Enviado",
      url: job.url || "",
      nota: job.note || ""
    });

    // Atualiza meta de candidaturas (se existir)
    const goal = (state.metas || []).find((m) => /candidatura|vaga/i.test(m.titulo || ""));
    if (goal) {
      const alvo = Number(goal.alvo) || 10;
      goal.atual = Math.min(alvo, (Number(goal.atual) || 0) + 1);
    }

    // Registra no diário
    state.diario.unshift({
      id: bridge.uid("d"),
      data: bridge.todayISO(),
      hora: bridge.nowTime(),
      humor: "focado",
      tipo: "acao",
      texto: `${job.type === "FREELA" ? "Proposta enviada" : "Candidatura registrada"} via Radar: ${job.title} (${job.company} — ${job.platform || "Web"}).`,
      tags: ["vagas", "radar", job.type === "FREELA" ? "freela" : "clt"]
    });

    await bridge.saveData("Candidatura registrada na meta e no diário!");
  }

  async function createTaskFromJob(jobId) {
    const radar = getRadar();
    const state = bridge.getState();
    const job = radar.vagas.find((j) => j.id === jobId);
    if (!job) return;

    state.tarefas.unshift({
      id: bridge.uid("t"),
      titulo: `Candidatar / acompanhar: ${job.title} — ${job.company}`,
      categoria: "Trabalho",
      prioridade: (job.compatibilidade || 0) >= 70 ? "alta" : "media",
      status: "pendente",
      prazo: bridge.todayISO(),
      projetoId: "p-2",
      criadaEm: bridge.todayISO()
    });

    await bridge.saveData("Tarefa criada em Tarefas & Ações!");
  }

  /* ---------- Portais Rápidos & Timer ---------- */
  function updatePortalLinks() {
    const locVal = filterLoc;
    const loc = locVal === "Remoto" ? "Brasil" : "São Paulo, Brasil";
    const wt = locVal === "Remoto" ? "&f_WT=2" : "";
    const cltQuery =
      filterRole === "ALL" || filterRole.startsWith("Freela")
        ? "Suporte Técnico Júnior"
        : filterRole;
    const freelaQuery = filterRole === "Freela Web (HTML/CSS/JS)" ? "html css javascript" : "suporte";

    const cltPortals = [
      { name: "LinkedIn CLT", url: `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(cltQuery)}&location=${encodeURIComponent(loc)}&f_TPR=${filterTime}${wt}`, freela: false },
      { name: "Gupy", url: `https://portal.gupy.io/job-search/term=${encodeURIComponent(cltQuery)}`, freela: false },
      { name: "Vagas.com.br", url: `https://www.vagas.com.br/vagas-de-${norm(cltQuery).replace(/\s+/g, "-")}`, freela: false }
    ];

    const freelaPortals = [
      { name: "Workana TI", url: `https://www.workana.com/jobs?category=it-programming&query=${encodeURIComponent(freelaQuery)}`, freela: true },
      { name: "99Freelas", url: `https://www.99freelas.com.br/projects?q=${encodeURIComponent(freelaQuery)}`, freela: true },
      { name: "Freelancer.com", url: `https://www.freelancer.com/jobs/${freelaQuery === "suporte" ? "technical-support" : "html"}/`, freela: true }
    ];

    let portals = [];
    if (currentMode === "CLT") portals = cltPortals;
    else if (currentMode === "FREELA") portals = freelaPortals;
    else portals = [...cltPortals, ...freelaPortals.slice(0, 2)];

    topThreeUrls = portals.slice(0, 3).map((p) => p.url);
    const container = document.getElementById("radar-portal-links");
    if (!container) return;
    container.innerHTML = portals
      .map(
        (p) =>
          `<a class="portal-pill ${p.freela ? "freela" : ""}" href="${safeHref(p.url)}" target="_blank" rel="noopener">${bridge.esc(p.name)} ↗</a>`
      )
      .join("");
  }

  function renderTimer() {
    const disp = document.getElementById("radar-timer-display");
    if (!disp) return;
    const m = String(Math.floor(timerSeconds / 60)).padStart(2, "0");
    const s = String(timerSeconds % 60).padStart(2, "0");
    disp.textContent = `${m}:${s}`;
  }

  function toggleTimer() {
    const btn = document.getElementById("btn-radar-timer-toggle");
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
      if (btn) btn.textContent = "Retomar";
    } else {
      if (btn) btn.textContent = "Pausar";
      timerInterval = setInterval(() => {
        if (timerSeconds > 0) {
          timerSeconds--;
          renderTimer();
        } else {
          clearInterval(timerInterval);
          timerInterval = null;
          if (btn) btn.textContent = "Concluído!";
          bridge.showToast("Microbloco de 25 min concluído!");
        }
      }, 1000);
    }
  }

  function resetTimer() {
    clearInterval(timerInterval);
    timerInterval = null;
    timerSeconds = 25 * 60;
    renderTimer();
    const btn = document.getElementById("btn-radar-timer-toggle");
    if (btn) btn.textContent = "Iniciar";
  }

  /* ---------- Renderização ---------- */
  function fillProfileForm() {
    const p = getProfile();
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    };
    setVal("rp-resumo", p.resumo || "");
    setVal("rp-cargos", (p.cargosAlvo || []).join(", "));
    setVal("rp-skills", (p.habilidades || []).join(", "));
    setVal("rp-diferenciais", (p.diferenciais || []).join(", "));
    setVal("rp-evitar", (p.evitar || []).join(", "));
    setVal("rp-local", p.localizacao || "São Paulo, SP");
    setVal("rp-min-score", String(p.compatibilidadeMinima ?? 45));
    const chk = document.getElementById("rp-auto-search");
    if (chk) chk.checked = Boolean(p.buscaAutomaticaAoAbrir);
  }

  function renderOverviewWidget() {
    const container = document.getElementById("overview-radar");
    if (!container) return;

    const radar = getRadar();
    const esc = bridge.esc;
    const topJobs = radar.vagas
      .filter((j) => j.status !== "candidatado")
      .sort((a, b) => (b.compatibilidade || 0) - (a.compatibilidade || 0))
      .slice(0, 3);

    if (!topJobs.length) {
      container.innerHTML = `<div class="empty-state">Nenhuma vaga carregada ainda. Clique em <strong>Buscar agora</strong> para varrer oportunidades compatíveis com seu perfil.</div>`;
      return;
    }

    container.innerHTML = topJobs
      .map((j) => {
        const sc = j.compatibilidade || 0;
        const tier = sc >= 75 ? "high" : sc >= 50 ? "mid" : "low";
        return `
          <div class="item-row">
            <span class="match-badge ${tier}">${sc}%</span>
            <div class="item-body">
              <div class="item-title">${esc(j.title)}</div>
              <div class="item-meta">
                <span>${esc(j.company)}</span>
                <span class="pill pill-neutral">${esc(j.model || "Remoto")}</span>
                <span class="pill pill-accent">${esc(j.platform || "Web")}</span>
              </div>
            </div>
            <a class="btn btn-ghost btn-sm" href="${safeHref(j.url)}" target="_blank" rel="noopener">Abrir ↗</a>
          </div>
        `;
      })
      .join("");
  }

  function getFilteredJobs() {
    const radar = getRadar();
    const q = norm(searchQuery);

    return radar.vagas
      .filter((j) => {
        if (filterStatus === "ativas" && j.status === "candidatado") return false;
        if (filterStatus === "favoritas" && !j.favorita) return false;
        if (filterStatus === "candidatadas" && j.status !== "candidatado") return false;

        if (currentMode !== "ALL" && j.type !== currentMode) return false;
        if (filterRole !== "ALL" && j.category !== filterRole) return false;

        if (filterLoc === "Remoto" && !norm(j.model).includes("remoto")) return false;
        if (filterLoc === "São Paulo" && !norm(`${j.location} ${j.model}`).match(/sao paulo|\bsp\b|hibrido|presencial/)) return false;

        if ((j.compatibilidade || 0) < minScoreFilter && !j.favorita && j.source !== "manual") return false;

        if (q) {
          const hay = norm(`${j.title} ${j.company} ${j.category} ${j.platform} ${j.description} ${j.note}`);
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (Boolean(a.favorita) !== Boolean(b.favorita)) return a.favorita ? -1 : 1;
        return (b.compatibilidade || 0) - (a.compatibilidade || 0);
      });
  }

  function renderRadar() {
    const radar = getRadar();
    const esc = bridge.esc;

    // Badge sidebar
    const activeCount = radar.vagas.filter((j) => j.status !== "candidatado" && (j.compatibilidade || 0) >= (radar.perfil?.compatibilidadeMinima ?? 45)).length;
    const badgeEl = document.getElementById("badge-radar");
    if (badgeEl) badgeEl.textContent = String(activeCount);

    // KPIs do Radar
    const totalVagas = radar.vagas.length;
    const highMatch = radar.vagas.filter((j) => (j.compatibilidade || 0) >= 70 && j.status !== "candidatado").length;
    const totalCands = radar.candidaturas.length;
    const elTotal = document.getElementById("radar-kpi-total");
    const elHigh = document.getElementById("radar-kpi-high");
    const elCands = document.getElementById("radar-kpi-cands");
    const elLast = document.getElementById("radar-kpi-last");
    if (elTotal) elTotal.textContent = String(totalVagas);
    if (elHigh) elHigh.textContent = String(highMatch);
    if (elCands) elCands.textContent = String(totalCands);
    if (elLast) {
      elLast.textContent = radar.ultimaBuscaEm
        ? new Date(radar.ultimaBuscaEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
        : "Nunca";
    }

    // Lista de vagas
    const filtered = getFilteredJobs();
    const countEl = document.getElementById("radar-job-count");
    if (countEl) countEl.textContent = String(filtered.length);

    const grid = document.getElementById("radar-jobs-grid");
    if (grid) {
      if (!filtered.length) {
        grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1">Nenhuma vaga encontrada para os filtros atuais. Clique em <strong>Buscar Vagas Compatíveis</strong> ou reduza o filtro de compatibilidade mínima.</div>`;
      } else {
        grid.innerHTML = filtered
          .map((j) => {
            const sc = j.compatibilidade || 0;
            const tier = sc >= 75 ? "high" : sc >= 50 ? "mid" : "low";
            const isFreela = j.type === "FREELA";
            const isApplied = j.status === "candidatado";
            const reasons = (j.motivosMatch || []).slice(0, 3);
            const snippet = j.note || (j.description ? `${j.description.slice(0, 145)}${j.description.length > 145 ? "..." : ""}` : "");

            return `
              <article class="radar-job-card ${isFreela ? "is-freela" : ""} ${isApplied ? "is-applied" : ""}">
                <div class="radar-job-top">
                  <div style="min-width:0">
                    <div class="item-title">${esc(j.title)}</div>
                    <div class="kpi-sub">${esc(j.company)} · ${esc(j.platform || "Web")}</div>
                  </div>
                  <div class="match-pill-wrap">
                    <span class="match-badge ${tier}" title="Compatibilidade calculada para seu perfil">${sc}% match</span>
                    <button type="button" class="icon-btn-mini ${j.favorita ? "active" : ""}" data-radar-action="toggle-fav" data-id="${esc(j.id)}" title="Favoritar vaga">${j.favorita ? "★" : "☆"}</button>
                  </div>
                </div>
                <div class="match-bar"><div class="match-bar-fill ${tier}" style="width:${sc}%"></div></div>
                <div class="item-meta">
                  <span class="pill ${isFreela ? "pill-accent" : "pill-baixa"}">${isFreela ? "FREELA" : "CLT"}</span>
                  <span class="pill pill-neutral">${esc(j.category || "Suporte Técnico / Help Desk")}</span>
                  <span class="pill pill-neutral">${esc(j.model || "Remoto")}</span>
                  ${j.location ? `<span class="pill pill-neutral">📍 ${esc(j.location)}</span>` : ""}
                  ${j.publishedAt ? `<span>${bridge.fmtDateBR(String(j.publishedAt).slice(0, 10))}</span>` : ""}
                </div>
                ${
                  reasons.length
                    ? `<div class="reason-row">${reasons.map((r) => `<span class="reason-chip">✓ ${esc(r)}</span>`).join("")}</div>`
                    : ""
                }
                ${snippet ? `<p class="radar-job-desc">${esc(snippet)}</p>` : ""}
                <div class="radar-actions">
                  <a class="btn btn-primary btn-sm" href="${safeHref(j.url)}" target="_blank" rel="noopener">Abrir ↗</a>
                  <button type="button" class="btn btn-ghost btn-sm" data-radar-action="pitch-ia" data-id="${esc(j.id)}">✨ Proposta IA</button>
                  <button type="button" class="btn btn-primary btn-sm" data-radar-action="send-one-click" data-id="${esc(j.id)}" ${isApplied ? "disabled" : ""}>🚀 Enviar (1 clique)</button>
                <button type="button" class="btn btn-ghost btn-sm" data-radar-action="create-task" data-id="${esc(j.id)}">+ Tarefa</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-radar-action="apply" data-id="${esc(j.id)}" ${isApplied ? "disabled" : ""}>${isApplied ? "✓ Candidatado" : "Registrar Envio"}</button>
                  <button type="button" class="del-btn" data-radar-action="hide-job" data-id="${esc(j.id)}" title="Descartar vaga">✕</button>
                </div>
              </article>
            `;
          })
          .join("");
      }
    }

    // Tabela de Candidaturas
    const candsEl = document.getElementById("radar-tracker-count");
    if (candsEl) candsEl.textContent = String(radar.candidaturas.length);

    const tbody = document.getElementById("radar-tracker-body");
    if (tbody) {
      if (!radar.candidaturas.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-state">Nenhuma candidatura registrada ainda.</td></tr>`;
      } else {
        const statuses = ["Enviado", "Proposta Enviada", "Em análise", "Entrevista", "Teste técnico", "Aprovado", "Recusado"];
        tbody.innerHTML = radar.candidaturas
          .map(
            (c) => `
            <tr>
              <td>${bridge.fmtDateBR(c.data)}</td>
              <td><strong>${esc(c.empresa)}</strong></td>
              <td>${c.url && /^https?:\/\//i.test(c.url) ? `<a href="${safeHref(c.url)}" target="_blank" rel="noopener" class="radar-link">${esc(c.cargo)} ↗</a>` : esc(c.cargo)}</td>
              <td>${esc(c.modelo)}</td>
              <td>${esc(c.plataforma)}</td>
              <td>
                <select class="select-sm radar-status-select" data-radar-status-id="${esc(c.id)}">
                  ${statuses.map((st) => `<option value="${esc(st)}" ${c.status === st ? "selected" : ""}>${esc(st)}</option>`).join("")}
                </select>
              </td>
              <td><button type="button" class="del-btn" data-radar-action="delete-cand" data-id="${esc(c.id)}" title="Remover">✕</button></td>
            </tr>
          `
          )
          .join("");
      }
    }

    renderOverviewWidget();
    updatePortalLinks();
  }

  /* ---------- Eventos ---------- */
  function bindRadarEvents() {
    const viewEl = document.getElementById("view-radar");
    const ovPanel = document.getElementById("overview-radar-panel");

    document.getElementById("btn-overview-radar-search")?.addEventListener("click", () => {
      buscarVagasAtivas({ silent: false });
    });
    ovPanel?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-goto]");
      if (btn) bridge.switchView(btn.dataset.goto);
    });

    document.getElementById("btn-radar-search-now")?.addEventListener("click", () => {
      buscarVagasAtivas({ silent: false });
    });
    document.getElementById("btn-radar-search-web")?.addEventListener("click", () => {
      buscarVagasWebGemini();
    });
    document.getElementById("btn-radar-open-portals")?.addEventListener("click", () => {
      topThreeUrls.forEach((u) => window.open(u, "_blank", "noopener"));
    });

    // Toggle Perfil / Add Manual / Gemini Config
    document.getElementById("btn-radar-toggle-profile")?.addEventListener("click", () => {
      fillProfileForm();
      document.getElementById("radar-profile-panel")?.classList.toggle("hidden");
    });
    document.getElementById("btn-radar-toggle-add")?.addEventListener("click", () => {
      document.getElementById("radar-add-form")?.classList.toggle("hidden");
    });
    document.getElementById("btn-radar-gemini-config")?.addEventListener("click", () => {
      document.getElementById("radar-gemini-config-box")?.classList.toggle("hidden");
    });

    // Salvar Perfil
    document.getElementById("form-radar-profile")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const radar = getRadar();
      radar.perfil = {
        ...radar.perfil,
        resumo: (document.getElementById("rp-resumo")?.value || "").trim() || DEFAULT_PROFILE_DATA.resumo,
        cargosAlvo: splitCsv(document.getElementById("rp-cargos")?.value),
        habilidades: splitCsv(document.getElementById("rp-skills")?.value),
        diferenciais: splitCsv(document.getElementById("rp-diferenciais")?.value),
        evitar: splitCsv(document.getElementById("rp-evitar")?.value),
        localizacao: (document.getElementById("rp-local")?.value || "").trim() || "São Paulo, SP",
        compatibilidadeMinima: Math.max(0, Math.min(95, Number(document.getElementById("rp-min-score")?.value) || 45)),
        buscaAutomaticaAoAbrir: Boolean(document.getElementById("rp-auto-search")?.checked)
      };
      minScoreFilter = radar.perfil.compatibilidadeMinima;
      const minSel = document.getElementById("radar-filter-score");
      if (minSel) minSel.value = String(minScoreFilter);

      recalculateAllScores();
      document.getElementById("radar-profile-panel")?.classList.add("hidden");
      await bridge.saveData("Perfil de compatibilidade salvo e vagas recalculadas!");
    });

    document.getElementById("btn-radar-profile-reset")?.addEventListener("click", async () => {
      const radar = getRadar();
      radar.perfil = structuredClone(DEFAULT_PROFILE_DATA);
      fillProfileForm();
      recalculateAllScores();
      await bridge.saveData("Perfil padrão do Murilo restaurado!");
    });

    // Mode tabs
    document.getElementById("radar-mode-tabs")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".chip");
      if (!btn) return;
      currentMode = btn.dataset.mode || "ALL";
      e.currentTarget.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c === btn));
      if (currentMode === "CLT" || currentMode === "FREELA") {
        setPitchTemplate(currentMode);
      }
      renderRadar();
    });

    // Status tabs
    document.getElementById("radar-status-tabs")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".chip");
      if (!btn) return;
      filterStatus = btn.dataset.status || "ativas";
      e.currentTarget.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c === btn));
      renderRadar();
    });

    // Filters
    document.getElementById("radar-filter-role")?.addEventListener("change", (e) => {
      filterRole = e.target.value;
      renderRadar();
    });
    document.getElementById("radar-filter-loc")?.addEventListener("change", (e) => {
      filterLoc = e.target.value;
      renderRadar();
    });
    document.getElementById("radar-filter-time")?.addEventListener("change", (e) => {
      filterTime = e.target.value;
      updatePortalLinks();
    });
    document.getElementById("radar-filter-score")?.addEventListener("change", (e) => {
      minScoreFilter = Number(e.target.value) || 0;
      renderRadar();
    });
    document.getElementById("radar-search-input")?.addEventListener("input", (e) => {
      searchQuery = e.target.value;
      renderRadar();
    });

    // Add manual job
    document.getElementById("form-radar-add")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const company = (document.getElementById("ra-company")?.value || "").trim();
      const title = (document.getElementById("ra-title")?.value || "").trim();
      if (!company || !title) return;

      const type = document.getElementById("ra-type")?.value || "CLT";
      const model = document.getElementById("ra-model")?.value || "Remoto";
      const category = document.getElementById("ra-category")?.value || "Suporte Técnico / Help Desk";
      const url = (document.getElementById("ra-url")?.value || "").trim() || "#";
      const note = (document.getElementById("ra-note")?.value || "").trim();

      const radar = getRadar();
      const job = enrichJob(
        {
          id: bridge.uid("v"),
          source: "manual",
          platform: "Manual",
          type,
          company,
          title,
          category,
          model,
          location: model.includes("Remoto") ? "Remoto" : "São Paulo",
          description: note,
          note,
          publishedAt: bridge.todayISO(),
          url,
          favorita: true,
          status: "nova"
        },
        getProfile()
      );
      radar.vagas.unshift(job);
      e.target.reset();
      document.getElementById("radar-add-form")?.classList.add("hidden");
      await bridge.saveData("Vaga adicionada ao Radar!");
    });

    // Gemini Controls
    document.getElementById("btn-radar-gemini-save")?.addEventListener("click", saveGeminiConfig);
    document.getElementById("btn-radar-gemini-clear-key")?.addEventListener("click", clearGeminiKey);
    document.getElementById("btn-radar-gemini-analyze")?.addEventListener("click", runGeminiAnalysis);
    document.getElementById("btn-radar-gemini-clear")?.addEventListener("click", () => {
      const inp = document.getElementById("radar-gemini-job-input");
      const urlInp = document.getElementById("radar-gemini-job-url");
      const resBox = document.getElementById("radar-analysis-result");
      if (inp) inp.value = "";
      if (urlInp) urlInp.value = "";
      if (resBox) {
        resBox.classList.add("hidden");
        resBox.innerHTML = "";
      }
      lastAnalyzedResult = null;
      setStatusMsg("radar-gemini-status", "");
    });

    // Pitch & Refine Controls
    document.getElementById("btn-radar-pitch-clt")?.addEventListener("click", () => setPitchTemplate("CLT"));
    document.getElementById("btn-radar-pitch-freela")?.addEventListener("click", () => setPitchTemplate("FREELA"));
    document.getElementById("btn-radar-copy-pitch")?.addEventListener("click", () => {
      const box = document.getElementById("radar-pitch-box");
      if (!box) return;
      navigator.clipboard.writeText(box.value);
      bridge.showToast("Mensagem copiada!");
    });
    document.getElementById("btn-radar-refine-custom")?.addEventListener("click", () => runPitchRefine());
    document.getElementById("radar-refine-chips")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-refine-prompt]");
      if (btn) runPitchRefine(btn.dataset.refinePrompt);
    });

    // Export TSV
    document.getElementById("btn-radar-export-tsv")?.addEventListener("click", () => {
      const radar = getRadar();
      if (!radar.candidaturas.length) {
        bridge.showToast("Nenhuma candidatura para exportar.");
        return;
      }
      const lines = radar.candidaturas.map((c) =>
        [c.data, c.empresa, c.cargo, c.categoria, c.modelo, c.plataforma, c.status, c.nota || ""].join("\t")
      );
      navigator.clipboard.writeText(lines.join("\n"));
      bridge.showToast("TSV copiado! Cole no Google Sheets.");
    });

    // Timer
    document.getElementById("btn-radar-timer-toggle")?.addEventListener("click", toggleTimer);
    document.getElementById("btn-radar-timer-reset")?.addEventListener("click", resetTimer);

    // Delegated actions inside #view-radar
    viewEl?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-radar-action]");
      if (!btn) return;
      const action = btn.dataset.radarAction;
      const id = btn.dataset.id;
      const radar = getRadar();

      if (action === "toggle-fav") {
        const job = radar.vagas.find((j) => j.id === id);
        if (job) {
          job.favorita = !job.favorita;
          await bridge.saveData(job.favorita ? "Vaga favoritada!" : "Removida dos favoritos");
        }
      } else if (action === "hide-job") {
        radar.vagas = radar.vagas.filter((j) => j.id !== id);
        if (id && !radar.ocultadasIds.includes(id)) {
          radar.ocultadasIds.unshift(id);
          radar.ocultadasIds = radar.ocultadasIds.slice(0, 400);
        }
        await bridge.saveData("Vaga descartada do Radar");
      } else if (action === "apply") {
        await registerApplication(id);
      } else if (action === "send-one-click") {
        await sendOneClick(id, btn);
      } else if (action === "create-task") {
        await createTaskFromJob(id);
      } else if (action === "pitch-ia") {
        await generatePitchWithGemini(id, btn);
      } else if (action === "delete-cand") {
        radar.candidaturas = radar.candidaturas.filter((c) => c.id !== id);
        await bridge.saveData("Candidatura removida do rastreador");
      } else if (action === "save-analyzed") {
        if (!lastAnalyzedResult?.analysis) return;
        const a = lastAnalyzedResult.analysis;
        const job = enrichJob(
          {
            id: bridge.uid("gem"),
            source: "gemini",
            platform: "Análise Gemini",
            type: a.tipo,
            company: a.empresa,
            title: a.cargo,
            category: a.categoria,
            model: a.modelo,
            location: norm(a.modelo).includes("remoto") ? "Remoto" : "São Paulo",
            description: a.resumo_fit,
            note: `Fit Gemini: ${a.aderencia}% • ${a.resumo_fit}`,
            publishedAt: bridge.todayISO(),
            url: /^https?:\/\//i.test(lastAnalyzedResult.url || "") ? lastAnalyzedResult.url : "#",
            favorita: true,
            status: "nova"
          },
          getProfile()
        );
        job.compatibilidade = Math.max(job.compatibilidade, a.aderencia);
        radar.vagas.unshift(job);
        await bridge.saveData(`Oportunidade "${a.cargo}" salva no Radar!`);
      } else if (action === "scroll-pitch") {
        document.getElementById("radar-pitch-panel")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });

    // Status change in tracker table
    viewEl?.addEventListener("change", async (e) => {
      const sel = e.target.closest("[data-radar-status-id]");
      if (!sel) return;
      const candId = sel.dataset.radarStatusId;
      const radar = getRadar();
      const cand = radar.candidaturas.find((c) => c.id === candId);
      if (cand) {
        cand.status = sel.value;
        await bridge.saveData("Status da candidatura atualizado!");
      }
    });
  }

  function init(appBridge) {
    bridge = appBridge;
    initGeminiFields();
    setPitchTemplate("CLT");
    renderTimer();
    bindRadarEvents();

    if (!autoCheckInterval) {
      autoCheckInterval = setInterval(() => {
        if (document.visibilityState === "visible") {
          maybeAutoSearch();
        }
      }, 30 * 60 * 1000);
    }
  }

  window.MeuDiaRadar = {
    DEFAULT_RADAR,
    normalizeRadar,
    init,
    render: renderRadar,
    buscarVagasAtivas,
    maybeAutoSearch,
    scoreJobForProfile
  };
})();
