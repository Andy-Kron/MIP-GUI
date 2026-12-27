/**
 * mip.maintenance.js — maintenance.html (all Maintenance areas; see NAV in
 * mip.shell.js for the area list).
 *
 * Merge of the 7 former standalone page modules (mip.device.js,
 * mip.network.js, mip.config-page.js, mip.m3u.js, mip.cam.js, mip.reboot.js,
 * mip.logs.js) now that their pages are areas on one page instead of 8
 * separate files. Each area's logic keeps its own init*() function (own
 * closure for loadForm/wireEvents/etc; setVal/getVal and the reboot countdown
 * are shared at module level). The only structural addition is
 * the article-tabs mount for CAM's three articles,
 * reusing the same renderTabs + mountSubSections pair TS Processing's
 * Programs/SI-PSI/LCN sub-nav already uses — see CLAUDE.md §8/§9.
 *
 * Area-level switching (?area=) is owned by mip.shell.js'
 * renderMaintenanceAreaTabs, mounted once at the bottom of this file.
 *
 * Helpers used (all on window): t, $, MipConfig, showToast, addLog,
 * confirmDialog, showCountdown, translatePage, renderTabs, mountSubSections,
 * renderMaintenanceAreaTabs, escapeHtml, svcTypeMeta, safeLocalStorageSet,
 * bindFilePicker, downloadBlob; from mip.export.js: buildM3uContent,
 * exportStreamsCsv, exportLcnCsv, buildSnapshotHtml.
 */
