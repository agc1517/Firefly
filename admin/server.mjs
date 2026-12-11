import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { marked } from "marked";
import sanitizeHtml from "sanitize-html";
import { motionPhotoCoverId } from "../src/utils/motion-photo.mjs";
import { configCategories, configModules } from "./config-catalog.mjs";
import { motionPhotoLimit } from "./motion-photo.mjs";
import { createPublisher } from "./release.mjs";
import {
	audioLimit,
	changeAlbumPhotos,
	changePostTaxonomy,
	deleteFile,
	getAlbumPhoto,
	getAlbumPhotos,
	getAlbums,
	getConfig,
	getDocument,
	getMedia,
	getMotionPhotoCover,
	getOverview,
	getPostTaxonomy,
	inspectPostProperties,
	listFiles,
	RequestError,
	saveAlbum,
	saveAlbumPhoto,
	saveConfig,
	saveDocument,
	saveMedia,
	saveMotionPhoto,
	uploadAudio,
	uploadLimit,
} from "./workspace.mjs";

const appRoot = fileURLToPath(new URL("..", import.meta.url));
const workspace = await realpath(process.env.FIREFLY_WORKSPACE || appRoot);
const host = process.env.FIREFLY_ADMIN_HOST || "127.0.0.1";
const port = Number(process.env.FIREFLY_ADMIN_PORT || "4322");
const origin = new URL(
	process.env.FIREFLY_ADMIN_ORIGIN || `http://127.0.0.1:${port}`,
).origin;
const secure = origin.startsWith("https:");
const loopback =
	host === "127.0.0.1" && new URL(origin).hostname === "127.0.0.1";
if (!secure && !loopback) {
	throw new Error(
		"A network-accessible admin requires an HTTPS FIREFLY_ADMIN_ORIGIN",
	);
}
const configuredPassword = process.env.FIREFLY_ADMIN_PASSWORD ?? "";
const minimumPasswordLength = 8;
const interactive =
	loopback && !secure && process.stdin.isTTY && process.stderr.isTTY;
const password =
	configuredPassword.length < minimumPasswordLength && interactive
		? await promptForPassword()
		: configuredPassword;
if (password === null) process.exit(130);
if (password.length < minimumPasswordLength) {
	console.error(
		`请设置至少 ${minimumPasswordLength} 个字符的 FIREFLY_ADMIN_PASSWORD 后再启动后台。`,
	);
	process.exit(1);
}
const passwordHash = createHash("sha256").update(password).digest();
const cookieName = secure ? "__Host-firefly_admin" : "firefly_admin";
const sessionLength = 8 * 60 * 60;
const sessions = new Map();
let loginFailures = { count: 0, until: 0 };
let writing = false;
const publisher = await createPublisher(
	workspace,
	path.resolve(
		process.env.FIREFLY_PUBLISH_DIR ?? path.join(workspace, ".firefly-publish"),
	),
);

const staticFiles = new Map([
	["/", ["admin/public/index.html", "text/html; charset=utf-8"]],
	["/style.css", ["admin/public/style.css", "text/css; charset=utf-8"]],
	["/app.js", ["admin/public/app.js", "text/javascript; charset=utf-8"]],
	["/ui.js", ["admin/public/ui.js", "text/javascript; charset=utf-8"]],
	["/drafts.js", ["admin/public/drafts.js", "text/javascript; charset=utf-8"]],
	[
		"/post-properties.js",
		["admin/public/post-properties.js", "text/javascript; charset=utf-8"],
	],
	[
		"/post-taxonomy.js",
		["admin/public/post-taxonomy.js", "text/javascript; charset=utf-8"],
	],
	[
		"/markdown-editor.js",
		["admin/public/markdown-editor.js", "text/javascript; charset=utf-8"],
	],
	[
		"/gallery.js",
		["admin/public/gallery.js", "text/javascript; charset=utf-8"],
	],
	[
		"/media-picker.js",
		["admin/public/media-picker.js", "text/javascript; charset=utf-8"],
	],
	[
		"/banner.avif",
		["src/assets/images/DesktopWallpaper/d1.avif", "image/avif"],
	],
]);
const iconPaths = [
	"public/favicon/yosora-32.png",
	"public/favicon/firefly-32.png",
	"public/favicon/favicon-light-32.png",
];

