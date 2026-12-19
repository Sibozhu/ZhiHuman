// Subtitles of a Bilibili video. The reader runs in the video page's own JavaScript world (bilibili_main.js), so its
// requests are the page's own: same origin rules, and the reader's Bilibili login.
//
// What Bilibili does, as tested in December 2026:
// - Subtitle lists go only to a logged-in reader. Without a login the player API answers with an empty list and
//   need_login_subtitle: true. The subtitle file itself is a signed CDN address that needs no login.
// - The list has to come from the signed player API, /x/player/wbi/v2. The older /x/player/v2 often answers with another
//   video's subtitles (5 of 15 calls in a test), even for a video that has none.
// - Bilibili's own tracks have lan "ai-…" and type 1. ai_type tells how they were made: 0 is speech recognition, 1 is
//   machine translation (an English talk can have an "ai-zh" track and nothing else). Uploaded tracks have type 0.
import { md5 } from "./md5.js";

const API = "https://api.bilibili.com";

// The video a page shows: { bvid } or { aid }, and its part (p, from 1). Null for anything that is not a video page.
export function bilibiliVideo(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (!/(^|\.)bilibili\.com$/.test(u.hostname) || u.hostname === "space.bilibili.com") return null;
  const p = Math.max(1, Number.parseInt(u.searchParams.get("p") ?? "1", 10) || 1);
  const path = u.pathname.replace(/^\/[a-z]{2}(?:-[a-zA-Z]+)?\//, "/");
  const m = /^\/video\/(?:(BV[0-9A-Za-z]{10})|av(\d+))/i.exec(path);
  if (m) return m[1] ? { bvid: m[1], p } : { aid: Number(m[2]), p };
  // Playlists and watch-later play a video named in the query.
  const bvid = path.startsWith("/list/") ? u.searchParams.get("bvid") : null;
  return bvid && /^BV[0-9A-Za-z]{10}$/.test(bvid) ? { bvid, p } : null;
}

// Bilibili's WBI request signature: a key mixed from two image names the nav API returns, appended to the sorted
// query, hashed with MD5.
const MIXIN = [46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52];
const keyOf = (url) => String(url).split("/").pop().split(".")[0];
export function wbiQuery(params, imgUrl, subUrl, wts = Math.floor(Date.now() / 1000)) {
  const raw = keyOf(imgUrl) + keyOf(subUrl);
  const mixin = MIXIN.map((i) => raw[i]).join("").slice(0, 32);
  const all = { ...params, wts };
  const query = Object.keys(all).sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(all[k]).replace(/[!'()*]/g, ""))}`).join("&");
  return `${query}&w_rid=${md5(query + mixin)}`;
}

const isAi = (t) => String(t.lan).startsWith("ai-");
const machineTranslated = (t) => isAi(t) && t.ai_type === 1;

// The track to read: a Chinese one the uploader provided (usually a corrected transcript), else Bilibili's own speech
// recognition (ai-zh). A machine translation is never read: it is machine-written text whoever spoke.
export function pickTrack(subtitles) {
  const list = (subtitles ?? []).filter((t) => t.subtitle_url && !machineTranslated(t));
  return list.find((t) => /^zh/i.test(t.lan)) ?? list.find((t) => t.lan === "ai-zh") ?? null;
}

// What the tracks say about the language spoken: "zh" when Bilibili recognised Chinese speech, "other" when it
// recognised another language or translated into Chinese, null when they do not say (uploaded tracks only).
export function spokenLanguage(subtitles) {
  const ai = (subtitles ?? []).filter(isAi);
  if (ai.some((t) => t.lan === "ai-zh" && !machineTranslated(t))) return "zh";
  if (ai.some((t) => machineTranslated(t) || t.lan !== "ai-zh")) return "other";
  return null;
}

// The public numbers and names in the video-details response, in the response's own shape and nothing else of it.
// The response is fetched for the subtitles; a post record may carry these (src/post_read.js). Nothing is asked for them.
function publicView(data) {
  const plain = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] != null && typeof o[k] !== "object").map((k) => [k, o[k]]));
  return { ...plain(data, ["title", "pubdate", "tname", "duration"]), owner: plain(data.owner, ["mid", "name"]),
    stat: plain(data.stat, ["view", "danmaku", "reply", "favorite", "coin", "share", "like"]) };
}

