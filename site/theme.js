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
    toggle.setAttribute("aria-description", (override ? "手动设置" : "跟随浏览器") +
      "，按下切换为" + (dark ? "浅色" : "深色") + "，按向下键选择跟随浏览器");
    auto.setAttribute("aria-pressed", String(!override));
    auto.querySelector("span").textContent = override ? "恢复跟随浏览器" : "跟随浏览器";
    if (changed) window.dispatchEvent(new Event("appearance-change"));
  }
  function choose(value) {
    override = value;
    try {
      if (value) localStorage.setItem(storageKey, value);
      else localStorage.removeItem(storageKey);
    } catch { /* Keep the in-page choice. */ }
    // Animate only the SVG so rapid clicks always reach the control.
    apply();
  }
  apply();
  document.addEventListener("DOMContentLoaded", () => {
    toggle = document.getElementById("land-switch");
    auto = document.getElementById("return-auto");
    const group = toggle.closest(".appearance");
    let timer;
    function hide() {
      clearTimeout(timer);
      group.removeAttribute("data-show");
    }
    function show(duration = 0) {
      clearTimeout(timer);
      group.setAttribute("data-show", "");
      if (duration) timer = setTimeout(hide, duration);
    }
    toggle.addEventListener("click", e => {
      choose(tone() === "dark" ? "light" : "dark");
      // Keyboard focus keeps the action available. Touch has no hover.
      if (e.detail === 0) show();
      else if (e.pointerType === "touch" || matchMedia("(hover: none)").matches) show(3400);
      else {
        hide();
        timer = setTimeout(() => show(), 850);
      }
    });
    auto.addEventListener("click", () => {
      choose(null);
      toggle.focus({ preventScroll: true });
      show(1300);
    });
    group.addEventListener("pointerenter", e => {
      if (e.pointerType !== "mouse") return;
      clearTimeout(timer);
      timer = setTimeout(() => show(), 550);
    });
    group.addEventListener("pointerleave", e => {
      if (e.pointerType !== "mouse" || group.querySelector(":focus-visible")) return;
      clearTimeout(timer);
      timer = setTimeout(hide, 270);
    });
    group.addEventListener("focusin", e => { if (e.target.matches(":focus-visible")) show(); });
    group.addEventListener("focusout", e => { if (!group.contains(e.relatedTarget)) hide(); });
    group.addEventListener("keydown", e => {
      if (e.key === "Escape") { toggle.focus(); hide(); }
      if (e.key === "ArrowDown") { e.preventDefault(); show(); auto.focus(); }
    });
    document.addEventListener("pointerdown", e => { if (!group.contains(e.target)) hide(); });
    apply();
  });
  system.addEventListener("change", () => { if (!override) apply(); });
  const restore = () => { override = read(); apply(); };
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !override) apply(); });
  window.addEventListener("storage", e => { if (e.key === storageKey || e.key === null) restore(); });
  window.addEventListener("pageshow", e => { if (e.persisted) restore(); });
})();
