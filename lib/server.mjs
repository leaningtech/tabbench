// Local static server for the browser targets. It sends COOP/COEP, since the SDKs need
// SharedArrayBuffer, and answers range requests, since unkernel and CheerpX read their disk images
// lazily. CheerpX also requires Last-Modified (or ETag) on them.
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

// URL prefix → directory, relative to the repository
const ROOTS = {
	"/targets/": "targets/",
	"/build/": "build/",
	"/unkernel/": "node_modules/unkernel/dist/",
	"/": "lib/",
};
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm" };

function resolve(urlPath) {
	const prefix = Object.keys(ROOTS).find((p) => urlPath.startsWith(p));
	const rel = normalize(urlPath.slice(prefix.length) || "page.html");
	if (rel.startsWith("..")) return null;
	return join(import.meta.dirname, "..", ROOTS[prefix], rel);
}

export function startServer(port = 0) {
	const server = createServer((req, res) => {
		const file = resolve(decodeURIComponent(new URL(req.url, "http://x").pathname));
		let stat;
		try {
			stat = file && statSync(file);
		} catch {}
		if (!stat?.isFile()) return res.writeHead(404).end();
		const { size } = stat;
		const headers = {
			"Cross-Origin-Opener-Policy": "same-origin",
			"Cross-Origin-Embedder-Policy": "require-corp",
			"Cross-Origin-Resource-Policy": "same-origin",
			"Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
			"Accept-Ranges": "bytes",
			"Last-Modified": stat.mtime.toUTCString(),
			"Cache-Control": "no-cache",
		};
		const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
		if (range) {
			const start = Number(range[1]);
			const end = Math.min(range[2] ? Number(range[2]) : size - 1, size - 1);
			if (start > end) return res.writeHead(416, { "Content-Range": `bytes */${size}` }).end();
			res.writeHead(206, { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": end - start + 1 });
			return createReadStream(file, { start, end }).pipe(res);
		}
		res.writeHead(200, { ...headers, "Content-Length": size });
		if (req.method === "HEAD") return res.end();
		createReadStream(file).pipe(res);
	});
	return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok(server)));
}
