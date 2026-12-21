/**
 * mip.overview.js — Overview page renderer for MIP v5.
 *
 * Reads tuner configs + scan data from MipConfig and localStorage, then
 * paints the three essentials: tuner table, output-streams table, CAM slots. Auto-refreshes on storage events (other tabs) and
 * tab visibility change.
 *
 * Render strategy: per-section render functions write innerHTML into hooks
 * defined in index.html. Translations happen inline via window.t — markup
 * is committed already-translated, no post-inject translatePage pass.
 */
(function () {
  "use strict";

  // Bail if we're not on the overview page — shells load this script
  // unconditionally via defer order, so the guard prevents stray work on
  // other pages that share index-style boilerplate.
  if (document.querySelector("[data-page='overview']") == null) return;

  const t = window.t;
  const $ = window.$;
  const runId = window.MipConfig.runId;   // id used by Input/Output deep links
  // Headend filter: "all" or an id (shared with Input and Output).
  let heFilter = window.MipConfig.headendFilter();
  const multi = () => window.hasMultipleHeadends();
  const headendCell = (h) => multi() ? `<td>${window.deviceChip(h)}</td>` : "";

  // Tuner-table column filters — transient (no persistence, resets on
  // reload), independently toggleable. Base columns (Tuner/
  // Frequency/Pol/Level/MER/BER) are always shown.
  const tunerColFilters = { switch: false, unicable: false, modulation: false };

  // === Data model ================================================================

  function loadTunerView(h, ti, cfg) {
    const scan = MipConfig.loadScan(h, ti);
    return {
      hid: h,
      n: ti,
      enabled: cfg ? cfg.inputSignal !== "off" : false,
      freq: cfg ? cfg.freq : 0,
      xp: window.transponderKey(cfg),
      pol: cfg ? cfg.pol : "",
      inputSignal: cfg ? cfg.inputSignal : "DVB-S/S2/S2X",
      lnbMode: cfg ? cfg.lnbMode : "legacy",
      diseqcSat: cfg ? cfg.diseqcSat : "",
      jessUb: cfg ? cfg.jessUb : 0,
      jessFreq: cfg ? cfg.jessFreq : 0,
      sig: scan ? scan.signal : null,
      svcs: scan ? scan.services || [] : [],
      sr: scan ? scan.sr : 0,
      modulation: scan ? scan.modulation : "",
    };
  }

  // Selected + a destination is enough to list a program — including ones whose
  // Output mode is Off, so the table doubles as a full routing overview. The
  // program total counts ON streams only, matching what is transmitted.
  function buildSptsStreams(mipCfg) {
    return window.outputStreams(mipCfg).filter(({ src }) => src.ip).map(({ src, tuner, on, br }) => ({
      hid: mipCfg.hid, tuner: runId(mipCfg.hid, tuner), id: src.id,
      sid: window.svcSid(src), name: window.svcName(src),
      ip: src.ip, port: src.port, proto: src.proto || "UDP", on,
      type: "SPTS", br, lcn: +src.lcn || 0,
    }));
  }

  // Combined EIT multicast (Processing EIT-card, SPTS only) — a monitoring
  // entry, not a real program, so it's kept out of buildSptsStreams()'
  // streams/totals entirely and rendered as its own appended row (mirrors the
  // Output tab's renderCombinedEitRow in mip.output.js).
  function buildCombinedEitRow(mipCfg) {
    const cm = mipCfg.sipsi && mipCfg.sipsi.eit && mipCfg.sipsi.eit.combinedMulticast;
    if (!cm || !cm.enabled) return null;
    return { ip: cm.destIp || "", port: cm.destPort || "" };
  }

  // A model has a fixed number of hardware outputs (mptsCount) — mirror SPTS' "list everything,
  // dim what's off" so the table doubles as a full routing overview here too.
  // Empty modulators still qualify as ON — a valid empty MPTS is a real active output.
  function buildMptsStreams(mipCfg) {
    return window.outputStreams(mipCfg).map(({ src: m, programs, on, br }) => ({
      hid: mipCfg.hid, t: "M" + m.id, mptsId: runId(mipCfg.hid, m.id),
      name: m.alias || (programs + " " + t("programs")),
      ip: m.ip, port: m.port, proto: m.proto || "UDP", on,
      type: "MPTS", br,
    }));
  }

  // Tuners and streams of every headend in view; duplicate destinations are
  // determined over all headends, filtered or not.
  function loadOverviewData() {
    const headends = window.MipConfig.headends();
    const cfgs = headends.map((h) => window.MipConfig.buildServicesFromScan(window.MipConfig.load(h)));
    const inView = (h) => heFilter === "all" || heFilter === h;
    const tuners = [], spts = [], mpts = [], combinedEit = [];
    // Tuners per transponder over all headends, like destCounts for the outputs.
    const xpCounts = {};
    cfgs.forEach((cfg) => Object.values(cfg.tuners).forEach((tc) => {
      const key = window.transponderKey(tc);
      if (key) xpCounts[key] = (xpCounts[key] || 0) + 1;
    }));
    cfgs.forEach((cfg) => {
      const h = cfg.hid;
      const isSpts = cfg.output.tstype === "spts";
      if (!inView(h)) return;
      for (let ti = 1; ti <= MipConfig.tunerCount(h); ti++) {
        tuners.push(loadTunerView(h, ti, cfg.tuners[String(ti)] || null));
      }
      if (isSpts) spts.push(...buildSptsStreams(cfg)); else mpts.push(...buildMptsStreams(cfg));
      const eit = isSpts ? buildCombinedEitRow(cfg) : null;
      if (eit) combinedEit.push(Object.assign({ hid: h }, eit));
    });
    spts.sort((a, b) => {
      const la = a.lcn || Infinity, lb = b.lcn || Infinity;
      return la - lb || window.ipToNum(a.ip) - window.ipToNum(b.ip) || a.port - b.port;
    });
    spts.forEach((s, i) => { s.t = "S" + (i + 1); });
    const streams = spts.concat(mpts);
    // Columns follow SPTS as soon as one SPTS headend is in view.
    const mode = cfgs.some((c) => inView(c.hid) && c.output.tstype === "spts") ? "spts" : "mpts";
    return {
      cfgs: cfgs.filter((c) => inView(c.hid)), issues: window.siteIssues(cfgs), mode, tuners, streams, destCounts: window.destCounts(cfgs), xpCounts, combinedEit,
      activeStreamCount: streams.filter((s) => s.on).length,
    };
  }

  // === Devices ====================================================================

  const HEALTH = { err: ["badge-error", "Error"], warn: ["badge-warning", "Warning"], ok: ["badge-success", "OK"] };
  const healthBadge = (level) => `<span class="badge badge-sm badge-soft ${HEALTH[level][0]}">${t(HEALTH[level][1])}</span>`;

  function deviceStats(cfg) {
    const h = cfg.hid, spts = cfg.output.tstype === "spts";
    const s = { total: MipConfig.tunerCount(h), active: 0, bad: 0 };
    for (let n = 1; n <= s.total; n++) {
      const tc = cfg.tuners[String(n)];
      if (!tc || tc.inputSignal === "off") continue;
      s.active++;
      if (!window.isLocked(MipConfig.loadScan(h, n)?.signal?.status)) s.bad++;
    }
    // Same rows as the Output streams card (SPTS: only with a destination IP).
    const out = window.outputStreams(cfg).filter(({ src }) => !spts || src.ip);
    s.outTotal = out.length;
    s.outActive = out.filter((o) => o.on).length;
    s.mbps = out.reduce((sum, o) => sum + o.br, 0);
    s.type = spts ? "IPTV SPTS" : "IPTV MPTS";
    return s;
  }

  // Under sm the status, SW, output type and bitrate columns move into their neighbours.
  function deviceRow(status, name, sw, s, bold) {
    const bad = s.bad ? ` <span class="badge badge-sm badge-soft badge-warning" title="${t("Inputs without signal")}">${s.bad}</span>` : "";
    const sub = (text) => `<div class="sm:hidden text-sm text-base-content/70">${text}</div>`;
    const mbps = s.mbps.toFixed(1) + " Mbps";
    return `<tr${bold ? ' class="font-semibold"' : ""}><td class="hidden sm:table-cell">${status}</td>
      <td>${name}${sub([sw, s.type].filter(Boolean).join(" · "))}${status ? `<div class="sm:hidden">${status}</div>` : ""}</td>
      <td class="hidden sm:table-cell">${sw}</td><td class="hidden sm:table-cell">${s.type}</td>
      <td class="whitespace-nowrap">${s.active} / ${s.total}${bad}</td>
      <td class="whitespace-nowrap">${s.outActive} / ${s.outTotal}${sub(mbps)}</td>
      <td class="hidden sm:table-cell whitespace-nowrap">${mbps}</td></tr>`;
  }

  // Rows follow the device filter; findings stay network-wide.
  function renderDevices(cfgs, issues) {
    const th = (key, cls) => `<th${cls ? ` class="${cls}"` : ""}>${t(key)}</th>`;
    const wide = "hidden sm:table-cell";
    $("overview-device-thead").innerHTML = "<tr>" + th("Status", wide) + th("Device") + th("SW version", wide)
      + th("Output type", wide) + th("Inputs") + th("Outputs") + th("Bitrate", wide) + "</tr>";
    const sum = { total: 0, active: 0, bad: 0, outTotal: 0, outActive: 0, mbps: 0, type: "" };
    const rows = cfgs.map((cfg) => {
      const h = cfg.hid, s = deviceStats(cfg);
      Object.keys(sum).forEach((k) => { if (k !== "type") sum[k] += s[k]; });
      const own = issues.filter((i) => i.hids.includes(h));
      const model = window.escapeHtml(MipConfig.model(h));
      const name = multi() ? `${window.deviceChip(h)} <span class="whitespace-nowrap">${model}</span>` : model;
      return deviceRow(healthBadge(own.length ? own[0].level : "ok"), name,
        "v" + window.escapeHtml(window.MIP_MOCK.device.firmware), s);
    });
    if (cfgs.length > 1) rows.push(deviceRow("", t("Total"), "", sum, true));
    $("overview-device-tbody").innerHTML = rows.join("");
    $("overview-issues").innerHTML = issues.map((i) =>
      `<li class="flex items-start gap-2">${healthBadge(i.level)}<a class="link link-hover min-w-0" href="${i.href}">${window.escapeHtml(i.text)}</a></li>`).join("");
  }

  // === CAM modules ================================================================

  function renderCamModules(cfgs) {
    const el = $("overview-cam-grid");
    if (!el) return;
    // Devices without CI slots have no CAM modules; no CI anywhere hides the card.
    const withCi = cfgs.filter((cfg) => MipConfig.ciSlots(cfg.hid) > 0);
    el.closest("section").hidden = withCi.length === 0;
    el.innerHTML = withCi.map((cfg) => {
      const title = multi()
        ? `<div class="fieldset-legend mb-0">${window.escapeHtml(window.headendLabel(cfg.hid))}</div>` : "";
      return `<div class="flex flex-col gap-2">${title}<div class="grid grid-cols-1 sm:grid-cols-3 sm:grid-rows-2 sm:grid-flow-col gap-3">${camButtons(cfg)}</div></div>`;
    }).join("");
  }

  function camButtons(mipCfg) {
    const h_ = mipCfg.hid;
    const camObj = MipConfig.loadCam(h_);
    // Decrypting services that miss the output, per slot: warning tint.
    const orphans = MipConfig.orphanDecrypts(mipCfg);

    let h = "";
    for (let ci = 1; ci <= MipConfig.ciSlots(h_); ci++) {
      const slot = camObj.slots[String(ci)];
      const isEmpty = !slot || slot.status === "empty";
      const isErr = slot && slot.status === "error";
      const hasOrphan = orphans[ci] > 0;
      // Each slot is a button: soft status colour + status word; an empty
      // slot is a disabled button (nothing to open).
      let btnCls, label;
      if (isEmpty)              { btnCls = "";                     label = t("Empty"); }
      else if (isErr)           { btnCls = "btn-soft btn-error";   label = t("Error"); }
      else if (hasOrphan)       { btnCls = "btn-soft btn-warning"; label = t("Orphan"); }
      else                      { btnCls = "btn-soft btn-success"; label = t("Active"); }
      const inner = `<span>CI ${ci}</span><span class="font-normal">${label}</span>`;
      if (isEmpty) {
        h += `<button type="button" class="btn btn-sm justify-between" disabled>${inner}</button>`;
      } else {
        // Pass the slot through so CAM's services tab pre-filters to this CI
        // instead of showing the "All" view.
        h += `<a class="btn btn-sm ${btnCls} justify-between" href="maintenance.html?he=${h_}&area=cam&sec=services&slot=${ci}">${inner}</a>`;
      }
    }
    return h;
  }

  // === Tuner table ================================================================

  // thead is JS-rendered (not static HTML) because the column set depends
  // on tunerColFilters — same reasoning as the Streams table below.
  function renderTunerThead() {
    const el = $("overview-tuner-thead");
    if (!el) return;
    const th = (key, cls) => `<th${cls ? ' class="' + cls + '"' : ""} data-i18n="${key}">${key}</th>`;
    let html = '<tr><th class="w-6"></th>' + (multi() ? th("Device") : "") + th("Tuner") + th("Frequency") + th("Pol");
    if (tunerColFilters.modulation) html += th("SR") + th("Modulation");
    if (tunerColFilters.switch) html += th("Switch type") + th("SAT system");
    if (tunerColFilters.unicable) html += th("UB") + th("UB frequency");
    html += th("Level") + th("MER") + th("BER") + "</tr>";
    el.innerHTML = html;
    if (window.translatePage) window.translatePage(el);
  }

  function renderTunerRow(tu, xpCounts) {
    if (!tu.enabled) {
      const extraCols = (tunerColFilters.modulation ? 2 : 0)
        + (tunerColFilters.switch ? 2 : 0) + (tunerColFilters.unicable ? 2 : 0);
      return `
        <tr class="row-hover opacity-60">
          <td><span class="pip" role="img" aria-label="${t("Disabled")}" title="${t("Disabled")}"></span></td>
          ${headendCell(tu.hid)}
          <td><a class="link font-mono" href="inputrf.html?he=${tu.hid}&tuner=${tu.n}">T${tu.n}</a></td>
          <td>—</td><td>—</td>
          ${"<td>—</td>".repeat(extraCols)}
          <td>—</td><td>—</td><td>—</td>
        </tr>
      `;
    }

    // Pip color mirrors Input page's tuner-sidebar logic: Locked → success,
    // anything else (incl. no scan) → error.
    // Disabled tuners short-circuited above with an empty pip cell.
    const hasSignal = tu.sig && tu.sig.status;
    const locked = window.isLocked(hasSignal);
    const pipCls = locked ? "pip-success" : "pip-error";
    const isSat = tu.inputSignal === "DVB-S/S2/S2X";
    const isTer = tu.inputSignal === "DVB-T/T2";

    const lnbText = isSat ? t(MipConfig.lnbModeLabel(tu.lnbMode)) : "—";
    const isJess = tu.lnbMode === "en50494-axing" || tu.lnbMode === "en50607-axing"
                || tu.lnbMode === "en50607-sky"   || tu.lnbMode === "unicable-custom";
    const hasSat = isSat && (tu.lnbMode === "diseqc" || isJess);

    const levelText = hasSignal && tu.sig.level != null ? Math.round(tu.sig.level) + " dBµV" : "—";
    const merRaw = tu.sig ? tu.sig.mer : null;
    const merText = hasSignal && merRaw != null ? Math.round(merRaw) + " dB" : "—";
    let berText = "—";
    if (hasSignal && tu.sig.berMant) {
      berText = tu.sig.berMant + "e-" + parseInt(tu.sig.berExp, 10);
    }
    // SR applies to SAT + Cable (single-carrier); DVB-T/T2 is OFDM/multi-carrier.
    const srText = hasSignal && !isTer && tu.sr ? tu.sr + " kS/s" : "—";
    const modText = hasSignal && tu.modulation ? tu.modulation : "—";

    const modulationCols = tunerColFilters.modulation
      ? `<td>${srText}</td><td>${modText}</td>` : "";
    const switchCols = tunerColFilters.switch
      ? `<td>${isSat ? lnbText : "—"}</td><td>${hasSat && tu.diseqcSat ? tu.diseqcSat : "—"}</td>` : "";
    const unicableCols = tunerColFilters.unicable
      ? `<td>${isJess ? tu.jessUb : "—"}</td><td>${isJess ? tu.jessFreq + " MHz" : "—"}</td>` : "";

    // Same transponder: warning colour + tooltip, as for duplicate destinations.
    const dup = xpCounts[tu.xp] > 1 ? ` class="text-warning" title="${t("Same transponder on several tuners")}"` : "";

    return `
      <tr class="row-hover">
        <td><span class="pip ${pipCls}" role="img"
                  aria-label="${hasSignal ? t(locked ? "Locked" : "Not locked") : t("Not scanned")}"
                  title="${hasSignal ? t(locked ? "Locked" : "Not locked") : t("Not scanned")}"></span></td>
        ${headendCell(tu.hid)}
        <td><a class="link font-mono" href="inputrf.html?he=${tu.hid}&tuner=${tu.n}">T${tu.n}</a></td>
        <td${dup}>${tu.freq ? tu.freq + " MHz" : "—"}</td>
        <td${dup}>${isSat && tu.freq ? tu.pol : "—"}</td>
        ${modulationCols}
        ${switchCols}
        ${unicableCols}
        <td>${levelText}</td>
        <td>${merText}</td>
        <td>${berText}</td>
      </tr>
    `;
  }

  function renderTunerTable(tuners, xpCounts) {
    renderTunerThead();
    const el = $("overview-tuner-tbody");
    if (!el) return;
    el.innerHTML = tuners.map((tu) => renderTunerRow(tu, xpCounts)).join("");
    const countEl = $("overview-tuner-count");
    if (countEl) {
      const active = tuners.reduce((n, tu) => n + (tu.enabled ? 1 : 0), 0);
      countEl.textContent = `${active} / ${tuners.length}`;
    }
  }

  // === Streams table ==============================================================

  // Column order differs by mode, not just which columns show: SPTS carries
  // Name + SID and puts Bitrate right after Name; MPTS has neither.
  function renderStreamsThead(TSTYPE) {
    const thead = $("overview-streams-thead");
    if (!thead) return;
    const head = TSTYPE === "spts"
      ? [t("ID"), t("Output mode"), t("Destination IP"), t("Dest. Port"), t("Name"), t("Bitrate"), t("SID")]
      : [t("ID"), t("Output mode"), t("Destination IP"), t("Dest. Port"), t("Bitrate")];
    if (multi()) head.splice(1, 0, t("Device"));
    thead.innerHTML = `<tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr>`;
  }

  function renderStreamRow(s, TSTYPE, destCounts) {
    // Both modes land on the Output tab (editable there) — deep-link with a
    // highlight so the target row flashes, same effect Output's own
    // "Open in Processing" link uses. mip.output.js already parses
    // ?highlight=spts_{tuner}_{id} | mpts_{id} on load (initFromUrl).
    const href = s.mptsId
      ? "outputip.html?sec=streams&highlight=mpts_" + s.mptsId
      : "outputip.html?sec=streams&highlight=spts_" + s.tuner + "_" + s.id;
    const label = t("Show in Output");

    // Both modes carry `on` now (SPTS: Output mode Off/UDP/RTP; MPTS: modulator
    // active + valid destination) — whole-row opacity-60 mirrors the Tuner
    // inputs table's disabled-row dim.
    const off = s.on === false;
    const rowOpen = `<tr class="row-hover${off ? " opacity-60" : ""}">`;
    const modeLabel = off ? t("Off") : s.proto;
    const idCell = `<td><a class="link font-mono" href="${href}" title="${label}">${s.t}</a></td>`;
    const modeCell = `<td>${modeLabel}</td>`;
    // Duplicate destination: warning colour + tooltip
    const ipCell = !off && destCounts[window.destKey(s)] > 1
      ? `<td class="text-warning" title="${t("Duplicate destination")}">${s.ip}</td>`
      : `<td>${s.ip}</td>`;
    const portCell = `<td>${s.port}</td>`;
    const bitrateCell = `<td>${s.br.toFixed(1)} Mbps</td>`;

    if (TSTYPE === "spts") {
      const nameCell = `<td>${window.escapeHtml(s.name)}</td>`;
      const sidCell = `<td>${s.sid || (s.mptsId ? "—" : "")}</td>`;
      return `${rowOpen}${idCell}${headendCell(s.hid)}${modeCell}${ipCell}${portCell}${nameCell}${bitrateCell}${sidCell}</tr>`;
    }
    return `${rowOpen}${idCell}${headendCell(s.hid)}${modeCell}${ipCell}${portCell}${bitrateCell}</tr>`;
  }

  // Combined EIT multicast monitoring row (SPTS only) — same shape as the
  // Output tab's renderCombinedEitRow (mip.output.js): read-only, no
  // data-spts, links straight to the Processing EIT-card via ?advanced=eit.
  function renderCombinedEitOverviewRow(row) {
    const href = "tsprocessing.html?he=" + row.hid + "&sec=services&advanced=eit";
    const label = t("Open in Processing");
    return `
      <tr class="row-hover">
        <td><a class="link font-mono" href="${href}" title="${label}">EIT</a></td>
        ${headendCell(row.hid)}
        <td>UDP</td>
        <td>${row.ip || "—"}</td>
        <td>${row.port || "—"}</td>
        <td><span class="badge badge-sm badge-ghost me-1">EIT</span><span class="italic text-base-content/80">${t("Combined EIT")}</span></td>
        <td>—</td>
        <td>—</td>
      </tr>`;
  }

  function renderStreamsTable({ streams, mode, destCounts, activeStreamCount, combinedEit }) {
    const tbody = $("overview-streams-tbody");
    const countEl = $("overview-streams-count");
    if (!tbody) return;

    renderStreamsThead(mode);

    if (streams.length === 0 && !combinedEit.length) {
      const colspan = (mode === "spts" ? 7 : 5) + (multi() ? 1 : 0);
      tbody.innerHTML = window.emptyRow(colspan, `${t("No output streams")} — ${t("scan tuners in Input first")}`);
    } else {
      // Off MPTS outputs may have no destination at all (empty string); those
      // never enter destCounts. EIT rows are monitoring-only and excluded from the
      // "{active} / {total}" count — same convention as the Output tab.
      tbody.innerHTML = streams.map((s) => renderStreamRow(s, mode, destCounts)).join("")
        + combinedEit.map(renderCombinedEitOverviewRow).join("");
    }
    // Active/total hint mirrors the Tuner inputs card ("N / M").
    if (countEl) countEl.textContent = `${activeStreamCount} / ${streams.length}`;
  }

  // === Orchestrator ===============================================================

  function renderOverview() {
    const data = loadOverviewData();
    renderDevices(data.cfgs, data.issues);
    renderCamModules(data.cfgs);
    renderTunerTable(data.tuners, data.xpCounts);
    renderStreamsTable(data);
  }

  // Column filters — toggle buttons (aria-pressed), independent, transient
  // (no persistence). Default btns in a join; on = btn-active.
  const syncFilterBtn = (btn) => {
    const on = tunerColFilters[btn.dataset.colFilter];
    btn.setAttribute("aria-pressed", String(on));
    btn.classList.toggle("btn-active", on);
  };
  document.querySelectorAll("[data-col-filter]").forEach((btn) => {
    syncFilterBtn(btn);
    btn.addEventListener("click", () => {
      tunerColFilters[btn.dataset.colFilter] = !tunerColFilters[btn.dataset.colFilter];
      syncFilterBtn(btn);
      renderOverview();
    });
  });

  window.renderHeadendTabs({
    container: $("he-filter-host"), value: heFilter, all: true,
    onChange: (value) => {
      heFilter = value;
      window.MipConfig.setHeadendFilter(value);
      renderOverview();
    },
  });
  renderOverview();

  // Re-render on cross-tab storage writes affecting our data sources (not the log).
  window.addEventListener("storage", (e) => {
    if (e.key && /^mip-(tuner|cam|config|site)/.test(e.key)) renderOverview();
  });
  // Re-render on tab focus — caller may have changed config in another tab
  // (the storage event covers that) but also catches first-look-after-scan.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) renderOverview();
  });
})();
