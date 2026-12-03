// The timing loop every target shares: native calls it from Node, the browser targets through the page.

// Output checks beyond exit status 0, by workload name
const CHECKS = {
	sha256sum: (output, hashes) => output.includes(hashes["data.txt"]),
	// cpu.js's checksum for 200 rounds, the same on every runtime
	"node-cpu": (output) => output.includes("3841817951"),
};

// Every workload by name, from all the sections. Results and skips are keyed by name, so a name must be unique.
export function allWorkloads(config) {
	const all = {};
	for (const section of Object.values(config.sections))
		for (const [name, workload] of Object.entries(section)) {
			if (Object.hasOwn(all, name)) throw new Error(`workload ${name} is in more than one section`);
			all[name] = workload;
		}
	return all;
}

// Times each workload on a fresh instance of the target, so none runs on what an earlier one left
// behind. `start(files)` boots one with those inputs copied in and resolves with { run, close }, where
// `run(cmd)` resolves with { ms, code, output, ...extra }.
export async function runSuite(target, start, config, hashes) {
	// Workloads a target can't run, by name with the reason, are left out and reported as n/a
	const skip = config.targets[target].skip ?? {};
	const workloads = {};
	let versions;
	for (const [name, { cmd, inputs = [] }] of Object.entries(allWorkloads(config))) {
		if (skip[name]) {
			console.error(`${target} ${name} skipped: ${skip[name]}`);
			continue;
		}
		// The workload's inputs plus the target's own (its build of Node)
		const files = [...inputs, ...(config.targets[target].inputs ?? [])];
		const session = await start(files);
		try {
			// The preamble puts the unpacked node/ first on PATH, so native and unkernel run their own build
			const sh = (c) => session.run(`${config.preamble}; ${c}`);

			// The inputs must be byte-identical on every target, or the ratios compare different work
			const sums = files.length ? (await sh(`sha256sum ${files.join(" ")}`)).output : "";
			for (const file of files) if (!sums.includes(`${hashes[file]}  ${file}`)) throw new Error(`${target}: ${file} differs from build/inputs/${file}\n${sums}`);

			const prepared = await sh(config.prepare);
			if (prepared.code !== 0) throw new Error(`${target} prepare: exit ${prepared.code}\n${prepared.output}`);
			// What the target really ran, for the results JSON
			versions ??= (await sh("busybox | head -1; node --version")).output.trim().split(/\r?\n/);

			workloads[name] = [];
			for (let i = 0; i <= config.runs; i++) {
				const r = await sh(cmd);
				if (r.code !== 0) throw new Error(`${target} ${name}: exit ${r.code}\n${r.output}`);
				if (CHECKS[name] && !CHECKS[name](r.output, hashes)) throw new Error(`${target} ${name}: unexpected output\n${r.output}`);
				// Run 0 warms up anything the target loads or caches lazily, and is discarded
				if (i > 0) workloads[name].push(r);
				console.error(`${target} ${name} ${i ? `run ${i}` : "warm-up"}: ${Math.round(r.ms)} ms`);
			}
		} finally {
			await session.close();
		}
	}
	return { versions, workloads };
}