// Runs in the page. Returns { status, ... }: "ok" with the cues, "login" when Bilibili wants a login for subtitles,
// "none" when the video has no subtitles, "translated" when its only Chinese subtitles are Bilibili's machine
// translation, "foreign" when it has only subtitles in other languages, "error" otherwise.
// `shared` may be an object kept between calls: the request-signing keys are then asked for once in ten minutes
// instead of once per video. An "error" result carries `code` when Bilibili or the network gave one (an API code such
// as -412, or an HTTP status), so a caller reading many videos can tell that it is being turned away.
// Only the video declaration returned by the platform. In particular,
// ai-zh denotes speech recognition, and titles/descriptions are free text.
export function hasAiDeclaration(data) {
  const message = data?.argue_info?.argue_msg;
  if (typeof message !== "string") return false;
  const text = message.replace(/\s+/g, "").replace(/^作者声明[：:]/, "").replace(/[。.]$/, "");
  return /^(?:含有?AI生成内容|(?:该|本)(?:视频|内容)使用人工智能合成技术)$/i.test(text);
}

export async function readBilibiliSubtitles(href = location.href, fetchJson = defaultFetchJson, shared = null) {
  let declared = {};
  const video = bilibiliVideo(href);
  if (!video) return { status: "error", message: "这不是 B站的视频页面" };
  try {
    const view = await fetchJson(`${API}/x/web-interface/view?${video.bvid ? `bvid=${video.bvid}` : `aid=${video.aid}`}`);
    if (view.code !== 0 || !view.data) return { status: "error", code: view.code, message: view.message || `视频信息请求失败(${view.code})` };
    const { aid, bvid, title } = view.data;
    if ((!video.bvid || video.bvid === bvid) && hasAiDeclaration(view.data)) declared = { declaredAi: true };
    const part = view.data.pages?.find((x) => x.page === video.p) ?? view.data.pages?.[0];
    const cid = part?.cid ?? view.data.cid;
    const fresh = shared?.nav && Date.now() - shared.navAt < 600e3;
    const nav = fresh ? shared.nav : await fetchJson(`${API}/x/web-interface/nav`);
    if (shared && !fresh && nav.data?.wbi_img) { shared.nav = nav; shared.navAt = Date.now(); }
    const img = nav.data?.wbi_img;
    if (!img?.img_url || !img?.sub_url) return { ...declared, status: "error", code: nav.code || null, message: nav.code && !nav.data ? nav.message || `签名参数请求失败(${nav.code})` : "没有拿到 B站的请求签名参数" };
    const player = await fetchJson(`${API}/x/player/wbi/v2?${wbiQuery({ aid, cid }, img.img_url, img.sub_url)}`);
    if (player.code !== 0) return { ...declared, status: "error", code: player.code, message: player.message || `字幕列表请求失败(${player.code})` };
    const subtitles = player.data?.subtitle?.subtitles ?? [];
    const base = { ...declared, aid, bvid, cid, title, part: (view.data.pages?.length ?? 1) > 1 ? { p: part?.page ?? 1, title: part?.part ?? "" } : null,
      duration: part?.duration ?? view.data.duration ?? null, loggedIn: nav.data?.isLogin === true, tracks: subtitles.map((t) => t.lan),
      spoken: spokenLanguage(subtitles), view: publicView(view.data) };
    if (!subtitles.length) return { ...base, status: player.data?.need_login_subtitle && !base.loggedIn ? "login" : "none" };
    const track = pickTrack(subtitles);
    if (!track && subtitles.some((t) => machineTranslated(t) && t.lan === "ai-zh")) return { ...base, status: "translated" };
    if (!track) return { ...base, status: "foreign", languages: subtitles.map((t) => t.lan_doc || t.lan) };
    const file = await fetchJson(track.subtitle_url.replace(/^\/\//, "https://"), "omit");
    const cues = (file.body ?? []).map((c) => ({ start: Math.round((c.from ?? 0) * 1000), end: Math.round((c.to ?? 0) * 1000), text: String(c.content ?? "") }));
    return { ...base, status: "ok", lan: track.lan, lanDoc: track.lan_doc || track.lan, ai: track.lan.startsWith("ai-"), cues };
  } catch (e) {
    return { ...declared, status: "error", code: e?.httpStatus ?? null, message: String(e?.message ?? e) };
  }
}

async function defaultFetchJson(url, credentials = "include") {
  const res = await fetch(url, { credentials });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { httpStatus: res.status });
  return res.json();
}

// What the side panel says when there is nothing to score.
export function subtitleProblem(r) {
  if (r.status === "login") return "B 站只给登录用户提供字幕，请登录后再检测。";
  if (r.status === "none") return "这个视频没有字幕，无法检测。";
  if (r.status === "translated") return "这个视频的中文字幕是机器翻译的，检测它没有意义，已跳过。";
  if (r.status === "foreign") return `这个视频只有${r.languages?.length ? `「${r.languages.join("」「")}」` : "外语"}字幕。人乎目前只检测中文。`;
  if (r.status === "error") return `读取 B站字幕失败:${r.message}`;
  return null;
}
