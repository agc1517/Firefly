import { createHash, randomUUID } from "node:crypto";
import {
	link,
	lstat,
	mkdir,
	readdir,
	readFile,
	rename,
	rm,
	unlink,
	writeFile,
} from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import ts from "typescript";
import { advancedGroups, privateField } from "./config-catalog.mjs";

export class RequestError extends Error {
	constructor(status, message) {
		super(message);
		this.status = status;
	}
}

const collections = {
	about: { dir: "src/content/spec", extensions: [".md"], only: "about.md" },
	guestbook: {
		dir: "src/content/spec",
		extensions: [".md"],
		only: "guestbook.md",
	},
	footer: {
		dir: "src/config",
		extensions: [".html"],
		only: "FooterConfig.html",
	},
	audio: {
		dir: "public/assets/music",
		extensions: [".mp3", ".wav", ".ogg", ".m4a", ".flac"],
	},
	posts: { dir: "src/content/posts", extensions: [".md", ".mdx"] },
	dynamic: { dir: "src/content/dynamic", extensions: [".md"] },
	media: {
		dir: "public/assets/uploads",
		extensions: [".avif", ".gif", ".jpeg", ".jpg", ".png", ".webp"],
	},
};

const field = (key, label, kind = "text", options = {}) => ({
	key,
	label,
	kind,
	...options,
});

const groups = {
	site: {
		name: "站点信息",
		file: "siteConfig",
		fields: [
			field("title", "站点名称", "text", { required: true }),
			field("subtitle", "站点副标题"),
			field("site_url", "站点地址", "url", { required: true }),
			field("description", "站点描述", "textarea"),
			field("keywords", "关键词", "lines", { help: "每行填写一个关键词。" }),
			field("themeColor.rgb", "主题色（RGB）", "rgb", {
				required: true,
				help: "按红、绿、蓝填写三个 0–255 的整数。",
			}),
			field("themeColor.defaultMode", "默认配色", "select", {
				options: { system: "跟随系统", light: "浅色", dark: "深色" },
			}),
			field("card.border", "显示卡片边框"),
			field("card.followTheme", "卡片颜色跟随主题"),
		],
	},
	profile: {
		name: "作者资料",
		file: "profileConfig",
		fields: [
			field("name", "昵称", "text", { required: true }),
			field("bio", "个人签名", "textarea"),
			field("avatar", "头像地址", "image", {
				help: "可粘贴素材库地址、src 目录下的图片路径或 HTTPS 链接。",
			}),
		],
	},
	wallpaper: {
		name: "首页横幅",
		file: "backgroundWallpaper",
		fields: [
			field("mode", "壁纸模式", "select", {
				options: {
					banner: "横幅",
					fullscreen: "全屏",
					overlay: "覆盖透明",
					none: "无壁纸",
				},
			}),
			field("src.desktop", "桌面壁纸", "images", {
				help: "每行填写一张图片的地址。",
			}),
			field("src.mobile", "移动壁纸", "images", {
				help: "每行填写一张图片的地址。",
			}),
			field("common.dimOpacity", "遮罩暗度", "number", {
				min: 0,
				max: 1,
				step: 0.05,
			}),
			field("common.homeText.title", "横幅主标题"),
			field("common.homeText.subtitle", "横幅副标题", "lines", {
				help: "每行填写一句，启用打字机后会轮流展示。",
			}),
			field("common.homeText.enable", "显示横幅文字"),
			field("common.homeText.typewriter.enable", "打字机效果"),
		],
	},
	announcement: {
		name: "公告",
		file: "announcementConfig",
		fields: [
			field("title", "公告标题"),
			field("content", "公告内容", "textarea"),
			field("closable", "允许访客关闭"),
		],
	},
	friends: {
		name: "友情链接",
		file: "friendsConfig",
		variable: "friendsConfig",
		fields: [field("friends", "友链列表", "friends", { root: true })],
	},
	localmusic: {
		name: "本地歌单",
		file: "musicConfig",
		variable: "musicPlayerConfig",
		fields: [field("local.playlist", "曲目列表", "tracks")],
	},
	pages: {
		name: "页面开关",
		file: "siteConfig",
		variable: "pages",
		objectArgument: "resolvePageToggles",
		fields: [
			field("friends", "友情链接"),
			field("guestbook", "留言板"),
			field("dynamic", "说说"),
			field("projects", "项目"),
			field("gallery", "相册"),
			field("booknav", "书签导航"),
			field("bilibili", "哔哩哔哩追番"),
			field("bangumi", "番组计划"),
			field("vndb", "VNDB"),
			field("mal", "MyAnimeList"),
			field("sponsor", "打赏"),
		],
	},
	music: {
		name: "音乐",
		file: "musicConfig",
		variable: "musicPlayerConfig",
		fields: [
			field("mode", "音源", "select", {
				options: { local: "本地歌单", meting: "Meting API" },
			}),
			field("volume", "默认音量", "number", { min: 0, max: 1, step: 0.01 }),
			field("playMode", "播放模式", "select", {
				options: { list: "列表循环", one: "单曲循环", random: "随机播放" },
			}),
			field("showInNavbar", "在导航栏显示"),
			field("showInSidebar", "在侧边栏显示"),
			field("showLyrics", "显示歌词"),
			field("showFloatingLyrics", "显示悬浮歌词"),
			field("meting.server", "Meting 平台", "select", {
				options: {
					netease: "网易云音乐",
					tencent: "QQ 音乐",
					kugou: "酷狗音乐",
					xiami: "虾米音乐",
					baidu: "百度音乐",
				},
			}),
			field("meting.type", "Meting 内容类型", "select", {
				options: {
					playlist: "歌单",
					song: "单曲",
					album: "专辑",
					artist: "艺术家",
					search: "关键词搜索",
				},
			}),
			field("meting.id", "Meting ID 或关键词"),
		],
	},
};

