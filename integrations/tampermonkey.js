import { startZhihuFeed } from "../src/zhihu_feed.js";
import motionCss from "../static/badge-motion.css";
import badgeCss from "../static/zhihu_feed.css";
import panelCss from "./tampermonkey.css";

const detector = new URL("detector/?mode=zhihu", __SITE__);
const toggle = document.createElement("button");
toggle.type = "button";
toggle.id = "zhihuman-toggle";
toggle.textContent = "人乎";
toggle.setAttribute("aria-controls", "zhihuman-panel");
toggle.setAttribute("aria-expanded", "false");

const panel = document.createElement("aside");
panel.id = "zhihuman-panel";
panel.hidden = true;
panel.setAttribute("aria-label", "人乎本地检测");
const status = document.createElement("p");
status.textContent = "正在连接检测面板…";
panel.append(status);

let frame, bridge, disconnect;
const reconnect = startZhihuFeed(() => {
  if (!bridge) return null;
  const port = bridge;
  return {
    postMessage: (value) => port.postMessage(value),
    onMessage: { addListener: (listener) => {
      port.onmessage = ({ data }) => {
        if (data.type === "hello") status.hidden = true;
        listener(data);
      };
    } },
    onDisconnect: { addListener: (listener) => { disconnect = listener; } },
  };
}, {
  // A click on a badge that cannot be scored yet opens the panel, where the model is prepared.
  openPanel: () => { if (panel.hidden) toggle.click(); },
});

toggle.addEventListener("click", () => {
  panel.hidden = !panel.hidden;
  toggle.setAttribute("aria-expanded", String(!panel.hidden));
  if (frame) return;
  frame = document.createElement("iframe");
  frame.title = "人乎检测模型";
  frame.referrerPolicy = "no-referrer";
  frame.allow = "webgpu";
  frame.addEventListener("load", () => {
    bridge?.close();
    disconnect?.();
    const { port1, port2 } = new MessageChannel();
    bridge = port1;
    reconnect();
    frame.contentWindow.postMessage({ type: "zhihuman:connect" }, detector.origin, [port2]);
  });
  frame.src = detector.href;
  panel.append(frame);
  setTimeout(() => {
    if (status.hidden) return;
    status.textContent = "检测面板连接超时，可刷新知乎页面重试。";
  }, 8000);
});

GM_addStyle([badgeCss, motionCss, panelCss].join("\n"));
document.body.append(panel, toggle);
