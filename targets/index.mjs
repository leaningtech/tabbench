// Every target, in report column order. Native comes first: the others are reported as ratios to it.
// A new browser target is targets/<name>.js, its options under config.json "targets", and a line here.
import { runBrowser } from "../lib/browser.mjs";
import { runNative } from "./native.mjs";

export const TARGETS = {
	native: { label: "Native (podman Alpine)", run: runNative },
	unkernel: { label: "unkernel", run: (env) => runBrowser(env, "unkernel") },
	browserpod: { label: "BrowserPod", run: (env) => runBrowser(env, "browserpod") },
	cheerpx: { label: "CheerpX", run: (env) => runBrowser(env, "cheerpx") },
};
