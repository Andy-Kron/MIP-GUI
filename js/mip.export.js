/**
 * mip.export.js — everything the Maintenance page exports from the configuration:
 * M3U playlist, LCN and streams CSV (whole site) and the printable snapshot (one
 * headend). Loaded by maintenance.html only.
 *
 * All of them read their streams from window.outputStreams() (mip.shell.js), the one
 * rule for "output is on". The exports list what is on; LCN lists also name programs
 * whose output is off.
 */
(function () {
  "use strict";

  const t = window.t;
  const MipConfig = window.MipConfig;
  const esc = window.escapeHtml;
  const svcName = window.svcName, svcSid = window.svcSid;

  // === Shared data =================================================================

  const loadCfg = (h) => MipConfig.buildServicesFromScan(MipConfig.load(h));

  // All headends with their output type; `tstype` = "spts" / "mpts", or "all" when the
  // headends differ (used in file names).
  function loadSiteData() {
    const headends = MipConfig.headends().map((h) => {
      const cfg = loadCfg(h);
      return { h, cfg, tstype: cfg.output.tstype };
    });
    const tstype = headends.every((d) => d.tstype === headends[0].tstype) ? headends[0].tstype : "all";
    return { headends, tstype, multi: headends.length > 1 };
  }

  // Every program that has an output: `out` = where its destination is stored (the
  // service itself in SPTS, its modulator in MPTS), `on` = that output is on.
  function programs(cfg) {
    const streams = window.outputStreams(cfg);
    if (cfg.output.tstype === "spts") return streams.map(({ src, tuner, on }) => ({ s: src, tuner, out: src, on }));
    const list = [];
    for (let tuner = 1; tuner <= MipConfig.tunerCount(cfg.hid); tuner++) {
      (cfg.services[tuner] || []).forEach((s) => {
        const mod = s.select && streams.find((x) => x.src.id === s.mpts);
        if (mod) list.push({ s, tuner, out: mod.src, on: mod.on });
      });
    }
    return list;
  }

  const lcnOf = (p) => +p.s.lcn || 0;
  const withLcn = (list) => list.filter(lcnOf).sort((a, b) => lcnOf(a) - lcnOf(b));
  const protoOf = (o) => o.proto || "UDP";

  // === M3U =========================================================================

  // Playlist of all programs whose output is on, by LCN; programs without one come
  // last. Returns { text, tstype, count }.
  window.buildM3uContent = function () {
    const site = loadSiteData();
    const all = site.headends.flatMap(({ cfg }) => programs(cfg).filter((p) => p.on).map((p) => ({ ...p, cfg })));
    const entries = [...withLcn(all), ...all.filter((p) => !lcnOf(p))];

    const lines = ["#EXTM3U"];
    entries.forEach((p) => {
      const { s, out } = p;
      const ids = MipConfig.getTunerScanIds(p.tuner, p.cfg);
      const tsid = +s.tsId || +ids.tsId || 0, onid = +s.onId || +ids.onId || 0, svcid = +svcSid(s) || 0;
      lines.push(`#EXTINF:0,${lcnOf(p) ? lcnOf(p) + ". " : ""}${svcName(s)}`);
      lines.push(`${protoOf(out).toLowerCase()}://@${out.ip}:${out.port}` +
        (tsid && svcid ? `?stype=${+s.serviceType || 0}&onid=${onid}&tsid=${tsid}&svcid=${svcid}` : ""));
    });
    return { text: lines.join("\n"), tstype: site.tstype, count: entries.length };
  };

  // === CSV =========================================================================

  // Program names and aliases are free text: double the quotes, and keep a leading
  // = + - @ from being read as a formula by the spreadsheet.
  function csvText(v) {
    const s = String(v ?? "");
    return '"' + (/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""') + '"';
  }

  function saveCsv(rows, filename, what) {
    window.downloadBlob(rows.map((r) => r.join(";")).join("\n"), filename, "text/csv");
    window.showToast(t("Exported") + " " + filename, { variant: "success" });
    window.addLog("info", what + " exported as " + filename);
  }

  window.exportLcnCsv = function () {
    const site = loadSiteData();
    const entries = withLcn(site.headends.flatMap((d) => programs(d.cfg).map((p) => ({ ...p, h: d.h }))));
    if (!entries.length) {
      window.showToast(t("No LCN assignments found"), { variant: "info" });
      return;
    }
    const head = ["LCN", ...(site.multi ? [t("Device")] : []), t("Service"), t("Proto"), t("Destination IP"), t("Dest. Port"), t("S-Type"), t("SID"), t("TSID"), t("ONID")];
    const rows = entries.map(({ s, out, h }) => {
      const type = s.serviceType || 1;
      return [s.lcn, ...(site.multi ? [window.headendTag(h)] : []), csvText(svcName(s)), protoOf(out), out.ip || "", out.port || "",
        `${MipConfig.serviceTypeLabel(type)} (${type})`, svcSid(s) || "", s.tsId || 0, s.onId || 0];
    });
    saveCsv([head, ...rows], "mip-16-06-lcn.csv", "LCN");
  };

  // One row per stream that is on: a program (S1, S2 …) or a modulator with programs (M3).
  window.exportStreamsCsv = function () {
    const site = loadSiteData();
    const head = ["#", ...(site.multi ? [t("Device")] : []), t("Name"), t("Type"), t("Proto"), t("Destination IP"), t("Dest. Port"), t("SID"), t("TSID"), t("ONID")];
    let idx = 0;
    const rows = site.headends.flatMap(({ h, cfg, tstype }) => {
      const device = site.multi ? [window.headendTag(h)] : [];
      const streams = window.outputStreams(cfg).filter((x) => x.on);
      if (tstype === "spts") {
        return streams.map(({ src: s }) =>
          ["S" + ++idx, ...device, csvText(svcName(s)), "SPTS", protoOf(s), s.ip, s.port, svcSid(s) || "", s.tsId || 0, s.onId || 0]);
      }
      return streams.filter((x) => x.programs).map(({ src: m }) => {
        const ids = MipConfig.resolveMptsIds(cfg, m.id);
        return ["M" + m.id, ...device, csvText(m.alias), "MPTS", protoOf(m), m.ip, m.port, "", ids.tsId, ids.onId];
      });
    });
    saveCsv([head, ...rows], "mip-16-06-" + site.tstype + "-streams.csv", "Streams CSV");
  };

  // === Snapshot ====================================================================
  // Self-contained, always light document for printing: data → tables → page.

  const SNAPSHOT_CSS = `
:root{--ink:oklch(21% 0.006 285.885);--muted:oklch(21% 0.006 285.885 / 70%);--faint:oklch(21% 0.006 285.885 / 55%);--line:oklch(90% 0 0);--fill:oklch(95% 0 0);--brand:#009993;--ok:#2dce89;--bad:#e85d6f;--off:#565e68}
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:'IBM Plex Sans',system-ui,sans-serif;background:#fff;color:var(--ink);padding:40px;max-width:960px;margin:0 auto;font-size:14px;line-height:1.5}
.header{display:flex;align-items:center;justify-content:space-between;margin-bottom:32px;padding-bottom:16px;border-bottom:2px solid var(--brand)}
.header h1{font-size:1.25rem;font-weight:600;margin-bottom:4px}
.header h1 span{color:#656d76;font-weight:400}
.header p{color:var(--muted)}
.logo{height:28px}
.info{display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:12px;margin-bottom:32px}
.info-item{background:var(--fill);border:1px solid var(--line);border-radius:8px;padding:10px 14px}
.info-label{text-transform:uppercase;letter-spacing:.05em;color:var(--muted);margin-bottom:2px}
.info-val{font-size:.875rem;font-weight:500}
h2{font-size:1rem;font-weight:600;margin:28px 0 10px;padding-bottom:6px;border-bottom:1px solid var(--line)}
table{width:100%;border-collapse:collapse;font-size:14px;margin-bottom:8px}
th{padding:6px 10px;text-align:left;font-weight:500;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;border-bottom:2px solid var(--line);background:var(--fill)}
td{padding:5px 10px;border-bottom:1px solid var(--line)}
.tuner-table th,.tuner-table td{padding:4px 8px;white-space:nowrap}
.row-dim{opacity:.4}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}
.dot-ok{background:var(--ok)}.dot-bad{background:var(--bad)}.dot-off{background:var(--off)}
.empty-cell{text-align:center;color:var(--faint);padding:1rem}
.footer{margin-top:40px;padding-top:12px;border-top:1px solid var(--line);text-align:center;color:var(--muted)}
.print-btn{position:fixed;top:20px;right:20px;display:inline-flex;align-items:center;gap:8px;padding:8px 16px;background:var(--brand);color:#fff;border:none;border-radius:8px;font:inherit;font-weight:500;cursor:pointer;box-shadow:0 1px 3px rgb(0 0 0 / .15);transition:background .15s}
.print-btn:hover{background:color-mix(in oklab, var(--brand), black 10%)}
@media print{@page{margin:15mm}body{padding:20px;max-width:none}h2{break-after:avoid}table{break-inside:avoid}.print-btn{display:none!important}}`;

  const PRINT_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>';

  const withUnit = (v, unit) => (v ? v + " " + unit : "");

  // Each *Table() returns { heads, rows }; a row = { cells, dim?, dot? } with plain text cells.
  function tunerTable(cfg) {
    const tuners = [];
    for (let n = 1; n <= MipConfig.tunerCount(cfg.hid); n++) tuners.push({ n, tc: cfg.tuners[String(n)] });
    const isSat = (tc) => tc.inputSignal.startsWith("DVB-S");
    const unicable = tuners.some(({ tc }) => isSat(tc) && !["legacy", "diseqc"].includes(tc.lnbMode || "legacy"));
    return {
      heads: ["Tuner", "Frequency", "Pol", "Switch type", ...(unicable ? ["UB", "UB frequency"] : []), "Level", "MER", "BER", "Status"],
      rows: tuners.map(({ n, tc }) => {
        const on = tc.inputSignal !== "off";
        const sig = MipConfig.loadScan(cfg.hid, n)?.signal || {};
        const locked = window.isLocked(sig.status);
        return {
          dim: !on,
          dot: !on ? "off" : locked ? "ok" : "bad",
          cells: [
            "T" + n, withUnit(tc.freq, "MHz"), isSat(tc) ? tc.pol : "-",
            isSat(tc) ? t(MipConfig.lnbModeLabel(tc.lnbMode || "legacy")) : "-",
            ...(unicable ? [tc.jessUb, withUnit(tc.jessFreq, "MHz")] : []),
            withUnit(sig.level, "dBµV"), withUnit(sig.mer, "dB"), sig.berMant ? sig.berMant + "e-" + sig.berExp : "",
            t(!on ? "Disabled" : locked ? "Locked" : "Not locked"),
          ],
        };
      }),
    };
  }

  // Same content and order as the Overview list; outputs that are off are dimmed.
  function streamTable(cfg) {
    const mode = (out, on) => (on ? protoOf(out) : t("Off"));
    const rate = (br) => br.toFixed(1) + " Mbps";
    if (cfg.output.tstype === "spts") {
      const rows = window.outputStreams(cfg).filter(({ src }) => src.ip).sort(({ src: a }, { src: b }) =>
        (+a.lcn || Infinity) - (+b.lcn || Infinity) || window.ipToNum(a.ip) - window.ipToNum(b.ip) || a.port - b.port);
      return {
        heads: ["ID", "Output mode", "Dest. IP", "Dest. Port", "Name", "Bitrate", "SID", "TSID", "ONID"],
        rows: rows.map(({ src: s, on, br }, i) => ({
          dim: !on, cells: ["S" + (i + 1), mode(s, on), s.ip, s.port, svcName(s), rate(br), svcSid(s), s.tsId || 0, s.onId || 0],
        })),
      };
    }
    return {
      heads: ["ID", "Output mode", "Dest. IP", "Dest. Port", "TSID", "ONID", "Bitrate"],
      rows: window.outputStreams(cfg).map(({ src: m, on, br }) => {
        const ids = MipConfig.resolveMptsIds(cfg, m.id);
        return { dim: !on, cells: ["M" + m.id, mode(m, on), m.ip, m.port, ids.tsId, ids.onId, rate(br)] };
      }),
    };
  }

  function lcnTable(cfg) {
    return {
      heads: ["LCN", "Service", "Proto", "Dest. IP", "Dest. Port", "SID"],
      rows: withLcn(programs(cfg)).map(({ s, out }) => ({ cells: [s.lcn, svcName(s), protoOf(out), out.ip, out.port || "", svcSid(s)] })),
    };
  }

  function tableHtml({ heads, rows }, cls = "") {
    const body = rows.map(({ cells, dim, dot }) =>
      `<tr${dim ? ' class="row-dim"' : ""}>` +
      cells.map((c, i) => `<td>${dot && !i ? `<span class="dot dot-${dot}"></span>` : ""}${esc(c)}</td>`).join("") + "</tr>").join("");
    return `<table class="${cls}"><thead><tr>${heads.map((k) => `<th>${esc(t(k))}</th>`).join("")}</tr></thead><tbody>${
      body || `<tr><td colspan="${heads.length}" class="empty-cell">${esc(t("No output streams"))}</td></tr>`}</tbody></table>`;
  }

  // Printable page for headend `h`; `dev` = its identity strings { firmware, serial, boardTemp }.
  window.buildSnapshotHtml = function (h, dev) {
    const cfg = loadCfg(h);
    const model = MipConfig.model(h);
    const customName = cfg.device.name && cfg.device.name !== model ? cfg.device.name : "";
    const deviceName = (window.hasMultipleHeadends() ? window.headendTag(h) + " " : "") + (customName || model);
    const pad = (n) => String(n).padStart(2, "0");
    const now = new Date();
    const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const totalBitrate = window.outputStreams(cfg).reduce((sum, x) => sum + x.br, 0);
    const info = [
      ["Device", deviceName],
      ["Firmware", dev.firmware],
      ["Serial number", dev.serial],
      ["IP (Control)", cfg.network.eth1.ip],
      ["Board temperature", dev.boardTemp],
      ["Fan mode", t({ high: "High", maximum: "Maximum" }[cfg.device.cooling] || "Standard")],
      ["SMARTPortal", t(cfg.network.smartportal.support ? "Yes" : "No")],
      ["Total bitrate", totalBitrate.toFixed(1) + " Mbps"],
    ];
    const lcn = lcnTable(cfg);

    return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${esc(deviceName)} — ${esc(t("Snapshot"))} ${date}</title>
<style>${SNAPSHOT_CSS}</style></head><body>
<button class="print-btn" type="button" onclick="window.print()">${PRINT_ICON}${esc(t("Print"))}</button>
<div class="header">
<div><h1>${esc(model)}${customName ? ` <span>·</span> ${esc(customName)}` : ""}</h1><p>${esc(t("Snapshot"))} — ${date} ${pad(now.getHours())}:${pad(now.getMinutes())}</p></div>
<img class="logo" src="logos/axing-logo-i-black.svg" alt="AXING">
</div>
<div class="info">${info.map(([k, v]) => `<div class="info-item"><div class="info-label">${esc(t(k))}</div><div class="info-val">${esc(v)}</div></div>`).join("")}</div>
<h2>${esc(t("Tuner inputs"))}</h2>${tableHtml(tunerTable(cfg), "tuner-table")}
<h2>${esc(t("Output streams"))} (${cfg.output.tstype.toUpperCase()})</h2>${tableHtml(streamTable(cfg))}
${lcn.rows.length ? `<h2>${esc(t("LCN Channel List"))}</h2>${tableHtml(lcn)}` : ""}
<div class="footer">AXING ${esc(model)} · IPTV Streamer · ${esc(t("Firmware"))} ${esc(dev.firmware)}</div>
</body></html>`;
  };
})();
