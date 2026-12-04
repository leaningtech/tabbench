// Turns a run's results into the ratio table written to results/<date>.md
function median(xs) {
	const s = [...xs].sort((a, b) => a - b);
	const mid = s.length >> 1;
	return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Each run as a ratio to native's median: the median, then the lowest and highest in small type
function ratio(runs, nativeRuns) {
	const base = median(nativeRuns);
	const r = runs.map((x) => x / base);
	return `${median(r).toFixed(1)}×<sub> ${Math.min(...r).toFixed(1)}–${Math.max(...r).toFixed(1)}</sub>`;
}

// Ratios only: absolute times stay in the results JSON. Native is the base of every ratio, so it gets no
// column of its own. One table per section that has workloads, headed by the section's name only when
// there is more than one; inside it, a row per workload under its group (`group` in config.json), in
// the order the groups first appear. `groups` defaults to the results' own config.
export function table({ config, targets }, labels, groups = config) {
	if (!targets.native) return "";
	const names = Object.keys(targets).filter((t) => t !== "native");
	const row = (cells) => `| ${cells.join(" | ")} |`;
	const groupOf = (w) => Object.values(groups.sections).find((s) => Object.hasOwn(s, w))?.[w].group;
	const lines = [`Ratio to native: median of ${config.runs} runs, with the lowest and highest after it. Lower is faster.`];
	const sections = Object.entries(config.sections).filter(([, workloads]) => Object.keys(workloads).length);
	for (const [section, workloads] of sections) {
		if (sections.length > 1) lines.push("", `## ${section}`);
		lines.push("", row(["Workload", ...names.map((t) => labels[t])]), row([":---", ...names.map(() => "---:")]));
		const byGroup = new Map();
		for (const w of Object.keys(workloads)) {
			const g = groupOf(w) ?? "";
			if (!byGroup.has(g)) byGroup.set(g, []);
			byGroup.get(g).push(w);
		}
		for (const [group, list] of byGroup) {
			if (group) lines.push(row([`**${group}**`, ...names.map(() => "")]));
			for (const w of list) {
				const native = targets.native.workloads[w].map((r) => r.ms);
				const cell = (t) => {
					const runs = targets[t].workloads[w];
					if (!runs) return "n/a";
					return ratio(runs.map((r) => r.ms), native) + (runs.some((r) => r.external?.length) ? " [network]" : "");
				};
				lines.push(row([w, ...names.map(cell)]));
			}
		}
	}
	return lines.join("\n") + "\n";
}
