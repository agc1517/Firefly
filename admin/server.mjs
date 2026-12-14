import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readdir, readFile, realpath } from "node:fs/promises";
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
	getSavedLocations,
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
const locationService = new URL(
	process.env.FIREFLY_NOMINATIM_URL || "https://nominatim.openstreetmap.org/",
);
if (
	locationService.protocol !== "https:" ||
	locationService.username ||
	locationService.password
)
	throw new Error(
		"FIREFLY_NOMINATIM_URL must be an HTTPS URL without credentials",
	);
const locationCache = new Map();
let nextLocationRequest = 0;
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
		"/location-weather.js",
		["admin/public/location-weather.js", "text/javascript; charset=utf-8"],
	],
]);
const bannerDir = "src/assets/images/DesktopWallpaper";
const bannerTypes = {
	".avif": "image/avif",
	".webp": "image/webp",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".png": "image/png",
};
const fallbackBannerSvg = Buffer.from(
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f172a"/><stop offset="100%" stop-color="#1e293b"/></linearGradient></defs><rect width="1200" height="320" fill="url(#g)"/></svg>',
);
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

function mapWmoWeatherCode(code, isDay = 1) {
	if (!Number.isFinite(code)) return "";
	if (code === 0) return isDay === 0 ? "clear-night" : "sunny";
	if (code === 1 || code === 2)
		return isDay === 0 ? "clear-night" : "partly-cloudy";
	if (code === 3) return "cloudy";
	if (code === 45 || code === 48) return "fog";
	if ((code >= 51 && code <= 63) || code === 80 || code === 81)
		return "light-rain";
	if (code === 65 || code === 66 || code === 67 || code === 82)
		return "heavy-rain";
	if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
	if (code >= 95) return "thunderstorm";
	return "partly-cloudy";
}

