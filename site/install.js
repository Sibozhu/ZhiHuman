for (const button of document.querySelectorAll("[data-copy]")) {
  const source = document.getElementById(button.dataset.copy);
  const status = button.parentElement.querySelector(".copy-status");
  button.hidden = false;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(source.textContent);
      status.textContent = "已复制";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(source);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = "请手动复制所选内容";
    }
  });
}

// "复制链接" on a phone: the page's own address, to open on a computer. Where the clipboard is not allowed, the
// address is shown, selected, for the reader to copy.
for (const button of document.querySelectorAll("[data-copy-link]")) {
  const field = button.parentElement.querySelector(".copy-link");
  const status = button.parentElement.querySelector(".copy-status");
  const store = button.closest(".go")?.querySelector(".get-extension");
  const address = store?.href || location.href.split("#")[0];
  button.hidden = false;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(address);
      status.textContent = "已复制，到电脑上打开";
    } catch {
      field.value = address;
      field.hidden = false;
      field.focus();
      field.select();
      field.setSelectionRange(0, address.length);
      status.textContent = store ? "" : "请复制选中的链接";
    }
  });
}

// The landing page has one browser decision for the hero, guide, examples and downloads.
// A missing or unfamiliar user agent is not evidence that an extension cannot run.
function browserForInstall({ userAgent: ua, maxTouchPoints, brave }) {
  if (/Mobi|Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1)) return "Phone";
  if (/Edg\//.test(ua)) return "Edge";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/OPR\/|Vivaldi\/|YaBrowser\/|DuckDuckGo\/|SamsungBrowser|MicroMessenger|Chromium\/|Electron\//.test(ua) || brave) return "Other";
  if (/Chrome\//.test(ua)) return "Chrome";
  return /Macintosh.*Version\/[\d.]+.*Safari\//.test(ua) ? "Safari" : "Other";
}

function installHome(hero) {
  const find = (selector) => document.querySelector(selector);
  const dialog = find("#choose"), choices = find("#choices"), setup = find(".setup");
  const current = browserForInstall(navigator);
  const phone = current === "Phone", safari = current === "Safari";
  const home = find('link[rel="canonical"]').href;
  const latest = find(".home-note .channel-version").href;
  const svg=body=>'<svg class="logotype" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+body+'</svg>';
  const logos={Chrome:svg('<circle cx="12" cy="12" r="10.2"/><circle cx="12" cy="12" r="4.3"/><path d="M12 7.7h9.1M8.3 14.1 3.6 6.3m12.1 7.8-4.8 8"/>'),Edge:svg('<path fill="currentColor" stroke="none" d="M21.6 17.3A10.75 10.75 0 0 1 2.1 16c-.1-2.9 2.5-6.5 6.3-6.5-4.3 4.8 2.1 13.6 13.2 7.8ZM1.2 12.6A10.8 10.8 0 0 1 12 1.2c6.4 0 10.7 4.8 10.7 10.1 0 3.6-2.4 5-5.7 5-3.9 0-6-1.8-6.6-3.6 1.6 1.2 5.3.8 5.3-1.6 0-2.1-2.1-4-5.6-4-4.3 0-7.2 2.4-8.9 5.5Z"/>'),pc:svg('<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4M7 21h10"/>')};
  const ext='<svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 13 13 3M3.5 3h9.5v9.5"/></svg>';
  const down='<svg class="down" aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m3 6 5 5 5-5"/></svg>';
  const copyIcon = svg('<rect x="8" y="8" width="12" height="13" rx="2.4"/><path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v10a1 1 0 0 0 1 1h1"/>');
  const eye = svg('<path d="M2 12q10-15 20 0Q12 27 2 12Z"/><circle cx="12" cy="12" r="3.5"/>');
  // Firefox Browser, Simple Icons 13.21.0 (CC0). Keep the button local like the other two stores.
  logos.Firefox = svg('<path fill="currentColor" stroke="none" d="M8.824 7.287c.008 0 .004 0 0 0zm-2.8-1.4c.006 0 .003 0 0 0zm16.754 2.161c-.505-1.215-1.53-2.528-2.333-2.943.654 1.283 1.033 2.57 1.177 3.53l.002.02c-1.314-3.278-3.544-4.6-5.366-7.477-.091-.147-.184-.292-.273-.446a3.545 3.545 0 01-.13-.24 2.118 2.118 0 01-.172-.46.03.03 0 00-.027-.03.038.038 0 00-.021 0l-.006.001a.037.037 0 00-.01.005L15.624 0c-2.585 1.515-3.657 4.168-3.932 5.856a6.197 6.197 0 00-2.305.587.297.297 0 00-.147.37c.057.162.24.24.396.17a5.622 5.622 0 012.008-.523l.067-.005a5.847 5.847 0 011.957.222l.095.03a5.816 5.816 0 01.616.228c.08.036.16.073.238.112l.107.055a5.835 5.835 0 01.368.211 5.953 5.953 0 012.034 2.104c-.62-.437-1.733-.868-2.803-.681 4.183 2.09 3.06 9.292-2.737 9.02a5.164 5.164 0 01-1.513-.292 4.42 4.42 0 01-.538-.232c-1.42-.735-2.593-2.121-2.74-3.806 0 0 .537-2 3.845-2 .357 0 1.38-.998 1.398-1.287-.005-.095-2.029-.9-2.817-1.677-.422-.416-.622-.616-.8-.767a3.47 3.47 0 00-.301-.227 5.388 5.388 0 01-.032-2.842c-1.195.544-2.124 1.403-2.8 2.163h-.006c-.46-.584-.428-2.51-.402-2.913-.006-.025-.343.176-.389.206-.406.29-.787.616-1.136.974-.397.403-.76.839-1.085 1.303a9.816 9.816 0 00-1.562 3.52c-.003.013-.11.487-.19 1.073-.013.09-.026.181-.037.272a7.8 7.8 0 00-.069.667l-.002.034-.023.387-.001.06C.386 18.795 5.593 24 12.016 24c5.752 0 10.527-4.176 11.463-9.661.02-.149.035-.298.052-.448.232-1.994-.025-4.09-.753-5.844z"/>');
  const guide = (key) => "install/" + key.toLowerCase() + "/";
  const browsers = {
    Chrome: { name: "Google Chrome", store: hero.dataset.chrome, via: "Chrome Web Store", setup: "#auto-mark", icon: logos.Chrome },
    Edge: { name: "Microsoft Edge", store: hero.dataset.edge, via: "Microsoft Edge Add-ons", setup: "#first-use", icon: logos.Edge },
    Firefox: { name: "Firefox", store: hero.dataset.firefox || guide("Firefox"), via: "Firefox Add-ons", setup: "#first-use", icon: logos.Firefox },
  };
  const browser = browsers[current];
  const otherBrowsers = Object.entries(browsers).filter(([key]) => key !== current);
  const extras = [...find("#other-installs").querySelectorAll("[data-channel]")];

  // Only fixed labels, packaged icons and URLs from the site generator enter this markup.
  const arrow = '<span class="arrow" aria-hidden="true">→</span>';
  function link(url, text, css = "") {
    const target = url.startsWith("#") ? "" : ' target="_blank" rel="noopener noreferrer"';
    return '<a href="' + url + '" class="' + css + '"' + target + '>' + text + '</a>';
  }
  const copyButton = (addr, text, css = "btn primary") =>
    '<button type="button" class="' + css + '" data-copy-address="' + addr + '">' + text + '</button>';
  const action = (address, text) => link(address, text, "btn primary");
  const copyHome = copyButton(home, copyIcon + "复制本页链接");
  function instructions() {
    if (browser) {
      const firefox = current === "Firefox";
      const major = firefox ? Number(navigator.userAgent.match(/Firefox\/(\d+)/)?.[1]) : NaN;
      const needsUpdate = major < 140;
      const noZip = major < 128;
      const heading = firefox ? "在 Firefox 里，怎么看分数？" : "安装后，怎么开启自动标记？";
      const details = firefox
        ? "点工具栏里的人乎图标，在侧栏查看模型进度。就绪后，知乎回答和豆瓣长评旁会出现分数。看 B 站视频时，请登录后在视频页用侧栏检测中文字幕。"
        : "在 " + current + " 引导页点「一键授权」开启知乎专栏和 B 站标记。错过了可到侧边栏的「自动标记」里补齐。知乎主站和豆瓣默认开启，模型就绪后满 200 字开始检测。";
      return {
        primary: needsUpdate ? action(guide(current), browser.icon + "Firefox 安装指南" + arrow)
          : action(browser.store, browser.icon + "安装到 " + current + ext),
        hint: needsUpdate ? "商店版需要 Firefox 140 或更高版本。" : "",
        lower: action(guide(current), current + " 安装指南" + arrow),
        note: noZip ? "请先更新 Firefox，再从商店安装。" :
          '<button type="button" class="bare" aria-haspopup="dialog" data-zip>' +
          (firefox ? "临时载入 Firefox ZIP" : "商店打不开？用 ZIP 安装") + "</button>　" +
          link(latest, "GitHub 最新版 ↗", "channel-version"),
        heading,
        details: details + " " + link(guide(current) + browser.setup, (firefox ? "Firefox 使用指南" : "设置指南") + " →"),
      };
    }
    if (safari) return {
      primary: action("#install", eye + "先看效果 ↓"),
      hint: "人乎暂无 Safari 扩展。你可以直接试试下方的示例。",
      lower: copyHome,
      note: "人乎暂无 Safari 扩展，请用 Chrome、Edge 或 Firefox 打开本页。",
      heading: "不换浏览器，也能检测吗？",
      details: "可以。用 " + link(guide("macos"), "Mac 桌面版") +
        " 就能检测 Safari 里选中的文字或框选的屏幕内容。要在网页上自动显示分数，请用 Chrome、Edge 或 Firefox 安装扩展。",
    };
    if (phone) return {
      primary: copyButton(home, logos.pc + "复制安装链接"),
      hint: "人乎扩展需要在电脑上安装。",
      lower: copyButton(home, copyIcon + "复制安装链接"),
      note: "把链接发到电脑，用 Chrome、Edge 或 Firefox 打开。",
      heading: "在电脑上怎么安装？",
      details: "在电脑上打开官网，点击对应的商店按钮。安装后打开侧边栏，等模型准备好。",
    };
    return {
      primary: action("#other-installs", logos.pc + "查看支持的浏览器" + down),
      hint: "暂未识别当前浏览器。可用 Chrome、Edge 或 Firefox 安装。",
      lower: action("#other-installs", "查看安装方式" + arrow),
      note: "可用 Chrome、Edge 或 Firefox。",
      heading: "哪些浏览器支持自动标记？",
      details: "Chrome、Edge 和 Firefox 均可自动标记知乎和豆瓣。B 站封面自动标记支持 Chrome 和 Edge，Firefox 可在视频页用侧栏检测字幕。",
    };
  }

  const ui = instructions();
  hero.innerHTML = ui.primary + '<button type="button" class="switch-store" aria-label="其他版本" aria-haspopup="dialog">' +
    '<span class="long">其他版本</span><span class="short">更多</span>' + down + '</button>';
  find("#compat").textContent = ui.hint;
  if (ui.hint) hero.firstElementChild.setAttribute("aria-describedby", "compat");
  const other = current === "Other" ? "" : link("#other-installs", "其他版本 ↓", "btn");
  find(".home-actions").innerHTML = ui.lower + other;
  find(".home-note").innerHTML = ui.note;
  setup.id = "setup";
  setup.querySelector("summary").textContent = ui.heading;
  setup.querySelector("div").innerHTML = ui.details;
  // The examples redraw on every tab or score toggle. Share the destination, not a one-time DOM edit.
  const examples = find("#platforms");
  examples.dataset.guide = browser ? guide(current) + browser.setup : "#setup";
  examples.dataset.browser = current;


  const row = find("#other-installs");
  row.innerHTML = otherBrowsers.map(([key, opt]) => {
    const store = browser && opt.store;
    const label = store ? "从商店安装" : "查看安装指南";
    return link(store || guide(key), "<strong>" + opt.name + " " + arrow + "</strong><span>" + label + "</span>");
  }).join("");
  row.append(...extras);
  row.dataset.columns = row.children.length;

  let timeout, copyId = 0;
  function hideMessage() {
    copyId++;
    clearTimeout(timeout);
    find("#snack").replaceChildren();
    dialog.querySelector(".feedback").replaceChildren();
  }
  async function copy(url) {
    hideMessage();
    const id = copyId;
    const box = dialog.open ? dialog.querySelector(".feedback") : find("#snack");
    try {
      await navigator.clipboard.writeText(url);
      if (id !== copyId) return;
      box.textContent = url !== home ? "已复制，请在对应的浏览器中打开。" :
        phone ? "已复制官网链接，请发到电脑上打开。" : "已复制，请粘贴到 Chrome、Edge 或 Firefox 的地址栏。";
      timeout = setTimeout(hideMessage, 3600);
    } catch {
      if (id !== copyId) return;
      const input = document.createElement("input");
      input.readOnly = true;
      input.value = url;
      input.setAttribute("aria-label", "手动复制链接");
      const close = document.createElement("button");
      close.textContent = "关闭";
      close.onclick = hideMessage;
      box.textContent = "请手动复制下方链接";
      box.append(input, close);
      input.focus();
      input.select();
      input.setSelectionRange(0, url.length);
    }
  }
  function show(title, html) {
    hideMessage();
    find("#choose-label").textContent = title;
    choices.innerHTML = html;
    dialog.showModal();
  }
  function showAlternatives() {
    const handoff = phone || safari;
    const title = phone ? "复制链接，在电脑上打开" : safari ? "复制链接，在对应浏览器中打开" : "其他版本";
    const entries = current === "Other" ? [] : otherBrowsers.map(([key, opt]) => {
      const url = opt.store;
      const label = opt.icon + "<span>" + opt.name + "<small>" + opt.via + "</small></span>";
      return handoff ? copyButton(new URL(url, home).href, label + copyIcon, "pick") : link(url, label + ext, "pick");
    });
    for (const a of extras) {
      if (current !== "Other" && !(safari && a.dataset.channel === "macos")) continue;
      const text = a.querySelector("strong").firstChild.textContent.trim();
      const brief = a.lastElementChild.textContent;
      entries.push(link(a.getAttribute("href"), logos.pc + "<span>" + text + "<small>" + brief + "</small></span>" + ext, "pick"));
    }
    show(title, entries.join("") + link("#other-installs", "全部安装方式 ↓", "more"));
  }
  function showZip() {
    const name = "zhihuman-" + current.toLowerCase() + ".zip";
    const instructions = current === "Firefox"
      ? "适用于 Firefox 128 及以上，无需解压。打开 <code>about:debugging#/runtime/this-firefox</code>，点「临时载入附加组件」并选择 ZIP。重启后需重新载入。"
      : "解压后，按 " + current + " 的安装指南加载扩展。手动安装的版本需要自行更新。";
    show(current + " 手动安装",
      link(latest + "/download/" + name, browser.icon + "<span>下载 " + current + " ZIP<small>" + name + "</small></span>" + ext, "pick") +
      '<p class="explain">' + instructions + "</p>" +
      link(guide(current) + "#manual-install", "查看 " + current + " 安装指南 →", "more"));
  }

  hero.querySelector(".switch-store").onclick = showAlternatives;

  // Presence is a local, cosmetic hint. Never persist a positive result or
  // send it to the server. Keep the original buttons usable on any failure.
  if (browser && window.top === window && location.origin === "https://zhihuman.web.app" &&
      ["/", "/index.html"].includes(location.pathname)) {
    const lower = find(".home-actions"), note = find(".home-note");
    const buttons = [...hero.childNodes], lowerButtons = [...lower.childNodes];
    const originalHint = ui.hint;
    let present = false, probe = 0;
    function showInstalled(yes) {
      if (yes === present) return;
      present = yes;
      if (yes) {
        const welcome = document.createElement("span");
        welcome.className = "returning";
        welcome.textContent = "欢迎回来，老朋友。";
        const updates = document.createElement("a");
        updates.href = "changelog/";
        updates.className = "see-updates";
        updates.textContent = "查看更新 →";
        hero.replaceChildren(welcome, updates);
        lower.innerHTML = action(guide(current) + browser.setup, "使用指南" + arrow) + other;
      } else {
        hero.replaceChildren(...buttons);
        lower.replaceChildren(...lowerButtons);
      }
      note.hidden = yes;
      find("#compat").textContent = yes ? "" : originalHint;
    }
    // Firefox content scripts and deferred site JS can start in either order.
    const firefox = current === "Firefox";
    let answered = false;
    if (firefox) document.addEventListener("zhihuman:present", () => {
      answered = true;
      showInstalled(true);
    });
    async function check() {
      if (firefox) {
        // The content script replies synchronously. Discard a stale marker
        // when restoring a page after the extension was disabled.
        answered = false;
        document.dispatchEvent(new Event("zhihuman:check"));
        showInstalled(answered);
        return;
      }
      // The two IDs come from the same first-party store links as the buttons.
      // Only request the packaged sentinel. This needs no new host permission.
      const token = ++probe;
      // Edge users can also install from the Chrome Web Store.
      for (const opt of current === "Edge" ? [browser, browsers.Chrome] : [browser]) {
        const id = opt.store?.match(/\/([a-p]{32})\/?$/)?.[1];
        if (!id) continue;
        try {
          const response = await fetch("chrome-extension://" + id + "/installed.txt",
            { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
          if (response.ok && (await response.text()).trim() === "zhihuman-installed") {
            if (probe === token) showInstalled(true);
            return;
          }
        } catch { /* Unavailable or disabled. */ }
      }
      if (probe === token) showInstalled(false);
    }
    check();
    document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
    window.addEventListener("pageshow", e => { if (e.persisted) check(); });
  }
  find("[data-zip]")?.addEventListener("click", showZip);
  const why = find(".academic-note a");
  if (current !== "Chrome") {
    why.setAttribute("aria-haspopup", "dialog");
    why.onclick = (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      show("为什么不能用于学术审查？", find("#academic-info").innerHTML);
    };
  }
  for (const group of [hero, find(".home-actions"), choices]) {
    group.addEventListener("click", (event) => {
      const button = event.target.closest("[data-copy-address]");
      if (button) copy(button.dataset.copyAddress);
    });
  }
  choices.addEventListener("click", (event) => {
    if (event.target.closest('a[href="#other-installs"]')) dialog.close();
  });
  dialog.querySelector(".x").onclick = () => dialog.close();
  dialog.addEventListener("close", hideMessage);
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
  });
}

const storeActions = document.getElementById("stores");
if (storeActions) installHome(storeActions);
