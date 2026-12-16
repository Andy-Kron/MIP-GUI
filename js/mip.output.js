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
  // All devices on one page. Tuners and modulators are addressed by a running
  // id: (headend - 1) * 16 + local number.
  const TC = MipConfig.TUNER_COUNT;
  const hidOf = (id) => Math.floor((id - 1) / TC) + 1;
  const numOf = (id) => ((id - 1) % TC) + 1;
  const HEADENDS = MipConfig.headends();
  const MULTI = HEADENDS.length > 1;
  const CFGS = {};
  HEADENDS.forEach((h) => { CFGS[h] = MipConfig.buildServicesFromScan(MipConfig.load(h)); });
  const modeOfHeadend = (h) => CFGS[h].output.tstype;
  const ALL_TUNERS = HEADENDS.flatMap((h) =>
    MipConfig.loadTuners(h).map((tn) => ({ n: (h - 1) * TC + tn.n, hid: h })));
  const TUNERS = ALL_TUNERS.filter((tn) => modeOfHeadend(tn.hid) === "spts");
  const svcsOf = (id) => CFGS[hidOf(id)].services[numOf(id)] || [];
  // Modulators of all MPTS headends; `uid` is non-enumerable so it is never saved.
  const MPTS = HEADENDS.filter((h) => modeOfHeadend(h) === "mpts").flatMap((h) =>
    CFGS[h].mpts.map((m) => Object.defineProperty(m, "uid", { value: (h - 1) * TC + m.id, configurable: true })));
  // Headend filter: "all" or an id (shared with the Input page).
  let heFilter = +localStorage.getItem("mip-headend-filter") || "all";
  if (heFilter !== "all" && HEADENDS.indexOf(heFilter) === -1) heFilter = "all";
  const inView = (h) => heFilter === "all" || heFilter === h;
  const hasSpts = () => HEADENDS.some((h) => inView(h) && modeOfHeadend(h) === "spts");
  const hasMpts = () => HEADENDS.some((h) => inView(h) && modeOfHeadend(h) === "mpts");
  const mptsView = () => MPTS.filter((m) => inView(hidOf(m.uid)));
  const mptsName = (id) => (MULTI ? window.headendTag(hidOf(id)) + " " : "") + "M" + numOf(id);
  const headendBadge = (h) => MULTI ? `<span class="badge badge-ghost badge-sm">${window.headendTag(h)}</span>` : "";
  let sptsSort = { col: null, dir: null };  // 'name'|'ip'|null — Port/Output mode aren't sortable
  let ovNameSearch = ""; // SPTS service-name search filter, lowercased
  // SPTS filter bar (mirrors TS-Processing's Programs-tab filter — Type/
  // Encryption/4th-block — with Encryption swapped for Output mode and the
  // 4th block repurposed as a destination-status filter).
  let ovTypeFilter = "all"; // 'all'|'TV'|'Radio'|'Data'
  let ovModeFilter = "all"; // 'all'|'off'|'UDP'|'RTP'
  let ovDestFilter = "all"; // 'all'|'missing'|'duplicate'
  let ovNameFilter = "all"; // 'all'|'duplicate' — program names that occur more than once
  let sptsConflictSet = new Set(); // "T{n}_{sid}" keys with a duplicate active destination, recomputed by checkDestDuplicates
  let mptsSelected = null;   // modulator open in the detail (running id), none on load
  let detail = null;         // the mounted clone of #mpts-detail-template, or null
  const mptsSnap = new Map(); // saved state per modulator (running id), for the shared foot
  let sptsOpen = null;       // "tunerId_sid" of the open program
  let sptsDetail = null;     // the mounted clone of #spts-detail-template
  const wide = window.matchMedia("(min-width: 64rem)");      // MPTS: detail beside the rail
  const sptsWide = window.matchMedia("(min-width: 48rem)");  // SPTS: table with inline fields
  const rowEdit = window.matchMedia("(min-width: 40rem)");   // MPTS: fields in the rail rows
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
  // by Apply/Discard model state. Keys "T{n}_{sid}". Drives Quick settings'
  // target set: non-empty selection narrows the batch to the picked rows,
  // empty selection falls back to every visible (filtered) row as before.
  // Mirrors Processing's MPTS/LCN selection pattern (mip.processing.js).
  const sptsSelection = new Set();
  let sptsLastPick = null;  // {tN, sid} anchor for shift-range

  // Writes only the headends whose streams or modulators changed. The mode is
  // per headend, so SPTS rows and modulators (one foot each) never mix.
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

  // === MPTS bitrate calculation ====================================
  // VBR: sum of service bitrates (no padding); CBR auto: services + SI/PSI
  // overhead + ~5% null padding + PCR; CBR: user-defined fixed rate.
  function mptsDisplayBitrate(m, svcBitrate) {
    // Always one fixed decimal place (38 → "38.0", 38.5 → "38.5").
    if (m.rate === "CBR") return (+m.cbr || 0).toFixed(1);
    if (m.rate === "VBR") return (+svcBitrate || 0).toFixed(1);
    if (svcBitrate === 0) return "0.0";
    const sipsiOverhead = 0.8;
    const nullPadding = svcBitrate * 0.05;
    const pcrOverhead = 0.1;
    return (svcBitrate + sipsiOverhead + nullPadding + pcrOverhead).toFixed(1);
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
  // "ip:port" of every switched-on SPTS stream, across all headends; `skip`
  // holds "tunerId_sid" rows that are checked from their live inputs instead.
  function sptsDestKeys(skip) {
    const keys = [];
    TUNERS.forEach((tu) => svcsOf(tu.n).forEach((s) => {
      if (!s.select || s.streamOn === false || !s.ip || (skip && skip.has(tu.n + "_" + s.id))) return;
      keys.push(s.ip + ":" + svcPort(s));
    }));
    return keys;
  }
  // The same for the switched-on modulators; a shared IP with different ports
  // is not a duplicate. `skip` leaves one modulator out.
  const mptsDestKey = (ip, port) => ip + ":" + (+port || 0);
  const mptsDestKeys = (skip) => MPTS.filter((m) => m.uid !== skip && m.active !== false && m.ip)
    .map((m) => mptsDestKey(m.ip, m.port));

  // Destinations share one network, so every headend counts, visible or not.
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
      const seen = new Map();
      rows.forEach((row) => {
        const modeEl = row.querySelector("[data-ov-mode]");
        if (!modeEl || modeEl.value === "off") return;   // off rows can't conflict
        const ipEl = row.querySelector("[data-ov-dest]");
        const portEl = row.querySelector("[data-ov-port]");
        const ip = ipEl ? ipEl.value.trim() : "";
        const port = portEl ? portEl.value.trim() : "";
        if (!ip || !window.isValidDestIp(ip) || !port || !window.isValidPort(port)) return;
        const key = ip + ":" + port;
        if (!seen.has(key)) seen.set(key, []);
        seen.get(key).push(row);
      });
      sptsConflictSet = new Set();
      const inDom = new Set(rows.map((row) => row.dataset.spts));
      const elsewhere = new Set(sptsDestKeys(inDom).concat(mptsDestKeys()));
      seen.forEach((rowsForKey, key) => {
        if (rowsForKey.length <= 1 && !elsewhere.has(key)) return;
        rowsForKey.forEach((row) => sptsConflictSet.add(row.dataset.spts));
      });
      // A shared destination is informational only (input-warning) — duplicate
      // multicast addresses are legitimate and stay switchable/applyable;
      // only a genuinely malformed IP blocks apply (input-error).
      rows.forEach((row) => {
        const ipEl = row.querySelector("[data-ov-dest]");
        const portEl = row.querySelector("[data-ov-port]");
        const conflict = sptsConflictSet.has(row.dataset.spts);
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
    // The fields in the rail rows or, below 40rem, in the open detail. A
    // range-invalid IP blocks apply (input-error); a destination shared with
    // another active modulator or SPTS stream is informational only
    // (input-warning) — duplicate multicast addresses are legitimate. Off
    // modulators can't conflict — they don't emit.
    const spts = new Set(sptsDestKeys());
    document.querySelectorAll("#ov-mgrid [data-ov-dest]").forEach((inp) => {
      const uid = +(inp.closest("tr[data-mpts]")?.dataset.mpts || mptsSelected);
      const m = MPTS.find((x) => x.uid === uid);
      if (!m) return;
      const v = inp.value.trim();
      const key = mptsDestKey(v, m.port);
      const isDup = !!v && m.active !== false && (mptsDestKeys(uid).includes(key) || spts.has(key));
      const isInvalidRange = !!v && !window.isValidDestIp(v);
      inp.classList.toggle("input-error", isInvalidRange);
      inp.classList.toggle("input-warning", !isInvalidRange && isDup);
      inp.title = isDup ? t("Duplicate destination") : "";
      const port = inp.closest("tr[data-mpts]")?.querySelector('[data-r="port"]') || detail?.querySelector('[data-f="port"]');
      port?.classList.toggle("input-warning", isDup);
    });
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
      if (trimmed === "") { m.srcPort = 1000; syncMptsState(); return; }
      const n = +trimmed;
      if (!Number.isInteger(n) || n < 1000 || n > 65535) return;  // invalid: keep model, border-tint stays
      v = n;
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
    document.getElementById("ov-mgrid-wrap")?.classList.toggle("mt-6", spts && mpts);
    if (spts) renderSpts();
    else document.getElementById("ov-streams-tbody").innerHTML = "";
    if (mpts) renderMpts();
    else {
      closeMptsDetail();
      document.getElementById("ov-mrail-host").innerHTML = "";
    }
    syncToolButtons();
  }

  // Effective output port. Old scanned services keep model port 0 (the field
  // shows 1234 as a fallback, no load-time normalize) — treat 0/empty as the
  // 1234 default so conflicts match what the user sees.
  function svcPort(s) { return +s.port || 1234; }

  // Model-based duplicate-destination lookup ("ip:port" keys shared by 2+ on
  // services) — used by the Destination-status filter. Independent of
  // checkDestDuplicates()'s DOM-based conflict detection, which stays scoped
  // to live-edit feedback (red/yellow input borders while typing); an off
  // service can't conflict, same rule both places use.
  function sptsDupDestKeys() {
    const counts = {};
    TUNERS.forEach((tu) => svcsOf(tu.n).forEach((s) => {
      if (!s.select || s.streamOn === false || !s.ip || !s.port) return;
      const k = s.ip + ":" + s.port;
      counts[k] = (counts[k] || 0) + 1;
    }));
    const dup = new Set();
    Object.keys(counts).forEach((k) => { if (counts[k] > 1) dup.add(k); });
    return dup;
  }

  // Every routed (select) SPTS program, ignoring all filters — the "{total}"
  // half of the filter bar's/modal's "{visible} of {total}" counter.
  function sptsRawCount() {
    let n = 0;
    TUNERS.forEach((tu) => { if (inView(tu.hid)) svcsOf(tu.n).forEach((s) => { if (s.select) n++; }); });
    return n;
  }

  // Selected programs (as rendered on the Output tab), filtered by the filter
  // bar (Type/Output/Duplicate) + search and sorted — the
  // single source of truth for both the table body and the Quick Settings
  // batch targets. sptsBatchTargets() narrows this to the picked rows —
  // Quick settings only ever act on the selection.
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
          tsId: ids.tsId, onId: ids.onId, svc: s,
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
      const dupKeys = sptsDupDestKeys();
      list = list.filter((x) => x.ip && x.port && dupKeys.has(x.ip + ":" + x.port));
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
  window.clearSptsSelection = function () { sptsSelection.clear(); render(); };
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
  // syncTspFilterModal/renderTspChipRow) — same button+modal+chip-row shape,
  // Encryption swapped for Output mode (not relevant on this page) and the
  // 4th block repurposed as a destination-status filter.
  window.ovFilterType = function (v) { ovTypeFilter = v || "all"; render(); };
  window.ovFilterMode = function (v) {
    ovModeFilter = v || "all";
    if (ovModeFilter !== "all" && ovDestFilter === "missing") ovDestFilter = "all";
    render();
  };
  window.ovFilterDest = function (v) {
    ovDestFilter = v || "all";
    if (ovDestFilter === "missing") ovModeFilter = "all";
    render();
  };
  window.ovFilterName = function (v) { ovNameFilter = v || "all"; render(); };
  // Filter modal: toggle buttons, a second click clears.
  window.ovToggleName = function () { window.ovFilterName(ovNameFilter === "duplicate" ? "all" : "duplicate"); };
  window.ovToggleDest = function (v) { window.ovFilterDest(ovDestFilter === v ? "all" : v); };
  window.ovToggleMode = function (v) { window.ovFilterMode(ovModeFilter === v ? "all" : v); };

  // Search counts too, matching the LCN/Processing convention — drives the
  // Filter button's badge.
  function ovActiveFilterCount() {
    let n = 0;
    if (ovNameSearch) n++;
    if (ovTypeFilter !== "all") n++;
    if (ovModeFilter !== "all") n++;
    if (ovDestFilter !== "all") n++;
    if (ovNameFilter !== "all") n++;
    return n;
  }

  // Inserts/refreshes the toolbar filters and the Filter button right
  // after the search label, same data-qfilter insertion trick as
  // renderTspFilterBar (no wrapper element — display:contents breaks
  // flex-wrap in Chromium/WebKit, S37). Also keeps the modal + chip row in
  // sync — all three share one active-filter state, refreshed together.
  function renderOvFilterBar() {
    if (!window.mountFilterButton({
      searchId: "ov-ab-search", modalId: "ov-filter-modal", activeCount: ovActiveFilterCount(), textFrom: "sm",
    })) return;
    renderOvToolbarFilters();
    syncOvFilterModal();
    renderOvChipRow();
  }

  // Filters directly in the toolbar while the table card is wide enough, the Filter button and its modal below
  // that (container query, same pattern as Programs/LCN on Processing). The Device filter stays above the card,
  // it applies to the MPTS outputs too.
  function renderOvToolbarFilters() {
    const { BAR_BP, renderBarFilters } = window.barFilters;
    const searchLabel = document.getElementById("ov-ab-search").closest("label");
    const bp = BAR_BP[69]; // needs 68.3rem (measured, German, search at its 12rem minimum)
    searchLabel.nextElementSibling.classList.add(bp.showButton, "btn-sm"); // the Filter button
    renderBarFilters(searchLabel, [
      // "No address" and the output modes are one choice; it excludes "Duplicate address" the same way.
      { name: t("Output"), label: t("Output:"), group: [
        { col: "dest", join: [["missing", t("No address")]], handler: "ovFilterDest", value: ovDestFilter, tip: t("Destination IP or port missing") },
        { col: "mode", join: [["off", t("Off")], ["UDP", "UDP"], ["RTP", "RTP"]], handler: "ovFilterMode", value: ovModeFilter },
      ] },
      { name: t("Duplicates"), label: t("Duplicate:"), group: [
        { col: "name", join: [["duplicate", t("Name")]], handler: "ovFilterName", value: ovNameFilter, tip: t("Duplicate program name") },
        { col: "dest", join: [["duplicate", t("Address")]], handler: "ovFilterDest", value: ovDestFilter, tip: t("Duplicate address and port") },
      ] },
      { col: "type", name: t("Type"), join: ["TV", "Radio", "Data"], handler: "ovFilterType", value: ovTypeFilter },
    ], bp);
  }

  // Reflects the current filter state into the modal's controls. No Apply/
  // Cancel — every control fires immediately via onchange/onclick, "Done"
  // just closes.
  function syncOvFilterModal() {
    const syncJoin = window.syncFilterJoin;
    syncJoin("ov-fm-type", "data-ov-type", ovTypeFilter);
    // Toggle buttons without an "All" entry.
    document.querySelectorAll("#ov-filter-modal [data-ov-name], #ov-filter-modal [data-ov-dest], #ov-filter-modal [data-ov-mode]").forEach((btn) => {
      const d = btn.dataset;
      const on = d.ovName ? ovNameFilter === d.ovName : d.ovDest ? ovDestFilter === d.ovDest : ovModeFilter === d.ovMode;
      btn.classList.toggle("btn-primary", on);
      btn.setAttribute("aria-pressed", on);
    });
  }

  // Chip row: one badge per active filter (click = clear just that filter),
  // "Reset all" + the "{visible} of {total}" counter. Hidden entirely while
  // no filter is active.
  function renderOvChipRow() {
    const row = document.getElementById("ov-chiprow");
    const list = document.getElementById("ov-chiplist");
    if (!row || !list) return;

    const chip = (label, kind) => window.filterChip(label, kind, "ovClearFilter");

    let chips = "";
    if (ovNameSearch) chips += chip('"' + ovNameSearch + '"', "search");
    if (ovDestFilter === "missing") chips += chip(t("Output:") + " " + t("No address"), "dest");
    if (ovModeFilter !== "all") chips += chip(t("Output:") + " " + (ovModeFilter === "off" ? t("Off") : ovModeFilter), "mode");
    if (ovNameFilter !== "all") chips += chip(t("Duplicate:") + " " + t("Name"), "name");
    if (ovDestFilter === "duplicate") chips += chip(t("Duplicate:") + " " + t("Address"), "dest");
    if (ovTypeFilter !== "all") chips += chip(t(ovTypeFilter), "type");

    if (!chips) { row.hidden = true; return; }
    row.hidden = false;
    list.innerHTML = chips;
  }

  window.ovClearFilter = function (kind) {
    if (kind === "search") window.ovClearNameSearch();
    else if (kind === "type") { ovTypeFilter = "all"; render(); }
    else if (kind === "mode") { ovModeFilter = "all"; render(); }
    else if (kind === "dest") { ovDestFilter = "all"; render(); }
    else if (kind === "name") { ovNameFilter = "all"; render(); }
  };
  window.resetOvFilters = function () {
    ovNameSearch = ""; ovTypeFilter = "all"; ovModeFilter = "all"; ovDestFilter = "all"; ovNameFilter = "all";
    const el = document.getElementById("ov-ab-search");
    if (el) el.value = "";
    render();
  };

  // Refreshes the "{visible} of {total}" text in both the chip row and the
  // filter modal's footer. Called at the end of every renderSpts() once the
  // filter chain (incl. search) has produced the final visible count.
  function updateOvFilterCounts(visible, total) {
    const txt = visible + " " + t("of") + " " + total;
    const chipCount = document.getElementById("ov-chip-count");
    if (chipCount) chipCount.textContent = txt;
    const fmTotal = document.getElementById("ov-fm-total");
    if (fmTotal) fmTotal.textContent = txt;
    // Toolbar's persistent total counter — always the plain total, not
    // filter-dependent (the chip row above already covers "{visible} of
    // {total}" once a filter is active). Twin of the LCN tab's ov-lcn-total.
    const totalEl = document.getElementById("ov-spts-total");
    if (totalEl) totalEl.textContent = total + " " + t("Programs");
  }

  function renderSpts() {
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
    thead.innerHTML = `
      <tr>
        ${MULTI ? `<th class="hidden lg:table-cell">${t("Device")}</th>` : ""}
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
      .map(renderCombinedEitRow).join("");
    let html = "";
    if (list.length === 0 && !combinedRow) {
      const msg = (ovNameSearch || ovActiveFilterCount() > 0)
        ? t("No programs match")
        : t("No streams") + " — " + t("select programs in Processing first");
      html = window.emptyRow(MULTI ? 7 : 6, msg);
    } else {
      list.forEach((s) => { html += renderSptsRow(s, dupSvcs); });
      html += combinedRow;
    }
    document.getElementById("ov-streams-tbody").innerHTML = html;
    placeSptsDetail(list);
    finishSptsRender(list);
  }

  function finishSptsRender(list) {
    checkDestDuplicates();
    refreshSptsSelectionBar();
    renderOvFilterBar();
    updateOvFilterCounts(list.length, sptsRawCount());
  }

  function renderSptsRow(s, dupSvcs) {
    const svcDup = dupSvcs[s.name + "|" + s.sidShown];
    // A stream without a destination can't actually emit, but the mode select
    // stays fully usable (UDP/RTP included) — applyF auto-disables + toasts on
    // Apply instead (CLAUDE.md §9 rule 15). Mirror Processing's convention:
    // dim the service name whenever the row is effectively off.
    const hasDest = !!s.ip && !!s.port;
    const mode = s.streamOn ? s.proto : "off";
    const effOn = mode !== "off" && hasDest;
    const dimmed = effOn ? "" : " text-base-content/80";
    const svcDupBadge = svcDup
      ? ` <span class="ico ico-triangle-warn ico-14 text-warning" title="${t("Duplicate program")}"></span>`
      : "";

    const picked = isSptsSelected(s.tN, s.sid);
    const rowClasses = [sptsRowDirty(s.tN, s.sid) ? "ov-row-dirty" : "", picked ? "bg-primary/10" : ""]
      .filter(Boolean).join(" ");
    const rowCls = rowClasses ? ` class="${rowClasses}"` : "";
    return `
      <tr data-spts="${s.tN}_${s.sid}" data-pick data-tn="${s.tN}" data-sid="${s.sid}"
          aria-current="${s.tN + "_" + s.sid === sptsOpen}"${rowCls}>
        ${MULTI ? `<td class="hidden lg:table-cell">${window.deviceChip(hidOf(s.tN))}</td>` : ""}
        <td class="max-w-72 cursor-pointer${dimmed}" data-ov-namecell
            title="${t("Click to select — Shift-click to select a range")}">
          <div class="flex items-center gap-1">
            <span class="truncate${effOn ? " font-semibold" : ""}" title="${window.escapeHtml(s.name)}">${window.escapeHtml(s.name)}</span>
            ${svcDupBadge}
          </div>
        </td>
        <td>
          <input type="text" class="input w-40"
                 maxlength="15" data-ov-dest value="${s.ip || ""}"
                 placeholder="${t("Destination IP")}" data-i18n-placeholder="Destination IP"
                 oninput="ovValidateIp(this)"
                 onchange="setSvcStream(${s.tN},${s.sid},'ip',this.value)">
        </td>
        <td>
          <input type="text" class="input w-20" inputmode="numeric"
                 maxlength="5" minlength="4" data-ov-port value="${s.port || ""}"
                 placeholder="1234"
                 oninput="ovValidatePort(this)"
                 onchange="setSvcStream(${s.tN},${s.sid},'port',this.value)">
        </td>
        <td>
          <select class="select w-24" data-ov-mode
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
  function renderCombinedEitRow(h) {
    const cm = CFGS[h].sipsi && CFGS[h].sipsi.eit && CFGS[h].sipsi.eit.combinedMulticast;
    if (!cm || !cm.enabled) return "";
    return `
      <tr class="bg-base-200/40">
        ${MULTI ? `<td class="hidden lg:table-cell">${window.deviceChip(h)}</td>` : ""}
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
    thead.innerHTML = `<tr><th><span class="flex flex-wrap gap-x-4">${sort("name", "Program name")}${sort("ip", "Destination IP")}</span></th><th class="w-24 text-center hidden sm:table-cell">${t("Mode")}</th><th class="w-16"></th></tr>`;

    const counts = {};
    sptsDestKeys().concat(mptsDestKeys()).forEach((k) => { counts[k] = (counts[k] || 0) + 1; });
    const html = list.map((s) => renderSptsCompactRow(s, dupSvcs, counts));
    const tbody = document.getElementById("ov-streams-tbody");
    const rows = [...tbody.querySelectorAll(":scope > tr[data-compact]")];
    // Replace the rows one by one where possible: the open detail row then
    // stays put and keeps its focus.
    if (rows.length && rows.length === list.length
        && rows.every((r, i) => r.dataset.spts === list[i].tN + "_" + list[i].sid)) {
      rows.forEach((r, i) => { r.outerHTML = html[i]; });
    } else {
      sptsDetail?.remove();
      const eit = HEADENDS.filter((h) => inView(h) && modeOfHeadend(h) === "spts")
        .map(renderCombinedEitCompactRow).join("");
      tbody.innerHTML = html.join("") + eit || window.emptyRow(3, ovActiveFilterCount() > 0
        ? t("No programs match") : t("No streams") + " — " + t("select programs in Processing first"));
    }
    placeSptsDetail(list);
  }

  function renderSptsCompactRow(s, dupSvcs, counts) {
    const key = s.tN + "_" + s.sid;
    const on = s.streamOn && !!s.ip && !!s.port;
    const dupDest = s.streamOn && !!s.ip && counts[s.ip + ":" + (+s.port || 1234)] > 1;
    const picked = isSptsSelected(s.tN, s.sid);
    const rowClasses = [sptsRowDirty(s.tN, s.sid) ? "ov-row-dirty" : "", picked ? "bg-primary/10" : ""]
      .filter(Boolean).join(" ");
    const svcDupBadge = dupSvcs[s.name + "|" + s.sidShown]
      ? `<span class="ico ico-triangle-warn ico-14 text-warning" title="${t("Duplicate program")}"></span>` : "";
    const dest = s.ip ? window.escapeHtml(s.ip + ":" + (s.port || "—")) : "—";
    const warn = dupDest
      ? `<span class="ico ico-triangle-warn ico-14" role="img" aria-label="${t("Duplicate destination")}" title="${t("Duplicate destination")}"></span>` : "";
    const badge = !s.streamOn ? "" : (dupDest || !on ? " badge-warning" : " badge-success");
    return `
      <tr data-spts="${key}" data-compact data-tn="${s.tN}" data-sid="${s.sid}" aria-current="${key === sptsOpen}"
          class="cursor-pointer ${rowClasses}">
        <td>
          <div class="flex items-center gap-1 min-w-0">
            <span class="truncate${on ? " font-semibold" : " text-base-content/80"}">${window.escapeHtml(s.name)}</span>
            ${svcDupBadge}
          </div>
          <div class="flex items-center gap-1 min-w-0 text-sm ${dupDest ? "text-warning" : "text-base-content/70"}">
            <span class="truncate">${dest}</span>${warn}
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
    sptsDetail?.querySelectorAll('[data-slot="device-dt"], [data-slot="device"]').forEach((e) => { e.hidden = !MULTI || wide.matches; });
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
    const ids = { tuner: numOf(s.tN), type: t(s.type || ""), sid: s.sidShown, tsid: s.tsId, onid: s.onId,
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
    fitSptsDetailSpan();
  }
  // The detail cell spans the columns that are actually shown. Counting hidden
  // cells (e.g. Mode below 40rem, Device below 64rem) would add a phantom column
  // to the fixed-layout table and shift it sideways.
  function fitSptsDetailSpan() {
    const row = sptsDetail?.closest("tr")?.previousElementSibling;
    const cell = sptsDetail?.closest("td");
    if (!row || !cell) return;
    cell.colSpan = [...row.cells].filter((c) => getComputedStyle(c).display !== "none").length;
  }

  // === MPTS ========================================================
  // Capacity-bar scale (mirrors the TS-Processing modulator panel). MPTS rows are
  // expandable: the detail shows fill rate, alias, TSID/ONID and the contained
  // programs. Expanded modulator ids live in a session Set (survives table
  // re-renders); no persistence.
  // === MPTS state ====================================================
  // All modulators share one Discard / Apply at the foot of the rail card. From
  // 40rem destination, port and mode are edited in the rail rows, below that in
  // the detail.
  const openMpts = () => MPTS.find((m) => m.uid === mptsSelected);
  const mptsState = (m) => JSON.stringify(m);
  const mptsDirty = (m) => mptsState(m) !== mptsSnap.get(m.uid);
  const takeMptsSnapshot = () => MPTS.forEach((m) => mptsSnap.set(m.uid, mptsState(m)));
  const mptsInvalid = () => document.querySelectorAll("#ov-mgrid .input-error");
  // Marks changed rows and the foot, and feeds the shell's leave-page guard.
  function syncMptsState() {
    MPTS.forEach((m) => {
      document.querySelector(`#ov-mrail-host > tr[data-mpts="${m.uid}"]`)?.classList.toggle("ov-row-dirty", mptsDirty(m));
    });
    const changed = MPTS.some(mptsDirty) || mptsInvalid().length > 0;
    window.MIP_DIRTY = dirty || changed;
    document.getElementById("ov-mpts-foot").classList.toggle("is-dirty", changed);
  }
  // Drops rejected (red) values, so the next paint shows the model again.
  const clearMptsErrors = () => mptsInvalid().forEach((el) => el.classList.remove("input-error"));
  // Leaves a focused field first (its change reaches the model), so the next
  // paint may overwrite it. Safari does not move focus to a clicked button.
  const blurMptsField = () => {
    if (document.getElementById("ov-mgrid").contains(document.activeElement)) document.activeElement.blur();
  };
  // Keep what is being typed and what was rejected.
  function paintField(el, value) {
    if (el !== document.activeElement && !el.classList.contains("input-error")) el.value = value;
  }
  // Opens a modulator's detail (row click and deep links).
  window.selectMptsMod = function (id) {
    if (id === mptsSelected) return;
    closeMptsDetail();
    mptsSelected = id;
    renderMpts();
  };
  function requestCloseMpts() {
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
    document.getElementById("ov-mdetail-empty").hidden = false;
    syncMptsState();
  }
  // Checks and saves every changed modulator.
  function applyMpts() {
    blurMptsField();
    if (mptsInvalid().length || computeMptsBad().size) {
      window.showToast?.(t("Fix invalid values before applying"), { variant: "warning", duration: 5000 });
      window.addLog?.("warn", t("Output apply blocked"));
      return;
    }
    let autoOff = 0;
    MPTS.filter(mptsDirty).forEach((m) => {
      if (m.ip) m.ip = String(m.ip).split(".").map((p) => String(+p)).join(".");   // drop leading zeros
      if (m.active !== false && (!m.ip || !m.port)) { m.active = false; autoOff++; }
    });
    if (autoOff) {
      window.showToast?.(autoOff + " " + t("stream(s) auto-disabled — missing IP or port"), { variant: "warning", duration: 5000 });
    }
    if (!saveConfig("mpts")) return;
    takeMptsSnapshot();
    window.showToast?.(t("Output configuration applied"), { variant: "success" });
    window.addLog?.("info", t("Output config saved by admin"));
    renderMpts();
  }
  function discardMpts() {
    blurMptsField();
    MPTS.forEach((m) => {
      if (mptsDirty(m)) Object.assign(m, JSON.parse(mptsSnap.get(m.uid)));
    });
    clearMptsErrors();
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
    const dup = new Set();
    const dupKeys = window.findDuplicates(mptsDestKeys());
    const spts = new Set(sptsDestKeys());
    MPTS.forEach((m) => {
      if (m.active === false || !m.ip) return;
      const key = mptsDestKey(m.ip, m.port);
      if (dupKeys[key] || spts.has(key)) dup.add(m.uid);
    });
    return dup;
  }

  function getMptsServices(id) {
    const out = [];
    ALL_TUNERS.filter((tu) => tu.hid === hidOf(id)).forEach((tu) => svcsOf(tu.n).forEach((s) => {
      if (s.select && s.mpts === numOf(id)) out.push({ svc: s, tN: tu.n });
    }));
    return out;
  }

  // One rail row. Below 40rem the destination is a second line under the
  // output number, like the compact SPTS rows. The fields carry data-r; the delegated listeners at init
  // write them to the model. Cell contents are filled by paintMptsRow().
  function mptsRowHtml(m) {
    const edit = rowEdit.matches;
    const num = `<button type="button" class="font-semibold cursor-pointer${edit ? " px-2" : ""}">M${m.id}</button>`;
    const cells = edit
      ? `<td class="text-center">${num}</td>
         <td><input type="text" class="input w-40" maxlength="15" data-r="ip" data-ov-dest
              placeholder="${t("Destination IP")}" aria-label="M${m.id} ${t("Destination IP")}"></td>
         <td><input type="text" class="input w-20" inputmode="numeric" maxlength="5" minlength="4" data-r="port"
              placeholder="1234" aria-label="M${m.id} ${t("Dest. Port")}"></td>
         <td><select class="select w-24" data-r="mode" aria-label="M${m.id} ${t("Output mode")}">
              <option value="off">${t("Off")}</option><option value="UDP">UDP</option><option value="RTP">RTP</option>
             </select></td>`
      : `<td>${num}<div class="text-sm whitespace-nowrap" data-c="dest"></div></td>
         <td class="text-center"><span class="badge badge-soft whitespace-nowrap" data-c="mode"></span></td>`;
    return `<tr data-mpts="${m.uid}" class="cursor-pointer">
        ${MULTI ? `<td>${window.deviceChip(hidOf(m.uid))}</td>` : ""}
        ${cells}
        <td class="text-end"><span class="row-chevron ico ico-muted ico-chevron-down ico-20" aria-hidden="true"></span></td>
      </tr>`;
  }

  // warn = invalid or duplicate destination of an active modulator.
  function paintMptsRow(row, m, warn) {
    row.setAttribute("aria-current", m.uid === mptsSelected);
    const off = m.active === false;
    const mode = off ? "off" : String(m.proto || "udp").toUpperCase();
    if (rowEdit.matches) {
      paintField(row.querySelector('[data-r="ip"]'), m.ip || "");
      paintField(row.querySelector('[data-r="port"]'), m.port || "");
      row.querySelector('[data-r="mode"]').value = mode;
      return;
    }
    const bad = !off && warn;
    const dest = row.querySelector('[data-c="dest"]');
    dest.textContent = m.ip ? m.ip + ":" + (m.port || "—") : "—";
    dest.classList.toggle("text-warning", bad);
    dest.classList.toggle("text-base-content/70", !bad);
    const badge = row.querySelector('[data-c="mode"]');
    badge.textContent = off ? t("Off") : mode;
    badge.classList.toggle("badge-success", !off && !warn);
    badge.classList.toggle("badge-warning", !off && warn);
    badge.title = !off && warn ? t("Check destination") : "";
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
    // rebuilt only when the list or the row layout changes, so focus, typed
    // text and the inline detail row survive a repaint.
    document.getElementById("ov-mrail-device").hidden = !MULTI;
    const rail = document.getElementById("ov-mrail-host");
    const layout = (rowEdit.matches ? "edit " : "text ") + list.map((m) => m.uid).join();
    if (rail.dataset.layout !== layout) {
      detail?.remove();
      rail.innerHTML = list.map(mptsRowHtml).join("");
      rail.dataset.layout = layout;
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
    }
    checkDestDuplicates();
    syncMptsState();
  }

  // === MPTS detail ==================================================
  // One clone of #mpts-detail-template for the selected modulator, placed
  // beside the rail (>=64rem) or as a row under it — like the Input page.
  // Edits go straight to the model and are committed by the rail card's foot.
  function createMptsDetail() {
    const node = document.getElementById("mpts-detail-template").content.firstElementChild.cloneNode(true);
    const f = (name) => node.querySelector(`[data-f="${name}"]`);
    const set = (name) => (e) => window.setMptsProp(mptsSelected, name, e.target.value);
    f("alias").addEventListener("change", set("alias"));
    f("mode").addEventListener("change", (e) => window.setMptsOutputMode(mptsSelected, e.target.value));
    f("ip").addEventListener("input", (e) => window.ovValidateIp(e.target));
    f("ip").addEventListener("change", set("ip"));
    f("port").addEventListener("input", (e) => window.ovValidatePort(e.target));
    f("port").addEventListener("change", set("port"));
    f("srcPort").addEventListener("input", (e) => window.ovValidateSrcPort(e.target));
    f("srcPort").addEventListener("change", set("srcPort"));
    f("rate").addEventListener("change", set("rate"));
    f("cbr").addEventListener("change", (e) => window.setMptsProp(mptsSelected, "cbr", +e.target.value));
    node.querySelector(".detail-close").addEventListener("click", requestCloseMpts);
    node.addEventListener("input", syncMptsState);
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
        cell.colSpan = selected.cells.length;
        cell.appendChild(detail);
        rail.querySelector(`[data-mpts="${mptsSelected}"]`).after(row);
      }
    }
    oldRow?.remove();
  }

  function paintMptsDetail(m) {
    const svcs = getMptsServices(m.uid);
    const totalBr = svcs.reduce((sum, item) => sum + (item.svc.br || 0), 0);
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
    // From 40rem the rail row has mode, destination and port.
    ["mode", "ip", "port"].forEach((name) => { f(name).closest("fieldset").hidden = rowEdit.matches; });
    if (!rowEdit.matches) {
      f("mode").value = m.active === false ? "off" : m.proto;
      paintField(f("ip"), m.ip || "");
      paintField(f("port"), m.port || "");
    }
    paintField(f("srcPort"), m.srcPort != null ? m.srcPort : 1000);
    f("rate").value = m.rate;
    f("cbr").value = mptsDisplayBitrate(m, totalBr);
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
      // Long program names scroll sideways instead of wrapping.
      progs = `
        <div class="overflow-x-auto">
        <table class="table table-narrow table-flat whitespace-nowrap">
          <thead>
            <tr>
              <th></th>
              <th>${t("Program name")}</th>
              <th>${t("Type")}</th>
              <th><span class="ico ico-lock-filled" title="${t("CA")}" aria-label="${t("CA")}"></span></th>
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

  // === MPTS batch (flat single-panel form) ==========================
  // A singleton <dialog>, a fields region built once on open, a preview
  // region refreshed live (same shape the SPTS batch below mirrors). Empty inputs /
  // "— unchanged" selects leave the corresponding field untouched. One Apply
  // writes only real diffs. No CAM (CAM is per-service, set in TS-Processing), no
  // octet-replace mode.
  const batchVals = { mode: "", ip: "", ipMode: "seq", port: "", portMode: "same", skip: false };

  function numToIp(v) {
    v = v >>> 0;
    return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].join(".");
  }

  function ensureMptsBatchModal() {
    let dlg = document.getElementById("ov-batch-modal");
    if (dlg) return dlg;
    dlg = document.createElement("dialog");
    dlg.id = "ov-batch-modal";
    dlg.className = "modal";
    dlg.innerHTML =
      '<div class="modal-box max-w-[30rem] max-h-[96vh]" id="ov-batch-box"></div>' +
      '<form method="dialog" class="modal-backdrop"><button>close</button></form>';
    document.body.appendChild(dlg);
    return dlg;
  }

  // All 16 modulators — batch changes always apply to every modulator (no scope
  // split; the whole set is small enough to act on as one).
  function batchTargets() {
    return mptsView();
  }

  // Intended new {ip,port,proto,active} for target i (index in the target list).
  // Starts from the modulator's current values; only set batch fields override.
  // "off" only flips `active` — proto is left as-is (mirrors setMptsOutputMode's
  // last-protocol-preserved behavior at the row level).
  function computeBatchMod(m, i) {
    const out = { ip: m.ip || "", port: +m.port || 0, proto: m.proto || "UDP", active: m.active !== false };
    const f = batchVals;
    if (f.mode === "off") { out.active = false; }
    else if (f.mode === "UDP" || f.mode === "RTP") { out.active = true; out.proto = f.mode; }
    if (f.ip && window.isValidDestIp(f.ip)) {
      out.ip = f.ipMode === "seq" ? numToIp(window.ipToNum(f.ip) + i) : f.ip;
    }
    if (f.port && window.isValidPort(f.port)) {
      out.port = f.portMode === "seq" ? Math.min(65535, +f.port + i) : +f.port;
    }
    return out;
  }

  // Frequency map of resulting "ip:port" among active results + the dests of
  // active modulators NOT in the target set. A key with count > 1 is a collision.
  function batchCounts(results, targetIds) {
    const counts = {};
    MPTS.forEach((m) => {
      if (targetIds.has(m.uid)) return;
      if (m.active !== false && m.ip) {
        const k = m.ip + ":" + (+m.port || 0);
        counts[k] = (counts[k] || 0) + 1;
      }
    });
    results.forEach((r) => {
      if (r.active && r.ip && r.port) {
        const k = r.ip + ":" + r.port;
        counts[k] = (counts[k] || 0) + 1;
      }
    });
    return counts;
  }

  function renderBatchFieldsHtml() {
    const opt = (k, val, label) =>
      '<option value="' + val + '"' + (batchVals[k] === val ? " selected" : "") + ">" + label + "</option>";
    const bf = (label, inner, span2) =>
      '<fieldset class="fieldset' + (span2 ? " sm:col-span-2" : "") + '"><legend class="fieldset-legend">' +
      label + "</legend>" + inner + "</fieldset>";
    const bIn = (k, ph) =>
      '<input type="text" class="input w-full" value="' + window.escapeHtml(batchVals[k]) +
      '" placeholder="' + window.escapeHtml(ph) + '" oninput="batchInput(\'' + k + "',this.value)\">";
    const mode = (k) =>
      "<select class=\"select w-full\" onchange=\"batchInput('" + k + "',this.value)\">" +
      opt(k, "same", t("Same for all")) + opt(k, "seq", t("Sequential")) + "</select>";
    const outputModeSelect =
      "<select class=\"select w-full\" onchange=\"batchInput('mode',this.value)\">" +
      opt("mode", "", "— " + t("unchanged")) + opt("mode", "off", t("Off")) +
      opt("mode", "UDP", "UDP") + opt("mode", "RTP", "RTP") + "</select>";
    return '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
      bf(t("Destination IP"), bIn("ip", t("Destination IP"))) +
      bf(t("Assignment"), mode("ipMode")) +
      bf(t("Dest. Port"), bIn("port", t("Dest. Port"))) +
      bf(t("Assignment"), mode("portMode")) +
      bf(t("Output mode"), outputModeSelect, true) +
      "</div>";
  }

  // Live preview + collision warning. Recomputed on every field change; the
  // fields region stays untouched so typing keeps focus.
  window.refreshBatchPreview = function () {
    const box = document.getElementById("ov-batch-preview");
    if (!box) return;
    const targets = batchTargets();
    const ids = new Set(targets.map((m) => m.uid));
    const results = targets.map((m, i) => computeBatchMod(m, i));
    const counts = batchCounts(results, ids);
    let collide = 0;
    const rows = targets.map((m, i) => {
      const r = results[i];
      const coll = !!(r.active && r.ip && r.port && counts[r.ip + ":" + r.port] > 1);
      if (coll) collide++;
      const dest = (r.ip ? r.ip + ":" + r.port : "—") + " · " + (r.active ? r.proto : t("Off"));
      return { name: mptsName(m.uid), dest, coll };
    });
    const shown = rows.slice(0, 8);
    let list = shown.map((r) =>
      '<div class="flex items-center justify-between gap-2 tabular-nums' + (r.coll ? " text-error" : "") + '">' +
        '<span class="shrink-0">' + window.escapeHtml(r.name) + "</span>" +
        '<span class="truncate text-right">' + window.escapeHtml(r.dest) + "</span></div>").join("");
    if (rows.length > shown.length) list += '<div class="text-base-content/50">+' + (rows.length - shown.length) + "</div>";
    let html = '<div class="fieldset-legend mt-3">' + t("Result") + "</div>" +
      '<div class="rounded-box bg-base-200 p-2 text-sm flex flex-col gap-1 max-h-40 overflow-y-auto">' +
      (list || '<span class="text-base-content/50">—</span>') + "</div>";
    if (collide > 0) {
      html += '<div class="mt-2 text-sm text-warning">' + collide + "/" + targets.length + " " +
        t("collide with an existing destination") + "</div>" +
        '<label class="flex items-center gap-2 cursor-pointer text-sm mt-1">' +
        '<input type="checkbox" class="checkbox checkbox-primary"' + (batchVals.skip ? " checked" : "") +
        " onchange=\"batchInput('skip',this.checked)\">" + t("Skip colliding services") + "</label>";
    }
    box.innerHTML = html;
  };

  window.batchInput = function (k, v) { batchVals[k] = v; window.refreshBatchPreview(); };

  // Build the modal shell once, fill fields + preview, show it.
  window.openMptsBatch = function () {
    const dlg = ensureMptsBatchModal();
    const box = document.getElementById("ov-batch-box");
    const n = batchTargets().length;
    box.innerHTML =
      '<h3 class="font-semibold text-lg mb-1">' + t("Quick settings") + "</h3>" +
      '<p class="text-sm text-base-content/70 mb-4">' + n + " " + t("Modulators") + "</p>" +
      '<div id="ov-batch-fields"></div>' +
      '<div id="ov-batch-preview"></div>' +
      '<div class="modal-action">' +
        '<button type="button" class="btn btn-ghost" ' +
          "onclick=\"document.getElementById('ov-batch-modal').close()\">" + t("Close") + "</button>" +
        '<button type="button" class="btn btn-primary px-8" onclick="applyMptsBatch()">' + t("Apply") + "</button>" +
      "</div>";
    document.getElementById("ov-batch-fields").innerHTML = renderBatchFieldsHtml();
    window.refreshBatchPreview();
    if (window.translatePage) window.translatePage(box);
    dlg.showModal();
  };

  window.applyMptsBatch = function () {
    const targets = batchTargets();
    const ids = new Set(targets.map((m) => m.uid));
    const results = targets.map((m, i) => computeBatchMod(m, i));
    const counts = batchCounts(results, ids);
    // Only the model changes; the foot's Apply saves.
    targets.forEach((m, i) => {
      const r = results[i];
      if (batchVals.skip && r.active && r.ip && r.port && counts[r.ip + ":" + r.port] > 1) return;
      if (r.ip !== (m.ip || "")) m.ip = r.ip;
      if (r.port !== (+m.port || 0)) m.port = r.port;
      if (r.proto !== (m.proto || "UDP")) m.proto = r.proto;
      if (r.active !== (m.active !== false)) m.active = r.active;
    });
    document.getElementById("ov-batch-modal")?.close();
    blurMptsField();
    clearMptsErrors();
    render();
  };

  // === SPTS batch (flat single-panel form) ==========================
  // Mirrors the MPTS batch above: same fields (Destination IP/Port with a
  // Same-for-all/Sequential assignment mode each, plus a combined Output mode
  // select — Off/UDP/RTP), same modal shell, same collision preview. Targets
  // are the picked rows (sptsSelection)
  // when any are selected, otherwise every currently VISIBLE (filtered) row —
  // same "act on the whole relevant set, no separate picking step" fallback
  // the MPTS batch uses for its fixed 16 modulators.
  const sptsBatchVals = { mode: "", ip: "", ipMode: "seq", port: "", portMode: "same", skip: false };

  function ensureSptsBatchModal() {
    let dlg = document.getElementById("ov-spts-batch-modal");
    if (dlg) return dlg;
    dlg = document.createElement("dialog");
    dlg.id = "ov-spts-batch-modal";
    dlg.className = "modal";
    dlg.innerHTML =
      '<div class="modal-box max-w-[30rem] max-h-[96vh]" id="ov-spts-batch-box"></div>' +
      '<form method="dialog" class="modal-backdrop"><button>close</button></form>';
    document.body.appendChild(dlg);
    return dlg;
  }

  function sptsBatchTargets() {
    const rows = sptsRows();
    return rows.filter((r) => isSptsSelected(r.tN, r.sid)).map((r) => r.svc);
  }

  // Intended new {ip,port,proto,on} for target i (index in the target list).
  // Starts from the service's current values; only set batch fields override.
  // "off" only flips `on` — proto is left as-is (mirrors setSvcOutputMode's
  // last-protocol-preserved behavior at the row level).
  function computeSptsBatchMod(svc, i) {
    const out = { ip: svc.ip || "", port: svcPort(svc), proto: svc.proto || "UDP", on: svc.streamOn !== false };
    const f = sptsBatchVals;
    if (f.mode === "off") { out.on = false; }
    else if (f.mode === "UDP" || f.mode === "RTP") { out.on = true; out.proto = f.mode; }
    if (f.ip && window.isValidDestIp(f.ip)) {
      out.ip = f.ipMode === "seq" ? numToIp(window.ipToNum(f.ip) + i) : f.ip;
    }
    if (f.port && window.isValidPort(f.port)) {
      out.port = f.portMode === "seq" ? Math.min(65535, +f.port + i) : +f.port;
    }
    return out;
  }

  // Frequency map of resulting "ip:port" among streamable (on) results + the
  // dests of streamOn services NOT in the target set (mirrors batchCounts
  // above — an off result can't conflict, same as an off modulator).
  // Targets are matched by object identity — service ids are only unique
  // within a tuner, not globally, so an id-keyed Set would misfire here.
  function sptsBatchCounts(targets, results) {
    const counts = {};
    TUNERS.forEach((tu) => svcsOf(tu.n).forEach((s) => {
      if (targets.includes(s)) return;
      if (s.select && s.streamOn !== false && s.ip) {
        const k = s.ip + ":" + svcPort(s);
        counts[k] = (counts[k] || 0) + 1;
      }
    }));
    results.forEach((r) => {
      if (r.on && r.ip && r.port) {
        const k = r.ip + ":" + r.port;
        counts[k] = (counts[k] || 0) + 1;
      }
    });
    return counts;
  }

  function renderSptsBatchFieldsHtml() {
    const opt = (k, val, label) =>
      '<option value="' + val + '"' + (sptsBatchVals[k] === val ? " selected" : "") + ">" + label + "</option>";
    const bf = (label, inner, span2) =>
      '<fieldset class="fieldset' + (span2 ? " sm:col-span-2" : "") + '"><legend class="fieldset-legend">' +
      label + "</legend>" + inner + "</fieldset>";
    const bIn = (k, ph) =>
      '<input type="text" class="input w-full" value="' + window.escapeHtml(sptsBatchVals[k]) +
      '" placeholder="' + window.escapeHtml(ph) + '" oninput="sptsBatchInput(\'' + k + "',this.value)\">";
    const mode = (k) =>
      "<select class=\"select w-full\" onchange=\"sptsBatchInput('" + k + "',this.value)\">" +
      opt(k, "same", t("Same for all")) + opt(k, "seq", t("Sequential")) + "</select>";
    const outputModeSelect =
      "<select class=\"select w-full\" onchange=\"sptsBatchInput('mode',this.value)\">" +
      opt("mode", "", "— " + t("unchanged")) + opt("mode", "off", t("Off")) +
      opt("mode", "UDP", "UDP") + opt("mode", "RTP", "RTP") + "</select>";
    return '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
      bf(t("Destination IP"), bIn("ip", t("Destination IP"))) +
      bf(t("Assignment"), mode("ipMode")) +
      bf(t("Dest. Port"), bIn("port", t("Dest. Port"))) +
      bf(t("Assignment"), mode("portMode")) +
      bf(t("Output mode"), outputModeSelect, true) +
      "</div>";
  }

  // Live preview + collision warning. Recomputed on every field change; the
  // fields region stays untouched so typing keeps focus.
  window.refreshSptsBatchPreview = function () {
    const box = document.getElementById("ov-spts-batch-preview");
    if (!box) return;
    const targets = sptsBatchTargets();
    const results = targets.map((svc, i) => computeSptsBatchMod(svc, i));
    const counts = sptsBatchCounts(targets, results);
    let collide = 0;
    const rows = targets.map((svc, i) => {
      const r = results[i];
      const coll = !!(r.on && r.ip && r.port && counts[r.ip + ":" + r.port] > 1);
      if (coll) collide++;
      const dest = (r.ip ? r.ip + ":" + r.port : "—") + " · " + (r.on ? r.proto : t("Off"));
      return { name: window.svcName(svc), dest, coll };
    });
    const shown = rows.slice(0, 8);
    let list = shown.map((r) =>
      '<div class="flex items-center justify-between gap-2 tabular-nums' + (r.coll ? " text-error" : "") + '">' +
        '<span class="truncate">' + window.escapeHtml(r.name) + "</span>" +
        '<span class="shrink-0">' + window.escapeHtml(r.dest) + "</span></div>").join("");
    if (rows.length > shown.length) list += '<div class="text-base-content/50">+' + (rows.length - shown.length) + "</div>";
    let html = '<div class="fieldset-legend mt-3">' + t("Result") + "</div>" +
      '<div class="rounded-box bg-base-200 p-2 text-sm flex flex-col gap-1 max-h-40 overflow-y-auto">' +
      (list || '<span class="text-base-content/50">—</span>') + "</div>";
    if (collide > 0) {
      html += '<div class="mt-2 text-sm text-warning">' + collide + "/" + targets.length + " " +
        t("collide with an existing destination") + "</div>" +
        '<label class="flex items-center gap-2 cursor-pointer text-sm mt-1">' +
        '<input type="checkbox" class="checkbox checkbox-primary"' + (sptsBatchVals.skip ? " checked" : "") +
        " onchange=\"sptsBatchInput('skip',this.checked)\">" + t("Skip colliding services") + "</label>";
    }
    box.innerHTML = html;
  };

  window.sptsBatchInput = function (k, v) { sptsBatchVals[k] = v; window.refreshSptsBatchPreview(); };

  // Build the modal shell once, fill fields + preview, show it. No-op without
  // a selection (the trigger is disabled then, this is just a guard).
  window.openSptsBatch = function () {
    const n = sptsBatchTargets().length;
    if (!n) return;
    const dlg = ensureSptsBatchModal();
    const box = document.getElementById("ov-spts-batch-box");
    const scopeHint = " · " + t("selected");
    box.innerHTML =
      '<h3 class="font-semibold text-lg mb-1">' + t("Quick settings") + "</h3>" +
      '<p class="text-sm text-base-content/70 mb-4">' + n + " " + t("programs") + scopeHint + "</p>" +
      '<div id="ov-spts-batch-fields"></div>' +
      '<div id="ov-spts-batch-preview"></div>' +
      '<div class="modal-action">' +
        '<button type="button" class="btn btn-ghost" ' +
          "onclick=\"document.getElementById('ov-spts-batch-modal').close()\">" + t("Close") + "</button>" +
        '<button type="button" class="btn btn-primary px-8" onclick="applySptsBatch()">' + t("Apply") + "</button>" +
      "</div>";
    document.getElementById("ov-spts-batch-fields").innerHTML = renderSptsBatchFieldsHtml();
    window.refreshSptsBatchPreview();
    if (window.translatePage) window.translatePage(box);
    dlg.showModal();
  };

  window.applySptsBatch = function () {
    const targets = sptsBatchTargets();
    const results = targets.map((svc, i) => computeSptsBatchMod(svc, i));
    const counts = sptsBatchCounts(targets, results);
    let touched = false;
    targets.forEach((svc, i) => {
      const r = results[i];
      if (sptsBatchVals.skip && r.on && r.ip && r.port && counts[r.ip + ":" + r.port] > 1) return;
      if (r.ip !== (svc.ip || "")) { svc.ip = r.ip; touched = true; }
      if (r.port !== svcPort(svc)) { svc.port = r.port; touched = true; }
      if (r.proto !== (svc.proto || "UDP")) { svc.proto = r.proto; touched = true; }
      if (r.on !== (svc.streamOn !== false)) { svc.streamOn = r.on; touched = true; }
    });
    if (touched) mark();
    sptsSelection.clear();
    document.getElementById("ov-spts-batch-modal")?.close();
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
    syncMptsState();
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
    document.getElementById("ov-streams-tbody").innerHTML = "";   // drops rejected (red) values
    render();
  }

  // === SPTS foot (Discard / Apply) + init ==========================
  // Discard / Apply sit in the SPTS table card (#ov-spts-foot); this object only carries the dirty cue.
  const sptsFoot = document.getElementById("ov-spts-foot");
  sptsFoot.querySelector('[data-action="discard"]').addEventListener("click", resetF);
  sptsFoot.querySelector('[data-action="apply"]').addEventListener("click", applyF);
  const mptsFoot = document.getElementById("ov-mpts-foot");
  mptsFoot.querySelector('[data-action="discard"]').addEventListener("click", discardMpts);
  mptsFoot.querySelector('[data-action="apply"]').addEventListener("click", applyMpts);
  actionBar = {
    markDirty() { window.MIP_DIRTY = true; sptsFoot.classList.add("is-dirty"); },
    clearDirty() { window.MIP_DIRTY = false; sptsFoot.classList.remove("is-dirty"); },
  };
  // Prev/next step tile — Output is the last Config step, back-only.
  if (window.renderStepNav) {
    const stepnavHost = document.createElement("div");
    stepnavHost.className = "mt-6";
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

  // Headend filter above the tables; edits of hidden headends stay in the model.
  function setHeadendFilter(value) {
    const select = document.querySelector("#he-filter-host select");
    heFilter = value;
    localStorage.setItem("mip-headend-filter", String(value));
    if (select) select.value = String(value);
    sptsSelection.clear();
    render();
  }
  window.renderHeadendSelect({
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

  // MPTS rail switch and row fields — event delegation (rows are rebuilt by
  // renderMpts), one-shot at init, mirrors the tuner-list wiring in mip.input.js.
  const mrail = document.getElementById("ov-mrail-host");
  mrail.addEventListener("click", (e) => {
    const row = e.target.closest("[data-mpts]");
    if (row && !e.target.closest("input, select")) toggleMptsMod(parseInt(row.dataset.mpts, 10));
  });
  mrail.addEventListener("input", (e) => {
    const k = e.target.dataset.r;
    if (k === "ip") window.ovValidateIp(e.target);
    if (k === "port") window.ovValidatePort(e.target);
    if (k) syncMptsState();
  });
  mrail.addEventListener("change", (e) => {
    const k = e.target.dataset.r;
    if (!k) return;
    const uid = +e.target.closest("tr[data-mpts]").dataset.mpts;
    if (k === "mode") window.setMptsOutputMode(uid, e.target.value);
    else window.setMptsProp(uid, k, e.target.value);
  });
  rowEdit.addEventListener("change", () => {
    clearMptsErrors();
    if (hasMpts()) renderMpts();
  });
  wide.addEventListener("change", () => {
    if (detail) placeMptsDetail();
    document.getElementById("ov-streams-table").classList.toggle("table-fixed", !wide.matches);
    syncSptsDeviceRow();
  });
  ["(min-width: 40rem)", "(min-width: 64rem)"].forEach((q) =>
    window.matchMedia(q).addEventListener("change", fitSptsDetailSpan));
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
    const tabsCtl = window.renderConfigTabs({ container: tabsHost, onChange: showSec, variant: "box" });
    if (tabsCtl) currentSec = tabsCtl.getActive();
  }

  takeSptsSnapshot();
  takeMptsSnapshot();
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
