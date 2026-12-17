// No SDK on the critical path. One anonymous, uncached document GET, then server-confirmed
// snapshots while the figures are visible. Only the two projections below are addressable.
(() => {
  const adapter = document.currentScript.dataset.stream;
  const targets = {
    hero: ["zhihuman-516315", "metrics", ["detections", "chars", "activeDays"]],
    board: ["zhihuman-review", "board", ["claims", "votes", "today", "day"]],
  };

  window.followTotals = (name, element, render, fallback) => {
    const [project, key, fields] = targets[name];
    const path = "pub/" + key;
    const target = "projects/" + project + "/databases/(default)/documents/" + path;
    const valid = data => fields.every(k => Number.isSafeInteger(data?.[k]) && data[k] >= 0) &&
      (name !== "board" || (data.paused === undefined || typeof data.paused === "boolean"));
    let visible = !element || !window.IntersectionObserver, active = false, retired = false;
    let generation = 0, observer, controller, stop, timer;

    function disconnect() {
      generation++;
      clearTimeout(timer);
      controller?.abort();
      stop?.();
      stop = null;
      active = false;
    }
    function fail() {
      retired = true;
      disconnect();
      observer?.disconnect();
      fallback();
    }
    async function connect(id) {
      active = true;
      controller = new AbortController();
      timer = setTimeout(fail, 3000);
      try {
        const response = await fetch("https://firestore.googleapis.com/v1/" + target, {
          cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal,
        });
        if (!response.ok) throw Error();
        const doc = await response.json();
        if (id !== generation) return;
        if (doc.name !== target) throw Error();
        const data = {};
        for (const k of fields) {
          const n = doc.fields?.[k]?.integerValue;
          if (typeof n !== "string" || !/^\d+$/.test(n)) throw Error();
          data[k] = Number(n);
        }
        // Keep supporting the original three-field projection during rollback.
        if (name === "hero") {
          for (const k of ["signalSum", "signal80"]) {
            const value = doc.fields[k]?.integerValue;
            if (typeof value === "string" && /^\d+$/.test(value)) data[k] = Number(value);
          }
        }
        if (doc.fields.paused) data.paused = doc.fields.paused.booleanValue;
        if (!valid(data)) throw Error();
        clearTimeout(timer);
        render(data);

        timer = setTimeout(fail, 10000);
        const { listen } = await import(adapter);
        if (id !== generation) return;
        stop = listen(project, path, value => {
          if (id !== generation) return;
          if (value === undefined) { // Cache-only or disconnected. Never paint it as a server response.
            clearTimeout(timer);
            timer = setTimeout(fail, 10000);
            return;
          }
          if (!valid(value)) return fail();
          clearTimeout(timer);
          render(value);
        }, () => { if (id === generation) fail(); });
      } catch {
        if (id === generation) fail();
      }
    }
    function schedule() {
      if (retired) return;
      if (document.hidden || !visible) { if (active) disconnect(); }
      else if (!active) connect(++generation);
    }
    if (element && window.IntersectionObserver) {
      observer = new IntersectionObserver(entries => {
        visible = entries.at(-1).isIntersecting;
        schedule();
      });
      observer.observe(element);
    }
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("pagehide", disconnect);
    window.addEventListener("pageshow", schedule);
    schedule();
  };
})();