const segmentPattern = /^[\p{L}\p{N}_-][\p{L}\p{M}\p{N}_. -]{0,119}$/u;
const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const fileLimit = 2 * 1024 * 1024;
export const uploadLimit = 12 * 1024 * 1024;
export const audioLimit = 40 * 1024 * 1024;

async function info(file) {
	try {
		return await lstat(file);
	} catch (error) {
		if (error.code === "ENOENT") return null;
		throw error;
	}
}

async function directory(root, segments, create) {
	let current = root;
	for (const segment of segments) {
		current = path.join(current, segment);
		let entry = await info(current);
		if (!entry && create) {
			await mkdir(current).catch((error) => {
				if (error.code !== "EEXIST") throw error;
			});
			entry = await info(current);
		}
		if (!entry) return null;
		if (!entry.isDirectory() || entry.isSymbolicLink()) {
			throw new RequestError(403, "此目录不能通过后台访问。");
		}
	}
	return current;
}

function getCollection(name) {
	if (!Object.hasOwn(collections, name))
		throw new RequestError(404, "找不到这个目录。");
	return collections[name];
}

function isManagedSegment(value) {
	return (
		segmentPattern.test(value) && !/[. ]$/.test(value) && !reserved.test(value)
	);
}

function fileSegments(name, collection) {
	if (typeof name !== "string" || name.length > 400) {
		throw new RequestError(400, "文件名无效。");
	}
	if (collection.only && name !== collection.only)
		throw new RequestError(404, "找不到这个页面。");
	const segments = name.split("/");
	if (
		segments.length > 8 ||
		!segments.every(isManagedSegment) ||
		!collection.extensions.includes(path.extname(name).toLowerCase())
	) {
		throw new RequestError(400, "文件名或文件类型不受支持。");
	}
	return segments;
}

async function managedFile(root, kind, name, create = false) {
	const collection = getCollection(kind);
	const segments = fileSegments(name, collection);
	const parent = await directory(
		root,
		[...collection.dir.split("/"), ...segments.slice(0, -1)],
		create,
	);
	if (!parent) throw new RequestError(404, "找不到这个文件。");
	const file = path.join(parent, segments.at(-1));
	const entry = await info(file);
	if (entry && (!entry.isFile() || entry.isSymbolicLink())) {
		throw new RequestError(403, "此文件不能通过后台访问。");
	}
	return { file, entry };
}

export function version(data) {
	return createHash("sha256").update(data).digest("hex");
}