function promptForPassword() {
	return new Promise((resolve) => {
		const terminal = createInterface({
			input: process.stdin,
			output: new Writable({
				write(_chunk, _encoding, done) {
					done();
				},
			}),
			terminal: true,
			historySize: 0,
		});
		terminal.once("close", () => resolve(null));
		function ask() {
			process.stderr.write(
				`设置本次启动的管理密码（至少 ${minimumPasswordLength} 个字符）: `,
			);
			terminal.question("", (value) => {
				process.stderr.write("\n");
				if (value.length < minimumPasswordLength) {
					process.stderr.write("密码长度不足，请重新输入。\n");
					ask();
					return;
				}
				resolve(value);
				terminal.close();
			});
		}
		ask();
	});
}

function json(response, value, code = 200) {
	response.writeHead(code, {
		"Content-Type": "application/json; charset=utf-8",
	});
	response.end(JSON.stringify(value));
}
function binary(response, data, type) {
	response.writeHead(200, {
		"Content-Type": type,
		"Content-Length": data.length,
	});
	response.end(data);
}
function sessionCookie(value, lifetime) {
	return (
		cookieName +
		"=" +
		value +
		"; Path=/; HttpOnly; SameSite=Strict; Max-Age=" +
		lifetime +
		(secure ? "; Secure" : "")
	);
}
function token(request) {
	return request.headers.cookie
		?.split(";")
		.map((item) => item.trim())
		.find((item) => item.startsWith(`${cookieName}=`))
		?.slice(cookieName.length + 1);
}

async function body(request, limit, media = false) {
	const contentType = request.headers["content-type"]?.split(";")[0];
	if (
		contentType !== (media ? "application/octet-stream" : "application/json")
	) {
		throw new RequestError(415, "请求格式不受支持。");
	}
	if (Number(request.headers["content-length"]) > limit) {
		request.resume();
		throw new RequestError(413, "文件超过上传限制。");
	}
	const chunks = [];
	let length = 0;
	for await (const chunk of request.iterator({ destroyOnReturn: false })) {
		length += chunk.length;
		if (length > limit) {
			request.resume();
			throw new RequestError(413, "文件超过上传限制。");
		}
		chunks.push(chunk);
	}
	const raw = Buffer.concat(chunks);
	if (media) return raw;
	try {
		const parsed = JSON.parse(raw);
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
			throw new Error("Not an object");
		return parsed;
	} catch {
		throw new RequestError(400, "请求格式无效。");
	}
}

async function write(action) {
	if (publisher.busy || writing)
		throw new RequestError(409, "后台正在写入或发布，请稍后再试。");
	writing = true;
	try {
		const result = await action();
		await publisher.markDirty().catch(console.error);
		return result;
	} finally {
		writing = false;
	}
}

