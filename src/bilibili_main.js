// Runs in a Bilibili video page's own JavaScript world, injected by the side panel when it checks the page: reads the
// video's subtitles with the page's own requests, and moves the video to a time the reader picked in the panel.
// Injected again on every check, so a page always has the current version.
import { bilibiliVideo, readBilibiliSubtitles } from "./bilibili.js";

globalThis.__zhBili = {
  read: () => readBilibiliSubtitles(location.href),
  // Seconds into the video `want` ({ bvid, aid, p }) as it was read. "moved" when the tab now shows another video or
  // part. The page's player when it offers seek(), else the video element.
  seek(seconds, want) {
    const now = bilibiliVideo(location.href);
    if (want && (!now || (now.bvid ? now.bvid !== want.bvid : now.aid !== want.aid) || now.p !== want.p)) return "moved";
    const player = globalThis.player;
    if (typeof player?.seek === "function") { player.seek(seconds); return true; }
    const video = document.querySelector("video, bwp-video");
    if (!video) return false;
    video.currentTime = seconds;
    return true;
  },
};