async function fetchCurrentWeather(lat, lon) {
	try {
		const endpoint = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=weather_code,temperature_2m,is_day`;
		const res = await fetch(endpoint, {
			headers: { Accept: "application/json" },
			signal: AbortSignal.timeout(3800),
		});
		if (!res.ok) return null;
		const payload = await res.json();
		const current = payload?.current;
		if (!current) return null;
		const weather = mapWmoWeatherCode(
			current.weather_code,
			current.is_day ?? 1,
		);
		const temperature = Number.isFinite(current.temperature_2m)
			? Math.round(current.temperature_2m)
			: null;
		return weather ? { weather, temperature } : null;
	} catch {
		return null;
	}
}

async function geocode(route, params) {
	const endpoint = new URL(locationService);
	endpoint.pathname = `${endpoint.pathname.replace(/\/$/, "")}/${route}`;
	endpoint.search = new URLSearchParams({
		format: "jsonv2",
		addressdetails: "1",
		"accept-language": "zh-CN",
		...params,
	});
	const key = endpoint.href;
	const now = Date.now();
	const cached = locationCache.get(key);
	if (cached?.expires > now) return cached.result;
	if (now < nextLocationRequest)
		throw new RequestError(429, "地点查询过快，请稍后重试。");
	nextLocationRequest = now + 1000;
	if (locationCache.size >= 128 && !locationCache.has(key))
		locationCache.delete(locationCache.keys().next().value);
	const result = fetch(endpoint, {
		headers: {
			Accept: "application/json",
			"User-Agent": "FireflyBlogAdmin/1.0 (LocationPicker)",
		},
		signal: AbortSignal.timeout(5000),
	})
		.then((response) => {
			if (!response.ok) throw new Error("Location service unavailable");
			return response.json();
		})
		.catch(() => {
			locationCache.delete(key);
			throw new RequestError(502, "在线地点查询暂时不可用，可直接手动输入。");
		});
	locationCache.set(key, { expires: now + 10 * 60_000, result });
	return result;
}

function cleanPlacePart(value) {
	return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function buildPlaceCandidates(address = {}, fallbackDisplay = "") {
	const province = cleanPlacePart(address.state || address.province);
	const city = cleanPlacePart(
		address.city || address.town || address.municipality || address.county,
	);
	const district = cleanPlacePart(
		address.city_district ||
			address.district ||
			address.borough ||
			address.suburb,
	);
	const spot = cleanPlacePart(
		address.Name ||
			address.amenity ||
			address.tourism ||
			address.neighbourhood ||
			address.quarter ||
			address.road,
	);
	const candidates = [];
	const push = (text) => {
		const clean = cleanPlacePart(text);
		if (clean && clean.length <= 120 && !candidates.includes(clean)) {
			candidates.push(clean);
		}
	};
	if (city && district && city !== district) push(`${city} · ${district}`);
	if (city) push(city);
	if (province && city && province !== city) push(`${province} · ${city}`);
	if (city && district && spot && spot !== district)
		push(`${city} · ${district} · ${spot}`);
	else if (city && spot && spot !== city) push(`${city} · ${spot}`);
	if (province && !city) push(province);
	if (!candidates.length && fallbackDisplay) {
		const short = fallbackDisplay
			.split(/[,，]/)
			.map((s) => s.trim())
			.filter(Boolean)
			.slice(0, 2)
			.join(" · ");
		push(short);
	}
	return candidates;
}

async function lookupLocation(root, searchParams) {
	if (searchParams.get("history") === "1") {
		return { history: await getSavedLocations(root) };
	}
	const query = searchParams.get("q")?.trim();
	if (query) {
		if (query.length > 120)
			throw new RequestError(400, "搜索关键词不能超过 120 个字符。");
		const items = await geocode("search", { limit: "6", q: query });
		const results = [];
		const seen = new Set();
		for (const item of Array.isArray(items) ? items : []) {
			const cands = buildPlaceCandidates(
				{ ...item.address, Name: item.name },
				item.display_name,
			);
			const primary = cands[0] || cleanPlacePart(item.name);
			if (!primary || seen.has(primary)) continue;
			seen.add(primary);
			results.push({
				label: primary,
				detail: cleanPlacePart(item.display_name),
			});
		}
		return { results };
	}

	const rawLat = searchParams.get("lat")?.trim();
	const rawLon = searchParams.get("lon")?.trim();
	const lat = Number(rawLat);
	const lon = Number(rawLon);
	if (
		!rawLat ||
		!rawLon ||
		!Number.isFinite(lat) ||
		!Number.isFinite(lon) ||
		lat < -90 ||
		lat > 90 ||
		lon < -180 ||
		lon > 180
	) {
		throw new RequestError(400, "定位坐标参数无效。");
	}
	const coords = { lat: lat.toFixed(2), lon: lon.toFixed(2) };
	const [geo, weatherInfo] = await Promise.all([
		geocode("reverse", { ...coords, zoom: "10" }).catch(() => null),
		fetchCurrentWeather(coords.lat, coords.lon),
	]);
	const candidates = geo ? buildPlaceCandidates(geo.address) : [];
	return {
		candidates,
		...(weatherInfo && { weatherInfo }),
	};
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

const calloutTitles = {
	note: "提示",
	tip: "技巧",
	important: "重要",
	warning: "注意",
	caution: "警告",
};

function markdownPreview(content) {
	if (
		typeof content !== "string" ||
		Buffer.byteLength(content) > 2 * 1024 * 1024
	)
		throw new RequestError(400, "Markdown 内容最多支持 2 MB。");
	const clean = sanitizeHtml(marked.parse(content), {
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
						const name = src
							.slice(16)
							.split("/")
							.map(decodeURIComponent)
							.join("/");
						attributes.src = `/api/media?${new URLSearchParams({ name })}`;
					} catch {
						delete attributes.src;
					}
				} else if (src.startsWith("/gallery/")) {
					try {
						const [, , albumId, photoName, ...rest] = src
							.split("/")
							.map(decodeURIComponent);
						if (albumId && photoName && !rest.length) {
							attributes.src = `/api/album-photo?${new URLSearchParams({ album: albumId, name: photoName })}`;
						} else {
							delete attributes.src;
						}
					} catch {
						delete attributes.src;
					}
				} else if (!/^https:\/\//i.test(src)) delete attributes.src;
				return { tagName: "img", attribs: { ...attributes, loading: "lazy" } };
			},
		},
	});
	return clean.replace(
		/<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]+([^\r\n<]*))?(?:\r?\n|<br\s*\/?>)?([\s\S]*?)<\/blockquote>/gi,
		(_, rawType, customTitle, inner) => {
			const kind = rawType.toLowerCase();
			const title =
				(customTitle ?? "").trim() || calloutTitles[kind] || rawType;
			const bodyHtml = inner.trim();
			const wrappedBody =
				!bodyHtml || bodyHtml === "</p>"
					? ""
					: bodyHtml.startsWith("</p>")
						? bodyHtml.slice(4)
						: `<p>${bodyHtml}`;
			return `<div class="md-callout md-callout-${kind}"><p class="md-callout-title">${title}</p>${wrappedBody}</div>`;
		},
	);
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
	if (method === "GET" && pathname === "/banner.avif") {
		const preferred = await readFile(
			path.join(workspace, bannerDir, "d1.avif"),
		).catch((error) => {
			if (error.code !== "ENOENT") throw error;
		});
		if (preferred) return binary(response, preferred, "image/avif");
		const entries = await readdir(path.join(workspace, bannerDir)).catch(
			() => [],
		);
		for (const entry of entries.sort()) {
			const ext = path.extname(entry).toLowerCase();
			if (!Object.hasOwn(bannerTypes, ext)) continue;
			const data = await readFile(path.join(workspace, bannerDir, entry)).catch(
				() => null,
			);
			if (data) return binary(response, data, bannerTypes[ext]);
		}
		return binary(response, fallbackBannerSvg, "image/svg+xml");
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
	if (pathname === "/api/location-lookup" && method === "GET") {
		return json(response, await lookupLocation(workspace, target.searchParams));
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
			"default-src 'self'; connect-src 'self' https://ipwho.is; img-src 'self' https:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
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