async function saveAtomic(file, data, create, mode) {
	const temp = path.join(path.dirname(file), `.firefly-${randomUUID()}.tmp`);
	try {
		await writeFile(temp, data, { flag: "wx", mode });
		if (create) {
			await link(temp, file);
		} else {
			await rename(temp, file);
		}
	} catch (error) {
		if (error.code === "EEXIST")
			throw new RequestError(409, "同名文件已存在。");
		throw error;
	} finally {
		await rm(temp, { force: true });
	}
}

async function readText(file, entry) {
	if (!entry) throw new RequestError(404, "找不到这个文件。");
	if (entry.size > fileLimit) throw new RequestError(413, "文件超过 2 MB。");
	return readFile(file, "utf8");
}

function mediaUrl(name) {
	return `/assets/uploads/${name.split("/").map(encodeURIComponent).join("/")}`;
}

export async function listFiles(root, kind) {
	const collection = getCollection(kind);
	const base = await directory(root, collection.dir.split("/"), false);
	const files = [];
	async function list(dir, segments) {
		for (const entry of await readdir(dir, { withFileTypes: true })) {
			if (!isManagedSegment(entry.name) || entry.isSymbolicLink()) continue;
			const parts = [...segments, entry.name];
			const relative = parts.join("/");
			const absolute = path.join(dir, entry.name);
			if (entry.isDirectory() && parts.length < 8) {
				await list(absolute, parts);
			} else if (
				entry.isFile() &&
				(!collection.only || relative === collection.only) &&
				collection.extensions.includes(path.extname(entry.name).toLowerCase())
			) {
				const stat = await info(absolute);
				if (!stat?.isFile()) continue;
				files.push({
					name: relative,
					size: stat.size,
					modified: stat.mtime.toISOString(),
					...(kind === "media" && { url: mediaUrl(relative) }),
				});
			}
		}
	}
	if (base) await list(base, []);
	return files.sort(
		(a, b) =>
			b.modified.localeCompare(a.modified) ||
			a.name.localeCompare(b.name, "zh-CN"),
	);
}

export async function getDocument(root, kind, name) {
	if (kind === "media" || kind === "audio")
		throw new RequestError(400, "此文件属于素材。");
	const { file, entry } = await managedFile(root, kind, name);
	const content = await readText(file, entry);
	return {
		name,
		content,
		revision: version(content),
		readOnly: name.toLowerCase().endsWith(".mdx"),
	};
}

async function verifyRevision(file, entry, revision) {
	if (version(await readText(file, entry)) !== revision) {
		throw new RequestError(409, "文件已有新版本，请重新打开后再保存。");
	}
}

export async function saveDocument(
	root,
	kind,
	name,
	{ content, revision, create },
) {
	if (
		kind === "media" ||
		kind === "audio" ||
		typeof name !== "string" ||
		(!name.toLowerCase().endsWith(".md") && kind !== "footer")
	) {
		throw new RequestError(400, "后台支持编辑 Markdown（.md）文件。");
	}
	if (typeof content !== "string" || (!content.trim() && kind !== "footer"))
		throw new RequestError(400, "请填写文件内容。");
	if (Buffer.byteLength(content) > fileLimit)
		throw new RequestError(413, "文件超过 2 MB。");
	const { file, entry } = await managedFile(root, kind, name, create === true);
	if (create === true) {
		if (entry) throw new RequestError(409, "同名文件已存在。");
	} else {
		await verifyRevision(file, entry, revision);
	}
	await saveAtomic(file, content, create === true, entry?.mode);
	return { name, content, revision: version(content), readOnly: false };
}

const formats = {
	".avif": "heif",
	".gif": "gif",
	".jpeg": "jpeg",
	".jpg": "jpeg",
	".png": "png",
	".webp": "webp",
};
const contentTypes = {
	".avif": "image/avif",
	".gif": "image/gif",
	".jpeg": "image/jpeg",
	".jpg": "image/jpeg",
	".png": "image/png",
	".webp": "image/webp",
};

