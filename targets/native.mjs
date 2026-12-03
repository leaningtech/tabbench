// Native baseline, run from Node: the workloads in an Alpine container (podman) on this machine, with
// no network. A container is not a VM: this runs on the host's CPU and kernel, and pins the userland.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { runSuite } from "../lib/workloads.mjs";

const sh = promisify(execFile);

// Timed inside the container in microseconds, from busybox adjtimex: Alpine's busybox date has no
// sub-second clock, and timing `podman exec` from the host would add about as much as a short workload.
// It prints the command's output, then `BENCH <exit code> <microseconds>`.
const TIMED = `u() { adjtimex | awk '/tv_sec/ { s = $2 } /tv_usec/ { u = $2 } END { printf "%d%06d", s, u }'; }
s=$(u); busybox sh -c "$CMD" > /tmp/out 2>&1; c=$?; e=$(u)
cat /tmp/out; echo "BENCH $c $((e - s))"`;

export async function runNative({ config, hashes }) {
	const podman = (...args) => sh("podman", args, { maxBuffer: 1 << 26 });
	let n = 0;
	return runSuite("native", async (files) => {
		const name = `bench-native-${process.pid}-${n++}`;
		await podman("run", "-d", "--rm", "--network=none", "--name", name, "-v", `${process.cwd()}/build/inputs:/in:ro,Z`, config.targets.native.image, "sleep", "infinity");
		const close = () => podman("rm", "-f", "-t", "0", name);
		try {
			// Copied off the read-only mount, so the workloads read and write the container's own disk
			await podman("exec", name, "sh", "-c", `mkdir /work && cp ${files.map((f) => `/in/${f}`).join(" ")} /work/`);
		} catch (e) {
			await close();
			throw e;
		}
		const run = async (cmd) => {
			const { stdout } = await podman("exec", "-w", "/work", "-e", `CMD=${cmd}`, name, "busybox", "sh", "-c", TIMED);
			const [marker, code, us] = /BENCH (\d+) (\d+)\n$/.exec(stdout);
			return { ms: Number(us) / 1000, code: Number(code), output: stdout.slice(0, -marker.length) };
		};
		return { run, close };
	}, config, hashes);
}