function markdownPreview(content) {
	if (
		typeof content !== "string" ||
		Buffer.byteLength(content) > 2 * 1024 * 1024
	)
		throw new RequestError(400, "Markdown 内容最多支持 2 MB。");
	return sanitizeHtml(marked.parse(content), {
		allowedTags: [
			...sanitizeHtml.defaults.allowedTags,
			"img",
			"del",
			"s",
			"input",
		],
		allowedAttributes: {
			a: ["href", "title", "target", "rel"],
			img: ["src", "alt", "title", "loading"],
			input: ["type", "checked", "disabled"],
		},
		allowedSchemes: ["http", "https", "mailto"],
		allowProtocolRelative: false,
		transformTags: {
			a: sanitizeHtml.simpleTransform("a", {
				target: "_blank",
				rel: "noopener noreferrer",
			}),
			input: (_, attributes) => ({
				tagName: "input",
				attribs: {
					type: "checkbox",
					disabled: "",
					...(Object.hasOwn(attributes, "checked") && { checked: "" }),
				},
			}),
			img: (_, attributes) => {
				const src = attributes.src ?? "";
				const motion = motionPhotoCoverId(src);
				if (motion) attributes.src = `/api/motion-photo?id=${motion}`;
				else if (src.startsWith("/assets/uploads/")) {
					try {
						attributes.src = `/api/media?${new URLSearchParams({ name: decodeURIComponent(src.slice(16)) })}`;
					} catch {
						delete attributes.src;
					}
				} else if (!/^https:\/\//i.test(src)) delete attributes.src;
				return { tagName: "img", attribs: { ...attributes, loading: "lazy" } };
			},
		},
	});
}

async function serve(request, response) {
	const target = new URL(request.url, origin);
	const { pathname } = target;
	const method = request.method;
	if (method !== "GET" && request.headers.origin !== origin) {
		throw new RequestError(403, "请从管理页面发起操作。");
	}

	if (method === "GET" && staticFiles.has(pathname)) {
		const [file, type] = staticFiles.get(pathname);
		const base = file.startsWith("admin/") ? appRoot : workspace;
		const data = await readFile(path.join(base, file)).catch((error) => {
			if (error.code === "ENOENT") throw new RequestError(404, "找不到资源。");
			throw error;
		});
		return binary(response, data, type);
	}
	if (method === "GET" && pathname === "/favicon.png") {
		for (const file of iconPaths) {
			const data = await readFile(path.join(workspace, file)).catch((error) => {
				if (error.code !== "ENOENT") throw error;
			});
			if (data) return binary(response, data, "image/png");
		}
		throw new RequestError(404, "找不到资源。");
	}

	const session = token(request);
	const active = (sessions.get(session) ?? 0) > Date.now();
	if (method === "GET" && pathname === "/api/session") {
		return json(response, { active });
	}
	if (method === "POST" && pathname === "/api/session") {
		const data = await body(request, 8192);
		const now = Date.now();
		if (loginFailures.until < now)
			loginFailures = { count: 0, until: now + 60_000 };
		if (loginFailures.count >= 10)
			throw new RequestError(429, "尝试次数过多，请稍后再试。");
		const supplied = createHash("sha256")
			.update(typeof data.password === "string" ? data.password : "")
			.digest();
		if (!timingSafeEqual(supplied, passwordHash)) {
			loginFailures.count++;
			throw new RequestError(401, "管理密码不正确。");
		}
		for (const [id, expiry] of sessions) {
			if (expiry <= now) sessions.delete(id);
		}
		if (sessions.size >= 100) sessions.delete(sessions.keys().next().value);
		sessions.delete(session);
		const newToken = randomBytes(32).toString("base64url");
		sessions.set(newToken, now + sessionLength * 1000);
		response.setHeader("Set-Cookie", sessionCookie(newToken, sessionLength));
		return json(response, { active: true });
	}
	if (!active) {
		sessions.delete(session);
		throw new RequestError(401, "请先登录。");
	}
	if (method === "DELETE" && pathname === "/api/session") {
		sessions.delete(session);
		response.setHeader("Set-Cookie", sessionCookie("", 0));
		return json(response, { active: false });
	}

	if (pathname === "/api/overview" && method === "GET") {
		return json(
			response,
			await getOverview(workspace, await publisher.status()),
		);
	}
	if (pathname === "/api/config-modules" && method === "GET") {
		return json(response, {
			categories: configCategories,
			modules: configModules,
		});
	}
	if (pathname === "/api/markdown-preview" && method === "POST") {
		const { content } = await body(request, 5 * 1024 * 1024);
		return json(response, { html: markdownPreview(content) });
	}
	if (pathname === "/api/post-properties" && method === "POST") {
		return json(
			response,
			inspectPostProperties(await body(request, 5 * 1024 * 1024)),
		);
	}
	if (pathname === "/api/post-taxonomy" && method === "GET") {
		return json(
			response,
			await getPostTaxonomy(workspace, target.searchParams.has("options")),
		);
	}
	if (pathname === "/api/post-taxonomy" && method === "PUT") {
		const data = await body(request, 5 * 1024 * 1024);
		return json(
			response,
			await write(() => changePostTaxonomy(workspace, data)),
		);
	}
	const album = target.searchParams.get("album");
	if (pathname === "/api/motion-photo" && method === "POST") {
		const data = await body(request, motionPhotoLimit, true);
		return json(
			response,
			await write(() => saveMotionPhoto(workspace, data, album)),
			201,
		);
	}
	if (pathname === "/api/motion-photo" && method === "GET") {
		return binary(
			response,
			await getMotionPhotoCover(workspace, target.searchParams.get("id")),
			"image/jpeg",
		);
	}
	if (pathname === "/api/albums" && method === "GET") {
		return json(response, await getAlbums(workspace));
	}
	if (pathname === "/api/albums" && method === "PUT") {
		const data = await body(request, 128 * 1024);
		return json(response, await write(() => saveAlbum(workspace, album, data)));
	}
	if (pathname === "/api/album-photos" && method === "GET") {
		return json(response, await getAlbumPhotos(workspace, album));
	}
	if (pathname === "/api/album-photos" && method === "PUT") {
		const data = await body(request, 8192);
		await write(() => changeAlbumPhotos(workspace, album, data));
		return json(response, { saved: true });
	}
	if (pathname === "/api/album-photo") {
		const name = target.searchParams.get("name");
		if (method === "GET") {
			const data = await getAlbumPhoto(
				workspace,
				album,
				name,
				target.searchParams.get("thumb") === "1",
			);
			return binary(response, data.data, data.type);
		}
		if (method === "PUT") {
			const data = await body(request, uploadLimit, true);
			await write(() => saveAlbumPhoto(workspace, album, name, data));
			return json(response, { saved: true });
		}
	}
	const configRoute = /^\/api\/config\/([a-z-]+)$/.exec(pathname);
	if (configRoute && method === "GET") {
		return json(response, await getConfig(workspace, configRoute[1]));
	}
	if (configRoute && method === "PUT") {
		const data = await body(request, 256 * 1024);
		return json(
			response,
			await write(() => saveConfig(workspace, configRoute[1], data)),
		);
	}

	const kind = target.searchParams.get("kind");
	const name = target.searchParams.get("name");
	if (kind === "album-photo") throw new RequestError(404, "找不到请求的资源。");
	if (pathname === "/api/files" && method === "GET") {
		return json(response, await listFiles(workspace, kind));
	}
	if (pathname === "/api/file" && method === "GET") {
		return json(response, await getDocument(workspace, kind, name));
	}
	if (pathname === "/api/file" && method === "PUT") {
		const data = await body(request, 5 * 1024 * 1024);
		return json(
			response,
			await write(() => saveDocument(workspace, kind, name, data)),
		);
	}
	if (pathname === "/api/file" && method === "DELETE") {
		const data = await body(request, 4096);
		await write(() => deleteFile(workspace, kind, name, data.revision));
		return json(response, { deleted: true });
	}
	if (pathname === "/api/media" && method === "GET") {
		const file = await getMedia(workspace, name);
		return binary(response, file.data, file.type);
	}
	if (pathname === "/api/media" && method === "PUT") {
		if (!name) throw new RequestError(400, "请填写图片名称。");
		const data = await body(request, uploadLimit, true);
		return json(
			response,
			await write(() =>
				saveMedia(
					workspace,
					name,
					data,
					target.searchParams.get("replace") === "true",
				),
			),
			201,
		);
	}
	if (pathname === "/api/audio" && method === "PUT") {
		const data = await body(request, audioLimit, true);
		return json(
			response,
			await write(() => uploadAudio(workspace, name, data)),
			201,
		);
	}
	if (pathname === "/api/publish" && method === "GET") {
		return json(response, await publisher.status());
	}
	if (pathname === "/api/publish" && method === "POST") {
		if (publisher.busy || writing)
			throw new RequestError(409, "后台正在写入或发布，请稍后再试。");
		await publisher.start();
		return json(response, await publisher.status(), 202);
	}
	throw new RequestError(404, "找不到请求的资源。");
}

const server = createServer(
	{ requestTimeout: 120_000 },
	(request, response) => {
		response.setHeader("Cache-Control", "no-store");
		response.setHeader("X-Content-Type-Options", "nosniff");
		response.setHeader("Referrer-Policy", "no-referrer");
		response.setHeader("X-Robots-Tag", "noindex, nofollow");
		response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
		response.setHeader(
			"Content-Security-Policy",
			"default-src 'self'; img-src 'self' https:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
		);
		serve(request, response).catch((error) => {
			if (error instanceof RequestError) {
				json(response, { error: error.message }, error.status);
			} else {
				console.error(error);
				json(
					response,
					{ error: "后台暂时无法处理请求，请检查服务日志。" },
					500,
				);
			}
		});
	},
);
server.listen(port, host, () => console.log(`Firefly Admin · ${origin}`));
