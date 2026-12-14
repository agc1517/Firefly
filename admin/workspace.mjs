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
import { createRequire } from "node:module";
import path from "node:path";
import matter from "gray-matter";
import sharp from "sharp";
import ts from "typescript";
import { motionPhotoCoverId } from "../src/utils/motion-photo.mjs";
import {
	advancedGroups,
	configRecordLabels,
	configRecordOptions,
	describeConfig,
	privateField,
} from "./config-catalog.mjs";
import {
	MotionPhotoError,
	motionPhotoId,
	writeMotionPhoto,
} from "./motion-photo.mjs";
import { readMusicTags } from "./music-tags.mjs";

// Use the same frontmatter parser as Astro's content loader.
const requireFromAstro = createRequire(
	import.meta.resolve("astro/package.json"),
);
const { parseFrontmatter } = requireFromAstro(
	"@astrojs/internal-helpers/frontmatter",
);
const {
	isMap,
	isSeq,
	parseDocument: parseYamlDocument,
} = createRequire(requireFromAstro.resolve("@astrojs/internal-helpers/yaml"))(
	"yaml",
);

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
	"friends-spec": {
		dir: "src/content/spec",
		extensions: [".mdx"],
		only: "friends.mdx",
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
	projects: { dir: "src/content/projects", extensions: [".md", ".mdx"] },
	media: {
		dir: "public/assets/uploads",
		extensions: [".avif", ".gif", ".jpeg", ".jpg", ".png", ".webp"],
	},
	"album-photo": {
		dir: "public/gallery",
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
			field("vndb", "VNDB 收藏"),
			field("mal", "MyAnimeList 收藏"),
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
const textValueLimit = 16_000;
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

function isAlbumFileName(name) {
	return (
		name.length <= 160 &&
		!/[<>:"/\\|?*\p{Cc}]/u.test(name) &&
		!/^[. ]|[. ]$/.test(name) &&
		!reserved.test(name)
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
		!segments.every((segment, index) =>
			collection === collections["album-photo"] && index === segments.length - 1
				? isAlbumFileName(segment)
				: isManagedSegment(segment),
		) ||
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

export async function listFiles(root, kind, { summaries = true } = {}) {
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
				let project;
				let post;
				let dynamic;
				if (summaries && stat.size <= fileLimit) {
					if (kind === "projects") {
						project = projectDetails(await readText(absolute, stat));
					} else if (kind === "posts") {
						post = postSummary(await readText(absolute, stat));
					} else if (kind === "dynamic") {
						dynamic = dynamicDetails(
							await readText(absolute, stat),
							relative,
							false,
						);
					}
				}
				files.push({
					name: relative,
					size: stat.size,
					modified: stat.mtime.toISOString(),
					...(kind === "media" && { url: mediaUrl(relative) }),
					...(kind === "audio" && {
						url: `/assets/music/${relative.split("/").map(encodeURIComponent).join("/")}`,
					}),
					...(project && {
						title: project.title,
						draft: project.draft,
						status: project.status,
						image: project.image,
					}),
					...(post && {
						title: post.title,
						draft: post.draft,
						pinned: post.pinned,
						category: post.category,
						published: post.published,
						location: post.location,
						weather: post.weather,
						image: post.image,
						tags: post.tags,
					}),
					...(dynamic && {
						excerpt: dynamic.excerpt,
						pinned: dynamic.pinned,
						location: dynamic.location,
						weather: dynamic.weather,
						published: dynamic.published,
					}),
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
	return documentResult(kind, name, await readText(file, entry));
}

function documentResult(kind, name, content) {
	const readOnly =
		name.toLowerCase().endsWith(".mdx") && kind !== "friends-spec";
	return {
		name,
		content,
		revision: version(content),
		readOnly,
		...(kind === "projects" &&
			!readOnly && { project: projectDetails(content, true) }),
		...(kind === "dynamic" &&
			!readOnly && { dynamic: dynamicDetails(content, name, true) }),
	};
}

async function verifyRevision(file, entry, revision) {
	const content = await readText(file, entry);
	if (version(content) !== revision) {
		throw new RequestError(409, "文件已有新版本，请重新打开后再保存。");
	}
	return content;
}

const frontmatterOpening = /^(?:\uFEFF?|\s*\n)(---|\+\+\+)/;

const postStrings = [
	"title",
	"description",
	"image",
	"category",
	"series",
	"location",
	"weather",
	"lang",
	"slug",
	"author",
	"sourceLink",
	"licenseName",
	"licenseUrl",
	"password",
	"passwordHint",
];
const postSwitches = ["draft", "pinned", "comment"];
const postDates = ["published", "updated"];
const taxonomyLabels = { series: "系列", category: "分类", tags: "标签" };
const taxonomyKeys = Object.keys(taxonomyLabels);

function taxonomyName(value) {
	if (
		typeof value !== "string" ||
		!value.trim() ||
		value.trim().length > 120 ||
		/\p{Cc}/u.test(value)
	)
		throw new RequestError(400, "名称须为 1–120 个字符，且不能包含控制字符。");
	return value.trim();
}

function taxonomyDescription(value) {
	if (value === undefined || value === null) return "";
	if (
		typeof value !== "string" ||
		value.length > 1000 ||
		/\p{Cc}/u.test(value.replace(/[\r\n\t]/g, ""))
	)
		throw new RequestError(
			400,
			"系列简介不能超过 1000 个字符，且不能包含控制字符。",
		);
	return value.trim();
}

function postProperties(content) {
	try {
		const { frontmatter } = parseFrontmatter(content);
		return frontmatter;
	} catch {
		throw new RequestError(400, "文章的文档属性格式有误，请检查文件头。");
	}
}

function removeYamlProperty(yaml, key) {
	const index =
		yaml.contents?.items.findIndex((pair) => pair.key?.value === key) ?? -1;
	if (index < 0) return;
	const { key: node, value } = yaml.contents.items[index];
	const comments = [
		node.commentBefore,
		value?.commentBefore,
		value?.comment,
	].filter(Boolean);
	yaml.delete(key);
	if (!comments.length) return;
	const next = yaml.contents.items[index]?.key;
	if (next)
		next.commentBefore = [...comments, next.commentBefore]
			.filter(Boolean)
			.join("\n");
	else yaml.comment = [...comments, yaml.comment].filter(Boolean).join("\n");
}

function setYamlTags(yaml, values) {
	const sequence = yaml.get("tags", true);
	if (!isSeq(sequence)) {
		yaml.set("tags", values);
		return;
	}
	// Keep the style and comments attached to tags the article still uses.
	const previous = new Map(sequence.items.map((node) => [node?.value, node]));
	const removedComments = sequence.items
		.filter((node) => !values.includes(node?.value))
		.flatMap((node) => [node?.commentBefore, node?.comment])
		.filter(Boolean);
	if (removedComments.length)
		sequence.comment = [sequence.comment, ...removedComments]
			.filter(Boolean)
			.join("\n");
	sequence.items = values.map(
		(value) => previous.get(value) ?? yaml.createNode(value),
	);
}

function editPostProperties(content, changes) {
	if (!changes || typeof changes !== "object" || Array.isArray(changes))
		throw new RequestError(400, "文档属性格式无效。");
	if (!Object.keys(changes).length) return content;
	const opening = /^\uFEFF?(?:[ \t\r\n]*\n)?(---|\+\+\+)[ \t]*\r?\n/.exec(
		content,
	);
	const remainder = opening ? content.slice(opening[0].length) : "";
	const closing = /^---[ \t]*(?:\r?\n|$)/m.exec(remainder);
	if (opening && (opening[1] !== "---" || !closing))
		throw new RequestError(400, "请在原文中编辑此文章的文件头。");
	const yaml = parseYamlDocument(
		closing ? remainder.slice(0, closing.index) : "",
		{
			customTags: ["timestamp"],
			merge: true,
		},
	);
	if (yaml.errors.length || (yaml.contents && !isMap(yaml.contents)))
		throw new RequestError(400, "文档属性须为有效的 YAML 字段列表。");
	for (const [key, value] of Object.entries(changes)) {
		if (postStrings.includes(key) && typeof value === "string") {
			if (key === "title" && !value.trim())
				throw new RequestError(400, "请输入文章标题。");
			if (["location", "weather"].includes(key)) {
				if (value.length > 160 || /\p{Cc}/u.test(value))
					throw new RequestError(400, "地点或天气格式无效。");
				if (!value.trim()) {
					removeYamlProperty(yaml, key);
					continue;
				}
				yaml.set(key, value.trim());
				continue;
			}
			yaml.set(
				key,
				["series", "category"].includes(key) && value
					? taxonomyName(value)
					: value,
			);
		} else if (postSwitches.includes(key) && typeof value === "boolean") {
			yaml.set(key, value);
		} else if (postDates.includes(key) && typeof value === "string") {
			if (key === "updated" && !value) {
				removeYamlProperty(yaml, key);
				continue;
			}
			const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
				? new Date(`${value}T00:00:00Z`)
				: null;
			if (!isPublishedDate(date) || date.toISOString().slice(0, 10) !== value)
				throw new RequestError(400, "请输入有效的文章日期。");
			// A Date must be emitted as a YAML timestamp for Astro's date schema.
			const node = yaml.createNode(date);
			const previous = yaml.get(key, true);
			node.comment = previous?.comment;
			node.commentBefore = previous?.commentBefore;
			yaml.set(key, node);
		} else if (
			key === "tags" &&
			Array.isArray(value) &&
			value.every((tag) => typeof tag === "string")
		) {
			const previous = postProperties(content).tags;
			setYamlTags(yaml, [
				...new Set(
					value.map((tag) =>
						Array.isArray(previous) && previous.includes(tag)
							? tag
							: taxonomyName(tag),
					),
				),
			]);
		} else if (
			key === "seriesOrder" &&
			(value === null || Number.isFinite(value))
		) {
			if (value === null) removeYamlProperty(yaml, key);
			else yaml.set(key, value);
		} else {
			throw new RequestError(400, `文档属性 ${key} 的值无效。`);
		}
	}
	const eol = (opening?.[0] ?? content).includes("\r\n") ? "\r\n" : "\n";
	const header = yaml.toString({ lineWidth: 0 }).replaceAll("\n", eol);
	if (closing) return opening[0] + header + remainder.slice(closing.index);
	const bom = content.startsWith("\uFEFF") ? "\uFEFF" : "";
	return `${bom}---${eol}${header}---${eol}${eol}${content.slice(bom.length)}`;
}

export function inspectPostProperties({ content, properties }) {
	if (typeof content !== "string" || Buffer.byteLength(content) > fileLimit)
		throw new RequestError(400, "文章内容最多支持 2 MB。");
	const updated =
		properties === undefined
			? content
			: editPostProperties(content, properties);
	const data = postProperties(updated);
	const values = Object.fromEntries(
		postStrings
			.filter((key) => typeof data[key] === "string")
			.map((key) => [key, data[key]]),
	);
	for (const key of postDates) {
		if (isPublishedDate(data[key]))
			values[key] = data[key].toISOString().slice(0, 10);
	}
	for (const key of postSwitches) {
		if (typeof data[key] === "boolean") values[key] = data[key];
	}
	if (Array.isArray(data.tags))
		values.tags = data.tags.filter((name) => typeof name === "string");
	if (Number.isFinite(data.seriesOrder)) values.seriesOrder = data.seriesOrder;
	return { values, ...(properties !== undefined && { content: updated }) };
}

function validatePost(content) {
	const data = postProperties(content);
	if (typeof data.title !== "string" || !data.title.trim())
		throw new RequestError(400, "请在文档属性中填写文章标题。");
	if (
		!isPublishedDate(data.published) ||
		(Object.hasOwn(data, "updated") && !isPublishedDate(data.updated))
	)
		throw new RequestError(400, "请在文档属性中填写有效的日期。");
	if (
		postStrings.some(
			(key) =>
				Object.hasOwn(data, key) &&
				typeof data[key] !== "string" &&
				!(key === "category" && data[key] === null),
		) ||
		postSwitches.some(
			(key) => Object.hasOwn(data, key) && typeof data[key] !== "boolean",
		) ||
		(Object.hasOwn(data, "tags") &&
			(!Array.isArray(data.tags) ||
				data.tags.some((name) => typeof name !== "string"))) ||
		(Object.hasOwn(data, "seriesOrder") && !Number.isFinite(data.seriesOrder))
	)
		throw new RequestError(
			400,
			"请检查文档属性中分类、系列、标签或其他字段的格式。",
		);
	return data;
}

function isPublishedDate(value) {
	return value instanceof Date && Number.isFinite(value.getTime());
}

const projectStrings = {
	title: "项目名称",
	description: "项目简介",
	image: "封面地址",
	status: "项目状态",
	lang: "页面语言",
	slug: "自定义链接路径",
};

function projectDetails(content, forEditor = false) {
	try {
		const parsed = parseFrontmatter(content);
		if (
			forEditor &&
			parsed.rawFrontmatter &&
			frontmatterOpening.exec(content)?.[1] !== "---"
		)
			return null;
		const details = parsed.frontmatter;
		return {
			...Object.fromEntries(
				Object.keys(projectStrings).map((key) => [
					key,
					typeof details[key] === "string" ? details[key] : "",
				]),
			),
			published: isPublishedDate(details.published)
				? details.published.toISOString().slice(0, 10)
				: "",
			draft: details.draft === true,
			order: Number.isFinite(details.order) ? details.order : null,
			tags: Array.isArray(details.tags)
				? details.tags.filter((tag) => typeof tag === "string")
				: [],
			link: Array.isArray(details.link)
				? details.link.map((item) => ({
						label: typeof item?.label === "string" ? item.label : "",
						icon: typeof item?.icon === "string" ? item.icon : "",
						value: typeof item?.value === "string" ? item.value : "",
					}))
				: [],
		};
	} catch {
		return null;
	}
}

function validateProject(frontmatter) {
	if (typeof frontmatter.title !== "string" || !frontmatter.title.trim())
		throw new RequestError(400, "请填写项目名称。");
	if (!isPublishedDate(frontmatter.published))
		throw new RequestError(
			400,
			"请输入有效的项目发布日期，格式为 YYYY-MM-DD。",
		);
	for (const [key, label] of Object.entries(projectStrings)) {
		if (Object.hasOwn(frontmatter, key) && typeof frontmatter[key] !== "string")
			throw new RequestError(400, `${label}需要填写文字。`);
	}
	if (
		Object.hasOwn(frontmatter, "draft") &&
		typeof frontmatter.draft !== "boolean"
	)
		throw new RequestError(400, "草稿状态需要设为开启或关闭。");
	if (
		Object.hasOwn(frontmatter, "order") &&
		!Number.isFinite(frontmatter.order)
	)
		throw new RequestError(400, "排序权重需要填写数字。");
	if (
		Object.hasOwn(frontmatter, "tags") &&
		(!Array.isArray(frontmatter.tags) ||
			frontmatter.tags.some((tag) => typeof tag !== "string"))
	)
		throw new RequestError(400, "项目标签需要填写为文字列表。");
	if (
		Object.hasOwn(frontmatter, "link") &&
		(!Array.isArray(frontmatter.link) ||
			!frontmatter.link.every(
				(item) =>
					typeof item?.label === "string" &&
					typeof item?.value === "string" &&
					(!Object.hasOwn(item, "icon") || typeof item.icon === "string"),
			))
	)
		throw new RequestError(400, "请检查项目链接的显示文字、地址和图标。");
}

function normalizeProject(content, project) {
	try {
		const original = parseFrontmatter(content);
		let updated = content;
		if (project !== undefined) {
			if (!project || typeof project !== "object" || Array.isArray(project))
				throw new RequestError(400, "项目资料格式无效。");
			const edits = Object.entries(project);
			if (edits.length) {
				const opening = frontmatterOpening.exec(content);
				if (original.rawFrontmatter && opening?.[1] !== "---")
					throw new RequestError(
						400,
						"请在文档属性中直接修改这个项目的文件头。",
					);
				const yaml = parseYamlDocument(original.rawFrontmatter, {
					customTags: ["timestamp"],
					merge: true,
				});
				for (const [key, value] of edits) {
					if (
						!Object.hasOwn(projectStrings, key) &&
						!["published", "draft", "order", "tags", "link"].includes(key)
					)
						throw new RequestError(400, "项目资料包含未知字段。");
					if (key === "published") {
						const date =
							typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
								? new Date(`${value}T00:00:00Z`)
								: null;
						if (
							!isPublishedDate(date) ||
							date.toISOString().slice(0, 10) !== value
						)
							throw new RequestError(400, "请输入有效的项目发布日期。");
						yaml.set(key, date);
					} else if (key === "order" && value === null) {
						yaml.delete(key);
					} else {
						yaml.set(key, value);
					}
				}
				const eol = content.includes("\r\n") ? "\r\n" : "\n";
				const header = yaml.toString().replaceAll("\n", eol);
				if (original.rawFrontmatter) {
					const end = opening[0].length + original.rawFrontmatter.length;
					updated = `${opening[0]}${eol}${header}${content.slice(end)}`;
				} else {
					const bom = content.startsWith("\uFEFF") ? "\uFEFF" : "";
					updated = `${bom}---${eol}${header}---${eol}${eol}${content.slice(bom.length)}`;
				}
			}
		}
		validateProject(parseFrontmatter(updated).frontmatter);
		return updated;
	} catch (error) {
		if (error instanceof RequestError) throw error;
		throw new RequestError(400, "项目的文档属性格式有误，请检查文件头。");
	}
}

function postSummary(content) {
	try {
		const { frontmatter } = parseFrontmatter(content);
		return {
			title:
				typeof frontmatter.title === "string" ? frontmatter.title.trim() : "",
			draft: frontmatter.draft === true,
			pinned: frontmatter.pinned === true,
			category:
				typeof frontmatter.category === "string"
					? frontmatter.category.trim()
					: "",
			published: isPublishedDate(frontmatter.published)
				? frontmatter.published.toISOString().slice(0, 10)
				: "",
			location:
				typeof frontmatter.location === "string"
					? frontmatter.location.trim()
					: "",
			weather:
				typeof frontmatter.weather === "string"
					? frontmatter.weather.trim()
					: "",
			image:
				typeof frontmatter.image === "string" ? frontmatter.image.trim() : "",
			tags: Array.isArray(frontmatter.tags)
				? frontmatter.tags
						.filter((tag) => typeof tag === "string" && tag.trim())
						.map((tag) => tag.trim())
						.slice(0, 4)
				: [],
		};
	} catch {
		return null;
	}
}

function plainExcerpt(markdown, max = 56) {
	const stripped = String(markdown ?? "")
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1 ")
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		.replace(/```[\s\S]*?```/g, " [代码] ")
		.replace(/`([^`]+)`/g, "$1")
		.replace(/^[#>*\-\d.]+\s+/gm, "")
		.replace(/\s+/g, " ")
		.trim();
	return stripped.length > max ? `${stripped.slice(0, max)}…` : stripped;
}

function dynamicDetails(content, name, forEditor = false) {
	try {
		const parsed = parseFrontmatter(content);
		if (
			forEditor &&
			parsed.rawFrontmatter &&
			frontmatterOpening.exec(content)?.[1] !== "---"
		)
			return null;
		const details = parsed.frontmatter;
		const date = isPublishedDate(details.published)
			? details.published
			: publishedFromName(name);
		return {
			published: date ? date.toISOString() : "",
			pinned: details.pinned === true,
			location:
				typeof details.location === "string" ? details.location.trim() : "",
			weather:
				typeof details.weather === "string" ? details.weather.trim() : "",
			...(!forEditor && { excerpt: plainExcerpt(parsed.content) }),
		};
	} catch {
		return null;
	}
}

function applyDynamicProperties(content, changes) {
	if (!changes || typeof changes !== "object" || Array.isArray(changes))
		throw new RequestError(400, "说说属性格式无效。");
	const entries = Object.entries(changes);
	if (!entries.length) return content;
	const opening = /^\uFEFF?(?:[ \t\r\n]*\n)?(---|\+\+\+)[ \t]*\r?\n/.exec(
		content,
	);
	const remainder = opening ? content.slice(opening[0].length) : "";
	const closing = /^---[ \t]*(?:\r?\n|$)/m.exec(remainder);
	if (opening && (opening[1] !== "---" || !closing))
		throw new RequestError(400, "请在原文中编辑此说说的文件头。");
	const yaml = parseYamlDocument(
		closing ? remainder.slice(0, closing.index) : "",
		{
			customTags: ["timestamp"],
			merge: true,
		},
	);
	if (yaml.errors.length || (yaml.contents && !isMap(yaml.contents)))
		throw new RequestError(400, "说说属性须为有效的 YAML 字段列表。");
	for (const [key, value] of entries) {
		if (key === "published") {
			const date =
				typeof value === "string" && value.trim() ? new Date(value) : null;
			if (!isPublishedDate(date))
				throw new RequestError(400, "请输入有效的说说发布时间。");
			const node = yaml.createNode(date);
			const previous = yaml.get(key, true);
			node.comment = previous?.comment;
			node.commentBefore = previous?.commentBefore;
			yaml.set("published", node);
		} else if (key === "pinned") {
			if (typeof value !== "boolean")
				throw new RequestError(400, "置顶状态需要设为开启或关闭。");
			if (value) yaml.set("pinned", true);
			else removeYamlProperty(yaml, "pinned");
		} else if (key === "location") {
			if (
				typeof value !== "string" ||
				value.length > 160 ||
				/\p{Cc}/u.test(value)
			)
				throw new RequestError(400, "地点长度不能超过 160 个字符。");
			if (value.trim()) yaml.set("location", value.trim());
			else removeYamlProperty(yaml, "location");
		} else if (key === "weather") {
			if (
				typeof value !== "string" ||
				value.length > 80 ||
				/\p{Cc}/u.test(value)
			)
				throw new RequestError(400, "天气标识长度不能超过 80 个字符。");
			if (value.trim()) yaml.set("weather", value.trim());
			else removeYamlProperty(yaml, "weather");
		} else {
			throw new RequestError(400, `说说属性 ${key} 无效。`);
		}
	}
	const eol = (opening?.[0] ?? content).includes("\r\n") ? "\r\n" : "\n";
	const header = yaml.toString({ lineWidth: 0 }).replaceAll("\n", eol);
	if (closing) return opening[0] + header + remainder.slice(closing.index);
	const bom = content.startsWith("\uFEFF") ? "\uFEFF" : "";
	return `${bom}---${eol}${header}---${eol}${eol}${content.slice(bom.length)}`;
}

function publishedFromName(name) {
	const match = /^(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})\.md$/i.exec(
		path.basename(name),
	);
	if (!match) return undefined;
	const iso = `${match[1]}T${match[2]}:${match[3]}:${match[4]}.000Z`;
	const date = new Date(iso);
	return isPublishedDate(date) && date.toISOString() === iso ? date : undefined;
}

function normalizeDynamic(content, previous, name, fallbackDate = new Date()) {
	let parsed;
	try {
		parsed = parseFrontmatter(content);
	} catch {
		throw new RequestError(400, "说说的文件头格式有误，请检查后再保存。");
	}
	if (Object.hasOwn(parsed.frontmatter, "published")) {
		if (!isPublishedDate(parsed.frontmatter.published)) {
			throw new RequestError(
				400,
				"请按 YYYY-MM-DD HH:mm:ss 格式填写说说的发布时间。",
			);
		}
		return content;
	}

	let saved;
	try {
		saved = previous && parseFrontmatter(previous);
	} catch {
		// Replacing a malformed file header should still be possible.
	}
	const eol = content.includes("\r\n") ? "\r\n" : "\n";
	const savedDate = saved?.frontmatter.published;
	const published = isPublishedDate(savedDate)
		? savedDate
		: (publishedFromName(name) ?? fallbackDate);
	const timestamp = published.toISOString();
	if (!parsed.rawFrontmatter) {
		const delimiter = isPublishedDate(savedDate)
			? frontmatterOpening.exec(previous)[1]
			: "---";
		const header = isPublishedDate(savedDate)
			? saved.rawFrontmatter
			: `${eol}published: ${timestamp}${eol}`;
		const bom = content.startsWith("\uFEFF") ? "\uFEFF" : "";
		return `${bom}${delimiter}${header}${delimiter}${eol}${eol}${content.slice(bom.length)}`;
	}

	const [opening, delimiter] = frontmatterOpening.exec(content);
	const field =
		delimiter === "+++"
			? `published = ${timestamp}`
			: `published: ${timestamp}`;
	const remainder = content.slice(opening.length);
	const separator = /^\r?\n/.test(remainder) ? "" : eol;
	const updated = `${opening}${eol}${field}${separator}${remainder}`;
	if (delimiter === "+++") return updated;
	try {
		if (isPublishedDate(parseFrontmatter(updated).frontmatter.published))
			return updated;
	} catch {
		// A flow-style YAML map needs to be serialized with the new field.
	}
	const yaml = matter.engines.yaml.stringify({
		...parsed.frontmatter,
		published,
	});
	const suffix = content.slice(opening.length + parsed.rawFrontmatter.length);
	return `${opening}${eol}${yaml.replaceAll("\n", eol)}${suffix}`;
}

export async function repairDynamicPublished(root, onRepair) {
	for (const { name } of await listFiles(root, "dynamic", {
		summaries: false,
	})) {
		try {
			const { file, entry } = await managedFile(root, "dynamic", name);
			if (!entry) continue;
			const content = await readFile(file, "utf8");
			const updated = normalizeDynamic(content, null, name, entry.mtime);
			if (updated === content) continue;
			const current = await managedFile(root, "dynamic", name);
			if (!current.entry || (await readFile(file, "utf8")) !== content) {
				throw new RequestError(409, "文件在发布期间已修改，请重新发布。");
			}
			await saveAtomic(file, updated, false, current.entry.mode);
			onRepair(name);
		} catch (error) {
			throw new Error(`说说 ${name}：${error.message}`, { cause: error });
		}
	}
}

export async function saveDocument(
	root,
	kind,
	name,
	{ content, revision, create, project, dynamic, postProperties: properties },
) {
	if (
		kind === "media" ||
		kind === "audio" ||
		kind === "album-photo" ||
		typeof name !== "string" ||
		(!name.toLowerCase().endsWith(".md") &&
			kind !== "footer" &&
			kind !== "friends-spec")
	) {
		throw new RequestError(400, "后台支持编辑 Markdown（.md）文件。");
	}
	if (
		typeof content !== "string" ||
		(!content.trim() &&
			kind !== "footer" &&
			kind !== "friends-spec" &&
			kind !== "projects" &&
			kind !== "posts" &&
			kind !== "dynamic")
	)
		throw new RequestError(400, "请填写文件内容。");
	if (Buffer.byteLength(content) > fileLimit)
		throw new RequestError(413, "文件超过 2 MB。");
	const { file, entry } = await managedFile(root, kind, name, create === true);
	let previous;
	if (create === true) {
		if (entry) throw new RequestError(409, "同名文件已存在。");
	} else {
		previous = await verifyRevision(file, entry, revision);
	}
	if (kind === "dynamic") {
		if (dynamic !== undefined)
			content = applyDynamicProperties(content, dynamic);
		content = normalizeDynamic(content, previous, name);
	}
	if (kind === "projects") content = normalizeProject(content, project);
	let optionsUpdate;
	if (kind === "posts") {
		if (properties !== undefined)
			content = editPostProperties(content, properties);
		optionsUpdate = await preparePostOptions(
			root,
			previous,
			validatePost(content),
		);
	}
	if (Buffer.byteLength(content) > fileLimit)
		throw new RequestError(413, "文件超过 2 MB。");
	if (optionsUpdate && create !== true) {
		const current = await managedFile(root, kind, name);
		await verifyRevision(current.file, current.entry, revision);
	}
	await saveAtomic(file, content, create === true, entry?.mode);
	if (optionsUpdate) {
		try {
			await saveTaxonomyOptions(
				root,
				optionsUpdate.catalog,
				optionsUpdate.next,
			);
		} catch (error) {
			try {
				const current = await managedFile(root, kind, name);
				await verifyRevision(current.file, current.entry, version(content));
				if (create === true) await unlink(file);
				else await saveAtomic(file, previous, false, entry.mode);
			} catch {
				throw new RequestError(
					409,
					`选项保存失败，请核对文章 ${name} 的内容。`,
				);
			}
			throw error;
		}
	}
	return documentResult(kind, name, content);
}

async function readTaxonomyOptions(root) {
	const dir = await directory(root, ["src", "config"], false);
	const file = path.join(root, "src", "config", "post-taxonomy.json");
	const entry = dir && (await info(file));
	if (entry && (!entry.isFile() || entry.isSymbolicLink()))
		throw new RequestError(403, "此选项文件不能通过后台访问。");
	const raw = entry ? await readText(file, entry) : "{}";
	let saved;
	try {
		saved = JSON.parse(raw);
		if (!saved || typeof saved !== "object" || Array.isArray(saved))
			throw new Error();
		for (const key of taxonomyKeys) {
			if (!Object.hasOwn(saved, key)) continue;
			if (!Array.isArray(saved[key])) throw new Error();
			saved[key] = [...new Set(saved[key].map(taxonomyName))];
		}
		if (Object.hasOwn(saved, "seriesDescriptions")) {
			if (
				!saved.seriesDescriptions ||
				typeof saved.seriesDescriptions !== "object" ||
				Array.isArray(saved.seriesDescriptions)
			)
				throw new Error();
			const descriptions = new Map();
			for (const [rawKey, rawVal] of Object.entries(saved.seriesDescriptions)) {
				const cleanKey = taxonomyName(rawKey);
				const cleanVal = taxonomyDescription(rawVal);
				if (cleanVal) descriptions.set(cleanKey, cleanVal);
			}
			if (descriptions.size) {
				saved.seriesDescriptions = Object.fromEntries(descriptions);
			} else {
				delete saved.seriesDescriptions;
			}
		}
	} catch {
		throw new RequestError(
			400,
			"文章选项文件格式有误，请检查 src/config/post-taxonomy.json。",
		);
	}
	return { file, entry, saved, revision: version(raw) };
}

function postTaxonomyValues(data, key) {
	const values = key === "tags" ? data[key] : [data[key]];
	return Array.isArray(values)
		? [
				...new Set(
					values
						.filter((value) => typeof value === "string" && value.trim())
						.map((value) => (key === "tags" ? value : value.trim())),
				),
			]
		: [];
}

async function preparePostOptions(root, previous, data) {
	let old = {};
	// A malformed older header must not prevent the author from repairing it.
	try {
		if (previous) old = postProperties(previous);
	} catch (error) {
		if (!(error instanceof RequestError)) throw error;
	}
	const additions = Object.fromEntries(
		taxonomyKeys.map((key) => {
			const existing = new Set(postTaxonomyValues(old, key));
			return [
				key,
				postTaxonomyValues(data, key).filter(
					(name) =>
						!existing.has(name) &&
						name === name.trim() &&
						name.length <= 120 &&
						!/\p{Cc}/u.test(name),
				),
			];
		}),
	);
	if (!Object.values(additions).some((names) => names.length)) return;
	const catalog = await readTaxonomyOptions(root);
	const next = { ...catalog.saved };
	let changed = false;
	for (const key of taxonomyKeys) {
		const names = new Set(next[key] ?? []);
		const size = names.size;
		for (const name of additions[key]) names.add(name);
		if (names.size === size) continue;
		next[key] = [...names];
		changed = true;
	}
	if (changed) return { catalog, next };
}

async function saveTaxonomyOptions(root, catalog, next) {
	const fresh = await readTaxonomyOptions(root);
	if (fresh.revision !== catalog.revision)
		throw new RequestError(409, "选项已有更新，请刷新管理列表后重试。");
	const content = `${JSON.stringify(next, null, "\t")}\n`;
	if (Buffer.byteLength(content) > fileLimit)
		throw new RequestError(413, "文章选项文件超过 2 MB。");
	await directory(root, ["src", "config"], true);
	await saveAtomic(catalog.file, content, !catalog.entry, catalog.entry?.mode);
}

async function readPostTaxonomy(root) {
	const catalog = await readTaxonomyOptions(root);
	const entries = Object.fromEntries(
		taxonomyKeys.map((key) => [
			key,
			new Map((catalog.saved[key] ?? []).map((name) => [name, []])),
		]),
	);
	for (const name of Object.keys(catalog.saved.seriesDescriptions ?? {})) {
		if (!entries.series.has(name)) entries.series.set(name, []);
	}
	const warnings = [];
	for (const { name } of await listFiles(root, "posts", { summaries: false })) {
		try {
			const { content, revision } = await getDocument(root, "posts", name);
			const data = postProperties(content);
			const article = {
				name,
				revision,
				title:
					typeof data.title === "string" && data.title.trim()
						? data.title
						: name,
				draft: data.draft === true,
				published: isPublishedDate(data.published)
					? data.published.toISOString()
					: "",
				order: Number.isFinite(data.seriesOrder) ? data.seriesOrder : null,
			};
			for (const key of taxonomyKeys) {
				for (const value of postTaxonomyValues(data, key)) {
					if (!entries[key].has(value)) entries[key].set(value, []);
					entries[key].get(value).push(article);
				}
			}
		} catch (error) {
			if (!(error instanceof RequestError)) throw error;
			warnings.push(name);
		}
	}
	return { ...catalog, entries, warnings };
}

export async function getPostTaxonomy(root, optionsOnly) {
	const { entries, saved, revision, warnings } = await readPostTaxonomy(root);
	const ordered = (key) =>
		[...entries[key].keys()].sort((a, b) => a.localeCompare(b, "zh-CN"));
	if (optionsOnly)
		return Object.fromEntries(taxonomyKeys.map((key) => [key, ordered(key)]));
	const descriptions = new Map(Object.entries(saved.seriesDescriptions ?? {}));
	return {
		revision,
		warnings,
		entries: Object.fromEntries(
			taxonomyKeys.map((key) => [
				key,
				ordered(key).map((name) => ({
					name,
					...(key === "series" && {
						description: descriptions.get(name) ?? "",
					}),
					articles: entries[key]
						.get(name)
						.sort(
							(a, b) =>
								(key === "series"
									? (a.order ?? Number.POSITIVE_INFINITY) -
										(b.order ?? Number.POSITIVE_INFINITY)
									: 0) ||
								b.published.localeCompare(a.published) ||
								a.title.localeCompare(b.title),
						),
				})),
			]),
		),
	};
}

function checkTaxonomyReferences(articles, references) {
	if (
		!Array.isArray(references) ||
		references.some((item) => !item || typeof item.name !== "string")
	)
		throw new RequestError(400, "文章引用清单格式无效。");
	const expected = new Map(
		references.map(({ name, revision }) => [name, revision]),
	);
	for (const article of articles) {
		if (expected.get(article.name) !== article.revision)
			throw new RequestError(
				409,
				`${article.name} 已修改，请刷新管理列表后重试。`,
			);
		expected.delete(article.name);
	}
	if (expected.size)
		throw new RequestError(
			409,
			`${expected.keys().next().value} 的关联已变更，请刷新管理列表后重试。`,
		);
}

export async function changePostTaxonomy(
	root,
	{
		action,
		key,
		name,
		names,
		target,
		description,
		revision,
		references,
		orders,
	},
) {
	if (
		typeof key !== "string" ||
		!Object.hasOwn(taxonomyLabels, key) ||
		!["create", "rename", "merge", "remove", "sort", "describe"].includes(
			action,
		)
	)
		throw new RequestError(400, "文章管理操作无效。");
	if (action === "describe" && key !== "series")
		throw new RequestError(400, "仅系列支持设置简介。");
	if (action === "create" && key === "series" && Array.isArray(names))
		throw new RequestError(400, "系列每次仅支持新建一个。");
	if (action !== "create" && (typeof name !== "string" || !name.trim()))
		throw new RequestError(400, "请输入名称。");
	if (action !== "create" && key !== "tags") name = name.trim();
	const cleanDesc =
		key === "series" && description !== undefined
			? taxonomyDescription(description)
			: undefined;
	const catalog = await readPostTaxonomy(root);
	const options = catalog.entries[key];
	const label = taxonomyLabels[key];
	const articles = action === "create" ? undefined : options.get(name);
	if (catalog.revision !== revision)
		throw new RequestError(409, "选项已有更新，请刷新管理列表后重试。");
	let createdNames = [];
	if (action === "create") {
		const rawList = Array.isArray(names)
			? names
			: typeof name === "string" && name.trim()
				? [name]
				: [];
		if (!rawList.length) throw new RequestError(400, "请输入名称。");
		if (rawList.length > 100)
			throw new RequestError(400, `单次最多新建 100 个${label}。`);
		createdNames = [...new Set(rawList.map(taxonomyName))];
		name = createdNames[0];
		const duplicates = createdNames.filter((item) => options.has(item));
		if (duplicates.length) {
			throw new RequestError(
				409,
				duplicates.length === 1
					? `已存在同名${label}「${duplicates[0]}」。`
					: `以下${label}已存在：${duplicates.join("、")}。`,
			);
		}
	} else if (action === "describe") {
		if (!options.has(name))
			throw new RequestError(409, `此${label}已变更，请刷新管理列表后重试。`);
	} else {
		if (!articles)
			throw new RequestError(409, `此${label}已变更，请刷新管理列表后重试。`);
		checkTaxonomyReferences(articles, references);
		if (action !== "sort" && catalog.warnings.length)
			throw new RequestError(
				409,
				`无法确认完整引用，请先检查 ${catalog.warnings[0]}。`,
			);
	}
	if (action === "rename" || action === "merge") {
		target = taxonomyName(target);
		if (target === name || options.has(target) !== (action === "merge"))
			throw new RequestError(
				409,
				action === "merge"
					? `请选择另一个已有${label}。`
					: `已存在同名${label}，请使用合并。`,
			);
	}
	const orderChanges = new Map();
	if (action === "sort") {
		const members = new Set(articles.map((article) => article.name));
		if (
			key !== "series" ||
			!Array.isArray(orders) ||
			!orders.every(
				(item) =>
					item &&
					members.has(item.name) &&
					(item.order === null || Number.isFinite(item.order)),
			)
		)
			throw new RequestError(400, "系列顺序无效。");
		for (const item of orders) orderChanges.set(item.name, item.order);
	}
	const pending = [];
	for (const article of action === "describe" ? [] : (articles ?? [])) {
		if (action === "sort" && !orderChanges.has(article.name)) continue;
		const { file, entry } = await managedFile(root, "posts", article.name);
		const old = await verifyRevision(file, entry, article.revision);
		const data = postProperties(old);
		const replacement = action === "remove" ? "" : target;
		const changes =
			action === "sort"
				? { seriesOrder: orderChanges.get(article.name) }
				: key === "tags"
					? {
							tags: data.tags.flatMap((tag) =>
								tag === name ? (replacement ? [replacement] : []) : [tag],
							),
						}
					: {
							[key]: replacement,
							...(key === "series" && !replacement && { seriesOrder: null }),
						};
		let content;
		try {
			content = editPostProperties(old, changes);
			validatePost(content);
			if (
				changes.seriesOrder === null &&
				Object.hasOwn(postProperties(content), "seriesOrder")
			)
				throw new RequestError(400, "请在 YAML 中清除继承的系列顺序。");
		} catch (error) {
			if (!(error instanceof RequestError)) throw error;
			throw new RequestError(error.status, `${article.name}：${error.message}`);
		}
		if (Buffer.byteLength(content) > fileLimit)
			throw new RequestError(413, `${article.name} 超过 2 MB。`);
		if (content !== old)
			pending.push({ ...article, file, entry, old, content });
	}
	const applied = [];
	try {
		for (const item of pending) {
			const current = await managedFile(root, "posts", item.name);
			try {
				await verifyRevision(current.file, current.entry, item.revision);
			} catch (error) {
				if (!(error instanceof RequestError)) throw error;
				throw new RequestError(error.status, `${item.name}：${error.message}`);
			}
			await saveAtomic(item.file, item.content, false, item.entry.mode);
			applied.push(item);
		}
		if (action !== "sort") {
			const next = new Set(catalog.saved[key] ?? []);
			if (action === "create") {
				for (const item of createdNames) next.add(item);
			} else if (action === "describe") {
				next.add(name);
			} else {
				next.delete(name);
			}
			if (action === "rename" || action === "merge") next.add(target);
			const nextDescriptions = new Map(
				Object.entries(catalog.saved.seriesDescriptions ?? {}),
			);
			if (key === "series") {
				if (action === "create" || action === "describe") {
					if (cleanDesc) nextDescriptions.set(name, cleanDesc);
					else nextDescriptions.delete(name);
				} else if (action === "rename") {
					const carried = cleanDesc ?? nextDescriptions.get(name) ?? "";
					nextDescriptions.delete(name);
					if (carried) nextDescriptions.set(target, carried);
					else nextDescriptions.delete(target);
				} else if (action === "merge") {
					const carried = nextDescriptions.get(name);
					nextDescriptions.delete(name);
					if (!nextDescriptions.has(target) && carried) {
						nextDescriptions.set(target, carried);
					}
				} else if (action === "remove") {
					nextDescriptions.delete(name);
				}
			}
			const nextSaved = {
				...catalog.saved,
				[key]: [...next],
			};
			if (nextDescriptions.size) {
				nextSaved.seriesDescriptions = Object.fromEntries(nextDescriptions);
			} else {
				delete nextSaved.seriesDescriptions;
			}
			await saveTaxonomyOptions(root, catalog, nextSaved);
		}
	} catch (error) {
		const failures = [];
		for (const item of applied.reverse()) {
			try {
				const current = await managedFile(root, "posts", item.name);
				await verifyRevision(
					current.file,
					current.entry,
					version(item.content),
				);
				await saveAtomic(item.file, item.old, false, item.entry.mode);
			} catch {
				failures.push(item.name);
			}
		}
		if (failures.length)
			throw new RequestError(
				409,
				`批量修改未完成，以下文件需要核对：${failures.join("、")}。`,
			);
		throw error;
	}
	return {
		updated: applied.length,
		...(action === "create" && { created: createdNames.length }),
	};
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

export async function saveMedia(root, name, data, replace, kind = "media") {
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
	const { file, entry } = await managedFile(root, kind, name, !replace);
	if (replace && !entry) throw new RequestError(404, "找不到要替换的图片。");
	if (!replace && entry)
		throw new RequestError(409, "同名图片已存在，可以在素材库选择替换。");
	await saveAtomic(file, data, !replace, entry?.mode ?? 0o644);
	return { name, url: mediaUrl(name) };
}

export async function getMedia(root, name, kind = "media") {
	const { file, entry } = await managedFile(root, kind, name);
	if (!entry) throw new RequestError(404, "找不到这张图片。");
	if (entry.size > uploadLimit) throw new RequestError(413, "图片超过 12 MB。");
	return {
		data: await readFile(file),
		type: contentTypes[path.extname(name).toLowerCase()],
	};
}

export async function deleteFile(root, kind, name, revision) {
	if (getCollection(kind).only)
		throw new RequestError(403, "此文件需保留在项目目录中。");
	const { file, entry } = await managedFile(root, kind, name);
	if (!entry) throw new RequestError(404, "找不到这个文件。");
	if (kind !== "media" && kind !== "album-photo" && kind !== "audio") {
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
	const matches = (key, patterns) =>
		patterns.some((prefix) => key === prefix || key.startsWith(`${prefix}.`));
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
		if (
			(group.include && !matches(key, group.include)) ||
			(group.exclude && matches(key, group.exclude)) ||
			(value === undefined &&
				parts[0] === "导航菜单" &&
				/^\d+$/.test(parts.at(-1)))
		)
			return;
		const display = describeConfig(parts);
		const known = ["site", "profile", "wallpaper", "announcement", "music"]
			.map((id) => groups[id])
			.find((item) => parts[0] === (item.variable ?? item.file))
			?.fields.find((item) => item.key === parts.slice(1).join("."));
		const kind = display.options
			? "select"
			: Array.isArray(value)
				? "json"
				: typeof value === "number"
					? "number"
					: typeof value === "string" && value.includes("\n")
						? "textarea"
						: "text";
		fields.push(
			fieldWithSource(
				field(key, known?.label ?? display.label, known?.kind ?? kind, {
					...known,
					key,
					section: display.section,
					options: known?.options ?? display.options,
					recordLabels: kind === "json" ? configRecordLabels(value) : undefined,
					recordOptions: kind === "json" ? configRecordOptions(key) : undefined,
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
	if (typeof value === "string") return value.length <= textValueLimit;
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

const albumTextFields = [
	"name",
	"description",
	"date",
	"location",
	"weather",
	"cover",
	"passwordHint",
];

export async function getSavedLocations(root) {
	const seen = new Set();
	const push = (val) => {
		const text = typeof val === "string" ? val.trim() : "";
		if (text && seen.size < 24) seen.add(text);
	};
	const [dynamics, posts, albumsData] = await Promise.all([
		listFiles(root, "dynamic").catch(() => []),
		listFiles(root, "posts").catch(() => []),
		getAlbums(root).catch(() => ({ albums: [] })),
	]);
	for (const item of dynamics) push(item.location);
	for (const item of posts) push(item.location);
	for (const item of albumsData.albums ?? []) push(item.location);
	return [...seen];
}

function checkAlbumId(id) {
	if (typeof id !== "string" || !isManagedSegment(id) || id === "index")
		throw new RequestError(400, "相册标识无效。");
}

async function readAlbums(root) {
	const current = await readConfig(root, "advanced-gallery");
	const parsed = ts.createSourceFile(
		current.file,
		current.source,
		ts.ScriptTarget.Latest,
		true,
	);
	const declarations = parsed.statements
		.filter(ts.isVariableStatement)
		.flatMap((statement) => [...statement.declarationList.declarations]);
	const list = unwrapped(
		initializer(findDeclaration(declarations, "galleryConfig"), "albums"),
	);
	const entries = [];
	for (const item of list && ts.isArrayLiteralExpression(list)
		? list.elements
		: []) {
		const node = unwrapped(item);
		const id = literalValue(unwrapped(initializer(node, "id")));
		if (typeof id !== "string" || !isManagedSegment(id)) continue;
		const values = Object.fromEntries(
			albumTextFields.map((field) => {
				const value = literalValue(unwrapped(initializer(node, field)));
				return [field, typeof value === "string" ? value : ""];
			}),
		);
		const tags = literalValue(unwrapped(initializer(node, "tags")));
		const password = initializer(node, "password");
		const passwordLiteral = password ? literalValue(unwrapped(password)) : "";
		const locked = [...albumTextFields, "tags", "password"].filter((field) => {
			const value = initializer(node, field);
			return value && literalValue(unwrapped(value)) === undefined;
		});
		entries.push({
			item,
			node,
			data: {
				id,
				...values,
				tags: Array.isArray(tags) ? tags : [],
				locked,
				protected: Boolean(password && passwordLiteral !== ""),
			},
		});
	}
	return {
		...current,
		list,
		entries,
		parsed,
		editable: Boolean(list && ts.isArrayLiteralExpression(list)),
	};
}

function albumCatalog({ entries, revision, editable }) {
	return { revision, editable, albums: entries.map(({ data }) => data) };
}

export async function getAlbums(root) {
	return albumCatalog(await readAlbums(root));
}

function albumEntry(current, id) {
	checkAlbumId(id);
	const matches = current.entries.filter(({ data }) => data.id === id);
	if (!matches.length) throw new RequestError(404, "找不到这个相册。");
	if (matches.length > 1)
		throw new RequestError(409, "相册标识重复，请先在源码中修正。");
	return matches[0];
}

function albumChanges(values) {
	if (!values || typeof values !== "object" || Array.isArray(values))
		throw new RequestError(400, "请填写相册资料。");
	const edits = Object.entries(values);
	for (const [key, value] of edits) {
		if (key === "tags") {
			if (
				Array.isArray(value) &&
				value.length <= 80 &&
				value.every((tag) => typeof tag === "string" && tag.length <= 120)
			)
				continue;
		} else if (key === "password") {
			if (typeof value === "string" && value.length <= 200) continue;
		} else if (
			albumTextFields.includes(key) &&
			typeof value === "string" &&
			value.length <= 2000 &&
			(key !== "name" || value.trim()) &&
			(key !== "date" || !value || /^\d{4}-\d{2}-\d{2}$/.test(value)) &&
			(key !== "cover" || !value || validHttp(value) || validImagePath(value))
		)
			continue;
		throw new RequestError(400, "相册资料的格式有误。");
	}
	return edits;
}

function lineIndent(source, offset) {
	const start = source.lastIndexOf("\n", offset - 1) + 1;
	return /^[ \t]*/.exec(source.slice(start, offset))[0];
}

function appendAlbum(source, list, parsed, entry) {
	const opening = list.getStart(parsed);
	const closing = list.getEnd() - 1;
	const closingLine = source.lastIndexOf("\n", closing - 1) + 1;
	const closingOnItsOwnLine =
		closingLine > opening &&
		/^[ \t]*$/.test(source.slice(closingLine, closing));
	const offset = closingOnItsOwnLine ? closingLine : closing;
	const eol = source.includes("\r\n") ? "\r\n" : "\n";
	const indent = lineIndent(source, opening);
	const itemIndent = `${indent}\t`;
	const text = JSON.stringify(entry, null, "\t").replaceAll(
		"\n",
		eol + itemIndent,
	);
	let next =
		source.slice(0, offset) +
		(closingOnItsOwnLine ? "" : eol) +
		itemIndent +
		text +
		"," +
		eol +
		(closingOnItsOwnLine ? "" : indent) +
		source.slice(offset);
	const last = list.elements.at(-1);
	if (last && !list.elements.hasTrailingComma)
		next = `${next.slice(0, last.getEnd())},${next.slice(last.getEnd())}`;
	return next;
}

export async function saveAlbum(
	root,
	id,
	{ values, revision, create, remove },
) {
	checkAlbumId(id);
	const current = await readAlbums(root);
	if (current.revision !== revision)
		throw new RequestError(409, "相册资料已有新版本，请重新打开后再保存。");
	if (!current.editable) throw new RequestError(409, "相册列表由源码生成。");
	const { source, list, parsed } = current;
	let next;
	if (create === true) {
		if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id))
			throw new RequestError(400, "相册标识请使用小写字母、数字和连字符。");
		if (current.entries.some(({ data }) => data.id === id))
			throw new RequestError(409, "相册标识已存在。");
		const edits = albumChanges(values).filter(
			([key, value]) =>
				key === "name" ||
				(Array.isArray(value) ? value.length > 0 : value !== ""),
		);
		if (!values.name) throw new RequestError(400, "请填写相册名称。");
		next = appendAlbum(source, list, parsed, {
			id,
			...Object.fromEntries(edits),
		});
	} else {
		const { node, item, data } = albumEntry(current, id);
		if (remove === true) {
			const children = list
				.getChildren(parsed)
				.find((child) => child.kind === ts.SyntaxKind.SyntaxList)
				.getChildren(parsed);
			const index = children.indexOf(item);
			const comma = [children[index + 1], children[index - 1]].find(
				(child) => child?.kind === ts.SyntaxKind.CommaToken,
			);
			next = source;
			for (const part of [item, ...(comma ? [comma] : [])].sort(
				(a, b) => b.pos - a.pos,
			))
				next = next.slice(0, part.getStart(parsed)) + next.slice(part.getEnd());
		} else {
			const edits = [];
			const additions = [];
			for (const [key, value] of albumChanges(values)) {
				if (data.locked.includes(key))
					throw new RequestError(400, "此资料由源码生成。");
				if (
					key !== "password" &&
					JSON.stringify(value) === JSON.stringify(data[key])
				)
					continue;
				const property = initializer(node, key);
				if (property) {
					const start = property.getStart(parsed);
					edits.push({
						start,
						end: property.getEnd(),
						text: serialize(value, source, start),
					});
				} else if (
					value !== "" &&
					(!Array.isArray(value) || value.length > 0)
				) {
					additions.push(`${key}: ${JSON.stringify(value)}`);
				}
			}
			if (additions.length) {
				const start = node.getStart(parsed) + 1;
				const eol = /^\r?\n/.exec(source.slice(start))?.[0];
				const separator = eol
					? `${eol + lineIndent(source, start - 1)}\t`
					: " ";
				edits.push({
					start,
					end: start,
					text: `${separator + additions.join(`,${separator}`)},`,
				});
			}
			next = source;
			for (const { start, end, text } of edits.sort(
				(a, b) => b.start - a.start,
			))
				next = next.slice(0, start) + text + next.slice(end);
		}
	}
	if (source !== next)
		await saveAtomic(current.file, next, false, current.entry.mode);
	return getAlbums(root);
}

function photoName(id, name) {
	if (typeof name !== "string" || name.includes("/"))
		throw new RequestError(400, "照片文件名无效。");
	return `${id}/${name}`;
}

function photoAddress(id, name) {
	return `/gallery/${encodeURIComponent(id)}/${encodeURIComponent(name)}`;
}

async function albumUrls(base) {
	const file = path.join(base, "urls.txt");
	const entry = await info(file);
	if (entry && (!entry.isFile() || entry.isSymbolicLink()))
		throw new RequestError(403, "不能编辑此相册的图片链接文件。");
	const text = entry ? await readText(file, entry) : "";
	return { file, entry, text };
}

export async function getAlbumPhotos(root, id) {
	albumEntry(await readAlbums(root), id);
	const base = await directory(root, ["public", "gallery", id], false);
	if (!base) return [];
	const images = (await readdir(base, { withFileTypes: true }))
		.filter(
			(file) =>
				file.isFile() &&
				isAlbumFileName(file.name) &&
				collections["album-photo"].extensions.includes(
					path.extname(file.name).toLowerCase(),
				),
		)
		.map(({ name }) => ({ name, url: photoAddress(id, name) }))
		.sort(
			(a, b) =>
				Number(/^cover\./i.test(b.name)) - Number(/^cover\./i.test(a.name)) ||
				(a.name < b.name ? -1 : Number(a.name > b.name)),
		);
	const { text } = await albumUrls(base);
	const urls = [
		...new Set(
			text
				.split(/\r?\n/)
				.map((line) => line.trim())
				.filter((line) => validHttp(line) || motionPhotoCoverId(line)),
		),
	];
	return [
		...images,
		...urls.map((url) => {
			const motion = motionPhotoCoverId(url);
			return { url, remote: true, ...(motion && { motion }) };
		}),
	];
}

export async function getAlbumPhoto(root, id, name, thumbnail = false) {
	albumEntry(await readAlbums(root), id);
	const relative = photoName(id, name);
	if (!thumbnail) return getMedia(root, relative, "album-photo");
	const { file, entry } = await managedFile(root, "album-photo", relative);
	if (!entry) throw new RequestError(404, "找不到这张照片。");
	const data = await sharp(file, { limitInputPixels: 40_000_000 })
		.rotate()
		.resize(480, 360, { fit: "inside", withoutEnlargement: true })
		.webp()
		.toBuffer()
		.catch(() => null);
	if (!data) throw new RequestError(400, "无法生成这张照片的缩略图。");
	return { data, type: "image/webp" };
}

export async function saveAlbumPhoto(root, id, name, data) {
	albumEntry(await readAlbums(root), id);
	await saveMedia(root, photoName(id, name), data, false, "album-photo");
}

export async function saveMotionPhoto(root, data, album) {
	let links;
	if (album !== null) {
		albumEntry(await readAlbums(root), album);
		const base = await directory(root, ["public", "gallery", album], true);
		links = await albumUrls(base);
	}
	const base = await directory(
		root,
		["public", "assets", "motion-photos"],
		true,
	);
	let saved;
	try {
		saved = await writeMotionPhoto(base, data);
		if (links) {
			const { text, file, entry } = links;
			const eol = text.includes("\r\n") ? "\r\n" : "\n";
			const next =
				text + (text && !text.endsWith("\n") ? eol : "") + saved.url + eol;
			if (Buffer.byteLength(next) > fileLimit)
				throw new RequestError(413, "图片链接文件超过 2 MB。");
			await saveAtomic(file, next, !entry, entry?.mode ?? 0o644);
		}
		return saved;
	} catch (error) {
		if (saved)
			await rm(path.join(base, saved.id), {
				recursive: true,
				force: true,
			}).catch(console.error);
		if (error instanceof MotionPhotoError)
			throw new RequestError(error.status, error.message);
		throw error;
	}
}

export async function getMotionPhotoCover(root, id) {
	if (!motionPhotoId.test(id ?? ""))
		throw new RequestError(404, "找不到实况照片。");
	const base = await directory(
		root,
		["public", "assets", "motion-photos", id],
		false,
	);
	if (!base) throw new RequestError(404, "找不到实况照片。");
	const file = path.join(base, "cover.jpg");
	const entry = await info(file);
	if (!entry?.isFile() || entry.isSymbolicLink())
		throw new RequestError(404, "找不到实况照片。");
	return readFile(file);
}

export async function changeAlbumPhotos(
	root,
	id,
	{ url, name, remove = false },
) {
	const { data } = albumEntry(await readAlbums(root), id);
	if (remove && typeof name === "string") {
		const address = photoAddress(id, name);
		if (data.cover === address || data.cover === `/gallery/${id}/${name}`)
			throw new RequestError(409, "请先取消这张照片的封面指定，再删除它。");
		await deleteFile(root, "album-photo", photoName(id, name));
		return;
	}
	if (
		(!validHttp(url) && !(remove && motionPhotoCoverId(url))) ||
		url.length > 2000 ||
		/\s/.test(url)
	)
		throw new RequestError(400, "请填写有效的 HTTP 或 HTTPS 图片地址。");
	if (remove && data.cover === url)
		throw new RequestError(409, "请先取消这张图片的封面指定，再移除链接。");
	const base = await directory(root, ["public", "gallery", id], !remove);
	if (!base) return;
	const { file, entry, text } = await albumUrls(base);
	const eol = text.includes("\r\n") ? "\r\n" : "\n";
	const lines = text.split(/\r?\n/);
	if (!remove && lines.some((line) => line.trim() === url)) return;
	const next = remove
		? lines.filter((line) => line.trim() !== url).join(eol)
		: `${text}${text && !text.endsWith("\n") ? eol : ""}${url}${eol}`;
	if (Buffer.byteLength(next) > fileLimit)
		throw new RequestError(413, "图片链接文件超过 2 MB。");
	if (next !== text) await saveAtomic(file, next, !entry, entry?.mode ?? 0o644);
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
	const url = `/assets/music/${actualName.split("/").map(encodeURIComponent).join("/")}`;
	if (entry && playlist.value.some((song) => song.url === url)) return config;
	const tags = await readMusicTags(content, actualName);
	const song = {
		name: tags.title || path.posix.basename(stem),
		artist: tags.artist,
		url,
		cover: "",
		lrc: tags.lyrics,
	};
	const created = [];
	try {
		if (!entry) {
			await saveAtomic(file, content, true, 0o644);
			created.push(file);
		}
		if (tags.cover) {
			const name = `music-cover-${randomUUID()}.webp`;
			const cover = await managedFile(root, "media", name, true);
			await saveAtomic(cover.file, tags.cover, true, 0o644);
			created.push(cover.file);
			song.cover = mediaUrl(name);
		}
		if (tags.lyrics.length > textValueLimit) {
			const base = await directory(
				root,
				["public", "assets", "music", "lrc"],
				true,
			);
			const name = `${randomUUID()}.lrc`;
			const lyrics = path.join(base, name);
			await saveAtomic(lyrics, tags.lyrics, true, 0o644);
			created.push(lyrics);
			song.lrc = `/assets/music/lrc/${name}`;
		}
		return await saveConfig(root, "localmusic", {
			revision: config.revision,
			values: { "local.playlist": [...playlist.value, song] },
		});
	} catch (error) {
		await Promise.allSettled(created.map((asset) => unlink(asset)));
		throw error;
	}
}

export async function getOverview(root, publish) {
	const [
		posts,
		dynamic,
		projects,
		media,
		albumsCatalog,
		pagesConfig,
		friendsConfig,
		announcement,
		displayConfig,
	] = await Promise.all([
		listFiles(root, "posts").catch(() => []),
		listFiles(root, "dynamic").catch(() => []),
		listFiles(root, "projects").catch(() => []),
		listFiles(root, "media").catch(() => []),
		getAlbums(root).catch(() => ({ albums: [] })),
		getConfig(root, "pages").catch(() => ({ fields: [], revision: "" })),
		getConfig(root, "friends").catch(() => ({ fields: [] })),
		getConfig(root, "advanced-announcement").catch(() => ({
			fields: [],
			revision: "",
		})),
		getConfig(root, "advanced-display").catch(() => ({
			fields: [],
			revision: "",
		})),
	]);
	const albumPhotoCounts = await Promise.all(
		albumsCatalog.albums.map((album) =>
			getAlbumPhotos(root, album.id)
				.then((items) => items.length)
				.catch(() => 0),
		),
	);
	const friendsList = friendsConfig.fields[0]?.value;
	const friends = Array.isArray(friendsList) ? friendsList : [];
	return {
		counts: {
			posts: posts.length,
			postDrafts: posts.filter((item) => item.draft).length,
			postPinned: posts.filter((item) => item.pinned).length,
			dynamic: dynamic.length,
			projects: projects.length,
			projectDrafts: projects.filter((item) => item.draft).length,
			albums: albumsCatalog.albums.length,
			photos: albumPhotoCounts.reduce((sum, count) => sum + count, 0),
			media: media.length,
			friends: friends.length,
			friendsEnabled: friends.filter((item) => item?.enabled !== false).length,
		},
		recentPosts: posts.slice(0, 5),
		recentDynamic: dynamic.slice(0, 4),
		pages: {
			revision: pagesConfig.revision,
			fields: pagesConfig.fields,
		},
		announcement,
		display: {
			revision: displayConfig.revision,
			enableField:
				displayConfig.fields.find(
					(item) => item.key === "displaySettingsConfig.enable",
				) ?? null,
		},
		publish,
	};
}
