// BrowserPod, run in the page: programs compiled to Wasm on BrowserPod's Linux-like kernel. The
// runtime and its disk come from BrowserPod's CDN, pinned by the runtime URL in config.json.
const DIR = "/home/user";
const decoder = new TextDecoder();
let pod, terminal, output;

export async function boot({ runtime }) {
	const { BrowserPod } = await import(runtime);
	// Every guest request fails, so no workload can reach the internet
	const network = await BrowserPod.createFetchNetwork({ fetch: () => Promise.reject(new Error("offline benchmark")) });
	pod = await BrowserPod.boot({ network });
	// The buffer is a view on shared memory, which TextDecoder rejects
	terminal = await pod.createCustomTerminal({ onOutput: (buf) => (output += decoder.decode(buf.slice(), { stream: true })) });
}

export async function put(name, bytes) {
	await pod.createDirectory(DIR, { recursive: true });
	const file = await pod.createFile(`${DIR}/${name}`, "binary");
	await file.write(bytes.buffer);
	await file.close();
}

export async function run(cmd) {
	output = "";
	// BusyBox's sh, not BrowserPod's default sh (bash), so every target runs the same shell
	const code = await pod.run("busybox", ["sh", "-c", cmd], { terminal, cwd: DIR });
	return { code, output };
}