export async function saveMedia(root, name, data, replace) {
	const extension = path.extname(name).toLowerCase();
	const expected = formats[extension];
	if (!expected || !data.length)
		throw new RequestError(400, "请选择支持的图片文件。");
	const metadata = await sharp(data, { limitInputPixels: 40_000_000 })
		.metadata()
		.catch(() => null);
	if (
		metadata?.format !== expected ||
		(expected === "heif" && metadata.compression !== "av1") ||
		!metadata.width ||
		!metadata.height ||
		metadata.width * metadata.height > 40_000_000
	) {
		throw new RequestError(400, "图片损坏、像素过大或格式与文件名不一致。");
	}
	const { file, entry } = await managedFile(root, "media", name, !replace);
	if (replace && !entry) throw new RequestError(404, "找不到要替换的图片。");
	if (!replace && entry)
		throw new RequestError(409, "同名图片已存在，可以在素材库选择替换。");
	await saveAtomic(file, data, !replace, entry?.mode ?? 0o644);
	return { name, url: mediaUrl(name) };
}

export async function getMedia(root, name) {
	const { file, entry } = await managedFile(root, "media", name);
	if (!entry) throw new RequestError(404, "找不到这张图片。");
	if (entry.size > uploadLimit) throw new RequestError(413, "图片超过 12 MB。");
	return {
		data: await readFile(file),
		type: contentTypes[path.extname(name).toLowerCase()],
	};
}

export async function deleteFile(root, kind, name, revision) {
	if (getCollection(kind).only || kind === "audio")
		throw new RequestError(403, "此文件需保留在项目目录中。");
	const { file, entry } = await managedFile(root, kind, name);
	if (!entry) throw new RequestError(404, "找不到这个文件。");
	if (kind !== "media") {
		if (name.toLowerCase().endsWith(".mdx"))
			throw new RequestError(403, "MDX 只能在项目目录中维护。");
		await verifyRevision(file, entry, revision);
	}
	await unlink(file);
}

function unwrapped(node) {
	if (
		node &&
		(ts.isAsExpression(node) ||
			ts.isSatisfiesExpression(node) ||
			ts.isParenthesizedExpression(node))
	) {
		return unwrapped(node.expression);
	}
	return node;
}

function literalValue(node, depth = 0) {
	if (!node || depth > 10) return undefined;
	if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
		return node.text;
	if (ts.isNumericLiteral(node)) return Number(node.text);
	if (
		ts.isPrefixUnaryExpression(node) &&
		ts.isNumericLiteral(node.operand) &&
		(node.operator === ts.SyntaxKind.MinusToken ||
			node.operator === ts.SyntaxKind.PlusToken)
	) {
		return (
			(node.operator === ts.SyntaxKind.MinusToken ? -1 : 1) *
			Number(node.operand.text)
		);
	}
	if (node.kind === ts.SyntaxKind.NullKeyword) return null;
	if (
		node.kind === ts.SyntaxKind.TrueKeyword ||
		node.kind === ts.SyntaxKind.FalseKeyword
	) {
		return node.kind === ts.SyntaxKind.TrueKeyword;
	}
	if (ts.isArrayLiteralExpression(node)) {
		const values = node.elements.map((element) =>
			literalValue(unwrapped(element), depth + 1),
		);
		return values.includes(undefined) ? undefined : values;
	}
	if (ts.isObjectLiteralExpression(node)) {
		const properties = [];
		for (const property of node.properties) {
			const key = propertyKey(property);
			if (key === undefined || privateField(key)) return undefined;
			const value = literalValue(unwrapped(property.initializer), depth + 1);
			if (value === undefined) return undefined;
			properties.push([key, value]);
		}
		return Object.fromEntries(properties);
	}
	return undefined;
}

function propertyKey(property) {
	if (
		ts.isPropertyAssignment(property) &&
		(ts.isIdentifier(property.name) ||
			ts.isStringLiteral(property.name) ||
			ts.isNumericLiteral(property.name))
	)
		return property.name.text;
	return undefined;
}

function initializer(node, key) {
	const object = unwrapped(node);
	if (!object || !ts.isObjectLiteralExpression(object)) return undefined;
	return object.properties.find((item) => propertyKey(item) === key)
		?.initializer;
}

