// CheerpX, run in the page: the x86 virtual machine behind WebVM, running unmodified 32-bit x86 Linux
// programs through a JIT to Wasm. The runtime comes from its CDN, pinned by the URL in config.json; the
// Alpine disk comes from the local server, with writes kept in IndexedDB.
const DIR = "/root";
const ENV = ["HOME=/root", "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"];
const decoder = new TextDecoder();
let cx, data, output;

export async function boot({ runtime, image }) {
	const CheerpX = await import(runtime);
	const disk = await CheerpX.OverlayDevice.create(
		await CheerpX.HttpBytesDevice.create(new URL(image, location.href).href),
		// A new store each boot: one store would keep the files of earlier boots in this Chrome profile
		await CheerpX.IDBDevice.create(`bench-${crypto.randomUUID()}`),
	);
	// The page hands files to the guest here; put() copies them onto the disk
	data = await CheerpX.DataDevice.create();
	// No networkInterface: the guest has no network
	cx = await CheerpX.Linux.create({
		mounts: [
			{ type: "ext2", path: "/", dev: disk },
			{ type: "dir", path: "/data", dev: data },
			{ type: "devs", path: "/dev" },
			{ type: "proc", path: "/proc" },
		],
	});
	cx.setCustomConsole((buf) => (output += decoder.decode(buf, { stream: true })), 80, 24);
}

export async function put(name, bytes) {
	await data.writeFile(`/${name}`, bytes);
	const { code, output } = await run(`cp "/data/${name}" .`);
	if (code !== 0) throw new Error(`put ${name}: exit ${code}\n${output}`);
}

export async function run(cmd) {
	output = "";
	// As root, since setup builds the image with every file owned by root
	const { status } = await cx.run("/bin/busybox", ["sh", "-c", cmd], { env: ENV, cwd: DIR, uid: 0, gid: 0 });
	return { code: status, output };
}
