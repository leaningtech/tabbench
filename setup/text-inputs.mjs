// Generates the text inputs into build/inputs/, then records the SHA-256 of every file there
// (including the bundles setup.sh put there) in build/inputs/sha256.json. Run by setup.sh.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

// mulberry32: fixed seed, so every machine generates byte-identical inputs
function rng(seed) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

// Lines of random lowercase words: sortable, and compressible like real text
function text(bytes, seed) {
	const rand = rng(seed);
	const out = Buffer.alloc(bytes);
	let i = 0;
	while (i < bytes) {
		const words = 1 + Math.floor(rand() * 8);
		for (let w = 0; w < words && i < bytes; w++) {
			if (w) out[i++] = 32;
			const len = 3 + Math.floor(rand() * 8);
			for (let c = 0; c < len && i < bytes; c++) out[i++] = 97 + Math.floor(rand() * 26);
		}
		if (i < bytes) out[i++] = 10;
	}
	out[bytes - 1] = 10;
	return out;
}

const INPUTS = {
	"lines.txt": () => text(40_000_000, 1),
	"data.txt": () => text(50_000_000, 2),
};

mkdirSync("build/inputs", { recursive: true });
for (const [name, make] of Object.entries(INPUTS)) writeFileSync(`build/inputs/${name}`, make());
const hashes = {};
for (const name of readdirSync("build/inputs").filter((f) => f !== "sha256.json").sort()) {
	hashes[name] = createHash("sha256").update(readFileSync(`build/inputs/${name}`)).digest("hex");
	console.log(name, hashes[name]);
}
writeFileSync("build/inputs/sha256.json", JSON.stringify(hashes, null, 2) + "\n");
