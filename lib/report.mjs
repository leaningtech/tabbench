// Turns a run's results into the ratio table written to results/<date>.md
function median(xs) {
	const s = [...xs].sort((a, b) => a - b);
	const mid = s.length >> 1;
	return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Each run as a ratio to native's median, summarised as median (min–max)
function ratio(runs, nativeRuns) {
	const base = median(nativeRuns);
	const r = runs.map((x) => x / base);
	return `${median(r).toFixed(1)}× (${Math.min(...r).toFixed(1)}–${Math.max(...r).toFixed(1)})`;
}

// Ratios only: absolute times stay in the results JSON. One table per section that has workloads,
// headed by the section's name only when there is more than one.
export function table({ config, targets }, labels) {
	if (!targets.native) return "";
	const names = Object.keys(targets);
	const row = (cells) => `| ${cells.join(" | ")} |`;
	const lines = [`Ratio to native: median of ${config.runs} runs (min–max). Lower is faster.`];
	const sections = Object.entries(config.sections).filter(([, workloads]) => Object.keys(workloads).length);
	for (const [section, workloads] of sections) {
		if (sections.length > 1) lines.push("", `## ${section}`);
		lines.push("", row(["Workload", ...names.map((t) => labels[t])]), row(["---", ...names.map(() => "---")]));
		for (const w of Object.keys(workloads)) {
			const native = targets.native.workloads[w].map((r) => r.ms);
			const cell = (t) => {
				const runs = targets[t].workloads[w];
				if (!runs) return "n/a";
				return ratio(runs.map((r) => r.ms), native) + (runs.some((r) => r.external?.length) ? " [network]" : "");
			};
			lines.push(row([w, ...names.map(cell)]));
		}
		const skipped = names.flatMap((t) =>
			Object.entries(config.targets[t].skip ?? {})
				.filter(([w]) => Object.hasOwn(workloads, w))
				.map(([w, why]) => `- ${labels[t]}, ${w}: ${why}`),
		);
		if (skipped.length) lines.push("", "n/a: not run, because", ...skipped);
	}
	return lines.join("\n") + "\n";
}
