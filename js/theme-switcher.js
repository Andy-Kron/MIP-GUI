// Theme switcher: buttons [data-set-theme="light|dark|system"] in a dropdown menu, the trigger's icon [data-theme-icon].
// Stores the choice as "axing-theme" and sets data-theme on <html>; system follows the OS, also when it changes.
// Pairs with js/theme-init.js in <head>. Loaded more than once, it only runs once.
(() => {
  if (window.axingThemeSwitcher) return;
  window.axingThemeSwitcher = true;

  const icons = { light: "ico-sun-filled", dark: "ico-moon-filled", system: "ico-contrast-filled" };
  const labels = { light: "Light", dark: "Dark", system: "System" };
  const systemDark = matchMedia("(prefers-color-scheme: dark)");

  const stored = () => {
    let mode;
    try {
      mode = localStorage.getItem("axing-theme");
    } catch (e) {}
    // Values of the former light/dark toggle
    if (mode === "axing-light") return "light";
    if (mode === "axing-dark") return "dark";
    return icons[mode] ? mode : "system";
  };

  const apply = (mode) => {
    const dark = mode === "dark" || (mode === "system" && systemDark.matches);
    document.documentElement.setAttribute("data-theme", dark ? "axing-dark" : "axing-light");
  };

  // Selected entry: aria-pressed (shows the check) and menu-active; trigger: icon and accessible name
  const sync = (mode) => {
    document.querySelectorAll("[data-set-theme]").forEach((button) => {
      const selected = button.dataset.setTheme === mode;
      button.setAttribute("aria-pressed", selected);
      button.classList.toggle("menu-active", selected);
    });
    document.querySelectorAll("[data-theme-icon]").forEach((icon) => {
      icon.classList.remove(...Object.values(icons));
      icon.classList.add(icons[mode]);
      icon.closest("button")?.setAttribute("aria-label", `Theme: ${labels[mode]}`);
    });
  };

  document.addEventListener("click", (e) => {
    const button = e.target.closest("[data-set-theme]");
    if (!button) return;
    const mode = button.dataset.setTheme;
    try {
      localStorage.setItem("axing-theme", mode);
    } catch (e) {}
    apply(mode);
    sync(mode);
    button.closest("[popover]")?.hidePopover();
  });

  systemDark.addEventListener("change", () => {
    if (stored() === "system") apply("system");
  });

  // Once the page is parsed, so every switcher on it is marked
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => sync(stored()));
  else sync(stored());
})();
