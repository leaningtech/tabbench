// `node bench.mjs [target...]`: runs the targets (all by default) and writes results/<date>.json
// (raw times) and results/<date>.md (ratio table).
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import { table } from "./lib/report.mjs";
import { startServer } from "./lib/server.mjs";
import { allWorkloads } from "./lib/workloads.mjs";
import { TARGETS } from "./targets/index.mjs";

process.chdir(import.meta.dirname);
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const config = readJson("config.json");
const hashes = readJson("build/inputs/sha256.json");
// Throws on a workload name in two sections, before any target starts
allWorkloads(config);
const selected = process.argv.slice(2);
for (const s of selected) if (!TARGETS[s]) throw new Error(`unknown target ${s}; known: ${Object.keys(TARGETS).join(", ")}`);
const names = Object.keys(TARGETS).filter((t) => !selected.length || selected.includes(t));

const server = await startServer();
const base = `http://127.0.0.1:${server.address().port}/`;
const results = {
	date: new Date().toISOString(),
	config,
	// setup.sh takes Alpine's current libstdc++ and libgcc, so the Node bundles can change between setups
	inputs: hashes,
	versions: {
		unkernel: readJson("node_modules/unkernel/package.json").version,
		browserpod: config.targets.browserpod.runtime,
		cheerpx: config.targets.cheerpx.runtime,
		chrome: execFileSync("google-chrome", ["--version"], { encoding: "utf8" }).trim().split(" ").pop(),
		playwright: readJson("node_modules/playwright/package.json").version,
		podman: execFileSync("podman", ["--version"], { encoding: "utf8" }).trim(),
		node: process.version,
	},
	hardware: {
		cpu: os.cpus()[0].model,
		threads: os.cpus().length,
		memoryGiB: Math.round(os.totalmem() / 2 ** 30),
		os: `${os.type()} ${os.release()} ${os.arch()}`,
	},
	targets: {},
};
const labels = Object.fromEntries(Object.entries(TARGETS).map(([name, t]) => [name, t.label]));
const stem = `results/${results.date.replace(/[:.]/g, "-")}`;
// A failed target is reported and skipped, so the other targets still run and are kept
for (const name of names) {
	try {
		results.targets[name] = await TARGETS[name].run({ config, hashes, base });
	} catch (e) {
		console.error(`${name} failed and is left out of the results:`, e);
		process.exitCode = 1;
	}
}
server.close();
mkdirSync("results", { recursive: true });
writeFileSync(`${stem}.json`, JSON.stringify(results, null, 2) + "\n");
// The table needs native: every ratio is to native's median
const md = table(results, labels);
if (md) writeFileSync(`${stem}.md`, md);
console.log(md);
console.error(`wrote ${stem}.json${md ? ` and ${stem}.md` : ", and no ratio table: native did not run"}`);
