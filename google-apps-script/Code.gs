/**
 * Ponte Google Apps Script para o painel Meu Dia (100% local -> sua conta Google)
 *
 * Como instalar:
 * 1. Abra a planilha "rotina_microfocos_e_plano_2027-v3" no Google Sheets.
 * 2. Vá em Extensões -> Apps Script e cole este código em Code.gs.
 * 3. Defina um SECRET_TOKEN forte abaixo.
 * 4. Clique em Implantar -> Nova implantação -> Tipo: App da Web:
 *    - Executar como: Eu
 *    - Quem pode acessar: Qualquer pessoa (o acesso real exige o SECRET_TOKEN)
 * 5. Copie a URL gerada e o SECRET_TOKEN nas configurações do painel Meu Dia.
 */

const SECRET_TOKEN = "TROQUE-POR-UM-TOKEN-SECRETO-AQUI";

function jsonOutput(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function isAuthorized(token) {
  return (
    typeof token === "string" &&
    token.length >= 8 &&
    SECRET_TOKEN !== "TROQUE-POR-UM-TOKEN-SECRETO-AQUI" &&
    token === SECRET_TOKEN
  );
}

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    if (!isAuthorized(params.token)) {
      return jsonOutput({ ok: false, error: "Token inválido ou não configurado em Code.gs." });
    }

    const action = String(params.action || "ping").toLowerCase();

    if (action === "ping") {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      return jsonOutput({
        ok: true,
        spreadsheet: ss ? ss.getName() : "Sem planilha ativa",
        sheets: ss ? ss.getSheets().map(function (s) { return s.getName(); }) : []
      });
    }

    if (action === "gmail") {
      return jsonOutput(handleGmail(params.q));
    }

    if (action === "calendar") {
      return jsonOutput(handleCalendar());
    }

    return jsonOutput({ ok: false, error: "Ação GET desconhecida: " + action });
  } catch (err) {
    return jsonOutput({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  try {
    const params = (e && e.parameter) || {};
    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : "{}";
    const payload = JSON.parse(rawBody);
    const token = params.token || payload.token;

    if (!isAuthorized(token)) {
      return jsonOutput({ ok: false, error: "Token inválido ou não configurado em Code.gs." });
    }

    const action = String(params.action || payload.action || "sync_sheets").toLowerCase();
    if (action === "sync_sheets") {
      return jsonOutput(handleSyncSheets(payload));
    }

    return jsonOutput({ ok: false, error: "Ação POST desconhecida: " + action });
  } catch (err) {
    return jsonOutput({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function handleGmail(customQuery) {
  const query = customQuery ? String(customQuery) : "in:inbox newer_than:2d";
  const threads = GmailApp.search(query, 0, 15);
  const messages = [];

  for (let i = 0; i < threads.length; i++) {
    const t = threads[i];
    const msgs = t.getMessages();
    const last = msgs[msgs.length - 1];
    if (!last) continue;

    messages.push({
      id: last.getId(),
      threadId: t.getId(),
      from: last.getFrom(),
      subject: last.getSubject() || "(Sem assunto)",
      date: last.getDate().toISOString(),
      snippet: String(last.getPlainBody() || "").replace(/\s+/g, " ").trim().slice(0, 180),
      unread: t.isUnread(),
      important: t.isImportant(),
      url: "https://mail.google.com/mail/u/0/#inbox/" + t.getId()
    });
  }

  return {
    ok: true,
    fetchedAt: new Date().toISOString(),
    count: messages.length,
    messages: messages
  };
}

function handleCalendar() {
  const cal = CalendarApp.getDefaultCalendar();
  const events = cal.getEventsForDay(new Date());
  const list = events.map(function (ev) {
    return {
      id: ev.getId(),
      title: ev.getTitle() || "(Sem título)",
      allDay: ev.isAllDayEvent(),
      start: ev.getStartTime().toISOString(),
      end: ev.getEndTime().toISOString(),
      location: ev.getLocation() || ""
    };
  });

  return {
    ok: true,
    fetchedAt: new Date().toISOString(),
    count: list.length,
    events: list
  };
}

function handleSyncSheets(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    return { ok: false, error: "Este Apps Script precisa estar vinculado à planilha." };
  }

  const updated = [];
  const resumo = payload.resumoSemanal || {};
  const semana = String(payload.semana || resumo.periodo || "");

  // 1. Aba Acompanhamento Semanal (ou cria Meu Dia - Semanal)
  let weeklySheet = ss.getSheetByName("Acompanhamento Semanal") || ss.getSheetByName("Meu Dia - Semanal");
  if (!weeklySheet) {
    weeklySheet = ss.insertSheet("Meu Dia - Semanal");
    weeklySheet.appendRow([
      "Semana",
      "Atualizado Em",
      "Tarefas Concluídas",
      "Tarefas Pendentes",
      "Check-ins Hábitos",
      "Candidaturas Semana",
      "Gasto Mês (R$)",
      "Orçamento Usado (%)",
      "Resumo"
    ]);
  }

  const weekRows = weeklySheet.getDataRange().getValues();
  const weeklyRowValues = [
    semana,
    new Date().toISOString(),
    Number(resumo.tarefasConcluidas || 0),
    Number(resumo.tarefasPendentes || 0),
    Number(resumo.habitosCheckins || 0),
    Number(resumo.candidaturasSemana || 0),
    Number(resumo.gastoMes || 0),
    Number(resumo.orcamentoPct || 0),
    String(resumo.texto || "")
  ];

  let foundWeekRow = -1;
  if (semana) {
    for (let r = 1; r < weekRows.length; r++) {
      if (String(weekRows[r][0] || "").trim() === semana.trim()) {
        foundWeekRow = r + 1;
        break;
      }
    }
  }

  if (foundWeekRow > 0) {
    weeklySheet.getRange(foundWeekRow, 1, 1, weeklyRowValues.length).setValues([weeklyRowValues]);
  } else {
    weeklySheet.appendRow(weeklyRowValues);
  }
  updated.push(weeklySheet.getName());

  // 2. Aba Rastreador de Vagas (ou cria Meu Dia - Vagas)
  const candidaturas = Array.isArray(payload.candidaturas) ? payload.candidaturas : [];
  let jobsSheet = ss.getSheetByName("Rastreador de Vagas") || ss.getSheetByName("Meu Dia - Vagas");
  if (!jobsSheet) {
    jobsSheet = ss.insertSheet("Meu Dia - Vagas");
    jobsSheet.appendRow(["Data", "Empresa", "Cargo / Escopo", "Modelo", "Plataforma", "Status", "Link"]);
  }

  const existingRows = jobsSheet.getDataRange().getValues();
  const seen = {};
  for (let r = 1; r < existingRows.length; r++) {
    const key = [
      String(existingRows[r][0] || "").slice(0, 10),
      String(existingRows[r][1] || "").trim().toLowerCase(),
      String(existingRows[r][2] || "").trim().toLowerCase()
    ].join("|");
    seen[key] = true;
  }

  let addedJobs = 0;
  for (let i = 0; i < candidaturas.length; i++) {
    const c = candidaturas[i] || {};
    const datePart = String(c.date || "").slice(0, 10);
    const compPart = String(c.company || "").trim();
    const titlePart = String(c.title || "").trim();
    const key = [datePart, compPart.toLowerCase(), titlePart.toLowerCase()].join("|");
    if (!compPart && !titlePart) continue;
    if (seen[key]) continue;
    seen[key] = true;

    jobsSheet.appendRow([
      datePart,
      compPart,
      titlePart,
      String(c.model || ""),
      String(c.platform || ""),
      String(c.status || ""),
      String(c.url || "")
    ]);
    addedJobs++;
  }
  updated.push(jobsSheet.getName() + " (+" + addedJobs + ")");

  return {
    ok: true,
    syncedAt: new Date().toISOString(),
    updated: updated,
    addedJobs: addedJobs
  };
}