function findDeclaration(declarations, name) {
	return declarations.find(
		(declaration) =>
			ts.isIdentifier(declaration.name) && declaration.name.text === name,
	)?.initializer;
}

function argumentOf(declaration, method) {
	if (
		declaration &&
		ts.isCallExpression(declaration) &&
		ts.isIdentifier(declaration.expression) &&
		declaration.expression.text === method
	)
		return declaration.arguments[0];
	return undefined;
}

function fieldWithSource(definition, node, parsed, value) {
	return {
		...definition,
		kind: typeof value === "boolean" ? "toggle" : definition.kind,
		value: value ?? null,
		readOnly: value === undefined,
		start: node?.getStart(parsed),
		end: node?.getEnd(),
	};
}

function advancedFields(declarations, parsed, group) {
	const fields = [];
	function walk(expression, parts) {
		const node = unwrapped(expression);
		if (!node || parts.length > 12) return;
		if (ts.isObjectLiteralExpression(node)) {
			for (const property of node.properties) {
				const key = propertyKey(property);
				if (key !== undefined && !privateField(key))
					walk(property.initializer, [...parts, key]);
			}
			return;
		}
		const value = literalValue(node);
		if (value === undefined && ts.isArrayLiteralExpression(node)) {
			node.elements.forEach((element, index) => {
				walk(element, [...parts, String(index + 1)]);
			});
			return;
		}
		const key = parts.join(".");
		const kind =
			key === "siteConfig.themeColor.rgb"
				? "rgb"
				: Array.isArray(value)
					? "json"
					: typeof value === "number"
						? "number"
						: typeof value === "string" && value.includes("\n")
							? "textarea"
							: "text";
		fields.push(
			fieldWithSource(
				field(key, key, kind, {
					...(kind === "json" && {
						help: "以 JSON 数组形式增删或调整列表项。",
					}),
					...(kind === "number" && { step: "any" }),
				}),
				node,
				parsed,
				value === null ? undefined : value,
			),
		);
	}
	for (const target of group.targets) {
		const [name, method] = Array.isArray(target) ? target : [target, null];
		const declaration = findDeclaration(declarations, name);
		walk(method ? argumentOf(declaration, method) : declaration, [name]);
	}
	if (group.file === "navBarConfig") {
		const menu = findDeclaration(declarations, "getDynamicNavBarConfig");
		if (menu && ts.isArrowFunction(menu) && ts.isBlock(menu.body)) {
			const pushes = menu.body.statements
				.filter(ts.isExpressionStatement)
				.map((statement) => statement.expression)
				.filter(
					(node) =>
						ts.isCallExpression(node) &&
						ts.isPropertyAccessExpression(node.expression) &&
						node.expression.name.text === "push" &&
						ts.isIdentifier(node.expression.expression) &&
						node.expression.expression.text === "links",
				);
			pushes.forEach((node, i) => {
				walk(node.arguments[0], ["导航菜单", String(i + 1)]);
			});
		}
	}
	return fields;
}

function configGroup(id) {
	if (Object.hasOwn(groups, id)) return groups[id];
	if (Object.hasOwn(advancedGroups, id)) return advancedGroups[id];
	throw new RequestError(404, "找不到这组配置。");
}

function inspectConfig(source, file, group) {
	const parsed = ts.createSourceFile(
		file,
		source,
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TS,
	);
	const declarations = parsed.statements
		.filter(ts.isVariableStatement)
		.flatMap((statement) => [...statement.declarationList.declarations]);
	const declaration = findDeclaration(
		declarations,
		group.variable ?? group.file,
	);
	const object = group.objectArgument
		? argumentOf(declaration, group.objectArgument)
		: declaration;
	const fields = group.targets
		? advancedFields(declarations, parsed, group)
		: group.fields.map((definition) => {
				const node = unwrapped(
					definition.root
						? object
						: definition.key.split(".").reduce(initializer, object),
				);
				return fieldWithSource(definition, node, parsed, literalValue(node));
			});
	return { fields, name: group.name, revision: version(source) };
}

