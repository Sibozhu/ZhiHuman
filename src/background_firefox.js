// Firefox has no offscreen documents; its background is an event page, which is a document already.
// The model host runs in it, next to the background script.
import { useLocalHost } from "./background.js";
import { prepareInstall } from "./offscreen.js";
useLocalHost(prepareInstall);
