import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
	cp,
	lstat,
	mkdir,
	readdir,
	readFile,
	readlink,
	rename,
	rm,
	stat,
	symlink,
	writeFile,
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

export async function createPublisher(root, releaseRoot) {
	const live = path.join(releaseRoot, "current");
	const stateFile = path.join(releaseRoot, "publish-status.json");
	let job = {
		id: null,
		phase: "idle",
		started: null,
		finished: null,
		log: "",
		lastSavedAt: null,
	};

	async function persist(status) {
		await mkdir(releaseRoot, { recursive: true });
		const temporary = path.join(releaseRoot, `.publish-${randomUUID()}.json`);
		try {
			await writeFile(temporary, JSON.stringify(status), {
				flag: "wx",
				mode: 0o600,
			});
			await rename(temporary, stateFile);
		} finally {
			await rm(temporary, { force: true }).catch(console.error);
		}
	}

	try {
		const saved = JSON.parse(await readFile(stateFile, "utf8"));
		if (saved && typeof saved === "object") {
			if (
				typeof saved.id === "string" &&
				/^\d{13}-[a-f0-9-]{36}$/.test(saved.id) &&
				["building", "success", "failure"].includes(saved.phase) &&
				typeof saved.log === "string"
			) {
				job = { ...job, ...saved };
			}
			if (typeof saved.lastSavedAt === "string") {
				job.lastSavedAt = saved.lastSavedAt;
			}
		}
	} catch (error) {
		if (error.code !== "ENOENT") console.error(error);
	}
	if (job.phase === "building") {
		const active = await readlink(live).catch((error) => {
			if (error.code !== "ENOENT") console.error(error);
			return "";
		});
		const promoted = path.basename(active) === job.id;
		job.phase = promoted ? "success" : "failure";
		job.finished = new Date().toISOString();
		append(
			promoted
				? "\n管理后台重启，已确认该版本已上线。\n"
				: "\n管理后台重启，发布任务中断。请检查当前线上版本后重试。\n",
		);
		await persist(job).catch(console.error);
	}

	function append(value) {
		job.log = (job.log + value).slice(-32_000);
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
		const name = job.id;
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
			const completed = {
				...job,
				phase: promoted ? "success" : "failure",
				finished: new Date().toISOString(),
			};
			await persist(completed).catch(console.error);
			job = completed;
		}
	}

	return {
		get busy() {
			return job.phase === "building";
		},
		async start() {
			const previous = job;
			job = {
				id: `${Date.now()}-${randomUUID()}`,
				phase: "building",
				started: new Date().toISOString(),
				finished: null,
				log: "",
				lastSavedAt: previous.lastSavedAt ?? null,
			};
			try {
				await persist(job);
			} catch (error) {
				job = previous;
				throw error;
			}
			void publish();
		},
		async markDirty() {
			job = { ...job, lastSavedAt: new Date().toISOString() };
			await persist(job);
		},
		async status() {
			const active = await stat(path.join(live, "index.html")).catch(
				(error) => {
					if (error.code !== "ENOENT") throw error;
					return null;
				},
			);
			const publishedAt = active?.mtime.toISOString() ?? null;
			const lastSavedAt = job.lastSavedAt ?? null;
			const hasPendingChanges = Boolean(
				lastSavedAt && (!publishedAt || lastSavedAt > publishedAt),
			);
			return {
				id: job.id,
				phase: job.phase,
				started: job.started,
				finished: job.finished,
				log: stripVTControlCharacters(job.log),
				publishedAt,
				lastSavedAt,
				hasPendingChanges,
			};
		},
	};
}