async function readConfig(root, id) {
	const group = configGroup(id);
	const dir = await directory(root, ["src", "config"], false);
	if (!dir) throw new RequestError(404, "找不到配置目录。");
	const file = path.join(dir, `${group.file}.ts`);
	const entry = await info(file);
	if (!entry?.isFile()) throw new RequestError(404, "找不到配置文件。");
	const source = await readText(file, entry);
	return { file, entry, source, group, ...inspectConfig(source, file, group) };
}

function publicConfig({ name, fields, revision }) {
	return {
		name,
		revision,
		fields: fields.map(({ start, end, ...item }) => item),
	};
}

export async function getConfig(root, id) {
	return publicConfig(await readConfig(root, id));
}

function validData(value, depth = 0) {
	if (depth > 10) return false;
	if (value === null || typeof value === "boolean" || Number.isFinite(value))
		return true;
	if (typeof value === "string") return value.length <= 16_000;
	if (Array.isArray(value))
		return (
			value.length <= 500 && value.every((entry) => validData(entry, depth + 1))
		);
	return Boolean(
		value &&
			typeof value === "object" &&
			Object.entries(value).every(
				([key, entry]) =>
					key.length <= 160 &&
					!privateField(key) &&
					validData(entry, depth + 1),
			),
	);
}

function validHttp(value) {
	const address = typeof value === "string" ? URL.parse(value) : null;
	return Boolean(
		address &&
			["http:", "https:"].includes(address.protocol) &&
			!address.username &&
			!address.password,
	);
}

function validRecordList(kind, value) {
	if (!Array.isArray(value) || !validData(value)) return false;
	return value.every((item) => {
		if (!item || typeof item !== "object" || Array.isArray(item)) return false;
		if (kind === "friends") {
			const { title, siteurl, imgurl, desc, tags, weight, enabled } = item;
			return (
				typeof title === "string" &&
				Boolean(title.trim()) &&
				validHttp(siteurl) &&
				typeof imgurl === "string" &&
				(!imgurl || validImagePath(imgurl)) &&
				typeof desc === "string" &&
				(tags === undefined ||
					(Array.isArray(tags) &&
						tags.every((entry) => typeof entry === "string"))) &&
				Number.isFinite(weight) &&
				typeof enabled === "boolean"
			);
		}
		const { name, artist, url, cover, lrc } = item;
		return (
			typeof name === "string" &&
			Boolean(name.trim()) &&
			typeof artist === "string" &&
			typeof url === "string" &&
			(validHttp(url) || (/^\/[^/]/.test(url) && validImagePath(url))) &&
			(cover === undefined ||
				(typeof cover === "string" && (!cover || validImagePath(cover)))) &&
			(lrc === undefined || typeof lrc === "string")
		);
	});
}

function validateValue(definition, value) {
	const { kind, label } = definition;
	const fail = () => {
		throw new RequestError(400, `${label}的值无效。`);
	};
	if (kind === "friends" || kind === "tracks") {
		if (!validRecordList(kind, value)) fail();
	} else if (kind === "rgb") {
		if (
			!Array.isArray(value) ||
			value.length !== 3 ||
			value.some(
				(channel) => !Number.isInteger(channel) || channel < 0 || channel > 255,
			)
		)
			fail();
	} else if (kind === "json") {
		if (!Array.isArray(value) || !validData(value)) fail();
	} else if (kind === "toggle") {
		if (typeof value !== "boolean") fail();
	} else if (kind === "number") {
		if (
			typeof value !== "number" ||
			!Number.isFinite(value) ||
			value < definition.min ||
			value > definition.max
		)
			fail();
	} else if (kind === "lines" || kind === "images") {
		if (
			!Array.isArray(value) ||
			value.length > 80 ||
			value.some((entry) => typeof entry !== "string" || entry.length > 1000)
		)
			fail();
		if (kind === "images" && value.some((entry) => !validImagePath(entry)))
			fail();
	} else {
		if (
			typeof value !== "string" ||
			value.length > 12_000 ||
			(definition.required && !value.trim())
		)
			fail();
		if (kind === "select" && !Object.hasOwn(definition.options, value)) fail();
		if (kind === "url" && !/^https?:\/\/[^/]/.test(value)) fail();
		if (kind === "url") {
			const url = URL.parse(value);
			if (
				!url ||
				url.origin !== value.replace(/\/$/, "") ||
				url.username ||
				url.password
			)
				fail();
		}
		if (kind === "image" && value && !validImagePath(value)) fail();
	}
	return kind === "images" && value.length === 1 ? value[0] : value;
}

