(() => {
  "use strict";

  const STORAGE_KEY = "meu_dia_dados_v1";
  const THEME_KEY = "meu_dia_theme";

  const DEFAULT_DATA = {
    versao: 1,
    atualizadoEm: new Date().toISOString(),
    perfil: {
      nome: "Usuário",
      focoDoDia: "Definir minhas 3 prioridades de hoje",
      orcamentoMensal: 3500
    },
    tarefas: [],
    habitos: [],
    metas: [],
    agenda: [],
    projetos: [],
    financas: { orcamentoMensal: 3500, transacoes: [] },
    diario: [],
    radar: window.MeuDiaRadar ? structuredClone(window.MeuDiaRadar.DEFAULT_RADAR) : { vagas: [], candidaturas: [] }
  };

  let state = structuredClone(DEFAULT_DATA);
  let serverOnline = false;
  let isSaving = false;
  let lastSyncedStamp = "";
  let currentView = "visao-geral";
  let filterTaskStatus = "todas";
  let filterTaskPrio = "todas";
  let filterProjectArea = "todos";
  let quickType = "auto";

  const VIEW_TITLES = {
    "visao-geral": "Visão Geral",
    assistente: "Assistente Local & Rotinas",
    tarefas: "Tarefas & Ações",
    habitos: "Hábitos & Metas",
    agenda: "Agenda & Lembretes",
    projetos: "Projetos & Estudos",
    radar: "Radar de Vagas & Freelas",
    financas: "Finanças Pessoais",
    diario: "Diário & Ideias"
  };

  /* ---------- Utilities ---------- */
  function todayISO(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function nowTime() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  function currentMonthPrefix() {
    return todayISO().slice(0, 7);
  }

  function uid(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeColor(color) {
    return typeof color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(color.trim())
      ? color.trim()
      : "#6366f1";
  }

  function safeNum(value, fallback = 0) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  function fmtMoney(value) {
    return Number(value || 0).toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL"
    });
  }

  function fmtDateBR(iso) {
    if (!iso) return "";
    const clean = String(iso);
    const parts = clean.split("-");
    if (parts.length !== 3) return esc(clean);
    return esc(`${parts[2]}/${parts[1]}/${parts[0]}`);
  }

  function getLast7Days() {
    const days = [];
    const weekdayNames = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = todayISO(-i);
      days.push({
        iso,
        label: weekdayNames[d.getDay()],
        dayNum: String(d.getDate()).padStart(2, "0")
      });
    }
    return days;
  }

  function habitStreak(habito) {
    let streak = 0;
    const hist = habito.historico || {};
    const startOffset = hist[todayISO(0)] ? 0 : -1;
    for (let i = startOffset; i >= -365; i--) {
      if (hist[todayISO(i)]) streak++;
      else break;
    }
    return streak;
  }

  let toastTimer;
  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2400);
  }

  function normalizeData(raw) {
    const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const rawPerfil = src.perfil && typeof src.perfil === "object" ? src.perfil : {};
    const rawFin = src.financas && typeof src.financas === "object" ? src.financas : {};
    const data = structuredClone(DEFAULT_DATA);
    data.versao = safeNum(src.versao, 1);
    data.atualizadoEm = typeof src.atualizadoEm === "string" ? src.atualizadoEm : new Date().toISOString();
    data.perfil = {
      nome: typeof rawPerfil.nome === "string" ? rawPerfil.nome : DEFAULT_DATA.perfil.nome,
      focoDoDia: typeof rawPerfil.focoDoDia === "string" ? rawPerfil.focoDoDia : DEFAULT_DATA.perfil.focoDoDia,
      orcamentoMensal: Math.max(0, safeNum(rawPerfil.orcamentoMensal, DEFAULT_DATA.perfil.orcamentoMensal))
    };
    data.financas = {
      orcamentoMensal: Math.max(0, safeNum(rawFin.orcamentoMensal, data.perfil.orcamentoMensal)),
      transacoes: Array.isArray(rawFin.transacoes) ? rawFin.transacoes : []
    };
    data.tarefas = Array.isArray(src.tarefas) ? src.tarefas : [];
    data.habitos = Array.isArray(src.habitos) ? src.habitos : [];
    data.metas = Array.isArray(src.metas) ? src.metas : [];
    data.agenda = Array.isArray(src.agenda) ? src.agenda : [];
    data.projetos = Array.isArray(src.projetos) ? src.projetos : [];
    data.diario = Array.isArray(src.diario) ? src.diario : [];
    data.radar = window.MeuDiaRadar
      ? window.MeuDiaRadar.normalizeRadar(src.radar)
      : (src.radar || {});
    return data;
  }

  /* ---------- Sync Layer ---------- */
  function updateSyncIndicator(online, text) {
    const pill = document.getElementById("sync-status");
    const label = pill.querySelector(".sync-text");
    pill.classList.toggle("online", online);
    label.textContent = text;
  }

  function isLocalServerHost() {
    return (
      window.location.protocol.startsWith("http") &&
      (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
    );
  }

  async function loadData(initial = false) {
    const localHost = isLocalServerHost();

    if (localHost) {
      try {
        const res = await fetch("/api/dados", { cache: "no-store" });
        if (res.ok) {
          const json = await res.json();
          serverOnline = true;
          updateSyncIndicator(true, "Sincronizado (tempo real)");
          document.getElementById("offline-banner").classList.add("hidden");
          if (initial || (!isSaving && json.atualizadoEm && json.atualizadoEm !== lastSyncedStamp)) {
            state = normalizeData(json);
            lastSyncedStamp = state.atualizadoEm || "";
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
            renderAll();
          }
          return;
        }
      } catch (_) {
        // Fallback below
      }
    }

    if (initial) {
      serverOnline = false;
      const isRemoteWeb = window.location.protocol.startsWith("http") && !localHost;
      if (isRemoteWeb) {
        updateSyncIndicator(true, "Modo Web (salvo no navegador)");
        document.getElementById("offline-banner").classList.add("hidden");
      } else {
        updateSyncIndicator(false, "Modo navegador (offline)");
        document.getElementById("offline-banner").classList.remove("hidden");
      }

      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        try {
          state = normalizeData(JSON.parse(saved));
        } catch (_) {
          state = structuredClone(DEFAULT_DATA);
        }
      } else if (isRemoteWeb) {
        try {
          const demoRes = await fetch("./dados.exemplo.json", { cache: "no-store" });
          if (demoRes.ok) {
            state = normalizeData(await demoRes.json());
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
          }
        } catch (_) {
          state = structuredClone(DEFAULT_DATA);
        }
      }
      renderAll();
    }
  }

  async function saveData(toastMsg) {
    state.atualizadoEm = new Date().toISOString();
    lastSyncedStamp = state.atualizadoEm;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    renderAll();

    if (serverOnline) {
      isSaving = true;
      try {
        const res = await fetch("/api/dados", {
          method: "POST",
          headers: { "Content-Type": "application/json; charset=utf-8" },
          body: JSON.stringify(state, null, 2)
        });
        if (!res.ok) throw new Error("Falha ao gravar");
        updateSyncIndicator(true, "Sincronizado (tempo real)");
      } catch (_) {
        updateSyncIndicator(false, "Erro ao salvar no disco");
      } finally {
        isSaving = false;
      }
    }
    if (toastMsg) showToast(toastMsg);
  }

  /* ---------- Rendering ---------- */
  function renderHeader() {
    const hoje = new Date();
    const formatted = hoje.toLocaleDateString("pt-BR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    });
    const hora = hoje.getHours();
    const saudacao = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
    const nome = state.perfil.nome || "Usuário";
    document.getElementById("page-title").textContent =
      currentView === "visao-geral" ? `${saudacao}, ${nome}` : VIEW_TITLES[currentView];
    document.getElementById("page-date").textContent = formatted;
  }

  function renderBadges() {
    const pend = state.tarefas.filter(t => t.status !== "concluida").length;
    document.getElementById("badge-tarefas").textContent = pend;

    const today = todayISO();
    const agendaHoje = state.agenda.filter(a => a.data === today && !a.concluido).length;
    document.getElementById("badge-agenda").textContent = agendaHoje;
  }

  function renderOverview() {
    const today = todayISO();
    const month = currentMonthPrefix();

    document.getElementById("focus-text").textContent =
      state.perfil.focoDoDia || "Clique em 'Editar foco' para definir sua prioridade principal de hoje.";

    // KPI Tarefas
    const totalT = state.tarefas.length;
    const doneT = state.tarefas.filter(t => t.status === "concluida").length;
    const pendHoje = state.tarefas.filter(t => t.status !== "concluida" && (!t.prazo || t.prazo <= today)).length;
    const pctT = totalT ? Math.round((doneT / totalT) * 100) : 0;
    document.getElementById("kpi-tarefas").textContent = `${doneT}/${totalT}`;
    document.getElementById("kpi-tarefas-sub").textContent = `${pendHoje} para hoje/atrasadas`;
    document.getElementById("kpi-tarefas-bar").style.width = `${pctT}%`;

    // KPI Hábitos
    const totalH = state.habitos.length;
    const doneH = state.habitos.filter(h => h.historico && h.historico[today]).length;
    const pctH = totalH ? Math.round((doneH / totalH) * 100) : 0;
    document.getElementById("kpi-habitos").textContent = `${doneH}/${totalH}`;
    document.getElementById("kpi-habitos-sub").textContent = `${pctH}% concluídos hoje`;
    document.getElementById("kpi-habitos-bar").style.width = `${pctH}%`;

    // KPI Agenda
    const agHoje = state.agenda
      .filter(a => a.data === today)
      .sort((a, b) => (a.horaInicio || "").localeCompare(b.horaInicio || ""));
    const prox = agHoje.find(a => !a.concluido);
    document.getElementById("kpi-agenda").textContent = `${agHoje.length} item${agHoje.length === 1 ? "" : "s"}`;
    document.getElementById("kpi-agenda-sub").textContent = prox
      ? `Próximo: ${prox.horaInicio} — ${prox.titulo}`
      : "Agenda livre hoje";

    // KPI Finanças
    const transMes = state.financas.transacoes.filter(f => (f.data || "").startsWith(month));
    const receitas = transMes.filter(f => f.tipo === "receita").reduce((s, f) => s + Number(f.valor || 0), 0);
    const despesas = transMes.filter(f => f.tipo === "despesa").reduce((s, f) => s + Number(f.valor || 0), 0);
    const saldo = receitas - despesas;
    const orc = Number(state.financas.orcamentoMensal || state.perfil.orcamentoMensal || 0);
    const pctOrc = orc > 0 ? Math.min(100, Math.round((despesas / orc) * 100)) : 0;
    document.getElementById("kpi-saldo").textContent = fmtMoney(saldo);
    document.getElementById("kpi-saldo-sub").textContent = `${pctOrc}% do orçamento (${fmtMoney(despesas)})`;
    document.getElementById("kpi-orcamento-bar").style.width = `${pctOrc}%`;

    // Overview Tarefas (top 5 pending)
    const prioOrder = { alta: 0, media: 1, baixa: 2 };
    const topTasks = state.tarefas
      .filter(t => t.status !== "concluida")
      .sort((a, b) => (prioOrder[a.prioridade] ?? 1) - (prioOrder[b.prioridade] ?? 1))
      .slice(0, 5);
    const ovT = document.getElementById("overview-tarefas");
    ovT.innerHTML = topTasks.length
      ? topTasks.map(renderTaskRow).join("")
      : `<div class="empty-state">Nenhuma tarefa pendente! Tudo sob controle.</div>`;

    // Overview Agenda
    const ovA = document.getElementById("overview-agenda");
    ovA.innerHTML = agHoje.length
      ? agHoje.map(renderAgendaRow).join("")
      : `<div class="empty-state">Nenhum compromisso agendado para hoje.</div>`;

    // Overview Hábitos
    const ovH = document.getElementById("overview-habitos");
    ovH.innerHTML = state.habitos.length
      ? state.habitos.map(h => {
          const checked = !!(h.historico && h.historico[today]);
          const streak = habitStreak(h);
          return `
            <button class="habit-pill ${checked ? "checked" : ""}" data-action="toggle-habit" data-id="${esc(h.id)}" data-day="${today}">
              <span><strong>${esc(h.icone || "✨")} ${esc(h.nome)}</strong> <span class="pill pill-neutral">${esc(h.horario || "")}</span></span>
              <span>${checked ? "✓ Feito" : "Marcar"} · 🔥 ${streak}d</span>
            </button>
          `;
        }).join("")
      : `<div class="empty-state">Crie seus hábitos diários na aba Hábitos &amp; Metas.</div>`;

    renderCharts(transMes);
  }

  function renderCharts(transMes) {
    // Chart 1: 7-day habit completion bars (SVG)
    const days = getLast7Days();
    const totalHab = Math.max(1, state.habitos.length);
    const barW = 24;
    const gap = 12;
    const w = days.length * (barW + gap) + 12;
    const h = 110;
    const bars = days.map((d, idx) => {
      const done = state.habitos.filter(hb => hb.historico && hb.historico[d.iso]).length;
      const ratio = state.habitos.length ? done / totalHab : 0;
      const bh = Math.max(4, Math.round(ratio * 70));
      const x = 10 + idx * (barW + gap);
      const y = 80 - bh;
      return `
        <rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="5" fill="${ratio >= 0.7 ? "#10b981" : "#6366f1"}" opacity="${ratio === 0 ? 0.25 : 0.92}" />
        <text x="${x + barW / 2}" y="98" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.65">${d.label}</text>
      `;
    }).join("");
    document.getElementById("chart-habitos-7d").innerHTML =
      `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Hábitos últimos 7 dias">${bars}</svg>`;

    // Chart 2: Expenses by category horizontal bars (SVG)
    const byCat = {};
    transMes.filter(f => f.tipo === "despesa").forEach(f => {
      const c = f.categoria || "Outros";
      byCat[c] = (byCat[c] || 0) + Number(f.valor || 0);
    });
    const entries = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const container = document.getElementById("chart-financas-cat");
    if (!entries.length) {
      container.innerHTML = `<div class="kpi-sub" style="padding:18px 0;text-align:center">Sem despesas neste mês</div>`;
      return;
    }
    const maxVal = entries[0][1] || 1;
    const colors = ["#6366f1", "#f59e0b", "#f43f5e", "#10b981"];
    const rows = entries.map(([cat, val], i) => {
      const y = 8 + i * 26;
      const bw = Math.max(8, Math.round((val / maxVal) * 145));
      return `
        <text x="0" y="${y + 11}" font-size="10.5" fill="currentColor" opacity="0.85">${esc(cat.slice(0, 12))}</text>
        <rect x="82" y="${y + 2}" width="${bw}" height="12" rx="4" fill="${colors[i % colors.length]}" />
        <text x="234" y="${y + 11}" font-size="10" fill="currentColor" opacity="0.7" text-anchor="end">${fmtMoney(val)}</text>
      `;
    }).join("");
    container.innerHTML = `<svg viewBox="0 0 240 ${entries.length * 26 + 10}" role="img" aria-label="Despesas por categoria">${rows}</svg>`;
  }

  function renderTaskRow(t) {
    const done = t.status === "concluida";
    return `
      <div class="item-row ${done ? "done" : ""}">
        <button class="check-btn ${done ? "checked" : ""}" data-action="toggle-task" data-id="${esc(t.id)}" title="Marcar como concluída">
          ${done ? "✓" : ""}
        </button>
        <div class="item-body">
          <div class="item-title">${esc(t.titulo)}</div>
          <div class="item-meta">
            <span class="pill pill-${esc(t.prioridade || "media")}">${esc((t.prioridade || "média").toUpperCase())}</span>
            <span class="pill pill-neutral">${esc(t.categoria || "Geral")}</span>
            ${t.status === "em_andamento" ? `<span class="pill pill-accent">Em andamento</span>` : ""}
            ${t.prazo ? `<span>Prazo: ${fmtDateBR(t.prazo)}</span>` : ""}
          </div>
        </div>
        <button class="del-btn" data-action="delete-task" data-id="${esc(t.id)}" title="Remover tarefa">✕</button>
      </div>
    `;
  }

  function renderTarefas() {
    const prioOrder = { alta: 0, media: 1, baixa: 2 };
    const list = state.tarefas
      .filter(t => filterTaskStatus === "todas" || t.status === filterTaskStatus)
      .filter(t => filterTaskPrio === "todas" || t.prioridade === filterTaskPrio)
      .sort((a, b) => {
        if ((a.status === "concluida") !== (b.status === "concluida")) {
          return a.status === "concluida" ? 1 : -1;
        }
        return (prioOrder[a.prioridade] ?? 1) - (prioOrder[b.prioridade] ?? 1);
      });

    document.getElementById("lista-tarefas").innerHTML = list.length
      ? list.map(renderTaskRow).join("")
      : `<div class="empty-state">Nenhuma tarefa encontrada para esse filtro.</div>`;
  }

  function renderHabitosEMetas() {
    const days = getLast7Days();
    const tbl = document.getElementById("tabela-habitos");
    if (!state.habitos.length) {
      tbl.innerHTML = `<tbody><tr><td class="empty-state">Nenhum hábito cadastrado ainda.</td></tr></tbody>`;
    } else {
      const thead = `<thead><tr>
        <th>Hábito</th>
        ${days.map(d => `<th>${d.label}<br><small>${d.dayNum}</small></th>`).join("")}
        <th>Sequência</th>
        <th></th>
      </tr></thead>`;
      const tbody = `<tbody>${state.habitos.map(h => {
        const streak = habitStreak(h);
        return `<tr>
          <td><strong>${esc(h.icone || "✨")} ${esc(h.nome)}</strong><div class="kpi-sub">${esc(h.horario || "")} · Meta ${safeNum(h.metaSemanal, 7)}x/sem</div></td>
          ${days.map(d => {
            const done = !!(h.historico && h.historico[d.iso]);
            return `<td><button class="habit-cell-btn ${done ? "done" : ""}" data-action="toggle-habit" data-id="${esc(h.id)}" data-day="${d.iso}">✓</button></td>`;
          }).join("")}
          <td><strong>🔥 ${streak}d</strong></td>
          <td><button class="del-btn" data-action="delete-habit" data-id="${esc(h.id)}" title="Remover hábito">✕</button></td>
        </tr>`;
      }).join("")}</tbody>`;
      tbl.innerHTML = thead + tbody;
    }

    const metasEl = document.getElementById("lista-metas");
    metasEl.innerHTML = state.metas.length
      ? state.metas.map(m => {
          const atual = Math.max(0, safeNum(m.atual, 0));
          const alvo = Math.max(0, safeNum(m.alvo, 0));
          const pct = alvo > 0 ? Math.min(100, Math.round((atual / alvo) * 100)) : 0;
          return `
            <div class="goal-card">
              <div class="project-top">
                <div>
                  <span class="pill pill-accent">${esc((m.horizonte || "mensal").toUpperCase())}</span>
                  <div class="item-title" style="margin-top:6px">${esc(m.titulo)}</div>
                </div>
                <button class="del-btn" data-action="delete-meta" data-id="${esc(m.id)}">✕</button>
              </div>
              <div class="kpi-sub">${atual} / ${alvo} ${esc(m.unidade || "")} (${pct}%)</div>
              <div class="slider-row">
                <input type="range" min="0" max="${alvo}" value="${atual}" data-action="slide-meta" data-id="${esc(m.id)}" />
              </div>
            </div>
          `;
        }).join("")
      : `<div class="empty-state">Nenhuma meta cadastrada ainda.</div>`;
  }

  function renderAgendaRow(a) {
    return `
      <div class="item-row ${a.concluido ? "done" : ""}">
        <button class="check-btn ${a.concluido ? "checked" : ""}" data-action="toggle-agenda" data-id="${esc(a.id)}">
          ${a.concluido ? "✓" : ""}
        </button>
        <div class="item-body">
          <div class="item-title">${esc(a.titulo)}</div>
          <div class="item-meta">
            <span class="pill pill-${esc(a.tipo || "compromisso")}">${esc(a.tipo || "compromisso")}</span>
            <span>${fmtDateBR(a.data)} · ${esc(a.horaInicio)}${a.horaFim ? `–${esc(a.horaFim)}` : ""}</span>
            ${a.local ? `<span>📍 ${esc(a.local)}</span>` : ""}
          </div>
        </div>
        <button class="del-btn" data-action="delete-agenda" data-id="${esc(a.id)}" title="Remover">✕</button>
      </div>
    `;
  }

  function renderAgenda() {
    const sorted = [...state.agenda].sort((a, b) =>
      `${a.data} ${a.horaInicio}`.localeCompare(`${b.data} ${b.horaInicio}`)
    );
    document.getElementById("lista-agenda").innerHTML = sorted.length
      ? sorted.map(renderAgendaRow).join("")
      : `<div class="empty-state">Sua agenda está vazia. Adicione um compromisso ou lembrete acima.</div>`;
  }

  function renderProjetos() {
    const list = state.projetos.filter(p => filterProjectArea === "todos" || p.area === filterProjectArea);
    document.getElementById("lista-projetos").innerHTML = list.length
      ? list.map(p => {
          const prog = Math.min(100, Math.max(0, safeNum(p.progresso, 0)));
          return `
          <div class="project-card">
            <div class="project-top">
              <div>
                <div class="item-title"><span class="project-dot" style="background:${safeColor(p.cor)}"></span>${esc(p.nome)}</div>
                <div class="item-meta">
                  <span class="pill pill-neutral">${esc(p.area || "pessoal")}</span>
                  <span class="pill pill-accent">${esc(p.status || "ativo")}</span>
                  ${p.prazo ? `<span>Prazo: ${fmtDateBR(p.prazo)}</span>` : ""}
                </div>
              </div>
              <button class="del-btn" data-action="delete-project" data-id="${esc(p.id)}">✕</button>
            </div>
            <div class="kpi-sub"><strong>Próximo passo:</strong> ${esc(p.proximoPasso || "Definir próximo passo")}</div>
            <div class="slider-row">
              <input type="range" min="0" max="100" value="${prog}" data-action="slide-project" data-id="${esc(p.id)}" />
              <strong>${prog}%</strong>
            </div>
          </div>
        `;
        }).join("")
      : `<div class="empty-state">Nenhum projeto nessa categoria ainda.</div>`;
  }

  function renderFinancas() {
    const month = currentMonthPrefix();
    const transMes = state.financas.transacoes.filter(f => (f.data || "").startsWith(month));
    const receitas = transMes.filter(f => f.tipo === "receita").reduce((s, f) => s + Number(f.valor || 0), 0);
    const despesas = transMes.filter(f => f.tipo === "despesa").reduce((s, f) => s + Number(f.valor || 0), 0);
    const saldo = receitas - despesas;
    const orc = Number(state.financas.orcamentoMensal || state.perfil.orcamentoMensal || 0);
    const pct = orc > 0 ? Math.round((despesas / orc) * 100) : 0;

    document.getElementById("fin-receitas").textContent = fmtMoney(receitas);
    document.getElementById("fin-despesas").textContent = fmtMoney(despesas);
    document.getElementById("fin-saldo").textContent = fmtMoney(saldo);
    document.getElementById("fin-orcamento").textContent = fmtMoney(orc);
    document.getElementById("fin-orcamento-pct").textContent = `${pct}% utilizado neste mês`;

    const sorted = [...state.financas.transacoes].sort((a, b) => (b.data || "").localeCompare(a.data || ""));
    document.getElementById("lista-financas").innerHTML = sorted.length
      ? sorted.map(f => `
          <div class="item-row">
            <div class="item-body">
              <div class="item-title">${esc(f.descricao)}</div>
              <div class="item-meta">
                <span class="pill pill-${esc(f.tipo)}">${f.tipo === "receita" ? "Receita" : "Despesa"}</span>
                <span class="pill pill-neutral">${esc(f.categoria || "Outros")}</span>
                <span>${fmtDateBR(f.data)}</span>
              </div>
            </div>
            <div class="amount ${f.tipo === "receita" ? "text-emerald" : "text-rose"}">
              ${f.tipo === "receita" ? "+" : "-"} ${fmtMoney(f.valor)}
            </div>
            <button class="del-btn" data-action="delete-fin" data-id="${esc(f.id)}">✕</button>
          </div>
        `).join("")
      : `<div class="empty-state">Nenhuma movimentação registrada ainda.</div>`;
  }

  function renderDiario() {
    const query = (document.getElementById("search-diario").value || "").trim().toLowerCase();
    const list = [...state.diario]
      .filter(d => !query || (d.texto || "").toLowerCase().includes(query) || (d.tags || []).join(" ").toLowerCase().includes(query))
      .sort((a, b) => `${b.data} ${b.hora}`.localeCompare(`${a.data} ${a.hora}`));

    document.getElementById("lista-diario").innerHTML = list.length
      ? list.map(d => `
          <div class="journal-card">
            <div class="journal-card-head">
              <div class="item-meta" style="margin:0">
                <span class="pill pill-${esc(d.tipo || "acao")}">${esc(d.tipo || "ação")}</span>
                <span class="pill pill-neutral">${esc(d.humor || "focado")}</span>
                <span>${fmtDateBR(d.data)} às ${esc(d.hora || "")}</span>
                ${(d.tags || []).map(tg => `<span class="pill pill-neutral">#${esc(tg)}</span>`).join("")}
              </div>
              <button class="del-btn" data-action="delete-diario" data-id="${esc(d.id)}">✕</button>
            </div>
            <div class="journal-text">${esc(d.texto)}</div>
          </div>
        `).join("")
      : `<div class="empty-state">Nenhum registro encontrado no diário.</div>`;
  }

  function renderAll() {
    renderHeader();
    renderBadges();
    renderOverview();
    renderTarefas();
    renderHabitosEMetas();
    renderAgenda();
    renderProjetos();
    renderFinancas();
    renderDiario();
    if (window.MeuDiaRadar) window.MeuDiaRadar.render();
    if (window.MeuDiaAssistente) window.MeuDiaAssistente.render();
  }

  /* ---------- Navigation & Events ---------- */
  function switchView(view) {
    currentView = view;
    document.querySelectorAll(".nav-item").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.view === view);
    });
    document.querySelectorAll(".view").forEach(sec => {
      sec.classList.toggle("active", sec.id === `view-${view}`);
    });
    document.getElementById("sidebar").classList.remove("open");
    renderHeader();
  }

  function bindEvents() {
    // Sidebar navigation
    document.querySelectorAll(".nav-item").forEach(btn => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    // Quick "Ver todas" buttons
    document.querySelectorAll("[data-goto]").forEach(btn => {
      btn.addEventListener("click", () => switchView(btn.dataset.goto));
    });

    // Mobile menu
    document.getElementById("btn-mobile-menu").addEventListener("click", () => {
      document.getElementById("sidebar").classList.toggle("open");
    });

    // Theme toggle
    const savedTheme = localStorage.getItem(THEME_KEY) || "dark";
    document.documentElement.setAttribute("data-theme", savedTheme);
    document.getElementById("btn-theme").addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem(THEME_KEY, next);
    });

    // Banner dismiss
    document.getElementById("btn-dismiss-banner").addEventListener("click", () => {
      document.getElementById("offline-banner").classList.add("hidden");
    });

    // Default dates in forms
    ["t-prazo", "a-data", "f-data"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = todayISO();
    });

    // Add Task
    document.getElementById("form-tarefa").addEventListener("submit", e => {
      e.preventDefault();
      const titulo = document.getElementById("t-titulo").value.trim();
      if (!titulo) return;
      state.tarefas.unshift({
        id: uid("t"),
        titulo,
        prioridade: document.getElementById("t-prioridade").value,
        categoria: document.getElementById("t-categoria").value,
        status: "pendente",
        prazo: document.getElementById("t-prazo").value || todayISO(),
        projetoId: "",
        criadaEm: todayISO()
      });
      e.target.reset();
      document.getElementById("t-prazo").value = todayISO();
      saveData("Tarefa adicionada!");
    });

    // Task filters
    document.getElementById("filter-tarefas-status").addEventListener("click", e => {
      const btn = e.target.closest(".chip");
      if (!btn) return;
      filterTaskStatus = btn.dataset.val;
      e.currentTarget.querySelectorAll(".chip").forEach(c => c.classList.toggle("active", c === btn));
      renderTarefas();
    });
    document.getElementById("filter-tarefas-prio").addEventListener("change", e => {
      filterTaskPrio = e.target.value;
      renderTarefas();
    });

    // Add Habit
    document.getElementById("form-habito").addEventListener("submit", e => {
      e.preventDefault();
      const nome = document.getElementById("h-nome").value.trim();
      if (!nome) return;
      state.habitos.push({
        id: uid("h"),
        nome,
        icone: document.getElementById("h-icone").value.trim() || "✨",
        horario: document.getElementById("h-horario").value.trim() || "Dia todo",
        metaSemanal: Number(document.getElementById("h-meta").value) || 5,
        historico: {}
      });
      e.target.reset();
      document.getElementById("h-icone").value = "✨";
      document.getElementById("h-meta").value = "5";
      saveData("Hábito criado!");
    });

    // Add Goal
    document.getElementById("form-meta").addEventListener("submit", e => {
      e.preventDefault();
      const titulo = document.getElementById("m-titulo").value.trim();
      if (!titulo) return;
      state.metas.unshift({
        id: uid("m"),
        titulo,
        horizonte: document.getElementById("m-horizonte").value,
        area: "Pessoal",
        atual: 0,
        alvo: Number(document.getElementById("m-alvo").value) || 100,
        unidade: document.getElementById("m-unidade").value.trim() || "%"
      });
      e.target.reset();
      document.getElementById("m-alvo").value = "100";
      document.getElementById("m-unidade").value = "%";
      saveData("Meta adicionada!");
    });

    // Add Agenda
    document.getElementById("form-agenda").addEventListener("submit", e => {
      e.preventDefault();
      const titulo = document.getElementById("a-titulo").value.trim();
      if (!titulo) return;
      state.agenda.push({
        id: uid("a"),
        titulo,
        data: document.getElementById("a-data").value || todayISO(),
        horaInicio: document.getElementById("a-inicio").value || "09:00",
        horaFim: document.getElementById("a-fim").value || "",
        tipo: document.getElementById("a-tipo").value,
        local: "",
        concluido: false
      });
      e.target.reset();
      document.getElementById("a-data").value = todayISO();
      document.getElementById("a-inicio").value = "09:00";
      saveData("Item adicionado à agenda!");
    });

    // Add Project
    document.getElementById("form-projeto").addEventListener("submit", e => {
      e.preventDefault();
      const nome = document.getElementById("p-nome").value.trim();
      if (!nome) return;
      const palette = ["#6366f1", "#10b981", "#f59e0b", "#ec4899", "#06b6d4"];
      state.projetos.unshift({
        id: uid("p"),
        nome,
        area: document.getElementById("p-area").value,
        status: "ativo",
        progresso: 0,
        proximoPasso: document.getElementById("p-proximo").value.trim() || "Definir primeira entrega",
        prazo: document.getElementById("p-prazo").value || "",
        cor: palette[state.projetos.length % palette.length]
      });
      e.target.reset();
      saveData("Projeto criado!");
    });

    document.getElementById("filter-projetos-area").addEventListener("click", e => {
      const btn = e.target.closest(".chip");
      if (!btn) return;
      filterProjectArea = btn.dataset.val;
      e.currentTarget.querySelectorAll(".chip").forEach(c => c.classList.toggle("active", c === btn));
      renderProjetos();
    });

    // Add Finance
    document.getElementById("form-financa").addEventListener("submit", e => {
      e.preventDefault();
      const descricao = document.getElementById("f-desc").value.trim();
      const valor = parseFloat(document.getElementById("f-valor").value);
      if (!descricao || isNaN(valor) || valor <= 0) return;
      state.financas.transacoes.unshift({
        id: uid("f"),
        descricao,
        valor,
        tipo: document.getElementById("f-tipo").value,
        categoria: document.getElementById("f-cat").value,
        data: document.getElementById("f-data").value || todayISO()
      });
      e.target.reset();
      document.getElementById("f-data").value = todayISO();
      saveData("Lançamento registrado!");
    });

    // Add Journal
    document.getElementById("form-diario").addEventListener("submit", e => {
      e.preventDefault();
      const texto = document.getElementById("d-texto").value.trim();
      if (!texto) return;
      const tags = document.getElementById("d-tags").value
        .split(",")
        .map(s => s.trim())
        .filter(Boolean);
      state.diario.unshift({
        id: uid("d"),
        data: todayISO(),
        hora: nowTime(),
        humor: document.getElementById("d-humor").value,
        tipo: document.getElementById("d-tipo").value,
        texto,
        tags
      });
      e.target.reset();
      saveData("Registro salvo no diário!");
    });
    document.getElementById("search-diario").addEventListener("input", renderDiario);

    // Delegated clicks for lists/tables
    document.getElementById("views-container").addEventListener("click", e => {
      const target = e.target.closest("[data-action]");
      if (!target) return;
      const { action, id, day } = target.dataset;

      if (action === "toggle-task") {
        const t = state.tarefas.find(x => x.id === id);
        if (t) {
          t.status = t.status === "concluida" ? "pendente" : "concluida";
          saveData(t.status === "concluida" ? "Tarefa concluída!" : "Tarefa reaberta");
        }
      } else if (action === "delete-task") {
        state.tarefas = state.tarefas.filter(x => x.id !== id);
        saveData("Tarefa removida");
      } else if (action === "toggle-habit") {
        const h = state.habitos.find(x => x.id === id);
        if (h) {
          h.historico = h.historico || {};
          h.historico[day] = !h.historico[day];
          saveData(h.historico[day] ? "Hábito marcado!" : "Hábito desmarcado");
        }
      } else if (action === "delete-habit") {
        state.habitos = state.habitos.filter(x => x.id !== id);
        saveData("Hábito removido");
      } else if (action === "delete-meta") {
        state.metas = state.metas.filter(x => x.id !== id);
        saveData("Meta removida");
      } else if (action === "toggle-agenda") {
        const a = state.agenda.find(x => x.id === id);
        if (a) {
          a.concluido = !a.concluido;
          saveData(a.concluido ? "Compromisso concluído!" : "Compromisso reaberto");
        }
      } else if (action === "delete-agenda") {
        state.agenda = state.agenda.filter(x => x.id !== id);
        saveData("Item removido da agenda");
      } else if (action === "delete-project") {
        state.projetos = state.projetos.filter(x => x.id !== id);
        saveData("Projeto removido");
      } else if (action === "delete-fin") {
        state.financas.transacoes = state.financas.transacoes.filter(x => x.id !== id);
        saveData("Lançamento removido");
      } else if (action === "delete-diario") {
        state.diario = state.diario.filter(x => x.id !== id);
        saveData("Registro removido");
      }
    });

    // Delegated range sliders
    document.getElementById("views-container").addEventListener("change", e => {
      const target = e.target.closest("[data-action]");
      if (!target) return;
      const { action, id } = target.dataset;
      if (action === "slide-meta") {
        const m = state.metas.find(x => x.id === id);
        if (m) {
          m.atual = Number(target.value);
          saveData("Progresso da meta atualizado!");
        }
      } else if (action === "slide-project") {
        const p = state.projetos.find(x => x.id === id);
        if (p) {
          p.progresso = Number(target.value);
          if (p.progresso === 100) p.status = "concluido";
          saveData("Progresso do projeto atualizado!");
        }
      }
    });

    // Quick Capture Modal
    const modalQuick = document.getElementById("modal-quick");
    const renderQuickPreview = () => {
      const box = document.getElementById("q-auto-preview");
      if (!box) return;
      if (quickType !== "auto" || !window.MeuDiaAssistente) {
        box.classList.add("hidden");
        box.innerHTML = "";
        return;
      }
      box.classList.remove("hidden");
      const val = document.getElementById("q-texto").value;
      const actions = window.MeuDiaAssistente.parseNaturalInput(val, state);
      box.innerHTML = actions.length
        ? actions.map(a => `<div class="assist-preview-chip"><span class="pill pill-alta">${esc(a.label)}</span><span>${esc(a.summary)}</span></div>`).join("")
        : `<span class="kpi-sub">Modo automático: reconhece gastos, receitas, tarefas, conclusão de tarefas, hábitos, agenda e diário.</span>`;
    };
    const openQuick = () => {
      modalQuick.classList.remove("hidden");
      renderQuickPreview();
      document.getElementById("q-texto").focus();
    };
    const closeQuick = () => modalQuick.classList.add("hidden");

    if (window.meuDiaDesktop && typeof window.meuDiaDesktop.onOpenQuickCapture === "function") {
      window.meuDiaDesktop.onOpenQuickCapture(() => openQuick());
    }

    document.getElementById("btn-open-quick").addEventListener("click", openQuick);
    document.getElementById("btn-close-quick").addEventListener("click", closeQuick);
    document.getElementById("btn-cancel-quick").addEventListener("click", closeQuick);
    document.getElementById("q-texto").addEventListener("input", renderQuickPreview);

    document.getElementById("quick-type-tabs").addEventListener("click", e => {
      const btn = e.target.closest(".chip");
      if (!btn) return;
      quickType = btn.dataset.qtype;
      e.currentTarget.querySelectorAll(".chip").forEach(c => c.classList.toggle("active", c === btn));
      document.getElementById("q-extra-valor").classList.toggle("hidden", quickType !== "despesa");
      document.getElementById("q-extra-hora").classList.toggle("hidden", quickType !== "agenda");
      renderQuickPreview();
    });

    document.getElementById("form-quick").addEventListener("submit", e => {
      e.preventDefault();
      const texto = document.getElementById("q-texto").value.trim();
      if (!texto) return;

      if (quickType === "auto" && window.MeuDiaAssistente) {
        const actions = window.MeuDiaAssistente.parseNaturalInput(texto, state);
        if (!actions.length) {
          showToast("Não reconheci ações nessa frase.");
          return;
        }
        window.MeuDiaAssistente.applyParsedActions(actions, texto);
        e.target.reset();
        renderQuickPreview();
        closeQuick();
        return;
      }

      if (quickType === "tarefa") {
        state.tarefas.unshift({
          id: uid("t"),
          titulo: texto,
          prioridade: "media",
          categoria: "Pessoal",
          status: "pendente",
          prazo: todayISO(),
          projetoId: "",
          criadaEm: todayISO()
        });
      } else if (quickType === "despesa") {
        const val = parseFloat(document.getElementById("q-valor").value) || 0;
        state.financas.transacoes.unshift({
          id: uid("f"),
          descricao: texto,
          valor: val,
          tipo: "despesa",
          categoria: "Outros",
          data: todayISO()
        });
      } else if (quickType === "agenda") {
        state.agenda.push({
          id: uid("a"),
          titulo: texto,
          data: todayISO(),
          horaInicio: document.getElementById("q-hora").value || "14:00",
          horaFim: "",
          tipo: "compromisso",
          local: "",
          concluido: false
        });
      } else {
        state.diario.unshift({
          id: uid("d"),
          data: todayISO(),
          hora: nowTime(),
          humor: "focado",
          tipo: "ideia",
          texto,
          tags: ["rapido"]
        });
      }
      e.target.reset();
      closeQuick();
      saveData("Capturado com sucesso!");
    });

    // Settings & Focus Modal
    const modalSet = document.getElementById("modal-settings");
    const openSettings = () => {
      document.getElementById("set-nome").value = state.perfil.nome || "";
      document.getElementById("set-orcamento").value = state.financas.orcamentoMensal ?? state.perfil.orcamentoMensal ?? 3500;
      document.getElementById("set-foco").value = state.perfil.focoDoDia || "";
      modalSet.classList.remove("hidden");
    };
    const closeSettings = () => modalSet.classList.add("hidden");

    document.getElementById("btn-settings").addEventListener("click", openSettings);
    document.getElementById("btn-edit-focus").addEventListener("click", openSettings);
    document.getElementById("btn-close-settings").addEventListener("click", closeSettings);
    document.getElementById("btn-cancel-settings").addEventListener("click", closeSettings);

    document.getElementById("form-settings").addEventListener("submit", e => {
      e.preventDefault();
      state.perfil.nome = document.getElementById("set-nome").value.trim() || "Usuário";
      const orc = Number(document.getElementById("set-orcamento").value) || 0;
      state.perfil.orcamentoMensal = orc;
      state.financas.orcamentoMensal = orc;
      state.perfil.focoDoDia = document.getElementById("set-foco").value.trim();
      closeSettings();
      saveData("Configurações atualizadas!");
    });

    document.getElementById("btn-clear-browser-data").addEventListener("click", () => {
      if (!window.confirm("Deseja apagar os dados salvos neste navegador?")) return;
      localStorage.removeItem(STORAGE_KEY);
      closeSettings();
      if (!serverOnline) {
        state = structuredClone(DEFAULT_DATA);
        renderAll();
        showToast("Dados do navegador limpos!");
      } else {
        showToast("Cache do navegador limpo (dados.json local preservado).");
      }
    });

    // Export / Import JSON
    document.getElementById("btn-export").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `dados-assistente-${todayISO()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("Backup exportado!");
    });

    document.getElementById("input-import").addEventListener("change", e => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) {
        showToast("Arquivo muito grande (máx. 2 MB).");
        e.target.value = "";
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error("Formato inválido");
          }
          state = normalizeData(parsed);
          saveData("Dados importados com sucesso!");
        } catch (_) {
          showToast("Arquivo JSON inválido.");
        }
      };
      reader.readAsText(file, "UTF-8");
      e.target.value = "";
    });

    // Keyboard shortcut Ctrl+K for Quick Capture
    document.addEventListener("keydown", e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openQuick();
      } else if (e.key === "Escape") {
        closeQuick();
        closeSettings();
      }
    });
  }

  /* ---------- Init ---------- */
  if (window.MeuDiaRadar) {
    window.MeuDiaRadar.init({
      getState: () => state,
      saveData,
      showToast,
      todayISO,
      nowTime,
      uid,
      esc,
      fmtDateBR,
      switchView,
      isLocalServerHost
    });
  }
  if (window.MeuDiaAssistente) {
    window.MeuDiaAssistente.init({
      getState: () => state,
      saveData,
      showToast,
      todayISO,
      nowTime,
      uid,
      esc,
      fmtDateBR,
      fmtMoney,
      habitStreak,
      switchView,
      isLocalServerHost
    });
  }
  bindEvents();
  loadData(true).then(() => {
    if (window.MeuDiaRadar) window.MeuDiaRadar.maybeAutoSearch();
  });
  if (isLocalServerHost()) {
    setInterval(() => loadData(false), 4000);
  }
})();
