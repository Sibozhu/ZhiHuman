// Run in <head> before the stylesheet. Save only an explicit override, never the browser's current colour.
(() => {
  const root = document.documentElement;
  const storageKey = "zhihuman-appearance";
  const system = matchMedia("(prefers-color-scheme: dark)");
  const meta = document.querySelector('meta[name="theme-color"]');
  function read() {
    try {
      const value = localStorage.getItem(storageKey);
      if (value === "dark" || value === "light") return value;
    } catch { /* With storage disabled, the switch still works for this page. */ }
    return null;
  }
  let override = read();
  const tone = () => override || (system.matches ? "dark" : "light");
  let toggle, auto;
  function apply() {
    const current = tone(), dark = current === "dark";
    const changed = current !== root.dataset.tone;
    root.dataset.tone = current;
    meta.content = dark ? "#10141b" : "#ffffff";
    if (!toggle) return;
    toggle.setAttribute("aria-checked", String(dark));
    toggle.dataset.tip = dark ? "切换到浅色" : "切换到深色";
    auto.setAttribute("aria-pressed", String(!override));
    auto.dataset.tip = override ? "恢复跟随浏览器" : "跟随浏览器 · " + (dark ? "深色" : "浅色");
    if (changed) window.dispatchEvent(new Event("appearance-change"));
  }
  function choose(value) {
    override = value;
    try {
      if (value) localStorage.setItem(storageKey, value);
      else localStorage.removeItem(storageKey);
    } catch { /* Keep the in-page choice. */ }
    if (document.startViewTransition && tone() !== root.dataset.tone && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      document.startViewTransition(apply).ready.catch(() => {}); // A second click can skip the fade.
    } else apply();
  }
  apply();
  document.addEventListener("DOMContentLoaded", () => {
    toggle = document.getElementById("land-switch");
    auto = document.getElementById("return-auto");
    toggle.addEventListener("click", () => choose(tone() === "dark" ? "light" : "dark"));
    auto.addEventListener("click", () => choose(null));
    apply();
  });
  system.addEventListener("change", () => { if (!override) apply(); });
  const restore = () => { override = read(); apply(); };
  window.addEventListener("storage", e => { if (e.key === storageKey || e.key === null) restore(); });
  window.addEventListener("pageshow", e => { if (e.persisted) restore(); });
})();
