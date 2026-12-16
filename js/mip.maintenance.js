/**
 * mip.maintenance.js — maintenance.html (all Maintenance areas; see NAV in
 * mip.shell.js for the area list).
 *
 * Merge of the 7 former standalone page modules (mip.device.js,
 * mip.network.js, mip.config-page.js, mip.m3u.js, mip.cam.js, mip.reboot.js,
 * mip.logs.js) now that their pages are areas on one page instead of 8
 * separate files. Each area's logic keeps its own init*() function (own
 * closure — no name collisions between areas' setVal/getVal/wireEvents/etc),
 * mirroring exactly what its old module did. The only structural addition is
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
 * bindFilePicker, downloadBlob, loadExportData, buildM3uContent,
 * exportStreamsCsv, exportLcnCsv.
 */
(function () {
  "use strict";

  if (document.querySelector("[data-page='maintenance']") == null) return;

  const t = window.t;
  const $ = window.$;
  const MipConfig = window.MipConfig;
  const HID = MipConfig.current();

  // The IP output interface is a fixed 1000 Mbps (1 Gbps) link — IP output
  // utilization is the IPTV output bitrate as a percentage of that capacity.
  // Shared by the Device area's live status row and Backup's snapshot export.
  const IP_OUTPUT_CAPACITY_MBPS = 1000;

  function computeIpOutputBitrate() {
    const cfg = MipConfig.buildServicesFromScan(MipConfig.load(HID));
    const tstype = cfg.output.tstype;
    let total = 0;
    if (tstype === "spts") {
      for (let ti = 1; ti <= MipConfig.tunerCount(HID); ti++) {
        (cfg.services[ti] || []).forEach((s) => {
          if (!s.select || !s.ip || s.streamOn === false) return;
          total += (s.br || 0);
        });
      }
    } else {
      const mptsBr = {}, mptsSvcCount = {};
      for (let ti = 1; ti <= MipConfig.tunerCount(HID); ti++) {
        (cfg.services[ti] || []).forEach((s) => {
          if (!s.select || !s.mpts) return;
          mptsBr[s.mpts] = (mptsBr[s.mpts] || 0) + (s.br || 0);
          mptsSvcCount[s.mpts] = (mptsSvcCount[s.mpts] || 0) + 1;
        });
      }
      (cfg.mpts || []).forEach((m) => {
        const cnt = mptsSvcCount[m.id] || 0;
        if (m.active === false || cnt === 0) return;
        total += (mptsBr[m.id] || 0);
      });
    }
    return total;
  }

  // === Device area =================================================================
  // Device info, Device name, Cooling, Password, Licenses, Update and
  // Output type cards share one init. Each editable article carries its own inline submit; no
  // page-wide action bar.
  function initDevice() {
    let _devCfg = MipConfig.load(HID);
    let _savedTsType = _devCfg.output.tstype;
    let _savedTsip   = _devCfg.output.tsip;
    let dirty = false;

    function setVal(id, v)   { const el = $(id); if (el) el.value = (v == null ? "" : v); }
    function getVal(id)      { const el = $(id); return el ? el.value : ""; }

    function mark()  { dirty = true;  }
    function clear() { dirty = false; }

    function loadForm() {
      setVal("dev-name-setting", (_devCfg.device && _devCfg.device.name) || MipConfig.model(HID));
      setVal("tstype-sel",       _devCfg.output.tstype || "spts");
      setVal("tsip-sel",         _devCfg.output.tsip   || 7);
      setVal("cooling-sel",      (_devCfg.device && _devCfg.device.cooling) || "standard");
    }

    function applyF() {
      const name = (getVal("dev-name-setting") || "").trim() || MipConfig.model(HID);
      if (!_devCfg.device) _devCfg.device = {};
      _devCfg.device.name = name;

      _devCfg.device.cooling = getVal("cooling-sel") || "standard";

      const ok = MipConfig.save(_devCfg);
      if (!ok) return;  // quota toast already shown by safeLocalStorageSet
      clear();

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

      if (dirtyType) _devCfg.output.tstype = newMode;
      _devCfg.output.tsip = newTsip;
      if (!MipConfig.save(_devCfg)) return;
      _savedTsType = _devCfg.output.tstype;
      _savedTsip   = _devCfg.output.tsip;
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

    function runRebootCountdown() {
      if (!window.showCountdown) {
        setTimeout(() => { window.location.href = "index.html"; }, 1000);
        return;
      }
      window.showCountdown({
        title: t("Rebooting") + "…",
        message: t("Reconnecting") + " " + t("after reboot") + "…",
        duration: 10,
        onComplete: () => { window.location.href = "index.html"; },
      });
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
        const el = $("pw-new");
        if (el) el.classList.add("input-error");
        return;
      }
      if (next !== confirm) {
        if (window.showToast) window.showToast(t("Passwords do not match"), { variant: "error" });
        const el = $("pw-confirm");
        if (el) el.classList.add("input-error");
        return;
      }

      setVal("pw-current", "");
      setVal("pw-new", "");
      setVal("pw-confirm", "");
      document.querySelectorAll("#pw-form .input-error").forEach((el) => el.classList.remove("input-error"));

      if (window.showToast) window.showToast(t("Password changed"), { variant: "success" });
      if (window.addLog)    window.addLog("info", "Admin password changed");
    }

    function clearPwError(id) {
      const el = $(id);
      if (el) el.classList.remove("input-error");
    }

    function doFwUpload()  { /* placeholder — real device handles install server-side */ }
    function doLicUpload() { /* placeholder */ }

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

    function refreshTunerCount() {
      const el = $("dev-tuner-count");
      if (el) el.textContent = String(MipConfig.tunerCount(HID));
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
      const devName = $("dev-name-setting");
      if (devName) devName.addEventListener("input", mark);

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
        if (el) el.addEventListener("input", () => clearPwError(id));
      });

      window.bindFilePicker("fw-file", "btn-fw-upload");
      const fwUp = $("btn-fw-upload"); if (fwUp) fwUp.addEventListener("click", doFwUpload);

      window.bindFilePicker("lic-file", "btn-lic-upload");
      const licUp = $("btn-lic-upload"); if (licUp) licUp.addEventListener("click", doLicUpload);
    }

    loadForm();
    wireEvents();
    renderLicenses();
    refreshTunerCount();
    refreshIpOutputBitrate();
  }

  // === Network form ==================================================================
  // Interfaces (Ethernet, Neighbors), SMARTPortal, SNMP and SAP (Output group)
  // share one form. Each editable article carries its own inline Apply button;
  // no page-wide action bar.
  function initNetwork() {
    $("neighbor-list").innerHTML = window.MIP_NEIGHBORS.map((n) =>
      `<tr><td class="font-mono">${n.ip}</td><td class="font-medium">${n.device}</td><td class="font-mono text-base-content/70">${n.inputs}</td></tr>`).join("");
    let _nwCfg = MipConfig.load(HID);
    let dirty = false;

    function setVal(id, v)  { const el = $(id); if (el) el.value = (v == null ? "" : v); }
    function setChk(id, v)  { const el = $(id); if (el) el.checked = !!v; }
    function getVal(id)     { const el = $(id); return el ? el.value : ""; }
    function getChk(id)     { const el = $(id); return el ? el.checked : false; }

    function mark()  { dirty = true;  }
    function clear() { dirty = false; }

    function loadForm() {
      const nw = _nwCfg.network || {};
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
      const sap = (_nwCfg.output && _nwCfg.output.sap) || {};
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

    function applyF(e) {
      _nwCfg.network = {
        eth1: {
          dhcp: getVal("dhcp-1") === "dhcp",
          ip: getVal("eth1-ip"), mask: getVal("eth1-mask"), gw: getVal("eth1-gw"),
          dns1: getVal("eth1-dns1"), dns2: getVal("eth1-dns2"),
        },
        eth2: {
          dhcp: getVal("dhcp-2") === "dhcp",
          ip: getVal("eth2-ip"), mask: getVal("eth2-mask"), gw: getVal("eth2-gw"),
          dns1: getVal("eth2-dns1"), dns2: getVal("eth2-dns2"),
        },
        snmp: {
          enabled: getVal("snmp-en") === "enabled",
          version: getVal("snmp-ver"),
          readCommunity: getVal("snmp-read"),
          rwCommunity:   getVal("snmp-rw"),
          trapHost:      getVal("snmp-trap-host"),
          trapPort: (+getVal("snmp-trap-port")) || 162,
        },
        smartportal: {
          username: getVal("portal-user"),
          key:      getVal("portal-key"),
          location: getVal("portal-location"),
          country:  getVal("portal-country"),
          town:     getVal("portal-town"),
          postal:   getVal("portal-postal"),
          support:  getChk("portal-support"),
        },
      };
      if (!_nwCfg.output) _nwCfg.output = {};
      _nwCfg.output.sap = {
        enabled:  getChk("sap-enable"),
        interval: (+getVal("sap-interval")) || 300,
      };
      const ok = MipConfig.save(_nwCfg);
      if (!ok) return;  // quota toast already shown by safeLocalStorageSet
      clear();
      // SAP sits in the Output group, so its Apply gets its own wording.
      const isSap = e && e.currentTarget && e.currentTarget.id === "btn-sap-apply";
      if (window.showToast) window.showToast(t(isSap ? "SAP settings applied" : "Network configuration applied"), { variant: "success" });
      if (window.addLog)    window.addLog("info", t(isSap ? "SAP settings saved by admin" : "Network config saved by admin"));
    }

    function wireEvents() {
      const dhcpSels = ["dhcp-1", "dhcp-2"];
      dhcpSels.forEach((id) => {
        const el = $(id);
        if (el) el.addEventListener("change", () => { onDhcp(id.endsWith("-1") ? 1 : 2); mark(); });
      });
      const snmpEn = $("snmp-en");
      if (snmpEn) snmpEn.addEventListener("change", () => { onSnmp(); mark(); });

      const sapEn = $("sap-enable");
      if (sapEn) sapEn.addEventListener("change", () => { onSapToggle(); mark(); });

      // Ethernet, Neighbors, SMARTPortal, SNMP and SAP sit in different areas but are one form.
      document.querySelectorAll('article:is([data-sec="ethernet"], [data-sec="neighbors"], [data-sec="portal"], [data-sec="snmp"], [data-sec="sap"]) :is(input, select)')
        .forEach((el) => {
          if (dhcpSels.indexOf(el.id) >= 0) return;
          if (el.id === "snmp-en") return;
          if (el.id === "sap-enable") return;
          const evt = (el.tagName === "SELECT" || el.type === "checkbox") ? "change" : "input";
          el.addEventListener(evt, mark);
        });

      ["btn-eth-apply", "btn-portal-apply", "btn-snmp-apply", "btn-sap-apply"]
        .forEach((id) => { const b = $(id); if (b) b.addEventListener("click", applyF); });

      // SMARTPortal key visibility toggle is handled by the delegated
      // data-pw-toggle listener in mip.shell.js — no per-area wiring here.
    }

    loadForm();
    wireEvents();
  }

  // === Config area ===================================================================
  // Export, Import, Clear (Configuration file) plus Documentation and SAT
  // database (Data) — all visible at once, no article-tabs. No generic Apply bar —
  // every action here is per-button (export, import, upload, download).
  function initConfig() {
    function getVal(id) { const el = $(id); return el ? el.value : ""; }

    function doExportConfigJson() {
      const cfg = MipConfig.load(HID);
      const name = (getVal("cfg-save-name") || "mip-16-06-config").trim() || "mip-16-06-config";
      window.downloadBlob(MipConfig.exportJson(), name + ".json", "application/json");
      if (window.showToast) window.showToast(t("Exported") + " " + name + ".json", { variant: "success" });
      if (window.addLog)    window.addLog("info", "Config exported as " + name + ".json");
    }

    // Generates a self-contained HTML document with inline <style> + Tuner /
    // Streams / LCN tables and opens it in a new tab. User prints from there
    // (browser print dialog → "Save as PDF" for archival).
    function doExportSnapshot() {
      let cfg = MipConfig.load(HID);
      cfg = MipConfig.buildServicesFromScan(cfg);
      const productType = MipConfig.model(HID);
      const customName = (cfg.device && cfg.device.name && cfg.device.name !== productType) ? cfg.device.name : "";
      const deviceName = (window.hasMultipleHeadends() ? window.headendTag(HID) + " " : "") + (customName || productType);
      const escapeHtml = window.escapeHtml;
      const now = new Date();
      const dateStr = now.getFullYear() + "-"
        + String(now.getMonth() + 1).padStart(2, "0") + "-"
        + String(now.getDate()).padStart(2, "0");
      const timeStr = String(now.getHours()).padStart(2, "0") + ":"
        + String(now.getMinutes()).padStart(2, "0");
      const TSTYPE = cfg.output.tstype || "spts";

      const firmware = "5.02 (MIP)";
      const serial = "8689350";
      const ip = (cfg.network && cfg.network.eth1 && cfg.network.eth1.ip) || "192.168.0.31";
      // Same demo placeholder as the live Device info card (no real sensor
      // API until Phase 6).
      const boardTemp = "27 °C";
      const FAN_MODES = { standard: "Standard", high: "High", maximum: "Maximum" };
      const fanModeLabel = t(FAN_MODES[cfg.device && cfg.device.cooling] || "Standard");
      const remoteAccess = !!(cfg.network && cfg.network.smartportal && cfg.network.smartportal.support);
      const totalBitrate = computeIpOutputBitrate().toFixed(1) + " Mbps";

      const tunerData = [];
      let hasUnicable = false;
      for (let i = 1; i <= MipConfig.tunerCount(HID); i++) {
        const tc = cfg.tuners[String(i)] || null;
        let sc = null;
        try { sc = JSON.parse(localStorage.getItem(MipConfig.scanKey(HID, i))); } catch (e) {}
        const en = tc ? tc.inputSignal !== "off" : false;
        const sig = sc ? sc.signal : null;
        const locked = window.isLocked(sig && sig.status);
        let status = en ? (locked ? t("Locked") : t("Not locked")) : t("Disabled");
        let statusClr = locked ? "#2dce89" : "#e85d6f";
        if (!en) statusClr = "#565e68";
        const lnbMode = tc ? tc.lnbMode || "legacy" : "legacy";
        const inputSignal = tc ? tc.inputSignal || "" : "";
        const isSat = inputSignal.indexOf("DVB-S") === 0;
        const lnbLabel = isSat ? t(MipConfig.lnbModeLabel(lnbMode)) : "-";
        // Same compact label as the Overview tuner table (S2/S2X/C/T2).
        const std = sc ? sc.std : "";
        const systemMap = { "DVB-S/S2/S2X": t("S2"), "DVB-T/T2": t("T2"), "DVB-C": t("C") };
        let systemLabel = systemMap[inputSignal] || t("S2");
        if (std === "DVB-S2X" || std === "S2X") systemLabel = t("S2X");
        const jessUb = tc ? tc.jessUb || "" : "";
        const jessFreq = tc ? tc.jessFreq || "" : "";
        if (isSat && lnbMode !== "legacy" && lnbMode !== "diseqc") hasUnicable = true;
        const merVal = sig ? sig.mer : null;
        tunerData.push({
          n: i, en, statusClr, status,
          inputSignal, systemLabel,
          freq: tc ? tc.freq || "" : "",
          pol:  isSat ? (tc ? tc.pol || "" : "") : "-",
          lnbLabel, jessUb, jessFreq,
          level: sig ? (sig.level ? sig.level + " dBµV" : "") : "",
          mer:   merVal ? merVal + " dB" : "",
          ber:   sig ? (sig.berMant ? sig.berMant + "e-" + sig.berExp : "") : "",
        });
      }
      let tunerRows = "";
      tunerData.forEach((td) => {
        tunerRows += "<tr" + (td.en ? "" : ' class="row-dim"') + ">"
          + '<td><span class="pip-inline" style="background:' + td.statusClr + '"></span>T' + td.n + "</td>"
          + "<td>" + escapeHtml(td.systemLabel) + "</td><td>" + (td.freq ? escapeHtml(td.freq) + " MHz" : "") + "</td><td>" + escapeHtml(td.pol) + "</td>"
          + "<td>" + escapeHtml(td.lnbLabel) + "</td>"
          + (hasUnicable ? "<td>" + escapeHtml(td.jessUb) + "</td><td>" + (td.jessFreq ? escapeHtml(td.jessFreq) + " MHz" : "") + "</td>" : "")
          + "<td>" + escapeHtml(td.level) + "</td><td>" + escapeHtml(td.mer) + "</td><td>" + escapeHtml(td.ber) + "</td>"
          + "<td>" + escapeHtml(td.status) + "</td></tr>";
      });

      // Output streams — mirrors Overview's mip.overview.js: same per-mode
      // column set/order/sort, off (SPTS) / inactive-or-invalid-dest (MPTS)
      // outputs listed too and dimmed via .row-dim instead of being excluded.
      let streamRows = "";
      let streamCols;
      const svcName = window.svcName, svcSid = window.svcSid;
      if (TSTYPE === "spts") {
        streamCols = 9;
        const rows = [];
        for (let t2 = 1; t2 <= MipConfig.tunerCount(HID); t2++) {
          (cfg.services[t2] || []).forEach((s) => {
            if (!s.select || !s.ip) return;
            rows.push({
              lcn: +s.lcn || 0, ip: s.ip, port: s.port, proto: s.proto || "UDP",
              on: s.streamOn !== false, name: svcName(s), sid: svcSid(s) || "",
              br: s.br || 0, tsId: s.tsId || 0, onId: s.onId || 0,
            });
          });
        }
        rows.sort((a, b) => {
          const la = a.lcn || Infinity, lb = b.lcn || Infinity;
          return la - lb || window.ipToNum(a.ip) - window.ipToNum(b.ip) || a.port - b.port;
        });
        rows.forEach((r, i) => {
          const modeLabel = r.on ? r.proto : t("Off");
          streamRows += "<tr" + (r.on ? "" : ' class="row-dim"') + "><td>S" + (i + 1) + "</td><td>"
            + escapeHtml(modeLabel) + "</td><td>" + escapeHtml(r.ip) + "</td><td>" + escapeHtml(r.port) + "</td><td>"
            + escapeHtml(r.name) + "</td><td>" + (r.on ? r.br : 0).toFixed(1) + " Mbps</td><td>"
            + escapeHtml(r.sid) + "</td><td>" + escapeHtml(r.tsId) + "</td><td>" + escapeHtml(r.onId) + "</td></tr>";
        });
      } else {
        streamCols = 7;
        const mptsBr = {};
        for (let t3 = 1; t3 <= MipConfig.tunerCount(HID); t3++) {
          (cfg.services[t3] || []).forEach((s) => {
            if (!s.select || !s.mpts) return;
            mptsBr[s.mpts] = (mptsBr[s.mpts] || 0) + (s.br || 0);
          });
        }
        (cfg.mpts || []).slice().sort((a, b) => a.id - b.id).forEach((m) => {
          const on = m.active !== false && window.isValidDestIp(m.ip) && window.isValidPort(m.port)
            && (m.proto === "UDP" || m.proto === "RTP");
          const mIds = MipConfig.resolveMptsIds(cfg, m.id);
          const br = on ? (mptsBr[m.id] || 0) : 0;
          const modeLabel = on ? (m.proto || "UDP") : t("Off");
          streamRows += "<tr" + (on ? "" : ' class="row-dim"') + "><td>M" + m.id + "</td><td>"
            + escapeHtml(modeLabel) + "</td><td>" + escapeHtml(m.ip || "") + "</td><td>" + escapeHtml(m.port || "") + "</td><td>"
            + escapeHtml(mIds.tsId) + "</td><td>" + escapeHtml(mIds.onId) + "</td><td>" + br.toFixed(1) + " Mbps</td></tr>";
        });
      }
      if (!streamRows) streamRows = '<tr><td colspan="' + streamCols + '" class="empty-cell">' + escapeHtml(t("No output streams")) + "</td></tr>";

      const mptsById = {};
      (cfg.mpts || []).forEach((m) => { mptsById[m.id] = m; });
      const lcnEntries = [];
      for (let t4 = 1; t4 <= MipConfig.tunerCount(HID); t4++) {
        (cfg.services[t4] || []).forEach((s) => {
          if (!s.lcn || !s.select) return;
          lcnEntries.push(s);
        });
      }
      lcnEntries.sort((a, b) => (+a.lcn || 0) - (+b.lcn || 0));
      const lcnRows = lcnEntries.map((s) => {
        const m = TSTYPE === "mpts" && s.mpts ? mptsById[s.mpts] : null;
        const proto = m ? (m.proto || "UDP") : (s.proto || "UDP");
        const ipv   = m ? (m.ip   || "")    : (s.ip   || "");
        const port  = m ? (m.port || "")    : (s.port || "");
        return "<tr><td>" + escapeHtml(s.lcn) + "</td><td>" + escapeHtml(svcName(s)) + "</td><td>"
          + escapeHtml(proto) + "</td><td>" + escapeHtml(ipv) + "</td><td>" + escapeHtml(port) + "</td><td>"
          + escapeHtml(svcSid(s) || "") + "</td></tr>";
      }).join("");

      let html = "<!DOCTYPE html><html><head><meta charset=\"UTF-8\"><title>"
        + escapeHtml(deviceName) + " — " + escapeHtml(t("Snapshot")) + " " + dateStr + "</title>"
        + "<style>"
        + "*{margin:0;padding:0;box-sizing:border-box}"
        + "body{font-family:'IBM Plex Sans',system-ui,sans-serif;background:oklch(100% 0 0);color:oklch(21% 0.006 285.885);padding:40px;max-width:960px;margin:0 auto;font-size:14px;line-height:1.5}"
        + ".header{display:flex;align-items:center;justify-content:space-between;margin-bottom:32px;padding-bottom:16px;border-bottom:2px solid #009993}"
        + ".header-left h1{font-size:1.25rem;font-weight:600;margin-bottom:4px}"
        + ".header-left p{font-size:14px;color:oklch(21% 0.006 285.885 / 70%)}"
        + ".logo{height:28px}"
        + ".info{display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:12px;margin-bottom:32px}"
        + ".info-item{background:oklch(95% 0 0);border:1px solid oklch(90% 0 0);border-radius:8px;padding:10px 14px}"
        + ".info-label{font-size:14px;text-transform:uppercase;letter-spacing:.05em;color:oklch(21% 0.006 285.885 / 70%);margin-bottom:2px}"
        + ".info-val{font-size:.875rem;font-weight:500}"
        + "h2{font-size:1rem;font-weight:600;margin:28px 0 10px;padding-bottom:6px;border-bottom:1px solid oklch(90% 0 0)}"
        + "table{width:100%;border-collapse:collapse;font-size:14px;margin-bottom:8px}"
        + "th{padding:6px 10px;text-align:left;font-size:14px;font-weight:500;color:oklch(21% 0.006 285.885 / 70%);text-transform:uppercase;letter-spacing:.05em;border-bottom:2px solid oklch(90% 0 0);background:oklch(95% 0 0)}"
        + "td{padding:5px 10px;border-bottom:1px solid oklch(90% 0 0)}"
        + ".footer{margin-top:40px;padding-top:12px;border-top:1px solid oklch(90% 0 0);text-align:center;font-size:14px;color:oklch(21% 0.006 285.885 / 70%)}"
        + ".tuner-table{font-size:14px}"
        + ".tuner-table th,.tuner-table td{padding:4px 8px;white-space:nowrap}"
        + ".row-dim{opacity:.4}"
        + ".pip-inline{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}"
        + ".empty-cell{text-align:center;color:oklch(21% 0.006 285.885 / 55%);padding:1rem}"
        + ".print-btn{position:fixed;top:20px;right:20px;display:inline-flex;align-items:center;gap:8px;padding:8px 16px;background:#009993;color:#fff;border:none;border-radius:8px;font:inherit;font-size:14px;font-weight:500;cursor:pointer;box-shadow:0 1px 3px rgb(0 0 0 / .15);transition:background .15s}"
        + ".print-btn:hover{background:color-mix(in oklab, #009993, black 10%)}"
        + "@media print{@page{margin:15mm}body{padding:20px;max-width:none}h2{break-after:avoid}table{break-inside:avoid}.print-btn{display:none!important}}"
        + "</" + "style></" + "head><body>"
        + '<button class="print-btn" type="button" onclick="window.print()" aria-label="' + escapeHtml(t("Print")) + '">'
        +   '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>'
        +   escapeHtml(t("Print"))
        + "</button>"
        + '<div class="header">'
        +   '<div class="header-left">'
        +     "<h1>" + productType + (customName ? ' <span style="color:#656d76;font-weight:400">·</span> ' + escapeHtml(customName) : "") + "</h1>"
        +     "<p>" + escapeHtml(t("Snapshot")) + " — " + dateStr + " " + timeStr + "</p>"
        +   "</div>"
        +   '<img class="logo" src="logos/axing-logo-i-black.svg" alt="AXING">'
        + "</div>"
        + '<div class="info">'
        +   '<div class="info-item"><div class="info-label">' + escapeHtml(t("Device")) + '</div><div class="info-val">' + escapeHtml(deviceName) + "</div></div>"
        +   '<div class="info-item"><div class="info-label">' + escapeHtml(t("Firmware")) + '</div><div class="info-val">' + firmware + "</div></div>"
        +   '<div class="info-item"><div class="info-label">' + escapeHtml(t("Serial number")) + '</div><div class="info-val">' + serial + "</div></div>"
        +   '<div class="info-item"><div class="info-label">' + escapeHtml(t("IP (Control)")) + '</div><div class="info-val">' + ip + "</div></div>"
        +   '<div class="info-item"><div class="info-label">' + escapeHtml(t("Board temperature")) + '</div><div class="info-val">' + boardTemp + "</div></div>"
        +   '<div class="info-item"><div class="info-label">' + escapeHtml(t("Fan mode")) + '</div><div class="info-val">' + fanModeLabel + "</div></div>"
        +   '<div class="info-item"><div class="info-label">' + escapeHtml(t("SMARTPortal")) + '</div><div class="info-val">' + (remoteAccess ? escapeHtml(t("Yes")) : escapeHtml(t("No"))) + "</div></div>"
        +   '<div class="info-item"><div class="info-label">' + escapeHtml(t("Total bitrate")) + '</div><div class="info-val">' + totalBitrate + "</div></div>"
        + "</div>"
        + "<h2>" + escapeHtml(t("Tuner inputs")) + "</h2>"
        + '<table class="tuner-table"><thead><tr><th>' + escapeHtml(t("Tuner")) + "</th><th>" + escapeHtml(t("System")) + "</th><th>"
        + escapeHtml(t("Frequency")) + "</th><th>" + escapeHtml(t("Pol")) + "</th><th>" + escapeHtml(t("Switch type")) + "</th>"
        + (hasUnicable ? "<th>" + escapeHtml(t("UB")) + "</th><th>" + escapeHtml(t("UB frequency")) + "</th>" : "")
        + "<th>" + escapeHtml(t("Level")) + "</th><th>" + escapeHtml(t("MER")) + "</th><th>" + escapeHtml(t("BER")) + "</th><th>" + escapeHtml(t("Status")) + "</th></tr></thead>"
        + "<tbody>" + tunerRows + "</tbody></table>"
        + "<h2>" + escapeHtml(t("Output streams")) + " (" + TSTYPE.toUpperCase() + ")</h2>"
        + "<table><thead><tr>"
        + (TSTYPE === "spts"
            ? "<th>" + escapeHtml(t("ID")) + "</th><th>" + escapeHtml(t("Output mode")) + "</th><th>" + escapeHtml(t("Dest. IP")) + "</th>"
              + "<th>" + escapeHtml(t("Dest. Port")) + "</th><th>" + escapeHtml(t("Name")) + "</th><th>" + escapeHtml(t("Bitrate")) + "</th>"
              + "<th>" + escapeHtml(t("SID")) + "</th><th>" + escapeHtml(t("TSID")) + "</th><th>" + escapeHtml(t("ONID")) + "</th>"
            : "<th>" + escapeHtml(t("ID")) + "</th><th>" + escapeHtml(t("Output mode")) + "</th><th>" + escapeHtml(t("Dest. IP")) + "</th>"
              + "<th>" + escapeHtml(t("Dest. Port")) + "</th><th>" + escapeHtml(t("TSID")) + "</th><th>" + escapeHtml(t("ONID")) + "</th>"
              + "<th>" + escapeHtml(t("Bitrate")) + "</th>")
        + "</tr></thead>"
        + "<tbody>" + streamRows + "</tbody></table>";

      if (lcnRows) {
        html += "<h2>" + escapeHtml(t("LCN Channel List")) + "</h2>"
          + "<table><thead><tr><th>" + escapeHtml(t("LCN")) + "</th><th>" + escapeHtml(t("Service")) + "</th><th>"
          + escapeHtml(t("Proto")) + "</th><th>" + escapeHtml(t("Dest. IP")) + "</th><th>" + escapeHtml(t("Dest. Port"))
          + "</th><th>" + escapeHtml(t("SID")) + "</th></tr></thead>"
          + "<tbody>" + lcnRows + "</tbody></table>";
      }

      html += '<div class="footer">AXING ' + escapeHtml(MipConfig.model(HID)) + ' · IPTV Streamer · ' + escapeHtml(t("Firmware")) + " "
        + firmware + "</div>"
        + "</" + "body></" + "html>";

      const w = window.open("", "_blank");
      if (!w) {
        if (window.showToast) window.showToast(t("Pop-up blocked — allow pop-ups to open the snapshot."), { variant: "warning" });
        return;
      }
      w.document.write(html);
      w.document.close();
      if (window.showToast) window.showToast(t("Snapshot opened in new tab"), { variant: "success" });
      if (window.addLog)    window.addLog("info", "Snapshot opened in new tab");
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
        MipConfig.applyImport(imported);
        if (window.showToast) window.showToast(t("Configuration imported from") + " " + file.name, { variant: "success" });
        if (window.addLog)    window.addLog("warn", "Config imported from " + file.name + " — all settings overwritten");
        setTimeout(() => { window.location.href = "inputrf.html?autoscan=1"; }, 500);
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
      setTimeout(() => { window.location.reload(); }, 500);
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

    const SLOT_COUNT = 6;
    const CAM_KEY = MipConfig.camKey(HID);

    let CI_MENUS = null;
    function ciMenusOnce() {
      if (CI_MENUS) return CI_MENUS;
      CI_MENUS = {
        "1": {
          title: "Sky Deutschland CI+ Module",
          items: [
            { label: t("Module Information"),   key: "info"     },
            { label: t("CA System Information"), key: "ca"       },
            { label: t("Subscription Status"),  key: "sub"      },
            { label: t("Settings"),             key: "settings" },
          ],
          sub: {
            info: { title: t("Module Information"), rows: [
              [t("Module type"), "CI+ 1.4"], [t("Manufacturer"), "SmarDTV"], [t("Firmware"), "v3.2.1"],
              [t("Serial"), "SKY-DE-0041823"], [t("CICAM ID"), "00A4-0018-34FF"],
            ]},
            ca: { title: t("CA System Information"), rows: [
              [t("CA System"), "Nagravision"], [t("CA System ID"), "0x1834"], [t("EMM PID"), "0x0641"],
              [t("Smart Card"), t("Inserted")], [t("Card Serial"), "0029-8174-5502"],
            ]},
            sub: { title: t("Subscription Status"), rows: [
              [t("Package"), "Sky Entertainment + Sport"], [t("Valid until"), "2027-03-31"],
              [t("Entitlements"), t("48 channels")], [t("Last update"), "2026-04-07 03:00"],
            ]},
            settings: { title: t("Settings"), rows: [
              [t("PIN protection"), t("Enabled")], [t("Parental rating"), "16+"],
              [t("Auto-update"), t("On")], [t("Language"), t("German")],
            ]},
          },
        },
        "2": {
          title: "A1 TV CI+ Module",
          items: [
            { label: t("Module Information"),   key: "info" },
            { label: t("CA System Information"), key: "ca"   },
            { label: t("Subscription Status"),  key: "sub"  },
          ],
          sub: {
            info: { title: t("Module Information"), rows: [
              [t("Module type"), "CI+ 1.3"], [t("Manufacturer"), "Neotion"], [t("Firmware"), "v2.8.4"],
              [t("Serial"), "A1-AT-0028547"], [t("CICAM ID"), "00B2-0624-11AA"],
            ]},
            ca: { title: t("CA System Information"), rows: [
              [t("CA System"), "Irdeto"], [t("CA System ID"), "0x0624"], [t("EMM PID"), "0x0712"],
              [t("Smart Card"), t("Inserted")], [t("Card Serial"), "0044-2901-8833"],
            ]},
            sub: { title: t("Subscription Status"), rows: [
              [t("Package"), "A1 TV Plus"], [t("Valid until"), "2026-12-31"],
              [t("Entitlements"), t("32 channels")], [t("Last update"), "2026-04-06 03:00"],
            ]},
          },
        },
      };
      return CI_MENUS;
    }

    const CAM_LOG_FULL =
      "2026-04-05 06:00:07  [INFO ]  CI 1  Module detected — CI+ 1.4 (Sky Deutschland)\n" +
      "2026-04-05 06:00:07  [INFO ]  CI 2  Module detected — CI+ 1.3 (A1 TV)\n" +
      "2026-04-05 06:00:08  [INFO ]  CI 1  CA system initialized — Nagravision (0x1834)\n" +
      "2026-04-05 06:00:08  [INFO ]  CI 2  CA system initialized — Irdeto (0x0624)\n" +
      "2026-04-05 06:00:09  [INFO ]  CI 1  Smart card detected — serial 0029-8174-5502\n" +
      "2026-04-05 06:00:09  [INFO ]  CI 2  Smart card detected — serial 0044-2901-8833\n" +
      "2026-04-05 06:00:10  [INFO ]  CI 1  Descrambling started — 4 services\n" +
      "2026-04-05 06:00:10  [INFO ]  CI 2  Descrambling started — 3 services\n" +
      "2026-04-05 14:18:35  [INFO ]  CI 1  Service list updated — 4 services assigned\n" +
      "2026-04-06 08:44:11  [ERR  ]  CI 1  Communication error — module not responding\n" +
      "2026-04-06 08:44:12  [ERR  ]  CI 1  Descrambling stopped — 4 services affected\n" +
      "2026-04-06 08:45:01  [INFO ]  CI 1  Module reset initiated\n" +
      "2026-04-06 08:45:08  [INFO ]  CI 1  Module detected — CI+ 1.4 (Sky Deutschland)\n" +
      "2026-04-06 08:45:09  [INFO ]  CI 1  CA system initialized — Nagravision (0x1834)\n" +
      "2026-04-06 08:45:10  [INFO ]  CI 1  Descrambling resumed — 4 services restored\n" +
      "2026-04-07 08:42:17  [WARN ]  CI 2  Throughput degraded — 12.3 Mbit/s (expected 28.0)\n" +
      "2026-04-07 08:42:18  [WARN ]  CI 2  Service 'HISTORY Channel' bitrate reduced\n" +
      "2026-04-07 09:00:01  [INFO ]  CI 1  Descrambled packets: 41823 (2 errors)\n" +
      "2026-04-07 09:00:01  [INFO ]  CI 2  Descrambled packets: 28547 (0 errors)";

    function samplePids() {
      return {
        TV:    [{ pid: 256, type: t("Video") }, { pid: 257, type: t("Audio DE") },
                { pid: 258, type: t("Audio EN") }, { pid: 255, type: t("PCR") },
                { pid: 32,  type: t("ECM") }],
        Radio: [{ pid: 300, type: t("Audio") }, { pid: 301, type: t("PCR") },
                { pid: 33,  type: t("ECM") }],
        Data:  [{ pid: 400, type: t("Data") },  { pid: 34, type: t("ECM") }],
      };
    }

    let camData = null;
    let camSlotTab = 0;          // 0 = "All", 1..6 = single CI slot
    let ciMenuSlot = 1;
    let ciMenuPage = null;       // null = main menu, otherwise sub-key
    const expandedSvc = {};      // key "slot_tuner_sid" → expanded?

    function loadCamData() {
      const raw = localStorage.getItem(CAM_KEY);
      if (raw) {
        try { camData = JSON.parse(raw); return; } catch (_) { /* fall through to defaults */ }
      }
      camData = JSON.parse(JSON.stringify(MipConfig.CAM_DEFAULTS));
      saveCamData();
    }
    function saveCamData() {
      return window.safeLocalStorageSet(CAM_KEY, JSON.stringify(camData), "CAM data");
    }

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
      el.innerHTML = `<select class="select w-full sm:w-auto sm:min-w-[12rem]" onchange="camSlotFilter(+this.value)">${opts}</select>`;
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
          '<table class="table table-sm w-full max-w-xl mb-4"><tbody>' + kv + "</tbody></table>" +
          '<button type="button" class="btn" onclick="camCiMenuBack()">' +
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
        '<div class="flex flex-col gap-2 max-w-xl">' + items + "</div>";
    }

    function renderCamLog() {
      const area = $("cam-log-area");
      if (area) area.value = CAM_LOG_FULL;
      filterCamLog();
    }
    function filterCamLog() {
      const slotVal  = $("cam-log-slot")?.value  || "all";
      const levelVal = $("cam-log-level")?.value || "all";
      const filtered = CAM_LOG_FULL.split("\n").filter((line) => {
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
      const area = $("cam-log-area");
      if (area) area.value = "";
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

    function runRebootCountdown() {
      if (!window.showCountdown) {
        setTimeout(() => { window.location.href = "index.html"; }, 1000);
        return;
      }
      window.showCountdown({
        title: t("Rebooting") + "…",
        message: t("Reconnecting") + " " + t("after reboot") + "…",
        duration: 10,
        onComplete: () => { window.location.href = "index.html"; },
      });
    }

    const btn = $("btn-reboot-now");
    if (btn) btn.addEventListener("click", doReboot);
  }

  // === Logs area ======================================================================
  // Single article — static demo log embedded in the textarea, merged with
  // live entries from mip-log (localStorage) via window.getLiveLogs, filtered
  // by level; clear is local only, download grabs the merged buffer.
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
      const level = $("log-level")?.querySelector("[aria-pressed='true']")?.dataset.v || "all";
      const lines = fullLog.split("\n");
      const filtered = lines.filter((line) => {
        if (!line.trim()) return false;
        if (level === "all")  return true;
        if (level === "err")  return line.indexOf("[ERR  ]") !== -1;
        if (level === "warn") return line.indexOf("[WARN ]") !== -1 || line.indexOf("[ERR  ]") !== -1;
        if (level === "info") return line.indexOf("[INFO ]") !== -1;
        return true;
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
      const area = $("log-area");
      if (area) area.value = "";
      fullLog = "";
      staticLog = "";  // suppress the demo log too — user-intent is "clear the visible buffer"
    }

    function downloadLog() {
      buildFullLog();
      window.downloadBlob(fullLog, "mip-16-06-system.log", "text/plain");
    }

    function wireEvents() {
      // Toggle groups: one button pressed per group.
      for (const [id, apply] of [["log-mode", refreshLog], ["log-level", filterLog]]) {
        $(id)?.addEventListener("click", (e) => {
          const picked = e.target.closest("button");
          if (!picked) return;
          $(id).querySelectorAll("button").forEach((b) => {
            b.classList.toggle("btn-active", b === picked);
            b.setAttribute("aria-pressed", String(b === picked));
          });
          apply();
        });
      }
      const logClear = $("btn-log-clear");    if (logClear) logClear.addEventListener("click", clearLogLocal);
      const logDown  = $("btn-log-download"); if (logDown)  logDown.addEventListener("click", downloadLog);
      window.addEventListener("storage", (e) => {
        if (e.key === "mip-log") refreshLog();
      });
    }

    const logArea = $("log-area");
    if (logArea) staticLog = logArea.value;
    refreshLog();
    wireEvents();
  }

  // === Boot =====================================================================
  function init() {
    window.renderHeadendSelect({ container: $("he-host") });
    initDevice();
    initNetwork();
    initConfig();
    initM3u();
    if (MipConfig.ciSlots(HID) > 0) initCam();   // devices without CI slots have no CAM area
    initReboot();
    initLogs();

    // Area rail (?area=) — mounted last so its initial showSections() runs
    // after every area's own DOM is ready.
    if (window.renderMaintenanceAreaTabs) window.renderMaintenanceAreaTabs({});

    if (window.translatePage) window.translatePage(document.querySelector("main"));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