(function () {
  "use strict";

  if (document.querySelector("[data-page='maintenance']") == null) return;

  const t = window.t;
  const $ = window.$;
  const MipConfig = window.MipConfig;
  const HID = MipConfig.current();

  // IP output utilization = output bitrate as a percentage of the device's limit.
  const IP_OUTPUT_CAPACITY_MBPS = MipConfig.MODELS[MipConfig.model(HID)].maxMbps;

  // Device identity and telemetry as display strings (demo values, mip.mock.js).
  function deviceInfo() {
    const d = window.MIP_MOCK.device;
    return {
      hardwareName: d.hardwareName, hardwareVersion: d.hardwareVersion, serial: MipConfig.serial(HID) || "—",
      firmware: d.firmware, firmwareLong: d.firmware + " (" + d.hardwareName + ")",
      buildDate: d.buildDate, buildDay: d.buildDate.slice(0, 10), uptime: d.uptime,
      cpuTemp: d.cpuTemp + " °C", boardTemp: d.boardTemp + " °C",
      psu1Volt: d.psu[0].volt.toFixed(1) + " V", psu1Temp: d.psu[0].temp + " °C",
      psu2Volt: d.psu[1].volt.toFixed(1) + " V", psu2Temp: d.psu[1].temp + " °C",
    };
  }

  function computeIpOutputBitrate() {
    const cfg = MipConfig.buildServicesFromScan(MipConfig.load(HID));
    return window.outputStreams(cfg).reduce((sum, s) => sum + s.br, 0);
  }

  // Cards with edits that are not applied yet; feeds the shell's leave-page guard.
  const dirtyCards = new Set();
  function markCard(e) {
    dirtyCards.add(e.currentTarget.closest("article"));
    window.MIP_DIRTY = true;
  }
  function clearCard(card) {
    dirtyCards.delete(card);
    window.MIP_DIRTY = dirtyCards.size > 0;
  }
  // Leaving an area drops its unapplied edits: every card form is reloaded from the stored config.
  const formResetters = [];
  function resetUnsavedForms() {
    if (!dirtyCards.size) return;
    formResetters.forEach((reload) => reload());
    document.querySelectorAll("main .input-error").forEach((el) => el.classList.remove("input-error"));
    dirtyCards.clear();
    window.MIP_DIRTY = false;
  }

  // Form helpers shared by all areas.
  function setVal(id, v) { const el = $(id); if (el) el.value = (v == null ? "" : v); }
  function getVal(id)    { const el = $(id); return el ? el.value : ""; }

  // Device card "Apply and reboot" and the Reboot area: countdown, then back to the overview.
  function runRebootCountdown() {
    window.showCountdown({
      title: t("Rebooting") + "…",
      message: t("Reconnecting") + " " + t("after reboot") + "…",
      duration: 10,
      onComplete: () => { window.MIP_DIRTY = false; window.location.href = "index.html"; },
    });
  }

  // === Device area =================================================================
  // Device info, Device name, Cooling, Password, Licenses, Update and
  // Output type cards share one init. Each editable article carries its own inline submit; no
  // page-wide action bar.
  function initDevice() {
    // Every Apply loads the stored config afresh and sets only the fields of its own card.
    const stored = MipConfig.load(HID);
    let _savedTsType = stored.output.tstype;
    let _savedTsip   = stored.output.tsip;


    // TS type: two buttons write the hidden #tstype-sel (read by getVal); both Primary, the chosen one filled.
    function paintTsType() {
      const cur = getVal("tstype-sel");
      document.querySelectorAll("#tstype-join [data-tstype]").forEach((btn) => {
        const on = btn.dataset.tstype === cur;
        btn.classList.toggle("btn-outline", !on);
        btn.setAttribute("aria-pressed", on);
      });
    }

    function loadForm() {
      const cur = MipConfig.load(HID);   // fresh: an earlier Apply has changed the stored config
      setVal("dev-name-setting", cur.device.name);
      setVal("tstype-sel",       cur.output.tstype);
      paintTsType();
      setVal("tsip-sel",         cur.output.tsip);
      setVal("cooling-sel",      cur.device.cooling);
    }

    function applyF(e) {
      const cfg = MipConfig.load(HID);
      if (e.currentTarget.id === "btn-name-apply") {
        cfg.device.name = getVal("dev-name-setting").trim() || MipConfig.model(HID);
      } else {
        cfg.device.cooling = getVal("cooling-sel");
      }
      const ok = MipConfig.save(cfg);
      if (!ok) return;  // quota toast already shown by safeLocalStorageSet
      clearCard(e.currentTarget.closest("article"));

      if (typeof window.applyConfigToShell === "function") window.applyConfigToShell();

      if (window.showToast) window.showToast(t("Device settings applied"), { variant: "success" });
      if (window.addLog)    window.addLog("info", "Device settings saved by admin");
    }

    async function applyAndReboot() {
      const newMode = getVal("tstype-sel");
      const newTsip = (+getVal("tsip-sel")) || 7;
      const dirtyType = newMode && newMode !== _savedTsType;
      const dirtyTsip = newTsip !== (+_savedTsip);
      if (!dirtyType && !dirtyTsip) {
        if (window.showToast) window.showToast(t("No changes"), { variant: "info" });
        return;
      }

      // Name exactly what changes (old → new), then the consequence.
      const changes = [];
      if (dirtyType) changes.push(t("TS type") + ": " + String(_savedTsType).toUpperCase() + " → " + newMode.toUpperCase());
      if (dirtyTsip) changes.push(t("TS packets per IP") + ": " + _savedTsip + " → " + newTsip);
      const ok = await window.confirmDialog({
        title: t("Change output type"),
        message: changes.join("\n") + "\n"
               + t("The device will reboot.") + " "
               + t("All active streams will be interrupted."),
        confirmText: t("Apply and reboot"),
        variant: "warning",
      });
      if (!ok) return;

      const cfg = MipConfig.load(HID);
      if (dirtyType) cfg.output.tstype = newMode;
      cfg.output.tsip = newTsip;
      if (!MipConfig.save(cfg)) return;
      _savedTsType = cfg.output.tstype;
      _savedTsip   = cfg.output.tsip;
      if (window.showToast) {
        const msg = dirtyType
          ? t("Output type changed to") + " " + newMode.toUpperCase()
          : t("Device settings applied");
        window.showToast(msg, { variant: "warning" });
      }
      if (window.addLog) {
        const logMsg = dirtyType
          ? "Output type changed to " + newMode.toUpperCase() + " — reboot initiated"
          : "TS-per-IP changed to " + newTsip + " — reboot initiated";
        window.addLog("warn", logMsg);
      }

      runRebootCountdown();
    }

    // The eye-toggle on each password field is handled by a single delegated
    // listener in mip.shell.js (data-pw-toggle), so no per-area wiring here.
    function onPwSubmit(ev) {
      ev.preventDefault();
      const cur     = getVal("pw-current");
      const next    = getVal("pw-new");
      const confirm = getVal("pw-confirm");

      if (!cur || !next || !confirm) {
        if (window.showToast) window.showToast(t("Missing or invalid") + ": " + t("Password"), { variant: "warning" });
        return;
      }
      if (next.length < 8) {
        if (window.showToast) window.showToast(t("Password too short"), { variant: "error" });
        markPwError("pw-new", true);
        return;
      }
      if (next !== confirm) {
        if (window.showToast) window.showToast(t("Passwords do not match"), { variant: "error" });
        markPwError("pw-confirm", true);
        return;
      }

      setVal("pw-current", "");
      setVal("pw-new", "");
      setVal("pw-confirm", "");
      document.querySelectorAll("#pw-form .input-error").forEach((el) => el.classList.remove("input-error"));

      if (window.showToast) window.showToast(t("Password changed"), { variant: "success" });
      if (window.addLog)    window.addLog("info", "Admin password changed");
    }

    // The border belongs to the wrapping label.input, not to the bare <input> inside it.
    function markPwError(id, on) {
      $(id)?.closest(".input").classList.toggle("input-error", on);
    }

    // Placeholder for the firmware and license upload: the device handles both.
    function uploadUnavailable() {
      window.showToast(t("Upload is not available in this demo"), { variant: "info" });
    }

    // Licenses card: every device feature from MIP_FEATURES (mip.shell.js),
    // software license or hardware-bound alike, with its status badge.
    function renderLicenses() {
      const dl = $("lic-list");
      if (!dl) return;
      const esc = window.escapeHtml;
      dl.innerHTML = (window.MIP_FEATURES || []).map((f) => {
        const status = f.active ? "Permanent" : "Not activated";
        const badge = f.active ? "badge badge-soft badge-success" : "badge badge-ghost";
        return '<dt class="text-base-content/80" data-i18n="' + esc(f.label) + '">' + esc(f.label) + "</dt>"
          + '<dd><span class="' + badge + '" data-i18n="' + status + '">' + status + "</span></dd>";
      }).join("");
    }

    // Identity and size of the selected headend (the markup holds the 16-06 values).
    function refreshDeviceInfo() {
      [["dev-info-name", MipConfig.info(HID).name], ["dev-tuner-count", MipConfig.tunerCount(HID)],
       ["dev-mpts-count", MipConfig.mptsCount(HID)], ["dev-ci-count", MipConfig.ciSlots(HID)]]
        .forEach(([id, v]) => { const el = $(id); if (el) el.textContent = String(v); });
      const info = deviceInfo();
      document.querySelectorAll("[data-dev]").forEach((el) => { el.textContent = info[el.dataset.dev]; });
    }

    function refreshIpOutputBitrate() {
      const el = $("dev-ip-output-bitrate");
      if (!el) return;
      const total = computeIpOutputBitrate();
      el.textContent = total.toFixed(1) + " Mbps";
      const buf = $("dev-ip-output-util");
      if (buf) buf.textContent = (total / IP_OUTPUT_CAPACITY_MBPS * 100).toFixed(1) + " %";
    }

    function wireEvents() {
      $("dev-name-setting").addEventListener("input", markCard);
      ["cooling-sel", "tstype-sel", "tsip-sel"].forEach((id) => $(id).addEventListener("change", markCard));
      $("tstype-join").addEventListener("click", (e) => {
        const btn = e.target.closest("[data-tstype]");
        if (!btn || btn.dataset.tstype === getVal("tstype-sel")) return;
        setVal("tstype-sel", btn.dataset.tstype);
        paintTsType();
        $("tstype-sel").dispatchEvent(new Event("change"));
      });

      const applyRebootBtn = $("btn-apply-reboot");
      if (applyRebootBtn) applyRebootBtn.addEventListener("click", applyAndReboot);

      const nameApply = $("btn-name-apply");
      if (nameApply) nameApply.addEventListener("click", applyF);

      const coolApply = $("btn-cooling-apply");
      if (coolApply) coolApply.addEventListener("click", applyF);

      const pwForm = $("pw-form");
      if (pwForm) pwForm.addEventListener("submit", onPwSubmit);
      ["pw-new", "pw-confirm"].forEach((id) => {
        const el = $(id);
        if (el) el.addEventListener("input", () => markPwError(id, false));
      });

      window.bindFilePicker("fw-file", "btn-fw-upload");
      const fwUp = $("btn-fw-upload"); if (fwUp) fwUp.addEventListener("click", uploadUnavailable);

      window.bindFilePicker("lic-file", "btn-lic-upload");
      const licUp = $("btn-lic-upload"); if (licUp) licUp.addEventListener("click", uploadUnavailable);
    }

    loadForm();
    formResetters.push(loadForm);
    wireEvents();
    renderLicenses();
    refreshDeviceInfo();
    refreshIpOutputBitrate();
  }

  // === Network form ==================================================================
  // Ethernet, SMARTPortal, SNMP and SAP (Output group) share this code. Each card
  // carries its own inline Apply button, which checks and saves that card only.
  function initNetwork() {
    $("neighbor-list").innerHTML = window.MIP_MOCK.neighbors.map((n) =>
      `<tr><td class="font-mono">${n.ip}</td><td class="font-medium">${n.device}</td><td class="font-mono text-base-content/70">${n.inputs}</td></tr>`).join("");

    function setChk(id, v)  { const el = $(id); if (el) el.checked = !!v; }
    function getChk(id)     { const el = $(id); return el ? el.checked : false; }

    function loadForm() {
      const cfg = MipConfig.load(HID);
      const nw = cfg.network || {};
      const e1 = nw.eth1 || {};
      const e2 = nw.eth2 || {};

      setVal("dhcp-1", e1.dhcp ? "dhcp" : "static");
      setVal("dhcp-2", e2.dhcp ? "dhcp" : "static");
      setVal("eth1-ip", e1.ip);     setVal("eth1-mask", e1.mask); setVal("eth1-gw", e1.gw);
      setVal("eth1-dns1", e1.dns1); setVal("eth1-dns2", e1.dns2);
      setVal("eth2-ip", e2.ip);     setVal("eth2-mask", e2.mask); setVal("eth2-gw", e2.gw);
      setVal("eth2-dns1", e2.dns1); setVal("eth2-dns2", e2.dns2);

      const snmp = nw.snmp || {};
      setVal("snmp-en",        snmp.enabled ? "enabled" : "disabled");
      setVal("snmp-ver",       snmp.version || "v1 / v2c");
      setVal("snmp-read",      snmp.readCommunity || "public");
      setVal("snmp-rw",        snmp.rwCommunity   || "private");
      setVal("snmp-trap-host", snmp.trapHost || "");
      setVal("snmp-trap-port", snmp.trapPort || 162);

      const sp = nw.smartportal || {};
      setVal("portal-user",     sp.username);
      setVal("portal-key",      sp.key);
      setVal("portal-location", sp.location);
      setVal("portal-country",  sp.country);
      setVal("portal-town",     sp.town);
      setVal("portal-postal",   sp.postal);
      setChk("portal-support",  sp.support);

      // SAP announces the output streams, so it lives in cfg.output.sap.
      const sap = cfg.output.sap || {};
      setChk("sap-enable",   !!sap.enabled);
      setVal("sap-interval", sap.interval || 300);

      onDhcp(1);
      onDhcp(2);
      onSnmp();
      onSapToggle();
    }

    function onDhcp(eth) {
      const sel = $("dhcp-" + eth);
      if (!sel) return;
      const isDhcp = sel.value === "dhcp";
      document.querySelectorAll(".dhcp-dep-" + eth).forEach((el) => {
        el.readOnly = isDhcp;
        el.classList.toggle("opacity-60", isDhcp);
      });
    }
    function onSnmp() {
      const enabled = getVal("snmp-en") === "enabled";
      document.querySelectorAll(".snmp-dep").forEach((el) => { el.disabled = !enabled; });
    }
    function onSapToggle() {
      const on = getChk("sap-enable");
      const wrap = $("sap-interval-wrap");
      if (wrap) wrap.hidden = !on;
    }

    function isNetmask(v) {
      const host = ~window.ipToNum(v) >>> 0;   // must be ones only: 0…01…1
      return v.split(".").length === 4 && v.split(".").every((x) => /^\d{1,3}$/.test(x) && +x <= 255)
        && host !== 0xffffffff && (host & (host + 1)) === 0;
    }
    // Gateway, DNS and trap host may stay empty.
    function fieldOk(el) {
      if (el.type === "number") return window.numberInRange(el);
      const v = el.value.trim();
      if (/^eth\d-ip$/.test(el.id))   return window.isHostIp(v);
      if (/^eth\d-mask$/.test(el.id)) return isNetmask(v);
      if (/^eth\d-/.test(el.id))      return v === "" || window.isHostIp(v);
      if (el.id === "snmp-trap-host") return v === "" || window.isHostIp(v) || /^(?=.*[a-z])[a-z\d.-]+$/i.test(v);
      return true;
    }

    function applyF(e) {
      const card = e.currentTarget.closest("article");
      if (!window.checkFields(card.querySelectorAll("input"), fieldOk)) return;
      const cfg = MipConfig.load(HID);   // fresh, see initDevice
      const nw = cfg.network;
      // A locked or hidden number is not checked above, so only a valid one replaces the stored value.
      const num = (id, stored) => window.numberInRange($(id)) ? +getVal(id) : stored;
      const ip = (id) => getVal(id).trim();
      switch (card.dataset.sec) {
        case "ethernet":
          ["1", "2"].forEach((n) => {
            const eth = nw["eth" + n];
            eth.dhcp = getVal("dhcp-" + n) === "dhcp";
            if (!eth.dhcp) ["ip", "mask", "gw", "dns1", "dns2"].forEach((k) => { eth[k] = ip("eth" + n + "-" + k); });
          });
          break;
        case "snmp":
          nw.snmp = {
            enabled: getVal("snmp-en") === "enabled",
            version: getVal("snmp-ver"),
            readCommunity: getVal("snmp-read"),
            rwCommunity:   getVal("snmp-rw"),
            trapHost:      ip("snmp-trap-host"),
            trapPort:      num("snmp-trap-port", nw.snmp.trapPort),
          };
          break;
        case "portal":
          nw.smartportal = {
            username: getVal("portal-user"),
            key:      getVal("portal-key"),
            location: getVal("portal-location"),
            country:  getVal("portal-country"),
            town:     getVal("portal-town"),
            postal:   getVal("portal-postal"),
            support:  getChk("portal-support"),
          };
          break;
        case "sap":
          cfg.output.sap = {
            enabled:  getChk("sap-enable"),
            interval: num("sap-interval", cfg.output.sap.interval),
          };
          break;
      }
      const ok = MipConfig.save(cfg);
      if (!ok) return;  // quota toast already shown by safeLocalStorageSet
      clearCard(card);
      // SAP sits in the Output group, so its Apply gets its own wording.
      const isSap = e && e.currentTarget && e.currentTarget.id === "btn-sap-apply";
      if (window.showToast) window.showToast(t(isSap ? "SAP settings applied" : "Network configuration applied"), { variant: "success" });
      if (window.addLog)    window.addLog("info", t(isSap ? "SAP settings saved by admin" : "Network config saved by admin"));
    }

    function wireEvents() {
      ["1", "2"].forEach((n) => $("dhcp-" + n).addEventListener("change", () => onDhcp(n)));
      $("snmp-en").addEventListener("change", onSnmp);
      $("sap-enable").addEventListener("change", onSapToggle);

      document.querySelectorAll('article:is([data-sec="ethernet"], [data-sec="portal"], [data-sec="snmp"], [data-sec="sap"]) :is(input, select)')
        .forEach((el) => el.addEventListener("input", markCard));

      ["btn-eth-apply", "btn-portal-apply", "btn-snmp-apply", "btn-sap-apply"]
        .forEach((id) => { const b = $(id); if (b) b.addEventListener("click", applyF); });

      // SMARTPortal key visibility toggle is handled by the delegated
      // data-pw-toggle listener in mip.shell.js — no per-area wiring here.
    }

    loadForm();
    formResetters.push(loadForm);
    wireEvents();
  }

  // === Config area ===================================================================
  // Export, Import, Clear (Configuration file) plus Documentation and SAT
  // database (Data) — all visible at once, no article-tabs. No generic Apply bar —
  // every action here is per-button (export, import, upload, download).
  function initConfig() {

    function doExportConfigJson() {
      const cfg = MipConfig.load(HID);
      const name = (getVal("cfg-save-name") || "mip-16-06-config").trim() || "mip-16-06-config";
      window.downloadBlob(MipConfig.exportJson(), name + ".json", "application/json");
      if (window.showToast) window.showToast(t("Exported") + " " + name + ".json", { variant: "success" });
      if (window.addLog)    window.addLog("info", "Config exported as " + name + ".json");
    }

    // Opens the printable snapshot of this device in a new tab ("Save as PDF" there).
    function doExportSnapshot() {
      const dev = deviceInfo();
      const html = window.buildSnapshotHtml(HID, { firmware: dev.firmwareLong, serial: dev.serial, boardTemp: dev.boardTemp });
      const w = window.open("", "_blank");
      if (!w) {
        window.showToast(t("Pop-up blocked — allow pop-ups to open the snapshot."), { variant: "warning" });
        return;
      }
      w.document.write(html);
      w.document.close();
      window.showToast(t("Snapshot opened in new tab"), { variant: "success" });
      window.addLog("info", "Snapshot opened in new tab");
    }

    function doImport() {
      const fileInput = $("cfg-import-file");
      const file = fileInput && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async (e) => {
        const imported = MipConfig.importJson(e.target.result);
        if (!imported) {
          if (window.showToast) window.showToast(t("Invalid configuration file"), { variant: "error" });
          return;
        }
        const ok = await window.confirmDialog({
          title: t("Import device configuration"),
          message: t("Import configuration from") + ' "' + file.name + '"?\n'
                 + t("This will overwrite all current settings.") + " "
                 + t("All active streams will be interrupted."),
          confirmText: t("Import"),
          variant: "warning",
        });
        if (!ok) return;
        if (!MipConfig.applyImport(imported)) return;   // quota toast already shown, old config kept
        if (window.showToast) window.showToast(t("Configuration imported from") + " " + file.name, { variant: "success" });
        if (window.addLog)    window.addLog("warn", "Config imported from " + file.name + " — all settings overwritten");
        setTimeout(() => { window.MIP_DIRTY = false; window.location.href = "inputrf.html?autoscan=1"; }, 500);
      };
      reader.readAsText(file);
    }

    async function doClearConfig() {
      const ok = await window.confirmDialog({
        title: t("Delete device configuration"),
        message: (window.hasMultipleHeadends() ? window.headendLabel(HID) + "\n" : "")
               + t("Delete all configured inputs and outputs?") + "\n"
               + t("This action cannot be undone."),
        confirmText: t("Delete"),
        variant: "error",
      });
      if (!ok) return;
      MipConfig.clearAll(HID);
      if (window.showToast) window.showToast(t("Configuration cleared"), { variant: "warning" });
      if (window.addLog)    window.addLog("warn", "Configuration cleared by admin — all inputs/outputs deactivated");
      setTimeout(() => { window.MIP_DIRTY = false; window.location.reload(); }, 500);
    }

    // Manual file upload is disabled — SAT-DB is only updatable via the
    // "Update from AXING" web-download button.
    function loadSatdbInfo() {
      fetch("satdb/sat_db_compressed.json")
        .then((r) => r.json())
        .then((db) => {
          const dateEl = $("satdb-date"), satsEl = $("satdb-sats"), tpsEl = $("satdb-tps"), svcsEl = $("satdb-svcs");
          if (dateEl) dateEl.textContent = db.Date || t("Unknown");
          const sats = db.Satellites || [];
          let tpCount = 0, svcCount = 0;
          sats.forEach((s) => {
            (s.Transponders || []).forEach((tp) => {
              tpCount++;
              svcCount += (tp.Services || []).length;
            });
          });
          if (satsEl) satsEl.textContent = sats.length;
          if (tpsEl)  tpsEl.textContent  = tpCount;
          if (svcsEl) svcsEl.textContent = svcCount;
        })
        .catch(() => {
          const dateEl = $("satdb-date");
          if (dateEl) dateEl.textContent = t("Not available");
        });
    }

    function isValidSatDb(db) {
      if (!db || typeof db !== "object") return false;
      if (typeof db.Date !== "string") return false;
      if (!Array.isArray(db.Satellites) || db.Satellites.length === 0) return false;
      return db.Satellites.every((s) =>
        s && typeof s === "object" &&
        typeof s.SATPrefix === "string" &&
        Array.isArray(s.Transponders)
      );
    }

    function downloadSatdbFromWeb() {
      const btn = $("btn-satdb-web");
      const origLabel = btn ? btn.querySelector("span:last-child").textContent : "";
      if (btn) {
        btn.disabled = true;
        const lbl = btn.querySelector("span:last-child");
        if (lbl) lbl.textContent = t("Downloading") + "…";
      }
      const MAX_SATDB_BYTES = 5 * 1024 * 1024; // 5 MB cap — real DB is ~0.8 MB
      fetch("https://satdb.axing.com/page_files/sat_db_compressed.json")
        .then((r) => {
          if (!r.ok) throw new Error("HTTP " + r.status);
          const len = parseInt(r.headers.get("content-length") || "0", 10);
          if (len && len > MAX_SATDB_BYTES) throw new Error("SAT-DB too large");
          return r.json();
        })
        .then((db) => {
          if (!isValidSatDb(db)) throw new Error("Invalid SAT-DB format");
          window.downloadBlob(JSON.stringify(db), "sat_db_compressed.json", "application/json");
          loadSatdbInfo();
          if (window.showToast) window.showToast(t("SAT database downloaded — place in satdb/ folder"), { variant: "success", duration: 6000 });
          if (window.addLog)    window.addLog("info", "SAT database updated from web — " + (db.Date || "unknown date"));
        })
        .catch((err) => {
          const hint = t("SAT-DB download failed:") + " " + err.message + " " +
            t("(The AXING server may be blocking cross-origin requests from this domain — download the file manually and place it in the satdb/ folder instead.)");
          if (window.showToast) window.showToast(hint, { variant: "error", duration: 0 });
          if (window.addLog)    window.addLog("err", "SAT-DB web update failed — " + err.message + " (possible CORS block)");
        })
        .finally(() => {
          if (btn) {
            btn.disabled = false;
            const lbl = btn.querySelector("span:last-child");
            if (lbl) lbl.textContent = origLabel;
          }
        });
    }

    function wireEvents() {
      const exportDat = $("btn-export-dat");      if (exportDat) exportDat.addEventListener("click", doExportConfigJson);
      window.bindFilePicker("cfg-import-file", "btn-cfg-import");
      const importBtn = $("btn-cfg-import");      if (importBtn) importBtn.addEventListener("click", doImport);
      const clearBtn = $("btn-clear-config");     if (clearBtn) clearBtn.addEventListener("click", doClearConfig);
      const exportJson = $("btn-export-json");    if (exportJson) exportJson.addEventListener("click", doExportConfigJson);
      const exportPdf  = $("btn-export-pdf");     if (exportPdf)  exportPdf.addEventListener("click", doExportSnapshot);
      const exportStreams = $("btn-export-streams"); if (exportStreams) exportStreams.addEventListener("click", function () { window.exportStreamsCsv(); });
      const exportLcn = $("btn-export-lcn");      if (exportLcn)  exportLcn.addEventListener("click", function () { window.exportLcnCsv(); });

      const sdbWeb = $("btn-satdb-web");    if (sdbWeb) sdbWeb.addEventListener("click", downloadSatdbFromWeb);
    }

    wireEvents();
    // SAT-DB stats are async — start the fetch in the background so the
    // SAT database article shows real numbers once the user lands on it.
    loadSatdbInfo();
  }

  // === M3U exports ===================================================================
  // M3U playlist + satip_multicast.txt downloads (rows in Data › Documentation).
  function initM3u() {
    function doExportM3u() {
      const r = window.buildM3uContent();
      if (!r.count) {
        if (window.showToast) window.showToast(t("No active streams to export"), { variant: "info" });
        return;
      }
      const filename = "mip-16-06-" + r.tstype + ".m3u";
      if (window.downloadBlob) window.downloadBlob(r.text, filename, "audio/x-mpegurl");
      if (window.addLog)       window.addLog("info", "M3U exported as " + filename);
    }

    // Static template referencing the IPTV-port IP (eth2 — IPTV role in
    // network config). Body is fixed by the device firmware contract; only
    // the host gets substituted from the user-configured network settings.
    function doExportSatipMulticast() {
      const cfg = MipConfig.load(HID);
      const iptvIp = (cfg.network && cfg.network.eth2 && cfg.network.eth2.ip) || "0.0.0.0";
      const text = [
        "#EXTM3U_DOWNLOAD",
        "#EXTUPDATE: On",
        "#EXTUSE_NIT_LCN: Off",
        "#EXTUSE_SDT_NAME: Off",
        "http://" + iptvIp + "/satip.m3u",
      ].join("\n");
      if (window.downloadBlob) window.downloadBlob(text, "satip_multicast.txt", "text/plain");
      if (window.addLog)       window.addLog("info", "SAT>IP multicast list exported");
    }

    const dn = $("btn-m3u-download");   if (dn) dn.addEventListener("click", doExportM3u);
    const sn = $("btn-satip-download"); if (sn) sn.addEventListener("click", doExportSatipMulticast);
  }

  // === CAM area ======================================================================
  // Services, CI Menu, Log — as article-tabs (was: 3 cards stacked, all
  // visible at once). No action bar — Services persists per-row, CI Menu +
  // Log are read-only.
  function initCam() {
    const esc = window.escapeHtml;

    const SLOT_COUNT = MipConfig.ciSlots(HID);

    let CI_MENUS = null;
    const ciMenusOnce = () => CI_MENUS || (CI_MENUS = window.MIP_MOCK.ciMenus(t));
    let camLog = window.MIP_MOCK.camLog;

    // Demo PIDs per service type, labels translated.
    function samplePids() {
      const out = {};
      for (const k in window.MIP_MOCK.camPids) out[k] = window.MIP_MOCK.camPids[k].map((p) => ({ pid: p.pid, type: t(p.type) }));
      return out;
    }

    let camData = null;
    let camSlotTab = 0;          // 0 = "All", 1..SLOT_COUNT = single CI slot
    let ciMenuSlot = 1;
    let ciMenuPage = null;       // null = main menu, otherwise sub-key
    const expandedSvc = {};      // key "slot_tuner_sid" → expanded?

    function loadCamData() { camData = MipConfig.loadCam(HID); }
    function saveCamData() { return MipConfig.saveCam(HID, camData); }

    function getSlotServices(slot) {
      let cfg = MipConfig.load(HID);
      cfg = MipConfig.buildServicesFromScan(cfg);
      const out = [];
      for (let tn = 1; tn <= MipConfig.tunerCount(HID); tn++) {
        const enabled = MipConfig.isTunerEnabled(tn, HID);
        const svcs = cfg.services[String(tn)] || [];
        svcs.forEach((s) => {
          if (s.decrypt === slot) {
            out.push({ tuner: tn, svc: s, orphaned: !s.select || !enabled });
          }
        });
      }
      return out;
    }

    function getPidMode(tuner, sid, pid) {
      const cfg = MipConfig.load(HID);
      const ps = (cfg.cam && cfg.cam.pidSettings) || {};
      const key = tuner + "_" + sid;
      if (!ps[key]) return "descramble";
      return ps[key][pid] || "descramble";
    }
    window.camSetPidMode = function (slot, tuner, sid, pid, val) {
      const cfg = MipConfig.load(HID);
      if (!cfg.cam) cfg.cam = {};
      if (!cfg.cam.pidSettings) cfg.cam.pidSettings = {};
      const key = tuner + "_" + sid;
      if (!cfg.cam.pidSettings[key]) cfg.cam.pidSettings[key] = {};
      cfg.cam.pidSettings[key][pid] = val;
      MipConfig.save(cfg);
      renderSvcTable();
    };

    window.camToggleSvcPids = function (slot, tuner, sid) {
      const key = slot + "_" + tuner + "_" + sid;
      expandedSvc[key] = !expandedSvc[key];
      renderSvcTable();
    };

    window.camSlotFilter = function (n) {
      camSlotTab = n;
      renderSvcTabs();
      renderSvcTable();
    };

    function renderSvcTabs() {
      const el = $("cam-svc-tabs");
      if (!el) return;
      const opt = (label, value, active, disabled) =>
        `<option value="${value}"${active ? " selected" : ""}${disabled ? " disabled" : ""}>${label}</option>`;
      let opts = opt(t("All slots"), 0, camSlotTab === 0, false);
      for (let i = 1; i <= SLOT_COUNT; i++) {
        const slot = camData.slots[String(i)];
        const isEmpty = !slot || slot.status === "empty";
        opts += opt("CI " + i, i, camSlotTab === i, isEmpty);
      }
      el.innerHTML = `<select class="select select-sm w-full sm:w-auto sm:min-w-[12rem]" onchange="camSlotFilter(+this.value)">${opts}</select>`;
    }

    function renderSvcTable() {
      const tbody = $("cam-svc-tbody");
      if (!tbody) return;

      const rows = [];
      for (let slot = 1; slot <= SLOT_COUNT; slot++) {
        if (camSlotTab !== 0 && camSlotTab !== slot) continue;
        const slotInfo = camData.slots[String(slot)];
        getSlotServices(slot).forEach((item) => {
          rows.push({ slot, tuner: item.tuner, svc: item.svc, slotInfo, orphaned: item.orphaned });
        });
      }

      if (rows.length === 0) {
        tbody.innerHTML = window.emptyRow(9, esc(t("No services assigned to CAM modules")));
        return;
      }

      const pidLib = samplePids();
      let html = "";
      rows.forEach((r) => {
        const isActive = r.slotInfo && r.slotInfo.status === "active";
        const isErr    = r.slotInfo && r.slotInfo.status === "error";
        let statusCls, statusKey;
        if (r.orphaned)      { statusCls = "text-error";   statusKey = "Not active"; }
        else if (isErr)      { statusCls = "text-error";   statusKey = "Error"; }
        else if (isActive)   { statusCls = "text-success"; statusKey = "Descrambling"; }
        else                 { statusCls = "text-warning"; statusKey = "Initializing"; }

        const key = r.slot + "_" + r.tuner + "_" + r.svc.id;
        const isExpanded = !!expandedSvc[key];
        const tm = window.svcTypeMeta(r.svc);
        const chevron =
          '<button type="button" class="btn btn-ghost btn-xs btn-square"' +
          '  aria-expanded="' + isExpanded + '"' +
          '  aria-label="' + esc(t("Toggle PIDs")) + '" title="' + esc(t("Toggle PIDs")) + '"' +
          '  onclick="camToggleSvcPids(' + r.slot + "," + r.tuner + "," + r.svc.id + ')">' +
          '  <span class="ico ico-chevron-right ico-14 transition-transform' +
          (isExpanded ? " rotate-90" : "") + '"></span>' +
          "</button>";

        html += "<tr>" +
          "<td>" + chevron + "</td>" +
          "<td>CI " + r.slot + "</td>" +
          '<td><a href="inputrf.html?tuner=' + r.tuner +
            '" class="link font-mono">T' + r.tuner + "</a></td>" +
          "<td>" + esc(r.svc.name) + "</td>" +
          '<td class="font-mono">' + r.svc.id + "</td>" +
          '<td><span class="' + tm.cls + '">' + tm.label + "</span></td>" +
          '<td><span class="' + statusCls + '">' + esc(t(statusKey)) + "</span></td>" +
          '<td class="font-mono text-right">' + (+(r.svc.br || 0)).toFixed(1) + "</td>" +
          '<td><a href="tsprocessing.html?tuner=' + r.tuner + "&svc=" + r.svc.id +
            '" class="btn btn-ghost btn-xs btn-square"' +
            ' title="' + esc(t("Edit in Processing")) + '"' +
            ' data-i18n-title="Edit in Processing"' +
            ' aria-label="' + esc(t("Edit in Processing")) + '"' +
            ' data-i18n-aria-label="Edit in Processing">' +
            '<span class="ico ico-external-link ico-14"></span></a></td>' +
          "</tr>";

        if (isExpanded) {
          const pids = pidLib[r.svc.type] || pidLib.TV;
          let pidRows = "";
          pids.forEach((p) => {
            const mode = getPidMode(r.tuner, r.svc.id, p.pid);
            const isEcm = p.type === t("ECM");
            const opt = (val, label) =>
              '<option value="' + val + '"' + (mode === val ? " selected" : "") + ">" + esc(label) + "</option>";
            pidRows +=
              '<tr>' +
              '<td class="font-mono">' + p.pid + "</td>" +
              "<td>" + esc(p.type) + "</td>" +
              "<td>" +
                '<select class="select select-sm"' +
                '  onchange="camSetPidMode(' + r.slot + "," + r.tuner + "," + r.svc.id + "," + p.pid + ',this.value)">' +
                  opt("descramble", t("Descramble")) +
                  opt("pass",       t("Pass through")) +
                  (isEcm ? "" : opt("block", t("Block"))) +
                "</select>" +
              "</td>" +
              "</tr>";
          });
          html +=
            '<tr class="bg-base-200/50"><td></td><td colspan="8" class="p-4">' +
            '<table class="table table-sm w-auto">' +
              '<thead><tr>' +
                '<th class="w-20" data-i18n="PID">' + esc(t("PID")) + "</th>" +
                '<th class="w-32" data-i18n="Type">' + esc(t("Type")) + "</th>" +
                '<th class="w-40" data-i18n="Mode">' + esc(t("Mode")) + "</th>" +
              "</tr></thead>" +
              "<tbody>" + pidRows + "</tbody>" +
            "</table>" +
            "</td></tr>";
        }
      });
      tbody.innerHTML = html;
    }

    function renderMenuSlotSelect() {
      const sel = $("cam-menu-slot");
      if (!sel) return;
      let html = "";
      for (let i = 1; i <= SLOT_COUNT; i++) {
        const s = camData.slots[String(i)];
        const label = "CI " + i + " — " + (s.status === "empty" ? t("Empty") : s.provider);
        html += '<option value="' + i + '"' +
          (s.status === "empty" ? " disabled" : "") +
          (i === ciMenuSlot ? " selected" : "") +
          ">" + esc(label) + "</option>";
      }
      sel.innerHTML = html;
    }

    window.camLoadCiMenu = function (slot) {
      ciMenuSlot = slot;
      ciMenuPage = null;
      renderCiMenu();
    };
    window.camCiMenuNavigate = function (key) { ciMenuPage = key; renderCiMenu(); };
    window.camCiMenuBack     = function ()    { ciMenuPage = null; renderCiMenu(); };

    function renderCiMenu() {
      const el = $("cam-menu-content");
      if (!el) return;
      const menus = ciMenusOnce();
      const menu = menus[String(ciMenuSlot)];
      const s = camData.slots[String(ciMenuSlot)];

      if (!menu || (s && s.status === "empty")) {
        el.innerHTML = '<div class="text-base-content/70 italic">' +
          esc(t("No module in this slot")) + "</div>";
        return;
      }
      if (s && s.status === "init") {
        el.innerHTML = '<div class="text-base-content/70 italic">' +
          esc(t("Module initializing…")) + "</div>";
        return;
      }

      if (ciMenuPage && menu.sub[ciMenuPage]) {
        const sub = menu.sub[ciMenuPage];
        let kv = "";
        sub.rows.forEach((r) => {
          kv += "<tr><td>" + esc(r[0]) + '</td>' +
                '<td><span class="font-mono">' + esc(r[1]) + "</span></td></tr>";
        });
        el.innerHTML =
          '<table class="table table-sm w-full max-w-md mb-4"><tbody>' + kv + "</tbody></table>" +
          '<button type="button" class="btn btn-sm" onclick="camCiMenuBack()">' +
            '<span class="ico ico-chevron-left ico-16"></span>' +
            "<span>" + esc(t("Back")) + "</span>" +
          "</button>";
        return;
      }

      let items = "";
      menu.items.forEach((item) => {
        items +=
          '<button type="button"' +
          '  class="flex items-center justify-between w-full px-4 py-3 bg-base-100 hover:bg-base-200' +
          '         border border-divider rounded-box text-left transition-colors"' +
          '  onclick="camCiMenuNavigate(\'' + item.key + '\')">' +
            "<span>" + esc(item.label) + "</span>" +
            '<span class="ico ico-chevron-right ico-14 text-base-content/60"></span>' +
          "</button>";
      });
      el.innerHTML =
        '<div class="flex flex-col gap-2 max-w-md">' + items + "</div>";
    }

    function renderCamLog() {
      const area = $("cam-log-area");
      if (area) area.value = camLog;
      filterCamLog();
    }
    function filterCamLog() {
      const slotVal  = $("cam-log-slot")?.value  || "all";
      const levelVal = $("cam-log-level")?.value || "all";
      const filtered = camLog.split("\n").filter((line) => {
        if (!line.trim()) return false;
        if (slotVal !== "all" && line.indexOf("CI " + slotVal + " ") === -1) return false;
        if (levelVal === "err")  return line.indexOf("[ERR  ]")  !== -1;
        if (levelVal === "warn") return line.indexOf("[WARN ]") !== -1 || line.indexOf("[ERR  ]") !== -1;
        if (levelVal === "info") return line.indexOf("[INFO ]") !== -1;
        return true;
      });
      const area = $("cam-log-area");
      if (area) area.value = filtered.join("\n");
    }
    async function clearCamLog() {
      const ok = await window.confirmDialog({
        title:       window.t("Delete CAM log"),
        message:     window.t("Delete the CAM log? This cannot be undone."),
        confirmText: window.t("Delete"),
        variant:     "error",
      });
      if (!ok) return;
      camLog = "";
      filterCamLog();
    }
    function downloadCamLog() {
      const area = $("cam-log-area");
      const text = area ? area.value : "";
      window.downloadBlob(text, "mip-16-06-cam.log", "text/plain");
    }

    function mountArticleTabs() {
      const tabs = [
        { id: "services", label: "Services" },
        { id: "menu",     label: "CI Menu" },
        { id: "log",      label: "Log" },
      ];
      const { showSec } = window.mountSubSections({ sections: '[data-area="cam"] article[data-sec]' });
      const host = document.querySelector('[data-area="cam"] [data-subtabs-host]');
      let ctl = null;
      if (host && window.renderTabs) {
        ctl = window.renderTabs({ tabs, container: host, variant: "tabs-lift", size: "tabs-md", onChange: showSec });
      }
      if (ctl) showSec(ctl.getActive());
    }

    function wireEvents() {
      const slotSel  = $("cam-log-slot");
      const levelSel = $("cam-log-level");
      if (slotSel) slotSel.insertAdjacentHTML("beforeend",
        Array.from({ length: SLOT_COUNT }, (_, i) => `<option value="${i + 1}">CI ${i + 1}</option>`).join(""));
      if (slotSel)  slotSel.addEventListener("change", filterCamLog);
      if (levelSel) levelSel.addEventListener("change", filterCamLog);

      const menuSel = $("cam-menu-slot");
      if (menuSel) menuSel.addEventListener("change", (e) => window.camLoadCiMenu(+e.target.value));

      const clearBtn = document.querySelector("[data-action-cam-log-clear]");
      if (clearBtn) clearBtn.addEventListener("click", clearCamLog);
      const dlBtn = document.querySelector("[data-action-cam-log-download]");
      if (dlBtn) dlBtn.addEventListener("click", downloadCamLog);

      const rebootBtn = document.querySelector("[data-action-cam-reboot]");
      if (rebootBtn) rebootBtn.addEventListener("click", rebootCam);
    }

    async function rebootCam() {
      const s = camData.slots[String(ciMenuSlot)];
      if (!s || s.status === "empty") {
        window.showToast(window.t("No module in this slot"), { variant: "warning" });
        return;
      }
      const ok = await window.confirmDialog({
        title:       window.t("Reboot CAM"),
        message:     window.t("Reboot the selected CAM module? Descrambling will be interrupted for a few seconds."),
        confirmText: window.t("Reboot"),
        variant:     "warning",
      });
      if (!ok) return;
      window.addLog && window.addLog("warn", "CAM CI " + ciMenuSlot + " reboot requested");
      window.showToast(window.t("CAM reboot initiated"), { variant: "info" });
    }

    loadCamData();

    // Deep-link from Overview's CAM grid: ?slot=N pre-selects that CI as the
    // Services-article filter (instead of defaulting to "All"). Out-of-range
    // or missing values fall through to the default.
    const slotParam = +(new URLSearchParams(window.location.search).get("slot"));
    if (slotParam >= 1 && slotParam <= SLOT_COUNT) camSlotTab = slotParam;

    mountArticleTabs();
    renderSvcTabs();
    renderSvcTable();
    renderMenuSlotSelect();
    renderCiMenu();
    renderCamLog();
    wireEvents();
  }

  // === Reboot area ===================================================================
  // Single article, single danger action: confirm → addLog → showCountdown
  // overlay (from axing.js) → reload to index.html.
  function initReboot() {
    async function doReboot() {
      const ok = await window.confirmDialog({
        title: t("Reboot"),
        message: t("Reboot the device now?") + "\n" + t("All active streams will be interrupted."),
        confirmText: t("Reboot now"),
        variant: "warning",
      });
      if (!ok) return;
      if (window.addLog) window.addLog("warn", "System reboot initiated by admin");
      runRebootCountdown();
    }

    const btn = $("btn-reboot-now");
    if (btn) btn.addEventListener("click", doReboot);
  }

  // === Logs area ======================================================================
  // Single article — demo system log (mip.mock.js), merged with
  // live entries from mip-log (localStorage) via window.getLiveLogs, filtered
  // by level; clear empties both (the demo log is back after a reload), download grabs the merged buffer.
  function initLogs() {
    let staticLog = "";
    let fullLog = "";

    function buildFullLog() {
      const live = (typeof window.getLiveLogs === "function") ? window.getLiveLogs() : [];
      let all = staticLog.split("\n").filter((l) => l.trim());
      all = all.concat(live);
      all.sort();
      fullLog = all.join("\n");
      return fullLog;
    }

    function refreshLog() {
      buildFullLog();
      filterLog();
      const area = $("log-area");
      if (area) area.scrollTop = area.scrollHeight;
    }

    function filterLog() {
      // Level buttons are independent toggles; none pressed = no filter (show everything).
      const levels = [...($("log-level")?.querySelectorAll("[aria-pressed='true']") || [])].map((b) => b.dataset.v);
      const tags = { err: "[ERR  ]", warn: "[WARN ]", info: "[INFO ]" };
      const lines = fullLog.split("\n");
      const filtered = lines.filter((line) => {
        if (!line.trim()) return false;
        if (!levels.length) return true;
        return levels.some((v) => line.indexOf(tags[v]) !== -1);
      });
      const area = $("log-area");
      if (area) area.value = filtered.join("\n");
    }

    async function clearLogLocal() {
      const ok = await window.confirmDialog({
        title:       window.t("Delete log"),
        message:     window.t("Delete the log? This cannot be undone."),
        confirmText: window.t("Delete"),
        variant:     "error",
      });
      if (!ok) return;
      localStorage.removeItem("mip-log");
      staticLog = "";
      refreshLog();
    }

    function downloadLog() {
      buildFullLog();
      window.downloadBlob(fullLog, "mip-16-06-system.log", "text/plain");
    }

    function wireEvents() {
      // Independent toggles (AND-style multi-select): each level button switches itself.
      $("log-level")?.addEventListener("click", (e) => {
        const picked = e.target.closest("button");
        if (!picked) return;
        const on = picked.getAttribute("aria-pressed") !== "true";
        picked.classList.toggle("btn-info", on);
        picked.setAttribute("aria-pressed", String(on));
        filterLog();
      });
      const logClear = $("btn-log-clear");    if (logClear) logClear.addEventListener("click", clearLogLocal);
      const logDown  = $("btn-log-download"); if (logDown)  logDown.addEventListener("click", downloadLog);
      window.addEventListener("storage", (e) => {
        if (e.key === "mip-log") refreshLog();
      });
    }

    staticLog = window.MIP_MOCK.systemLog;
    refreshLog();
    wireEvents();
  }

  // === Boot =====================================================================
  function init() {
    window.renderHeadendTabs({ container: $("he-host") });
    initDevice();
    initNetwork();
    initConfig();
    initM3u();
    if (MipConfig.ciSlots(HID) > 0) initCam();   // devices without CI slots have no CAM area
    initReboot();
    initLogs();

    // Area rail (?area=) — mounted last so its initial showSections() runs
    // after every area's own DOM is ready.
    if (window.renderMaintenanceAreaTabs) window.renderMaintenanceAreaTabs({ onChange: resetUnsavedForms });

    if (window.translatePage) window.translatePage(document.querySelector("main"));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
