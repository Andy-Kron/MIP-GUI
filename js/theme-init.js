// Theme before the first paint: load in <head>, before the stylesheets. Sets data-theme on <html> from the
// stored choice (light, dark or system, default system); system follows the OS. js/theme-switcher.js changes it.
(() => {
  let mode = "system";
  try {
    mode = localStorage.getItem("axing-theme") || "system";
  } catch (e) {}
  const dark = mode === "dark" || mode === "axing-dark" || (mode !== "light" && mode !== "axing-light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-theme", dark ? "axing-dark" : "axing-light");
})();
