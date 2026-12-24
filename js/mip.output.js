/**
 * mip.output.js — Output IP page for MIP v5.
 *
 * Renders the SPTS or MPTS streams table depending on cfg.output.tstype.
 * SPTS detail opens as a row under the program (#spts-detail-template). MPTS rows are
 * expandable: clicking the M{id} cell toggles a read-only detail showing fill
 * rate, alias, TSID/ONID and the contained programs; the editable output
 * fields (checkbox/IP/port/proto/rate/bitrate) stay in the row. Assignment +
 * alias editing live in TS-Processing (Processing page, MPTS panel).
 *
 * Bulk control is a tri-state Check-All in the Enabled header. The
 * destination IP is a single <input>, validated against 224.0.0.0/4 plus the
 * well-known unusable addresses.
 */
(function () {
  "use strict";

  if (document.querySelector("[data-page='output']") == null) return;

  const t = window.t;
  const $ = window.$;
  const MipConfig = window.MipConfig;

  // === State ========================================================
  // All devices on one page. Tuners and modulators are addressed by a running id.
  const { runId, hidOf, numOf } = MipConfig;
  const HEADENDS = MipConfig.headends();
  const MULTI = HEADENDS.length > 1;
  const CFGS = {};
  HEADENDS.forEach((h) => { CFGS[h] = MipConfig.buildServicesFromScan(MipConfig.load(h)); });
  const modeOfHeadend = (h) => CFGS[h].output.tstype;
  const ALL_TUNERS = HEADENDS.flatMap((h) =>
    MipConfig.loadTuners(h).map((tn) => ({ n: runId(h, tn.n), hid: h })));
  const TUNERS = ALL_TUNERS.filter((tn) => modeOfHeadend(tn.hid) === "spts");
  const svcsOf = (id) => CFGS[hidOf(id)].services[numOf(id)] || [];
  // Modulators of all MPTS headends; `uid` is non-enumerable so it is never saved.
  const MPTS = HEADENDS.filter((h) => modeOfHeadend(h) === "mpts").flatMap((h) =>
    CFGS[h].mpts.map((m) => Object.defineProperty(m, "uid", { value: runId(h, m.id), configurable: true })));
  // Headend filter: "all" or an id (shared with the Input page).
  let heFilter = MipConfig.headendFilter();
  const inView = (h) => heFilter === "all" || heFilter === h;
  const hasSpts = () => HEADENDS.some((h) => inView(h) && modeOfHeadend(h) === "spts");
  const hasMpts = () => HEADENDS.some((h) => inView(h) && modeOfHeadend(h) === "mpts");
  const mptsView = () => MPTS.filter((m) => inView(hidOf(m.uid)));
  const mptsName = (id) => (MULTI ? window.headendTag(hidOf(id)) + " " : "") + "M" + numOf(id);
  const headendBadge = (h) => MULTI ? `<span class="badge badge-ghost badge-sm">${window.headendTag(h)}</span>` : "";
  let sptsSort = { col: null, dir: null };  // 'name'|'ip'|'lcn'|null — Port/Output mode aren't sortable
  let ovNameSearch = ""; // SPTS service-name search filter, lowercased
  // SPTS filter bar (mirrors TS-Processing's Programs-tab filter — Type/
  // Encryption/4th-block — with Encryption swapped for Output mode and the
  // 4th block repurposed as a destination-status filter).
  let ovTypeFilter = "all"; // 'all'|'TV'|'Radio'|'Data'
  let ovModeFilter = "all"; // 'all'|'off'|'UDP'|'RTP'
  let ovDestFilter = "all"; // 'all'|'missing'|'duplicate'
  let ovNameFilter = "all"; // 'all'|'duplicate' — program names that occur more than once
  let mptsSelected = null;   // modulator open in the detail (running id), none on load
  let detail = null;         // the mounted clone of #mpts-detail-template, or null
  let mptsSnap = null;       // saved state of the open modulator (detail Discard)
  let sptsOpen = null;       // "tunerId_sid" of the open program
  let sptsDetail = null;     // the mounted clone of #spts-detail-template
  const wide = window.matchMedia("(min-width: 63.5rem)");      // MPTS: detail beside the rail
  const sptsWide = window.matchMedia("(min-width: 48rem)");  // SPTS: table with inline fields
  let dirty = false;
  let actionBar = null;
  // Per-row change snapshot (SPTS only) — drives the left warning-accent on
  // rows with an unsaved ip/port/output-mode edit, same visual as TS-Processing's
  // rowDirty() (mip.processing.js). Taken at init and after each Apply.
  let _sptsSnap = null;
  let _sptsSaved = null;  // the same fields as stored, for Discard
  // Active sub-section. LCN moved to Processing — this page only has "streams"
  // now. Initial value gets overwritten by renderConfigTabs() based on ?sec=.
  let currentSec = "streams";
  // Transient SPTS row selection — pure UI multi-pick, NOT persisted, untouched
  // by Apply/Discard model state. Keys "T{n}_{sid}". The target set of Quick settings.
  // Mirrors Processing's MPTS/LCN selection pattern (mip.processing.js).
  const sptsSelection = new Set();
  let sptsLastPick = null;  // {tN, sid} anchor for shift-range

  // Writes only the headends whose streams or modulators changed. The mode is
  // per headend, so SPTS rows (table foot) and modulators (detail) never mix.
  const headendState = (h) => JSON.stringify([CFGS[h].services, CFGS[h].mpts]);
  const saved = {};
  HEADENDS.forEach((h) => { saved[h] = headendState(h); });
  function saveConfig(mode) {
    return HEADENDS.filter((h) => modeOfHeadend(h) === mode && headendState(h) !== saved[h]).every((h) => {
      if (!MipConfig.save(CFGS[h])) return false;
      saved[h] = headendState(h);
      return true;
    });
  }
  function mark() {
    if (dirty) return;
    dirty = true;
    if (actionBar) actionBar.markDirty();
  }

  function getService(tN, sid) {
    return svcsOf(tN).find((s) => s.id === +sid);
  }

  function sptsRowSnap(s) {
    return JSON.stringify({ ip: s.ip || "", po: s.port || 0, on: !!s.streamOn, pr: s.proto || "UDP" });
  }
  function takeSptsSnapshot() {
    _sptsSnap = {};
    _sptsSaved = new Map();
    TUNERS.forEach((tu) => svcsOf(tu.n).forEach((s) => {
      _sptsSnap[sptsSelKey(tu.n, s.id)] = sptsRowSnap(s);
      _sptsSaved.set(s, { ip: s.ip, port: s.port, proto: s.proto, streamOn: s.streamOn });
    }));
  }
  function sptsRowDirty(tN, sid) {
    if (!_sptsSnap) return false;
    const base = _sptsSnap[sptsSelKey(tN, sid)];
    if (base === undefined) return false;
    const s = getService(tN, sid);
    return !!s && base !== sptsRowSnap(s);
  }

  // === Validation ===================================================
  // isValidDestIp / isValidPort / findDuplicates were hoisted to mip.shell.js
  // (window.*) so the Processing page shares the same validation. Call them via
  // window.isValidDestIp / window.isValidPort / window.findDuplicates.

  // === Live validate / dup-detect on input ==========================
  // Both out-of-range and duplicate IPs are marked as input-error (red border)
  // — both block apply via applyF's input-error selector. The model is only
  // updated on onchange via isValid* guard — invalid edits stay in the DOM
  // with red border but never reach CFG, so the last valid value is preserved
  // if the user blurs away.
  window.ovValidateIp = function (el) {
    // Empty is allowed (= "not yet assigned"); only mark out-of-range destination
    // addresses as error. checkDestDuplicates handles dup-marking separately.
    const v = el.value.trim();
    el.classList.toggle("input-error", v !== "" && !window.isValidDestIp(v));
    checkDestDuplicates();
  };
  window.ovValidatePort = function (el) {
    const v = el.value.trim();
    el.classList.toggle("input-error", v !== "" && !window.isValidPort(v));
  };
  window.ovValidateSrcPort = function (el) {
    // Source port range 1000–65535. Empty is allowed — falls back to the
    // 1000 default on commit.
    const v = el.value.trim();
    const n = +v;
    el.classList.toggle("input-error", v !== "" && (!Number.isInteger(n) || n < 1000 || n > 65535));
  };
  // Constant rate of a modulator, in Mbps.
  const isValidRate = (v) => String(v).trim() !== "" && isFinite(v) && +v > 0;
  // Destinations share one network, so every headend counts, visible or not.
  const destCounts = (skip) => window.destCounts(Object.values(CFGS), skip);
  function checkDestDuplicates() {
    checkSptsDuplicates();
    checkMptsDuplicates();
  }
  function checkSptsDuplicates() {
      // Flat table: every row's dest field is in the DOM. Recompute the
      // ip:port conflict set from live input values (not just the model) so
      // an in-progress edit is reflected immediately, then mark every row.
      // Table rows (wide) or the open detail (compact); other programs come
      // from the model.
      const rows = [...document.querySelectorAll("#ov-streams-tbody [data-spts]")]
        .filter((el) => el.querySelector("[data-ov-mode]"));
      const programOf = (row) => getService(...row.dataset.spts.split("_").map(Number));
      const counts = destCounts(new Set(rows.map(programOf)));
      const keys = new Map();
      rows.forEach((row) => {
        const modeEl = row.querySelector("[data-ov-mode]");
        if (!modeEl || modeEl.value === "off") return;   // off rows can't conflict
        const ipEl = row.querySelector("[data-ov-dest]");
        const portEl = row.querySelector("[data-ov-port]");
        const ip = ipEl ? ipEl.value.trim() : "";
        const port = portEl ? portEl.value.trim() : "";
        if (!ip || !window.isValidDestIp(ip) || !port || !window.isValidPort(port)) return;
        const key = window.destKey({ ip, port: +port });
        keys.set(row, key);
        counts[key] = (counts[key] || 0) + 1;
      });
      // A shared destination is informational only (input-warning) — duplicate
      // multicast addresses are legitimate and stay switchable/applyable;
      // only a genuinely malformed IP blocks apply (input-error).
      rows.forEach((row) => {
        const ipEl = row.querySelector("[data-ov-dest]");
        const portEl = row.querySelector("[data-ov-port]");
        const conflict = counts[keys.get(row)] > 1;
        const v = ipEl ? ipEl.value.trim() : "";
        const rangeBad = v !== "" && !window.isValidDestIp(v);
        if (ipEl) {
          ipEl.classList.toggle("input-error", rangeBad);
          ipEl.classList.toggle("input-warning", !rangeBad && conflict);
          ipEl.title = conflict ? t("Duplicate destination") : "";
        }
        if (portEl) portEl.classList.toggle("input-warning", conflict);
      });
  }
  function checkMptsDuplicates() {
    // The fields of the open detail. A range-invalid IP blocks apply
    // (input-error); a destination shared with another active modulator or SPTS
    // stream is informational only (input-warning) — duplicate multicast
    // addresses are legitimate. Off modulators can't conflict — they don't emit.
    const inp = document.querySelector("#ov-mgrid [data-ov-dest]");
    const m = MPTS.find((x) => x.uid === mptsSelected);
    if (!inp || !m) return;
    const v = inp.value.trim();
    const isDup = m.active !== false && destCounts(new Set([m]))[window.destKey({ ip: v, port: m.port })] > 0;
    const isInvalidRange = !!v && !window.isValidDestIp(v);
    inp.classList.toggle("input-error", isInvalidRange);
    inp.classList.toggle("input-warning", !isInvalidRange && isDup);
    inp.title = isDup ? t("Duplicate destination") : "";
    detail.querySelector('[data-f="port"]').classList.toggle("input-warning", isDup);
  }

  // === Setters ======================================================
  // Empty IP/port → auto-deselect the stream. A row without a destination
  // can't actually emit anything, so silently dropping the checkbox is the
  // honest representation. Invalid (non-empty but malformed) values keep the
  // last valid value in the model — they stay visible with input-error and
  // block apply via the .input-error gate in applyF.
  window.setSvcStream = function (tN, sid, k, v) {
    const s = getService(tN, sid);
    if (!s) return;
    if (k === "ip") {
      const trimmed = (v || "").trim();
      if (!trimmed) { s.ip = ""; s.streamOn = false; mark(); render(); return; }
      if (!window.isValidDestIp(trimmed)) return;
      v = trimmed;
    }
    if (k === "port") {
      if (v === "" || v == null) { s.port = 0; s.streamOn = false; mark(); render(); return; }
      if (!window.isValidPort(v)) return;
      v = +v;
    }
    s[k] = v;
    mark();
    checkDestDuplicates();
  };
  window.setMptsProp = function (id, k, v) {
    const m = MPTS.find((x) => x.uid === id);
    if (!m) return;
    if (k === "ip") {
      const trimmed = (v || "").trim();
      if (!trimmed) { m.ip = ""; m.active = false; render(); return; }
      if (!window.isValidDestIp(trimmed)) return;
      v = trimmed;
    }
    if (k === "port") {
      if (v === "" || v == null) { m.port = 0; m.active = false; render(); return; }
      if (!window.isValidPort(v)) return;
      v = +v;
    }
    if (k === "srcPort") {
      const trimmed = (v == null ? "" : String(v)).trim();
      if (trimmed === "") { m.srcPort = 1000; syncDetailState(); return; }
      const n = +trimmed;
      if (!Number.isInteger(n) || n < 1000 || n > 65535) return;  // invalid: keep model, border-tint stays
      v = n;
    }
    if (k === "cbr") {
      if (!isValidRate(v)) return;
      v = +v;
    }
    m[k] = v;
    // Repaints in place: row text, fill-rate bar, warnings and the foot.
    render();
  };
  // Combined on/off + protocol control for a single modulator, mirrors
  // setSvcOutputMode below: "Off" only flips `active` — proto is left
  // untouched in the model so switching back to UDP/RTP restores whichever
  // protocol was last active.
  window.setMptsOutputMode = function (id, mode) {
    const m = MPTS.find((x) => x.uid === id);
    if (!m) return;
    if (mode === "off") { m.active = false; }
    else { m.active = true; m.proto = mode; }
    render();
  };
  // Combined on/off + protocol control ("Off"/"UDP"/"RTP"). "Off" only flips
  // streamOn — proto is left untouched in the model so switching back to
  // UDP/RTP later restores whichever protocol was last active. UDP/RTP stay
  // selectable even without a destination (applyF auto-disables + toasts on
  // Apply — no separate disabled-state gating here, CLAUDE.md §9 rule 15).
  window.setSvcOutputMode = function (tN, sid, mode) {
    const s = getService(tN, sid); if (!s) return;
    if (mode === "off") { s.streamOn = false; }
    else { s.streamOn = true; s.proto = mode; }
    mark(); render();
  };

  // === Sort =========================================================
  window.sortSpts = function (col) {
    sptsSort = window.cycleSort(sptsSort, col);
    render();
  };
  // === Service-name search (SPTS table) ============================
  window.ovSetNameSearch = function (v) {
    ovNameSearch = String(v || "").toLowerCase();
    render();
  };
  window.ovClearNameSearch = function () {
    const el = document.getElementById("ov-ab-search");
    if (el) { el.value = ""; el.focus(); }
    window.ovSetNameSearch("");
  };
  // === Render =======================================================
  function render() {
    // Toggle SPTS table card (with its toolbar) vs MPTS master-detail cards
    // by mode.
    const spts = hasSpts(), mpts = hasMpts();
    document.getElementById("ov-spts-card")?.classList.toggle("hidden", !spts);
    document.getElementById("ov-mgrid-wrap")?.classList.toggle("hidden", !mpts);
    document.getElementById("ov-type-divider")?.classList.toggle("hidden", !(spts && mpts));
    if (spts) renderSpts();
    else document.getElementById("ov-streams-tbody").innerHTML = "";
    if (mpts) renderMpts();
    else {
      closeMptsDetail();
      document.getElementById("ov-mrail-host").innerHTML = "";
    }
    syncToolButtons();
  }

  // Every routed (select) SPTS program, ignoring all filters — the "{total}"
  // half of the filter bar's/modal's "{visible} of {total}" counter.
  function sptsRawCount() {
    let n = 0;
    TUNERS.forEach((tu) => { if (inView(tu.hid)) svcsOf(tu.n).forEach((s) => { if (s.select) n++; }); });
    return n;
  }

  // The LCN column and sort only exist once any routed program has an LCN (set in Processing).
  function sptsHasLcn() {
    return TUNERS.some((tu) => inView(tu.hid) && svcsOf(tu.n).some((s) => s.select && +s.lcn > 0));
  }

  // Selected programs (as rendered on the Output tab), filtered by the filter
  // bar (Type/Output/Duplicate) + search and sorted — the
  // single source of truth for both the table body and the Quick settings,
  // which only ever act on the picked rows of it.
  function sptsRows() {
    let list = [];
    TUNERS.forEach((tu) => {
      if (!inView(tu.hid)) return;
      const ids = MipConfig.getTunerScanIds(numOf(tu.n), CFGS[tu.hid]);
      svcsOf(tu.n).forEach((s) => {
        if (!s.select) return;
        list.push({
          tN: tu.n, sid: s.id, ip: s.ip || "", port: s.port || 0, proto: s.proto || "UDP",
          name: window.svcName(s), sidShown: window.svcSid(s), type: s.type,
          br: s.br || 0, streamOn: s.streamOn !== false,
          tsId: ids.tsId, onId: ids.onId, svc: s, lcn: +s.lcn || 0,
        });
      });
    });
    if (ovTypeFilter !== "all") {
      list = list.filter((x) => (x.type || "TV") === ovTypeFilter);
    }
    if (ovModeFilter !== "all") {
      list = list.filter((x) => (x.streamOn ? x.proto : "off") === ovModeFilter);
    }
    if (ovDestFilter === "missing") {
      list = list.filter((x) => !x.ip || !x.port);
    } else if (ovDestFilter === "duplicate") {
      const counts = destCounts();
      list = list.filter((x) => x.streamOn && counts[window.destKey(x)] > 1);
    }
    if (ovNameFilter === "duplicate") {
      // Twins are counted across all tuners in view, so a tuner filter keeps a program whose twin sits elsewhere.
      const key = (name) => String(name || "").trim().toLowerCase();
      const all = TUNERS.filter((tu) => inView(tu.hid))
        .flatMap((tu) => svcsOf(tu.n).filter((s) => s.select).map((s) => key(window.svcName(s))));
      const dups = window.findDuplicates(all);
      list = list.filter((x) => dups[key(x.name)]);
    }
    // Apply name search before sort — same pattern as Processing's service
    // table. Substring match on the resolved (override-aware) display name.
    if (ovNameSearch) {
      list = list.filter((x) => (x.name || "").toLowerCase().indexOf(ovNameSearch) !== -1);
    }
    // Programs without an LCN come last (by name); descending reverses only the numbered ones.
    if (sptsSort.col === "lcn" && !sptsHasLcn()) sptsSort = { col: null, dir: null };
    if (sptsSort.col === "lcn") {
      const byName = window.compareBy((x) => (x.name || "").toLowerCase(), "asc");
      const mul = sptsSort.dir === "desc" ? -1 : 1;
      list.sort((a, b) => (!a.lcn - !b.lcn) || (a.lcn && b.lcn && mul * (a.lcn - b.lcn)) || byName(a, b));
    } else
    // Only Name/IP are sortable — Port and Output mode dropped their sort
    // triggers (th-sort removed from both headers).
    if (sptsSort.col === "name") list.sort(window.compareBy((x) => (x.name || "").toLowerCase(), sptsSort.dir));
    else if (sptsSort.col === "ip") list.sort(window.compareBy((x) => window.ipToNum(x.ip), sptsSort.dir));
    else if (ovNameFilter === "duplicate") list.sort(window.compareBy((x) => (x.name || "").toLowerCase(), "asc")); // twins next to each other
    return list;
  }

  // === SPTS row selection ============================================
  const sptsSelKey = (tN, sid) => "T" + tN + "_" + sid;
  const isSptsSelected = (tN, sid) => sptsSelection.has(sptsSelKey(tN, sid));
  function toggleSptsSel(tN, sid) {
    const k = sptsSelKey(tN, sid);
    if (sptsSelection.has(k)) sptsSelection.delete(k); else sptsSelection.add(k);
  }
  // Shift-range over the current visible (filtered/sorted) order — mirrors
  // Processing's selectRange().
  function selectSptsRange(tN, sid) {
    const order = sptsRows();
    const a = order.findIndex((r) => sptsLastPick && r.tN === sptsLastPick.tN && r.sid === sptsLastPick.sid);
    const b = order.findIndex((r) => r.tN === tN && r.sid === sid);
    if (a < 0 || b < 0) { toggleSptsSel(tN, sid); return; }
    const lo = Math.min(a, b), hi = Math.max(a, b);
    for (let i = lo; i <= hi; i++) sptsSelection.add(sptsSelKey(order[i].tN, order[i].sid));
  }
  // Row pick — click on the program name toggles it, Shift-click extends a
  // range. Not part of Apply/Discard; purely narrows the Quick settings target set.
  window.pickSptsRow = function (tN, sid, ev) {
    if (ev && ev.shiftKey && sptsLastPick) selectSptsRange(tN, sid);
    else { toggleSptsSel(tN, sid); sptsLastPick = { tN, sid }; }
    render();
  };
  // Select-all checkbox (tri-state) + selection count in the table card's selection row.
  // Called at the end of every renderSpts().
  function refreshSptsSelectionBar() {
    const all = document.getElementById("ov-spts-sel-all");
    if (!all) return;
    const rows = sptsRows();
    const n = rows.filter((r) => isSptsSelected(r.tN, r.sid)).length;
    all.checked = rows.length > 0 && n === rows.length;
    all.indeterminate = n > 0 && n < rows.length;
    all.disabled = !rows.length;
    document.getElementById("ov-spts-sel-count").textContent = sptsSelection.size ? sptsSelection.size + " " + t("selected") : "";
    document.querySelector('#ov-spts-card [data-quick="spts"]').disabled = n === 0;
  }
  window.sptsSelectAllVisible = function (on) {
    sptsRows().forEach((r) => sptsSelection[on ? "add" : "delete"](sptsSelKey(r.tN, r.sid)));
    render();
  };

  // === SPTS filter bar ================================================
  // Type/Output-mode/Destination-status, mirrors TS-Processing's
  // Programs-tab filter (mip.processing.js renderTspFilterBar/
  // syncTspFilterModal, tspFilters) — same button+modal+chip-row shape,
  // Encryption swapped for Output mode (not relevant on this page) and the
  // 4th block repurposed as a destination-status filter.
  window.ovFilterType = function (v) { ovTypeFilter = v || "all"; render(); };
  window.ovFilterMode = function (v) {
    ovModeFilter = v || "all";
    if (ovModeFilter !== "all" && ovDestFilter === "missing") ovDestFilter = "all";
    render();
  };
  // Duplicate name and duplicate address are either/or (a pick of one clears the other).
  window.ovFilterDest = function (v) {
    ovDestFilter = v || "all";
    if (ovDestFilter === "missing") ovModeFilter = "all";
    if (ovDestFilter === "duplicate") ovNameFilter = "all";
    render();
  };
  window.ovFilterName = function (v) {
    ovNameFilter = v || "all";
    if (ovNameFilter === "duplicate" && ovDestFilter === "duplicate") ovDestFilter = "all";
    render();
  };
  // Filter modal: toggle buttons, a second click clears.
  window.ovToggleName = function () { window.ovFilterName(ovNameFilter === "duplicate" ? "all" : "duplicate"); };
  window.ovToggleDest = function (v) { window.ovFilterDest(ovDestFilter === v ? "all" : v); };
  window.ovToggleMode = function (v) { window.ovFilterMode(ovModeFilter === v ? "all" : v); };

  // Streams filters: count (Filter button badge, empty state), chip row, clear one, "Reset all".
  // Destination has two chips ("No address", "Duplicate address") on one state.
  const ovFilters = window.filterSet({
    clearFn: "ovClearFilter",
    after: () => render(),
    ids: { row: "ov-chiprow", list: "ov-chiplist", count: "ov-chip-count", modalTotal: "ov-fm-total", total: "ov-spts-total" },
    filters: [
      { kind: "search", chip: () => ovNameSearch && '"' + ovNameSearch + '"', clear: () => {
        ovNameSearch = "";
        const el = document.getElementById("ov-ab-search");
        if (el) el.value = "";
      } },
      { kind: "dest", chip: () => ovDestFilter === "missing" && t("Output:") + " " + t("No address"), clear: () => { ovDestFilter = "all"; } },
      { kind: "mode", chip: () => ovModeFilter !== "all" && t("Output:") + " " + (ovModeFilter === "off" ? t("Off") : ovModeFilter),
        clear: () => { ovModeFilter = "all"; } },
      { kind: "name", chip: () => ovNameFilter !== "all" && t("Duplicate:") + " " + t("Name"), clear: () => { ovNameFilter = "all"; } },
      { kind: "dest", chip: () => ovDestFilter === "duplicate" && t("Duplicate:") + " " + t("Address"), clear: () => { ovDestFilter = "all"; } },
      { kind: "type", chip: () => ovTypeFilter !== "all" && t(ovTypeFilter), clear: () => { ovTypeFilter = "all"; } },
    ],
  });
  window.resetOvFilters = ovFilters.reset;

  // Inserts/refreshes the toolbar filters and the Filter button right
  // after the search label, same data-qfilter insertion trick as
  // renderTspFilterBar (no wrapper element — display:contents breaks
  // flex-wrap in Chromium/WebKit, S37). Also keeps the modal + chip row in
  // sync — all three share one active-filter state, refreshed together.
  function renderOvFilterBar() {
    if (!window.mountFilterButton({
      searchId: "ov-ab-search", modalId: "ov-filter-modal", activeCount: ovFilters.count(), textFrom: "sm",
    })) return;
    renderOvToolbarFilters();
    syncOvFilterModal();
    ovFilters.renderChips();
  }

  // Filters directly in the toolbar while the table card is wide enough, the Filter button and its modal below
  // that (container query, same pattern as Programs/LCN on Processing). The Device filter stays above the card,
  // it applies to the MPTS outputs too.
  function renderOvToolbarFilters() {
    const { BAR_BP, renderBarFilters } = window.barFilters;
    const searchLabel = document.getElementById("ov-ab-search").closest("label");
    const bp = BAR_BP[50]; // needs ~47.5rem (search at its 12rem minimum, two select look-alikes, Type join, count badge)
    searchLabel.nextElementSibling.classList.add(bp.showButton, "btn-sm"); // the Filter button
    // Select look-alike with a popover grid of toggle buttons (a click on the pressed one clears that filter).
    // Closed it shows the active choice, else the filter's name.
    const popGrid = (col, name, options, cols) => {
      const on = options.filter((o) => o.on);
      const btns = options.map((o) =>
        `<button type="button" class="btn btn-sm px-2${o.on ? " btn-info" : ""}" data-v="${o.v}" aria-pressed="${o.on}"` +
        `${o.tip ? ` title="${window.escapeHtml(o.tip)}"` : ""} onclick="${o.handler}('${o.on ? "all" : o.v}')">${window.escapeHtml(o.text)}</button>`).join("");
      return { col, name, cls: "w-36", active: on.length > 0, label: on.length ? on.map((o) => o.text).join(" + ") : name,
        grid: `<div class="grid ${cols} gap-2">${btns}</div>` };
    };
    renderBarFilters(searchLabel, [
      // "No address" and the output modes are one choice; it excludes "Duplicate address" the same way.
      popGrid("ovout", t("Output"), [
        { v: "missing", text: t("No address"), handler: "ovFilterDest", on: ovDestFilter === "missing", tip: t("Destination IP or port missing") },
        { v: "off", text: t("Off"), handler: "ovFilterMode", on: ovModeFilter === "off" },
        { v: "UDP", text: "UDP", handler: "ovFilterMode", on: ovModeFilter === "UDP" },
        { v: "RTP", text: "RTP", handler: "ovFilterMode", on: ovModeFilter === "RTP" },
      ], "grid-cols-1 w-44"),
      popGrid("ovdup", t("Duplicates"), [
        { v: "duplicate", text: t("Name"), handler: "ovFilterName", on: ovNameFilter === "duplicate", tip: t("Duplicate program name") },
        { v: "duplicate", text: t("Address"), handler: "ovFilterDest", on: ovDestFilter === "duplicate", tip: t("Duplicate address and port") },
      ], "grid-cols-1 w-44"),
      { col: "type", name: t("Type"), join: ["TV", "Radio", "Data"], handler: "ovFilterType", value: ovTypeFilter },
    ], bp);
  }

  // Reflects the current filter state into the modal's controls. No Apply/
  // Cancel — every control fires immediately via onchange/onclick, "Close"
  // just closes.
  function syncOvFilterModal() {
    const syncJoin = window.syncFilterJoin;
    syncJoin("ov-fm-type", "data-ov-type", ovTypeFilter);
    // Toggle buttons without an "All" entry.
    document.querySelectorAll("#ov-filter-modal [data-ov-name], #ov-filter-modal [data-ov-dest], #ov-filter-modal [data-ov-mode]").forEach((btn) => {
      const d = btn.dataset;
      const on = d.ovName ? ovNameFilter === d.ovName : d.ovDest ? ovDestFilter === d.ovDest : ovModeFilter === d.ovMode;
      // Same active look as window.syncFilterJoin.
      btn.classList.toggle("btn-info", on);
      btn.setAttribute("aria-pressed", on);
    });
  }


  // An invalid value lives only in its field. If a redraw (filter, sort, search) drops it, say so.
  function renderSpts() {
    const rejected = [...document.querySelectorAll("#ov-streams-tbody input.input-error")].map((el) => [el, el.value]);
    paintSpts();
    const lost = rejected.filter(([el, v]) => !el.isConnected || el.value !== v).map(([, v]) => v);
    if (lost.length) window.showToast(t("Invalid value discarded") + ": " + lost.join(", "), { variant: "warning", duration: 5000 });
  }
  function paintSpts() {
    // Rows selected in Processing show up here even without an IP — the user
    // assigns destinations per-row or via Quick settings.
    // Fixed columns below 64rem, so long names truncate.
    document.getElementById("ov-streams-table").classList.toggle("table-fixed", !wide.matches);
    const list = sptsRows();
    const dupSvcs = window.findDuplicates(list.map((s) => s.name + "|" + s.sidShown));

    if (!sptsWide.matches) {
      renderSptsCompact(list, dupSvcs);
      finishSptsRender(list);
      return;
    }

    // Header — search lives in the static toolbar of the table card
    // (#ov-ab-search in outputip.html), not embedded in the column head, so
    // the thead has no focusable element left and can use plain innerHTML.
    const thead = document.getElementById("ov-streams-thead");
    const lcnCol = sptsHasLcn();
    thead.innerHTML = `
      <tr>
        ${MULTI ? `<th class="hidden lg:table-cell">${t("Device")}</th>` : ""}
        ${lcnCol ? `<th class="th-sort hidden lg:table-cell" onclick="sortSpts('lcn')"><span class="inline-flex items-center gap-1">${t("LCN")}${window.sortIndicator(sptsSort, "lcn")}</span></th>` : ""}
        <th class="th-sort" onclick="sortSpts('name')">
          <span class="inline-flex items-center gap-1">${t("Program name")}${window.sortIndicator(sptsSort, "name")}</span>
        </th>
        <th class="th-sort max-lg:w-48" onclick="sortSpts('ip')">
          <span class="inline-flex items-center gap-1">${t("Destination IP")}${window.sortIndicator(sptsSort, "ip")}</span>
        </th>
        <th class="max-lg:w-28">${t("Dest. Port")}</th>
        <th class="max-lg:w-32">${t("Output mode")}</th>
        <th class="hidden lg:table-cell" data-i18n="Mbps">${t("Mbps")}</th>
        <th class="w-16"></th>
      </tr>`;

    // Body — the Combined-EIT-multicast row (configured on Processing's EIT
    // card, not here) is a read-only monitoring entry, not a real program: no
    // data-spts/data-pick, excluded from checkDestDuplicates(), filters and
    // the "{visible} of {total}" Programs counter below.
    const combinedRow = HEADENDS.filter((h) => inView(h) && modeOfHeadend(h) === "spts")
      .map((h) => renderCombinedEitRow(h, lcnCol)).join("");
    let html = "";
    if (list.length === 0 && !combinedRow) {
      const msg = (ovNameSearch || ovFilters.count() > 0)
        ? t("No programs match")
        : t("No streams") + " — " + t("select programs in Processing first");
      html = window.emptyRow((MULTI ? 7 : 6) + (lcnCol ? 1 : 0), msg);
    } else {
      list.forEach((s) => { html += renderSptsRow(s, dupSvcs, lcnCol); });
      html += combinedRow;
    }
    window.patchRows(document.getElementById("ov-streams-tbody"), html, sptsDetail?.closest("tr"));
    placeSptsDetail(list);
    finishSptsRender(list);
  }

  function finishSptsRender(list) {
    checkDestDuplicates();
    refreshSptsSelectionBar();
    renderOvFilterBar();
    ovFilters.counts(list.length, sptsRawCount());
  }

  function renderSptsRow(s, dupSvcs, lcnCol) {
    const svcDup = dupSvcs[s.name + "|" + s.sidShown];
    // A stream without a destination can't actually emit, but the mode select
    // stays fully usable (UDP/RTP included) — applyF auto-disables + toasts on
    // Apply instead (CLAUDE.md §9 rule 15). Mirror Processing's convention:
    // dim the service name whenever the row is effectively off.
    const hasDest = !!s.ip && !!s.port;
    const mode = s.streamOn ? s.proto : "off";
    const effOn = mode !== "off" && hasDest;
    const dimmed = effOn ? "" : " text-base-content/80";

    const picked = isSptsSelected(s.tN, s.sid);
    const rowClasses = [sptsRowDirty(s.tN, s.sid) ? "ov-row-dirty" : "", picked ? "bg-primary/10" : ""]
      .filter(Boolean).join(" ");
    const rowCls = rowClasses ? ` class="${rowClasses}"` : "";
    return `
      <tr data-spts="${s.tN}_${s.sid}" data-pick data-tn="${s.tN}" data-sid="${s.sid}"
          aria-current="${s.tN + "_" + s.sid === sptsOpen}"${rowCls}>
        ${MULTI ? `<td class="hidden lg:table-cell">${window.deviceChip(hidOf(s.tN))}</td>` : ""}
        ${lcnCol ? `<td class="hidden lg:table-cell tabular-nums${dimmed}">${s.lcn || "—"}</td>` : ""}
        <td class="max-w-72 cursor-pointer${dimmed}" data-ov-namecell
            title="${t("Click to select — Shift-click to select a range")}">
          <div class="flex items-center gap-1">
            <span class="truncate text-sm font-semibold${svcDup ? " text-warning" : ""}" title="${svcDup ? t("Duplicate program") : window.escapeHtml(s.name)}">${window.escapeHtml(s.name)}</span>
          </div>
        </td>
        <td>
          <input type="text" class="input input-sm w-40"
                 maxlength="15" data-ov-dest value="${s.ip || ""}"
                 placeholder="${t("Destination IP")}" data-i18n-placeholder="Destination IP"
                 oninput="ovValidateIp(this)"
                 onchange="setSvcStream(${s.tN},${s.sid},'ip',this.value)">
        </td>
        <td>
          <input type="text" class="input input-sm w-20" inputmode="numeric"
                 maxlength="5" minlength="4" data-ov-port value="${s.port || ""}"
                 placeholder="1234"
                 oninput="ovValidatePort(this)"
                 onchange="setSvcStream(${s.tN},${s.sid},'port',this.value)">
        </td>
        <td>
          <select class="select select-sm w-24" data-ov-mode
                  onchange="setSvcOutputMode(${s.tN},${s.sid},this.value)">
            <option value="off"${mode === "off" ? " selected" : ""}>${t("Off")}</option>
            <option value="UDP"${mode === "UDP" ? " selected" : ""}>UDP</option>
            <option value="RTP"${mode === "RTP" ? " selected" : ""}>RTP</option>
          </select>
        </td>
        <td class="hidden lg:table-cell">${(effOn ? s.br : 0).toFixed(1)}</td>
        <td>
          <button type="button" class="btn btn-ghost btn-sm btn-square" data-open
                  aria-expanded="${s.tN + "_" + s.sid === sptsOpen}"
                  aria-label="${t("Stream details")}" title="${t("Stream details")}">
            <span class="row-chevron ico ico-muted ico-chevron-down ico-20" aria-hidden="true"></span>
          </button>
        </td>
      </tr>`;
  }

  // Combined-EIT-multicast monitoring row (SPTS only) — Destination IP/Port
  // and the enable toggle are configured on Processing's EIT card
  // (js/mip.processing.js), not here; this is display-only, no inputs.
  // Output mode is always UDP (no protocol choice for this stream).
  function renderCombinedEitRow(h, lcnCol) {
    const cm = CFGS[h].sipsi && CFGS[h].sipsi.eit && CFGS[h].sipsi.eit.combinedMulticast;
    if (!cm || !cm.enabled) return "";
    return `
      <tr class="bg-base-200/40">
        ${MULTI ? `<td class="hidden lg:table-cell">${window.deviceChip(h)}</td>` : ""}
        ${lcnCol ? '<td class="hidden lg:table-cell">—</td>' : ""}
        <td class="max-w-72">
          <div class="flex items-center gap-2">
            <span class="badge badge-sm badge-ghost">EIT</span>
            <span class="lg:hidden">${headendBadge(h)}</span>
            <span class="truncate italic text-base-content/80">${t("Combined EIT")}</span>
          </div>
        </td>
        <td>${window.escapeHtml(cm.destIp || "—")}</td>
        <td>${cm.destPort || "—"}</td>
        <td>UDP</td>
        <td class="hidden lg:table-cell">—</td>
        <td>
          <a href="tsprocessing.html?he=${h}&sec=services&advanced=eit" class="btn btn-ghost btn-sm btn-square"
             aria-label="${t("Open in Processing")}" title="${t("Open in Processing")}">
            <span class="ico ico-muted ico-external-link ico-16"></span>
          </a>
        </td>
      </tr>`;
  }

  // === SPTS compact view (below 48rem) ==============================
  // One row per program (selection, name + destination, output mode); the
  // fields sit in a detail row under the tapped program. Edits go to the model
  // and are applied by the page's action bar, as in the wide table.
  function renderSptsCompact(list, dupSvcs) {
    const thead = document.getElementById("ov-streams-thead");
    const sort = (col, label) =>
      `<span class="th-sort inline-flex items-center gap-1" onclick="sortSpts('${col}')">${t(label)}${window.sortIndicator(sptsSort, col)}</span>`;
    thead.innerHTML = `<tr><th><span class="flex flex-wrap gap-x-4">${sptsHasLcn() ? sort("lcn", "LCN") : ""}${sort("name", "Program name")}${sort("ip", "Destination IP")}</span></th><th class="w-24 text-center hidden sm:table-cell">${t("Mode")}</th><th class="w-16"></th></tr>`;

    const counts = destCounts();
    const html = list.map((s) => renderSptsCompactRow(s, dupSvcs, counts));
    const tbody = document.getElementById("ov-streams-tbody");
    const eit = HEADENDS.filter((h) => inView(h) && modeOfHeadend(h) === "spts")
      .map(renderCombinedEitCompactRow).join("");
    // The open detail row stays where it is, so it keeps its focus.
    window.patchRows(tbody, html.join("") + eit || window.emptyRow(3, ovFilters.count() > 0
      ? t("No programs match") : t("No streams") + " — " + t("select programs in Processing first")),
      sptsDetail?.closest("tr"));
    placeSptsDetail(list);
  }

  function renderSptsCompactRow(s, dupSvcs, counts) {
    const key = s.tN + "_" + s.sid;
    const on = s.streamOn && !!s.ip && !!s.port;
    const dupDest = s.streamOn && counts[window.destKey(s)] > 1;
    const picked = isSptsSelected(s.tN, s.sid);
    const rowClasses = [sptsRowDirty(s.tN, s.sid) ? "ov-row-dirty" : "", picked ? "bg-primary/10" : ""]
      .filter(Boolean).join(" ");
    const dupName = dupSvcs[s.name + "|" + s.sidShown];
    const dest = s.ip ? window.escapeHtml(s.ip + ":" + (s.port || "—")) : "—";
    const badge = !s.streamOn ? "" : (dupDest || !on ? " badge-warning" : " badge-success");
    return `
      <tr data-spts="${key}" data-compact data-tn="${s.tN}" data-sid="${s.sid}" aria-current="${key === sptsOpen}"
          class="cursor-pointer ${rowClasses}">
        <td>
          <div class="flex items-center gap-1 min-w-0">
            <span class="truncate text-sm font-semibold${dupName ? " text-warning" : on ? "" : " text-base-content/80"}"${dupName ? ` title="${t("Duplicate program")}"` : ""}>${window.escapeHtml(s.name)}</span>
          </div>
          <div class="flex items-center gap-1 min-w-0 text-sm ${dupDest ? "text-warning" : "text-base-content/70"}"${dupDest ? ` title="${t("Duplicate destination")}"` : ""}>
            <span class="truncate">${dest}</span>
          </div>
        </td>
        <td class="text-center hidden sm:table-cell"><span class="badge badge-soft whitespace-nowrap${badge}">${s.streamOn ? s.proto : t("Off")}</span></td>
        <td class="text-end">
          <button type="button" class="btn btn-ghost btn-sm btn-square" data-open
                  aria-expanded="${key === sptsOpen}"
                  aria-label="${t("Stream details")}" title="${t("Stream details")}">
            <span class="row-chevron ico ico-muted ico-chevron-down ico-20" aria-hidden="true"></span>
          </button>
        </td>
      </tr>`;
  }

  function renderCombinedEitCompactRow(h) {
    const cm = CFGS[h].sipsi && CFGS[h].sipsi.eit && CFGS[h].sipsi.eit.combinedMulticast;
    if (!cm || !cm.enabled) return "";
    return `
      <tr class="bg-base-200/40">
        <td>
          <div class="flex items-center gap-1 min-w-0"><span class="badge badge-sm badge-ghost">EIT</span>${headendBadge(h)}<span class="italic text-base-content/80 truncate">${t("Combined EIT")}</span></div>
          <div class="min-w-0 truncate text-sm text-base-content/70">${window.escapeHtml(cm.destIp || "—")}:${cm.destPort || "—"}</div>
        </td>
        <td class="text-center hidden sm:table-cell"><span class="badge badge-soft">UDP</span></td>
        <td class="text-end">
          <a href="tsprocessing.html?he=${h}&sec=services&advanced=eit" class="btn btn-ghost btn-sm btn-square"
             aria-label="${t("Open in Processing")}" title="${t("Open in Processing")}">
            <span class="ico ico-muted ico-external-link ico-16"></span>
          </a>
        </td>
      </tr>`;
  }

  function closeSptsDetail() {
    sptsDetail?.closest(".inline-detail-row")?.remove();
    sptsDetail = null;
    sptsOpen = null;
  }

  // Row tap: the open program closes, another one opens. A rejected (red)
  // value is dropped with the detail; the model keeps the last valid one.
  function toggleSptsOpen(key) {
    const next = key === sptsOpen ? null : key;
    const prev = sptsOpen;
    closeSptsDetail();
    sptsOpen = next;
    render();
    const row = document.querySelector(`#ov-streams-tbody tr[data-spts="${next || prev}"]`);
    if (!next) { row?.querySelector("[data-open]")?.focus({ preventScroll: true }); return; }
    if (sptsWide.matches) { row.querySelector("[data-open]").focus({ preventScroll: true }); return; }
    const top = row.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight / 2) row.scrollIntoView({ block: "start" });
  }

  function createSptsDetail(tN, sid) {
    const node = document.getElementById("spts-detail-template").content.firstElementChild.cloneNode(true);
    node.dataset.spts = tN + "_" + sid;
    const f = (name) => node.querySelector(`[data-f="${name}"]`);
    node.querySelector('[data-slot="link"]').href =
      "tsprocessing.html?he=" + hidOf(tN) + "&tuner=" + numOf(tN) + "&svc=" + sid;
    if (sptsWide.matches) {
      // The table row already has these fields.
      node.querySelector(".rail-detail-field-grid").remove();
      node.querySelector(".rail-detail-hr").remove();
      window.translatePage(node);
      return node;
    }
    const field = (name) => (e) => { window.setSvcStream(tN, sid, name, e.target.value); render(); };
    f("ip").addEventListener("input", (e) => window.ovValidateIp(e.target));
    f("ip").addEventListener("change", field("ip"));
    f("port").addEventListener("input", (e) => window.ovValidatePort(e.target));
    f("port").addEventListener("change", field("port"));
    f("mode").addEventListener("change", (e) => window.setSvcOutputMode(tN, sid, e.target.value));
    f("ip").placeholder = t("Destination IP");
    window.translatePage(node);
    return node;
  }

  // Device is a table column from 64rem, so the detail shows it only below that.
  function syncSptsDeviceRow() {
    const badge = sptsDetail?.querySelector('[data-slot="device"]');
    if (badge) badge.hidden = !MULTI || wide.matches;
  }

  function placeSptsDetail(list) {
    if (!sptsOpen) return;
    const s = list.find((x) => x.tN + "_" + x.sid === sptsOpen);
    if (!s) { closeSptsDetail(); return; }   // filtered away
    if (!sptsDetail) sptsDetail = createSptsDetail(s.tN, s.sid);
    const f = (name) => sptsDetail.querySelector(`[data-f="${name}"]`);
    // Keep what is being typed and what was rejected.
    const paint = (el, value) => {
      if (el !== document.activeElement && !el.classList.contains("input-error")) el.value = value;
    };
    if (f("mode")) {
      paint(f("ip"), s.ip);
      paint(f("port"), s.port || "");
      f("mode").value = s.streamOn ? s.proto : "off";
    }
    const emitting = s.streamOn && !!s.ip && !!s.port;
    const ids = { tuner: "T" + numOf(s.tN), type: t(s.type || ""), sid: "SID: " + s.sidShown, tsid: "TSID: " + s.tsId, onid: "ONID: " + s.onId,
      bitrate: (emitting ? s.br : 0).toFixed(1) + " " + t("Mbps") };
    for (const name in ids) sptsDetail.querySelector(`[data-slot="${name}"]`).textContent = ids[name];
    sptsDetail.querySelector('[data-slot="device"]').textContent = window.headendLabel(hidOf(s.tN));
    syncSptsDeviceRow();

    const row = document.querySelector(`#ov-streams-tbody tr[data-spts="${sptsOpen}"]`);
    if (row.nextElementSibling?.contains(sptsDetail)) return;
    sptsDetail.closest(".inline-detail-row")?.remove();
    const detailRow = document.createElement("tr");
    detailRow.className = "inline-detail-row";
    const cell = detailRow.insertCell();
    cell.appendChild(sptsDetail);
    row.after(detailRow);
    fitDetailSpan(sptsDetail);
  }
  // The detail cell spans the columns that are actually shown. Counting hidden
  // cells (e.g. Mode below 40rem, Device below 64rem) would add a phantom column
  // to the fixed-layout table and shift it sideways.
  function fitDetailSpan(node) {
    const row = node?.closest("tr")?.previousElementSibling;
    const cell = node?.closest("td");
    if (!row || !cell) return;
    cell.colSpan = [...row.cells].filter((c) => getComputedStyle(c).display !== "none").length;
  }

  // === MPTS ========================================================
  // Capacity-bar scale (mirrors the TS-Processing modulator panel). MPTS rows are
  // expandable: the detail shows fill rate, alias, TSID/ONID and the contained
  // programs. Expanded modulator ids live in a session Set (survives table
  // re-renders); no persistence.
  // === MPTS detail state ============================================
  // Each modulator is applied or discarded in its own detail (like a tuner on
  // Input), so only the open one can hold unsaved changes.
  const openMpts = () => MPTS.find((m) => m.uid === mptsSelected);
  const mptsState = (m) => JSON.stringify(m);
  function detailDirty() {
    if (!detail) return false;
    return mptsState(openMpts()) !== mptsSnap || !!detail.querySelector(".input-error");
  }
  // Marks the detail foot and feeds the shell's leave-page guard.
  function syncDetailState() {
    const changed = detailDirty();
    window.MIP_DIRTY = dirty || changed;
    if (!detail) return;
    detail.querySelector(".detail-actions").classList.toggle("is-dirty", changed);
    // In the accordion there is no ✕, so the clean state offers "Close".
    const btn = detail.querySelector('[data-action="discard"]');
    btn.dataset.i18n = !wide.matches && !changed ? "Close" : "Discard";
    btn.textContent = t(btn.dataset.i18n);
  }
  function revertMpts() {
    const m = openMpts();
    if (m && mptsSnap) Object.assign(m, JSON.parse(mptsSnap));
    detail?.querySelectorAll(".input-error").forEach((el) => el.classList.remove("input-error"));
  }
  // Keep what is being typed and what was rejected.
  function paintField(el, value) {
    if (el !== document.activeElement && !el.classList.contains("input-error")) el.value = value;
  }
  // Resolves true when the open detail may be left (unsaved changes dropped).
  async function confirmLeaveMpts() {
    if (!detailDirty()) return true;
    const ok = await window.confirmDiscard("Discard unsaved changes to this output?");
    if (ok) revertMpts();
    return ok;
  }
  // Opens a modulator's detail (row click and deep links). Synchronous unless
  // there is something to ask about.
  window.selectMptsMod = function (id) {
    const open = () => {
      closeMptsDetail();
      mptsSelected = id;
      mptsSnap = mptsState(openMpts());
      renderMpts();
    };
    if (id === mptsSelected) return;
    if (!detailDirty()) { open(); return; }
    confirmLeaveMpts().then((ok) => { if (ok) open(); });
  };
  async function requestCloseMpts() {
    if (!(await confirmLeaveMpts())) return;
    closeMptsDetail();
    renderMpts();
  }
  // Rail row click: the open row closes the detail, another row switches.
  function toggleMptsMod(id) {
    if (id === mptsSelected) { requestCloseMpts(); return; }
    window.selectMptsMod(id);
    const row = document.querySelector(`#ov-mrail-host [data-mpts="${id}"]`);
    const top = row.getBoundingClientRect().top;
    if (!wide.matches && (top < 0 || top > window.innerHeight / 2)) row.scrollIntoView({ block: "start" });
  }
  function closeMptsDetail() {
    detail?.closest(".inline-detail-row")?.remove();
    detail?.remove();
    detail = null;
    mptsSelected = null;
    mptsSnap = null;
    document.getElementById("ov-mdetail-empty").hidden = false;
    syncDetailState();
  }
  function applyMpts() {
    // Leave a focused field first, so the paint may show the normalized value.
    if (detail.contains(document.activeElement)) document.activeElement.blur();
    const m = openMpts();
    if (m.rate === "CBR" && !isValidRate(m.cbr)) detail.querySelector('[data-f="cbr"]').classList.add("input-error");
    if (detail.querySelector(".input-error") || computeMptsBad().has(m.uid)) {
      window.showToast?.(t("Fix invalid values before applying"), { variant: "warning", duration: 5000 });
      window.addLog?.("warn", t("Output apply blocked") + " — " + mptsName(m.uid));
      return;
    }
    if (m.ip) m.ip = String(m.ip).split(".").map((p) => String(+p)).join(".");   // drop leading zeros
    if (m.active !== false && (!m.ip || !m.port)) {
      m.active = false;
      window.showToast?.("1 " + t("stream(s) auto-disabled — missing IP or port"), { variant: "warning", duration: 5000 });
    }
    if (!saveConfig("mpts")) return;
    mptsSnap = mptsState(m);
    window.showToast?.(t("Output configuration applied"), { variant: "success" });
    window.addLog?.("info", t("Output config saved by admin"));
    renderMpts();
  }

  // Active modulators whose destination IP/port/source-port is range-invalid.
  // Blocks Apply. Shared by the rail warning markers (renderMpts, merged with
  // computeMptsDupes) and the apply gate (applyMpts).
  function computeMptsBad() {
    const bad = new Set();
    MPTS.forEach((m) => {
      if (m.active === false) return;
      const sp = m.srcPort != null ? m.srcPort : 1000;
      const ipBad = m.ip && !window.isValidDestIp(m.ip);
      const portBad = m.port && !window.isValidPort(m.port);
      const spBad = !Number.isInteger(+sp) || +sp < 1000 || +sp > 65535;
      if (ipBad || portBad || spBad) bad.add(m.uid);
    });
    return bad;
  }

  // Active modulators whose destination (IP and port) is shared with another
  // active modulator or SPTS stream — informational only (input-warning),
  // doesn't block Apply. Shared by the rail warning markers.
  function computeMptsDupes() {
    const counts = destCounts();
    return new Set(MPTS.filter((m) => m.active !== false && counts[window.destKey(m)] > 1).map((m) => m.uid));
  }

  function getMptsServices(id) {
    const out = [];
    ALL_TUNERS.filter((tu) => tu.hid === hidOf(id)).forEach((tu) => svcsOf(tu.n).forEach((s) => {
      if (s.select && s.mpts === numOf(id)) out.push({ svc: s, tN: tu.n });
    }));
    return out;
  }

  // One rail row, read-only: editing happens in the detail. Below 40rem the
  // destination is a second line under the output number, like the compact
  // SPTS rows. Cell contents are filled by paintMptsRow().
  function mptsRowHtml(m) {
    return `<tr data-mpts="${m.uid}" class="cursor-pointer">
        ${MULTI ? `<td>${window.deviceChip(hidOf(m.uid))}</td>` : ""}
        <td class="sm:text-center">
          <button type="button" class="font-semibold cursor-pointer sm:px-2">M${m.id}</button>
          <div class="text-sm whitespace-nowrap sm:hidden" data-c="dest"></div>
        </td>
        <td class="max-sm:hidden whitespace-nowrap" data-c="ip"></td>
        <td class="max-sm:hidden text-end" data-c="port"></td>
        <td class="text-center"><span class="badge badge-soft whitespace-nowrap" data-c="mode"></span></td>
        <td class="text-end"><span class="row-chevron ico ico-muted ico-chevron-down ico-20" aria-hidden="true"></span></td>
      </tr>`;
  }

  // warn = invalid or duplicate destination of an active modulator.
  function paintMptsRow(row, m, warn) {
    row.setAttribute("aria-current", m.uid === mptsSelected);
    const off = m.active === false;
    const bad = !off && warn;
    const cell = (name) => row.querySelector(`[data-c="${name}"]`);
    cell("dest").textContent = m.ip ? m.ip + ":" + (m.port || "—") : "—";
    cell("dest").classList.toggle("text-warning", bad);
    cell("dest").classList.toggle("text-base-content/70", !bad);
    cell("ip").textContent = m.ip || "—";
    cell("port").textContent = m.port || "—";
    const badge = cell("mode");
    badge.textContent = off ? t("Off") : String(m.proto || "udp").toUpperCase();
    badge.classList.toggle("badge-success", !off && !warn);
    badge.classList.toggle("badge-warning", bad);
    badge.title = bad ? t("Check destination") : "";
  }

  function renderMpts() {
    // Master-detail, two separate cards (mirrors the Input page's tuner rail
    // 1:1): the rail (all 16 modulators) fills #ov-mrail-host, the selected
    // modulator's detail fills #ov-mdetail-host. Every modulator can stream —
    // including ones without assigned programs (empty TS).
    const errors = computeMptsBad();
    const dupes = computeMptsDupes();

    // A selection the filter hides closes its detail.
    const list = mptsView();
    if (mptsSelected && !list.some((m) => m.uid === mptsSelected)) closeMptsDetail();

    // Device column (which headend) only with more than one headend. Rows are
    // rebuilt only when the list changes, so focus and the inline detail row
    // survive a repaint.
    document.getElementById("ov-mrail-device").hidden = !MULTI;
    const rail = document.getElementById("ov-mrail-host");
    const uids = list.map((m) => m.uid).join();
    if (rail.dataset.uids !== uids) {
      detail?.remove();
      rail.innerHTML = list.map(mptsRowHtml).join("");
      rail.dataset.uids = uids;
    }
    rail.querySelectorAll(":scope > tr[data-mpts]").forEach((row, i) => {
      paintMptsRow(row, list[i], errors.has(list[i].uid) || dupes.has(list[i].uid));
    });
    document.getElementById("mpts-table").classList.toggle("multi-headend", MULTI);

    const cur = list.find((m) => m.uid === mptsSelected);
    if (cur) {
      if (!detail) detail = createMptsDetail();
      paintMptsDetail(cur);
      placeMptsDetail();
      syncDetailState();
    }
    checkDestDuplicates();
  }

  // === MPTS detail ==================================================
  // One clone of #mpts-detail-template for the selected modulator, placed
  // beside the rail (>=64rem) or as a row under it — like the Input page.
  // Edits go straight to the model and are committed by the detail's foot.
  function createMptsDetail() {
    const node = document.getElementById("mpts-detail-template").content.firstElementChild.cloneNode(true);
    const f = (name) => node.querySelector(`[data-f="${name}"]`);
    const set = (name) => (e) => window.setMptsProp(mptsSelected, name, e.target.value);
    f("alias").addEventListener("change", set("alias"));
    f("mode").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-mode]");
      if (btn) window.setMptsOutputMode(mptsSelected, btn.dataset.mode);
    });
    f("ip").addEventListener("input", (e) => window.ovValidateIp(e.target));
    f("ip").addEventListener("change", set("ip"));
    f("port").addEventListener("input", (e) => window.ovValidatePort(e.target));
    f("port").addEventListener("change", set("port"));
    f("srcPort").addEventListener("input", (e) => window.ovValidateSrcPort(e.target));
    f("srcPort").addEventListener("change", set("srcPort"));
    f("rate").addEventListener("change", (e) => {
      f("cbr").classList.remove("input-error");   // a rejected rate goes, the saved one is shown
      set("rate")(e);
    });
    f("cbr").addEventListener("input", (e) => e.target.classList.toggle("input-error", !isValidRate(e.target.value)));
    f("cbr").addEventListener("change", set("cbr"));
    node.querySelector(".detail-close").addEventListener("click", requestCloseMpts);
    node.querySelector('[data-action="apply"]').addEventListener("click", applyMpts);
    // Discard only restores the saved values, the output stays open. Without changes
    // the same button reads "Close" in the accordion (syncDetailState) and closes.
    node.querySelector('[data-action="discard"]').addEventListener("click", () => {
      if (!wide.matches && !detailDirty()) closeMptsDetail();
      else revertMpts();
      renderMpts();
    });
    node.addEventListener("input", syncDetailState);
    f("ip").placeholder = t("Destination IP");
    f("port").placeholder = t("Dest. Port");
    window.translatePage(node);
    return node;
  }

  function placeMptsDetail() {
    const rail = document.getElementById("ov-mrail-host");
    const oldRow = rail.querySelector(":scope > .inline-detail-row");
    document.getElementById("ov-mdetail-empty").hidden = !!detail;
    if (detail) {
      const selected = rail.querySelector(`[data-mpts="${mptsSelected}"]`);
      if (!wide.matches && oldRow && selected.nextElementSibling === oldRow && oldRow.contains(detail)) return;
      if (wide.matches) {
        const host = document.getElementById("ov-mdetail-host");
        if (detail.parentNode !== host) host.appendChild(detail);
      } else {
        const row = document.createElement("tr");
        row.className = "inline-detail-row";
        const cell = row.insertCell();
        cell.appendChild(detail);
        rail.querySelector(`[data-mpts="${mptsSelected}"]`).after(row);
        fitDetailSpan(detail);
      }
    }
    oldRow?.remove();
  }

  function paintMptsDetail(m) {
    const svcs = getMptsServices(m.uid);
    const whole = window.transmodBitrate(CFGS[hidOf(m.uid)], m.id);
    const totalBr = whole ?? svcs.reduce((sum, item) => sum + (item.svc.br || 0), 0);
    const f = (name) => detail.querySelector(`[data-f="${name}"]`);
    const slot = (name) => detail.querySelector(`[data-slot="${name}"]`);

    // Fill rate: CBR → against configured capacity (overflow → red), with a
    // "used / cap" label; else against the DVB-C reference scale. The bar
    // tone/pct is owned by the shared renderCapacityBar; only the label differs.
    const cap = m.rate === "CBR" ? +m.cbr || 0 : null;
    slot("rate").textContent = totalBr.toFixed(1) + (cap === null ? "" : " / " + cap.toFixed(1)) + " " + t("Mbps");
    slot("cap").innerHTML = window.renderCapacityBar(totalBr, cap === null ? undefined : { cap });

    slot("title").textContent = (MULTI ? window.headendTag(hidOf(m.uid)) + " · " : "") + "M" + m.id;
    paintField(f("alias"), m.alias || "");
    const mode = m.active === false ? "off" : m.proto;
    f("mode").querySelectorAll("[data-mode]").forEach((btn) => {
      const on = btn.dataset.mode === mode;
      btn.classList.toggle("btn-outline", !on);
      btn.setAttribute("aria-pressed", on);
    });
    paintField(f("ip"), m.ip || "");
    paintField(f("port"), m.port || "");
    paintField(f("srcPort"), m.srcPort != null ? m.srcPort : 1000);
    f("rate").value = m.rate;
    paintField(f("cbr"), whole !== null && m.rate !== "CBR" ? whole.toFixed(1) : window.mptsOutputBitrate(m, totalBr));
    f("cbr").disabled = m.rate !== "CBR";

    // Programs — same table styling as the Tuner detail's Programs panel
    // (table-narrow table-flat, Program name/Type/CA/SID columns), plus a
    // leading link column: these programs come from different tuners, so
    // (unlike the Tuner page) each row needs to jump back to its source.
    let progs;
    if (svcs.length > 0) {
      const rows = svcs.map((item) => {
        const s = item.svc;
        const href = "tsprocessing.html?he=" + hidOf(item.tN) + "&sec=services&tuner=" + numOf(item.tN) + "&svc=" + s.id;
        const name = window.escapeHtml(window.svcName(s));
        const tm = window.svcTypeMeta(s);
        return `
          <tr>
            <td class="w-8">
              <a class="btn btn-ghost btn-xs btn-square" href="${href}"
                 title="${t("Open in Processing")}" aria-label="${t("Open in Processing")}">
                <span class="ico ico-muted ico-external-link ico-16"></span>
              </a>
            </td>
            <td>${name}</td>
            <td class="${tm.cls}">${tm.label}</td>
            <td>${window.svcCryptCell(s)}</td>
            <td>${window.svcSid(s)}</td>
          </tr>
        `;
      }).join("");
      // Below 64rem about ten programs are visible and the rest scrolls; from
      // 64rem the whole detail scrolls. Long names scroll sideways.
      progs = `
        <div class="overflow-auto max-h-91 lg:max-h-none">
        <table class="table table-narrow table-flat table-pin-rows whitespace-nowrap">
          <thead>
            <tr>
              <th></th>
              <th>${t("Program name")}</th>
              <th>${t("Type")}</th>
              <th>${t("Encrypt")}</th>
              <th>${t("SID")}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
        </div>
      `;
    } else {
      progs = '<div class="text-base-content/80 text-sm">' + t("No programs assigned") + '</div>';
    }
    slot("count").textContent = svcs.length;
    slot("programs").innerHTML = progs;
  }

  // === Quick settings (batch edit) ==================================
  // One dialog (#ov-batch-modal) for both output types: every modulator in view
  // (MPTS, saved at once) or the picked programs (SPTS, applied with the table's
  // foot). Empty fields and "— unchanged" leave a value as it is.
  const BATCH = {
    mpts: { onKey: "active", targets: () => mptsView(), name: (m) => mptsName(m.uid),
      scope: (n) => n + " " + t("Modulators") },
    spts: { onKey: "streamOn", name: (s) => window.svcName(s),
      targets: () => sptsRows().filter((r) => isSptsSelected(r.tN, r.sid)).map((r) => r.svc),
      scope: (n) => n + " " + t("programs") + " · " + t("selected") },
  };
  let batch = null;   // BATCH entry the dialog is open for
  const batchFields = () => $("ov-batch-form").elements;

  function numToIp(v) {
    v = v >>> 0;
    return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].join(".");
  }
  // Address `i` places after the start address.
  const batchIp = (i) => numToIp(window.ipToNum(batchFields().ip.value.trim()) + i);
  // Pattern with "*" = keep that octet, e.g. "*.40.*.*" (each octet 0–255 or "*", at least one "*").
  const isIpPattern = (v) => {
    const p = v.trim().split(".");
    return p.length === 4 && p.includes("*") && p.every((x) => x === "*" || (/^\d{1,3}$/.test(x) && +x <= 255));
  };
  const applyIpPattern = (ip, pat) => {
    const cur = ip.split("."), p = pat.trim().split(".");
    return cur.map((c, i) => (p[i] === "*" ? c : String(+p[i]))).join(".");
  };

  // Already wrong while typing: foreign characters, an octet above 255, a fifth
  // octet or a first octet no stream destination can have.
  const isIpDeadEnd = (v) => {
    const p = v.split(".");
    return p.length > 4 || p.some((x) => !/^(\*|\d{0,3})$/.test(x) || +x > 255)
      || (p.length > 1 && p[0] !== "*" && (+p[0] === 0 || +p[0] === 127 || +p[0] >= 240));
  };

  // Red border (unfinished counts only once the field is left) and the "___" of
  // the missing octets behind the typed text, in the input's own font.
  window.paintBatchIp = function () {
    const el = batchFields().ip, v = el.value, rest = $("ov-batch-ip-rest");
    const unfinished = document.activeElement !== el && v !== "" && !window.isValidDestIp(v) && !isIpPattern(v);
    el.classList.toggle("input-error", isIpDeadEnd(v) || unfinished);
    const p = v.split("."), last = p[p.length - 1];
    // Only while typing; an empty field shows the mask as its placeholder.
    const missing = document.activeElement !== el || v === "" || isIpDeadEnd(v) ? ""
      : (last === "*" ? "" : "_".repeat(3 - last.length)) + ".___".repeat(4 - p.length);
    const cs = getComputedStyle(el);
    for (const k of ["fontFamily", "fontSize", "fontWeight", "letterSpacing", "fontFeatureSettings", "fontVariantNumeric"]) rest.style[k] = cs[k];
    rest.style.paddingLeft = parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft) + "px";
    const typed = document.createElement("span"), tail = document.createElement("span");
    typed.className = "invisible";
    typed.textContent = v;
    tail.className = "opacity-40";
    tail.textContent = missing;
    rest.replaceChildren(typed, tail);
  };

  // Typed characters no address contains are not taken at all. Pasted text stays
  // as it is and turns red: cleaning it silently could change the address.
  window.onBatchIpBeforeInput = function (e) {
    if (e.inputType === "insertText" && /[^\d.,*]/.test(e.data || "")) e.preventDefault();
  };

  // Sets the dot by itself once an octet cannot grow any further ("*", three
  // digits, 26–99); typing the dot anyway, or a comma, does no harm.
  window.onBatchIpInput = function (e) {
    const el = e.target, atEnd = el.selectionStart === el.value.length;
    if (atEnd && (e.inputType || "").startsWith("insert")) {
      let v = el.value.replace(/,/g, ".").replace(/^\./, "").replace(/\.{2,}/g, ".")
        .replace(/(^|\.)(\d{3})(\d)$/, "$1$2.$3");
      const p = v.split("."), last = p[p.length - 1];
      if (p.length < 4 && (last === "*" || (/^\d+$/.test(last) && +last <= 255 && (last.length === 3 || +last > 25)))) v += ".";
      el.value = v.slice(0, 15);
    }
    window.paintBatchIp();
  };

  // What each target is now and will be, and whether its new destination is shared.
  // "Off" keeps the protocol, like the mode field of a single output.
  function batchPlan() {
    const f = batchFields();
    const targets = batch.targets();
    const counts = destCounts(new Set(targets));
    const plan = targets.map((o, i) => {
      const now = { ip: o.ip || "", port: +o.port || 0, proto: o.proto || "UDP", on: o[batch.onKey] !== false };
      const next = { ...now };
      if (f.mode.value) next.on = f.mode.value !== "off";
      if (next.on && f.mode.value) next.proto = f.mode.value;
      if (isIpPattern(f.ip.value)) {
        // Outputs without a valid address have no octets to keep and stay as they are.
        if (window.isValidDestIp(now.ip)) next.ip = applyIpPattern(now.ip, f.ip.value);
      } else if (window.isValidDestIp(f.ip.value)) next.ip = batchIp(f.ipMode.value === "seq" ? i : 0);
      if (window.isValidPort(f.port.value)) next.port = +f.port.value + (f.portMode.value === "seq" ? i : 0);
      if (next.on && next.ip && next.port) counts[window.destKey(next)] = (counts[window.destKey(next)] || 0) + 1;
      return { o, now, next };
    });
    plan.forEach((x) => { x.collides = x.next.on && counts[window.destKey(x.next)] > 1; });
    return plan;
  }

  // Live preview + collision warning; the fields stay untouched so typing keeps focus.
  window.refreshBatchPreview = function () {
    const plan = batchPlan(), max = 8;
    // Checked mode filled, the others outline (btn-outline keeps the text teal on the fill).
    $("ov-batch-form").querySelectorAll('input[name="mode"]').forEach((r) => r.classList.toggle("btn-outline", !r.checked));
    // With a pattern every output keeps its own octets, so "Sequential" does not apply.
    batchFields().ipMode.disabled = isIpPattern(batchFields().ip.value);
    $("ov-batch-preview").innerHTML = plan.slice(0, max).map(({ o, next, collides }) =>
      `<div class="flex items-center justify-between gap-2 tabular-nums${collides ? " text-error" : ""}">
        <span class="truncate">${window.escapeHtml(batch.name(o))}</span>
        <span class="shrink-0">${window.escapeHtml(next.ip ? next.ip + ":" + (next.port || "—") : "—")} · ${next.on ? next.proto : t("Off")}</span>
      </div>`).join("")
      + (plan.length > max ? `<div class="text-base-content/50">+${plan.length - max}</div>` : "");
    const collide = plan.filter((x) => x.collides).length;
    $("ov-batch-collide").hidden = !collide;
    $("ov-batch-collide-count").textContent = collide + "/" + plan.length + " " + t("collide with an existing destination");
  };

  window.openBatch = async function (type) {
    // MPTS is saved at once, so an unsaved detail is settled first.
    if (type === "mpts") {
      if (!(await confirmLeaveMpts())) return;
      render();
    }
    if (batch !== BATCH[type]) $("ov-batch-form").reset();
    batch = BATCH[type];
    const n = batch.targets().length;
    if (!n) return;
    $("ov-batch-scope").textContent = batch.scope(n);
    window.refreshBatchPreview();
    $("ov-batch-modal").showModal();
    document.activeElement?.blur();   // no field preselected: the phone keyboard stays closed
    window.paintBatchIp();
  };

  window.applyBatch = function () {
    const f = batchFields(), plan = batchPlan(), last = plan.length - 1;
    // A sequence has to stay valid up to its last output.
    const valid = (el) => !el.value.trim() || (el === f.ip
      ? (isIpPattern(el.value)
        ? plan.every(({ next }) => !next.ip || window.isValidDestIp(next.ip))
        : window.isValidDestIp(el.value) && (f.ipMode.value !== "seq" || window.isValidDestIp(batchIp(last))))
      : window.isValidPort(el.value) && (f.portMode.value !== "seq" || window.isValidPort(+el.value + last)));
    if (!window.checkFields([f.ip, f.port], valid)) return;
    let touched = false;
    plan.forEach(({ o, now, next, collides }) => {
      if ((collides && f.skip.checked) || JSON.stringify(now) === JSON.stringify(next)) return;
      Object.assign(o, { ip: next.ip, port: next.port, proto: next.proto, [batch.onKey]: next.on });
      touched = true;
    });
    $("ov-batch-modal").close();
    if (batch === BATCH.spts) {
      if (touched) mark();
      sptsSelection.clear();
    } else if (touched) {
      let autoOff = 0;
      plan.forEach(({ o: m }) => { if (m.active !== false && (!m.ip || !m.port)) { m.active = false; autoOff++; } });
      if (autoOff) window.showToast?.(autoOff + " " + t("stream(s) auto-disabled — missing IP or port"), { variant: "warning", duration: 5000 });
      if (saveConfig("mpts")) {
        window.showToast?.(t("Output configuration applied"), { variant: "success" });
        window.addLog?.("info", t("Output config saved by admin"));
      }
      if (detail) mptsSnap = mptsState(openMpts());
    }
    render();
  };

  // === Apply / Discard =============================================
  // Abort apply if any row has invalid input — warning toast + log, user must
  // fix before saving. Don't auto-deactivate (silently changing model state
  // is surprising) and don't re-render (would overwrite the invalid input
  // with the last-valid model value, hiding what the user typed wrong).
  function applyF() {
    if (TUNERS.length) {
      // --- SPTS: DOM-based (all fields visible in the read-only-free table) ---
      // Normalize leading zeros per octet, sync model + re-validate.
      document.querySelectorAll("#ov-streams-tbody [data-ov-dest]").forEach((inp) => {
        const raw = (inp.value || "").trim();
        if (!raw) return;
        const parts = raw.split(".");
        if (parts.length !== 4 || !parts.every((p) => /^\d+$/.test(p))) return;
        const normalized = parts.map((p) => String(+p)).join(".");
        if (normalized === inp.value) return;
        inp.value = normalized;
        const tr = inp.closest("[data-spts]");
        if (tr) {
          const [tN, sid] = tr.dataset.spts.split("_").map((n) => +n);
          const s = getService(tN, sid);
          if (s && window.isValidDestIp(normalized)) s.ip = normalized;
        }
        window.ovValidateIp(inp);
      });
      const badRows = new Set();
      document.querySelectorAll("#ov-streams-tbody input.input-error").forEach((inp) => {
        const tr = inp.closest("tr"); if (tr) badRows.add(tr);
      });
      if (badRows.size) {
        window.showToast?.(t("Fix invalid values before applying") + " (" + badRows.size + ")",
          { variant: "warning", duration: 5000 });
        window.addLog?.("warn", t("Output apply blocked") + " — " + badRows.size + " " + t("invalid value(s)"));
        return;
      }
    }
    // Auto-disable streams with missing IP/port (both modes). A stream without
    // a destination can't emit — the model must match what would actually go out.
    let autoOff = 0;
    TUNERS.forEach((tu) => svcsOf(tu.n).forEach((s) => {
      if (!s.select || s.streamOn === false) return;
      if (!s.ip || !s.port) { s.streamOn = false; autoOff++; }
    }));
    if (autoOff) {
      window.showToast?.(autoOff + " " + t("stream(s) auto-disabled — missing IP or port"),
        { variant: "warning", duration: 5000 });
    }

    if (!saveConfig("spts")) return;
    window.showToast?.(t("Output configuration applied"), { variant: "success" });
    window.addLog?.("info", t("Output config saved by admin"));
    dirty = false;
    if (actionBar) actionBar.clearDirty();
    syncDetailState();
    takeSptsSnapshot();
    sptsSelection.clear();
    render();
  }
  window.applyF = applyF;

  // Restores the SPTS streams only; open MPTS changes stay.
  function resetF() {
    _sptsSaved.forEach((fields, s) => Object.assign(s, fields));
    dirty = false;
    actionBar.clearDirty();
    closeSptsDetail();
    render();
  }

  // === SPTS foot (Discard / Apply) + init ==========================
  // Discard / Apply sit in the SPTS table card (#ov-spts-foot); this object only carries the dirty cue.
  const sptsFoot = document.getElementById("ov-spts-foot");
  sptsFoot.querySelector('[data-action="discard"]').addEventListener("click", resetF);
  sptsFoot.querySelector('[data-action="apply"]').addEventListener("click", applyF);
  actionBar = {
    markDirty() { window.MIP_DIRTY = true; sptsFoot.classList.add("is-dirty"); },
    clearDirty() { window.MIP_DIRTY = false; sptsFoot.classList.remove("is-dirty"); },
  };
  // Prev/next step tile — Output is the last Config step, back-only.
  if (window.renderStepNav) {
    const stepnavHost = document.createElement("div");
    document.getElementById("main-content").appendChild(stepnavHost);
    window.renderStepNav({
      container: stepnavHost,
      back: { label: "Configure programs", href: "tsprocessing.html" },
    });
  }
  // Quick settings act per mode (SPTS in its table card, MPTS in the rail card); with mixed headends in view both show.
  function syncToolButtons() {
    const both = hasSpts() && hasMpts();
    ["spts", "mpts"].forEach((mode) => {
      const btn = document.querySelector('[data-quick="' + mode + '"]');
      if (!btn) return;
      btn.hidden = !(mode === "spts" ? hasSpts() : hasMpts());
      btn.querySelector("[data-quick-mode]").textContent = both ? " · " + mode.toUpperCase() : "";
    });
  }

  // Output signal type behind the page title. Two badges when "All devices" shows SPTS and MPTS ones.
  function paintTypeBadge() {
    const h1 = document.querySelector("#main-content h1");
    if (!h1) return;
    if (!h1.parentElement.matches("[data-title-row]")) {
      const row = document.createElement("div");
      row.className = "flex flex-wrap items-center gap-3";
      row.setAttribute("data-title-row", "");
      h1.before(row);
      row.append(h1);
    }
    h1.parentElement.querySelectorAll(".badge").forEach((b) => b.remove());
    const types = [...new Set(HEADENDS.filter(inView).map((h) => (modeOfHeadend(h) === "mpts" ? "MPTS" : "SPTS")))];
    h1.parentElement.insertAdjacentHTML("beforeend", types.map((type) => `<span class="badge badge-soft badge-info">${type}</span>`).join(""));
  }

  // Headend filter above the tables; edits of hidden headends stay in the model.
  async function setHeadendFilter(value) {
    if (detail && value !== "all" && hidOf(mptsSelected) !== value && !(await confirmLeaveMpts())) return false;
    heFilter = value;
    MipConfig.setHeadendFilter(value);
    sptsSelection.clear();
    paintTypeBadge();
    render();
  }
  paintTypeBadge();
  window.renderHeadendTabs({
    container: document.getElementById("he-filter-host"), value: heFilter, all: true, onChange: setHeadendFilter,
  });

  // SPTS row-pick — a click on the program name (compact: anywhere on the row) toggles its
  // selection, Shift-click extends a range; the chevron opens the details. Delegated on the tbody
  // (render() only replaces its innerHTML). Restricted to the name cell in the wide table so it
  // doesn't fight the row's editable fields/buttons.
  document.getElementById("ov-streams-tbody")?.addEventListener("click", (e) => {
    const compactRow = e.target.closest("tr[data-compact]");
    if (compactRow) {
      if (e.target.closest("[data-open]")) toggleSptsOpen(compactRow.dataset.spts);
      else window.pickSptsRow(+compactRow.dataset.tn, +compactRow.dataset.sid, e);
      return;
    }
    const open = e.target.closest("[data-open]");
    if (open) { toggleSptsOpen(open.closest("tr").dataset.spts); return; }
    const cell = e.target.closest("[data-ov-namecell]");
    if (!cell) return;
    const row = cell.closest("tr[data-pick]");
    if (!row) return;
    window.pickSptsRow(+row.dataset.tn, +row.dataset.sid, e);
  });

  // MPTS rail switch — event delegation (rows are rebuilt by renderMpts),
  // one-shot at init, mirrors the tuner-list wiring in mip.input.js.
  const mrail = document.getElementById("ov-mrail-host");
  mrail.addEventListener("click", (e) => {
    const row = e.target.closest("[data-mpts]");
    if (row) toggleMptsMod(parseInt(row.dataset.mpts, 10));
  });
  wide.addEventListener("change", () => {
    if (detail) { placeMptsDetail(); syncDetailState(); }
    document.getElementById("ov-streams-table").classList.toggle("table-fixed", !wide.matches);
    syncSptsDeviceRow();
  });
  ["(min-width: 40rem)", "(min-width: 63.5rem)"].forEach((q) =>
    window.matchMedia(q).addEventListener("change", () => { fitDetailSpan(sptsDetail); fitDetailSpan(detail); }));
  sptsWide.addEventListener("change", () => {
    closeSptsDetail();
    if (hasSpts()) renderSpts();
  });

  // === Sub-section switching ========================================================
  // Output now has a single sub-section (streams) — LCN moved to Processing
  // (tsprocessing.html). This page is MPTS-only (CONFIG_TABS/NAV both gate
  // "streams" behind mptsOnly), so in SPTS mode it has no reachable tab at all.
  const { showSec } = window.mountSubSections({
    onEnter(id) {
      currentSec = id;
    },
  });

  // Shared configuration tab strip (renderConfigTabs owns the tab list;
  // Output is MPTS-only via its mptsOnly flag). getActive() syncs currentSec
  // with whichever tab renderConfigTabs resolved from ?sec= (or its own page
  // default) so the initial showSec() below lands on the right section.
  const tabsHost = document.querySelector("[data-tabs-host]");
  if (tabsHost && window.renderConfigTabs) {
    const tabsCtl = window.renderConfigTabs({ container: tabsHost, onChange: showSec });
    if (tabsCtl) currentSec = tabsCtl.getActive();
  }

  takeSptsSnapshot();
  render();
  // Sync section visibility with the initial sec (renderConfigTabs picked one
  // from ?sec= or its page default).
  showSec(currentSec);

  // === URL ?highlight=spts_T_SID | mpts_ID =========================
  // From Overview "active streams" deep-links.
  (function initFromUrl() {
    const params = new URLSearchParams(location.search);
    const hl = params.get("highlight");
    if (!hl) return;
    // Links carry running ids; drop the filter if it hides the target.
    const target = parseInt(hl.split("_")[1], 10);
    if (target && !inView(hidOf(target))) setHeadendFilter("all");
    setTimeout(() => {
      let row;
      if (hl.indexOf("spts_") === 0) {
        const parts = hl.replace("spts_", "").split("_");
        row = document.querySelector('tr[data-spts="' + parts[0] + "_" + parts[1] + '"]');
      } else if (hl.indexOf("mpts_") === 0) {
        const mId = hl.replace("mpts_", "");
        // Master-detail: select the modulator so its detail opens, then flash
        // its rail button (renderMpts rebuilds #ov-mgrid, so query after select).
        if (typeof window.selectMptsMod === "function") window.selectMptsMod(+mId);
        row = document.querySelector('[data-mpts="' + mId + '"]');
      }
      if (row) {
        row.scrollIntoView({ behavior: "smooth", block: "center" });
        if (typeof window.flashRow === "function") window.flashRow(row);
      }
    }, 100);
  })();

  // Translate i18n strings on injected markup (action-bar, modals, table head).
  if (typeof window.translatePage === "function") window.translatePage();
})();
