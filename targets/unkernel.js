// unkernel, run in the page: the Linux kernel compiled to Wasm, running unmodified arm64 Alpine
// binaries on an emulated CPU. The SDK and the Alpine image come from the local server.
import { createKernel } from "/unkernel/web.mjs";

let vm;

export async function boot({ distro, cpus }) {
	// Several CPUs need the kernel in a worker. No `net` option: the guest has no network interface.
	vm = await createKernel({ distro: new URL(distro, location.href).href, cpus, worker: true });
	// The SDK falls back to one CPU silently
	const got = (await vm.stats()).cpus;
	if (got !== cpus) throw new Error(`unkernel booted ${got} CPUs, not ${cpus}`);
}

export async function put(name, bytes) {
	const { exitCode } = await vm.exec("sh", ["-c", 'cat > "$1"', "sh", name], { input: bytes });
	if (exitCode !== 0) throw new Error(`put ${name}: exit ${exitCode}`);
}

// exec() runs as the distro's `user` in /home/user, where put() wrote the inputs
export async function run(cmd) {
	const { stdout, stderr, exitCode } = await vm.exec("busybox", ["sh", "-c", cmd]);
	return { code: exitCode, output: stdout + stderr };
}
