/**
 * mip.shell.js — Layout shell for MIP v5.
 *
 * Injects header, sidebar, drawer-right and footer into every page so per-page
 * HTML stays focused on actual content. Also exposes shell-level helpers used
 * by per-page modules: openDrawer/closeDrawer, renderTabs, setupFocusTrap, setLang.
 *
 * Load order in HTML: mip.init.js + theme-init.js (sync) → mip.shell.js (defer)
 * → theme-switcher.js (defer, kit) → axing.js (defer). mip.shell.js MUST run first
 * so the later scripts' querySelectors (#sidebar-toggle, [data-set-theme], …) find the injected markup. axing.js then owns sidebar
 * push, toast/confirm/countdown. mip.shell.js owns
 * what's MIP-specific: drawer-right API with context-aware toggle,
 * sub-section tabs, language switching, logout timer.
 */
(function () {
  "use strict";

  // === Navigation model ============================================================
  // Three groups: Monitoring (current state),
  // Configuration (per-tuner/service/output editing) and System (device-level
  // ops). Icons are mapped to the actual axing-icons.css set — CLAUDE.md §4.2
  // uses placeholder names (ico-dashboard, ico-input, ico-system) that don't
  // exist in the icon font, so we substitute close-semantic equivalents.
  // Device features shown on Maintenance › Licenses: software licenses and
  // hardware-bound features alike (MIP 16-06 has CI slots, so CAM is
  // permanent). active → "Permanent", otherwise "Not activated". Areas tied to
  // a feature (NAV `feature`) only appear while it is active. Demo values until
  // the real API in Phase 6; Simulcrypt (= CAS) is active so the CAS area stays
  // reviewable.
  const FEATURES = [
    { id: "portal",     label: "SMARTPortal",   active: true  },
    { id: "pid-filter", label: "PID filtering", active: true  },
    // CI slots are a model trait: only a device with slots has CAM.
    { id: "cam",        label: "CAM",           get active() { return MipConfig.ciSlots(MipConfig.current()) > 0; } },
    { id: "simulcrypt", label: "Simulcrypt",    active: true  },
  ];
  const featureActive = (id) => FEATURES.some((f) => f.id === id && f.active);
  window.MIP_FEATURES = FEATURES;   // read by the Licenses card (mip.maintenance.js)

  const NAV = [
    {
      // No header — Overview sits at the same indent as group headings.
      noHeader: true,
      items: [
        { id: "overview", label: "Overview", icon: "ico-table-of-contents", href: "index.html" },
      ],
    },
    {
      group: "Configuration",
      items: [
        { id: "input",    label: "Input",      icon: "ico-square-arrow-right-enter", href: "inputrf.html" },
        { id: "services", label: "Processing", icon: "ico-mux",                      href: "tsprocessing.html" },
        { id: "streams",  label: "Output",     icon: "ico-square-arrow-right-exit",  href: "outputip.html" },
      ],
    },
    {
      group: "Maintenance",
      items: [
        // Every area lives on the single maintenance.html, switched in-page
        // via ?area= (renderMaintenanceAreaTabs below). This list is the
        // single source for the area list and order (MAINT_AREAS derives from
        // it). Device, Network, Output signal and Data stack their cards;
        // the rest are single tasks. `feature` hides the entry unless that
        // FEATURES entry is active.
        { id: "device",   label: "Device",          icon: "ico-server",          href: "maintenance.html?area=device" },
        { id: "network",  label: "Network",         icon: "ico-network",         href: "maintenance.html?area=network" },
        { id: "output",   label: "Output signal",   icon: "ico-sliders",         href: "maintenance.html?area=output" },
        { id: "data",     label: "Data",            icon: "ico-database",        href: "maintenance.html?area=data" },
        { id: "cam",      label: "CAM",             icon: "ico-lock-open",       href: "maintenance.html?area=cam", feature: "cam" },
        { id: "cas",      label: "CAS",             icon: "ico-lock-filled",     href: "maintenance.html?area=cas", feature: "simulcrypt" },
        { id: "portal",   label: "SMARTPortal",     icon: "ico-cloud",           href: "maintenance.html?area=portal" },
        { id: "config",   label: "Configuration file", icon: "ico-files",        href: "maintenance.html?area=config" },
        { id: "licenses", label: "Licenses",        icon: "ico-key",             href: "maintenance.html?area=licenses" },
        { id: "logs",     label: "Logs",            icon: "ico-logs",            href: "maintenance.html?area=logs" },
      ],
    },
  ];

  // NAV without the feature-bound items (CAM, CAS) whose feature is inactive,
  // for the sidebar, header, PAGE_TITLES and the maintenance rail alike.
  const VISIBLE_NAV = NAV.map((g) => ({
    ...g,
    items: g.items.filter((it) => !it.feature || featureActive(it.feature)),
  }));

  // Page-name lookup driven by NAV plus pages that have a shell but no nav
  // entry (none yet — help.html stays standalone per CLAUDE.md §7.8).
  const PAGE_TITLES = VISIBLE_NAV.flatMap((g) => g.items).reduce((acc, item) => {
    acc[item.href] = item.label;
    return acc;
  }, {});

  // A short, operational "where do I click, what happens" blurb per page
  // (max 3 sentences), injected under the h1 (injectPageH1 below) — the
  // actual interaction, not just a feature list, so a user without a manual
  // knows what to do. Content, not navigation — kept as its own lookup
  // rather than a field on NAV items so it doesn't clutter the nav model.
  // Entries are a plain string, or — where the UI genuinely differs by mode
  // (TS Processing, Output) — { desc, descSpts } mirroring CONFIG_TABS'
  // own mode-swap above; injectPageH1 resolves it the same way.
  const PAGE_DESCRIPTIONS = {
    "inputrf.html": "Select a tuner to configure its settings and scan its programs.",
    "tsprocessing.html": {
      desc: "Select programs by clicking them and assign them to an MPTS to include them in its output. Reorder channel numbers in LCN.",
      descSpts: "Select the programs you want to output; their destination IP and port are set on the Output page. Reorder channel numbers in LCN by dragging rows or typing them directly.",
    },
    "outputip.html": {
      desc: "Select a modulator to edit its settings. Program assignment happens on the Processing page.",
      descSpts: "Edit each program's destination and output mode. Program selection happens on the Processing page.",
    },
    // Maintenance's areas all live on
    // maintenance.html — their title/description come from MAINT_AREAS
    // instead (see renderMaintenanceAreaTabs), not from this page-keyed map.
  };

  // Maintenance areas, switched in-page on maintenance.html via ?area=: the
  // visible Maintenance NAV items, flat (no group titles). No per-area
  // description here — each area's <article>s carry their own
  // title/description directly (maintenance.html).
  const MAINT_AREAS = VISIBLE_NAV.find((g) => g.group === "Maintenance").items;

  // Pathname → "index.html" fallback so the root "/" resolves to the overview.
  function currentPage() {
    const last = window.location.pathname.split("/").pop();
    return last && last.length ? last : "index.html";
  }

  // NAV item for the current URL. Maintenance items share maintenance.html and
  // are told apart by ?area=; everything else matches on the page alone.
  function findActiveNavItem() {
    const page = currentPage();
    const area = new URLSearchParams(window.location.search).get("area");
    return VISIBLE_NAV.flatMap((g) => g.items).find((item) => {
      const [path, query] = item.href.split("?");
      return path === page && (!query || new URLSearchParams(query).get("area") === area);
    }) || null;
  }

  // Re-apply the sidebar aria-current marker to the single item matching the
  // current URL (path + ?sec). The sidebar is rendered once at load; an in-page
  // tab switch (renderConfigTabs pushState, no reload) changes ?sec without
  // re-rendering it, so without this the highlight would go stale — e.g. staying
  // on TS Processing after switching to the SI/PSI tab (both on tsprocessing.html).
  function refreshSidebarActive() {
    const sidebar = document.getElementById("sidebar");
    if (!sidebar) return;
    const active = findActiveNavItem();
    const activeHref = active ? active.href : null;
    sidebar.querySelectorAll("a[href]").forEach((a) => {
      if (a.getAttribute("href") === activeHref) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  }

  // === Language + i18n ============================================================
  // Translation map for the active language. Loaded synchronously below so
  // inject*() can emit English literal text and let translatePage() swap it.
  // Sync XHR is deprecated but still works on the main thread, and avoids a
  // post-render translation flash; the alternative (async fetch + translate on
  // resolution) means users in non-EN locales see English for ~1 frame on
  // every page load.
  const LANG_KEY = "mip-lang";
  let _LANG = {};
  function currentLang() {
    const v = localStorage.getItem(LANG_KEY);
    return v === "de" || v === "en" ? v : "en";
  }
  function helpHref() {
    return currentLang() === "de" ? "help-de.html" : "help.html";
  }
  // The language file takes over this script's ?v=, so a release that bumps it also fetches fresh texts.
  const assetVersion = document.currentScript ? new URL(document.currentScript.src).search : "";
  (function loadLang() {
    const lang = currentLang();
    if (lang === "en") return;
    try {
      const xhr = new XMLHttpRequest();
      xhr.open("GET", "lang/" + lang + ".json" + assetVersion, false);
      xhr.send();
      if (xhr.status === 200) _LANG = JSON.parse(xhr.responseText);
    } catch (e) { /* missing file or file:// — render English as fallback */ }
  })();

  window.t = function (key) { return _LANG[key] || key; };

  // Walks the supported i18n attributes and substitutes. [data-i18n] uses
  // textContent (XSS-safe default) — the vast majority of keys are plain text.
  // [data-i18n-html] is the explicit opt-in for the handful of keys whose
  // translation carries inline markup (<a>/<strong>/<br>). Inputs/options/
  // aria-label/title/placeholder get the appropriate property.
  window.translatePage = function (root) {
    const scope = root || document;
    scope.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      const translated = window.t(key);
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
        if (el.placeholder) el.placeholder = translated;
      } else {
        el.textContent = translated;
      }
    });
    scope.querySelectorAll("[data-i18n-html]").forEach((el) => {
      el.innerHTML = window.t(el.getAttribute("data-i18n-html"));
    });
    scope.querySelectorAll("[data-i18n-title]").forEach((el) => {
      el.title = window.t(el.getAttribute("data-i18n-title"));
    });
    scope.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      el.placeholder = window.t(el.getAttribute("data-i18n-placeholder"));
    });
    scope.querySelectorAll("[data-i18n-aria-label]").forEach((el) => {
      el.setAttribute("aria-label", window.t(el.getAttribute("data-i18n-aria-label")));
    });
  };

  window.setLang = function (lang) {
    if (lang !== "en" && lang !== "de") return;
    if (currentLang() === lang) return;
    localStorage.setItem(LANG_KEY, lang);
    window.location.reload();
  };

  // === Nav sync ===================================================================
  // Keeps the sidebar highlight in sync with the active ?sec / ?area on in-page
  // tab switches (pushState doesn't fire popstate, so nothing else would refresh it).
  window.syncNav = function () {
    refreshSidebarActive();
  };

  // === Header =====================================================================
  // Markup mirrors CLAUDE.md §4.1: sidebar toggle, AXING logo, breadcrumb,
  // user badge with logout timer, and gear-dropdown (Help/Language/Theme).
  // Icon mapping note: settings glyph is ico-gear (no ico-settings exists);
  // language glyph is ico-globe (no ico-language exists).
  // Main navigation, mirroring the sidebar NAV groups: Overview · Configuration ·
  // Maintenance, each a single link to the group's first page. It sits in the
  // header: second row below lg (a select below sm, join buttons from sm), top row from lg.
  function renderMainNav() {
    const activePage = currentPage();
    const baseBtn = "btn join-item flex-1 min-w-0 md:flex-none md:w-44 btn-primary";
    // Inactive: outline on a base-100 fill like the config phases; hover keeps daisyUI's primary fill.
    const outline = " btn-outline [&:not(:hover,:active,:focus-visible)]:bg-base-100";
    const buttons = [];
    const options = [];
    VISIBLE_NAV.filter((g) => g.items?.length).forEach((g) => {
      if (g.noHeader) {
        g.items.forEach((it) => {
          const isActive = it.href.split("?")[0] === activePage;
          const cls = `${baseBtn}${isActive ? "" : outline}`;
          buttons.push(`<a href="${it.href}" class="${cls}" data-i18n="${it.label}">${it.label}</a>`);
          options.push(`<option value="${it.href}"${isActive ? " selected" : ""} data-i18n="${it.label}">${it.label}</option>`);
        });
        return;
      }
      const groupActive = g.items.some((it) => it.href.split("?")[0] === activePage);
      const variant = groupActive ? "" : outline;
      buttons.push(`<a href="${g.items[0].href}" class="${baseBtn}${variant}" data-i18n="${g.group}">${g.group}</a>`);
      options.push(`<option value="${g.items[0].href}"${groupActive ? " selected" : ""} data-i18n="${g.group}">${g.group}</option>`);
    });
    return `<nav class="order-last basis-full md:flex md:justify-center lg:order-none lg:basis-auto lg:block" data-i18n-aria-label="Navigation" aria-label="Navigation"><select class="select select-primary bg-primary text-primary-content [&::picker(select)]:bg-base-100 [&::picker(select)]:text-base-content w-full sm:hidden" data-i18n-aria-label="Navigation" aria-label="Navigation" onchange="location.href=this.value">${options.join("")}</select><div class="join hidden sm:flex w-full md:w-auto">${buttons.join("")}</div></nav>`;
  }

  // The header's right-cluster popovers (user menu, settings menu) position
  // themselves via CSS anchor positioning: anchor-name on each trigger
  // button, position-anchor on its popover (markup below), consumed by
  // DaisyUI's own .dropdown position-area rule — no JS needed. A JS
  // fixed-coordinate fallback used to live here for Firefox/Safari, which
  // lacked anchor-positioning support at the time; both shipped it since
  // (Firefox 147, Safari 26), so the native behaviour now applies everywhere
  // and tracks the trigger on scroll for free.

  // Sidebar nav content, daisyUI "menu with title" (flat <li class="menu-title">
  // between the links). Overview on top, then Configuration and Maintenance
  // (its areas flat, the same list as the in-page rail), neither collapsible.
  // Links under a title get a slight ps-6 indent. The active link carries
  // aria-current="page" (native styling).
  function renderSidebarNav() {
    // Sec/area-aware matcher (path + ?sec / ?area) so that among items sharing
    // a page only the one matching the current URL is marked.
    const activeMatch = findActiveNavItem();
    const link = (it, sub) => {
      const current = activeMatch === it ? ' aria-current="page"' : "";
      const cls = sub ? ' class="ps-6"' : "";
      return `<li><a href="${it.href}"${cls}${current}><span data-i18n="${it.label}">${it.label}</span></a></li>`;
    };
    const title = (name, cls) => `<li class="menu-title${cls || ""}" data-i18n="${name}">${name}</li>`;
    return VISIBLE_NAV.filter((g) => g.items?.length).map((g) => {
      if (g.noHeader) return g.items.map((it) => link(it)).join("");
      return title(g.group, " uppercase") + g.items.map((it) => link(it, true)).join("");
    }).join("");
  }

  function injectHeader() {
    const header = document.querySelector("body > header");
    if (!header) return;
    const lang = currentLang();

    header.innerHTML = `
      <!-- Inner wrapper caps the header content at 80rem and centres it
           horizontally on viewports > 80rem. The outer <header> keeps its
           edge-to-edge tinted surface + bottom border (CLAUDE.md §4.1) so
           the divider line reaches both viewport edges. -->
      <div class="w-full max-w-screen-xl mx-auto self-stretch flex flex-wrap lg:flex-nowrap items-center content-center gap-x-3 gap-y-4 py-3 lg:py-0 px-4">
      <!-- Burger always visible. Re-keeps the id "sidebar-toggle" so
           axing.js' sidebar-toggle wiring (overlay drawer + backdrop)
           re-engages — the original sidebar behaviour now serves as the
           mobile drawer, still reachable from wide viewports too. -->
      <label id="sidebar-toggle"
             class="btn btn-ghost btn-square"
             aria-expanded="false"
             data-i18n-aria-label="Navigation" aria-label="Navigation">
        <input type="checkbox" data-sidebar-toggle-checkbox class="sr-only">
        <!-- Hamburger stays put in both states, never highlighted as active;
             open state only reaches aria-expanded (axing.js setSidebarState). -->
        <span class="ico ico-muted ico-hamburger ico-20"></span>
      </label>

      <!-- "a" mark below sm, wordmark from sm; the theme shows the matching wordmark (kit classes) -->
      <a href="index.html" class="inline-flex items-center rounded-field" title="Overview" data-i18n-title="Overview">
        <img src="./logos/axing-logo-a.png" alt="AXING" class="h-4 w-auto sm:hidden">
        <span class="hidden sm:contents">
          <img src="./logos/axing-logo-i-black.svg" alt="AXING" width="276" height="68" class="axing-logo-on-light h-8 w-auto">
          <img src="./logos/axing-logo-i-white.svg" alt="AXING" width="276" height="68" class="axing-logo-on-dark h-8 w-auto">
        </span>
      </a>

      <div class="hidden lg:block flex-1"></div>
      ${renderMainNav()}

      <div class="flex-1"></div>

      <!-- Right cluster: status pip + user menu + settings. Tighter gap-1
           (4 px) between these three because they read as one icon group;
           the rest of the header keeps gap-3 (12 px). -->
      <div class="flex items-center gap-1">
      <a href="maintenance.html?area=logs"
         class="btn btn-ghost btn-sm btn-circle"
         data-i18n-aria-label="Device status" aria-label="Device status"
         data-i18n-title="Device status" title="Device status">
        <span class="pip pip-pulse" data-sys-header-pip></span>
      </a>

      <button type="button"
              class="btn btn-ghost gap-2 text-sm text-base-content/80 font-normal"
              popovertarget="user-menu-popover"
              style="anchor-name:--user-menu-anchor"
              data-i18n-aria-label="User menu" aria-label="User menu">
        <span class="ico ico-muted ico-user ico-16"></span>
        <span class="countdown font-mono" data-logout-timer>
          <span data-logout-mins style="--digits:2; --value:10;"></span>
          :
          <span data-logout-secs style="--digits:2; --value:0;"></span>
        </span>
        <span class="text-error hidden" data-logout-expired data-i18n="Logged out">Logged out</span>
        <span class="ico ico-muted ico-chevron-down ico-16"></span>
      </button>
      <!-- Popover container uses DaisyUI .menu class: it provides
           display:flex + flex-direction:column + padding from DaisyUI's
           components sublayer, which sits in the right cascade context
           so the close-state rule (display:none when not :popover-open)
           still wins via specificity. Adding Tailwind display utilities
           (flex/block) directly onto the popover element would beat the
           close-state rule and leave the popover clickable while hidden
           — see CLAUDE.md §8 S19. -->
      <div popover id="user-menu-popover"
           style="position-anchor:--user-menu-anchor"
           class="dropdown dropdown-end menu menu-sm shadow bg-base-100 rounded-box w-48 space-y-2">
        <div class="flex items-center gap-2 px-2 pt-1 text-base-content/70">
          <span class="flex-1" data-i18n="Active users">Active users</span>
          <span class="font-mono">2</span>
        </div>
        <button type="button" class="btn btn-sm btn-primary w-full" data-action-logout>
          <span class="ico ico-output ico-16"></span>
          <span data-i18n="Logout">Logout</span>
        </button>
      </div>

      <button type="button"
              class="btn btn-ghost btn-square"
              popovertarget="settings-menu-popover"
              style="anchor-name:--settings-menu-anchor"
              data-i18n-aria-label="Settings" aria-label="Settings">
        <span class="ico ico-muted ico-dots ico-20"></span>
      </button>
      <ul popover id="settings-menu-popover"
          style="position-anchor:--settings-menu-anchor"
          class="dropdown dropdown-end menu menu-sm p-2 shadow bg-base-100 rounded-box w-56">
        <li><button type="button" data-action-headends><span class="ico ico-muted ico-server ico-16"></span><span data-i18n="Manage devices">Manage devices</span></button></li>
        <li><a href="${helpHref()}" target="_blank" rel="noopener"><span class="ico ico-muted ico-help ico-16"></span><span data-i18n="Help">Help</span></a></li>
        <li>
          <h2 class="menu-title text-sm flex items-center gap-2">
            <span class="ico ico-muted ico-globe ico-16"></span><span data-i18n="Language">Language</span>
          </h2>
          <ul>
            <li><a data-set-lang="en">
              <span class="flex-1">English</span>
              <span class="ico ico-muted ico-check ico-16 ${lang === "en" ? "" : "invisible"}"></span>
            </a></li>
            <li><a data-set-lang="de">
              <span class="flex-1">Deutsch</span>
              <span class="ico ico-muted ico-check ico-16 ${lang === "de" ? "" : "invisible"}"></span>
            </a></li>
          </ul>
        </li>
        <li>
          <h2 class="menu-title text-sm flex items-center gap-2">
            <span class="ico ico-muted ico-contrast-filled ico-16" data-theme-icon aria-hidden="true"></span><span data-i18n="Theme">Theme</span>
          </h2>
          <ul>
            <li><button type="button" class="group" data-set-theme="light" aria-pressed="false">
              <span class="ico ico-muted ico-sun-filled ico-16" aria-hidden="true"></span>
              <span class="flex-1" data-i18n="Light">Light</span>
              <span class="ico ico-muted ico-check ico-16 invisible group-aria-pressed:visible" aria-hidden="true"></span>
            </button></li>
            <li><button type="button" class="group" data-set-theme="system" aria-pressed="false">
              <span class="ico ico-muted ico-contrast-filled ico-16" aria-hidden="true"></span>
              <span class="flex-1" data-i18n="System">System</span>
              <span class="ico ico-muted ico-check ico-16 invisible group-aria-pressed:visible" aria-hidden="true"></span>
            </button></li>
            <li><button type="button" class="group" data-set-theme="dark" aria-pressed="false">
              <span class="ico ico-muted ico-moon-filled ico-16" aria-hidden="true"></span>
              <span class="flex-1" data-i18n="Dark">Dark</span>
              <span class="ico ico-muted ico-check ico-16 invisible group-aria-pressed:visible" aria-hidden="true"></span>
            </button></li>
          </ul>
        </li>
      </ul>
      </div>
      </div>
    `;
  }

  // === Sidebar ====================================================================
  // Markup mirrors CLAUDE.md §4.2 with NAV-driven group rendering. Active link
  // is auto-derived from pathname; see findActiveNavItem().
  function injectSidebar() {
    // Overlay drawer at every viewport width, opened via the always-visible
    // header hamburger (axing.js owns open/collapsed + backdrop). Content
    // comes from renderSidebarNav. Auto-close on link click so a tap navigates
    // and dismisses in one motion (the Maintenance <summary> is no link, so
    // folding it keeps the drawer open).
    const sidebar = document.getElementById("sidebar");
    if (!sidebar) return;
    // Sticky inner block; closing goes through the active header hamburger
    // (axing.js' setSidebarState owns state sync + persistence).
    sidebar.innerHTML = `
      <div class="sticky top-0 flex flex-col gap-1 min-w-48">
        <ul class="menu p-2 pt-4 gap-1">${renderSidebarNav()}</ul>
      </div>`;
    // Tapping a sub-item closes the drawer after the link triggers
    // navigation (browser still follows the href; we just collapse the UI
    // state so the next page lands without an open overlay).
    const backdrop = document.getElementById("sidebar-backdrop");
    sidebar.addEventListener("click", (e) => {
      if (e.target.closest("a")) {
        // Overlay only — under the push layout (>= 110rem + .shell-row) the
        // aside is persistent, so a nav click must not collapse it.
        if (sidebar.closest(".shell-row") &&
            window.matchMedia("(min-width: 109.5rem)").matches) return;
        sidebar.dataset.state = "collapsed";
        if (backdrop) backdrop.dataset.state = "collapsed";
      }
    });
  }

  // === Drawer-right ===============================================================
  // Empty title/body shell; openDrawer() populates it on demand.
  // data-state stays collapsed at boot — the existing skeleton attribute is the
  // source of truth.
  function injectDrawer() {
    const drawer = document.getElementById("drawer-right");
    if (!drawer) return;
    drawer.innerHTML = `
      <div class="p-4 flex items-center gap-2 border-b border-divider">
        <h3 data-drawer-title class="flex-1 min-w-0 truncate"></h3>
        <button id="drawer-right-close" class="btn btn-ghost btn-sm btn-square shrink-0" data-i18n-aria-label="Close" aria-label="Close">
          <span class="ico ico-close ico-16"></span>
        </button>
      </div>
      <div class="p-4 pt-0 flex flex-col gap-3" data-drawer-body></div>
    `;
  }

  // === Helper hosts ===============================================================
  // Toast host, confirm-dialog and countdown-overlay markup — all three are
  // queried lazily by axing.js' showToast/confirmDialog/showCountdown, but
  // they must exist somewhere in the DOM before those helpers are called.
  // Injected once into <body> at boot so per-page modules don't need to
  // duplicate the markup. Mirrors AXING-Template index.html lines 5230–5259.
  function injectHelperHosts() {
    if (document.getElementById("toast-host")) return;
    const host = document.createElement("div");
    host.innerHTML = `
      <div id="toast-host" class="toast toast-top toast-end pointer-events-none" aria-live="polite" aria-atomic="true"></div>

      <dialog id="confirm-dialog" class="modal">
        <div class="modal-box">
          <h3 id="confirm-title"></h3>
          <p id="confirm-message" class="py-4 text-sm whitespace-pre-line"></p>
          <div class="modal-action">
            <button id="confirm-cancel" class="btn btn-sm btn-ghost"></button>
            <button id="confirm-ok" class="btn btn-sm"></button>
          </div>
        </div>
      </dialog>

      <div id="countdown-overlay" hidden class="countdown-overlay"
           role="alertdialog" aria-modal="true" aria-labelledby="countdown-title">
        <div class="countdown-content">
          <span class="ico ico-refresh ico-48 countdown-spinner"></span>
          <h2 id="countdown-title"></h2>
          <p id="countdown-message" class="text-sm text-base-content/80"></p>
          <div class="countdown-progress-track">
            <div id="countdown-progress-fill" class="countdown-progress-fill"></div>
          </div>
          <p class="countdown-timer">
            <span id="countdown-timer">--</span><span class="text-base-content/70" data-i18n=" s remaining"> s remaining</span>
          </p>
        </div>
      </div>
    `;
    // Append children to body individually so the wrapper <div> doesn't leak.
    while (host.firstElementChild) document.body.appendChild(host.firstElementChild);
  }

  // === Footer =====================================================================
  // Minimal device + firmware identity. Real firmware version wiring lands
  // with API integration (Phase 6); v3.0.4 is the static fallback.
  function injectFooter() {
    const footer = document.querySelector("body > footer");
    if (!footer) return;
    // Outer footer is edge-to-edge (h-16, base-300 + border-top span the whole
    // viewport, set in the page skeleton). The inner wrapper carries the
    // max-w-screen-xl cap and the page padding so content aligns with main/header.
    // [data-device-info] is rebuilt by applyConfigToShell with the actual
    // device name; the skeleton text is just a visible fallback if MipConfig
    // isn't loaded for some reason.
    footer.innerHTML = `
      <div class="w-full max-w-screen-xl mx-auto flex items-center justify-between gap-3 px-4">
        <span data-device-info>MIP 16-06 <span class="opacity-60">·</span> <span data-firmware></span></span>
        <a href="https://axing.com/" target="_blank" rel="noopener"
           class="hover:text-primary inline-flex items-center gap-1">
          <span aria-hidden="true">©</span>
          <span>AXING AG</span>
        </a>
      </div>`;
  }

  // === Misc helpers ================================================================
  // Exposed on window — per-page modules use these by name.

  // Service name/SID accessors that honour user overrides set in the
  // Processing-page detail drawer (CLAUDE.md §6.3).
  window.svcName = function (s) { return (s && s.nameOv) || (s && s.name) || ""; };
  window.svcSid  = function (s) { return (s && s.sidOv)  || (s && s.id)   || ""; };

  // getElementById shortcut used by the page modules.
  window.$ = function (id) { return document.getElementById(id); };

  // Convert dotted-quad IP to uint32 for stable sort comparisons.
  window.ipToNum = function (ip) {
    const p = (ip || "").split(".");
    if (p.length !== 4) return 0;
    return ((+p[0]) << 24 | (+p[1]) << 16 | (+p[2]) << 8 | (+p[3])) >>> 0;
  };

  // Destination-IP / port validation + duplicate detection. Shared by the Output
  // page (MPTS streams) and the Processing page (SPTS output fields) so both
  // agree on what counts as a valid stream destination. The headend streams to
  // either unicast or multicast targets, so any routable IPv4 destination is
  // accepted — not just the 224–239 multicast range.
  window.isValidDestIp = function (v) {
    if (typeof v !== "string") return false;
    const s = v.trim();
    if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(s)) return false;
    const o = s.split(".").map((x) => parseInt(x, 10));
    if (o.some((x) => x < 0 || x > 255)) return false;
    // First octet 0 ("this network"), 127 (loopback) and 240+ (reserved/experimental,
    // incl. 255.255.255.255 limited broadcast) are never valid stream destinations.
    if (o[0] === 0 || o[0] === 127 || o[0] >= 240) return false;
    // 224.0.0.0/24 is reserved for link-local multicast control protocols.
    if (o[0] === 224 && o[1] === 0 && o[2] === 0) return false;
    return true;
  };
  window.isValidPort = function (v) {
    const n = +v;
    return isFinite(n) && Math.floor(n) === n && n >= 1234 && n <= 65535;
  };
  // Address of a device (not multicast).
  window.isHostIp = function (v) {
    const p = String(v).split(".");
    return p.length === 4 && p.every((x) => /^\d{1,3}$/.test(x) && +x <= 255) && +p[0] > 0 && +p[0] < 224;
  };
  // A whole number within the field's min/max. Not el.validity: that calls every disabled field valid.
  window.numberInRange = function (el) {
    const v = el.value.trim(), n = +v;
    return v !== "" && Number.isInteger(n) && (el.min === "" || n >= +el.min) && (el.max === "" || n <= +el.max);
  };
  // Gate for an Apply: marks invalid fields, says so and focuses the first one (opening its
  // collapsed section). Locked and hidden fields don't count, those in a collapsed section do.
  window.checkFields = function (fields, isValid = window.numberInRange) {
    const bad = [...fields].filter((el) => {
      const wrong = !el.matches(":disabled, [readonly]") && !el.closest("[hidden], .hidden") && !isValid(el);
      const box = el.closest("label.input") || el;
      box.classList.toggle("input-error", wrong);
      if (wrong) el.addEventListener("input", () => box.classList.remove("input-error"), { once: true });
      return wrong;
    });
    if (!bad.length) return true;
    const section = bad[0].closest(".collapse")?.querySelector(":scope > input[type=checkbox]");
    const opens = section && !section.checked;
    if (opens) section.checked = true;
    setTimeout(() => bad[0].focus(), opens ? 250 : 0);   // not focusable until the section has opened
    window.showToast(window.t("Fix invalid values before applying"), { variant: "warning" });
    return false;
  };
  // "Unsaved changes" question; resolves true to go on and drop them. Takes i18n keys.
  window.confirmDiscard = function (message, confirmText = "Discard", cancelText = "Cancel") {
    return window.confirmDialog({
      title: window.t("Unsaved changes"),
      message: window.t(message),
      confirmText: window.t(confirmText),
      cancelText: window.t(cancelText),
      variant: "warning",
    });
  };
  window.findDuplicates = function (arr) {
    const count = {}, dups = {};
    arr.forEach((v) => { count[v] = (count[v] || 0) + 1; });
    for (const k in count) if (count[k] > 1) dups[k] = true;
    return dups;
  };

  // Signal level color by DVB standard — returns 'ok' | 'warn' | 'err'.
  // Thresholds reflect AXING-validated targets
  // for the MIP 16-06 input stage, not a generic DVB-spec read.
  window.levelColor = function (level, inputType) {
    if (inputType === "DVB-C") {
      if (level < 50 || level > 85) return "err";
      if (level < 55 || level > 80) return "warn";
      return "ok";
    }
    if (inputType === "DVB-T/T2") {
      if (level < 35 || level > 80) return "err";
      if (level < 45 || level > 70) return "warn";
      return "ok";
    }
    if (level < 40 || level > 90) return "err";
    if (level <= 50 || level >= 85) return "warn";
    return "ok";
  };

  // MER color (dB) by DVB standard. Satellite: <9 err, 9–12 warn. Cable and terrestrial
  // use denser modulation and need more; their limits are assumed for 256-QAM.
  window.merColor = function (mer, inputType) {
    const [err, warn] = inputType === "DVB-C" ? [28, 32] : inputType === "DVB-T/T2" ? [20, 24] : [9, 12];
    if (mer < err) return "err";
    if (mer <= warn) return "warn";
    return "ok";
  };

  // === Sort + badge helpers ========================================================
  // Three-state column sort: {col, dir} where dir is 'asc'|'desc'|null.
  // cycleSort: other col → asc; same+asc → desc; same+desc → original.
  window.cycleSort = function (state, col) {
    if (!state || state.col !== col) return { col: col, dir: "asc" };
    if (state.dir === "asc") return { col: col, dir: "desc" };
    return { col: null, dir: null };
  };
  // sortIndicator: HTML for the header arrow — ↕ inactive, ↑ asc, ↓ desc.
  window.sortIndicator = function (state, col) {
    const active = state && state.col === col;
    const arrow = !active ? "↕" : state.dir === "asc" ? "↑" : "↓";
    return '<span class="th-sort-ind' + (active ? " active" : "") + '">' + arrow + "</span>";
  };
  // compareBy: comparator factory. getValue(item)→string|number; strings via localeCompare.
  window.compareBy = function (getValue, dir) {
    const mul = dir === "desc" ? -1 : 1;
    return function (a, b) {
      const va = getValue(a), vb = getValue(b);
      if (typeof va === "string" || typeof vb === "string") {
        return mul * String(va == null ? "" : va).localeCompare(String(vb == null ? "" : vb));
      }
      return mul * (((+va) || 0) - ((+vb) || 0));
    };
  };


  // Coarse service-type label + color for the program-name sub-line, shared by
  // the TS-Processing grid (mip.processing.js) and the Input services list
  // (mip.input.js). TV = normal text colour, Radio = svc-radio (steelblue),
  // Data = svc-data (purple), anything else = dimmed grey ("Unknown").
  window.svcTypeMeta = function (svc) {
    const type = (svc && svc.type) || "TV";
    if (type === "TV") return { label: window.t("TV"), cls: "" };
    if (type === "Radio") return { label: window.t("Radio"), cls: "text-svc-radio" };
    if (type === "Data") return { label: window.t("Data"), cls: "text-svc-data" };
    return { label: window.t("Unknown"), cls: "text-base-content/50" };
  };
  // Encryption sub-label: FTA = success (green), CA = error (red).
  window.svcCryptMeta = function (svc) {
    return svc && svc.crypt === "CA"
      ? { label: window.t("CA"), cls: "text-error" }
      : { label: window.t("FTA"), cls: "text-success" };
  };

  // Encryption table-column cell: plain "CA" / "FTA", as in the Programs table.
  window.svcCryptCell = function (svc) {
    return window.svcCryptMeta(svc).label;
  };

  // Output rate of a modulator in Mbps, as text with one decimal. VBR: sum of
  // the services (no padding); CBR auto: services + SI/PSI overhead + ~5% null
  // padding + PCR; CBR: user-defined fixed rate. `payload` = sum of services.
  window.mptsOutputBitrate = function (m, payload) {
    if (m.rate === "CBR") return (+m.cbr || 0).toFixed(1);
    if (m.rate === "VBR") return (+payload || 0).toFixed(1);
    if (!payload) return "0.0";
    const sipsiOverhead = 0.8;
    const nullPadding = payload * 0.05;
    const pcrOverhead = 0.1;
    return (payload + sipsiOverhead + nullPadding + pcrOverhead).toFixed(1);
  };

  // Transmodulator mode sends the tuner's whole TS unchanged, so modulator n
  // carries the transponder's rate (tables and null packets included). Returns
  // Mbps, or null if the mode is off or the rate is unknown.
  window.transmodBitrate = function (cfg, n) {
    const tc = cfg.tuners[String(n)];
    if (cfg.output.tstype !== "mpts" || tc?.mode !== "transmod" || tc.inputSignal === "off") return null;
    return +MipConfig.loadScan(cfg.hid, n)?.br || null;
  };

  // Every output of one headend, the one rule for "on", rate and destination:
  // the selected programs (SPTS) or the modulators (MPTS). `src` = the service or
  // modulator itself; `on` = switched on with a complete destination; `br` = Mbps
  // on the wire, 0 while off; `tuner` (SPTS) / `programs` (MPTS, count).
  window.outputStreams = function (cfg) {
    const on = (o, sw) => sw !== false && window.isValidDestIp(o.ip) && window.isValidPort(o.port);
    const svcs = [];
    for (let ti = 1; ti <= MipConfig.tunerCount(cfg.hid); ti++) {
      (cfg.services[ti] || []).forEach((src) => { if (src.select) svcs.push({ src, tuner: ti }); });
    }
    if (cfg.output.tstype === "spts") {
      return svcs.map(({ src, tuner }) => {
        const sends = on(src, src.streamOn);
        return { src, tuner, on: sends, br: sends ? src.br || 0 : 0 };
      });
    }
    return (cfg.mpts || []).map((src) => {
      const own = svcs.filter((x) => x.src.mpts === src.id);
      const sends = on(src, src.active);
      const payload = own.reduce((sum, x) => sum + (x.src.br || 0), 0);
      const whole = window.transmodBitrate(cfg, src.id);
      return { src, programs: own.length, on: sends, br: sends ? whole ?? +window.mptsOutputBitrate(src, payload) : 0 };
    });
  };
  // Duplicate destinations: how many outputs that are on send to each destKey, over
  // all given headends (one network). An output without IP or port never counts.
  // `skip` = Set of services / modulators to leave out.
  window.destKey = (o) => o.ip + ":" + o.port;
  window.destCounts = function (cfgs, skip) {
    const counts = {};
    cfgs.flatMap(window.outputStreams).forEach(({ src, on }) => {
      if (!on || (skip && skip.has(src))) return;
      const key = window.destKey(src);
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  };

  // Fill-rate / capacity bar. `used` = current Mbps. With a configured `cap`
  // (CBR) the bar fills against it and overflow is red; otherwise it fills
  // against 60 Mbps and the tone follows the ~50 Mbps a DVB-C 256QAM channel
  // carries (<=80% success, <=95% warning, else error). Returns the bar HTML.
  window.renderCapacityBar = function (used, { cap = null } = {}) {
    const ref = 50, max = 60;
    let pct, tone;
    if (cap != null) {
      const ratio = cap > 0 ? used / cap : (used > 0 ? Infinity : 0);
      pct = Math.min(100, ratio * 100);
      tone = ratio > 1 ? "error" : ratio > 0.95 ? "warning" : "success";
    } else {
      pct = Math.min(100, (used / max) * 100);
      tone = used <= ref * 0.8 ? "success" : used <= ref * 0.95 ? "warning" : "error";
    }
    return `<div class="mpts-cap-bar"><div class="mpts-cap-fill mpts-cap-${tone}" style="width:${pct.toFixed(1)}%"></div></div>`;
  };

  // Minimal HTML-escape for string-concat into innerHTML.
  const _HTML_ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  window.escapeHtml = function (s) {
    if (s == null) return "";
    return String(s).replace(/[&<>"']/g, (ch) => _HTML_ESC[ch]);
  };

  // localStorage with quota handling. Returns true on success, false on
  // quota exceeded — caller decides whether to retry, drop data, or toast.
  // The label is surfaced in the user-facing toast on failure.
  window.safeLocalStorageSet = function (key, value, label) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (e) {
      const msg = "localStorage quota exceeded for " + (label || key);
      if (typeof window.showToast === "function") {
        window.showToast(msg, { variant: "error" });
      }
      if (typeof window.addLog === "function") {
        window.addLog("err", msg);
      }
      return false;
    }
  };

  // Safe localStorage JSON read — counterpart to safeLocalStorageSet. Returns
  // the parsed value, or `fallback` when the key is missing/empty or holds
  // corrupt JSON (partial write from another tab, hostile extension, etc.).
  window.safeLoad = function (key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) return fallback;
      const v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  };

  // Live log ring buffer in localStorage('mip-log'), max 200 entries.
  // Lines are pre-formatted text: 'YYYY-MM-DD HH:MM:SS  [LEVEL]  message'.
  const LOG_KEY = "mip-log";
  const LOG_MAX = 200;
  function pad2(n) { return n < 10 ? "0" + n : String(n); }
  function logTimestamp() {
    const d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) +
      " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
  }
  function logLevelTag(level) {
    if (level === "warn") return "[WARN ]";
    if (level === "err")  return "[ERR  ]";
    return "[INFO ]";
  }
  window.addLog = function (level, msg) {
    let entries = window.safeLoad(LOG_KEY, []);
    if (!Array.isArray(entries)) entries = [];
    entries.push(logTimestamp() + "  " + logLevelTag(level) + "  " + msg);
    if (entries.length > LOG_MAX) entries = entries.slice(-LOG_MAX);
    // Use direct setItem here (not safeLocalStorageSet) — log writes are
    // best-effort. If quota is exceeded the log line is dropped silently to
    // avoid an addLog/showToast/addLog feedback loop.
    try { localStorage.setItem(LOG_KEY, JSON.stringify(entries)); } catch (e) {}
  };
  window.getLiveLogs = function () {
    const entries = window.safeLoad(LOG_KEY, []);
    return Array.isArray(entries) ? entries : [];
  };

  // === Focus trap helper ==========================================================
  // Lets drawers and dialogs claim focus when they open. Exposed on window.
  const FOCUSABLE_SEL =
    'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),' +
    'textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  window.setupFocusTrap = function (modalEl) {
    if (!modalEl) return function () {};
    const prev = document.activeElement;
    function onKey(e) {
      if (e.key !== "Tab") return;
      const els = modalEl.querySelectorAll(FOCUSABLE_SEL);
      if (!els.length) { e.preventDefault(); return; }
      const first = els[0], last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
      else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
    }
    modalEl.addEventListener("keydown", onKey);
    return function cleanup() {
      modalEl.removeEventListener("keydown", onKey);
      if (prev && typeof prev.focus === "function") prev.focus();
    };
  };

  // === Drawer-right API ===========================================================
  // Single-instance drawer used by Input (signal monitor), Processing (service
  // detail, MPTS modulator list) and Output (SPTS/MPTS detail). Same-context
  // re-open toggles closed; different-context re-open swaps content (the user
  // is shifting focus to a new item, not requesting to dismiss the panel).
  let drawerContext = null;
  let drawerReleaseFocus = null;

  function setDrawerState(state) {
    const drawer = document.getElementById("drawer-right");
    const backdrop = document.getElementById("drawer-right-backdrop");
    if (drawer) drawer.dataset.state = state;
    if (backdrop) backdrop.dataset.state = state;
  }

  window.openDrawer = function ({ title = "", body = "", context = null } = {}) {
    const drawer = document.getElementById("drawer-right");
    if (!drawer) return;
    // Same-context toggle: caller clicked the same trigger twice → dismiss.
    if (drawer.dataset.state === "open" && drawerContext === context && context !== null) {
      window.closeDrawer();
      return;
    }
    const titleEl = drawer.querySelector("[data-drawer-title]");
    const bodyEl = drawer.querySelector("[data-drawer-body]");
    if (titleEl) {
      titleEl.textContent = title;
      titleEl.title = title;   // tooltip exposes the full name when truncated
    }
    if (bodyEl) bodyEl.innerHTML = body;
    drawerContext = context;
    drawer.dataset.context = context || "";
    setDrawerState("open");
    // Re-claim focus trap for the new content; release the previous one first
    // so the saved-activeElement isn't lost on a context swap.
    if (drawerReleaseFocus) drawerReleaseFocus();
    drawerReleaseFocus = window.setupFocusTrap(drawer);
    // Focus the close button by default — guaranteed-present, predictable.
    drawer.querySelector("#drawer-right-close")?.focus();
  };

  window.closeDrawer = function () {
    const drawer = document.getElementById("drawer-right");
    if (!drawer) return;
    setDrawerState("collapsed");
    drawerContext = null;
    if (drawerReleaseFocus) {
      drawerReleaseFocus();
      drawerReleaseFocus = null;
    }
  };

  // Read the currently open drawer's context. Returns null when the drawer
  // is collapsed (data-state="collapsed"). Callers should use this instead
  // of caching their own context — external close paths (backdrop, ESC,
  // close button) don't notify caller-side caches, leaving them stale.
  // Eliminates the Stolperstein S20 bug class structurally.
  window.getDrawerContext = function () {
    const drawer = document.getElementById("drawer-right");
    if (!drawer || drawer.dataset.state !== "open") return null;
    return drawerContext;
  };

  // Close paths: Escape, backdrop and the close button.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const drawer = document.getElementById("drawer-right");
    if (drawer?.dataset.state === "open") window.closeDrawer();
  });
  document.getElementById("drawer-right-backdrop")
    ?.addEventListener("click", () => window.closeDrawer());
  // Close button is inside the injected drawer markup — delegate so the
  // listener survives any future re-injection.
  document.addEventListener("click", (e) => {
    if (e.target.closest("#drawer-right-close")) window.closeDrawer();
  });

  // === Configuration tab strip ====================================================
  // One shared tabs-box strip across all three configuration pages (Input,
  // Processing, Output). Replaces the old 3-step wizard AND the per-page
  // renderTabs sub-tab bars. Doubles as page-nav (cross-page = full navigation,
  // caught by the leave-page guard) and sub-section-nav (same page = in-page
  // pushState + onChange, no reload). All three steps show in both modes —
  // Output holds modulator destinations in MPTS, per-program stream
  // destinations in SPTS (desc text switches accordingly below). LCN lives
  // under TS Processing's own tabs-lift sub-nav (see the [data-subtabs-host]
  // wiring in mip.processing.js). secAliases lists the sec values that belong
  // to this tab without being its canonical one, so ?sec=lcn resolves to the
  // TS Processing tab and is NOT rewritten to ?sec=services — the inner
  // tabs-lift bar reads the original value itself.
  const CONFIG_TABS = [
    { id: "input",    label: "Input",      desc: "Configure tuners",             page: "inputrf.html",      sec: null,       def: true },
    { id: "services", label: "Processing", desc: "Assign programs to modulators", descSpts: "Select programs for output", page: "tsprocessing.html", sec: "services", def: true, secAliases: ["lcn"] },
    { id: "streams",  label: "Output",     desc: "Set modulator destinations",   descSpts: "Set stream destinations", page: "outputip.html", sec: "streams", def: true },
  ];

  function configTstype() {
    try { return window.MipConfig.load(MipConfig.current()).output.tstype || "spts"; }
    catch (e) { return "spts"; }
  }

  window.renderConfigTabs = function ({ container, onChange } = {}) {
    if (!container) return null;
    const mpts = configTstype() === "mpts";
    const tabs = CONFIG_TABS.map((t) => (!mpts && t.descSpts ? { ...t, desc: t.descSpts } : t));
    const page = currentPage();
    const pageTabs = tabs.filter((t) => t.page === page);

    // Resolve the active tab: an explicit ?sec wins (its own sec, or one of its
    // secAliases — e.g. lcn under TS Processing); otherwise the page default
    // (the first visible tab of this page). Canonicalize the URL via replaceState
    // so findActiveNavItem always has a ?sec to match — and so the page's initial
    // showSec (which reads ?sec) lands on the right section. renderConfigTabs is
    // mounted BEFORE the page's initial section render for this reason. A sec
    // that's merely an alias is left untouched — rewriting it to the tab's
    // canonical sec would erase which sub-nav tab (Programs vs LCN) to land on.
    const params = new URLSearchParams(window.location.search);
    const sec = params.get("sec");
    let active = sec ? pageTabs.find((t) => t.sec === sec || (t.secAliases && t.secAliases.includes(sec))) : null;
    if (!active) active = pageTabs.find((t) => t.def) || pageTabs[0] || null;
    const recognized = active && (sec === active.sec || (active.secAliases && active.secAliases.includes(sec)));
    if (active && active.sec && !recognized) {
      const url = new URL(window.location.href);
      url.searchParams.set("sec", active.sec);
      window.history.replaceState({ sec: active.sec }, "", url);
    }

    // AXING UI-Kit "Steps / Phases": button cards joined by a line with arrowheads;
    // the current phase is solid primary. Stacked below @xl (container width).
    const wrap = document.createElement("div");
    wrap.className = "@container relative";
    const line = "absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-primary @xl:inset-x-0 @xl:top-1/2 @xl:bottom-auto @xl:h-0.5 @xl:w-auto @xl:translate-x-0 @xl:-translate-y-1/2";
    const list = "relative flex flex-col gap-4 @xl:flex-row @xl:justify-between [&>li+li]:before:absolute [&>li+li]:before:bottom-full [&>li+li]:before:left-1/2 [&>li+li]:before:size-2.5 [&>li+li]:before:-translate-x-1/2 [&>li+li]:before:bg-primary [&>li+li]:before:[clip-path:polygon(0_0,100%_0,50%_100%)] @xl:[&>li+li]:before:top-1/2 @xl:[&>li+li]:before:right-full @xl:[&>li+li]:before:bottom-auto @xl:[&>li+li]:before:left-auto @xl:[&>li+li]:before:translate-x-0 @xl:[&>li+li]:before:-translate-y-1/2 @xl:[&>li+li]:before:[clip-path:polygon(0_0,100%_50%,0_100%)]";

    function render() {
      const cards = tabs.map((t, i) => {
        // Canonical cross-page href: default tab = path-only, others carry ?sec.
        const href = t.def || !t.sec ? t.page : t.page + "?sec=" + t.sec;
        const on = active && t.id === active.id;
        const cls = on ? "btn btn-primary" : "group btn btn-primary btn-outline";
        const descCls = on ? "" : " text-base-content group-hover:text-inherit group-focus-visible:text-inherit group-active:text-inherit";
        return `<li class="relative rounded-field bg-base-100 @xl:w-[28%]">
            <a class="${cls} h-full w-full flex-col justify-start gap-2 p-3 @2xl:p-4" data-config-tab="${t.id}" href="${href}"${on ? ' aria-current="step"' : ""}>
              <span class="text-sm font-bold uppercase">${i + 1} · <span data-i18n="${t.label}">${t.label}</span></span>
              <span class="text-sm font-normal${descCls}" data-i18n="${t.desc}">${t.desc}</span>
            </a>
          </li>`;
      }).join("");
      wrap.innerHTML = `<span class="${line}" aria-hidden="true"></span><ol class="${list}">${cards}</ol>`;
      if (window.translatePage) window.translatePage(wrap);
    }
    render();
    container.appendChild(wrap);

    wrap.addEventListener("click", (e) => {
      const a = e.target.closest("[data-config-tab]");
      if (!a) return;
      const tab = tabs.find((t) => t.id === a.dataset.configTab);
      if (!tab) return;
      if (tab.page !== page) return;   // cross-page: let the anchor navigate (leave-guard runs on capture)
      e.preventDefault();
      if (active && tab.id === active.id) return;
      if (!tab.sec) return;   // defense-in-depth: never write a literal "?sec=null" (currently unreachable — every non-active in-page tab carries a sec)
      active = tab;
      const url = new URL(window.location.href);
      url.searchParams.set("sec", tab.sec);
      window.history.pushState({ sec: tab.sec }, "", url);
      render();
      if (typeof window.syncNav === "function") window.syncNav();
      if (typeof onChange === "function") onChange(tab.sec);
    });

    function onPop() {
      const ns = new URLSearchParams(window.location.search).get("sec");
      const nt = pageTabs.find((t) => t.sec === ns) || pageTabs.find((t) => t.def) || pageTabs[0];
      if (!nt || (active && nt.id === active.id)) return;
      active = nt;
      render();
      if (typeof window.syncNav === "function") window.syncNav();
      if (typeof onChange === "function") onChange(nt.sec);
    }
    window.addEventListener("popstate", onPop);

    return {
      el: wrap,
      // Callers (mip.processing.js / mip.output.js) want the sec, not the tab
      // id — they assign the result straight to currentSec. id === sec for
      // every in-page tab today so this was harmless, but sec is the correct
      // contract.
      getActive: () => (active ? active.sec : null),
      dispose() { window.removeEventListener("popstate", onPop); wrap.remove(); },
    };
  };

  // Compact prev/next step tiles for the three Config pages (Input →
  // Processing → Output, plus Processing's own Programs ↔ LCN sub-step) —
  // guides the user through the configuration flow instead of leaving
  // "what's next" to the top quicknav alone. Plain DaisyUI .btn.btn-outline,
  // not a menu — these aren't a selectable set with one active item,
  // just point-in-time navigation actions. Hidden below md (768px)
  // — no room for a second nav
  // row at narrower viewports, and in-page ?sec= links are still one click
  // away via the sub-nav tabs regardless.
  window.renderStepNav = function ({ container, back, forward } = {}) {
    if (!container) return null;
    if (!back && !(forward && forward.length)) return null;
    const backHtml = back
      ? `<a href="${back.href}" class="btn btn-outline btn-primary gap-2">
           <span class="ico ico-chevron-left ico-16"></span>
           <span data-i18n="${back.label}">${back.label}</span>
         </a>`
      : "";
    const forwardHtml = (forward || []).map((f) => `
         <a href="${f.href}" class="btn btn-outline btn-primary gap-2">
           <span data-i18n="${f.label}">${f.label}</span>
           <span class="ico ico-chevron-right ico-16"></span>
         </a>`).join("");
    const wrap = document.createElement("div");
    wrap.className = "hidden md:flex flex-wrap items-center justify-between gap-3 mt-8 pt-4 border-t border-divider max-w-screen-xl mx-auto";
    wrap.innerHTML = `
      <div class="flex flex-wrap gap-3">${backHtml}</div>
      <div class="flex flex-wrap gap-3 ms-auto">${forwardHtml}</div>`;
    container.appendChild(wrap);
    if (window.translatePage) window.translatePage(wrap);
    return wrap;
  };

  // In-page area switcher for maintenance.html (single source for the
  // MAINT_AREAS list + order, one place instead of per-page copies). ?area=
  // swaps <section data-area> visibility instead of navigating to a different
  // file. Rendered as a daisyUI menu in two places that share one state: a grid
  // above the cards below 1024px (#maint-area-grid, 1-2 columns) and a sticky
  // rail beside the cards from 1024px (#maint-rail-list); the active entry
  // carries aria-current="page" (styled natively by the menu).
  // No page/area-level h1 — every <article> carries its own <h3> card-title
  // + description directly in the markup (maintenance.html).
  // mip.maintenance.js mounts this once and uses onChange to (re)mount the
  // active area's own article-tabs.
  // Two-column grid: these areas form the left column, all others the right one.
  const MAINT_LEFT = ["device", "network", "output", "data", "cam"];

  window.renderMaintenanceAreaTabs = function ({ onChange } = {}) {
    const grid = document.getElementById("maint-area-grid");
    const rail = document.getElementById("maint-rail-list");
    const detail = document.querySelector("[data-maint-detail]");
    if (!grid || !rail || !detail) return null;
    const lists = [grid, rail];

    const params = new URLSearchParams(window.location.search);
    let active = MAINT_AREAS.find((a) => a.id === params.get("area")) || MAINT_AREAS[0];

    function showSections() {
      document.querySelectorAll("main section[data-area]").forEach((s) => {
        s.hidden = s.dataset.area !== active.id;
      });
    }

    function render() {
      lists.forEach((list) => {
        list.innerHTML = MAINT_AREAS.map((a) =>
          '<li class="' + (MAINT_LEFT.includes(a.id) ? "sm:col-start-1" : "sm:col-start-2") + '">'
          + '<button type="button" data-area="' + a.id + '" aria-current="false"'
          + ' data-i18n="' + a.label + '">' + a.label + "</button></li>").join("");
        if (window.translatePage) window.translatePage(list);
      });
      markActive();
    }

    function markActive() {
      lists.forEach((list) => list.querySelectorAll("[data-area]").forEach((b) => {
        b.setAttribute("aria-current", b.dataset.area === active.id ? "page" : "false");
      }));
      // The button of the menu below 1024px names the open area.
      const current = document.getElementById("maint-area-current");
      if (current) { current.dataset.i18n = active.label; current.textContent = window.t(active.label); }
    }

    function setActive(id) {
      if (id === active.id) return;
      active = MAINT_AREAS.find((x) => x.id === id) || active;
      const url = new URL(window.location.href);
      url.searchParams.set("area", active.id);
      url.searchParams.delete("sec");   // article resets to the new area's default
      window.history.pushState({ area: active.id }, "", url);
      markActive();
      showSections();
      if (typeof window.syncNav === "function") window.syncNav();
      if (typeof onChange === "function") onChange(active.id);
    }

    render();
    showSections();

    lists.forEach((list) => list.addEventListener("click", (e) => {
      const b = e.target.closest("[data-area]");
      if (!b) return;
      const menu = b.closest("[popover]");
      if (menu) menu.hidePopover();
      setActive(b.dataset.area);
    }));


    function onPop() {
      const p = new URLSearchParams(window.location.search);
      const next = MAINT_AREAS.find((x) => x.id === p.get("area")) || MAINT_AREAS[0];
      if (next.id === active.id) return;
      active = next;
      markActive();
      showSections();
      if (typeof window.syncNav === "function") window.syncNav();
      if (typeof onChange === "function") onChange(active.id);
    }
    window.addEventListener("popstate", onPop);

    return {
      getActive: () => active.id,
      dispose() { window.removeEventListener("popstate", onPop); },
    };
  };

  // Password/secret visibility toggle — one delegated listener covering every
  // page. A button with data-pw-toggle="<inputId>" swaps that input between
  // password/text and flips its inner [data-pw-icon] between ico-eye and
  // ico-eye-off. aria-label/title default to "Show/Hide password"; fields with
  // a different noun (e.g. the SMARTPortal key) override via data-pw-show-label
  // / data-pw-hide-label (i18n keys). Replaces the per-page toggle handlers
  // that Device (3 password fields) and Network (SMARTPortal key) each carried.
  document.addEventListener("click", function (e) {
    const btn = e.target.closest("[data-pw-toggle]");
    if (!btn) return;
    const input = document.getElementById(btn.getAttribute("data-pw-toggle"));
    if (!input) return;
    const showing = input.type === "text";        // visible before the toggle?
    input.type = showing ? "password" : "text";
    const icon = btn.querySelector("[data-pw-icon]");
    if (icon) {
      icon.classList.toggle("ico-eye", showing);      // back to eye once hidden
      icon.classList.toggle("ico-eye-off", !showing); // eye-off while visible
    }
    const label = window.t(showing
      ? (btn.dataset.pwShowLabel || "Show password")
      : (btn.dataset.pwHideLabel || "Hide password"));
    btn.setAttribute("aria-label", label);
    btn.setAttribute("title", label);
    btn.setAttribute("aria-pressed", String(!showing));
  });

  // === Headends ===================================================================
  window.hasMultipleHeadends = () => window.MipConfig.headends().length > 1;

  // "D-2 · MIP 16-06 · 192.168.0.41" for selects and titles.
  // The one short form for a device, in tables, selects and titles.
  window.headendTag = (h) => "D-" + h;   // same in every language (also stored in log texts)
  // Short form of a tuner by running id: "T3", with several devices "D-2 · T3".
  window.tunerTag = (id) => (window.hasMultipleHeadends() ? window.headendTag(window.MipConfig.hidOf(id)) + " · " : "") +
    "T" + window.MipConfig.numOf(id);

  window.headendLabel = function (h) {
    const i = window.MipConfig.info(h);
    return window.headendTag(h) + " · " + i.name + " · " + i.ip;
  };

  // The tag for the Device column of program and rail tables;
  // name and IP in the tooltip.
  window.deviceChip = function (h) {
    return `<span class="whitespace-nowrap" title="${window.escapeHtml(window.headendLabel(h))}">${window.headendTag(h)}</span>`;
  };

  // Device filter as toggle buttons (model + IP), two per row. The caller marks
  // the pressed one and handles the click on [data-he].
  window.deviceButtons = function (heads, { suffix = () => "", attrs = () => "", pressed = 0 } = {}) {
    const btn = (h) => `<button type="button" class="btn btn-sm join-item flex-1 flex-col gap-0 h-auto py-1${h === pressed ? " btn-info" : ""}" data-he="${h}" aria-pressed="${h === pressed}" title="${window.escapeHtml(window.headendTag(h))}" ${attrs(h)}>` +
      `<span class="text-sm">${window.escapeHtml(window.MipConfig.model(h) + suffix(h))}</span>` +
      `<span class="text-xs font-mono font-normal">${window.escapeHtml(window.MipConfig.info(h).ip)}</span></button>`;
    return heads.map((_, i) => i % 2 ? "" : `<div class="join w-full">${heads.slice(i, i + 2).map(btn).join("")}</div>`).join("");
  };

  // Headend select; renders nothing while there is only one headend.
  // Without onChange it switches the page's headend (?he=, full reload — the
  // page modules are built around one device). With `all`, an "All devices"
  // option is offered (value "all").
  window.renderHeadendSelect = function ({ container, value, all = false, onChange } = {}) {
    if (!container || !window.hasMultipleHeadends()) return null;
    const current = value ?? window.MipConfig.current();
    const options = (all ? [`<option value="all">${window.t("All devices")}</option>`] : [])
      .concat(window.MipConfig.headends().map((h) =>
        `<option value="${h}">${window.escapeHtml(window.headendLabel(h))}</option>`));
    const label = document.createElement("label");
    label.className = "select select-primary w-full sm:w-96";
    label.innerHTML = `<span class="label">${window.t("Device")}</span>` +
      `<select aria-label="${window.t("Device")}">${options.join("")}</select>`;
    const select = label.querySelector("select");
    select.value = String(current);
    select.addEventListener("change", async () => {
      if (onChange) { onChange(select.value === "all" ? "all" : +select.value); return; }
      if (window.MIP_DIRTY && !(await window.confirmDiscard("Discard unsaved changes and switch the device?"))) { select.value = String(current); return; }
      window.MIP_DIRTY = false;
      const url = new URL(window.location.href);
      url.searchParams.set("he", select.value);
      ["tuner", "svc", "slot"].forEach((k) => url.searchParams.delete(k));
      window.location.href = url.href;
    });
    container.appendChild(label);
    return select;
  };

  // Headend tabs (daisyUI tabs-box, full width): one tab per device, switching
  // the page's headend like the select (?he=, full reload). Renders nothing
  // while there is only one headend.
  window.renderHeadendTabs = function ({ container, value, all = false, onChange, suffix } = {}) {
    if (!container || !window.hasMultipleHeadends()) return null;
    const M = window.MipConfig, esc = window.escapeHtml;
    let current = value ?? M.current();
    const ACTIVE = ["tab-active", "bg-primary", "text-primary-content"];
    const list = document.createElement("div");
    list.className = "tabs tabs-box he-tabs w-full bg-base-300";
    list.setAttribute("role", "tablist");
    list.setAttribute("aria-label", window.t("Device"));
    const tab = (id, title, line1, line2) =>
      `<button type="button" role="tab" class="tab flex-col gap-0 h-auto py-1${id === current ? " " + ACTIVE.join(" ") : ""}" data-he="${id}" aria-selected="${id === current}" title="${esc(title)}">` +
      `<span>${line1}</span>${line2 ? `<span class="text-sm font-normal">${esc(line2)}</span>` : ""}</button>`;
    list.innerHTML = M.headends().map((h) =>
      tab(h, window.headendLabel(h), `<span class="font-semibold">${window.headendTag(h)}</span> · ${esc(M.info(h).name)}`, M.info(h).ip + (suffix ? " · " + suffix(h) : ""))).join("")
      + (all ? tab("all", window.t("All devices"), `<span class="font-semibold">${esc(window.t("All devices"))}</span>`, "") : "");
    // Marks the active tab; also lets a page set it from code (list.paint).
    list.paint = (v) => {
      current = v;
      list.querySelectorAll("[data-he]").forEach((b) => {
        const on = b.dataset.he === String(v);
        ACTIVE.forEach((c) => b.classList.toggle(c, on));
        b.setAttribute("aria-selected", String(on));
      });
    };
    list.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-he]");
      if (!btn) return;
      const next = btn.dataset.he === "all" ? "all" : +btn.dataset.he;
      if (next === current) return;
      if (onChange) {
        // In-page switch: no reload, the caller redraws; returning false vetoes it.
        if (await onChange(next) !== false) list.paint(next);
        return;
      }
      if (window.MIP_DIRTY && !(await window.confirmDiscard("Discard unsaved changes and switch the device?"))) return;
      window.MIP_DIRTY = false;
      const url = new URL(window.location.href);
      url.searchParams.set("he", next);
      ["tuner", "svc", "slot"].forEach((k) => url.searchParams.delete(k));
      window.location.href = url.href;
    });
    container.appendChild(list);
    // Narrow container: the bar scrolls, so bring the active tab into view.
    list.querySelector(".tab-active")?.scrollIntoView({ inline: "center", block: "nearest" });
    return list;
  };

  // --- Manage-headends dialog ------------------------------------------------
  let headendsChanged = false;

  function renderHeadendDialog() {
    const M = window.MipConfig, t = window.t, esc = window.escapeHtml;
    const ids = M.headends();
    const full = ids.length >= M.MAX_HEADENDS;
    const used = ids.map((h) => M.info(h).ip);
    const found = window.MIP_MOCK.neighbors.filter((n) => window.MipConfig.MODELS[n.device] && !used.includes(n.ip));
    $("he-list").innerHTML = ids.map((h) => {
      const i = M.info(h);
      const last = h === M.HOST
        ? `<span class="badge badge-ghost whitespace-nowrap">${t("This device")}</span>`
        : `<button type="button" class="btn btn-sm btn-outline btn-error" data-he-remove="${h}">${t("Remove")}</button>`;
      return `<tr><td class="font-semibold">${window.headendTag(h)}</td><td>${esc(i.name)}</td><td class="font-mono">${esc(i.ip)}</td><td class="text-end">${last}</td></tr>`;
    }).join("");
    $("he-found").innerHTML = found.length
      ? found.map((n) => `<tr><td>${esc(n.device)}</td><td class="font-mono">${esc(n.ip)}</td>
          <td class="text-end"><button type="button" class="btn btn-sm btn-primary" data-he-add="${esc(n.ip)}"${full ? " disabled" : ""}>${t("Add")}</button></td></tr>`).join("")
      : `<tr><td colspan="3" class="text-base-content/70">${t("No further MIP found")}</td></tr>`;
    $("he-ip").disabled = full;
    $("he-ip-add").disabled = full;
    $("he-full").hidden = !full;
  }

  function addHeadendFromDialog(ip) {
    const M = window.MipConfig, t = window.t;
    let error = "";
    if (!window.isHostIp(ip)) error = t("Enter a valid IP address");
    else if (M.headends().some((h) => M.info(h).ip === ip)) error = t("This IP address is already in the list");
    else if (M.addHeadend(ip) === null) error = t("The device could not be added");
    $("he-error").textContent = error;
    if (error) return;
    headendsChanged = true;
    $("he-ip").value = "";
    window.addLog?.("info", "Device " + ip + " added");
    renderHeadendDialog();
  }

  async function removeHeadendFromDialog(h) {
    const t = window.t;
    const ok = await window.confirmDialog({
      title: t("Remove device"),
      message: window.headendLabel(h) + "\n"
             + t("Its configuration and scan results are deleted in this interface."),
      confirmText: t("Remove"),
      variant: "error",
    });
    if (!ok) return;
    window.MipConfig.removeHeadend(h);
    headendsChanged = true;
    window.addLog?.("warn", "Device " + window.headendTag(h) + " removed");
    renderHeadendDialog();
  }

  window.openHeadendDialog = function () {
    let dlg = $("headend-modal");
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "headend-modal";
      dlg.className = "modal";
      dlg.innerHTML = `
        <div class="modal-box max-w-xl">
          <h3 class="text-lg font-semibold mb-4" data-i18n="Manage devices">Manage devices</h3>
          <div class="flex flex-col gap-4">
            <table class="table table-narrow table-flat"><tbody id="he-list"></tbody></table>
            <div>
              <div class="fieldset-legend" data-i18n="Found on the network">Found on the network</div>
              <table class="table table-narrow table-flat"><tbody id="he-found"></tbody></table>
            </div>
            <fieldset class="fieldset max-w-md">
              <legend class="fieldset-legend" data-i18n="Add by IP address">Add by IP address</legend>
              <div class="join w-full">
                <input id="he-ip" type="text" inputmode="decimal" class="input input-sm join-item flex-1 font-mono" placeholder="192.168.0.41">
                <button id="he-ip-add" type="button" class="btn btn-sm btn-primary join-item" data-i18n="Add">Add</button>
              </div>
              <p id="he-error" class="text-error" role="alert"></p>
              <p id="he-full" class="text-base-content/70" data-i18n="The list is full (4 devices)." hidden>The list is full (4 devices).</p>
            </fieldset>
          </div>
          <div class="modal-action">
            <form method="dialog"><button class="btn btn-sm" data-i18n="Close">Close</button></form>
          </div>
        </div>`;
      document.body.appendChild(dlg);
      window.translatePage(dlg);
      dlg.addEventListener("click", (e) => {
        const add = e.target.closest("[data-he-add]");
        const del = e.target.closest("[data-he-remove]");
        if (add) addHeadendFromDialog(add.dataset.heAdd);
        else if (del) removeHeadendFromDialog(+del.dataset.heRemove);
        else if (e.target.closest("#he-ip-add")) addHeadendFromDialog($("he-ip").value.trim());
      });
      dlg.querySelector("#he-ip").addEventListener("keydown", (e) => {
        if (e.key === "Enter") addHeadendFromDialog(e.target.value.trim());
      });
      // Pages read the headend list at load, so a change needs a fresh load.
      dlg.addEventListener("close", () => { if (headendsChanged) window.location.reload(); });
    }
    $("he-error").textContent = "";
    renderHeadendDialog();
    dlg.showModal();
  };

  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-action-headends]")) return;
    document.getElementById("settings-menu-popover")?.hidePopover();
    window.openHeadendDialog();
  });

  // === Sub-section tabs ===========================================================
  // The tab bars of Processing and CAM. The helper owns just the tab UI +
  // URL-state sync; the page is responsible for show/hide of the actual
  // section bodies via the onChange callback. ?sec=ID is the URL contract;
  // history.pushState swaps it without a page reload, popstate re-renders.
  window.renderTabs = function ({ tabs, container, onChange, beforeChange, variant, size } = {}) {
    if (!Array.isArray(tabs) || !tabs.length || !container) return null;
    const params = new URLSearchParams(window.location.search);
    let active = params.get("sec") || tabs[0].id;
    if (!tabs.some((t) => t.id === active)) active = tabs[0].id;

    const wrap = document.createElement("div");
    wrap.className = `tabs ${variant} ${size} mt-2`;
    wrap.setAttribute("role", "tablist");

    function render() {
      wrap.innerHTML = tabs.map((t) => `
        <a class="tab${t.id === active ? " tab-active font-semibold" : ""}"
           data-sec="${t.id}"
           href="?sec=${t.id}"
           role="tab"
           aria-selected="${t.id === active}">
          <span data-i18n="${t.label}">${t.label}</span>
        </a>
      `).join("");
      // Tab-bar is re-rendered on every click (active marker changes), so the
      // freshly-emitted [data-i18n] literals need re-translation each time —
      // the shell IIFE's initial translatePage only covered the first render.
      if (window.translatePage) window.translatePage(wrap);
    }
    render();
    container.appendChild(wrap);

    // beforeChange(newSec) may veto a switch (return/resolve false), e.g. to warn about unsaved edits.
    wrap.addEventListener("click", async (e) => {
      const tab = e.target.closest("[data-sec]");
      if (!tab) return;
      e.preventDefault();
      const newSec = tab.dataset.sec;
      if (newSec === active) return;
      if (typeof beforeChange === "function" && !(await beforeChange(newSec))) return;
      active = newSec;
      const url = new URL(window.location.href);
      url.searchParams.set("sec", newSec);
      window.history.pushState({ sec: newSec }, "", url);
      render();
      // pushState doesn't fire popstate, so the sidebar highlight needs a manual sync.
      if (typeof window.syncNav === "function") window.syncNav();
      if (typeof onChange === "function") onChange(newSec);
    });

    async function onPopState() {
      const p = new URLSearchParams(window.location.search);
      const newSec = p.get("sec") || tabs[0].id;
      if (newSec === active) return;
      if (typeof beforeChange === "function" && !(await beforeChange(newSec))) {
        // Vetoed: put the current tab back into the URL.
        const url = new URL(window.location.href);
        url.searchParams.set("sec", active);
        window.history.pushState({ sec: active }, "", url);
        return;
      }
      active = newSec;
      render();
      if (typeof window.syncNav === "function") window.syncNav();
      if (typeof onChange === "function") onChange(newSec);
    }
    window.addEventListener("popstate", onPopState);

    return { getActive: () => active };
  };

  // === Row flash ==================================================================
  // Brief primary-tint flash on an element. Used to draw the eye back to the
  // source row when an expanded detail collapses, and for ?highlight= deep-link
  // arrivals from cross-page navigation.
  // Makes a live node look like a freshly rendered one without swapping elements.
  function syncNode(old, next) {
    if (old.nodeName !== next.nodeName) { old.replaceWith(next); return; }
    if (old.nodeType !== 1) {
      if (old.nodeValue !== next.nodeValue) old.nodeValue = next.nodeValue;
      return;
    }
    old.getAttributeNames().forEach((n) => { if (!next.hasAttribute(n)) old.removeAttribute(n); });
    next.getAttributeNames().forEach((n) => {
      if (old.getAttribute(n) !== next.getAttribute(n)) old.setAttribute(n, next.getAttribute(n));
    });
    const have = [...old.childNodes], want = [...next.childNodes];
    want.forEach((node, i) => { if (have[i]) syncNode(have[i], node); else old.appendChild(node); });
    have.slice(want.length).forEach((node) => node.remove());
    // Typed or ticked values do not follow their attributes.
    if (old.matches("input,select,textarea")) {
      if (old.value !== next.value) old.value = next.value;
      if (old.checked !== next.checked) old.checked = next.checked;
    }
  }

  // Brings a table body (or head) up to date. Rows are changed in place and the
  // table is never emptied: iOS Safari jumps up the page when rows are swapped (S46).
  // A row for another entry (different data-*) is replaced, so no listener moves
  // to a different entry. next = HTML string or array of rows; keep = a row to leave alone.
  window.patchRows = function (host, next, keep) {
    if (typeof next === "string") {
      const tpl = document.createElement("template");
      tpl.innerHTML = next;
      next = [...tpl.content.children];
    }
    const entry = (row) => JSON.stringify(row.dataset);
    const old = [...host.children].filter((row) => row !== keep);
    next.forEach((row, i) => {
      if (!old[i]) host.appendChild(row);
      else if (entry(old[i]) !== entry(row)) old[i].replaceWith(row);
      else syncNode(old[i], row);
    });
    old.slice(next.length).forEach((row) => row.remove());
  };

  window.flashRow = function (el, ms = 3000) {
    if (!el) return;
    el.classList.add("row-flash");   // own class: the selection tint uses bg-primary/10
    setTimeout(() => el.classList.remove("row-flash"), ms);
  };

  // Trigger a browser download of arbitrary content as a file. Wraps the
  // Blob → createObjectURL → click → revokeObjectURL pattern; the revoke is
  // mandatory (without it every download leaks an ObjectURL until page reload).
  // Revoke is deferred to the next tick: Firefox has historically aborted the
  // download when the ObjectURL is revoked synchronously before its network
  // layer reads the blob. setTimeout(0) lets the click dispatch settle first.
  window.downloadBlob = function (content, filename, mime) {
    const blob = new Blob([content], { type: mime || "application/octet-stream" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 0);
  };

  // Wire a "next-step" button to enable itself only after the user picks a
  // file via the paired native .file-input. DaisyUI's .file-input renders
  // the filename internally so we don't need to mirror it into a span.
  window.bindFilePicker = function (fileId, btnId) {
    const file = document.getElementById(fileId);
    if (!file) return;
    file.addEventListener("change", () => {
      const btn = document.getElementById(btnId);
      if (btn) btn.disabled = !file.files.length;
    });
  };

  // Canonical empty-state row for tables: italic dimmed text centered in a
  // single colspan'd cell. Pass {compact:true} to shrink vertical padding
  // for nested sub-tables (MPTS detail, SI/PSI), and {id:"..."} when a caller
  // needs to find/replace the row later (e.g. the unreferenced-PID table).
  // Sites that want a different visual treatment (alarms card body, search
  // dropdowns) build their own markup — this helper is for in-table empties.
  window.emptyRow = function (colspan, msg, opts) {
    const compact = !!(opts && opts.compact);
    const pad = compact ? "py-3" : "py-6";
    const id = opts && opts.id ? ' id="' + opts.id + '"' : "";
    return '<tr' + id + '><td colspan="' + colspan + '" class="text-center text-base-content/70 italic ' + pad + '">' + msg + "</td></tr>";
  };

  // Replace el.innerHTML but restore focus + text-cursor to the same-id element
  // afterwards — survives full-subtree re-renders while a field is being edited.
  window.setInnerHTMLPreservingFocus = function (el, html) {
    const ae = document.activeElement;
    const focusedId = ae && ae.id && el.contains(ae) ? ae.id : null;
    const selStart = focusedId && "selectionStart" in ae ? ae.selectionStart : null;
    const selEnd   = focusedId && "selectionEnd"   in ae ? ae.selectionEnd   : null;
    el.innerHTML = html;
    if (focusedId) {
      const ni = document.getElementById(focusedId);
      if (ni) {
        ni.focus();
        if (selStart !== null && typeof ni.setSelectionRange === "function") {
          try { ni.setSelectionRange(selStart, selEnd); } catch (_) {}
        }
      }
    }
  };

  // Shared filter-bar helpers — Processing (Programs/LCN) and Output (Streams)
  // all use the same search + join-toggle + active-filter-chip pattern.
  // Dismiss chip for an active filter; clearFn is the page's global clear
  // handler name (e.g. "ovClearFilter"), kind the filter it removes.
  window.filterChip = function (label, kind, clearFn) {
    return `<button type="button" class="badge badge-info" onclick="${clearFn}('${kind}')">` +
      window.escapeHtml(label) + ' <span aria-hidden="true">✕</span></button>';
  };
  // One filter list per table. Each filter: { kind, chip() → chip label or a falsy value
  // while off, clear() }. Derived from it: the active count (= number of chips), the
  // chip row, clearing one kind (global window[clearFn], used by the chips), resetting
  // all and the "{visible} of {total}" counters. after() re-renders the table.
  // ids: chip row, chip list, chip-row count, modal total, optional plain total.
  window.filterSet = function ({ filters, ids, clearFn, after }) {
    const active = () => filters.map((f) => [f.kind, f.chip()]).filter(([, label]) => label);
    const api = {
      count: () => active().length,
      renderChips() {
        const row = document.getElementById(ids.row);
        const list = document.getElementById(ids.list);
        if (!row || !list) return;
        const html = active().map(([kind, label]) => window.filterChip(label, kind, clearFn)).join("");
        row.hidden = !html;
        if (html) list.innerHTML = html;
      },
      clear(kind) { filters.filter((f) => f.kind === kind).forEach((f) => f.clear()); after(); },
      reset() { filters.forEach((f) => f.clear()); after(); },
      counts(visible, total) {
        const txt = visible + " " + window.t("of") + " " + total;
        [ids.count, ids.modalTotal].forEach((id) => { const el = document.getElementById(id); if (el) el.textContent = txt; });
        const el = ids.total && document.getElementById(ids.total);
        if (el) el.textContent = total + " " + window.t("Programs");
      },
    };
    window[clearFn] = api.clear;
    return api;
  };
  // Reflect `current` onto a join of [attr]-tagged toggle buttons under hostId.
  window.syncFilterJoin = function (hostId, attr, current) {
    const host = document.getElementById(hostId);
    if (!host) return;
    host.querySelectorAll("[" + attr + "]").forEach((btn) => {
      const active = btn.getAttribute(attr) === current;
      btn.className = "btn btn-sm flex-1 join-item" + (active ? " btn-info" : "");
    });
  };
  // Mount the standardized Filter button right after a
  // filter bar's search input, replacing any previous one. Returns false when
  // the search input isn't on the page so callers can short-circuit their
  // modal-sync/chip-row work exactly as before.
  window.mountFilterButton = function ({ searchId, modalId, activeCount, textFrom }) {
    const search = document.getElementById(searchId);
    const searchLabel = search && search.closest("label");
    if (!searchLabel) return false;
    searchLabel.parentElement.querySelectorAll("[data-qfilter]").forEach((el) => el.remove());
    // Icon-only square button below md (textFrom "sm": below sm), icon + label above; active filters show as btn-info + solid icon.
    const sm = textFrom === "sm";
    const label = window.escapeHtml(window.t("Filter"));
    searchLabel.insertAdjacentHTML("afterend",
      `<button type="button" data-qfilter class="btn btn-sm ${sm ? "max-sm:btn-square" : "max-md:btn-square"}${activeCount ? " btn-info" : ""}"
          title="${label}" aria-label="${label}"
          onclick="document.getElementById('${modalId}').showModal(); document.activeElement?.blur()">
        <span class="ico ${activeCount ? "ico-filter-solid" : "ico-filter"} ico-16"></span>
        <span class="${sm ? "max-sm:hidden" : "max-md:hidden"}" data-i18n="Filter">${label}</span>
      </button>`);
    return true;
  };

  // Toolbar filters (Programs, LCN, Streams), after the search, while the table card is wide enough (container
  // query on the card, thresholds in BAR_BP); below that the Filter button and its modal do the job. No labels:
  // the "all" entry carries the filter's name ("Tuner"), so the closed select always says which filter it is.
  // defs: { col, name, handler, value, active, cls, opts, tip } for a select, or { ..., join: [values or
  // [value, label]] } for toggle buttons (a click on the pressed one clears the filter). { group: [join defs],
  // label } puts several of them into one join, with an optional visible caption in front.
  // A def may carry its own hideBar (e.g. "max-sm:hidden") to stay visible longer than the rest of the bar.
  // { grid: html, label } is a select look-alike that opens the grid in a popover (number filters). A pick
  // re-renders the bar, which drops the popover with it.
  // Container-query breakpoints per card width (rem): hideBar hides the controls below it, showButton hides the
  // Filter button from it on. Literal class names, so Tailwind generates them.
  const BAR_BP = {
    50: { hideBar: "@max-[50rem]:hidden", showButton: "@min-[50rem]:hidden" },
    58: { hideBar: "@max-[58rem]:hidden", showButton: "@min-[58rem]:hidden" },
    61: { hideBar: "@max-[61rem]:hidden", showButton: "@min-[61rem]:hidden" },
    66: { hideBar: "@max-[66rem]:hidden", showButton: "@min-[66rem]:hidden" },
    69: { hideBar: "@max-[69rem]:hidden", showButton: "@min-[69rem]:hidden" },
  };
  const barOpt = (v, text) => `<option value="${v}">${window.escapeHtml(text)}</option>`;
  // First entry = no filter (named after the column), followed by a disabled "No filter" hint and a rule,
  // so the default is recognisable in the open list.
  const barHead = (v, name) => barOpt(v, name) + `<option disabled>${window.escapeHtml(window.t("No filter"))}</option><hr>`;
  function renderBarFilters(searchLabel, defs, bp) {
    const esc = window.escapeHtml;
    const bar = searchLabel.parentElement;
    const ae = document.activeElement;
    const focused = ae?.matches?.("[data-tsp-bar]") ? ae.dataset.fcol : null;
    const focusedBtn = ae?.matches?.("[data-tsp-btn]") ? ae.dataset.fcol + ":" + ae.dataset.v : null;
    const focusedGrid = ae?.matches?.("[data-tsp-bar] button, button[data-tsp-grid]")
      ? ae.closest("[data-tsp-bar]").dataset.fcol : null;
    bar.querySelectorAll("[data-tsp-bar]").forEach((el) => el.remove());
    const buttons = (x) => x.join.map((e) => {
      const [v, text] = Array.isArray(e) ? e : [e, window.t(e)];
      return `<button type="button" class="btn btn-sm join-item${x.value === v ? " btn-info" : ""}" data-tsp-btn data-fcol="${x.col}" data-v="${v}"` +
        ` aria-pressed="${x.value === v}"${x.tip ? ` title="${esc(x.tip)}"` : ""} onclick="${x.handler}('${x.value === v ? "all" : v}')">${esc(text)}</button>`;
    }).join("");
    const joinHtml = (x) => {
      // The caption is the first, non-clickable segment, so one outline holds the whole filter.
      const label = x.label ? `<span class="btn btn-sm join-item pointer-events-none bg-transparent shadow-none font-normal text-base-content/70" aria-hidden="true">${esc(x.label)}</span>` : "";
      return `<div class="join ${x.hideBar ?? bp.hideBar}" data-tsp-bar role="group" aria-label="${esc(x.name)}" title="${esc(x.name)}">${label}${(x.group || [x]).map(buttons).join("")}</div>`;
    };
    const gridHtml = (x) => `<button type="button" class="select select-sm ${x.hideBar ?? bp.hideBar} ${x.cls}${x.active ? " select-info" : ""}" data-tsp-bar data-tsp-grid data-fcol="${x.col}"` +
      ` popovertarget="tsp-pop-${x.col}" style="anchor-name:--tsp-pop-${x.col}" aria-haspopup="menu" title="${esc(x.tip || x.name)}">${esc(x.label)}</button>` +
      `<div popover id="tsp-pop-${x.col}" class="dropdown menu shadow-xl bg-base-100 rounded-box p-4" style="position-anchor:--tsp-pop-${x.col}" data-tsp-bar data-fcol="${x.col}">${x.grid}</div>`;
    searchLabel.insertAdjacentHTML("afterend", defs.map((x) => x.grid ? gridHtml(x) : x.join || x.group ? joinHtml(x) :
      `<select class="select select-sm ${x.hideBar ?? bp.hideBar} ${x.cls}${x.active ? " select-info" : ""}" data-tsp-bar data-fcol="${x.col}"` +
      ` aria-label="${esc(x.name)}" title="${esc(x.tip || x.name)}" onchange="${x.handler}(this.value)">${x.opts}</select>`).join(""));
    defs.filter((x) => !x.join && !x.group && !x.grid).forEach((x) => { bar.querySelector(`select[data-tsp-bar][data-fcol="${x.col}"]`).value = String(x.value); });
    if (focused) bar.querySelector(`select[data-tsp-bar][data-fcol="${focused}"]`)?.focus({ preventScroll: true });
    if (focusedGrid) bar.querySelector(`button[data-tsp-grid][data-fcol="${focusedGrid}"]`)?.focus({ preventScroll: true });
    if (focusedBtn) { const [c, v] = focusedBtn.split(":"); bar.querySelector(`[data-tsp-btn][data-fcol="${c}"][data-v="${v}"]`)?.focus({ preventScroll: true }); }
  }
  window.barFilters = { BAR_BP, barOpt, barHead, renderBarFilters };

  // Shared export bundle for the site-wide M3U/CSV exports: per headend the
  // services from the latest scan plus id-resolution helpers (TSID/ONID with
  // NIT overrides).
  window.loadExportData = function () {
    const MipConfig = window.MipConfig;
    const headends = MipConfig.headends().map((h) => {
      const cfg = MipConfig.buildServicesFromScan(MipConfig.load(h));
      return {
        h, cfg, tstype: cfg.output.tstype || "spts",
        scanIds: (tN) => MipConfig.getTunerScanIds(tN, cfg),
        mptsIds: (mptsId) => MipConfig.resolveMptsIds(cfg, mptsId),
      };
    });
    // "spts"/"mpts", or "all" when the headends differ — used in file names.
    const tstype = headends.every((d) => d.tstype === headends[0].tstype) ? headends[0].tstype : "all";
    return { headends, tstype, multi: headends.length > 1 };
  };

  // Build M3U playlist from current config (active streams). SPTS reads
  // proto/ip/port from the service row; MPTS reads from the assigned modulator
  // (player-view of the routing). LCN=0 entries land at the end without prefix.
  // Returns { text, tstype, count }.
  window.buildM3uContent = function () {
    const bundle = window.loadExportData();
    const svcName = window.svcName, svcSid = window.svcSid;

    const entries = [];
    bundle.headends.forEach((d) => {
    const cfg = d.cfg, tstype = d.tstype;
    const mptsById = {};
    (cfg.mpts || []).forEach((m) => { mptsById[m.id] = m; });
    for (let ti = 1; ti <= MipConfig.tunerCount(d.h); ti++) {
      (cfg.services[ti] || []).forEach((s) => {
        if (!s.select) return;
        const ids = d.scanIds(ti);
        let proto, ip, port;
        if (tstype === "mpts") {
          if (!s.mpts) return;
          const mod = mptsById[s.mpts];
          if (!mod || mod.active === false || !mod.ip) return;
          proto = mod.proto || "UDP";
          ip    = mod.ip;
          port  = mod.port;
        } else {
          if (!s.ip || s.streamOn === false) return;
          proto = s.proto || "UDP";
          ip    = s.ip;
          port  = s.port;
        }
        entries.push({
          lcn:   +s.lcn || 0,
          name:  svcName(s),
          stype: +s.serviceType || 0,
          onid:  +s.onId || +ids.onId || 0,
          tsid:  +s.tsId || +ids.tsId || 0,
          svcid: +svcSid(s) || 0,
          proto: String(proto).toLowerCase() === "rtp" ? "rtp" : "udp",
          ip, port,
        });
      });
    }
    });

    entries.sort((a, b) => {
      if (a.lcn === 0 && b.lcn === 0) return 0;
      if (a.lcn === 0) return 1;
      if (b.lcn === 0) return -1;
      return a.lcn - b.lcn;
    });

    const lines = ["#EXTM3U"];
    entries.forEach((e) => {
      const prefix = e.lcn > 0 ? `${e.lcn}. ` : "";
      lines.push(`#EXTINF:0,${prefix}${e.name}`);
      let url = `${e.proto}://@${e.ip}:${e.port}`;
      if (e.tsid > 0 && e.svcid > 0) {
        url += `?stype=${e.stype}&onid=${e.onid}&tsid=${e.tsid}&svcid=${e.svcid}`;
      }
      lines.push(url);
    });
    return { text: lines.join("\n"), tstype: bundle.tstype, count: entries.length };
  };

  // Program names and aliases are free text: double the quotes, and keep a leading
  // = + - @ from being read as a formula by the spreadsheet.
  function csvText(v) {
    const s = String(v ?? "");
    return '"' + (/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""') + '"';
  }

  // LCN-list CSV export. Shell-level so both the Backup/Documentation export
  // article and the Processing LCN-tab action-bar button can trigger it.
  // Mirrors Active Streams: in MPTS mode the effective routing (proto/ip/port)
  // comes from the assigned modulator, not the service.
  window.exportLcnCsv = function () {
    const bundle = window.loadExportData();
    const svcName = window.svcName, svcSid = window.svcSid;
    const sep = ";";
    const head = bundle.multi ? [t("Device")] : [];
    const lines = [];
    lines.push(["LCN", ...head, t("Service"), t("Proto"), t("Destination IP"), t("Dest. Port"), t("S-Type"), t("SID"), t("TSID"), t("ONID")].join(sep));
    const entries = [];
    bundle.headends.forEach((d) => {
      const mptsById = {};
      (d.cfg.mpts || []).forEach((m) => { mptsById[m.id] = m; });
      for (let ti = 1; ti <= MipConfig.tunerCount(d.h); ti++) {
        (d.cfg.services[ti] || []).forEach((s) => {
          if (!s.lcn || !s.select) return;
          entries.push({ s, h: d.h, m: d.tstype === "mpts" && s.mpts ? mptsById[s.mpts] : null });
        });
      }
    });
    entries.sort((a, b) => (+a.s.lcn || 0) - (+b.s.lcn || 0));
    entries.forEach(({ s, h, m }) => {
      const stl = MipConfig.serviceTypeLabel(s.serviceType || 1);
      const proto = m ? (m.proto || "UDP") : (s.proto || "UDP");
      const ip    = m ? (m.ip   || "")    : (s.ip   || "");
      const port  = m ? (m.port || "")    : (s.port || "");
      lines.push([s.lcn, ...(bundle.multi ? [window.headendTag(h)] : []), csvText(svcName(s)), proto, ip, port, stl + " (" + (s.serviceType || 1) + ")", svcSid(s) || "", s.tsId || 0, s.onId || 0].join(sep));
    });
    if (lines.length <= 1) {
      if (window.showToast) window.showToast(t("No LCN assignments found"), { variant: "info" });
      return;
    }
    const filename = "mip-16-06-lcn.csv";
    window.downloadBlob(lines.join("\n"), filename, "text/csv");
    if (window.showToast) window.showToast(t("Exported") + " " + filename, { variant: "success" });
    if (window.addLog)    window.addLog("info", "LCN exported as " + filename);
  };

  // Active-streams CSV export. Shell-level so the Backup/Documentation export
  // article can trigger it. SPTS lists one row per selected+streaming
  // service (S{idx}); MPTS one row per active
  // modulator with assigned services (M{id}).
  window.exportStreamsCsv = function () {
    const bundle = window.loadExportData();
    const tstype = bundle.tstype;
    const sep = ";";
    const lines = [];
    const svcName = window.svcName, svcSid = window.svcSid;
    const head = bundle.multi ? [t("Device")] : [];
    lines.push(["#", ...head, t("Name"), t("Type"), t("Proto"), t("Destination IP"), t("Dest. Port"), t("SID"), t("TSID"), t("ONID")].join(sep));
    let idx = 0;
    bundle.headends.forEach((d) => {
      const cfg = d.cfg;
      const headendCol = bundle.multi ? [window.headendTag(d.h)] : [];
      if (d.tstype === "spts") {
        for (let ti = 1; ti <= MipConfig.tunerCount(d.h); ti++) {
          (cfg.services[ti] || []).forEach((s) => {
            if (!s.select || !s.ip || s.streamOn === false) return;
            idx++;
            lines.push(["S" + idx, ...headendCol, csvText(svcName(s)), "SPTS", s.proto || "UDP", s.ip, s.port, svcSid(s) || "", s.tsId || 0, s.onId || 0].join(sep));
          });
        }
      } else {
        (cfg.mpts || []).forEach((m) => {
          if (m.active === false) return;
          let cnt = 0;
          for (let tj = 1; tj <= MipConfig.tunerCount(d.h); tj++) {
            (cfg.services[tj] || []).forEach((s) => { if (s.select && s.mpts === m.id) cnt++; });
          }
          if (cnt === 0) return;
          const ids = d.mptsIds(m.id);
          lines.push(["M" + m.id, ...headendCol, csvText(m.alias), "MPTS", m.proto || "UDP", m.ip, m.port, "", ids.tsId, ids.onId].join(sep));
        });
      }
    });
    const filename = "mip-16-06-" + tstype + "-streams.csv";
    window.downloadBlob(lines.join("\n"), filename, "text/csv");
    if (window.showToast) window.showToast(t("Exported") + " " + filename, { variant: "success" });
    if (window.addLog)    window.addLog("info", "Streams CSV exported as " + filename);
  };

  // Canonical sub-section switcher. Each page with sub-sections (CAM, Network,
  // System, Device, Processing, Output) used to hand-roll this — same shape,
  // mechanical drift on selector scope ("section[data-sec]" vs "main > …")
  // and on-enter dispatch. Consolidate.
  //
  // Options:
  //   sections     — selector for the section nodes (default "main > section[data-sec]")
  //   onEnter      — (id) => void, called after the visibility flip
  //                  for refresh-on-enter dispatch (renderLog, renderLcn, …)
  //
  // Returns { showSec(id) } — call from renderTabs's onChange and for the
  // initial render after wireEvents.
  window.mountSubSections = function (opts) {
    // Descendant selector by default so sections inside a wrapper card
    // (e.g. the maintenance pages where everything below the main-tabs is
    // wrapped in a base-100 panel) are still matched. The previous
    // child-combinator default broke sub-tab navigation after that wrap.
    const sel = (opts && opts.sections) || "main section[data-sec]";
    return {
      showSec(id) {
        document.querySelectorAll(sel).forEach((s) => {
          s.hidden = s.dataset.sec !== id;
        });
        if (opts.onEnter) opts.onEnter(id);
      },
    };
  };

  // === Leave-page guard ============================================================
  // When the user has unsaved changes on a Configuration page (Input /
  // Processing / Output), warn before navigating away. Two paths:
  //
  //   1) In-app navigation via <a href> click → intercept on capture phase
  //      and show a confirmDialog. On "Leave": clear the flag and follow the
  //      link. On "Stay": preventDefault, user stays.
  //
  //   2) Hard navigation (browser reload, tab close, address bar) →
  //      beforeunload returns a non-empty value, browser shows its native
  //      "Leave site?" dialog (custom text isn't supported in modern
  //      browsers, but the prompt fires).
  //
  // Same-pathname links (sub-section tab switches via ?sec=…) are skipped
  // because they don't actually leave the page — the action-bar stays
  // mounted and the dirty state persists across the in-page sub-nav.
  window.MIP_DIRTY = window.MIP_DIRTY || false;

  document.addEventListener("click", async (ev) => {
    if (!window.MIP_DIRTY) return;
    const a = ev.target.closest("a[href]");
    if (!a) return;
    if (a.target === "_blank") return;                     // new tab — current page stays
    const href = a.getAttribute("href");
    if (!href || href.startsWith("#") ||
        href.startsWith("javascript:") || href.startsWith("mailto:")) return;
    let url;
    try { url = new URL(a.href, window.location.href); }
    catch (e) { return; }
    if (url.origin !== window.location.origin) return;     // external — let browser handle
    if (url.pathname === window.location.pathname) return; // same page, sub-section switch
    ev.preventDefault();
    if (await window.confirmDiscard("Discard unsaved changes and leave this page?", "Leave")) {
      window.MIP_DIRTY = false;
      window.location.href = a.href;
    }
  }, true);   // capture phase so we beat renderTabs' own click handlers if needed

  window.addEventListener("beforeunload", (ev) => {
    if (!window.MIP_DIRTY) return;
    ev.preventDefault();
    ev.returnValue = "";   // legacy spec, still needed for Chromium
  });

  // === Session / logout timer =====================================================
  // Simulated session (no real auth yet, Phase 6). The deadline lives in localStorage
  // ("mip-session" = {deadline, duration}) so page changes and tabs share it; an expired
  // deadline stays expired until "Sign in". Typing does NOT extend it (it never reaches the
  // device) — only "Stay logged in" and a successful save (MipConfig.save → touch()).
  // At 60 s a warning dialog asks to stay; at 0 a blocking "logged out" dialog makes the page
  // inert (showModal), so nothing can be edited that could not be saved anyway.
  // Test hook: ?logout=<seconds> starts a fresh session of that length (?logout=600 = default).
  // Date-based, not a tick counter, so tab throttling and sleep/resume don't drift.
  // Thresholds: < 2 min text-warning, < 1 min text-error + pulse.
  const SESSION_KEY = "mip-session";
  const SESSION_DEFAULT_MS = 10 * 60 * 1000;
  const SESSION_WARN_MS = 60 * 1000;
  const sessionRead = () => {
    try {
      const o = JSON.parse(localStorage.getItem(SESSION_KEY));
      if (o && +o.deadline > 0 && +o.duration > 0) return { deadline: +o.deadline, duration: +o.duration };
    } catch (e) { /* fall through to a fresh session */ }
    return null;
  };
  const sessionWrite = (duration, deadline) => {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify({ deadline, duration })); } catch (e) { /* private mode */ }
  };
  function sessionInit() {
    const q = +new URLSearchParams(location.search).get("logout");
    if (q >= 5) sessionWrite(q * 1000, Date.now() + q * 1000);
    else if (!sessionRead()) sessionWrite(SESSION_DEFAULT_MS, Date.now() + SESSION_DEFAULT_MS);
  }
  function sessionDialog(id, html) {
    let dlg = document.getElementById(id);
    if (dlg) return dlg;
    dlg = document.createElement("dialog");
    dlg.id = id;
    dlg.className = "modal";
    dlg.innerHTML = '<div class="modal-box max-w-md">' + html + "</div>";
    // Esc must not dismiss: the user has to choose (warning) or sign in (expired).
    dlg.addEventListener("cancel", (e) => e.preventDefault());
    document.body.appendChild(dlg);
    return dlg;
  }
  const tr = (k) => (window.t ? window.t(k) : k);

  window.MipSession = {
    // A request that reached the device counts as activity.
    touch() {
      const s = sessionRead();
      if (s && s.deadline > Date.now()) sessionWrite(s.duration, Date.now() + s.duration);
    },
    expire() {
      const s = sessionRead() || { duration: SESSION_DEFAULT_MS };
      sessionWrite(s.duration, Date.now());
      window.MipSession.tick();
    },
    signIn() {
      const s = sessionRead() || { duration: SESSION_DEFAULT_MS };
      sessionWrite(s.duration, Date.now() + s.duration);
      window.MIP_DIRTY = false;   // unapplied changes are gone anyway; no browser prompt
      window.location.reload();
    },
    tick() {},
  };

  function startLogoutTimer() {
    // Header trigger wraps a DaisyUI .countdown with mins/secs spans — driven by --value, the
    // digits animate (1s ease) between ticks. The wrapper carries the color classes; the
    // pseudo-element digits inherit currentColor.
    const wrappers = document.querySelectorAll("[data-logout-timer]");
    if (!wrappers.length) return;
    sessionInit();
    const minsEls = document.querySelectorAll("[data-logout-mins]");
    const secsEls = document.querySelectorAll("[data-logout-secs]");
    const expiredEls = document.querySelectorAll("[data-logout-expired]");

    const warn = () => sessionDialog("session-warn-dialog",
      '<h3 class="text-lg font-semibold mb-4">' + tr("Session expires soon") + "</h3>" +
      '<p class="text-sm" data-session-msg></p>' +
      '<div class="modal-action">' +
        '<button type="button" class="btn btn-sm btn-ghost" data-session-logout>' + tr("Log out now") + "</button>" +
        '<button type="button" class="btn btn-sm btn-primary" data-session-stay autofocus>' + tr("Stay logged in") + "</button>" +
      "</div>");
    const out = () => sessionDialog("session-expired-dialog",
      '<h3 class="text-lg font-semibold mb-4">' + tr("You have been logged out") + "</h3>" +
      "<p class=\"text-sm\">" + tr("Your session expired. Changes you have not applied are lost. Sign in again to continue.") + "</p>" +
      '<div class="modal-action">' +
        '<button type="button" class="btn btn-sm btn-primary" data-session-signin autofocus>' + tr("Sign in") + "</button>" +
      "</div>");

    document.addEventListener("click", (e) => {
      if (e.target.closest("[data-session-stay]")) {
        window.MipSession.touch();
        document.getElementById("session-warn-dialog")?.close();
        tick();
      } else if (e.target.closest("[data-session-logout]")) {
        window.MipSession.expire();
      } else if (e.target.closest("[data-session-signin]")) {
        window.MipSession.signIn();
      }
    });

    function tick() {
      const s = sessionRead() || { deadline: Date.now() + SESSION_DEFAULT_MS };
      const remaining = Math.max(0, s.deadline - Date.now());
      const expired = remaining <= 0;
      const mins = Math.floor(remaining / 60000);
      const secs = Math.floor((remaining % 60000) / 1000);
      minsEls.forEach((el) => el.style.setProperty("--value", mins));
      secsEls.forEach((el) => el.style.setProperty("--value", secs));
      wrappers.forEach((el) => {
        el.classList.toggle("hidden", expired);
        el.classList.remove("text-base-content/70", "text-warning", "text-error", "animate-pulse");
        if (remaining < SESSION_WARN_MS && !expired) el.classList.add("text-error", "animate-pulse");
        else if (remaining < 120_000) el.classList.add("text-warning");
        else el.classList.add("text-base-content/70");
      });
      expiredEls.forEach((el) => el.classList.toggle("hidden", !expired));

      const warnDlg = document.getElementById("session-warn-dialog");
      if (expired) {
        if (warnDlg?.open) warnDlg.close();
        const dlg = out();
        if (!dlg.open) dlg.showModal();
      } else if (remaining < SESSION_WARN_MS) {
        const dlg = warn();
        dlg.querySelector("[data-session-msg]").textContent =
          tr("You will be logged out in {s} s due to inactivity. Changes you have not applied will be lost.")
            .replace("{s}", Math.ceil(remaining / 1000));
        if (!dlg.open) dlg.showModal();
      } else if (warnDlg?.open) {
        warnDlg.close();   // extended from another tab
      }
    }
    window.MipSession.tick = tick;
    setInterval(tick, 1000);
    tick();
  }

  // === Gear-dropdown language wiring =============================================
  // Theme rows ([data-set-theme]) are handled by the kit's js/theme-switcher.js
  // (delegated click, loaded after this script). Language rows have no
  // kit equivalent — bind them here. Delegate on document so the
  // dropdown can be re-rendered later without re-binding.
  document.addEventListener("click", (e) => {
    const langRow = e.target.closest("[data-set-lang]");
    if (!langRow) return;
    e.preventDefault();
    window.setLang(langRow.dataset.setLang);
  });

  // Close the settings popover after any link click inside it (theme change
  // doesn't reload, so the popover would otherwise stay open). Language/Help
  // reload anyway — hidePopover is harmless there.
  document.addEventListener("click", (e) => {
    if (e.target.closest("#settings-menu-popover a")) {
      document.getElementById("settings-menu-popover")?.hidePopover();
    }
  });

  // === Sign-out (simulated) ======================================================
  // No real auth yet — signing out ends the simulated session like the timer does (blocking
  // "logged out" dialog). Confirm first so an accidental click doesn't nuke unsaved form state.
  document.addEventListener("click", async (e) => {
    const trigger = e.target.closest("[data-action-logout]");
    if (!trigger) return;
    e.preventDefault();
    // Close the user-menu popover first so it doesn't sit on top of the modal.
    document.getElementById("user-menu-popover")?.hidePopover();
    const ok = await window.confirmDialog({
      title: window.t ? window.t("Logout?") : "Logout?",
      message: window.t ? window.t("Changes you have not applied will be lost.") : "Changes you have not applied will be lost.",
      confirmText: window.t ? window.t("Logout") : "Logout",
      variant: "warning",
    });
    if (!ok) return;
    if (typeof window.addLog === "function") window.addLog("info", "admin signed out");
    window.MipSession.expire();
  });

  // === Sidebar Escape (mobile) ====================================================
  // axing.js wires sidebar toggle and backdrop (it runs after mip.shell.js —
  // see index.html script order), but not Escape-to-close.
  // Plug that gap by re-triggering the toggle button click, which routes
  // through axing.js' own state handling. Escape closes the overlay only —
  // under the push layout (>= 110rem + .shell-row) the aside is persistent.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const sidebar = document.getElementById("sidebar");
    if (!sidebar || sidebar.dataset.state !== "open") return;
    if (sidebar.closest(".shell-row") &&
        window.matchMedia("(min-width: 109.5rem)").matches) return;
    document.getElementById("sidebar-toggle")?.click();
  });

  // A scan result counts as received unless it says otherwise: Locked / Not locked are the only two.
  window.isLocked = (status) => !!status && status !== "Not locked";

  // === Health checks ==============================================================
  // Transponder identity of a tuner ("" = none): two tuners with the same key
  // receive the same multiplex. Satellite position counts only behind a switch.
  window.transponderKey = function (tc) {
    if (!tc || tc.inputSignal === "off" || !tc.freq) return "";
    const sat = tc.inputSignal === "DVB-S/S2/S2X";
    return [tc.inputSignal, tc.freq, sat ? tc.pol : "",
      sat && tc.lnbMode !== "legacy" ? tc.diseqcSat : "", tc.isi || 0, tc.plp || 0].join("|");
  };

  // Every finding over all headends, the one rule for the Overview and the header
  // pip. `cfgs` = configs with services built, all headends (checks are network-wide).
  // One entry per kind of finding, whatever the number of places:
  // [{ level: "err"|"warn", hids, text, href (first place) }], errors first.
  window.siteIssues = function (cfgs) {
    const M = window.MipConfig, t = window.t;
    const found = {};
    const add = (level, kind, hids, href) => {
      const i = found[kind] || (found[kind] = { level, hids: [], text: t(kind), href });
      if (level === "err") i.level = level;
      hids.forEach((h) => { if (!i.hids.includes(h)) i.hids.push(h); });
    };
    const dests = {}, xps = {}, nits = [];

    cfgs.forEach((cfg) => {
      const h = cfg.hid;
      let enabled = 0, unlocked = [];
      for (let n = 1; n <= M.tunerCount(h); n++) {
        const tc = cfg.tuners[String(n)];
        if (!tc || tc.inputSignal === "off") continue;
        enabled++;
        if (!window.isLocked(M.loadScan(h, n)?.signal?.status)) unlocked.push(n);
        const key = window.transponderKey(tc);
        if (key) (xps[key] = xps[key] || []).push({ h, n });
      }
      if (unlocked.length) {
        add(unlocked.length === enabled ? "err" : "warn", "Inputs without signal", [h], "inputrf.html?he=" + h + "&tuner=" + unlocked[0]);
      }
      if (Object.values(M.loadCam(h).slots).some((s) => s && s.status === "error")) {
        add("err", "CAM module error", [h], "maintenance.html?he=" + h + "&area=cam&sec=services");
      }
      if (Object.keys(M.orphanDecrypts(cfg)).length) {
        add("warn", "Decrypted program is not in the output", [h], "maintenance.html?he=" + h + "&area=cam&sec=services");
      }

      const spts = cfg.output.tstype === "spts";
      let total = 0;
      window.outputStreams(cfg).forEach(({ src, tuner, on, br }) => {
        if (!on) return;
        total += br;
        const href = "outputip.html?sec=streams&highlight=" + (spts ? "spts_" + M.runId(h, tuner) + "_" + src.id : "mpts_" + M.runId(h, src.id));
        const key = window.destKey(src);
        (dests[key] = dests[key] || []).push({ h, href });
        if (spts || src.rate !== "CBR") return;
        let payload = 0;
        for (let n = 1; n <= M.tunerCount(h); n++) {
          (cfg.services[n] || []).forEach((s) => { if (s.select && s.mpts === src.id) payload += s.br || 0; });
        }
        if ((window.transmodBitrate(cfg, src.id) ?? payload) > (+src.cbr || 0)) {
          add("err", "Programs exceed the CBR rate", [h], href);
        }
      });
      const max = M.MODELS[M.model(h)].maxMbps;
      if (total > max) {
        add("err", "IP output overloaded", [h], "outputip.html?sec=streams");
      }
      // Only headends that send a NIT take part in the comparison (SPTS has none).
      if (!spts) {
        const nit = (cfg.sipsi && cfg.sipsi.nit) || {};
        const manual = nit.mode === "manual";
        nits.push({ h, name: nit.netname || "", nid: manual ? String(nit.netid) : "Auto" });
      }
    });

    Object.keys(dests).forEach((key) => {
      const list = dests[key];
      if (list.length < 2) return;
      add("err", "Duplicate destinations on output", list.map((x) => x.h), list[0].href);
    });
    Object.values(xps).forEach((list) => {
      if (list.length < 2) return;
      add("warn", "Same transponder on several tuners", list.map((x) => x.h), "inputrf.html?he=" + list[1].h + "&tuner=" + list[1].n);
    });
    if (new Set(nits.map((n) => n.name + "\n" + n.nid)).size > 1) {
      add("err", "NIT differs between devices", nits.map((n) => n.h), "tsprocessing.html?he=" + nits[1].h + "&sec=services");
    }
    return Object.values(found).sort((a, b) => (a.level === "err" ? 0 : 1) - (b.level === "err" ? 0 : 1));
  };

  // === System status indicator ====================================================
  // Worst finding of siteIssues(), shown as the pip in the header.
  window.updateSystemStatus = function () {
    const M = window.MipConfig;
    if (!M) return;
    const issues = window.siteIssues(M.headends().map((h) => M.buildServicesFromScan(M.load(h))));
    const status = issues.length ? issues[0].level : "ok";
    const pip = document.querySelector("[data-sys-header-pip]");
    if (pip) {
      pip.classList.remove("pip-success", "pip-warning", "pip-error");
      pip.classList.add(status === "err" ? "pip-error" : status === "warn" ? "pip-warning" : "pip-success");
    }
  };

  // Cross-tab sync: any localStorage write that affects status (mip-tuner-N,
  // mip-cam, mip-config) re-evaluates.
  window.addEventListener("storage", (e) => {
    if (!e.key) return;
    if (/^mip-(tuner|cam|config|site)/.test(e.key)) {
      window.updateSystemStatus();
    }
  });

  // === MipConfig wiring ===========================================================
  // Footer reflects the user-custom device name (with the product type appended
  // when they diverge).
  function applyConfigToShell() {
    if (typeof window.MipConfig?.load !== "function") return;
    const cfg = window.MipConfig.load(window.MipConfig.HOST);   // the device serving the UI
    const DEVICE_TYPE = "MIP 16-06";
    const customName = cfg.device?.name || DEVICE_TYPE;
    const FW = "v" + window.MIP_MOCK.device.firmware;

    // Device-info block: footer + any opt-in consumer (e.g. Overview's
    // sub-title under <h1>). Show device-type alongside the custom name only
    // when the user customised it (avoids "MIP 16-06 · MIP 16-06").
    const parts = [window.escapeHtml(customName)];
    if (customName !== DEVICE_TYPE) parts.push(window.escapeHtml(DEVICE_TYPE));
    parts.push(`<span data-firmware>${window.escapeHtml(FW)}</span>`);
    const html = parts.join(' <span class="opacity-60">·</span> ');
    document.querySelectorAll("[data-device-info]").forEach((el) => {
      el.innerHTML = html;
    });
  }
  // Exposed so per-page modules can re-run the sync after they save the
  // device.name (e.g. mip.device.js applyF).
  window.applyConfigToShell = applyConfigToShell;

  // === Boot =======================================================================
  // Run inject* immediately — defer-loaded scripts execute after DOM parse, so
  // every skeleton element is already in the tree. Listening for
  // DOMContentLoaded would only add a one-tick delay and a chance of flash.
  injectHeader();
  injectSidebar();
  injectDrawer();
  injectFooter();
  injectHelperHosts();
  applyConfigToShell();
  window.updateSystemStatus();
  // maintenance.html mounts its own area-tab strip (renderMaintenanceAreaTabs,
  // which also injects/updates its h1+description) from mip.maintenance.js —
  // it needs an onChange callback the generic boot sequence can't supply, so
  // unlike the old MAINT_TABS strip this isn't auto-mounted here.
  // Inject exactly one h1 (+ short description, PAGE_DESCRIPTIONS) per page
  // for a valid document outline: most pages carry no own h1 (the active
  // tab / page chrome communicates identity), so add one from PAGE_TITLES.
  // Skip when a page already has an h1 (index.html) to avoid two, and skip
  // maintenance.html (no PAGE_TITLES entry — its h1 comes from
  // renderMaintenanceAreaTabs instead, since it varies per active area). Runs
  // before translatePage so the data-i18n labels resolve. No font-size
  // classes on the h1 — relies on @layer base h1 (input.css); description
  // is base text size, dampened to 80% opacity. Both share one
  // wrapper (mb-6 max-w-screen-xl mx-auto) matching the content cap every
  // page section below it uses.
  // Wrapper placed AFTER the page's nav strip ([data-tabs-host] on Config
  // pages) rather than as main's first child — the nav reads more naturally
  // above the page title than below it. Falls back to main's first child if
  // the marker isn't found (shouldn't happen today, but avoids losing the h1).
  (function injectPageH1() {
    const main = document.getElementById("main-content");
    if (!main || main.querySelector("h1")) return;
    const page = currentPage();
    const mptsMode = configTstype() === "mpts";
    const label = PAGE_TITLES[page] || "";
    if (!label) return;
    const wrap = document.createElement("div");
    wrap.className = "mb-6 max-w-screen-xl mx-auto";
    const h1 = document.createElement("h1");
    h1.setAttribute("data-i18n", label);
    h1.textContent = label;
    wrap.appendChild(h1);
    let desc = PAGE_DESCRIPTIONS[page];
    if (desc && typeof desc === "object") {
      desc = !mptsMode && desc.descSpts ? desc.descSpts : desc.desc;
    }
    if (desc) {
      const p = document.createElement("p");
      p.className = "max-w-prose text-pretty text-base-content/80";
      p.setAttribute("data-i18n", desc);
      p.textContent = desc;
      wrap.appendChild(p);
    }
    const tabsHost = main.querySelector("[data-tabs-host]");
    if (tabsHost && tabsHost.parentNode && tabsHost.parentNode.parentNode) {
      const wrapper = tabsHost.parentNode;
      wrapper.parentNode.insertBefore(wrap, wrapper.nextSibling);
    } else {
      main.insertBefore(wrap, main.firstChild);
    }
  })();
  // After injectPageH1, so the nav stays above whatever that put first.
  // translatePage runs AFTER inject* so injected [data-i18n] markup is
  // covered alongside whatever the page wrote into <main>.
  window.translatePage();
  startLogoutTimer();
})();
