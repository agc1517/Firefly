import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
	cp,
	lstat,
	mkdir,
	readdir,
	readlink,
	rename,
	rm,
	stat,
	symlink,
} from "node:fs/promises";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";
import { repairDynamicPublished } from "./workspace.mjs";

async function verifyOutput(directory) {
	if (!(await lstat(directory)).isDirectory())
		throw new Error("Build output is not a directory");
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		if (entry.isDirectory()) {
			await verifyOutput(path.join(directory, entry.name));
		} else if (!entry.isFile()) {
			throw new Error(
				`Build output contains a non-regular file: ${entry.name}`,
			);
		}
	}
}

async function switchRelease(root, name) {
	const live = path.join(root, "current");
	const next = path.join(root, `.next-${randomUUID()}`);
	const relative = path.join("versions", name);
	try {
		if (process.platform !== "win32") {
			await symlink(relative, next, "dir");
			await rename(next, live);
			return;
		}
		// Windows uses junctions, which need a temporary name when replacing a link.
		const old = path.join(root, `.previous-${randomUUID()}`);
		let hadLive = false;
		await symlink(path.join(root, relative), next, "junction");
		try {
			await readlink(live);
			await rename(live, old);
			hadLive = true;
		} catch (error) {
			if (error.code !== "ENOENT") throw error;
		}
		try {
			await rename(next, live);
		} catch (error) {
			if (hadLive) await rename(old, live);
			throw error;
		}
		if (hadLive)
			await rm(old, { recursive: true, force: true }).catch(console.error);
	} finally {
		await rm(next, { recursive: true, force: true }).catch(console.error);
	}
}

async function prune(versions, current, previous) {
	for (const entry of await readdir(versions, { withFileTypes: true })) {
		if (
			entry.isDirectory() &&
			/^\d{13}-[a-f0-9-]{36}$/.test(entry.name) &&
			entry.name !== current &&
			entry.name !== previous
		) {
			await rm(path.join(versions, entry.name), {
				recursive: true,
				force: true,
			});
		}
	}
}

export function createPublisher(root, releaseRoot) {
	let log = "";
	let phase = "idle";
	let started = null;
	let finished = null;
	const live = path.join(releaseRoot, "current");

	function append(value) {
		log = (log + value).slice(-32_000);
	}

	function build() {
		const { FIREFLY_ADMIN_PASSWORD, ...env } = process.env;
		const windows = process.platform === "win32";
		const executable = windows ? process.env.ComSpec || "cmd.exe" : "pnpm";
		const args = windows ? ["/d", "/c", "pnpm", "build"] : ["build"];
		return new Promise((resolve, reject) => {
			const child = spawn(executable, args, {
				cwd: root,
				env,
				windowsHide: true,
				stdio: ["ignore", "pipe", "pipe"],
			});
			for (const stream of [child.stdout, child.stderr]) {
				stream.setEncoding("utf8").on("data", append);
			}
			child.once("error", reject);
			child.once("close", (code, signal) => {
				if (code === 0) resolve();
				else reject(new Error(`pnpm build: ${signal || code}`));
			});
		});
	}

	async function publish() {
		const versions = path.join(releaseRoot, "versions");
		const name = `${Date.now()}-${randomUUID()}`;
		const staged = path.join(versions, name);
		let promoted = false;
		try {
			await repairDynamicPublished(root, (name) => {
				append(`已补齐说说 ${name} 的发布时间。\n`);
			});
			await build();
			const output = path.join(root, "dist");
			await verifyOutput(output);
			if (!(await lstat(path.join(output, "index.html"))).isFile())
				throw new Error("Build output is missing index.html");
			await mkdir(versions, { recursive: true });
			const previous = await readlink(live).then(
				(link) => path.basename(link),
				(error) => {
					if (error.code === "ENOENT") return null;
					throw error;
				},
			);
			await cp(output, staged, {
				recursive: true,
				errorOnExist: true,
				force: false,
			});
			await switchRelease(releaseRoot, name);
			promoted = true;
			append("\n已发布到线上目录。\n");
			await prune(versions, name, previous).catch(console.error);
		} catch (error) {
			append(`\n发布失败。请检查构建日志后重试。\n${error.message}\n`);
			if (!promoted)
				await rm(staged, { recursive: true, force: true }).catch(console.error);
		} finally {
			finished = new Date().toISOString();
			phase = promoted ? "success" : "failure";
		}
	}

	return {
		get busy() {
			return phase === "building";
		},
		start() {
			phase = "building";
			started = new Date().toISOString();
			finished = null;
			log = "";
			void publish();
		},
		async status() {
			const active = await stat(path.join(live, "index.html")).catch(
				(error) => {
					if (error.code !== "ENOENT") throw error;
					return null;
				},
			);
			return {
				phase,
				started,
				finished,
				log: stripVTControlCharacters(log),
				publishedAt: active?.mtime.toISOString() ?? null,
			};
		},
	};
}
