/**
 * mip.input.js — Input page: tuner list, tuner detail, SAT-DB lookup, scan.
 *
 * Logic from v5, markup from Tabler. One clone of #tuner-detail-template is mounted for the
 * selected tuner: beside the list from lg, as a row under the tuner below that.
 */
(function () {
  "use strict";

  const t = window.t;
  const $ = window.$;
  const esc = window.escapeHtml;

  // === State =====================================================================
  // Tuners are addressed by a running id across all headends.
  const { runId, hidOf, numOf } = window.MipConfig;
  const HEADENDS = window.MipConfig.headends();
  const MULTI = HEADENDS.length > 1;
  const cfgs = {};
  HEADENDS.forEach((h) => { cfgs[h] = window.MipConfig.load(h); });
  const cfgOf = (id) => cfgs[hidOf(id)];
  const scanKeyOf = (id) => window.MipConfig.scanKey(hidOf(id), numOf(id));
  const scanOf = (id) => window.MipConfig.loadScan(hidOf(id), numOf(id));
  const noLockKeyOf = (id) => window.MipConfig.noLockKey(hidOf(id), numOf(id));
  const tunerName = (id) => (MULTI ? window.headendTag(hidOf(id)) + " · " : "") + t("Tuner") + " " + numOf(id);
  const tunerTag = window.tunerTag;   // log entries
  // Rail filter: "all" or a headend id.
  let filter = window.MipConfig.headendFilter();
  const allIds = () => HEADENDS.flatMap((h) => Array.from({ length: window.MipConfig.tunerCount(h) }, (_, i) => runId(h, i + 1)));
  // Column filters (not persisted); "" = off. status is a railStatus rank, dup "1" = transponder shared by another tuner.
  const NO_FILTERS = { tuner: "", freq: "", pol: "", status: "", dup: "" };
  let colFilter = { ...NO_FILTERS };
  let heTabs = null;   // device tabs above the rail (set in initFilters)
  const filtersOn = () => Object.values(colFilter).some((v) => v !== "");
  function matchesFilters(id) {
    const cfg = tunerConfigs[id];
    const { tuner, freq, pol, status, dup } = colFilter;
    return (filter === "all" || hidOf(id) === filter)
      && (!tuner || numOf(id) === +tuner)
      && (!freq || String(railFreq(cfg)).startsWith(freq))
      && (!pol || railPol(cfg) === pol)
      && (status === "" || railStatus(id).rank === +status)
      && (!dup || sharesTransponder(id));
  }
  // Same transponder (window.transponderKey), compared across all devices; off tuners never match.
  function sharesTransponder(id) {
    const key = window.transponderKey(tunerConfigs[id]);
    return !!key && allIds().some((other) => other !== id && window.transponderKey(tunerConfigs[other]) === key);
  }
  // The open tuner stays listed even when it no longer matches, so its input survives.
  const visibleIds = () => allIds().filter((id) => id === activeTuner || matchesFilters(id));
  const tunerConfigs = {};
  let activeTuner = null;   // no tuner selected on load
  let detail = null;        // the mounted template clone, or null
  let dirty = false;
  const scanSteps = {};     // tunerNum → progress text while a scan runs
  const scanRuns = {};      // tunerNum → token of that scan; a cancelled scan has lost it
  const wide = window.matchMedia("(min-width: 992px)");
  let formSat = "";   // satellite (SATPrefix) of the SAT-DB pick; "" = typed by hand, unknown

  // SAT-DB lazy cache + lookup-dropdown state
  let satDb = null;
  let satdbMode = "program";   // 'program' | 'transponder'
  let satdbTpOptions = [];
  let satdbSvcOptions = [];
  let satdbBuilt = false;

  // === Tiny helpers ==============================================================
  function show(el, on) { if (el) el.hidden = !on; }
  // For the fieldsets: hidden, or visible but locked (tuner off).
  function showField(el, visible, disabled) {
    if (!el) return;
    el.hidden = !visible;
    el.disabled = !!disabled;
  }

  // Satellite only: Frequency + Polarization typed by hand, or picked through the SAT-DB lookup.
  // The chosen way is kept for the next visit.
  const MANUAL_KEY = "mip-tuner-manual";
  const manualEntry = () => localStorage.getItem(MANUAL_KEY) === "1";

  function applyEntryMode(isSat, isOff) {
    const manual = !isSat || manualEntry();
    show($("manual-field"), isSat);
    $("manual-tp").checked = manualEntry();
    $("manual-tp").disabled = isOff;
    showField($("tp-freq-field"), manual, isOff);
    showField($("tp-pol-field"),  isSat && manual, isOff);
    showField($("satdb-lookup"),  !manual, isOff);
  }

  // === Dirty state ==============================================================
  // window.MIP_DIRTY feeds the shell's leave-page guard.
  function setDirty(on) {
    dirty = on;
    window.MIP_DIRTY = on;
    if (detail) show($("detail-dirty"), on);
    labelDiscard();
  }
  // Below lg the clean state offers "Close".
  function labelDiscard() {
    if (!detail) return;
    const btn = $("detail-discard");
    btn.dataset.i18n = !wide.matches && !dirty ? "Close" : "Discard";
    btn.textContent = t(btn.dataset.i18n);
  }
  function mark()       { setDirty(true); }
  function clearDirty() { setDirty(false); }

  // === LNB mode helpers ============================
  // Sky Italia's Unicable 2 user-band table is a fixed, non-linear frequency
  // assignment (not the 975 + (UB-1)*50 MHz AXING formula) — index 0 = UB1.
  const SKY_ITALIA_UB_FREQ = [1210, 1420, 1680, 2040, 985, 1050, 1115, 1275, 1340, 1485, 1550, 1615, 1745, 1810, 1875, 1940];
  // Inverto's default Unicable II UB table (e.g. IDLU-UWT110-CUO1O-32P) is the
  // starting point for unicable-custom — pre-fills the frequency per UB but,
  // unlike AXING/Sky Italia, stays editable for other multiswitch mappings.
  const INVERTO_UB_FREQ = [1210, 1420, 1680, 2040, 984, 1020, 1056, 1092, 1128, 1164, 1256, 1292, 1328, 1364, 1458, 1494, 1530, 1566, 1602, 1638, 1716, 1752, 1788, 1824, 1860, 1896, 1932, 1968, 2004, 2076, 2112, 2148];
  function isScrMode(v) {
    return v === "en50494-axing" || v === "en50607-axing"
        || v === "en50607-sky"   || v === "unicable-custom";
  }
  function isAxingMode(v) { return v === "en50494-axing" || v === "en50607-axing"; }
  function isSkyMode(v) { return v === "en50607-sky"; }
  function ubCountForMode(v) {
    if (v === "en50494-axing") return 8;
    if (v === "en50607-axing") return 24;
    if (v === "en50607-sky") return 16;
    return 32; // unicable-custom
  }
  // 0 ⇒ SAT-system select not shown
  function satSystemCountForMode(v) {
    if (v === "diseqc") return 4;
    if (v === "en50494-axing") return 2;
    if (v === "en50607-axing" || v === "en50607-sky" || v === "unicable-custom") return 4;
    return 0;
  }

  // Fills a select with 1..max and keeps the chosen number if it still exists.
  function fillNumbers(id, max) {
    const sel = $(id);
    const cur = parseInt(sel.value, 10) || 1;
    sel.replaceChildren(...Array.from({ length: max }, (_, i) => new Option(i + 1)));
    sel.value = cur <= max ? cur : 1;
  }

  // === Form ↔ in-memory config ==================================================
  // Stored model keeps "off" as an inputSignal value; the form splits it into the
  // tuner-on radios (Off / On) + the three-type #input-signal
  // select (type stays put while the tuner is off).
  const signalType = () => $("input-signal").value;

  // Radio groups: tuner-on, tp-pol, lnb-voltage.
  const radio = (name) => detail.querySelector(`input[name="${name}"]:checked`)?.value;
  function setRadio(name, value) { detail.querySelector(`input[name="${name}"][value="${value}"]`).checked = true; }

  function paintSignal(type, isOff) {
    $("input-signal").value = type;
    $("input-signal").disabled = isOff;
    setRadio("tuner-on", isOff ? "0" : "1");
  }
  const signalValue = () => (radio("tuner-on") === "1" ? signalType() : "off");

  // Shows, hides and locks the fields for the chosen DVB standard, Off / On and switch type. Off
  // keeps them visible but locked. Changes no value except a select's number that no longer exists.
  function syncFields() {
    const type = signalType(), mode = $("lnb-mode").value;
    const isOff = signalValue() === "off", isSat = type === "DVB-S/S2/S2X";
    show($("tp-hint"), !isOff && !isSat);
    ["lof-field", "lnb-mode-field", "lnb-voltage-field", "pls-field", "isi-field"]
      .forEach((id) => showField($(id), isSat, isOff));
    showField($("plp-field"), type === "DVB-T/T2", isOff);
    applyEntryMode(isSat, isOff);

    const satCount = satSystemCountForMode(mode);
    showField($("diseqc-sat-field"), isSat && satCount > 0, isOff);
    if (satCount) fillNumbers("diseqc-sat", satCount);
    showField($("jess-field"), isSat && isScrMode(mode), isOff);
    if (isScrMode(mode)) fillNumbers("jess-ub", ubCountForMode(mode));
    // AXING and Sky switches have fixed frequencies.
    $("jess-freq").readOnly = isAxingMode(mode) || isSkyMode(mode);
    $("pls-code").disabled = $("pls-mode").value === "None";
  }

  function readFormConfig(saved) {
    const inputSignal = signalValue();
    // A hidden or locked number is not checked by applyF: only a valid one replaces the saved value.
    const int = (id, key) => window.numberInRange($(id)) ? +$(id).value : saved[key];
    return {
      inputSignal,
      lastSignalType: signalType(),   // what Off returns to
      lofLow:     int("lof-low", "lofLow"),
      lofHigh:    int("lof-high", "lofHigh"),
      lnbMode:    $("lnb-mode").value,
      diseqcSat:  $("diseqc-sat").value,
      jessUb:     parseInt($("jess-ub").value, 10) || 1,
      jessFreq:   int("jess-freq", "jessFreq"),
      lnbVoltage: radio("lnb-voltage"),
      freq:       +$("tp-freq").value || 0,
      pol:        radio("tp-pol"),
      sat:        formSat,
      plsMode:    $("pls-mode").value,
      plsCode:    int("pls-code", "plsCode"),
      isi:        int("tp-isi", "isi"),
      plp:        int("tp-plp", "plp"),
    };
  }

  function loadTunerToForm(tunerNum) {
    const cfg = tunerConfigs[tunerNum];
    if (!cfg) return;

    paintSignal(cfg.inputSignal !== "off"
      ? cfg.inputSignal : (cfg.lastSignalType || "DVB-S/S2/S2X"), cfg.inputSignal === "off");
    $("lof-low").value     = cfg.lofLow;
    $("lof-high").value    = cfg.lofHigh;
    $("lnb-mode").value    = cfg.lnbMode;
    setRadio("lnb-voltage", cfg.lnbVoltage);
    $("tp-freq").value     = cfg.freq;
    setRadio("tp-pol", cfg.pol);
    formSat = cfg.sat || "";
    $("pls-mode").value    = cfg.plsMode;
    $("pls-code").value    = cfg.plsCode;
    $("tp-isi").value      = cfg.isi;
    $("tp-plp").value      = cfg.plp != null ? cfg.plp : 0;

    // First the options for the switch type, then the values.
    syncFields();
    if (satSystemCountForMode(cfg.lnbMode)) $("diseqc-sat").value = cfg.diseqcSat;
    if (isScrMode(cfg.lnbMode)) {
      $("jess-ub").value = cfg.jessUb;
      $("jess-freq").value = cfg.jessFreq;
    }

    // Refresh frequency range + validation for the loaded input type.
    validateFreq();

    // Clear SAT-DB search when switching tuners
    clearSatdbSearch();
  }

  function saveFormToTuner(tunerNum) {
    // Merge: the tuner also holds values without a field here (mode, stream ids).
    const cfg = { ...tunerConfigs[tunerNum], ...readFormConfig(tunerConfigs[tunerNum]) };
    tunerConfigs[tunerNum] = cfg;
    cfgOf(tunerNum).tuners[String(numOf(tunerNum))] = JSON.parse(JSON.stringify(cfg));
    return window.MipConfig.save(cfgOf(tunerNum));
  }

  // === Master (rail table) =======================================================
  let railSort = { col: null, dir: null };   // not persisted

  // Freq./Pol. as shown in the rail; "" = dash.
  const railFreq = (cfg) => cfg && cfg.inputSignal !== "off" && cfg.freq ? cfg.freq : "";
  const railPol = (cfg) => railFreq(cfg) && cfg.inputSignal === "DVB-S/S2/S2X" ? cfg.pol : "";

  // rank = sort order by urgency: Not locked, Locked, Off.
  function railStatus(tunerNum) {
    if (tunerConfigs[tunerNum]?.inputSignal === "off") return { rank: 2, cls: "", label: "Off" };
    if (window.isLocked(scanOf(tunerNum)?.signal?.status)) return { rank: 1, cls: "status-success", label: "Locked" };
    return { rank: 0, cls: "status-danger", label: "Not locked" };
  }

  // Visible ids in the chosen column order; dashes stay at the bottom both ways.
  function sortedIds() {
    const ids = visibleIds();
    const { col, dir } = railSort;
    if (!col) return ids;
    const value = {
      device: hidOf,
      tuner: numOf,
      freq: (id) => railFreq(tunerConfigs[id]),
      pol: (id) => railPol(tunerConfigs[id]),
      status: (id) => railStatus(id).rank,
    }[col];
    const compare = window.compareBy(value, dir);
    return ids.sort((a, b) => (value(a) === "") - (value(b) === "") || compare(a, b));
  }

  // One row per tuner: Device · Tuner · MHz · Pol. · Status. Pol. only exists for
  // satellite; Off tuners show dashes. Where the list is narrow, Device and Pol. move into
  // the cells for tuner and MHz.
  function renderTunerList() {
    const chevron = window.icon("chevron-right", "d-none d-lg-inline") + window.icon("chevron-down", "d-lg-none");
    if (!MULTI) $("tuner-table").querySelector("[data-device]")?.remove();
    $("tuner-list").innerHTML = sortedIds().map((i) => `
      <tr data-tuner="${i}" class="cursor-pointer">
        ${MULTI ? `<td class="d-none d-sm-table-cell d-lg-none d-xxl-table-cell">${window.deviceChip(hidOf(i))}</td>` : ""}
        <td class="px-1 ps-2 px-sm-2 ps-sm-3 text-nowrap">${MULTI ? `<span class="d-sm-none d-lg-inline d-xxl-none">${window.headendTag(hidOf(i))} · </span>` : ""}<strong>${numOf(i)}</strong></td>
        <td class="px-1 px-sm-2 font-monospace text-nowrap"><span data-tuner-freq></span> <span class="d-sm-none d-lg-inline d-xl-none" data-tuner-pol></span></td>
        <td class="px-2 font-monospace d-none d-sm-table-cell d-lg-none d-xl-table-cell" data-tuner-pol></td>
        <td class="px-1 px-sm-2"><span class="status text-nowrap" data-tuner-status></span></td>
        <td class="p-0 pe-sm-2"><button type="button" class="btn btn-action" aria-label="${esc(tunerName(i))}">${chevron}</button></td>
      </tr>`).join("") || window.emptyRow(6, t("No matches"));
    paintFilters();
    visibleIds().forEach(updateRailRow);
    window.paintSort($("tuner-table"), railSort);
    markActiveTuner();
  }

  function markActiveTuner() {
    document.querySelectorAll("#tuner-list [data-tuner]").forEach((r) => {
      const isActive = +r.dataset.tuner === activeTuner;
      r.classList.toggle("table-primary", isActive);
      r.querySelector("button").setAttribute("aria-expanded", String(isActive));
    });
  }

  function updateRailRow(tunerNum) {
    const row = document.querySelector(`#tuner-list [data-tuner="${tunerNum}"]`);
    if (!row) return;
    const cfg = tunerConfigs[tunerNum];
    row.querySelector("[data-tuner-freq]").textContent = railFreq(cfg) || "—";
    const [inline, own] = row.querySelectorAll("[data-tuner-pol]");
    inline.textContent = railPol(cfg);
    own.textContent = railPol(cfg) || "—";
    const { cls, label } = railStatus(tunerNum);
    const status = row.querySelector("[data-tuner-status]");
    status.className = "status text-nowrap " + cls;
    status.textContent = t(label);
  }

  // Puts the clone beside the list, or into a row under the active tuner.
  // Moving the same node keeps unsaved input when a tablet is turned.
  function placeDetail() {
    const oldRow = $("detail-row");
    $("detail-empty").hidden = !!detail;
    if (detail) {
      if (wide.matches) {
        $("detail-host").appendChild(detail);
      } else {
        const row = document.createElement("tr");
        row.id = "detail-row";
        const cell = row.insertCell();
        cell.colSpan = 6;
        cell.className = "p-2 bg-surface-secondary";
        cell.appendChild(detail);
        document.querySelector(`#tuner-list [data-tuner="${activeTuner}"]`).after(row);
      }
    }
    if (oldRow && !oldRow.contains(detail)) oldRow.remove();
    labelDiscard();
  }

  function closeDetails() {
    const listed = activeTuner == null || matchesFilters(activeTuner);
    detail?.remove();
    detail = null;
    activeTuner = null;
    clearDirty();
    if (!listed) renderTunerList();
    placeDetail();
    markActiveTuner();
  }

  function openDetail(num) {
    if (detail) closeDetails();
    activeTuner = num;
    detail = $("tuner-detail-template").content.firstElementChild.cloneNode(true);
    placeDetail();          // must be in the document before ids are looked up
    markActiveTuner();
    window.translatePage(detail);
    $("detail-name").textContent = tunerName(num);
    wireDetail();
    labelSatdb();
    loadTunerToForm(num);
    paintTuner(num);
  }

  function confirmDiscard() {
    if (!dirty) return Promise.resolve(true);
    return window.confirmDiscard("Discard unsaved changes to this tuner?");
  }

  // Row click: the active row closes the detail, another row switches.
  async function toggleTuner(num) {
    if (!visibleIds().includes(num)) return;
    if (!(await confirmDiscard())) return;
    if (num === activeTuner) { closeDetails(); return; }
    openDetail(num);
    const row = document.querySelector(`#tuner-list [data-tuner="${num}"]`);
    const top = row.getBoundingClientRect().top;
    if (!wide.matches && (top < 0 || top > window.innerHeight / 2)) row.scrollIntoView({ block: "start" });
  }

  // === Filter row ===============================================================
  function initFilters() {
    heTabs = window.renderHeadendTabs({
      container: $("he-filter-host"), value: filter, all: true,
      onChange: (value) => {
        filter = value;
        window.MipConfig.setHeadendFilter(filter);
        applyFilters();
      },
    });
    const count = Math.max(...HEADENDS.map((h) => window.MipConfig.tunerCount(h)));
    const btn = (n) => `<button type="button" class="btn btn-sm px-0" data-tuner="${n}" aria-pressed="false">${n}</button>`;
    const nums = Array.from({ length: count }, (_, i) => i + 1);
    $("f-tuner").innerHTML = [0, 8].filter((from) => from < count)
      .map((from) => `<div class="btn-group w-100">${nums.slice(from, from + 8).map(btn).join("")}</div>`).join("");

    $("f-freq").addEventListener("input", (e) => {
      colFilter.freq = e.target.value = e.target.value.replace(/[^\d.]/g, "");
      applyFilters();
    });
    // Toggle groups: a click on the pressed button clears the filter.
    for (const key of ["tuner", "pol", "status", "dup"]) {
      $("f-" + key).addEventListener("click", (e) => {
        const value = e.target.closest("button")?.dataset[key];
        if (value === undefined) return;
        colFilter[key] = colFilter[key] === value ? "" : value;
        applyFilters();
      });
    }
    $("f-reset").addEventListener("click", () => { colFilter = { ...NO_FILTERS }; applyFilters(); });
    $("tuner-chiplist").addEventListener("click", (e) => {
      const kind = e.target.closest("[data-clear]")?.dataset.clear;
      if (kind) { colFilter[kind] = ""; applyFilters(); }
    });
  }

  // Label of an active filter in the tag row (the device filter has its own tabs).
  const FILTER_LABEL = {
    tuner: (v) => t("Tuner") + " " + v,
    freq: (v) => v + " MHz",
    pol: (v) => "Pol. " + v,
    status: (v) => t(["Not locked", "Locked", "Off"][v]),
    dup: () => t("Same transponder"),
  };

  // Mirrors the filter state into the button, the controls and the tag row.
  function paintFilters() {
    $("f-freq").value = colFilter.freq;
    for (const key of ["tuner", "pol", "status", "dup"]) {
      $("f-" + key).querySelectorAll("button").forEach((btn) => {
        const on = colFilter[key] === btn.dataset[key];
        btn.setAttribute("aria-pressed", String(on));
        btn.classList.toggle("btn-secondary", on);
      });
    }
    $("f-open").classList.toggle("btn-secondary", filtersOn());
    $("tuner-chiprow").hidden = !filtersOn();
    $("tuner-chiplist").innerHTML = Object.keys(colFilter).filter((k) => colFilter[k] !== "").map((k) =>
      `<span class="tag">${esc(FILTER_LABEL[k](colFilter[k]))}<button type="button" class="btn-close" data-clear="${k}" aria-label="${t("Clear")}"></button></span>`).join("");
    $("tuner-filter-count").textContent = allIds().filter(matchesFilters).length + " " + t("of") + " " + allIds().length;
  }

  function applyFilters() {
    renderTunerList();
    placeDetail();   // the inline detail row was rebuilt away
  }

  // After Apply or a scan. With a filter on, the tuner may have to enter or leave the list.
  function refreshRail(tunerNum) {
    updateRailRow(tunerNum);
    const listed = !!document.querySelector(`#tuner-list [data-tuner="${tunerNum}"]`);
    if (listed === visibleIds().includes(tunerNum)) { paintFilters(); return; }
    const focused = document.activeElement;
    renderTunerList();
    if (wide.matches) return;
    placeDetail();   // the inline detail row was rebuilt away
    if (detail?.contains(focused)) focused.focus({ preventScroll: true });
  }

  // Discard only restores the saved values, the tuner stays open. Without changes
  // the same button reads "Close" in the accordion (labelDiscard) and closes.
  function discardChanges() {
    if (!dirty && !wide.matches) { closeDetails(); return; }
    detail.querySelectorAll(".is-invalid").forEach((el) => el.classList.remove("is-invalid"));
    loadTunerToForm(activeTuner);
    clearDirty();
  }

  async function requestClose() {
    if (await confirmDiscard()) closeDetails();
  }

  // === Frequency validation ======================================================
  // Plausible ranges per input type (MHz):
  //   DVB-S/S2/S2X: 5000…18000 (IF after LNB conversion, before reaching tuner)
  //   DVB-C / DVB-T/T2: 100…1800 (cable/terrestrial RF)
  function freqRange(inputType) {
    return inputType === "DVB-S/S2/S2X"
      ? { min: 5000, max: 18000 }
      : { min: 100, max: 1800 };
  }
  // Sets min / max for the DVB standard. The red border only follows typing and Apply
  // (showInvalid); switching the tuner or a SAT-DB pick clears it.
  function validateFreq(showInvalid) {
    const inp = $("tp-freq");
    const r = freqRange(signalType());
    inp.min = r.min;
    inp.max = r.max;
    const v = parseFloat(inp.value);
    const bad = !!showInvalid && !(v >= r.min && v <= r.max);
    inp.classList.toggle("is-invalid", bad);
    return !bad;
  }

  // === Form event handlers =======================================================
  // Off / On or another DVB standard; the values of the fields stay.
  function onInputSignal() {
    paintSignal(signalType(), signalValue() === "off");
    validateFreq();
    syncFields();
    if ($("jess-freq").readOnly) onJessUb();   // fixed by the UB; an own frequency stays
    mark();
  }
  function onLnbMode() {
    syncFields();
    if (isScrMode($("lnb-mode").value)) onJessUb();
    mark();
  }
  function onJessUb() {
    const ub = parseInt($("jess-ub").value, 10);
    const freq = $("jess-freq");
    const mode = $("lnb-mode").value;
    if (isAxingMode(mode)) {
      // AXING variants derive freq from UB index via 975 + (UB-1)*50 MHz
      freq.value = 975 + (ub - 1) * 50;
    } else if (isSkyMode(mode)) {
      freq.value = SKY_ITALIA_UB_FREQ[ub - 1] || 0;
    } else {
      // unicable-custom: Inverto's default table pre-fills the value but
      // stays editable — other multiswitches may use a different mapping.
      freq.value = INVERTO_UB_FREQ[ub - 1] || freq.value;
    }
    mark();
  }

  // === SAT-DB ====================================================================
  function loadSatDb() {
    if (satDb) return Promise.resolve(satDb);
    return fetch("satdb/sat_db_compressed.json")
      .then((r) => r.json())
      .then((data) => { satDb = data; return data; });
  }
  function satdbFailed() {
    window.showToast(t("SAT database could not be loaded"), { variant: "warning", duration: 5000 });
    window.addLog("warn", "SAT database could not be loaded");
  }
  // Label suffix with the DB date — set on every mounted detail.
  function labelSatdb() {
    loadSatDb().then((data) => {
      const lbl = $("satdb-lookup-label");
      if (!lbl || !data || !data.Date) return;
      lbl.textContent = t("SAT-DB lookup") + " (" + t("Date") + ": " + data.Date.replace(/\./g, "-") + ")";
    }).catch(() => {});
  }

  function buildSatdbOptions() {
    if (satdbBuilt || !satDb || !satDb.Satellites) return;
    satDb.Satellites.forEach((sat) => {
      (sat.Transponders || []).forEach((tp) => {
        const tpLabel = tp.Frequency + " " + tp.Pol.toUpperCase();
        const tpSub = tp.TPName || "";
        const tpVal = sat.SATPrefix + "|" + tp.Frequency + "|" + tp.Pol;
        satdbTpOptions.push({ label: tpLabel, sub: tpSub, value: tpVal, sat, tp });

        (tp.Services || []).forEach((svc) => {
          const svcLabel = svc.Name + (svc.SID ? " (SID " + svc.SID + ")" : "");
          const svcSub = sat.SATPrefix + " " + tp.Frequency + " " + tp.Pol.toUpperCase();
          satdbSvcOptions.push({ label: svcLabel, sub: svcSub, value: tpVal + "|" + svc.SID, sat, tp, svc });
        });
      });
    });
    satdbBuilt = true;
  }

  // 'program' searches the service list and renders it two-line style;
  // 'transponder' searches the transponder list and renders it inline.
  function isSatdbServiceStyle() {
    return satdbMode === "program";
  }
  function getSatdbOpts() {
    return isSatdbServiceStyle() ? satdbSvcOptions : satdbTpOptions;
  }

  function setSatdbMode(mode) {
    satdbMode = mode;
    $("satdb-mode").value = mode;
    clearSatdbSearch();
  }

  function openSatdbMenu() {
    loadSatDb().then(() => {
      if (!detail) return;
      buildSatdbOptions();
      renderSatdbMenu();
      $("satdb-menu").classList.add("show");
    }).catch(satdbFailed);
  }
  function closeSatdbMenu() {
    if (detail) $("satdb-menu").classList.remove("show");
  }
  function clearSatdbSearch() {
    $("satdb-input").value = "";
    closeSatdbMenu();
  }

  function renderSatdbMenu() {
    const filter = ($("satdb-input").value || "").toLowerCase();
    const menu = $("satdb-menu");
    const opts = getSatdbOpts();
    const MAX_PER_GROUP = 20;

    if (!filter) {
      menu.innerHTML = `<span class="dropdown-item-text text-secondary">${t("Type to search...")}</span>`;
      return;
    }
    const matches = opts.filter((o) => {
      if (satdbMode === "transponder") {
        return String(o.tp.Frequency).indexOf(filter) !== -1
          || (o.tp.TPName || "").toLowerCase().indexOf(filter) !== -1;
      }
      // program — name substring, or SID starts-with
      return (o.svc.Name || "").toLowerCase().indexOf(filter) !== -1
        || String(o.svc.SID).indexOf(filter) === 0;
    });
    if (!matches.length) {
      menu.innerHTML = `<span class="dropdown-item-text text-secondary">${t("No matches")}</span>`;
      return;
    }
    // Group by satellite SATPrefix, cap per group, render
    const groups = {};
    matches.forEach((o) => {
      const key = o.sat.SATPrefix;
      if (!groups[key]) groups[key] = [];
      groups[key].push(o);
    });
    menu.innerHTML = Object.keys(groups).map((key) => {
      const items = groups[key], more = items.length - MAX_PER_GROUP;
      return `<h6 class="dropdown-header">${esc(key)}</h6>` + items.slice(0, MAX_PER_GROUP).map((o) => `
        <button type="button" class="dropdown-item text-wrap" data-satdb-pick="${encodeURIComponent(o.value)}">
          <span>${esc(o.label)} <span class="text-secondary">${esc(o.sub)}</span></span>
        </button>`).join("")
        + (more > 0 ? `<span class="dropdown-item-text text-secondary">+ ${more} ${t("more — narrow your search")}</span>` : "");
    }).join("");
  }

  function selectSatdbOption(encodedVal) {
    const val = decodeURIComponent(encodedVal);
    const parts = val.split("|");      // [SATPrefix, Frequency, Pol] (+ optional SID)
    const freq = parseInt(parts[1], 10);
    const pol = parts[2].toUpperCase();

    $("tp-freq").value = freq;
    setRadio("tp-pol", pol === "V" ? "V" : "H");
    formSat = parts[0];
    validateFreq();

    const opts = getSatdbOpts();
    const match = opts.find((o) => o.value === val);
    if (match) $("satdb-input").value = match.label;
    closeSatdbMenu();
    mark();
  }

  // Nearest transponder within ±3 MHz of freq (MHz) + pol. Satellites share
  // frequencies: a known satellite (SATPrefix) is the only one searched.
  function findTransponder(freq, pol, satPrefix) {
    if (!satDb || !satDb.Satellites) return null;
    const polLower = pol.toLowerCase();
    let best = null, bestDiff = 3;
    satDb.Satellites.forEach((sat) => {
      if (satPrefix && sat.SATPrefix !== satPrefix) return;
      sat.Transponders.forEach((tp) => {
        const diff = Math.abs(tp.Frequency - freq);
        if (tp.Pol.toLowerCase() !== polLower || diff > bestDiff || (best && diff === bestDiff)) return;
        best = { sat, tp };
        bestDiff = diff;
      });
    });
    return best;
  }

  // === Signal parameters and programs ============================================
  const TONE = { ok: "success", warn: "warning", err: "danger" };

  function berSeverity(berExp, berMant) {
    if (!berExp) return null;
    const e = parseInt(berExp, 10);
    const m = parseFloat(berMant);
    if (e >= 8) return "ok";
    if (e < 4 || (e === 4 && m > 1)) return "err";
    return "warn";
  }

  // Bar widths come from the measured values; MER spans 0–20 dB on satellite,
  // 20–45 dB on cable/terrestrial (their operating range is much higher).
  const pct = (v) => Math.min(100, Math.max(0, v)).toFixed(0);

  // Level / MER / BER with bars, the other values as a data grid. Without a scan every
  // value shows as "—" with an empty bar, as does one the device does not report.
  function renderSignalPanel(scan) {
    const sig = scan?.signal || {};
    const sat = /^DVB-S/.test(scan?.std || "");
    const hasLevel = Number.isFinite(sig.level), hasMer = Number.isFinite(sig.mer);
    const bar = (label, width, severity, value) => `
      <div class="col-sm-4">
        <div class="d-flex justify-content-between mb-1">
          <span class="text-secondary">${label}</span>
          <span class="font-monospace${severity ? " text-" + TONE[severity] : ""}">${value}</span>
        </div>
        <div class="progress progress-sm" aria-hidden="true"><div class="progress-bar bg-${TONE[severity] || "secondary"}" style="width: ${width}%"></div></div>
      </div>`;
    const item = (label, value) => `
      <div class="datagrid-item"><div class="datagrid-title">${label}</div><div class="datagrid-content font-monospace">${scan ? esc(value) : "—"}</div></div>`;
    $("signal-panel").innerHTML = `
      <div class="row g-3 mb-4">
        ${bar(t("Level"), hasLevel ? pct((sig.level - 30) / 50 * 100) : 0, hasLevel ? window.levelColor(sig.level, signalType()) : null, (hasLevel ? Math.round(sig.level) : "—") + " dBµV")}
        ${bar(t("MER"), !hasMer ? 0 : pct(sat ? sig.mer / 20 * 100 : (sig.mer - 20) / 25 * 100), hasMer ? window.merColor(sig.mer, signalType()) : null, (hasMer ? Math.round(sig.mer) : "—") + " dB")}
        ${bar(t("BER"), sig.berExp ? Math.max(5, 100 - sig.berExp * 12) : 0, berSeverity(sig.berExp, sig.berMant), sig.berExp ? sig.berMant + "e-" + sig.berExp : "—")}
      </div>
      <div class="datagrid">
        ${item(t("Freq"), (sat ? Math.round(sig.lockedFreq || scan?.freq || 0) : sig.lockedFreq || scan?.freq || 0) + " MHz")}
        ${item(t("SR"), (scan?.sr || 0) + " kS/s")}
        ${item(t("Modulation"), scan?.modulation || "—")}
        ${item(t("TSID"), scan?.tsId || 0)}
        ${item(t("ONID"), scan?.onId || 0)}
        ${item(t("TS rate"), (scan?.br || 0).toFixed(1) + " Mbps")}
      </div>`;
  }

  // Program name | Type | Encrypt. variant: "scanning", "lastscan" (tuner off: the
  // programs of the last scan, marked as such) or none.
  function renderProgramsPanel(services, variant) {
    updateProgramsCount(services.length);
    if (!services.length) {
      $("programs-panel").innerHTML = `<div class="text-secondary">${t(variant === "scanning" ? "Waiting for scan…" : "Not scanned")}</div>`;
      return;
    }
    $("programs-panel").innerHTML = (variant === "lastscan" ? `<div class="text-secondary mb-2">${t("Last scan — tuner disabled")}</div>` : "") + `
      <table class="table table-sm table-vcenter mb-0${variant === "lastscan" ? " opacity-50" : ""}">
        <thead><tr><th>${t("Program name")}</th><th>${t("Type")}</th><th>${t("Encrypt")}</th></tr></thead>
        <tbody>${services.map((svc) => {
          const type = window.svcTypeMeta(svc);
          return `<tr><td class="text-break">${esc(svc.name || "")}</td><td class="${type.cls}">${type.label}</td><td>${window.svcCryptCell(svc)}</td></tr>`;
        }).join("")}</tbody>
      </table>`;
  }

  function updateProgramsCount(cnt) { $("programs-count").textContent = cnt; }

  // Scan step beside the buttons; while scanning, Apply is the way to cancel.
  function renderScanProgress(tunerNum) {
    const step = scanSteps[tunerNum];
    show($("scan-progress"), !!step);
    $("scan-progress").textContent = step || "";
    show($("apply-spinner"), !!step);
    const label = $("apply-label");
    label.dataset.i18n = step ? "Cancel" : "Apply and scan";
    label.textContent = t(label.dataset.i18n);
  }
  function setScanStep(tunerNum, text) {
    scanSteps[tunerNum] = text;
    if (tunerNum === activeTuner) renderScanProgress(tunerNum);
  }

  // Signal and program panels of the open tuner; a scan may finish after it was closed.
  function paintTuner(tunerNum) {
    if (!detail || tunerNum !== activeTuner) return;
    renderScanProgress(tunerNum);
    const off = tunerConfigs[tunerNum].inputSignal === "off";
    const scan = scanSteps[tunerNum] ? null : scanOf(tunerNum);
    // Off: no live values, but the stored scan still lists the last known programs.
    renderSignalPanel(off ? null : scan);
    renderProgramsPanel(scan?.services || [], scanSteps[tunerNum] ? "scanning" : off ? "lastscan" : "");
  }

  // === Transponder bitrate =======================================================
  // TS rate in Mbps from the SAT-DB parameters (SR in kS/s), 0 if unknown.
  // DVB-S: QPSK, FEC and Reed-Solomon 188/204. DVB-S2: net bits per symbol of
  // normal frames without pilots (ETSI EN 302 307, BCH and LDPC included).
  const S2_EFF = {
    "QPSK": { "1/4": 0.490243, "1/3": 0.656448, "2/5": 0.789412, "1/2": 0.988858, "3/5": 1.188304, "2/3": 1.322253,
              "3/4": 1.487473, "4/5": 1.587196, "5/6": 1.654663, "8/9": 1.766451, "9/10": 1.788612 },
    "8PSK": { "3/5": 1.779991, "2/3": 1.980636, "3/4": 2.228124, "5/6": 2.478562, "8/9": 2.646012, "9/10": 2.679207 },
    "16APSK": { "2/3": 2.637201, "3/4": 2.966728, "4/5": 3.165623, "5/6": 3.300184, "8/9": 3.523143, "9/10": 3.567342 }
  };
  function transponderRate(tp) {
    const [num, den] = String(tp.FEC || "").split("/").map(Number);
    const eff = tp.DVB === "DVB-S2" ? S2_EFF[tp.PSK]?.[tp.FEC]
      : tp.DVB === "DVB-S" && num && den ? 2 * (num / den) * (188 / 204) : 0;
    return +((tp.SR || 0) / 1000 * (eff || 0)).toFixed(2);
  }

  // === Scan workflow =============================================================
  // The scan of one tuner, without any UI: resolves to { scan, dupSkipped } in the
  // stored shape of mip-tuner-<h>-<n>, or null if nothing locks; rejects if the
  // SAT-DB cannot be loaded. Demo: SAT-DB lookup + simulated signal (mip.mock.js).
  // The device API replaces this function only.
  async function scanTuner(tunerNum, { freq, pol, sat, inputSignal }) {
    const base = { tuner: numOf(tunerNum), scannedAt: new Date().toISOString() };
    if (inputSignal !== "DVB-S/S2/S2X") {
      // SAT-DB only carries satellite transponders: no program list here.
      const lock = window.MIP_MOCK.cableTerrestrialLock(freq, inputSignal);
      return { dupSkipped: [], scan: { ...base, freq, pol: pol || "", std: lock.std, sr: lock.sr, tsId: lock.tsId,
        onId: lock.onId, br: lock.br, modulation: lock.modulation, signal: lock.signal, services: [] } };
    }
    await loadSatDb();
    const result = findTransponder(freq, pol, sat);
    if (!result) return null;
    const tp = result.tp;
    // The SAT-DB occasionally lists a SID twice within one transponder: keep the first.
    const seen = new Set(), dupSkipped = [];
    const services = (tp.Services || []).filter((svc) => {
      if (seen.has(svc.SID)) { dupSkipped.push({ name: svc.Name, sid: svc.SID }); return false; }
      seen.add(svc.SID);
      return true;
    });
    return { dupSkipped, scan: { ...base, freq: tp.Frequency, pol: tp.Pol.toUpperCase(), std: tp.DVB, sr: tp.SR,
      tsId: tp.TSID, onId: tp.ONID, br: transponderRate(tp) || tp.BR, modulation: tp.PSK || tp.Stream || "",
      signal: window.MIP_MOCK.satSignal(tp),
      // Demo LCN of the incoming signal (the SAT-DB has none), used by Include all / Transmodulator.
      services: services.map((svc, i) => {
        const type = svc.ServiceType === "radio" ? "Radio" : "TV";
        return { name: svc.Name, sid: svc.SID, lcn: (numOf(tunerNum) - 1) * 50 + i + 1, type, crypt: svc.Encrypted === "encrypted" ? "CA" : "FTA",
          lang: svc.Lang || "", serviceType: window.MipConfig.toServiceType(type, svc.Resolution || "") };
      }) } };
  }

  // Stores a scan and copies its stream ids onto the tuner config.
  function storeScan(tunerNum, scan) {
    window.safeLocalStorageSet(scanKeyOf(tunerNum), JSON.stringify(scan), tunerTag(tunerNum) + " scan data");
    localStorage.removeItem(noLockKeyOf(tunerNum));
    const tc = cfgOf(tunerNum).tuners[String(numOf(tunerNum))];
    tc.tsId = scan.tsId || 0;
    tc.onId = scan.onId || 0;
    window.MipConfig.save(cfgOf(tunerNum));
  }

  function applyF() {
    if (signalValue() !== "off") {
      if (!validateFreq(true)) {
        const lookup = !$("satdb-lookup").hidden;
        window.showToast(t(lookup ? "Select a program or transponder" : "Frequency out of range for selected input type"), { variant: "warning" });
        $(lookup ? "satdb-input" : "tp-freq").focus();
        return;
      }
      if (!window.checkFields(detail.querySelectorAll("#tuner-config input[type=number]:not(#tp-freq)"))) return;
    }
    clearDirty();
    clearSatdbSearch();

    if (!saveFormToTuner(activeTuner)) return;   // quota toast already shown
    refreshRail(activeTuner);

    if (signalValue() === "off") {
      paintTuner(activeTuner);
      window.showToast(tunerName(activeTuner) + " " + t("disabled"), { variant: "info" });
      window.addLog("info", t("Tuner") + " " + tunerTag(activeTuner) + " " + t("disabled by user"));
      return;
    }
    doScan(activeTuner);
  }

  // Reads the saved config, not the form: the detail may be closed or show
  // another tuner by the time the scan finishes.
  function doScan(tunerNum) {
    const { freq, pol, sat, inputSignal } = tunerConfigs[tunerNum];

    const run = scanRuns[tunerNum] = {};
    const cancelled = () => scanRuns[tunerNum] !== run;
    setScanStep(tunerNum, t("Applying configuration…"));
    paintTuner(tunerNum);
    window.showToast(t("Scanning…"));

    const steps = [
      { text: t("Tuning to") + " " + freq + " MHz " + pol + "…", delay: 600 },
      { text: t("Acquiring signal…"),         delay: 800 },
      { text: t("Reading transport stream…"), delay: 700 },
      { text: t("Parsing program list…"),     delay: 500 },
    ];

    // Returns a Promise that resolves once finishScan has run, so callers
    // (e.g. the post-import auto-scan) can chain off real completion instead
    // of guessing the duration of the chained step setTimeouts.
    return new Promise((resolve) => {
      function runStep(i) {
        if (cancelled()) return resolve();
        if (i < steps.length) {
          setScanStep(tunerNum, steps[i].text);
          setTimeout(() => runStep(i + 1), steps[i].delay);
          return;
        }
        // Without the SAT-DB the scan ends and the last result stays.
        setScanStep(tunerNum, t("Matching transponder…"));
        setTimeout(() => {
          if (cancelled()) return resolve();
          scanTuner(tunerNum, { freq, pol, sat, inputSignal }).then((res) => {
            if (!cancelled()) finishScan(tunerNum, res, freq, pol);
            resolve();
          }, () => {
            if (cancelled()) return resolve();
            delete scanSteps[tunerNum];
            paintTuner(tunerNum);
            satdbFailed();
            resolve();
          });
        }, 400);
      }
      setTimeout(() => runStep(0), 300);
    });
  }

  // The values stay saved and the last scan result stays.
  function cancelScan(tunerNum) {
    delete scanRuns[tunerNum];
    delete scanSteps[tunerNum];
    paintTuner(tunerNum);
    window.showToast(tunerName(tunerNum) + " — " + t("Scan cancelled"), { variant: "info" });
    window.addLog("info", t("Tuner") + " " + tunerTag(tunerNum) + " " + t("Scan cancelled"));
  }

  function finishScan(tunerNum, res, freq, pol) {
    delete scanSteps[tunerNum];
    if (!res) {
      renderNoSignal(tunerNum, freq, pol);
      return;
    }
    const { scan, dupSkipped } = res;
    const sat = /^DVB-S/.test(scan.std || "");
    storeScan(tunerNum, scan);
    paintTuner(tunerNum);
    refreshRail(tunerNum);
    window.updateSystemStatus();

    window.showToast(tunerName(tunerNum) + " — " + t("Locked"), { variant: "success" });
    const tag = t("Tuner") + " " + tunerTag(tunerNum);
    window.addLog("info", tag + " " + t("locked") + " – " + scan.std + " " + scan.freq + " MHz"
      + (sat && scan.pol ? " " + scan.pol : "") + (scan.sr ? " SR " + scan.sr : ""));
    if (sat) window.addLog("info", tag + " – " + scan.services.length + " " + t("programs found"));
    const mer = scan.signal?.mer;
    if (Number.isFinite(mer) && window.merColor(mer, tunerConfigs[tunerNum].inputSignal) !== "ok") window.addLog("warn", tag + " " + t("signal weak") + " – " + t("MER") + " " + mer + " dB");

    if (dupSkipped.length) {
      const names = dupSkipped.map((d) => d.name + " (SID " + d.sid + ")").join(", ");
      window.showToast(tunerName(tunerNum) + " — " + dupSkipped.length + " " + t("duplicate program(s) in SAT-DB skipped"),
        { variant: "warning", duration: 5000 });
      window.addLog("warn", tag + " — " + t("duplicate program(s) in SAT-DB skipped") + ": " + names);
    }
  }

  function renderNoSignal(tunerNum, freq, pol) {
    localStorage.removeItem(scanKeyOf(tunerNum));
    // Mark as scanned-without-lock so the header reads "Not locked" (not "Not scanned").
    window.safeLocalStorageSet(noLockKeyOf(tunerNum), "1", tunerTag(tunerNum) + " no-lock flag");
    paintTuner(tunerNum);
    refreshRail(tunerNum);
    window.updateSystemStatus();
    window.showToast(tunerName(tunerNum) + " — " + t("No signal at") + " " + freq + " MHz", { variant: "error" });
    window.addLog("err", t("Tuner") + " " + tunerTag(tunerNum) + " " + t("not locked") + " – " + freq + " MHz " + pol + " – " + t("no signal"));
  }

  // === Event wiring ==============================================================
  // Per clone: the listeners go away with the node.
  function wireDetail() {
    // Form field change → mark dirty
    ["tp-freq", "lof-low", "lof-high", "jess-freq", "pls-code", "tp-isi", "tp-plp",
     "diseqc-sat"].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener("change", mark);
    });

    detail.querySelectorAll("input[name=lnb-voltage], input[name=tp-pol]").forEach((el) => el.addEventListener("change", () => {
      if (el.name === "tp-pol") formSat = "";
      mark();
    }));

    $("tp-freq").addEventListener("input", () => { formSat = ""; validateFreq(true); });
    // The device takes two decimals (306.25 MHz).
    $("tp-freq").addEventListener("change", (e) => {
      if (e.target.value) e.target.value = Math.round(e.target.value * 100) / 100;
    });
    $("manual-tp").addEventListener("change", (e) => {
      localStorage.setItem(MANUAL_KEY, e.target.checked ? "1" : "0");
      applyEntryMode(signalType() === "DVB-S/S2/S2X", false);
    });

    // Conditional handlers
    $("input-signal").addEventListener("change", onInputSignal);
    $("tuner-on").addEventListener("change", onInputSignal);
    $("lnb-mode").addEventListener("change", onLnbMode);
    $("jess-ub").addEventListener("change", onJessUb);
    $("pls-mode").addEventListener("change", () => { syncFields(); mark(); });

    // SAT-DB search field select
    $("satdb-mode").value = satdbMode;
    $("satdb-mode").addEventListener("change", (e) => setSatdbMode(e.target.value));

    // SAT-DB input
    $("satdb-input").addEventListener("input", openSatdbMenu);
    $("satdb-input").addEventListener("focus", openSatdbMenu);
    // Menu pick (delegated — buttons are re-rendered on every filter)
    $("satdb-menu").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-satdb-pick]");
      if (btn) selectSatdbOption(btn.dataset.satdbPick);
    });

    $("detail-close").addEventListener("click", requestClose);
    $("detail-discard").addEventListener("click", discardChanges);
    $("detail-apply").addEventListener("click", (e) => {
      if (!scanSteps[activeTuner]) applyF();
      else if (e.detail < 2) cancelScan(activeTuner);
    });
  }

  function wireEvents() {
    // Rail row click (event delegation; the inline detail row has no data-tuner).
    $("tuner-table").tHead.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-sort]");
      if (!btn) return;
      railSort = window.cycleSort(railSort, btn.dataset.sort);
      renderTunerList();
      placeDetail();   // the inline detail row was rebuilt away
    });
    $("tuner-list").addEventListener("click", (e) => {
      const row = e.target.closest("[data-tuner]");
      if (row) toggleTuner(parseInt(row.dataset.tuner, 10));
    });
    // Close the SAT-DB menu on outside click
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#satdb-lookup")) closeSatdbMenu();
    });
    wide.addEventListener("change", placeDetail);
  }

  // === Init ======================================================================
  (function init() {
    window.renderSteps($("steps"));

    allIds().forEach((id) => {
      const tc = cfgOf(id).tuners[String(numOf(id))];
      tunerConfigs[id] = JSON.parse(JSON.stringify(tc || window.MipConfig.TUNER_EMPTY));
    });
    initFilters();
    renderTunerList();
    wireEvents();
    // Deep link ?he=H&tuner=N (he defaults to the last used headend).
    const urlTuner = parseInt(new URLSearchParams(window.location.search).get("tuner"), 10);
    if (urlTuner >= 1 && urlTuner <= window.MipConfig.tunerCount(window.MipConfig.current())) {
      const id = runId(window.MipConfig.current(), urlTuner);
      if (!visibleIds().includes(id)) filter = "all", heTabs?.paint("all"), renderTunerList();
      openDetail(id);
    }

    // Auto-scan all enabled tuners after a config import. The redirect from
    // mip.maintenance.js sets ?autoscan=1; we walk enabled tuners sequentially,
    // chaining each step off the previous doScan()'s completion Promise (no
    // wall-clock guess — no overlap if a step delay changes), then continue on
    // to the Overview page so the user lands on the freshly scanned result.
    // Strip the param via replaceState so a reload doesn't re-trigger.
    if (new URLSearchParams(window.location.search).get("autoscan") === "1") {
      // Every headend: an import replaces the whole installation.
      filter = "all";
      heTabs?.paint("all");
      renderTunerList();
      const enabled = allIds().filter((id) => window.MipConfig.isTunerEnabled(numOf(id), hidOf(id)));
      const url = new URL(window.location.href);
      url.searchParams.delete("autoscan");
      window.history.replaceState({}, "", url);
      if (enabled.length) {
        if (window.showToast) {
          window.showToast(t("Scanning") + " " + enabled.length + " " + t("tuner(s)…"), { variant: "info" });
        }
        let idx = 0;
        const runNext = () => {
          if (idx >= enabled.length) {
            window.location.href = "index.html";
            return;
          }
          const num = enabled[idx++];
          openDetail(num);
          doScan(num).then(runNext);
        };
        setTimeout(runNext, 400);
      } else {
        window.location.href = "index.html";
      }
    }
  })();
})();
