/**
 * mip.input.js — Input page (per-tuner config + SAT-DB scan).
 *
 * Tuner state, LNB mode logic, SAT-DB lookup, Apply-and-Scan flow. Master-detail layout:
 * a tuner rail (master) and one clone of #tuner-detail-template for the selected
 * tuner, placed beside the rail (>=64rem) or as a row under the tuner (<64rem).
 *
 * Helpers used (all on window): t, $, escapeHtml, svcName, svcSid,
 * MipConfig, levelColor, merColor, showToast, addLog, updateSystemStatus.
 */
(function () {
  "use strict";

  // Bail when loaded on a non-Input page (shells share script lists).
  if (document.querySelector("[data-page='input']") == null) return;

  const t = window.t;
  const $ = window.$;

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
  const wide = window.matchMedia("(min-width: 63.5rem)");
  // Concrete signal type to show (disabled) while the form's Input-signal
  // select is on "off" — seeded from cfg.lastSignalType on load/tuner-switch,
  // updated live whenever the user picks a real type before Applying. Not
  // part of tunerConfigs: that object is the last-SAVED state (Discard reads
  // it), this is transient form state.
  let formLastSignalType = "DVB-S/S2/S2X";
  let formSat = "";   // satellite (SATPrefix) of the SAT-DB pick; "" = typed by hand, unknown

  // SAT-DB lazy cache + lookup-dropdown state
  let satDb = null;
  let satdbMode = "program";   // 'program' | 'transponder'
  let satdbTpOptions = [];
  let satdbSvcOptions = [];
  let satdbBuilt = false;

  // === Tiny helpers ==============================================================
  // Hide/show via the hidden HTML attribute. Tailwind utility .hidden could be
  // used too, but `hidden` is a single boolean property and side-steps any
  // utility-vs-component cascade ordering concerns.
  function show(el, on) { if (el) el.hidden = !on; }
  // Like show(), but also toggles the native `disabled` state — used for the
  // Tuner-settings <fieldset>s, which stay visible-but-inert (not hidden)
  // when the tuner is off instead of disappearing entirely. `disabled`
  // cascades natively to every descendant form control.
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
    detail?.querySelector(".detail-actions").classList.toggle("is-dirty", on);
    labelDiscard();
  }
  // In the accordion there is no ✕, so the clean state offers "Close".
  function labelDiscard() {
    const btn = detail?.querySelector("#detail-discard");
    if (!btn) return;
    btn.dataset.i18n = !wide.matches && !dirty ? "Close" : "Discard";
    btn.textContent = t(btn.dataset.i18n);
  }
  function mark()       { setDirty(true); }
  function clearDirty() { setDirty(false); }

  // === LNB mode helpers (semantics from CLAUDE.md §6.1) ============================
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

  function populateUb(max) {
    const sel = $("jess-ub");
    const cur = parseInt(sel.value, 10) || 1;
    sel.innerHTML = "";
    for (let i = 1; i <= max; i++) {
      const o = document.createElement("option");
      o.value = i; o.textContent = i;
      sel.appendChild(o);
    }
    sel.value = cur <= max ? cur : 1;
  }
  function populateSatSystem(count) {
    const sel = $("diseqc-sat");
    const cur = parseInt(sel.value, 10) || 1;
    sel.innerHTML = "";
    for (let i = 1; i <= count; i++) {
      const o = document.createElement("option");
      o.value = i; o.textContent = i;
      sel.appendChild(o);
    }
    sel.value = cur <= count ? cur : 1;
  }

  // === Form ↔ in-memory config ==================================================
  // Stored model keeps "off" as an inputSignal value; the form splits it into the
  // #tuner-on buttons (Off / On, state in data-on) + the three-type #input-signal
  // select (type stays put while the tuner is off).
  const signalType = () => $("input-signal").value;

  function paintSignal(type, isOff) {
    const sel = $("input-signal");
    sel.value = type;
    sel.disabled = isOff;
    const group = $("tuner-on");
    group.dataset.on = isOff ? "0" : "1";
    group.querySelectorAll("button").forEach((btn) => {
      const active = btn.dataset.on === group.dataset.on;
      btn.classList.toggle("btn-outline", !active);
      btn.setAttribute("aria-pressed", String(active));
    });
  }

  function signalValue() {
    return $("tuner-on").dataset.on === "1" ? signalType() : "off";
  }
  // Two buttons write the hidden #lnb-voltage (read by readFormConfig).
  function paintLnbVoltage(value) {
    $("lnb-voltage").value = value;
    $("lnb-voltage-join").querySelectorAll("button").forEach((btn) => {
      const active = btn.dataset.v === value;
      btn.classList.toggle("btn-outline", !active);
      btn.setAttribute("aria-pressed", String(active));
    });
  }

  // Two buttons write the hidden #tp-pol; the chosen one is filled.
  function paintPol(value) {
    $("tp-pol").value = value;
    $("tp-pol-join").querySelectorAll("button").forEach((btn) => {
      const active = btn.dataset.v === value;
      btn.classList.toggle("btn-outline", !active);
      btn.setAttribute("aria-pressed", String(active));
    });
  }

  function readFormConfig(saved) {
    const inputSignal = signalValue();
    // A hidden or locked number is not checked by applyF: only a valid one replaces the saved value.
    const int = (id, key) => window.numberInRange($(id)) ? +$(id).value : saved[key];
    return {
      inputSignal,
      // Off preserves whatever concrete type the form last knew about
      // (formLastSignalType, seeded on load/switch); any real type just
      // records itself as its own "last" value.
      lastSignalType: inputSignal !== "off" ? inputSignal : formLastSignalType,
      lofLow:     int("lof-low", "lofLow"),
      lofHigh:    int("lof-high", "lofHigh"),
      lnbMode:    $("lnb-mode").value,
      diseqcSat:  $("diseqc-sat").value,
      jessUb:     parseInt($("jess-ub").value, 10) || 1,
      jessFreq:   int("jess-freq", "jessFreq"),
      lnbVoltage: $("lnb-voltage").value,
      freq:       +$("tp-freq").value || 0,
      pol:        $("tp-pol").value,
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
    // Off is a fourth signal value now (not a separate enabled flag). Off no
    // longer hides the Tuner-settings fieldsets — they stay visible, disabled,
    // showing the tuner's last concrete signal type (cfg.lastSignalType) so
    // re-enabling doesn't lose context; paintTuner still blanks the live
    // signal-monitor panel and shows the Programs panel as a "last scan".
    formLastSignalType = cfg.lastSignalType || "DVB-S/S2/S2X";

    $("lof-low").value     = cfg.lofLow;
    $("lof-high").value    = cfg.lofHigh;
    $("lnb-mode").value    = cfg.lnbMode;
    paintLnbVoltage(cfg.lnbVoltage);
    $("tp-freq").value     = cfg.freq;
    paintPol(cfg.pol);
    formSat = cfg.sat || "";
    $("pls-mode").value    = cfg.plsMode;
    $("pls-code").value    = cfg.plsCode;
    $("pls-code").disabled = cfg.plsMode === "None";
    $("tp-isi").value      = cfg.isi;
    $("tp-plp").value      = cfg.plp != null ? cfg.plp : 0;

    const isOff = cfg.inputSignal === "off";
    const effectiveType = isOff ? formLastSignalType : cfg.inputSignal;
    const isSat = effectiveType === "DVB-S/S2/S2X";
    const isTer = effectiveType === "DVB-T/T2";
    // Transponder/channel parameters hint switches by input signal; off keeps
    // Frequency visible (disabled) but hides the hint text itself — nothing
    // pending to scan for a disabled tuner.
    show($("tp-hint"), !isOff && !isSat);
    // Toggle conditional field groups without triggering mark()
    showField($("lof-field"),         isSat, isOff);
    showField($("lnb-mode-field"),    isSat, isOff);
    showField($("lnb-voltage-field"), isSat, isOff);
    showField($("pls-field"),         isSat, isOff);
    showField($("isi-field"),         isSat, isOff);
    showField($("plp-field"),         isTer, isOff);
    applyEntryMode(isSat, isOff);

    const satCount = satSystemCountForMode(cfg.lnbMode);
    showField($("diseqc-sat-field"), isSat && satCount > 0, isOff);
    if (satCount) {
      populateSatSystem(satCount);
      $("diseqc-sat").value = cfg.diseqcSat;
    }
    const jessVisible = isSat && isScrMode(cfg.lnbMode);
    showField($("jess-field"), jessVisible, isOff);
    if (jessVisible) {
      populateUb(ubCountForMode(cfg.lnbMode));
      $("jess-ub").value = cfg.jessUb;
      $("jess-freq").value = cfg.jessFreq;
      $("jess-freq").readOnly = isAxingMode(cfg.lnbMode) || isSkyMode(cfg.lnbMode);
    }

    // Refresh frequency range + validation for the loaded input type.
    validateFreq();

    // Clear SAT-DB search when switching tuners
    if ($("satdb-input")) $("satdb-input").value = "";
    show($("satdb-clear"), false);
    closeSatdbMenu();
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
    if (window.isLocked(scanOf(tunerNum)?.signal?.status)) return { rank: 1, cls: "badge-success", label: "Locked" };
    return { rank: 0, cls: "badge-error", label: "Not locked" };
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

  function paintSortHeads() {
    document.querySelectorAll("#tuner-table [data-sort]").forEach((btn) => {
      const col = btn.dataset.sort;
      btn.querySelector("[data-sort-ind]").innerHTML = window.sortIndicator(railSort, col);
      const th = btn.closest("th");
      if (railSort.col === col) th.setAttribute("aria-sort", railSort.dir === "asc" ? "ascending" : "descending");
      else th.removeAttribute("aria-sort");
    });
  }
  // One table row per tuner: Device chip · Tuner · Freq. · Pol. · Status badge.
  // Pol. only exists for DVB-S/S2/S2X; Off tuners show dashes.
  function renderTunerList() {
    $("tuner-table").classList.toggle("multi-headend", MULTI);
    const tb = $("tuner-list");
    if (tb) {
      let h = "";
      sortedIds().forEach((i) => {
        h += `
          <tr data-tuner="${i}" class="cursor-pointer" aria-current="false">
            <td>${window.deviceChip(hidOf(i))}</td>
            <td class="text-center font-semibold">${numOf(i)}</td>
            <td class="text-end font-mono" data-tuner-freq>—</td>
            <td class="text-center font-mono" data-tuner-pol>—</td>
            <td class="text-center"><span class="badge badge-soft whitespace-nowrap" data-tuner-status></span></td>
            <td class="text-end"><span class="row-chevron ico ico-muted ico-chevron-down ico-20" aria-hidden="true"></span></td>
          </tr>
        `;
      });
      tb.innerHTML = h || window.emptyRow(6, t("No matches"));
    }
    paintFilters();
    visibleIds().forEach(updateRailRow);
    paintSortHeads();
    markActiveTuner();
  }

  function markActiveTuner() {
    document.querySelectorAll("#tuner-list [data-tuner]").forEach((r) => {
      const isActive = parseInt(r.dataset.tuner, 10) === activeTuner;
      r.setAttribute("aria-current", isActive ? "true" : "false");
    });
  }

  function updateRailRow(tunerNum) {
    const row = document.querySelector(`#tuner-list [data-tuner="${tunerNum}"]`);
    if (!row) return;
    const cfg = tunerConfigs[tunerNum];
    if (!cfg) return;
    const freqEl = row.querySelector("[data-tuner-freq]");
    const polEl = row.querySelector("[data-tuner-pol]");
    const badge = row.querySelector("[data-tuner-status]");
    freqEl.textContent = railFreq(cfg) || "—";
    polEl.textContent = railPol(cfg) || "—";

    // Badge color: disabled = neutral, scanned-Locked = success,
    // anything else = error (enabled tuner without a lock is an error state).
    const { cls, label } = railStatus(tunerNum);
    badge.classList.remove("badge-success", "badge-error");
    if (cls) badge.classList.add(cls);
    badge.textContent = t(label);
  }

  // === Detail open / close / placement ===========================================
  // Puts the clone beside the rail, or into a row under the active tuner.
  // Moving the same node keeps unsaved input across a tablet rotation.
  function placeDetail() {
    const oldRow = document.querySelector("#tuner-list > .inline-detail-row");
    $("detail-empty").hidden = !!detail;
    if (detail) {
      if (wide.matches) {
        $("desktop-detail-container").appendChild(detail);
      } else {
        const row = document.createElement("tr");
        row.className = "inline-detail-row";
        const cell = row.insertCell();
        cell.colSpan = 6;
        cell.appendChild(detail);
        document.querySelector(`#tuner-list [data-tuner="${activeTuner}"]`).after(row);
      }
    }
    oldRow?.remove();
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

  // Rail row click: the active row closes the detail, another row switches.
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
    const btn = (n) => `<button type="button" class="btn btn-sm flex-1 px-0" data-tuner="${n}" aria-pressed="false">${n}</button>`;
    const nums = Array.from({ length: count }, (_, i) => i + 1);
    $("f-tuner").innerHTML = [0, 8].filter((from) => from < count)
      .map((from) => `<div class="flex gap-1">${nums.slice(from, from + 8).map(btn).join("")}</div>`).join("");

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
    $("f-open").addEventListener("click", () => {
      $("tuner-filter-modal").showModal();
      document.activeElement?.blur();   // no button preselected
    });
    const reset = () => {
      colFilter = { ...NO_FILTERS };
      applyFilters();
    };
    $("f-reset").addEventListener("click", reset);
    $("f-modal-reset").addEventListener("click", reset);
  }

  // Mirrors the filter state into the controls and the "x of y" line.
  function paintFilters() {
    const mark = (el, on, cls) => el.classList.toggle(cls, on);
    $("f-freq").value = colFilter.freq;
    mark($("f-freq"), colFilter.freq !== "", "input-info");
    for (const key of ["tuner", "pol", "status", "dup"]) {
      $("f-" + key).querySelectorAll("button").forEach((btn) => {
        const on = colFilter[key] === btn.dataset[key];
        btn.setAttribute("aria-pressed", String(on));
        mark(btn, on, "btn-info");
      });
    }
    mark($("f-open"), filtersOn(), "btn-info");
    mark($("f-open").querySelector(".ico"), filtersOn(), "ico-filter-solid");
    mark($("f-open").querySelector(".ico"), !filtersOn(), "ico-filter");
    $("tuner-filters").hidden = !filtersOn();
    $("tuner-filter-count").textContent = allIds().filter(matchesFilters).length + " " + t("of") + " " + allIds().length + " " + t("tuners");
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
    detail.querySelectorAll(".input-error").forEach((el) => el.classList.remove("input-error"));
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
  // Sets min/max on the input for browser-native validation hint + toggles
  // .input-error class for the project's permanent border tint.
  function freqRange(inputType) {
    return inputType === "DVB-S/S2/S2X"
      ? { min: 5000, max: 18000 }
      : { min: 100, max: 1800 };
  }
  function validateFreq(showInvalid) {
    // Updates min/max so DaisyUI's .validator (browser :user-invalid) tints
    // on user input. The aria-invalid escape hatch only fires when
    // showInvalid=true (input event, apply) — programmatic paths (tuner
    // switch, input-signal change, SAT-DB pick) just refresh the range and
    // clear any stale invalid state so they don't distract from SAT-DB lookup.
    const inp = $("tp-freq");
    if (!inp) return;
    const r = freqRange(signalType());
    inp.min = r.min;
    inp.max = r.max;
    if (!showInvalid) {
      inp.removeAttribute("aria-invalid");
      return;
    }
    const raw = inp.value.trim();
    const v = +raw;
    const invalid = raw === "" || !isFinite(v) || v < r.min || v > r.max;
    if (invalid) inp.setAttribute("aria-invalid", "true");
    else inp.removeAttribute("aria-invalid");
  }

  // === Form event handlers =======================================================
  // Handles both the type/off switch (was onInputType) and the former
  // onTunerEnabled — Off is a fourth signal value now, not a separate enabled
  // flag. Off keeps every fieldset visible (disabled) instead of hiding it,
  // using formLastSignalType (the last concrete type picked in this form
  // session) to decide isSat/isTer; only the hint text hides outright.
  function onInputSignal() {
    const isOff = signalValue() === "off";
    paintSignal(signalType(), isOff);
    formLastSignalType = signalType();
    const effectiveType = formLastSignalType;
    const isSat = effectiveType === "DVB-S/S2/S2X";
    const isTer = effectiveType === "DVB-T/T2";
    validateFreq();
    show($("tp-hint"), !isOff && !isSat);
    showField($("lof-field"),         isSat, isOff);
    showField($("lnb-mode-field"),    isSat, isOff);
    showField($("lnb-voltage-field"), isSat, isOff);
    showField($("pls-field"),         isSat, isOff);
    showField($("isi-field"),         isSat, isOff);
    showField($("plp-field"),         isTer, isOff);
    applyEntryMode(isSat, isOff);
    if (!isSat) {
      showField($("diseqc-sat-field"), false, false);
      showField($("jess-field"),       false, false);
    } else if (!isOff) {
      // Live, real selection — recompute via the normal lnb-mode handler
      // (populates dropdowns + the jess-freq formula). It only toggles
      // `hidden`, so clear any stale `disabled` left over from a prior off
      // state explicitly.
      onLnbMode();
      const dEl = $("diseqc-sat-field"); if (dEl) dEl.disabled = false;
      const jEl = $("jess-field");       if (jEl) jEl.disabled = false;
    } else {
      // Off, last type was satellite — mirror loadTunerToForm: show the
      // LNB-cascade fields disabled with their stored values, no live
      // formula recompute (nothing changed, just re-displaying).
      const satCount = satSystemCountForMode($("lnb-mode").value);
      showField($("diseqc-sat-field"), satCount > 0, true);
      if (satCount) populateSatSystem(satCount);
      const jessVisible = isScrMode($("lnb-mode").value);
      showField($("jess-field"), jessVisible, true);
      if (jessVisible) populateUb(ubCountForMode($("lnb-mode").value));
    }
    mark();
  }
  function onLnbMode() {
    const v = $("lnb-mode").value;
    const satCount = satSystemCountForMode(v);
    show($("diseqc-sat-field"), satCount > 0);
    if (satCount) populateSatSystem(satCount);
    const jessVisible = isScrMode(v);
    show($("jess-field"), jessVisible);
    if (jessVisible) {
      populateUb(ubCountForMode(v));
      onJessUb();
    }
    mark();
  }
  function onJessUb() {
    const ub = parseInt($("jess-ub").value, 10);
    const freq = $("jess-freq");
    const mode = $("lnb-mode").value;
    if (isAxingMode(mode)) {
      // AXING variants derive freq from UB index via 975 + (UB-1)*50 MHz
      freq.value = 975 + (ub - 1) * 50;
      freq.readOnly = true;
    } else if (isSkyMode(mode)) {
      freq.value = SKY_ITALIA_UB_FREQ[ub - 1] || 0;
      freq.readOnly = true;
    } else {
      // unicable-custom: Inverto's default table pre-fills the value but
      // stays editable — other multiswitches may use a different mapping.
      freq.value = INVERTO_UB_FREQ[ub - 1] || freq.value;
      freq.readOnly = false;
    }
    mark();
  }
  function onPlsMode() {
    $("pls-code").disabled = $("pls-mode").value === "None";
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
    const select = $("satdb-mode");
    if (select) select.value = mode;
    $("satdb-input").value = "";
    show($("satdb-clear"), false);
    closeSatdbMenu();
  }

  function openSatdbMenu() {
    loadSatDb().then(() => {
      if (!detail) return;
      buildSatdbOptions();
      renderSatdbMenu();
      show($("satdb-menu"), true);
    }).catch(satdbFailed);
  }
  function closeSatdbMenu() {
    show($("satdb-menu"), false);
  }
  function filterSatdb() {
    const val = $("satdb-input").value;
    show($("satdb-clear"), !!val);
    renderSatdbMenu();
  }
  function clearSatdbSearch() {
    $("satdb-input").value = "";
    show($("satdb-clear"), false);
    closeSatdbMenu();
  }

  function renderSatdbMenu() {
    const filter = ($("satdb-input").value || "").toLowerCase();
    const menu = $("satdb-menu");
    const opts = getSatdbOpts();
    const MAX_PER_GROUP = 20;

    if (!filter) {
      menu.innerHTML = `<div class="px-3 py-2 text-sm text-base-content/70 italic">${t("Type to search...")}</div>`;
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
      menu.innerHTML = `<div class="px-3 py-2 text-sm text-base-content/70 italic">${t("No matches")}</div>`;
      return;
    }
    // Group by satellite SATPrefix, cap per group, render
    const groups = {};
    matches.forEach((o) => {
      const key = o.sat.SATPrefix;
      if (!groups[key]) groups[key] = [];
      groups[key].push(o);
    });
    let html = "";
    Object.keys(groups).forEach((key) => {
      const items = groups[key];
      html += `<div class="px-3 py-2 text-sm text-base-content/70 bg-base-300">${window.escapeHtml(key)}</div>`;
      items.slice(0, MAX_PER_GROUP).forEach((o) => {
        html += `
          <button type="button" data-satdb-pick="${encodeURIComponent(o.value)}"
                  class="block w-full text-left px-3 py-2 text-sm hover:bg-primary/10 border-b border-divider last:border-0">
            ${isSatdbServiceStyle()
              ? `<div class="font-medium">${window.escapeHtml(o.label)}</div>
                 <div class="text-xs text-base-content/70">${window.escapeHtml(o.sub)}</div>`
              : `<span class="font-medium">${window.escapeHtml(o.label)}</span>
                 <span class="font-medium text-base-content/70 ml-1">${window.escapeHtml(o.sub)}</span>`}
          </button>
        `;
      });
      if (items.length > MAX_PER_GROUP) {
        html += `<div class="px-3 py-1 text-xs italic text-base-content/70">+ ${items.length - MAX_PER_GROUP} ${t("more — narrow your search")}</div>`;
      }
    });
    menu.innerHTML = html;
  }

  function selectSatdbOption(encodedVal) {
    const val = decodeURIComponent(encodedVal);
    const parts = val.split("|");      // [SATPrefix, Frequency, Pol] (+ optional SID)
    const freq = parseInt(parts[1], 10);
    const pol = parts[2].toUpperCase();

    $("tp-freq").value = freq;
    paintPol(pol === "V" ? "V" : "H");
    formSat = parts[0];
    // Programmatic .value assignment doesn't fire the input event, so the
    // validator wired to it (validateFreq) doesn't auto-reevaluate. Drive
    // it manually so a stale aria-invalid="true" (from a previous invalid
    // typed entry) gets cleared once the SAT-DB-picked value is in.
    validateFreq();

    const opts = getSatdbOpts();
    const match = opts.find((o) => o.value === val);
    if (match) {
      $("satdb-input").value = match.label;
      show($("satdb-clear"), true);
    }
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

  // === Drawer-right: signal monitor + services ===================================
  // Map severity (ok | warn | err) to the status text utilities.
  const TXT = { ok: "text-success", warn: "text-warning", err: "text-error" };

  function berSeverity(berExp, berMant) {
    if (!berExp) return null;
    const e = parseInt(berExp, 10);
    const m = parseFloat(berMant);
    if (e >= 8) return "ok";
    if (e < 4 || (e === 4 && m > 1)) return "err";
    return "warn";
  }

  function tbar(pct, severity) {
    const bg = severity ? `var(--color-${severity === "ok" ? "success" : severity === "warn" ? "warning" : "error"})` : "var(--color-base-300)";
    return `
      <div class="h-2 rounded-full bg-base-300 overflow-hidden">
        <div class="h-full transition-[width] duration-300" style="width:${pct}%; background:${bg}"></div>
      </div>
    `;
  }

  // Wraps the inner rows in a DaisyUI table with three columns:
  // label (6rem) | bar (or empty) | value (right-aligned, mono).
  function signalTable(rows) {
    return `
      <table class="table table-narrow table-flat table-fixed">
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  // Two tables — Level/MER/BER + the rest — via .signal-params-grid (stacked
  // by default, 2 columns from 64rem/1024px, each capped at 20rem so the
  // bars don't run needlessly wide).
  function signalTables(barRows, restRows) {
    return `
      <div class="signal-params-grid">
        ${signalTable(barRows)}
        ${signalTable(restRows)}
      </div>
    `;
  }

  function renderSignalMonitorEmpty(variant) {
    // variant 'disabled' → faded values; default → muted "no data"
    const cls = variant === "disabled" ? "text-base-content/40" : "text-base-content/70";
    const row = (label, v) => `
      <tr>
        <td class="w-24">${label}</td>
        <td></td>
        <td class="${cls} font-mono text-right w-24">${v}</td>
      </tr>
    `;
    const barRow = (label, v) => `
      <tr>
        <td class="w-24">${label}</td>
        <td class="w-full">${tbar(0, null)}</td>
        <td class="${cls} font-mono text-right w-24">${v}</td>
      </tr>
    `;
    return signalTables(`
      ${barRow(t("Level"), "— dBµV")}
      ${barRow(t("MER"), "— dB")}
      ${barRow(t("BER"), "—")}
    `, `
      ${row(t("TS rate"), "—")}
      ${row(t("SR"), "—")}
      ${row(t("Modulation"), "—")}
      ${row(t("TSID"), "—")}
      ${row(t("ONID"), "—")}
    `);
  }

  // Bar widths come from the measured values; MER spans 0–20 dB on satellite,
  // 20–45 dB on cable/terrestrial (their operating range is much higher).
  const pct = (v) => Math.min(100, Math.max(0, v)).toFixed(0);
  function renderSignalMonitorPanel(scan) {
    const sig = scan.signal || {};
    const inputSignal = $("input-signal") ? signalType() : "DVB-S/S2/S2X";
    const sat = /^DVB-S/.test(scan.std || "");
    // A value the device does not report shows as "—" with an empty bar.
    const hasLevel = Number.isFinite(sig.level), hasMer = Number.isFinite(sig.mer);
    const lSev = hasLevel ? window.levelColor(sig.level, inputSignal) : null;
    const cSev = hasMer ? window.merColor(sig.mer, inputSignal) : null;
    const bSev = berSeverity(sig.berExp, sig.berMant);
    const levelPct = hasLevel ? pct((sig.level - 30) / 50 * 100) : 0;
    const merPct = !hasMer ? 0 : pct(sat ? sig.mer / 20 * 100 : (sig.mer - 20) / 25 * 100);
    const berPct = sig.berExp ? Math.max(5, 100 - sig.berExp * 12) : 0;

    const [lCls, cCls, bCls] = [lSev, cSev, bSev].map((sev) => TXT[sev] || "text-base-content/70");

    const barRow = (label, pct, severity, valCls, valText) => `
      <tr>
        <td class="w-24">${label}</td>
        <td class="w-full">${tbar(pct, severity)}</td>
        <td class="${valCls} font-mono text-right w-24">${valText}</td>
      </tr>
    `;
    const row = (label, valCls, valText) => `
      <tr>
        <td class="w-24">${label}</td>
        <td></td>
        <td class="${valCls || ""} font-mono text-right w-24">${valText}</td>
      </tr>
    `;

    return signalTables(`
      ${barRow(t("Level"), levelPct, lSev, lCls, (hasLevel ? Math.round(sig.level) : "—") + " dBµV")}
      ${barRow(t("MER"),   merPct,   cSev, cCls, (hasMer ? Math.round(sig.mer) : "—") + " dB")}
      ${barRow(t("BER"),   berPct,   bSev, bCls, sig.berExp ? sig.berMant + "e-" + sig.berExp : "—")}
    `, `
      ${row(t("Freq"),     "", (sat ? Math.round(sig.lockedFreq || scan.freq || 0) : sig.lockedFreq || scan.freq || 0) + " MHz")}
      ${row(t("SR"),       "", (scan.sr || 0) + " kS/s")}
      ${row(t("Modulation"), "", scan.modulation || "—")}
      ${row(t("TSID"),    "", scan.tsId || 0)}
      ${row(t("ONID"),    "", scan.onId || 0)}
      ${row(t("TS rate"),  "", (scan.br || 0).toFixed(1) + " Mbps")}
    `);
  }

  // Signal parameters panel (max 20rem). A scan → its values, else the
  // dashed empty/disabled template.
  function renderSignalPanel(scan, variant) {
    const host = $("signal-panel");
    if (!host) return;
    host.innerHTML = scan ? renderSignalMonitorPanel(scan) : renderSignalMonitorEmpty(variant);
  }

  // Programs panel — 3-column table: Program name | Type | Encryption.
  // Type/CA use the shared svcTypeMeta/svcCryptMeta color coding (same as the
  // TS-Processing grid), just split into their own columns instead of a sub-line.
  function renderProgramsPanel(services, variant) {
    const host = $("programs-panel");
    if (!host) return;
    const cnt = services ? services.length : 0;
    let body;
    if (variant === "scanning") {
      body = `<div class="text-sm text-base-content/70 italic">${t("Waiting for scan…")}</div>`;
    } else if (!cnt) {
      body = `<div class="text-sm text-base-content/70 italic">${t("Not scanned")}</div>`;
    } else {
      // Off tuners fall through here too, fed from the raw scan cache (see
      // paintTuner) rather than cfg.services (which stays cleared for
      // routing purposes) — flag it so it doesn't read as live data.
      const note = variant === "lastscan"
        ? `<div class="text-sm text-base-content/60 italic mb-2">${t("Last scan — tuner disabled")}</div>`
        : "";
      const rows = services.map((svc) => {
        const name = window.escapeHtml(svc.name || "");
        const tm = window.svcTypeMeta(svc);
        return `
          <tr>
            <td>${name}</td>
            <td class="${tm.cls}">${tm.label}</td>
            <td>${window.svcCryptCell(svc)}</td>
          </tr>
        `;
      }).join("");
      const tableCls = variant === "lastscan" ? "table table-narrow table-flat opacity-50" : "table table-narrow table-flat";
      body = note + `
        <table class="${tableCls}">
          <thead>
            <tr>
              <th>${t("Program name")}</th>
              <th>${t("Type")}</th>
              <th>${t("Encrypt")}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      `;
    }
    host.innerHTML = body;
  }

  function updateProgramsCount(cnt) {
    const el = $("programs-count");
    if (el) el.textContent = cnt;
  }

  // Scan-progress strip and Apply / Cancel — shown while this tuner scans.
  function renderScanProgress(tunerNum) {
    const step = scanSteps[tunerNum];
    show($("scan-progress"), !!step);
    if (step) detail.querySelector("[data-scan-step]").textContent = step;
    // While scanning, Apply is the way to cancel.
    const btn = $("detail-apply"), label = btn.querySelector("[data-apply-label]");
    btn.querySelector("[data-apply-icon]").hidden = !step;
    label.dataset.i18n = step ? "Cancel" : "Apply and scan";
    label.textContent = t(label.dataset.i18n);
  }
  function setScanStep(tunerNum, text) {
    scanSteps[tunerNum] = text;
    if (tunerNum === activeTuner) renderScanProgress(tunerNum);
  }

  // Central paint: updates the signal + programs panels for the given tuner.
  // Variant resolution: scanning > disabled > stored scan > empty.
  function paintTuner(tunerNum) {
    // Only the open tuner has panels — a scan may finish after close/switch.
    if (!detail || tunerNum !== activeTuner) return;
    const cfg = tunerConfigs[tunerNum] || {};

    renderScanProgress(tunerNum);
    if (scanSteps[tunerNum]) {
      renderSignalPanel(null, "empty");
      renderProgramsPanel(null, "scanning");
      updateProgramsCount(0);
      return;
    }

    // An off tuner blanks the live signal-monitor panel; the Tuner-settings
    // fieldsets stay visible/disabled instead (see onInputSignal/loadTunerToForm).
    // The Programs panel isn't blanked though — cfg.services is cleared for
    // routing purposes (buildServicesFromScan, mip.config.js), but the raw
    // mip-tuner-N scan cache survives untouched, so the last-known program
    // list can still be shown, flagged as a "last scan" snapshot.
    if (cfg.inputSignal === "off") {
      renderSignalPanel(null, "disabled");
      const lastServices = scanOf(tunerNum)?.services || null;
      renderProgramsPanel(lastServices, lastServices && lastServices.length ? "lastscan" : "empty");
      updateProgramsCount(lastServices ? lastServices.length : 0);
      return;
    }

    const scan = scanOf(tunerNum);
    const variant = scan ? "ok" : "empty";
    const services = scan?.services || [];
    renderSignalPanel(scan, variant);
    renderProgramsPanel(services, variant);
    updateProgramsCount(services.length);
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
      validateFreq(true);
      if ($("tp-freq").getAttribute("aria-invalid") === "true") {
        const lookup = !$("satdb-lookup").hidden;
        if (window.showToast) window.showToast(t(lookup ? "Select a program or transponder" : "Frequency out of range for selected input type"), { variant: "warning" });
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
      if (window.showToast) window.showToast(tunerName(activeTuner) + " " + t("disabled"), { variant: "info" });
      if (window.addLog) window.addLog("info", t("Tuner") + " " + tunerTag(activeTuner) + " " + t("disabled by user"));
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
    if (typeof window.showToast === "function") {
      window.showToast(t("Scanning…"), { variant: "info" });
    }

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

    $("lnb-voltage-join").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-v]");
      if (!btn || btn.dataset.v === $("lnb-voltage").value) return;
      paintLnbVoltage(btn.dataset.v);
      mark();
    });

    $("tp-pol-join").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-v]");
      if (!btn || btn.dataset.v === $("tp-pol").value) return;
      paintPol(btn.dataset.v);
      formSat = "";
      mark();
    });

    // Live frequency validation — re-check on every keystroke so the
    // input-error border shows up immediately when the user types an
    // out-of-range value.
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
    $("tuner-on").addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn || btn.dataset.on === $("tuner-on").dataset.on) return;
      paintSignal(signalType(), btn.dataset.on === "0");
      onInputSignal();
    });
    $("lnb-mode").addEventListener("change", onLnbMode);
    $("jess-ub").addEventListener("change", onJessUb);
    $("pls-mode").addEventListener("change", () => { onPlsMode(); mark(); });

    // SAT-DB search field select
    $("satdb-mode").value = satdbMode;
    $("satdb-mode").addEventListener("change", (e) => setSatdbMode(e.target.value));

    // SAT-DB input
    $("satdb-input").addEventListener("input", filterSatdb);
    $("satdb-input").addEventListener("focus", openSatdbMenu);
    $("satdb-clear").addEventListener("click", clearSatdbSearch);
    // Menu pick (delegated — buttons are re-rendered on every filter)
    $("satdb-menu").addEventListener("mousedown", (e) => {
      const btn = e.target.closest("[data-satdb-pick]");
      if (!btn) return;
      e.preventDefault();
      selectSatdbOption(btn.dataset.satdbPick);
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
    // Prev/next step tile — Input is the first Config step, forward-only.
    if (window.renderStepNav) {
      window.renderStepNav({
        container: $("main-content"),
        forward: [{ label: "Select programs", href: "tsprocessing.html" }],
      });
    }

    // Shared configuration tab strip. Input has no in-page sub-sections, so no
    // onChange — every tab click other than "Input" is a cross-page navigation.
    // variant "box": same tabs-box strip as the bottom quick-nav on TS
    // Processing, just top-only here (Input has no long-scroll table).
    if (window.renderConfigTabs) {
      window.renderConfigTabs({ container: document.querySelector("[data-tabs-host]"), variant: "box" });
    }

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
