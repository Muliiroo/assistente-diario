(function (global) {
  "use strict";

  let deps = null;
  let activeTab = "briefing";
  let lastSnapshot = null;
  let lastAppliedLabel = "";
  let commandHistory = [];
  let googleState = {
    configured: false,
    webAppUrl: "",
    loadingConfig: false,
    loadingGmail: false,
    loadingCalendar: false,
    syncingSheets: false,
    gmailMessages: null,
    calendarEvents: null,
    gmailError: "",
    calendarError: "",
    sheetsStatus: ""
  };

  const WEEKDAYS = [
    { keys: ["domingo", "dom"], day: 0 },
    { keys: ["segunda-feira", "segunda", "seg"], day: 1 },
    { keys: ["terca-feira", "terca", "ter"], day: 2 },
    { keys: ["quarta-feira", "quarta", "qua"], day: 3 },
    { keys: ["quinta-feira", "quinta", "qui"], day: 4 },
    { keys: ["sexta-feira", "sexta", "sex"], day: 5 },
    { keys: ["sabado", "sab"], day: 6 }
  ];

  const FIN_CATEGORIES = [
    { cat: "Alimentação", words: ["almoco", "jantar", "cafe", "lanche", "restaurante", "ifood", "mercado", "supermercado", "padaria", "pizza", "burger", "acai", "agua", "bebida", "comida"] },
    { cat: "Transporte", words: ["uber", "99", "taxi", "onibus", "metro", "bilhete", "passagem", "combustivel", "gasolina", "estacionamento", "pedagio"] },
    { cat: "Saúde", words: ["farmacia", "remedio", "consulta", "medico", "dentista", "exame", "academia", "suplemento"] },
    { cat: "Moradia", words: ["aluguel", "condominio", "luz", "energia", "agua", "internet", "gas", "iptu", "casa", "limpeza"] },
    { cat: "Estudos", words: ["curso", "livro", "udemy", "dio", "faculdade", "fmu", "mensalidade", "prova", "certificado"] },
    { cat: "Lazer", words: ["jogo", "tibia", "steam", "cinema", "ingresso", "netflix", "spotify", "bar", "festa", "show"] },
    { cat: "Trabalho", words: ["freela", "salario", "pagamento", "cliente", "tibia", "servico", "venda", "pix", "reembolso"] }
  ];

  const TASK_CATEGORIES = [
    { cat: "Estudos", words: ["estudar", "estudo", "dio", "fmu", "dp", "faculdade", "curso", "aula", "modulo", "prova", "teste", "qa", "exercicio"] },
    { cat: "Trabalho", words: ["vaga", "vagas", "candidatura", "linkedin", "curriculo", "entrevista", "freela", "99freelas", "cliente", "github", "radar", "suporte", "projeto"] },
    { cat: "Rotina", words: ["duolingo", "microbloco", "planilha", "revisao", "rotina", "habito"] },
    { cat: "Finanças", words: ["pagar", "conta", "boleto", "fatura", "nubank", "orcamento", "banco", "transferir", "pix"] }
  ];

  const STOP_WORDS = new Set([
    "a", "o", "as", "os", "um", "uma", "de", "da", "do", "das", "dos", "em", "no", "na", "nos", "nas",
    "para", "pra", "por", "com", "sem", "e", "ou", "que", "me", "eu", "hoje", "amanha", "ontem",
    "tarefa", "acao", "conclui", "terminei", "finalizei", "completei", "fiz", "marcar", "preciso",
    "tenho", "gastei", "paguei", "comprei", "recebi", "ganhei", "reais", "real", "dia", "minha", "meu"
  ]);

  function norm(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function tokenize(str) {
    return norm(str)
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  }

  function todayIsoHelper(offset = 0) {
    if (deps && typeof deps.todayISO === "function") return deps.todayISO(offset);
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function nowTimeHelper() {
    if (deps && typeof deps.nowTime === "function") return deps.nowTime();
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  function uidHelper(prefix) {
    if (deps && typeof deps.uid === "function") return deps.uid(prefix);
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  }

  function escHelper(v) {
    if (deps && typeof deps.esc === "function") return deps.esc(v);
    return String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtDateBRHelper(iso) {
    if (deps && typeof deps.fmtDateBR === "function") return deps.fmtDateBR(iso);
    if (!iso) return "";
    const p = String(iso).split("-");
    return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(iso);
  }

  function fmtMoneyHelper(v) {
    if (deps && typeof deps.fmtMoney === "function") return deps.fmtMoney(v);
    return Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  function habitStreakHelper(h) {
    if (deps && typeof deps.habitStreak === "function") return deps.habitStreak(h);
    let streak = 0;
    const hist = (h && h.historico) || {};
    const startOffset = hist[todayIsoHelper(0)] ? 0 : -1;
    for (let i = startOffset; i >= -365; i--) {
      if (hist[todayIsoHelper(i)]) streak++;
      else break;
    }
    return streak;
  }

  function getBaseDate(refDateIso) {
    if (refDateIso && /^\d{4}-\d{2}-\d{2}$/.test(refDateIso)) {
      const [y, m, d] = refDateIso.split("-").map(Number);
      return new Date(y, m - 1, d, 12, 0, 0);
    }
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  }

  function formatDateFromObj(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function extractDate(clause, refDateIso) {
    const n = norm(clause);
    const base = getBaseDate(refDateIso);

    if (/\bdepois de amanha\b/.test(n)) {
      const d = new Date(base);
      d.setDate(d.getDate() + 2);
      return { date: formatDateFromObj(d), matched: /\bdepois de amanh[aã]\b/i };
    }
    if (/\bamanha\b/.test(n)) {
      const d = new Date(base);
      d.setDate(d.getDate() + 1);
      return { date: formatDateFromObj(d), matched: /\bamanh[aã]\b/i };
    }
    if (/\bontem\b/.test(n)) {
      const d = new Date(base);
      d.setDate(d.getDate() - 1);
      return { date: formatDateFromObj(d), matched: /\bontem\b/i };
    }
    if (/\bhoje\b/.test(n)) {
      return { date: formatDateFromObj(base), matched: /\bhoje\b/i };
    }

    const dmMatch = clause.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    if (dmMatch) {
      const day = Number(dmMatch[1]);
      const month = Number(dmMatch[2]);
      let year = dmMatch[3] ? Number(dmMatch[3]) : base.getFullYear();
      if (year < 100) year += 2000;
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return {
          date: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
          matched: /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/
        };
      }
    }

    for (const wd of WEEKDAYS) {
      for (const k of wd.keys) {
        const re = new RegExp(`\\b(?:na|no|esta|proxima|proximo)?\\s*${k}\\b`, "i");
        if (re.test(n)) {
          const curDay = base.getDay();
          let diff = (wd.day - curDay + 7) % 7;
          if (diff === 0) diff = 7;
          const d = new Date(base);
          d.setDate(d.getDate() + diff);
          return {
            date: formatDateFromObj(d),
            matched: new RegExp(`\\b(?:na|no|esta|pr[oó]xima|pr[oó]ximo)?\\s*${k.replace("-feira", "(?:-feira)?")}\\b`, "i")
          };
        }
      }
    }

    return { date: null, matched: null };
  }

  function extractTimeRange(clause) {
    // Ex: "das 14h às 15h30", "14:00 as 15:00", "às 14h30", "16h"
    const rangeRe = /\b(?:das\s*)?(\d{1,2})(?:h(\d{2})?|:(\d{2}))\s*(?:as|às|-|ate|até)\s*(\d{1,2})(?:h(\d{2})?|:(\d{2}))?\b/i;
    const rm = clause.match(rangeRe);
    if (rm) {
      const h1 = String(Math.min(23, Number(rm[1]))).padStart(2, "0");
      const m1 = String(Math.min(59, Number(rm[2] || rm[3] || 0))).padStart(2, "0");
      const h2 = String(Math.min(23, Number(rm[4]))).padStart(2, "0");
      const m2 = String(Math.min(59, Number(rm[5] || rm[6] || 0))).padStart(2, "0");
      return { horaInicio: `${h1}:${m1}`, horaFim: `${h2}:${m2}`, rawMatch: rm[0] };
    }

    const singleRe = /\b(?:as|às|para as|para às|por volta das)?\s*(\d{1,2})(?:h(\d{2})?|:(\d{2}))\b/i;
    const sm = clause.match(singleRe);
    if (sm) {
      const hour = Number(sm[1]);
      const hasExplicitMarker = /(?:h|:|as\s|às\s)/i.test(sm[0]);
      if (hasExplicitMarker && hour >= 0 && hour <= 23) {
        const h1 = String(hour).padStart(2, "0");
        const m1 = String(Math.min(59, Number(sm[2] || sm[3] || 0))).padStart(2, "0");
        return { horaInicio: `${h1}:${m1}`, horaFim: "", rawMatch: sm[0] };
      }
    }

    return { horaInicio: "", horaFim: "", rawMatch: "" };
  }

  function extractMoney(clause) {
    // Evita confundir horários como 14:30 ou datas 08/12 ou percentuais 70%
    const cleaned = clause
      .replace(/\b\d{1,2}:\d{2}\b/g, " ")
      .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, " ")
      .replace(/\b\d+\s*%/g, " ");

    const patterns = [
      /R\$\s*(\d{1,6}(?:[.,]\d{1,2})?)/i,
      /(\d{1,6}(?:[.,]\d{1,2})?)\s*(?:reais|real|conto|contos)\b/i,
      /\b(?:gastei|paguei|comprei|recebi|ganhei|faturei|entrada|despesa|gasto|receita)\s+(?:de\s+|r\$\s*)?(\d{1,6}(?:[.,]\d{1,2})?)/i,
      /\b(\d{1,6}[.,]\d{2})\b/
    ];

    for (const re of patterns) {
      const m = cleaned.match(re);
      if (m && m[1]) {
        const val = parseFloat(m[1].replace(",", "."));
        if (Number.isFinite(val) && val > 0) {
          return { valor: Math.round(val * 100) / 100, raw: m[0] };
        }
      }
    }
    return null;
  }

  function guessCategory(text, mapList, fallback) {
    const n = norm(text);
    for (const item of mapList) {
      if (item.words.some((w) => new RegExp(`\\b${w}\\b`, "i").test(n))) {
        return item.cat;
      }
    }
    return fallback;
  }

  function findBestMatch(queryText, list, nameField) {
    const qNorm = norm(queryText);
    const qTokens = tokenize(queryText);
    let best = null;
    let bestScore = 0;

    for (const item of list || []) {
      const label = String(item[nameField] || "");
      const lNorm = norm(label);
      if (!lNorm) continue;

      let score = 0;
      if (lNorm === qNorm) score = 100;
      else if (qNorm.length >= 4 && lNorm.includes(qNorm)) score = 70;
      else if (lNorm.length >= 4 && qNorm.includes(lNorm)) score = 65;

      const lTokens = tokenize(label);
      let hits = 0;
      for (const qt of qTokens) {
        if (lTokens.some((lt) => lt === qt || lt.startsWith(qt) || qt.startsWith(lt))) {
          hits++;
        }
      }
      if (hits > 0 && qTokens.length > 0) {
        const tokenScore = (hits / Math.max(1, qTokens.length)) * 55 + hits * 6;
        score = Math.max(score, tokenScore);
      }

      // Atalhos específicos para hábitos do Murilo
      if (nameField === "nome") {
        if (/\bmicrobloco\s*1\b/.test(qNorm) && /\bmicrobloco\s*1\b/.test(lNorm)) score = Math.max(score, 95);
        if (/\bmicrobloco\s*2\b/.test(qNorm) && /\bmicrobloco\s*2\b/.test(lNorm)) score = Math.max(score, 95);
        if (/\bmicrobloco\s*3\b/.test(qNorm) && /\bmicrobloco\s*3\b/.test(lNorm)) score = Math.max(score, 95);
        if (/\bduolingo\b|\bingles\b/.test(qNorm) && /\bduolingo\b/.test(lNorm)) score = Math.max(score, 92);
        if (/\bsem\s*jogos\b|\bjogos\b/.test(qNorm) && /\bsem\s*jogos\b/.test(lNorm)) score = Math.max(score, 90);
        if (/\brevisao\b/.test(qNorm) && /\brevisao\b/.test(lNorm)) score = Math.max(score, 85);
      }

      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }

    return bestScore >= 24 ? { item: best, score: bestScore } : null;
  }

  function splitClauses(rawText) {
    const lines = String(rawText || "")
      .split(/\r?\n|;+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const actionVerbLookahead =
      "(?:gastei|paguei|comprei|recebi|ganhei|faturei|conclui|concluí|terminei|finalizei|completei|fiz|marcar|preciso|tenho\\s+que|agendar|marque|reuniao|reunião|entrevista|consulta|lembrete|ideia:|reflexao:|reflexão:|conquista:|anotar:|diario:|diário:|projeto|meta|tarefa:)";
    const splitRe = new RegExp(`\\s*(?:,|\\be\\b)\\s+(?=${actionVerbLookahead})`, "i");

    const result = [];
    for (const line of lines) {
      const parts = line.split(splitRe).map((s) => s.trim()).filter(Boolean);
      for (const p of parts) {
        result.push(p);
      }
    }
    return result;
  }

  function cleanTitle(text, patternsToStrip) {
    let out = String(text || "").trim();
    for (const p of patternsToStrip) {
      if (p) out = out.replace(p, " ");
    }
    out = out
      .replace(/^(?:de|do|da|no|na|com|em|para|pra|a|o)\s+/i, "")
      .replace(/\s+/g, " ")
      .replace(/^[-–—:,\s]+|[-–—:,\s]+$/g, "")
      .trim();
    if (!out) return "";
    return out.charAt(0).toUpperCase() + out.slice(1);
  }

  function parseSingleClause(clause, state, refDateIso) {
    const n = norm(clause);
    const today = refDateIso || todayIsoHelper(0);
    const dateInfo = extractDate(clause, today);
    const targetDate = dateInfo.date || today;
    const timeInfo = extractTimeRange(clause);

    // 1. Diário explícito (ideia:, reflexão:, conquista:, anotar:, diário:)
    const diaryMatch = clause.match(/^(ideia|reflex[aã]o|conquista|anotar|di[aá]rio|nota)\s*[:\-]\s*(.+)$/i);
    if (diaryMatch) {
      const rawKind = norm(diaryMatch[1]);
      const tipo = rawKind.startsWith("ideia")
        ? "ideia"
        : rawKind.startsWith("reflex")
          ? "reflexao"
          : rawKind.startsWith("conquista")
            ? "conquista"
            : "acao";
      return {
        kind: "diario_add",
        label: `Diário (${tipo})`,
        summary: diaryMatch[2].trim(),
        payload: {
          data: targetDate,
          hora: nowTimeHelper(),
          humor: tipo === "conquista" ? "realizado" : "focado",
          tipo,
          texto: diaryMatch[2].trim(),
          tags: ["painel", tipo]
        }
      };
    }

    // 2. Atualizar progresso de projeto ("projeto <nome> em 70%" ou "atualizar projeto <nome> para 80%")
    const projPctMatch = n.match(/\bprojeto\b.*\b(\d{1,3})\s*%/);
    if (projPctMatch && state && Array.isArray(state.projetos)) {
      const pct = Math.max(0, Math.min(100, Number(projPctMatch[1])));
      const match = findBestMatch(clause.replace(/\bprojeto\b/i, "").replace(/\d{1,3}\s*%/, ""), state.projetos, "nome");
      if (match) {
        return {
          kind: "projeto_progresso",
          label: "Progresso de Projeto",
          summary: `${match.item.nome} → ${pct}%`,
          payload: { id: match.item.id, nome: match.item.nome, progresso: pct }
        };
      }
    }

    // 3. Atualizar meta ("meta <nome> em 5" ou "atualizar meta <nome> +1")
    if (/^(?:atualizar\s+)?meta\b/i.test(n) && state && Array.isArray(state.metas)) {
      const numM = clause.match(/\b(\d+(?:[.,]\d+)?)\b/);
      const match = findBestMatch(clause.replace(/\bmeta\b/i, ""), state.metas, "titulo");
      if (match && numM) {
        const val = parseFloat(numM[1].replace(",", "."));
        return {
          kind: "meta_atualizar",
          label: "Atualizar Meta",
          summary: `${match.item.titulo} → ${val} ${match.item.unidade || ""}`.trim(),
          payload: { id: match.item.id, titulo: match.item.titulo, atual: val }
        };
      }
    }

    // 4. Finanças (despesa / receita)
    const isIncome = /\b(recebi|ganhei|faturei|entrou|receita|salario|reembolso|pagamento recebido)\b/.test(n);
    const isExpense = /\b(gastei|paguei|comprei|despesa|gasto|custou|saiu)\b/.test(n);
    const money = extractMoney(clause);
    if (money && (isIncome || isExpense || /^r\$\s*\d+/i.test(n))) {
      const tipo = isIncome ? "receita" : "despesa";
      const desc = cleanTitle(clause, [
        /^(?:eu\s+)?(?:gastei|paguei|comprei|recebi|ganhei|faturei|registra(?:r)?\s+(?:gasto|despesa|receita))\b/i,
        new RegExp(money.raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"),
        dateInfo.matched,
        /\b(?:no|na|em|com|de|do|da)\s*$/i
      ]) || (tipo === "receita" ? "Receita" : "Despesa");
      const categoria = guessCategory(desc + " " + clause, FIN_CATEGORIES, tipo === "receita" ? "Trabalho" : "Outros");
      return {
        kind: "financas_add",
        label: tipo === "receita" ? "Receita" : "Despesa",
        summary: `${fmtMoneyHelper(money.valor)} · ${desc} (${categoria})`,
        payload: {
          descricao: desc,
          valor: money.valor,
          tipo,
          categoria,
          data: targetDate
        }
      };
    }

    // 5. Concluir tarefa existente
    const isCompleteTask = /\b(conclui|terminei|finalizei|completei|fechei)\b/.test(n) && !/\bhabito\b/.test(n);
    if (isCompleteTask && state && Array.isArray(state.tarefas)) {
      const pendingTasks = state.tarefas.filter((t) => t.status !== "concluida");
      const stripped = clause.replace(/\b(conclu[ií]|terminei|finalizei|completei|fechei|a tarefa|tarefa)\b/gi, " ");
      const match = findBestMatch(stripped, pendingTasks, "titulo");
      if (match) {
        return {
          kind: "tarefa_concluir",
          label: "Concluir Tarefa",
          summary: match.item.titulo,
          payload: { id: match.item.id, titulo: match.item.titulo }
        };
      }
    }

    // 6. Marcar hábito
    const isHabitVerb = /\b(fiz|marcar|estudei|duolingo|microbloco\s*[123]|sem jogos)\b/.test(n);
    if (isHabitVerb && !/\b(reuniao|entrevista|consulta)\b/.test(n) && state && Array.isArray(state.habitos)) {
      const stripped = clause.replace(/\b(fiz|marcar|o habito|habito|hoje|ontem)\b/gi, " ");
      const match = findBestMatch(stripped, state.habitos, "nome");
      if (match) {
        return {
          kind: "habito_marcar",
          label: "Hábito Concluído",
          summary: `${match.item.icone || "✓"} ${match.item.nome} (${fmtDateBRHelper(targetDate)})`,
          payload: { id: match.item.id, nome: match.item.nome, data: targetDate }
        };
      }
    }

    // 7. Agenda / Compromisso / Lembrete
    const isAgendaKeyword = /\b(reuniao|entrevista|consulta|compromisso|lembrete|call|medico|dentista|prova|agendar|marcar)\b/.test(n);
    if (isAgendaKeyword || timeInfo.horaInicio) {
      const tipo = /\blembrete\b/.test(n)
        ? "lembrete"
        : /\b(foco|microbloco|estudo)\b/.test(n)
          ? "foco"
          : "compromisso";

      let local = "";
      const locMatch = clause.match(/\b(?:no|na|via|pelo)\s+(Microsoft Teams|Teams|Google Meet|Meet|Zoom|Discord|WhatsApp|eproc|TJSP|FMU|Home Office|PC|Celular)\b/i);
      if (locMatch) local = locMatch[1];

      const titulo = cleanTitle(clause, [
        /^(?:agendar|marcar|criar|lembrete(?:\s+de)?|compromisso(?:\s+de)?)\b/i,
        timeInfo.rawMatch ? new RegExp(timeInfo.rawMatch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : null,
        dateInfo.matched
      ]) || clause.trim();

      return {
        kind: "agenda_add",
        label: tipo === "lembrete" ? "Lembrete" : "Agenda",
        summary: `${titulo} · ${fmtDateBRHelper(targetDate)} ${timeInfo.horaInicio || "09:00"}${local ? ` (${local})` : ""}`,
        payload: {
          titulo,
          data: targetDate,
          horaInicio: timeInfo.horaInicio || "09:00",
          horaFim: timeInfo.horaFim || "",
          tipo,
          local,
          concluido: false
        }
      };
    }

    // 8. Tarefa (padrão ou explícita)
    let prioridade = "media";
    if (/\b(alta|urgente|prioridade alta|importante)\b/.test(n)) prioridade = "alta";
    else if (/\b(baixa|sem pressa|quando der)\b/.test(n)) prioridade = "baixa";

    const tituloTarefa = cleanTitle(clause, [
      /^(?:tarefa\s*[:\-]|preciso|tenho que|lembrar de|adicionar tarefa)\b/i,
      /\b(?:prioridade\s+(?:alta|media|média|baixa)|urgente)\b/i,
      dateInfo.matched
    ]) || clause.trim();

    const categoriaTarefa = guessCategory(clause, TASK_CATEGORIES, "Pessoal");
    return {
      kind: "tarefa_add",
      label: `Tarefa (${prioridade})`,
      summary: `${tituloTarefa} · prazo ${fmtDateBRHelper(targetDate)}`,
      payload: {
        titulo: tituloTarefa,
        categoria: categoriaTarefa,
        prioridade,
        status: "pendente",
        prazo: targetDate,
        projetoId: "",
        criadaEm: today
      }
    };
  }

  function parseNaturalInput(rawText, state, refDateIso) {
    const text = String(rawText || "").trim();
    if (!text) return [];
    const clauses = splitClauses(text);
    return clauses.map((c) => parseSingleClause(c, state, refDateIso));
  }

  function applyParsedActions(actions, rawText) {
    if (!deps || !Array.isArray(actions) || !actions.length) return { ok: false, count: 0 };
    const state = deps.getState();
    lastSnapshot = structuredClone(state);
    const appliedLabels = [];

    for (const act of actions) {
      const p = act.payload || {};
      if (act.kind === "financas_add") {
        state.financas.transacoes.unshift({
          id: uidHelper("f"),
          descricao: p.descricao,
          valor: p.valor,
          tipo: p.tipo,
          categoria: p.categoria,
          data: p.data
        });
        appliedLabels.push(`${p.tipo === "receita" ? "+" : "-"}${fmtMoneyHelper(p.valor)} (${p.descricao})`);
      } else if (act.kind === "tarefa_concluir") {
        const t = state.tarefas.find((x) => x.id === p.id);
        if (t) {
          t.status = "concluida";
          appliedLabels.push(`Concluída: ${t.titulo}`);
        }
      } else if (act.kind === "habito_marcar") {
        const h = state.habitos.find((x) => x.id === p.id);
        if (h) {
          h.historico = h.historico || {};
          h.historico[p.data] = true;
          appliedLabels.push(`Hábito: ${h.nome}`);
        }
      } else if (act.kind === "agenda_add") {
        state.agenda.push({
          id: uidHelper("a"),
          titulo: p.titulo,
          data: p.data,
          horaInicio: p.horaInicio,
          horaFim: p.horaFim || "",
          tipo: p.tipo,
          local: p.local || "",
          concluido: false
        });
        appliedLabels.push(`Agenda: ${p.titulo} (${fmtDateBRHelper(p.data)} ${p.horaInicio})`);
      } else if (act.kind === "projeto_progresso") {
        const pr = state.projetos.find((x) => x.id === p.id);
        if (pr) {
          pr.progresso = p.progresso;
          if (p.progresso === 100) pr.status = "concluido";
          appliedLabels.push(`Projeto ${pr.nome}: ${p.progresso}%`);
        }
      } else if (act.kind === "meta_atualizar") {
        const mt = state.metas.find((x) => x.id === p.id);
        if (mt) {
          mt.atual = p.atual;
          appliedLabels.push(`Meta ${mt.titulo}: ${p.atual}`);
        }
      } else if (act.kind === "diario_add") {
        state.diario.unshift({
          id: uidHelper("d"),
          data: p.data,
          hora: p.hora,
          humor: p.humor,
          tipo: p.tipo,
          texto: p.texto,
          tags: p.tags || []
        });
        appliedLabels.push(`Diário: ${p.texto.slice(0, 40)}`);
      } else if (act.kind === "tarefa_add") {
        state.tarefas.unshift({
          id: uidHelper("t"),
          titulo: p.titulo,
          categoria: p.categoria,
          prioridade: p.prioridade,
          status: "pendente",
          prazo: p.prazo,
          projetoId: "",
          criadaEm: p.criadaEm
        });
        appliedLabels.push(`Tarefa: ${p.titulo}`);
      }
    }

    lastAppliedLabel = appliedLabels.join(" | ");
    commandHistory.unshift({
      hora: nowTimeHelper(),
      entrada: rawText || appliedLabels.join("; "),
      resumo: appliedLabels
    });
    if (commandHistory.length > 15) commandHistory.pop();

    deps.saveData(`${actions.length} ${actions.length === 1 ? "ação executada" : "ações executadas"}!`);
    return { ok: true, count: actions.length, labels: appliedLabels };
  }

  function undoLast() {
    if (!deps || !lastSnapshot) {
      if (deps) deps.showToast("Nada recente para desfazer.");
      return false;
    }
    const current = deps.getState();
    const snap = lastSnapshot;
    lastSnapshot = null;
    lastAppliedLabel = "";

    Object.keys(current).forEach((k) => {
      if (Object.prototype.hasOwnProperty.call(snap, k)) {
        current[k] = snap[k];
      }
    });
    deps.saveData("Última ação desfeita!");
    return true;
  }

  /* ---------- Cálculos Locais das Rotinas (100% sem IA) ---------- */
  function buildBriefing(state, refDateIso) {
    const today = refDateIso || todayIsoHelper(0);
    const month = today.slice(0, 7);
    const plus3 = todayIsoHelper(3);

    const prioWeight = { alta: 3, media: 2, baixa: 1 };
    const pending = (state.tarefas || [])
      .filter((t) => t.status !== "concluida")
      .sort((a, b) => {
        const aOver = a.prazo && a.prazo <= today ? 1 : 0;
        const bOver = b.prazo && b.prazo <= today ? 1 : 0;
        if (bOver !== aOver) return bOver - aOver;
        const pw = (prioWeight[b.prioridade] || 0) - (prioWeight[a.prioridade] || 0);
        if (pw !== 0) return pw;
        return (a.prazo || "9999").localeCompare(b.prazo || "9999");
      });

    const top3 = pending.slice(0, 3);
    const agendaHoje = (state.agenda || [])
      .filter((a) => a.data === today)
      .sort((a, b) => (a.horaInicio || "").localeCompare(b.horaInicio || ""));
    const pendenciasAgenda = (state.agenda || [])
      .filter((a) => !a.concluido && a.data && a.data < today)
      .sort((a, b) => (b.data || "").localeCompare(a.data || ""));
    const proximosMarcos = (state.agenda || [])
      .filter((a) => !a.concluido && a.data && a.data > today && a.data <= plus3)
      .sort((a, b) => (a.data || "").localeCompare(b.data || ""));

    const habitosHoje = (state.habitos || []).map((h) => ({
      id: h.id,
      nome: h.nome,
      icone: h.icone || "✨",
      horario: h.horario || "",
      feitoHoje: Boolean(h.historico && h.historico[today]),
      streak: habitStreakHelper(h)
    }));

    const projetosAtivos = (state.projetos || []).filter((p) => p.status === "ativo");

    const transMes = (state.financas?.transacoes || []).filter((f) => (f.data || "").startsWith(month));
    const gastoMes = transMes.filter((f) => f.tipo === "despesa").reduce((s, f) => s + Number(f.valor || 0), 0);
    const receitaMes = transMes.filter((f) => f.tipo === "receita").reduce((s, f) => s + Number(f.valor || 0), 0);
    const orcamento = Number(state.financas?.orcamentoMensal ?? state.perfil?.orcamentoMensal ?? 0);
    const pctOrcamento = orcamento > 0 ? Math.round((gastoMes / orcamento) * 100) : 0;

    const focoSugerido = top3.length
      ? top3.map((t) => t.titulo).join(" · ")
      : "Definir prioridades do dia";

    return {
      today,
      top3,
      totalPendentes: pending.length,
      agendaHoje,
      pendenciasAgenda,
      proximosMarcos,
      habitosHoje,
      projetosAtivos,
      gastoMes,
      receitaMes,
      orcamento,
      pctOrcamento,
      saldoLivreOrcamento: Math.max(0, orcamento - gastoMes),
      focoSugerido
    };
  }

  function buildNightReview(state, refDateIso) {
    const today = refDateIso || todayIsoHelper(0);
    const tomorrow = todayIsoHelper(1);

    const concluidasHoje = (state.tarefas || []).filter(
      (t) => t.status === "concluida" && (t.prazo === today || t.criadaEm === today)
    );
    const pendentesHojeOuAtrasadas = (state.tarefas || []).filter(
      (t) => t.status !== "concluida" && t.prazo && t.prazo <= today
    );
    const proximas = (state.tarefas || []).filter(
      (t) => t.status !== "concluida" && (!t.prazo || t.prazo > today)
    );

    const habitos = state.habitos || [];
    const habitosFeitos = habitos.filter((h) => h.historico && h.historico[today]);
    const habitosFaltantes = habitos.filter((h) => !h.historico || !h.historico[today]);

    const transHoje = (state.financas?.transacoes || []).filter((f) => f.data === today);
    const gastoHoje = transHoje.filter((f) => f.tipo === "despesa").reduce((s, f) => s + Number(f.valor || 0), 0);

    const month = today.slice(0, 7);
    const gastoMes = (state.financas?.transacoes || [])
      .filter((f) => (f.data || "").startsWith(month) && f.tipo === "despesa")
      .reduce((s, f) => s + Number(f.valor || 0), 0);
    const orcamento = Number(state.financas?.orcamentoMensal ?? state.perfil?.orcamentoMensal ?? 0);

    const focoAmanhaList = [...pendentesHojeOuAtrasadas, ...proximas].slice(0, 3);
    const focoAmanhaSugerido = focoAmanhaList.length
      ? focoAmanhaList.map((t) => t.titulo).join(" · ")
      : state.perfil?.focoDoDia || "Manter rotina de microblocos";

    return {
      today,
      tomorrow,
      concluidasHoje,
      pendentesHojeOuAtrasadas,
      habitosFeitos,
      habitosFaltantes,
      gastoHoje,
      gastoMes,
      orcamento,
      focoAmanhaSugerido
    };
  }

  function buildWeeklySummary(state, refDateIso) {
    const today = refDateIso || todayIsoHelper(0);
    const weekStart = todayIsoHelper(-6);
    const month = today.slice(0, 7);

    const dias7 = [];
    for (let i = 6; i >= 0; i--) dias7.push(todayIsoHelper(-i));

    const tarefasConcluidas = (state.tarefas || []).filter((t) => t.status === "concluida").length;
    const tarefasPendentes = (state.tarefas || []).filter((t) => t.status !== "concluida").length;

    let habitosCheckins = 0;
    let habitosMetaTotal = 0;
    const habitosDetalhe = (state.habitos || []).map((h) => {
      const feitos = dias7.filter((d) => h.historico && h.historico[d]).length;
      const meta = Number(h.metaSemanal || 5);
      habitosCheckins += feitos;
      habitosMetaTotal += meta;
      return { id: h.id, nome: h.nome, icone: h.icone || "✨", feitos, meta };
    });

    const transMes = (state.financas?.transacoes || []).filter((f) => (f.data || "").startsWith(month));
    const gastoMes = transMes.filter((f) => f.tipo === "despesa").reduce((s, f) => s + Number(f.valor || 0), 0);
    const receitaMes = transMes.filter((f) => f.tipo === "receita").reduce((s, f) => s + Number(f.valor || 0), 0);
    const orcamento = Number(state.financas?.orcamentoMensal ?? state.perfil?.orcamentoMensal ?? 0);
    const orcamentoPct = orcamento > 0 ? Math.round((gastoMes / orcamento) * 100) : 0;

    const candidaturas = state.radar?.candidaturas || [];
    const candidaturasSemana = candidaturas.filter((c) => {
      const d = String(c.date || "").slice(0, 10);
      return d >= weekStart && d <= today;
    }).length;

    const projetosAtivos = (state.projetos || []).filter((p) => p.status === "ativo");
    const metas = state.metas || [];

    const textoResumo = [
      `Resumo Semanal (${fmtDateBRHelper(weekStart)}–${fmtDateBRHelper(today)}):`,
      `Tarefas: ${tarefasConcluidas} concluídas / ${tarefasPendentes} pendentes.`,
      `Hábitos: ${habitosCheckins}/${habitosMetaTotal} check-ins nos últimos 7 dias.`,
      `Candidaturas na semana: ${candidaturasSemana} (total histórico: ${candidaturas.length}).`,
      `Finanças do mês: ${fmtMoneyHelper(gastoMes)} gastos de ${fmtMoneyHelper(orcamento)} (${orcamentoPct}%).`
    ].join(" ");

    return {
      periodo: `${fmtDateBRHelper(weekStart)} - ${fmtDateBRHelper(today)}`,
      weekStart,
      today,
      tarefasConcluidas,
      tarefasPendentes,
      habitosCheckins,
      habitosMetaTotal,
      habitosDetalhe,
      gastoMes,
      receitaMes,
      orcamento,
      orcamentoPct,
      candidaturasSemana,
      totalCandidaturas: candidaturas.length,
      projetosAtivos,
      metas,
      texto: textoResumo
    };
  }

  /* ---------- Ponte Google (Local Server -> Apps Script) ---------- */
  async function loadGoogleConfig() {
    if (!deps || !deps.isLocalServerHost()) return;
    googleState.loadingConfig = true;
    try {
      const res = await fetch("/api/google/config", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        googleState.configured = Boolean(data.configured);
        googleState.webAppUrl = data.webAppUrl || "";
      }
    } catch (_) {
      // ignore
    } finally {
      googleState.loadingConfig = false;
      renderAssistente();
    }
  }

  async function saveGoogleConfig(webAppUrl, token) {
    if (!deps.isLocalServerHost()) {
      deps.showToast("A ponte Google exige o servidor local (abrir-painel.bat).");
      return;
    }
    try {
      const res = await fetch("/api/google/config", {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ webAppUrl: webAppUrl.trim(), token: token.trim() })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao salvar configuração.");
      googleState.configured = Boolean(data.configured);
      googleState.webAppUrl = data.webAppUrl || webAppUrl.trim();
      deps.showToast("Configuração Google salva!");
      renderAssistente();
    } catch (err) {
      deps.showToast(err.message || "Erro ao salvar ponte Google.");
    }
  }

  async function testGoogleConnection() {
    googleState.sheetsStatus = "Testando conexão com Apps Script...";
    renderAssistente();
    try {
      const res = await fetch("/api/google/ping", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha na resposta do Apps Script.");
      googleState.sheetsStatus = `Conectado à planilha "${data.spreadsheet}" (${(data.sheets || []).length} abas).`;
      deps.showToast("Conexão Google OK!");
    } catch (err) {
      googleState.sheetsStatus = `Erro: ${err.message}`;
      deps.showToast("Falha ao testar conexão Google.");
    }
    renderAssistente();
  }

  async function fetchGmail() {
    if (!deps.isLocalServerHost()) {
      deps.showToast("Disponível apenas com abrir-painel.bat.");
      return;
    }
    googleState.loadingGmail = true;
    googleState.gmailError = "";
    renderAssistente();
    try {
      const res = await fetch("/api/google/gmail", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Erro ao consultar Gmail.");
      googleState.gmailMessages = Array.isArray(data.messages) ? data.messages : [];
      deps.showToast(`${googleState.gmailMessages.length} e-mails carregados do Gmail.`);
    } catch (err) {
      googleState.gmailError = err.message || "Configure a ponte Google primeiro.";
    } finally {
      googleState.loadingGmail = false;
      renderAssistente();
    }
  }

  async function fetchCalendar() {
    if (!deps.isLocalServerHost()) return;
    googleState.loadingCalendar = true;
    googleState.calendarError = "";
    renderAssistente();
    try {
      const res = await fetch("/api/google/calendar", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Erro ao consultar Agenda Google.");
      googleState.calendarEvents = Array.isArray(data.events) ? data.events : [];
      deps.showToast(`${googleState.calendarEvents.length} eventos carregados do Google Calendar.`);
    } catch (err) {
      googleState.calendarError = err.message || "Configure a ponte Google primeiro.";
    } finally {
      googleState.loadingCalendar = false;
      renderAssistente();
    }
  }

  async function syncGoogleSheets() {
    if (!deps.isLocalServerHost()) {
      deps.showToast("Use o botão Copiar TSV no modo offline ou abra via abrir-painel.bat.");
      return;
    }
    const state = deps.getState();
    const resumo = buildWeeklySummary(state);
    const candidaturas = state.radar?.candidaturas || [];

    googleState.syncingSheets = true;
    googleState.sheetsStatus = "Sincronizando dados com a planilha...";
    renderAssistente();
    try {
      const res = await fetch("/api/google/sync-sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({
          semana: resumo.periodo,
          resumoSemanal: {
            periodo: resumo.periodo,
            tarefasConcluidas: resumo.tarefasConcluidas,
            tarefasPendentes: resumo.tarefasPendentes,
            habitosCheckins: resumo.habitosCheckins,
            candidaturasSemana: resumo.candidaturasSemana,
            gastoMes: resumo.gastoMes,
            orcamentoPct: resumo.orcamentoPct,
            texto: resumo.texto
          },
          candidaturas
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao sincronizar Google Sheets.");
      googleState.sheetsStatus = `Sincronizado! Abas atualizadas: ${(data.updated || []).join(", ")}.`;
      deps.showToast("Google Sheets atualizado!");
    } catch (err) {
      googleState.sheetsStatus = `Erro ao sincronizar: ${err.message}`;
      deps.showToast("Erro na sincronização com Sheets.");
    } finally {
      googleState.syncingSheets = false;
      renderAssistente();
    }
  }

  /* ---------- UI Helpers & Renderização ---------- */
  function renderPreviewBadges(actions) {
    if (!actions.length) {
      return `<span class="kpi-sub">Digite uma frase em português natural (ex.: <em>"gastei 35 no almoço e fiz Duolingo hoje"</em>) para ver o que será preenchido.</span>`;
    }
    return actions
      .map(
        (a) => `
          <div class="assist-preview-chip">
            <span class="pill pill-alta">${escHelper(a.label)}</span>
            <span>${escHelper(a.summary)}</span>
          </div>
        `
      )
      .join("");
  }

  function renderOverviewWidget() {
    const input = document.getElementById("overview-cmd-input");
    const preview = document.getElementById("overview-cmd-preview");
    const undoBtn = document.getElementById("btn-overview-cmd-undo");
    if (!preview || !deps) return;

    const val = input ? input.value : "";
    const actions = parseNaturalInput(val, deps.getState());
    preview.innerHTML = renderPreviewBadges(actions);
    if (undoBtn) {
      undoBtn.disabled = !lastSnapshot;
      undoBtn.title = lastSnapshot ? `Desfazer: ${lastAppliedLabel}` : "Nada recente para desfazer";
    }
  }

  function renderAssistente() {
    if (!deps) return;
    renderOverviewWidget();

    const mainInput = document.getElementById("assist-cmd-input");
    const mainPreview = document.getElementById("assist-cmd-preview");
    const mainUndoBtn = document.getElementById("btn-assist-cmd-undo");
    if (mainPreview) {
      const actions = parseNaturalInput(mainInput ? mainInput.value : "", deps.getState());
      mainPreview.innerHTML = renderPreviewBadges(actions);
    }
    if (mainUndoBtn) {
      mainUndoBtn.disabled = !lastSnapshot;
    }

    const logEl = document.getElementById("assist-cmd-history");
    if (logEl) {
      logEl.innerHTML = commandHistory.length
        ? commandHistory
            .slice(0, 5)
            .map(
              (item) => `
                <div class="item-row">
                  <div class="item-body">
                    <div class="item-title">${escHelper(item.entrada)}</div>
                    <div class="item-meta">
                      <span>${escHelper(item.hora)}</span>
                      <span>${escHelper(item.resumo.join(" · "))}</span>
                    </div>
                  </div>
                </div>
              `
            )
            .join("")
        : `<div class="empty-state">Nenhum comando executado nesta sessão ainda.</div>`;
    }

    document.querySelectorAll("[data-assist-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.assistTab === activeTab);
    });

    const contentEl = document.getElementById("assist-tab-content");
    if (!contentEl) return;

    const state = deps.getState();
    if (activeTab === "briefing") {
      contentEl.innerHTML = renderBriefingHtml(state);
    } else if (activeTab === "noturna") {
      contentEl.innerHTML = renderNoturnaHtml(state);
    } else if (activeTab === "semanal") {
      contentEl.innerHTML = renderSemanalHtml(state);
    } else {
      contentEl.innerHTML = renderGoogleHtml();
    }
  }

  function renderBriefingHtml(state) {
    const b = buildBriefing(state);
    const emailSection = googleState.gmailMessages
      ? googleState.gmailMessages.length
        ? googleState.gmailMessages
            .slice(0, 8)
            .map(
              (m) => `
                <div class="item-row">
                  <div class="item-body">
                    <div class="item-title">
                      ${m.unread ? '<span class="pill pill-alta">Não lido</span> ' : ""}
                      <a href="${escHelper(m.url)}" target="_blank" rel="noopener noreferrer" class="radar-link">${escHelper(m.subject)}</a>
                    </div>
                    <div class="item-meta">
                      <span>${escHelper(m.from)}</span>
                    </div>
                    <div class="kpi-sub">${escHelper(m.snippet)}</div>
                  </div>
                </div>
              `
            )
            .join("")
        : `<div class="empty-state">Nenhum e-mail recente encontrado.</div>`
      : `<div class="empty-state">${escHelper(googleState.gmailError || "Clique em 'Buscar Gmail' para listar seus e-mails das últimas 48h.")}</div>`;

    const gcalSection = googleState.calendarEvents
      ? googleState.calendarEvents.length
        ? googleState.calendarEvents
            .map(
              (ev) => `
                <div class="item-row">
                  <div class="item-body">
                    <div class="item-title">${escHelper(ev.title)}</div>
                    <div class="item-meta">
                      <span>${ev.allDay ? "Dia inteiro" : `${escHelper(String(ev.start).slice(11, 16))}–${escHelper(String(ev.end).slice(11, 16))}`}</span>
                      ${ev.location ? `<span>${escHelper(ev.location)}</span>` : ""}
                    </div>
                  </div>
                </div>
              `
            )
            .join("")
        : `<div class="empty-state">Sem eventos hoje no Google Calendar.</div>`
      : "";

    return `
      <div class="assist-routine-grid">
        <div class="panel">
          <div class="panel-header">
            <h3>🎯 Top 3 Prioridades de Hoje (${fmtDateBRHelper(b.today)})</h3>
            <button type="button" class="btn btn-primary btn-sm" data-assist-action="apply-focus">Aplicar no Foco do Dia</button>
          </div>
          <div class="list-stack">
            ${
              b.top3.length
                ? b.top3
                    .map(
                      (t, i) => `
                        <div class="item-row">
                          <div class="check-box ${t.status === "concluida" ? "checked" : ""}" data-assist-action="toggle-task" data-id="${escHelper(t.id)}">${t.status === "concluida" ? "✓" : i + 1}</div>
                          <div class="item-body">
                            <div class="item-title">${escHelper(t.titulo)}</div>
                            <div class="item-meta">
                              <span class="pill pill-${escHelper(t.prioridade)}">${escHelper(t.prioridade)}</span>
                              <span class="pill pill-neutral">${escHelper(t.categoria)}</span>
                              ${t.prazo ? `<span class="${t.prazo < b.today ? "text-rose" : ""}">Prazo: ${fmtDateBRHelper(t.prazo)}</span>` : ""}
                            </div>
                          </div>
                        </div>
                      `
                    )
                    .join("")
                : `<div class="empty-state">Nenhuma tarefa pendente!</div>`
            }
          </div>
          <div class="kpi-sub" style="margin-top:10px">Total pendente no painel: ${b.totalPendentes}</div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h3>📅 Agenda &amp; Pendências</h3>
            <button type="button" class="btn btn-ghost btn-sm" data-assist-action="fetch-calendar" ${googleState.loadingCalendar ? "disabled" : ""}>
              ${googleState.loadingCalendar ? "Buscando..." : "↻ Google Calendar"}
            </button>
          </div>
          <div class="list-stack">
            ${
              b.agendaHoje.length
                ? b.agendaHoje
                    .map(
                      (a) => `
                        <div class="item-row">
                          <div class="check-box ${a.concluido ? "checked" : ""}" data-assist-action="toggle-agenda" data-id="${escHelper(a.id)}">${a.concluido ? "✓" : ""}</div>
                          <div class="item-body">
                            <div class="item-title">${escHelper(a.horaInicio)} · ${escHelper(a.titulo)}</div>
                            ${a.local ? `<div class="item-meta"><span>${escHelper(a.local)}</span></div>` : ""}
                          </div>
                        </div>
                      `
                    )
                    .join("")
                : `<div class="empty-state">Sem compromissos locais cadastrados para hoje.</div>`
            }
            ${gcalSection}
            ${
              b.pendenciasAgenda.length
                ? `<div class="kpi-sub" style="margin-top:8px"><strong>Pendências de datas anteriores:</strong> ${b.pendenciasAgenda
                    .slice(0, 3)
                    .map((a) => `${escHelper(a.titulo)} (${fmtDateBRHelper(a.data)})`)
                    .join(" · ")}</div>`
                : ""
            }
            ${
              b.proximosMarcos.length
                ? `<div class="kpi-sub"><strong>Próximos dias:</strong> ${b.proximosMarcos
                    .map((a) => `${fmtDateBRHelper(a.data)}: ${escHelper(a.titulo)}`)
                    .join(" · ")}</div>`
                : ""
            }
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h3>🔁 Hábitos do Dia</h3>
            <span class="kpi-sub">${b.habitosHoje.filter((h) => h.feitoHoje).length}/${b.habitosHoje.length} feitos</span>
          </div>
          <div class="habit-pills">
            ${b.habitosHoje
              .map(
                (h) => `
                  <button type="button" class="habit-pill ${h.feitoHoje ? "done" : ""}" data-assist-action="toggle-habit-today" data-id="${escHelper(h.id)}">
                    <span>${escHelper(h.icone)}</span>
                    <span>${escHelper(h.nome)}</span>
                    ${h.streak > 0 ? `<span class="pill pill-neutral">${h.streak}d</span>` : ""}
                  </button>
                `
              )
              .join("")}
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h3>💰 Finanças &amp; Projetos Ativos</h3>
          </div>
          <div class="kpi-sub" style="margin-bottom:10px">
            <strong>Orçamento do mês:</strong> ${fmtMoneyHelper(b.gastoMes)} gastos de ${fmtMoneyHelper(b.orcamento)} (<strong>${b.pctOrcamento}%</strong>) · Livre: ${fmtMoneyHelper(b.saldoLivreOrcamento)}
          </div>
          <div class="progress-bar" style="margin-bottom:12px"><div class="progress-fill amber" style="width:${Math.min(100, b.pctOrcamento)}%"></div></div>
          <div class="list-stack">
            ${b.projetosAtivos
              .map(
                (p) => `
                  <div class="item-row">
                    <div class="item-body">
                      <div class="item-title">${escHelper(p.nome)} (${Number(p.progresso || 0)}%)</div>
                      <div class="kpi-sub">Próximo passo: ${escHelper(p.proximoPasso || "—")}</div>
                    </div>
                  </div>
                `
              )
              .join("")}
          </div>
        </div>
      </div>

      <div class="panel" style="margin-top:14px">
        <div class="panel-header">
          <h3>✉️ E-mails Recentes (Gmail)</h3>
          <div style="display:flex;gap:8px">
            <button type="button" class="btn btn-ghost btn-sm" data-assist-action="open-google-tab">⚙ Configurar Ponte</button>
            <button type="button" class="btn btn-primary btn-sm" data-assist-action="fetch-gmail" ${googleState.loadingGmail ? "disabled" : ""}>
              ${googleState.loadingGmail ? "Carregando..." : "↻ Buscar Gmail"}
            </button>
          </div>
        </div>
        <div class="list-stack">${emailSection}</div>
      </div>
    `;
  }

  function renderNoturnaHtml(state) {
    const r = buildNightReview(state);
    return `
      <div class="panel">
        <div class="panel-header">
          <h3>🌙 Fechamento do Dia (${fmtDateBRHelper(r.today)})</h3>
          <button type="button" class="btn btn-primary" data-assist-action="close-day">Fechar o Dia e Preencher Tudo</button>
        </div>

        <div class="assist-routine-grid">
          <div class="chart-box">
            <div class="chart-title">✅ Concluídas hoje (${r.concluidasHoje.length})</div>
            <div class="list-stack">
              ${
                r.concluidasHoje.length
                  ? r.concluidasHoje.map((t) => `<div class="kpi-sub">• ${escHelper(t.titulo)}</div>`).join("")
                  : `<div class="kpi-sub">Nenhuma tarefa marcada como concluída hoje ainda.</div>`
              }
            </div>
          </div>

          <div class="chart-box">
            <div class="chart-title">⏳ Pendentes / Atrasadas (${r.pendentesHojeOuAtrasadas.length})</div>
            <div class="list-stack">
              ${
                r.pendentesHojeOuAtrasadas.length
                  ? r.pendentesHojeOuAtrasadas
                      .map(
                        (t) => `
                          <div class="item-row">
                            <div class="check-box" data-assist-action="toggle-task" data-id="${escHelper(t.id)}"></div>
                            <div class="item-body">
                              <div class="item-title">${escHelper(t.titulo)}</div>
                              <div class="item-meta"><span>Prazo: ${fmtDateBRHelper(t.prazo)}</span></div>
                            </div>
                          </div>
                        `
                      )
                      .join("")
                  : `<div class="kpi-sub">Tudo em dia!</div>`
              }
            </div>
          </div>
        </div>

        <div style="margin-top:14px">
          <div class="chart-title" style="margin-bottom:8px">🔁 Hábitos de hoje (${r.habitosFeitos.length}/${r.habitosFeitos.length + r.habitosFaltantes.length}) — clique para marcar antes de fechar:</div>
          <div class="habit-pills">
            ${(state.habitos || [])
              .map((h) => {
                const done = Boolean(h.historico && h.historico[r.today]);
                return `
                  <button type="button" class="habit-pill ${done ? "done" : ""}" data-assist-action="toggle-habit-today" data-id="${escHelper(h.id)}">
                    <span>${escHelper(h.icone || "✨")}</span>
                    <span>${escHelper(h.nome)}</span>
                  </button>
                `;
              })
              .join("")}
          </div>
        </div>

        <div class="modal-form" style="margin-top:16px">
          <div class="kpi-sub">
            <strong>Finanças hoje:</strong> ${fmtMoneyHelper(r.gastoHoje)} · <strong>Mês:</strong> ${fmtMoneyHelper(r.gastoMes)} / ${fmtMoneyHelper(r.orcamento)}
          </div>
          <label class="checkbox-inline">
            <input type="checkbox" id="noturna-reprogramar" checked />
            <span>Reprogramar automaticamente ${r.pendentesHojeOuAtrasadas.length} tarefa(s) pendente(s) de hoje/atrasadas para amanhã (${fmtDateBRHelper(r.tomorrow)})</span>
          </label>
          <label class="field-label">Foco sugerido para amanhã (será salvo em perfil.focoDoDia)
            <input type="text" id="noturna-foco-amanha" value="${escHelper(r.focoAmanhaSugerido)}" />
          </label>
          <label class="field-label">Nota pessoal opcional (entra junto com o resumo no Diário)
            <input type="text" id="noturna-nota-extra" placeholder="Ex.: Avancei bem nos testes e separei vagas para amanhã..." />
          </label>
        </div>
      </div>
    `;
  }

  function renderSemanalHtml(state) {
    const s = buildWeeklySummary(state);
    return `
      <div class="panel">
        <div class="panel-header">
          <h3>📊 Revisão Semanal (${escHelper(s.periodo)})</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-ghost btn-sm" data-assist-action="copy-weekly-tsv">Copiar TSV</button>
            <button type="button" class="btn btn-ghost btn-sm" data-assist-action="save-weekly-diary">Salvar no Diário</button>
            <button type="button" class="btn btn-primary btn-sm" data-assist-action="sync-sheets" ${googleState.syncingSheets ? "disabled" : ""}>
              ${googleState.syncingSheets ? "Sincronizando..." : "📗 Sincronizar Google Sheets"}
            </button>
          </div>
        </div>

        ${googleState.sheetsStatus ? `<div class="status-msg" style="margin-bottom:12px">${escHelper(googleState.sheetsStatus)}</div>` : ""}

        <div class="kpi-grid" style="margin-bottom:14px">
          <div class="kpi-card">
            <div class="kpi-label">Tarefas</div>
            <div class="kpi-value">${s.tarefasConcluidas}</div>
            <div class="kpi-sub">${s.tarefasPendentes} pendentes</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Hábitos (7 dias)</div>
            <div class="kpi-value">${s.habitosCheckins}/${s.habitosMetaTotal}</div>
            <div class="kpi-sub">check-ins semanais</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Candidaturas (7 dias)</div>
            <div class="kpi-value">${s.candidaturasSemana}</div>
            <div class="kpi-sub">${s.totalCandidaturas} no rastreador</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Orçamento do Mês</div>
            <div class="kpi-value">${s.orcamentoPct}%</div>
            <div class="kpi-sub">${fmtMoneyHelper(s.gastoMes)} de ${fmtMoneyHelper(s.orcamento)}</div>
          </div>
        </div>

        <div class="assist-routine-grid">
          <div class="chart-box">
            <div class="chart-title">Hábitos vs Meta Semanal</div>
            <div class="list-stack">
              ${s.habitosDetalhe
                .map(
                  (h) => `
                    <div class="item-row">
                      <div class="item-body">
                        <div class="item-title">${escHelper(h.icone)} ${escHelper(h.nome)}</div>
                      </div>
                      <span class="pill ${h.feitos >= h.meta ? "pill-receita" : "pill-neutral"}">${h.feitos}/${h.meta}</span>
                    </div>
                  `
                )
                .join("")}
            </div>
          </div>

          <div class="chart-box">
            <div class="chart-title">Metas &amp; Projetos Ativos</div>
            <div class="list-stack">
              ${s.metas
                .map(
                  (m) => `
                    <div class="item-row">
                      <div class="item-body">
                        <div class="item-title">${escHelper(m.titulo)}</div>
                        <div class="kpi-sub">${escHelper(m.atual)} / ${escHelper(m.alvo)} ${escHelper(m.unidade || "")}</div>
                      </div>
                    </div>
                  `
                )
                .join("")}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderGoogleHtml() {
    return `
      <div class="panel">
        <div class="panel-header">
          <h3>🔗 Ponte Local Google (Gmail, Google Sheets &amp; Calendar)</h3>
          <span class="pill ${googleState.configured ? "ready" : "pill-neutral"}">
            ${googleState.configured ? "Configurado" : "Não configurado"}
          </span>
        </div>

        <p class="kpi-sub" style="margin-bottom:12px">
          Sem precisar de OAuth complexo ou IA externa: o script <code>google-apps-script/Code.gs</code> roda dentro da sua própria conta Google (na planilha <code>rotina_microfocos_e_plano_2027-v3</code>) e o servidor local do painel se comunica com ele via token secreto.
        </p>

        <form id="form-google-bridge" class="modal-form">
          <label class="field-label">URL do App da Web (Google Apps Script)
            <input type="url" id="google-webapp-url" value="${escHelper(googleState.webAppUrl)}" placeholder="https://script.google.com/macros/s/.../exec" required />
          </label>
          <label class="field-label">Token Secreto (SECRET_TOKEN definido em Code.gs)
            <input type="password" id="google-webapp-token" placeholder="${googleState.configured ? "•••••••• (preencha apenas se quiser trocar)" : "Cole o mesmo SECRET_TOKEN de Code.gs"}" autocomplete="off" />
          </label>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="submit" class="btn btn-primary">Salvar Ponte Google</button>
            <button type="button" class="btn btn-ghost" data-assist-action="test-google">Testar Conexão</button>
            <button type="button" class="btn btn-ghost" data-assist-action="fetch-gmail">Testar Gmail</button>
            <button type="button" class="btn btn-ghost" data-assist-action="sync-sheets">Sincronizar Planilha Agora</button>
            <button type="button" class="btn btn-ghost" data-assist-action="copy-codegs">Copiar Código Code.gs</button>
          </div>
        </form>

        ${googleState.sheetsStatus ? `<div class="status-msg" style="margin-top:10px">${escHelper(googleState.sheetsStatus)}</div>` : ""}

        <div class="chart-box" style="margin-top:14px">
          <div class="chart-title">Passo a passo (leva 2 minutos, uma única vez):</div>
          <ol class="assist-steps-list">
            <li>Abra sua planilha <code>rotina_microfocos_e_plano_2027-v3</code> no Google Sheets.</li>
            <li>Clique em <strong>Extensões → Apps Script</strong> e cole o conteúdo do arquivo <code>google-apps-script/Code.gs</code> (ou use o botão <em>Copiar Código Code.gs</em> acima).</li>
            <li>Troque <code>TROQUE-POR-UM-TOKEN-SECRETO-AQUI</code> por uma senha/token forte sua.</li>
            <li>Clique em <strong>Implantar → Nova implantação → App da Web</strong> (Executar como: <em>Eu</em> · Quem pode acessar: <em>Qualquer pessoa</em>), autorize Gmail/Sheets/Calendar e cole a URL + token aqui em cima.</li>
          </ol>
        </div>
      </div>
    `;
  }

  function runQuickCommand(inputEl) {
    if (!inputEl || !deps) return;
    const raw = inputEl.value.trim();
    if (!raw) {
      deps.showToast("Digite uma ação primeiro.");
      return;
    }
    const actions = parseNaturalInput(raw, deps.getState());
    if (!actions.length) {
      deps.showToast("Não reconheci nenhuma ação nessa frase.");
      return;
    }
    applyParsedActions(actions, raw);
    inputEl.value = "";
    renderAssistente();
  }

  function handleRoutineAction(action, id, target) {
    if (!deps) return;
    const state = deps.getState();

    if (action === "apply-focus") {
      const b = buildBriefing(state);
      lastSnapshot = structuredClone(state);
      lastAppliedLabel = "Foco do dia atualizado";
      state.perfil.focoDoDia = b.focoSugerido;
      deps.saveData("Foco do dia atualizado com o Top 3!");
      return;
    }

    if (action === "toggle-task" && id) {
      const t = state.tarefas.find((x) => x.id === id);
      if (t) {
        t.status = t.status === "concluida" ? "pendente" : "concluida";
        deps.saveData(t.status === "concluida" ? "Tarefa concluída!" : "Tarefa reaberta");
      }
      return;
    }

    if (action === "toggle-agenda" && id) {
      const a = state.agenda.find((x) => x.id === id);
      if (a) {
        a.concluido = !a.concluido;
        deps.saveData(a.concluido ? "Compromisso concluído!" : "Compromisso reaberto");
      }
      return;
    }

    if (action === "toggle-habit-today" && id) {
      const h = state.habitos.find((x) => x.id === id);
      if (h) {
        const today = todayIsoHelper(0);
        h.historico = h.historico || {};
        h.historico[today] = !h.historico[today];
        deps.saveData(h.historico[today] ? "Hábito marcado!" : "Hábito desmarcado");
      }
      return;
    }

    if (action === "close-day") {
      const r = buildNightReview(state);
      lastSnapshot = structuredClone(state);
      lastAppliedLabel = "Fechamento noturno";
      const reprogramar = document.getElementById("noturna-reprogramar")?.checked;
      const focoAmanha = (document.getElementById("noturna-foco-amanha")?.value || "").trim();
      const notaExtra = (document.getElementById("noturna-nota-extra")?.value || "").trim();

      let movidas = 0;
      if (reprogramar) {
        for (const t of state.tarefas) {
          if (t.status !== "concluida" && t.prazo && t.prazo <= r.today) {
            t.prazo = r.tomorrow;
            movidas++;
          }
        }
      }

      if (focoAmanha) {
        state.perfil.focoDoDia = focoAmanha;
      }

      const revHab = state.habitos.find((h) => norm(h.nome).includes("revisao"));
      if (revHab) {
        revHab.historico = revHab.historico || {};
        revHab.historico[r.today] = true;
      }

      const textoDiario = [
        `Revisão noturna de ${fmtDateBRHelper(r.today)}:`,
        `${r.concluidasHoje.length} tarefa(s) concluída(s),`,
        `${r.habitosFeitos.length}/${r.habitosFeitos.length + r.habitosFaltantes.length} hábitos feitos,`,
        `${fmtMoneyHelper(r.gastoHoje)} gastos hoje (${fmtMoneyHelper(r.gastoMes)}/${fmtMoneyHelper(r.orcamento)} no mês).`,
        movidas ? `${movidas} pendência(s) movida(s) para ${fmtDateBRHelper(r.tomorrow)}.` : "",
        notaExtra ? `Nota: ${notaExtra}` : ""
      ]
        .filter(Boolean)
        .join(" ");

      state.diario.unshift({
        id: uidHelper("d"),
        data: r.today,
        hora: nowTimeHelper(),
        humor: "tranquilo",
        tipo: "reflexao",
        texto: textoDiario,
        tags: ["revisao", "noturna"]
      });

      deps.saveData("Dia fechado e dados preenchidos automaticamente!");
      return;
    }

    if (action === "save-weekly-diary") {
      const s = buildWeeklySummary(state);
      state.diario.unshift({
        id: uidHelper("d"),
        data: s.today,
        hora: nowTimeHelper(),
        humor: "organizado",
        tipo: "reflexao",
        texto: s.texto,
        tags: ["semanal", "resumo"]
      });
      deps.saveData("Balanço semanal salvo no diário!");
      return;
    }

    if (action === "copy-weekly-tsv") {
      const s = buildWeeklySummary(state);
      const tsv = [
        ["Semana", "Tarefas Concluídas", "Tarefas Pendentes", "Check-ins Hábitos", "Candidaturas Semana", "Gasto Mês", "Orçamento %"].join("\t"),
        [s.periodo, s.tarefasConcluidas, s.tarefasPendentes, s.habitosCheckins, s.candidaturasSemana, s.gastoMes, `${s.orcamentoPct}%`].join("\t")
      ].join("\n");
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(tsv).then(
          () => deps.showToast("TSV semanal copiado para colar no Google Sheets!"),
          () => deps.showToast("Não foi possível acessar a área de transferência.")
        );
      }
      return;
    }

    if (action === "open-google-tab") {
      activeTab = "google";
      renderAssistente();
      return;
    }

    if (action === "test-google") {
      testGoogleConnection();
      return;
    }

    if (action === "fetch-gmail") {
      fetchGmail();
      return;
    }

    if (action === "fetch-calendar") {
      fetchCalendar();
      return;
    }

    if (action === "sync-sheets") {
      syncGoogleSheets();
      return;
    }

    if (action === "copy-codegs") {
      fetch("/google-apps-script/Code.gs", { cache: "no-store" })
        .then((res) => {
          if (!res.ok) throw new Error("Arquivo indisponível");
          return res.text();
        })
        .then((code) => navigator.clipboard.writeText(code))
        .then(
          () => deps.showToast("Código Code.gs copiado! Cole em Extensões → Apps Script."),
          () => deps.showToast("Abra o arquivo google-apps-script/Code.gs na pasta do projeto.")
        );
      return;
    }

    if (target && target.dataset.assistExample) {
      const input = document.getElementById("assist-cmd-input");
      if (input) {
        input.value = target.dataset.assistExample;
        renderAssistente();
        input.focus();
      }
    }
  }

  function bindUiEvents() {
    const ovInput = document.getElementById("overview-cmd-input");
    const ovForm = document.getElementById("form-overview-cmd");
    const ovUndo = document.getElementById("btn-overview-cmd-undo");

    if (ovInput) ovInput.addEventListener("input", renderOverviewWidget);
    if (ovForm) {
      ovForm.addEventListener("submit", (e) => {
        e.preventDefault();
        runQuickCommand(ovInput);
      });
    }
    if (ovUndo) ovUndo.addEventListener("click", undoLast);

    document.querySelectorAll("[data-overview-shortcut]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.overviewShortcut;
        if (mode === "gmail") {
          activeTab = "briefing";
          deps.switchView("assistente");
          fetchGmail();
        } else if (mode === "sheets") {
          activeTab = "semanal";
          deps.switchView("assistente");
          syncGoogleSheets();
        } else {
          activeTab = mode;
          deps.switchView("assistente");
          renderAssistente();
        }
      });
    });

    const mainInput = document.getElementById("assist-cmd-input");
    const mainForm = document.getElementById("form-assist-cmd");
    const mainUndo = document.getElementById("btn-assist-cmd-undo");

    if (mainInput) mainInput.addEventListener("input", renderAssistente);
    if (mainForm) {
      mainForm.addEventListener("submit", (e) => {
        e.preventDefault();
        runQuickCommand(mainInput);
      });
    }
    if (mainUndo) mainUndo.addEventListener("click", undoLast);

    const viewAssistente = document.getElementById("view-assistente");
    if (viewAssistente) {
      viewAssistente.addEventListener("click", (e) => {
        const tabBtn = e.target.closest("[data-assist-tab]");
        if (tabBtn) {
          activeTab = tabBtn.dataset.assistTab;
          renderAssistente();
          return;
        }
        const exBtn = e.target.closest("[data-assist-example]");
        if (exBtn) {
          handleRoutineAction("example", null, exBtn);
          return;
        }
        const actBtn = e.target.closest("[data-assist-action]");
        if (actBtn) {
          handleRoutineAction(actBtn.dataset.assistAction, actBtn.dataset.id, actBtn);
        }
      });

      viewAssistente.addEventListener("submit", (e) => {
        if (e.target && e.target.id === "form-google-bridge") {
          e.preventDefault();
          const url = document.getElementById("google-webapp-url")?.value || "";
          const token = document.getElementById("google-webapp-token")?.value || "";
          saveGoogleConfig(url, token);
        }
      });
    }
  }

  function init(injectedDeps) {
    deps = injectedDeps;
    if (typeof document !== "undefined") {
      bindUiEvents();
      loadGoogleConfig();
    }
  }

  const MeuDiaAssistente = {
    init,
    render: renderAssistente,
    parseNaturalInput,
    applyParsedActions,
    undoLast,
    buildBriefing,
    buildNightReview,
    buildWeeklySummary,
    fetchGmail,
    fetchCalendar,
    syncGoogleSheets,
    runQuickCommand
  };

  global.MeuDiaAssistente = MeuDiaAssistente;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = MeuDiaAssistente;
  }
})(typeof window !== "undefined" ? window : globalThis);
