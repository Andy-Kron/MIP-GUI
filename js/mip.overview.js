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
  const TC = window.MipConfig.TUNER_COUNT;
  const runningId = (h, n) => (h - 1) * TC + n;   // id used by Input/Output deep links
  // Headend filter: "all" or an id (shared with Input and Output).
  let heFilter = +localStorage.getItem("mip-headend-filter") || "all";
  if (heFilter !== "all" && !window.MipConfig.headends().includes(heFilter)) heFilter = "all";
  const multi = () => window.hasMultipleHeadends();
  const headendCell = (h) => multi() ? `<td>${window.deviceChip(h)}</td>` : "";

  // Tuner-table column filters — transient (no persistence, resets on
  // reload), independently toggleable. Base columns (Tuner/System/
  // Frequency/Pol/Level/MER/BER) are always shown.
  const tunerColFilters = { switch: false, unicable: false, modulation: false };

  // === Data model ================================================================

  function loadTunerView(h, ti, cfg) {
    let scan = null;
    const scanRaw = localStorage.getItem(MipConfig.scanKey(h, ti));
    if (scanRaw) { try { scan = JSON.parse(scanRaw); } catch (e) {} }
    return {
      hid: h,
      n: ti,
      enabled: cfg ? cfg.inputSignal !== "off" : false,
      freq: cfg ? cfg.freq : 0,
      pol: cfg ? cfg.pol : "",
      inputSignal: cfg ? cfg.inputSignal : "DVB-S/S2/S2X",
      lnbMode: cfg ? cfg.lnbMode : "legacy",
      diseqcSat: cfg ? cfg.diseqcSat : "",
      jessUb: cfg ? cfg.jessUb : 0,
      jessFreq: cfg ? cfg.jessFreq : 0,
      sig: scan ? scan.signal : null,
      svcs: scan ? scan.services || [] : [],
      std: scan ? scan.std : "",
      sr: scan ? scan.sr : 0,
      modulation: scan ? scan.modulation : "",
    };
  }

  function buildSptsStreams(mipCfg) {
    const streams = [];
    for (let ti = 1; ti <= MipConfig.tunerCount(mipCfg.hid); ti++) {
      (mipCfg.services[ti] || []).forEach((s) => {
        // Selected + a destination is enough to list the row — including ones
        // whose Output mode is Off, so the table doubles as a full routing
        // overview. Bitrate/program totals count ON streams only, matching
        // what's actually being transmitted.
        if (!s.select || !s.ip) return;
        const on = s.streamOn !== false;
        streams.push({
          hid: mipCfg.hid, tuner: runningId(mipCfg.hid, ti), id: s.id,
          sid: window.svcSid(s), name: window.svcName(s),
          ip: s.ip, port: s.port, proto: s.proto || "UDP", on,
          type: "SPTS", br: s.br || 0, lcn: +s.lcn || 0,
        });
      });
    }
    return streams;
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
  // An output counts as ON when toggled on (active !== false) with a valid
  // destination IP + port + protocol; empty modulators (cnt === 0) still
  // qualify as ON — a valid empty MPTS is a real active output.
  function buildMptsStreams(mipCfg) {
    const streams = [];
    const mptsBr = {}, mptsSvcCount = {};
    for (let ti = 1; ti <= MipConfig.tunerCount(mipCfg.hid); ti++) {
      (mipCfg.services[ti] || []).forEach((s) => {
        if (!s.select || !s.mpts) return;
        mptsBr[s.mpts] = (mptsBr[s.mpts] || 0) + (s.br || 0);
        mptsSvcCount[s.mpts] = (mptsSvcCount[s.mpts] || 0) + 1;
      });
    }
    (mipCfg.mpts || []).forEach((m) => {
      const cnt = mptsSvcCount[m.id] || 0;
      const on = m.active !== false && window.isValidDestIp(m.ip) && window.isValidPort(m.port)
        && (m.proto === "UDP" || m.proto === "RTP");
      const br = +window.mptsOutputBitrate(m, mptsBr[m.id] || 0);   // output rate, not payload
      streams.push({
        hid: mipCfg.hid, t: "M" + m.id, mptsId: runningId(mipCfg.hid, m.id),
        name: m.alias || (cnt + " " + t("programs")),
        ip: m.ip, port: m.port, proto: m.proto || "UDP", on,
        type: "MPTS", br,
      });
    });
    return streams;
  }

  // Same rule as Output: a destination is IP and port, and only streams that are
  // on can collide.
  const destKey = (s) => s.ip + ":" + (+s.port || 1234);

  // Tuners and streams of every headend in view; duplicate destinations are
  // determined over all headends, filtered or not.
  function loadOverviewData() {
    const headends = window.MipConfig.headends();
    const cfgs = headends.map((h) => window.MipConfig.buildServicesFromScan(window.MipConfig.load(h)));
    const inView = (h) => heFilter === "all" || heFilter === h;
    const tuners = [], spts = [], mpts = [], combinedEit = [], destCount = {};
    cfgs.forEach((cfg) => {
      const h = cfg.hid;
      const isSpts = cfg.output.tstype === "spts";
      const streams = isSpts ? buildSptsStreams(cfg) : buildMptsStreams(cfg);
      streams.forEach((s) => { if (s.on && s.ip) destCount[destKey(s)] = (destCount[destKey(s)] || 0) + 1; });
      if (!inView(h)) return;
      for (let ti = 1; ti <= MipConfig.tunerCount(h); ti++) {
        tuners.push(loadTunerView(h, ti, cfg.tuners[String(ti)] || null));
      }
      (isSpts ? spts : mpts).push(...streams);
      const eit = isSpts ? buildCombinedEitRow(cfg) : null;
      if (eit) combinedEit.push(Object.assign({ hid: h }, eit));
    });
    spts.sort((a, b) => {
      const la = a.lcn || Infinity, lb = b.lcn || Infinity;
      return la - lb || window.ipToNum(a.ip) - window.ipToNum(b.ip) || a.port - b.port;
    });
    spts.forEach((s, i) => { s.t = "S" + (i + 1); });
    const streams = spts.concat(mpts);
    const dupDests = {};
    for (const key in destCount) if (destCount[key] > 1) dupDests[key] = true;
    // Columns follow SPTS as soon as one SPTS headend is in view.
    const mode = cfgs.some((c) => inView(c.hid) && c.output.tstype === "spts") ? "spts" : "mpts";
    return {
      cfgs: cfgs.filter((c) => inView(c.hid)), mode, tuners, streams, dupDests, combinedEit,
      activeStreamCount: streams.filter((s) => s.on).length,
    };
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
        ? `<div class="fieldset-legend">${window.escapeHtml(window.headendLabel(cfg.hid))}</div>` : "";
      return `<div>${title}<div class="grid grid-cols-1 sm:grid-cols-3 sm:grid-rows-2 sm:grid-flow-col gap-3">${camButtons(cfg)}</div></div>`;
    }).join("");
  }

  function camButtons(mipCfg) {
    const h_ = mipCfg.hid;
    let camObj = null;
    try { camObj = JSON.parse(localStorage.getItem(MipConfig.camKey(h_))); } catch (e) {}

    // Orphan-decrypt count per slot: decrypt-assigned services that are
    // deselected or sit on a disabled tuner. Surfaced as a warning tint.
    const orphans = {};
    for (let ct = 1; ct <= MipConfig.tunerCount(h_); ct++) {
      const tEnabled = window.MipConfig.isTunerEnabled(ct, h_);
      (mipCfg.services[String(ct)] || []).forEach((s) => {
        if (!s.decrypt) return;
        if (!s.select || !tEnabled) orphans[s.decrypt] = (orphans[s.decrypt] || 0) + 1;
      });
    }

    let h = "";
    for (let ci = 1; ci <= MipConfig.ciSlots(h_); ci++) {
      const slot = camObj && camObj.slots && camObj.slots[String(ci)];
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
        h += `<button type="button" class="btn justify-between" disabled>${inner}</button>`;
      } else {
        // Pass the slot through so CAM's services tab pre-filters to this CI
        // instead of showing the "All" view.
        h += `<a class="btn ${btnCls} justify-between" href="maintenance.html?he=${h_}&area=cam&sec=services&slot=${ci}">${inner}</a>`;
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
    let html = '<tr><th class="w-6"></th>' + (multi() ? th("Device") : "") + th("Tuner") + th("System") + th("Frequency") + th("Pol");
    if (tunerColFilters.modulation) html += th("SR") + th("Modulation");
    if (tunerColFilters.switch) html += th("Switch type") + th("SAT system");
    if (tunerColFilters.unicable) html += th("UB") + th("UB frequency");
    html += th("Level") + th("MER") + th("BER") + "</tr>";
    el.innerHTML = html;
    if (window.translatePage) window.translatePage(el);
  }

  function renderTunerRow(tu) {
    if (!tu.enabled) {
      const extraCols = (tunerColFilters.modulation ? 2 : 0)
        + (tunerColFilters.switch ? 2 : 0) + (tunerColFilters.unicable ? 2 : 0);
      return `
        <tr class="row-hover opacity-60">
          <td><span class="pip" role="img" aria-label="${t("Disabled")}" title="${t("Disabled")}"></span></td>
          ${headendCell(tu.hid)}
          <td><a class="link font-mono" href="inputrf.html?he=${tu.hid}&tuner=${tu.n}">T${tu.n}</a></td>
          <td>—</td><td>—</td><td>—</td>
          ${"<td>—</td>".repeat(extraCols)}
          <td>—</td><td>—</td><td>—</td>
        </tr>
      `;
    }

    // Pip color mirrors Input page's tuner-sidebar logic: Locked → success,
    // Weak signal → warning, anything else (incl. no scan) → error.
    // Disabled tuners short-circuited above with an empty pip cell.
    const hasSignal = tu.sig && tu.sig.status;
    const pipCls =
      hasSignal && tu.sig.status === "Locked"      ? "pip-success" :
      hasSignal && tu.sig.status === "Weak signal" ? "pip-warning" :
                                                     "pip-error";
    const isSat = tu.inputSignal === "DVB-S/S2/S2X";
    const isTer = tu.inputSignal === "DVB-T/T2";

    const systemMap = { "DVB-S/S2/S2X": t("S2"), "DVB-T/T2": t("T2"), "DVB-C": t("C") };
    let systemLabel = systemMap[tu.inputSignal] || t("S2");
    if (tu.std === "DVB-S2X" || tu.std === "S2X") systemLabel = t("S2X");

    const lnbText = isSat ? t(MipConfig.lnbModeLabel(tu.lnbMode)) : "—";
    const isJess = tu.lnbMode === "en50494-axing" || tu.lnbMode === "en50607-axing"
                || tu.lnbMode === "en50607-sky"   || tu.lnbMode === "unicable-custom";
    const hasSat = isSat && (tu.lnbMode === "diseqc" || isJess);

    const levelText = hasSignal ? Math.round(tu.sig.level) + " dBµV" : "—";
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

    return `
      <tr class="row-hover">
        <td><span class="pip ${pipCls}" role="img"
                  aria-label="${hasSignal ? tu.sig.status : t("Not scanned")}"
                  title="${hasSignal ? tu.sig.status : t("Not scanned")}"></span></td>
        ${headendCell(tu.hid)}
        <td><a class="link font-mono" href="inputrf.html?he=${tu.hid}&tuner=${tu.n}">T${tu.n}</a></td>
        <td>${systemLabel}</td>
        <td>${tu.freq ? tu.freq + " MHz" : "—"}</td>
        <td>${isSat && tu.freq ? tu.pol : "—"}</td>
        ${modulationCols}
        ${switchCols}
        ${unicableCols}
        <td>${levelText}</td>
        <td>${merText}</td>
        <td>${berText}</td>
      </tr>
    `;
  }

  function renderTunerTable(tuners) {
    renderTunerThead();
    const el = $("overview-tuner-tbody");
    if (!el) return;
    el.innerHTML = tuners.map(renderTunerRow).join("");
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

  function renderStreamRow(s, TSTYPE, dupDests) {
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
    // Duplicate destination: warning colour plus icon + tooltip (never colour alone)
    const ipCell = !off && dupDests[destKey(s)]
      ? `<td class="text-warning" title="${t("Duplicate destination")}"><span class="inline-flex items-center gap-1.5">${s.ip}<span class="ico ico-triangle-warn" role="img" aria-label="${t("Duplicate destination")}"></span></span></td>`
      : `<td>${s.ip}</td>`;
    const portCell = `<td>${s.port}</td>`;
    const bitrateCell = `<td>${(off ? 0 : s.br).toFixed(1)} Mbps</td>`;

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

  function renderStreamsTable({ streams, mode, dupDests, activeStreamCount, combinedEit }) {
    const tbody = $("overview-streams-tbody");
    const countEl = $("overview-streams-count");
    if (!tbody) return;

    renderStreamsThead(mode);

    if (streams.length === 0 && !combinedEit.length) {
      const colspan = (mode === "spts" ? 7 : 5) + (multi() ? 1 : 0);
      tbody.innerHTML = window.emptyRow(colspan, `${t("No output streams")} — ${t("scan tuners in Input first")}`);
    } else {
      // Off MPTS outputs may have no destination at all (empty string); those
      // never enter dupDests. EIT rows are monitoring-only and excluded from the
      // "{active} / {total}" count — same convention as the Output tab.
      tbody.innerHTML = streams.map((s) => renderStreamRow(s, mode, dupDests)).join("")
        + combinedEit.map(renderCombinedEitOverviewRow).join("");
    }
    // Active/total hint mirrors the Tuner inputs card ("N / M").
    if (countEl) countEl.textContent = `${activeStreamCount} / ${streams.length}`;
  }

  // === Orchestrator ===============================================================

  function renderOverview() {
    const data = loadOverviewData();
    renderCamModules(data.cfgs);
    renderTunerTable(data.tuners);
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

  window.renderHeadendSelect({
    container: $("he-filter-host"), value: heFilter, all: true,
    onChange: (value) => {
      heFilter = value;
      localStorage.setItem("mip-headend-filter", String(value));
      renderOverview();
    },
  });
  renderOverview();

  // Re-render on cross-tab storage writes affecting our data sources.
  window.addEventListener("storage", (e) => {
    if (e.key && e.key.indexOf("mip-") === 0) renderOverview();
  });
  // Re-render on tab focus — caller may have changed config in another tab
  // (the storage event covers that) but also catches first-look-after-scan.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) renderOverview();
  });
})();