function validImagePath(value) {
	if (/^https?:\/\//i.test(value)) {
		const url = URL.parse(value);
		return Boolean(url?.host && !url.username && !url.password);
	}
	return (
		/^(?:\/[^\s]|assets\/)[^\\]*$/u.test(value) &&
		!value.startsWith("//") &&
		!value.split("/").includes("..")
	);
}

function serialize(value, source, start) {
	if (!Array.isArray(value) || !value.length) return JSON.stringify(value);
	const eol = source.includes("\r\n") ? "\r\n" : "\n";
	const before = source.slice(source.lastIndexOf("\n", start) + 1, start);
	const indent = /^\s*/.exec(before)[0];
	return JSON.stringify(value, null, "\t").replaceAll("\n", eol + indent);
}

export async function saveConfig(root, id, { values, revision }) {
	const current = await readConfig(root, id);
	if (revision !== current.revision)
		throw new RequestError(409, "配置已有新版本，请重新打开这一页。");
	if (!values || typeof values !== "object" || Array.isArray(values))
		throw new RequestError(400, "请提交有效的表单。");
	let source = current.source;
	const edits = [];
	for (const [key, value] of Object.entries(values)) {
		const definition = current.fields.find((item) => item.key === key);
		if (!definition || definition.readOnly)
			throw new RequestError(400, "此配置项无法通过后台修改。");
		const validated = validateValue(definition, value);
		if (JSON.stringify(validated) !== JSON.stringify(definition.value)) {
			edits.push({
				...definition,
				text:
					definition.kind === "rgb"
						? `[${validated.join(", ")}]`
						: serialize(validated, current.source, definition.start),
			});
		}
	}
	for (const edit of edits.sort((a, b) => b.start - a.start)) {
		source = source.slice(0, edit.start) + edit.text + source.slice(edit.end);
	}
	if (source !== current.source)
		await saveAtomic(current.file, source, false, current.entry.mode);
	return publicConfig(inspectConfig(source, current.file, current.group));
}

function audioExtension(content) {
	if (content.length < 16) return null;
	const signature = (text, offset = 0) =>
		content.toString("ascii", offset, offset + text.length) === text;
	if (signature("RIFF") && signature("WAVE", 8)) return ".wav";
	if (signature("OggS")) return ".ogg";
	if (signature("ftyp", 4)) return ".m4a";
	if (signature("fLaC")) return ".flac";
	if (
		signature("ID3") ||
		(content[0] === 0xff &&
			(content[1] & 0xe0) === 0xe0 &&
			(content[1] & 6) !== 0)
	)
		return ".mp3";
	return null;
}

export async function uploadAudio(root, name, content) {
	fileSegments(name, collections.audio);
	const extension = audioExtension(content);
	if (!extension) throw new RequestError(400, "无法识别音频格式，请检查文件。");
	const stem = name.slice(0, -path.extname(name).length);
	const actualName = stem + extension;
	const { file, entry } = await managedFile(root, "audio", actualName, true);
	if (
		entry &&
		(entry.size !== content.length || !content.equals(await readFile(file)))
	)
		throw new RequestError(
			409,
			"同名音频已存在，可将现有文件的地址添加到歌单。",
		);
	const config = await getConfig(root, "localmusic");
	const playlist = config.fields[0];
	if (!Array.isArray(playlist.value) || playlist.readOnly)
		throw new RequestError(409, "本地歌单由代码生成，无法在后台追加音频。");
	const title = path.posix.basename(stem);
	const url = `/assets/music/${actualName.split("/").map(encodeURIComponent).join("/")}`;
	if (entry && playlist.value.some((song) => song.url === url)) return config;
	const songs = [...playlist.value, { name: title, artist: "", url }];
	if (!entry) await saveAtomic(file, content, true, 0o644);
	try {
		return await saveConfig(root, "localmusic", {
			revision: config.revision,
			values: { "local.playlist": songs },
		});
	} catch (error) {
		if (!entry) await unlink(file);
		throw error;
	}
}
