// Drives an in-browser target from Node: Chrome loads lib/page.html, which imports targets/<name>.js
// and times each command on the page.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { runSuite } from "./workloads.mjs";

export async function runBrowser({ config, hashes, base }, name) {
	// A fresh profile on disk, not an incognito context: an incognito cache doesn't keep BrowserPod's
	// 33 MB bpnode.wasm, so every Node start would download it again inside the timed run
	const profile = mkdtempSync(join(tmpdir(), "bench-chrome-"));
	// Visible Google Chrome, as the DevTools MCP uses, not headless (reported to run these workloads slower).
	// Playwright's launch flags stop Chrome throttling the window when it is in the background.
	const context = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: false });
	try {
		const external = watchNetwork(context, base);
		return await runSuite(name, async (files) => {
			// A new page per session: closing it ends the runtime and its workers
			const page = await context.newPage();
			try {
				page.on("pageerror", (e) => console.error(`[${name}] ${e.message}`));
				await page.goto(`${base}page.html?target=${name}`);
				await page.waitForFunction(() => window.bench);

				// Boot and copy the inputs in first: only the workloads are timed
				await page.evaluate((o) => bench.boot(o), config.targets[name]);
				for (const file of files) await page.evaluate(([f, url]) => bench.put(f, url), [file, `/build/inputs/${file}`]);
			} catch (e) {
				await page.close();
				throw e;
			}
			const run = async (cmd) => {
				const before = external.length;
				const r = await page.evaluate((c) => bench.run(c), cmd);
				return { ...r, external: (await Promise.all(external.slice(before))).filter(Boolean) };
			};
			return { run, close: () => page.close() };
		}, config, hashes);
	} finally {
		await context.close();
		rmSync(profile, { recursive: true, force: true });
	}
}

// Records every request and WebSocket frame that leaves this machine, each as a promise of its
// description. blob: and data: URLs (BrowserPod starts its workers from blobs), the local server and
// answers from Chrome's HTTP cache don't count.
function watchNetwork(context, base) {
	const external = [];
	const isExternal = (url) => /^(https?|wss?):/.test(url) && !url.startsWith(base);
	context.on("request", (r) => isExternal(r.url()) && external.push(reachedServer(r)));
	const watch = (page) =>
		page.on("websocket", (ws) => {
			if (!isExternal(ws.url())) return;
			ws.on("framesent", (f) => external.push(`ws send ${ws.url()} ${f.payload.length} B`));
			ws.on("framereceived", (f) => external.push(`ws receive ${ws.url()} ${f.payload.length} B`));
		});
	context.pages().forEach(watch);
	context.on("page", watch);
	return external;
}

// An answer from Chrome's cache received 0 bytes. A failed request still counts: something tried to leave.
async function reachedServer(request) {
	try {
		if (!(await request.response())) return request.url();
		const { responseHeadersSize, responseBodySize } = await request.sizes();
		return responseHeadersSize + responseBodySize > 0 ? request.url() : null;
	} catch {
		// Closing the browser rejects unfinished requests, and an unawaited rejection would end the whole run
		return request.url();
	}
}
