import { readDraft, removeDraft, storeDraft } from "./drafts.js";
import { galleryManager } from "./gallery.js";
import { markdownEditor } from "./markdown-editor.js";
import { postPropertiesEditor } from "./post-properties.js";
import { postTaxonomyManager } from "./post-taxonomy.js";
import { button, cardHeader, element, help, icon } from "./ui.js";

const byId = (id) => document.getElementById(id);
const view = byId("view");
const themeButtons = document.querySelectorAll("#theme, #login-theme");
const themeStorageKey = "firefly-admin-theme";
const android = /\bFireflyAdminAndroid\//.test(navigator.userAgent);
const androidPublishPage = "firefly-admin-android-publish";
const pages = {
	config: ["设置", "管理站点、组件、页面和媒体设置。"],
	posts: ["文章", "编辑 Markdown 文章，保存后即可在后台发布。"],
	projects: ["项目管理", "管理博客项目的简介、状态、封面、链接和正文。"],
	dynamic: ["说说", "更新博客上的短文和日常记录。"],
	gallery: ["相册管理", "上传和预览照片，整理相册并设置封面。"],
	media: ["图片", "上传博客图片，复制地址后插入文章、说说或站点配置。"],
	publish: ["发布", "构建静态站点，成功后更新线上博客。"],
};
const initialGroup = "advanced-site";
const projectStatuses = {
	"": "未设置",
	planning: "计划中",
	developing: "开发中",
	published: "已发布",
	archived: "已归档",
};
const docsRoot = "https://docs-firefly.cuteleaf.cn/zh/guide/";
const fixedPages = {
	about: {
		title: "关于页",
		file: "about.md",
	},
	guestbook: {
		title: "留言页",
		file: "guestbook.md",
	},
	footer: {
		title: "页脚",
		file: "FooterConfig.html",
	},
};
let settingsCatalog;
const dateFormat = new Intl.DateTimeFormat("zh-CN", {
	dateStyle: "medium",
	timeStyle: "short",
});
const state = {
	page: "config",
	group: initialGroup,
	loaded: false,
	dirty: false,
	generation: 0,
	document: null,
	files: [],
};
let publishTimer;
let publishQuery = 0;
let noticeTimer;
let draftTimer;
let documentCheckpoint;

function inlineFeedback(text = "") {
	byId("main-feedback").textContent = text;
	byId("main-feedback").hidden = !text;
}
function announce(text) {
	const notice = byId("notice");
	notice.textContent = text;
	notice.hidden = false;
	clearTimeout(noticeTimer);
	noticeTimer = setTimeout(() => {
		notice.hidden = true;
	}, 4200);
}
function changed() {
	state.dirty = true;
	if (documentCheckpoint) {
		clearTimeout(draftTimer);
		draftTimer = setTimeout(checkpointDraft, 300);
	}
}
function checkpointDraft() {
	clearTimeout(draftTimer);
	if (!state.dirty) return;
	documentCheckpoint?.();
}
function mayLeave() {
	if (!state.dirty) return true;
	checkpointDraft();
	return window.confirm("有尚未保存到服务器的修改，确定离开？");
}
function setTheme(value) {
	const mode =
		value ||
		(matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
	document.documentElement.dataset.theme = mode;
	for (const button of themeButtons) {
		button.setAttribute(
			"aria-label",
			mode === "dark" ? "切换浅色配色" : "切换深色配色",
		);
		button.lastElementChild.replaceWith(icon(mode === "dark" ? "sun" : "moon"));
	}
}
function showSession(active) {
	state.loaded = active;
	byId("login").hidden = active;
	byId("shell").hidden = !active;
	if (!active) {
		checkpointDraft();
		documentCheckpoint = undefined;
		clearTimeout(publishTimer);
		state.dirty = false;
		state.generation++;
		view.replaceChildren();
		byId("login-password").focus();
	}
}
async function request(url, options = {}) {
	const headers = { ...options.headers };
	let payload = options.body;
	if (options.json !== undefined) {
		headers["Content-Type"] = "application/json";
		payload = JSON.stringify(options.json);
	}
	const response = await fetch(url, {
		method: options.method,
		body: payload,
		headers,
		signal: options.signal,
	});
	const data = await response.json();
	if (!response.ok) {
		if (response.status === 401 && state.loaded) showSession(false);
		throw new Error(data.error || "请求失败，请稍后再试。");
	}
	return data;
}
async function withFeedback(action, control) {
	inlineFeedback();
	if (control) control.disabled = true;
	try {
		await action();
	} catch (error) {
		inlineFeedback(error.message);
	} finally {
		if (control) control.disabled = false;
	}
}
function fileApi(kind, name, route = "file", extra = {}) {
	return `/api/${route}?${new URLSearchParams({ kind, name, ...extra })}`;
}
function updateSite(data) {
	const values = Object.fromEntries(
		data.fields.map(({ key, value }) => [
			key.replace(/^siteConfig\./, ""),
			value,
		]),
	);
	const name = values.title || "Firefly";
	byId("brand-name").textContent = name;
	byId("hero-site").textContent = name;
	byId("login-brand-name").textContent = name;
	byId("topbar-site").textContent = `${name} 工作台`;
	document.title = `${name} · 管理后台`;
	const rgb = values["themeColor.rgb"];
	if (
		Array.isArray(rgb) &&
		rgb.length === 3 &&
		rgb.every(
			(channel) => Number.isInteger(channel) && channel >= 0 && channel <= 255,
		)
	) {
		document.documentElement.style.setProperty("--theme-color", rgbHex(rgb));
	}
	const link = byId("site-link");
	const url =
		typeof values.site_url === "string" ? URL.parse(values.site_url) : null;
	link.hidden = !url || !["http:", "https:"].includes(url.protocol);
	if (!link.hidden) link.href = url.href;
}

function rgbChannels(text) {
	const parts = text.trim().split(/\s*[,，]\s*/);
	if (
		parts.length !== 3 ||
		!parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
	)
		return null;
	return parts.map(Number);
}

function rgbHex(rgb) {
	return `#${rgb.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

function controlValue(field, control) {
	if (field.kind === "toggle") return control.checked;
	if (field.kind === "number") return control.valueAsNumber;
	if (field.kind === "rgb") {
		const rgb = rgbChannels(control.value);
		if (!rgb)
			throw new Error("主题色需要三个 0–255 的 RGB 整数，例如 34, 185, 136。");
		return rgb;
	}
	if (field.kind === "lines" || field.kind === "images") {
		return control.value
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean);
	}
	return control.value.trim();
}

async function navigate(page, group = initialGroup, focus = false) {
	if (!mayLeave()) return;
	clearTimeout(publishTimer);
	documentCheckpoint = undefined;
	state.dirty = false;
	state.page = page;
	if (android) {
		if (page === "publish") localStorage.setItem(androidPublishPage, "1");
		else localStorage.removeItem(androidPublishPage);
	}
	state.group = group;
	state.document = null;
	const generation = ++state.generation;
	inlineFeedback();
	for (const nav of document.querySelectorAll("[data-route]")) {
		if (nav.dataset.route === page) nav.setAttribute("aria-current", "page");
		else nav.removeAttribute("aria-current");
	}
	byId("page-title").textContent = pages[page][0];
	byId("page-description").textContent = pages[page][1];
	byId("topbar-current").textContent = pages[page][0];
	const loading = element("div", "card card-body empty", "正在加载…");
	if (page === "config" && settingsCatalog) renderSettings(loading);
	else view.replaceChildren(loading);
	if (focus) byId("main").focus();
	await withFeedback(async () => {
		if (page === "gallery" || (page === "config" && group === "gallery")) {
			if (page === "config")
				settingsCatalog ??= await request("/api/config-modules");
			const albums = await request("/api/albums");
			if (generation !== state.generation) return;
			const manager = galleryManager(albums, {
				request,
				changed,
				mayLeave,
				dirty: () => state.dirty,
				clean: () => {
					state.dirty = false;
				},
				notify: announce,
			});
			if (page === "config") renderSettings(manager);
			else {
				const layout = button("相册布局", { icon: "settings" });
				layout.addEventListener(
					"click",
					() => void navigate("config", "advanced-gallery", true),
				);
				view.replaceChildren(
					manager,
					element("div", "gallery-page-actions", layout),
				);
			}
		} else if (page === "config") {
			settingsCatalog ??= await request("/api/config-modules");
			if (generation !== state.generation) return;
			if (group === "post-taxonomy") {
				const data = await request("/api/post-taxonomy");
				if (generation === state.generation)
					renderSettings(
						postTaxonomyManager(data, { request, notify: announce }),
					);
				return;
			}
			if (Object.hasOwn(fixedPages, group)) {
				const config = fixedPages[group];
				const document = await request(fileApi(group, config.file));
				if (generation === state.generation) renderFixedPage(config, document);
				return;
			}
			const options = await request(`/api/config/${group}`);
			if (generation !== state.generation) return;
			if (group === initialGroup) updateSite(options);
			renderConfig(options);
		} else if (page === "publish") {
			await refreshPublish(generation);
		} else {
			const files = await request(`/api/files?kind=${page}`);
			if (generation !== state.generation) return;
			state.files = files;
			if (page === "media") renderMedia();
			else renderDocuments();
		}
	});
}

function renderSettings(content) {
	const { categories, modules } = settingsCatalog;
	const selected = modules.find((item) => item.id === state.group);
	const category = selected.category;
	const tabs = element("nav", "card settings-categories");
	tabs.setAttribute("aria-label", "配置分类");
	for (const item of categories) {
		const tab = button(item.title, { icon: item.icon });
		tab.setAttribute("aria-pressed", String(item.id === category));
		tab.addEventListener("click", () => {
			if (item.id !== category)
				void navigate(
					"config",
					modules.find((config) => config.category === item.id).id,
					true,
				);
		});
		tabs.append(tab);
	}
	const list = element("nav", "settings-links");
	list.setAttribute("aria-label", "配置模块");
	const search = element("input");
	search.type = "search";
	search.id = "settings-search";
	search.placeholder = "例如相册、Meting";
	const searchLabel = element("label", "", "搜索配置模块");
	searchLabel.htmlFor = search.id;
	function renderList() {
		const query = search.value.trim().toLowerCase();
		const shown = modules.filter((item) =>
			query
				? [
						item.name,
						item.description,
						categories.find((category) => category.id === item.category).title,
					].some((text) => text.toLowerCase().includes(query))
				: item.category === category,
		);
		const buttons = shown.map((item) => {
			const action = button(item.name);
			if (item.id === state.group) action.setAttribute("aria-current", "page");
			action.addEventListener("click", () => {
				if (item.id !== state.group) void navigate("config", item.id, true);
			});
			return action;
		});
		list.replaceChildren(
			...(buttons.length ? buttons : [help("未找到匹配模块。")]),
		);
	}
	renderList();
	search.addEventListener("input", renderList);
	const sidebar = element(
		"aside",
		"card settings-index",
		element("div", "field settings-search", searchLabel, search),
		list,
	);
	const contentPane = element("div", "settings-content", content);
	if (selected.doc) {
		const docs = element("a", "settings-doc", "Firefly 文档", icon("external"));
		docs.href = `${docsRoot + selected.doc}.html`;
		docs.target = "_blank";
		docs.rel = "noopener noreferrer";
		contentPane.append(docs);
	}
	view.replaceChildren(
		tabs,
		element("div", "settings-layout", sidebar, contentPane),
	);
}

function renderFixedPage(config, data) {
	const group = state.group;
	const form = element("form", "card");
	const field = element("div", "card-body field");
	let input;
	if (group === "footer") {
		input = element("textarea", "source");
		input.id = "fixed-page-source";
		input.value = data.content;
		input.spellcheck = false;
		const label = element("label", "", "页脚 HTML");
		label.htmlFor = input.id;
		input.addEventListener("input", changed);
		field.append(label, input);
	} else {
		input = markdownEditor({
			id: "fixed-page-source",
			value: data.content,
			request,
			changed,
		});
		field.append(input.editor);
	}
	const save = button(`保存${config.title}`, {
		type: "submit",
		icon: "save",
		style: "primary",
	});
	form.append(
		cardHeader(`编辑${config.title}`),
		field,
		element("footer", "card-foot", help("发布后更新线上页面。"), save),
	);
	form.addEventListener("submit", (event) => {
		event.preventDefault();
		const generation = state.generation;
		void withFeedback(async () => {
			const saved = await request(fileApi(group, config.file), {
				method: "PUT",
				json: { content: input.value, revision: data.revision },
			});
			if (generation !== state.generation) return;
			state.dirty = false;
			renderFixedPage(config, saved);
			announce(`${config.title}已保存。`);
			view.querySelector("button[type=submit]").focus();
		}, save);
	});
	renderSettings(form);
}

const recordFields = {
	friends: [
		["title", "网站名称", "text", true],
		["siteurl", "网站链接", "url", true],
		["imgurl", "头像或 Logo"],
		["desc", "网站简介"],
		["tags", "标签（每行一个）", "lines"],
		["weight", "排序权重", "number"],
		["enabled", "启用友链", "toggle"],
	],
	tracks: [
		["name", "曲名", "text", true],
		["artist", "艺术家"],
		["url", "音频地址", "text", true],
		["cover", "封面地址"],
		["lrc", "歌词或 LRC 文件地址", "textarea"],
	],
};

const listTemplates = {
	favicon: { src: "", theme: "", sizes: "" },
	links: { name: "", url: "", icon: "", showName: false },
	children: { name: "", url: "", icon: "", external: false },
	notes: { title: "", content: "" },
	methods: {
		name: "",
		icon: "",
		qrCode: "",
		link: "",
		description: "",
		enabled: true,
	},
	sponsors: { name: "", avatar: "", amount: "", date: "" },
	booknavConfig: { id: "", name: "", icon: "", desc: "", weight: 0, items: [] },
	items: { title: "", url: "", icon: "", desc: "" },
	fontsList: {
		name: "",
		cssVariable: "",
		provider: "",
		weights: [],
		styles: [],
		subsets: [],
		fallbacks: [],
	},
	leftComponents: {
		type: "",
		enable: true,
		position: "top",
		showOnPostPage: true,
	},
	rightComponents: {
		type: "",
		enable: true,
		position: "top",
		showOnPostPage: true,
	},
	mobileBottomComponents: { type: "", enable: true, showOnPostPage: true },
	model: { path: "", volume: 0, scale: 1, x: 0, y: 0 },
};

const fallbackRecordLabels = {
	name: "名称",
	title: "标题",
	content: "内容",
	url: "链接地址",
	icon: "图标",
	type: "组件类型",
	enable: "启用",
	enabled: "启用",
	position: "位置",
	showOnPostPage: "在文章页显示",
	showName: "显示名称",
	external: "在新标签页打开",
	src: "图片地址",
	theme: "配色",
	sizes: "尺寸",
	desc: "简介",
	description: "简介",
	id: "标识",
	weight: "排序权重",
	items: "条目",
	date: "日期",
	avatar: "头像",
	amount: "金额",
	qrCode: "二维码",
	link: "链接地址",
	path: "文件地址",
	scale: "缩放",
	volume: "音量",
	x: "水平偏移",
	y: "垂直偏移",
	cssVariable: "CSS 字体变量",
	provider: "字体提供方",
	weights: "字重",
	styles: "字形",
	subsets: "字符集",
	fallbacks: "后备字体",
	label: "名称",
	action: "动作",
};

function translatedSelect(options, current) {
	const select = element("select");
	for (const [value, label] of Object.entries(options)) {
		const option = element("option", "", label);
		option.value = value;
		select.append(option);
	}
	const value = current ?? "";
	if (!Object.hasOwn(options, value)) {
		const option = element("option", "", value ? "当前自定义值" : "请选择");
		option.value = value;
		option.disabled = !value;
		if (value) option.title = value;
		select.prepend(option);
	}
	select.value = value;
	return select;
}

function arrayEditor(field, id) {
	let serial = 0;
	const rootKey = field.key.split(".").at(-1);
	const propertyLabel = (key) =>
		field.recordLabels?.[key] ??
		fallbackRecordLabels[key] ??
		(key === rootKey ? field.label : `自定义项（${key}）`);
	const optionsFor = (key) => field.recordOptions?.[key];
	function recordTitle(value) {
		const types = optionsFor("type");
		const typeLabel =
			value.type && types
				? Object.hasOwn(types, value.type)
					? types[value.type]
					: "自定义组件"
				: "";
		return (
			value.name ||
			value.title ||
			value.label ||
			typeLabel ||
			value.src ||
			"列表项"
		);
	}
	const templateFor = (key) =>
		["items", "extraItems"].includes(key) && field.key.includes(".menus.")
			? { icon: "", label: "", action: "" }
			: listTemplates[key];

	function controlFor(value, key, label, fresh, listEntry = false) {
		if (Array.isArray(value)) {
			const list = listFor(value, key);
			return {
				node: element(
					"div",
					"array-nested",
					element("h4", "", label),
					list.node,
				),
				read: list.read,
			};
		}
		if (value && typeof value === "object") {
			const details = element("details", "array-nested");
			const properties = objectFields(value, key, fresh);
			details.append(element("summary", "", label), properties.node);
			return { node: details, read: properties.read };
		}
		const kind = typeof value;
		const options = kind === "string" ? optionsFor(key) : undefined;
		const control = options
			? translatedSelect(options, value)
			: element(
					kind === "string" && value.includes("\n") ? "textarea" : "input",
				);
		control.id = `${id}-entry-${++serial}`;
		control.disabled = field.readOnly;
		if (kind === "number") {
			control.type = "number";
			control.step = "any";
			control.required = true;
		}
		if (kind === "boolean") {
			control.type = "checkbox";
			control.checked = value;
		} else {
			control.value = value ?? "";
			control.required ||=
				fresh &&
				(Boolean(options && listEntry) ||
					[
						"id",
						"name",
						"title",
						"url",
						"type",
						"src",
						"action",
						"provider",
						"cssVariable",
					].includes(key));
		}
		control.addEventListener("input", changed);
		const caption = element("label", kind === "boolean" ? "toggle" : "", label);
		caption.htmlFor = control.id;
		if (kind === "boolean") caption.append(control);
		return {
			node: element(
				"div",
				"field",
				caption,
				...(kind === "boolean" ? [] : [control]),
			),
			read: () =>
				kind === "boolean"
					? control.checked
					: kind === "number"
						? control.valueAsNumber
						: control.value,
		};
	}

	function objectFields(value, key, fresh) {
		const defaults = templateFor(key) ?? {};
		const controls = [];
		const grid = element("div", "fields");
		for (const [property, original] of Object.entries({
			...defaults,
			...value,
		})) {
			if (original === null) continue;
			const control = controlFor(
				original,
				property,
				propertyLabel(property),
				fresh,
			);
			controls.push([property, control.read, original]);
			grid.append(control.node);
		}
		return {
			node: grid,
			read() {
				const result = { ...value };
				for (const [property, read, initial] of controls) {
					const next = read();
					if (
						fresh &&
						next === "" &&
						optionsFor(property) &&
						!Object.hasOwn(optionsFor(property), "")
					) {
						delete result[property];
						continue;
					}
					if (
						Object.hasOwn(value, property) ||
						JSON.stringify(next) !== JSON.stringify(initial)
					)
						result[property] = next;
				}
				return result;
			},
		};
	}

	function listFor(values, key) {
		const rows = new Map();
		const list = element("div", "array-rows");
		const add = button("添加一项", { icon: "plus" });
		add.disabled = field.readOnly;
		const empty = help("列表为空。");
		function append(value, fresh) {
			const record =
				value && typeof value === "object" && !Array.isArray(value);
			const row = element("div", record ? "array-card" : "array-row");
			const control = record
				? objectFields(value, key, fresh)
				: controlFor(value, key, propertyLabel(key), fresh, true);
			const up = button("上移");
			const remove = button("移除", { style: "danger" });
			up.disabled = remove.disabled = field.readOnly;
			up.addEventListener("click", () => {
				if (!row.previousElementSibling) return;
				list.insertBefore(row, row.previousElementSibling);
				changed();
				up.focus();
			});
			remove.addEventListener("click", () => {
				rows.delete(row);
				row.remove();
				empty.hidden = rows.size > 0;
				changed();
				add.focus();
			});
			if (record) {
				const details = element("details", "array-details");
				const title = element("summary", "", String(recordTitle(value)));
				details.open = fresh;
				control.node.addEventListener("input", () => {
					title.textContent = String(recordTitle(control.read()));
				});
				details.append(title, control.node);
				row.append(details);
			} else row.append(control.node);
			row.append(element("div", "actions", up, remove));
			rows.set(row, control.read);
			list.append(row);
			empty.hidden = true;
		}
		for (const value of values) append(value, false);
		add.addEventListener("click", () => {
			const example = values[0];
			const template = templateFor(key);
			const item =
				template ??
				(example && typeof example === "object"
					? Object.fromEntries(
							Object.entries(example).map(([name, value]) => [
								name,
								typeof value === "string" ? "" : value,
							]),
						)
					: typeof example === "number"
						? 0
						: typeof example === "boolean"
							? false
							: "");
			append(item, true);
			changed();
			list.lastElementChild.querySelector("select, input, textarea")?.focus();
		});
		return {
			node: element("div", "array-editor", list, empty, add),
			read: () => Array.from(list.children, (row) => rows.get(row)()),
		};
	}
	return listFor(field.value, rootKey);
}

function recordEditor(field) {
	const container = element("div", "record-list");
	const rows = new Map();
	const list = element("div", "record-list");
	const friends = field.kind === "friends";
	const label = friends ? "友链" : "曲目";
	let count = 0;
	function add(value) {
		count++;
		const inputs = new Map();
		const row = element(
			"fieldset",
			"record",
			element("legend", "", value[friends ? "title" : "name"] || `新${label}`),
		);
		const grid = element("div", "fields");
		for (const [key, text, kind = "text", required = false] of recordFields[
			field.kind
		]) {
			const multi = kind === "textarea" || kind === "lines";
			const slot = element("div", multi ? "field wide" : "field");
			const input = multi ? element("textarea") : element("input");
			input.id = `record-${count}-${key}`;
			if (!multi) input.type = kind === "toggle" ? "checkbox" : kind;
			input.required = required || kind === "number";
			input.disabled = field.readOnly;
			if (kind === "number") input.step = "any";
			if (kind === "toggle") input.checked = value[key] ?? false;
			else
				input.value =
					kind === "lines" ? (value[key] || []).join("\n") : (value[key] ?? "");
			const caption = element("label", kind === "toggle" ? "toggle" : "", text);
			caption.htmlFor = input.id;
			if (kind === "toggle") {
				caption.append(input);
				slot.append(caption);
			} else if (!friends && key === "cover") {
				const upload = button("上传封面图", { icon: "image" });
				upload.disabled = field.readOnly;
				upload.addEventListener("click", () => {
					chooseFile(".avif,.gif,.jpeg,.jpg,.png,.webp", (file) =>
						withFeedback(async () => {
							const extension = /\.(avif|gif|jpe?g|png|webp)$/i.exec(
								file.name,
							)?.[0];
							if (!extension) throw new Error("请选择支持的封面图片。");
							if (file.size > 12 * 1024 * 1024)
								throw new Error("封面图超过 12 MB。");
							const name = `music-cover-${crypto.randomUUID()}${extension.toLowerCase()}`;
							input.readOnly = true;
							try {
								const { url } = await request(fileApi("media", name, "media"), {
									method: "PUT",
									body: file,
									headers: { "Content-Type": "application/octet-stream" },
								});
								if (!input.isConnected) return;
								input.value = url;
								changed();
								announce("封面已上传，请保存配置。");
							} finally {
								input.readOnly = false;
							}
						}, upload),
					);
				});
				slot.append(
					caption,
					element("div", "track-cover-input", input, upload),
				);
			} else slot.append(caption, input);
			input.addEventListener("input", changed);
			inputs.set(key, { input, kind });
			grid.append(slot);
		}
		const remove = button(`移除${label}`, { style: "danger" });
		remove.disabled = field.readOnly;
		remove.addEventListener("click", () => {
			rows.delete(row);
			row.remove();
			changed();
			empty.hidden = rows.size > 0;
		});
		row.append(grid, element("div", "record-actions", remove));
		rows.set(row, { original: value, inputs });
		list.append(row);
	}
	const empty = help(`这里还没有${label}。`);
	for (const item of field.value ?? []) add(item);
	empty.hidden = rows.size > 0;
	const addButton = button(`新增${label}`, { icon: "plus" });
	addButton.disabled = field.readOnly;
	addButton.addEventListener("click", () => {
		add(friends ? { enabled: true, weight: 0 } : {});
		changed();
		empty.hidden = true;
		list.lastElementChild.querySelector("input")?.focus();
	});
	container.append(list, empty, element("div", "actions", addButton));
	return {
		container,
		read: () =>
			Array.from(rows.values(), ({ original, inputs }) => ({
				...original,
				...Object.fromEntries(
					Array.from(inputs, ([key, { input, kind }]) => [
						key,
						controlValue({ kind }, input),
					]),
				),
			})),
	};
}

function renderConfig(options) {
	const form = element("form", "card");
	const sections = element("div", "settings-sections");
	const groups = new Map();
	const hasSections =
		new Set(options.fields.map((field) => field.section)).size > 1;
	const controls = new Map();
	for (const field of options.fields) {
		const section = field.section ?? "";
		if (!groups.has(section)) {
			const grid = element("div", "fields");
			const container = element("section", "card-body settings-section");
			if (section && hasSections) container.append(element("h3", "", section));
			container.append(grid);
			sections.append(container);
			groups.set(section, grid);
		}
		const fields = groups.get(section);
		if (field.kind === "friends" || field.kind === "tracks") {
			const { container, read } = recordEditor(field);
			fields.append(element("div", "field wide", container));
			if (field.readOnly)
				fields.append(
					element(
						"p",
						"feedback wide",
						"这份列表使用了源码表达式，可在项目中维护。",
					),
				);
			else controls.set(field, { read, initial: JSON.stringify(read()) });
			continue;
		}
		if (field.kind === "json") {
			const { node, read } = arrayEditor(field, field.key);
			const slot = element(
				"div",
				"field wide",
				element("h4", "", field.label),
				node,
			);
			slot.dataset.field = [field.label, section].join(" ");
			fields.append(slot);
			if (!field.readOnly)
				controls.set(field, { read, initial: JSON.stringify(read()) });
			continue;
		}
		const multiline = ["textarea", "images", "lines"].includes(field.kind);
		const wide = multiline || field.kind === "url";
		const slot = element("div", `field${wide ? " wide" : ""}`);
		slot.dataset.field = [field.label, section].join(" ");
		const id = `field-${field.key}`;
		const label = element(
			"label",
			field.kind === "toggle" ? "toggle" : "",
			field.label,
		);
		label.htmlFor = id;
		let control;
		if (field.kind === "select") {
			control = translatedSelect(field.options, field.value);
		} else if (multiline) {
			control = element(
				"textarea",
				field.kind === "lines" && field.key.includes(".subtitle") ? "long" : "",
			);
			control.rows = 3;
		} else {
			control = element("input");
			control.type =
				field.kind === "toggle"
					? "checkbox"
					: field.kind === "number"
						? "number"
						: field.kind === "url"
							? "url"
							: "text";
		}
		control.id = id;
		control.disabled = field.readOnly;
		control.required = Boolean(field.required);
		if (field.kind === "number") {
			if (field.min !== undefined) control.min = field.min;
			if (field.max !== undefined) control.max = field.max;
			control.step = field.step || "any";
			control.required = true;
		}
		if (field.kind === "toggle") {
			control.checked = Boolean(field.value);
			label.append(control);
			slot.append(label);
		} else {
			control.value = Array.isArray(field.value)
				? field.value.join(field.kind === "rgb" ? ", " : "\n")
				: (field.value ?? "");
			if (field.kind === "rgb") {
				const picker = element("input");
				picker.type = "color";
				picker.disabled = field.readOnly;
				picker.setAttribute("aria-label", "选择主题色");
				const syncPicker = () => {
					const rgb = rgbChannels(control.value);
					if (rgb) picker.value = rgbHex(rgb);
				};
				syncPicker();
				control.addEventListener("input", syncPicker);
				picker.addEventListener("input", () => {
					control.value = [1, 3, 5]
						.map((position) =>
							Number.parseInt(picker.value.slice(position, position + 2), 16),
						)
						.join(", ");
					changed();
				});
				slot.append(label, element("div", "rgb-input", control, picker));
			} else {
				slot.append(label, control);
			}
		}
		const tip = field.readOnly
			? "这个配置由项目代码生成，需要在源码中修改。"
			: field.help;
		if (tip) {
			const caption = help(tip);
			caption.id = `${id}-help`;
			control.setAttribute("aria-describedby", caption.id);
			slot.append(caption);
		}
		if (!field.readOnly) {
			control.addEventListener("input", changed);
			controls.set(field, {
				read: () => controlValue(field, control),
				initial: JSON.stringify(
					field.kind === "rgb" ? field.value : controlValue(field, control),
				),
			});
		}
		fields.append(slot);
	}
	const save = button("保存配置", {
		type: "submit",
		icon: "save",
		style: "primary",
	});
	const group = state.group;
	const spec = settingsCatalog.modules.find((item) => item.id === group);
	let action;
	let description = spec.description;
	if (group === "localmusic") {
		description =
			"上传时读取曲名、艺术家、封面和歌词。支持 MP3、WAV、OGG、M4A 和 FLAC，单个文件上限 40 MB。";
		action = button("上传音频", { icon: "plus", style: "primary" });
		action.disabled = options.fields[0]?.readOnly;
		action.addEventListener("click", () => {
			if (state.dirty) {
				inlineFeedback("请先保存当前曲目修改。");
				return;
			}
			chooseFile(".mp3,.wav,.ogg,.m4a,.flac", (file) =>
				withFeedback(async () => {
					if (file.size > 40 * 1024 * 1024)
						throw new Error("音频文件超过 40 MB。");
					const updated = await request(fileApi("audio", file.name, "audio"), {
						method: "PUT",
						body: file,
						headers: { "Content-Type": "application/octet-stream" },
					});
					if (state.group !== group || state.page !== "config") return;
					renderConfig(updated);
					announce("音频已上传并加入本地歌单。");
				}, action),
			);
		});
	}
	if (group === "friends") {
		action = button("友链页设置");
		action.addEventListener(
			"click",
			() => void navigate("config", "advanced-friends"),
		);
	}
	const tools = [];
	if (options.fields.length > 12) {
		const filter = element("input");
		filter.id = "config-filter";
		filter.type = "search";
		filter.placeholder = "按中文名称筛选";
		const label = element("label", "", "筛选当前模块");
		label.htmlFor = filter.id;
		const empty = element("p", "card-body empty", "没有匹配的设置。");
		empty.hidden = true;
		filter.addEventListener("input", () => {
			const query = filter.value.trim().toLowerCase();
			for (const item of sections.querySelectorAll("[data-field]"))
				item.hidden = !item.dataset.field.toLowerCase().includes(query);
			for (const section of sections.children)
				section.hidden = !section.querySelector("[data-field]:not([hidden])");
			empty.hidden = Array.from(sections.children).some(
				(section) => !section.hidden,
			);
		});
		tools.push(
			element("div", "card-body field config-field-filter", label, filter),
			empty,
		);
	}
	if (options.fields.length === 0)
		sections.append(
			element("p", "card-body empty", "此模块暂时没有可显示的配置。"),
		);
	form.append(
		cardHeader(spec.name, description, action),
		...tools,
		sections,
		element(
			"footer",
			"card-foot",
			help("保存后，在「发布」中更新线上站点。"),
			save,
		),
	);
	form.addEventListener("submit", (event) => {
		event.preventDefault();
		void withFeedback(async () => {
			const values = {};
			for (const [field, { read, initial }] of controls) {
				const value = read();
				if (JSON.stringify(value) !== initial) values[field.key] = value;
			}
			const updated = await request(`/api/config/${group}`, {
				method: "PUT",
				json: { values, revision: options.revision },
			});
			if (state.page !== "config" || state.group !== group) return;
			state.dirty = false;
			if (group === initialGroup) updateSite(updated);
			renderConfig(updated);
			announce("已保存站点配置。");
			view.querySelector("button[type=submit]").focus();
		}, save);
	});
	renderSettings(form);
}

function createText(kind) {
	const published = new Intl.DateTimeFormat("sv-SE", {
		timeZone: "Asia/Shanghai",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hourCycle: "h23",
	}).format(new Date());
	if (kind === "dynamic")
		return {
			name: `${published.replace(" ", "-").replaceAll(":", "")}.md`,
			content: `---\npublished: ${published}\n---\n\n`,
			create: true,
		};
	if (kind === "projects")
		return {
			name: "",
			content: "",
			create: true,
			project: { title: "", published: published.slice(0, 10), draft: true },
		};
	return {
		name: "",
		content:
			'---\ntitle: "未命名文章"\npublished: ' +
			published.slice(0, 10) +
			'\ndescription: ""\ntags: []\ndraft: false\n---\n\n',
		create: true,
		suggestTitle: true,
	};
}

function chooseFile(accept, action) {
	const input = element("input");
	input.type = "file";
	input.accept = accept;
	input.addEventListener(
		"change",
		() => {
			if (input.files[0]) void action(input.files[0]);
		},
		{ once: true },
	);
	input.click();
}

function projectForm(data, create) {
	const base = element(
		"fieldset",
		"record project-properties",
		element("legend", "", "项目资料"),
	);
	const grid = element("div", "fields");
	const more = element(
		"details",
		"project-more",
		element("summary", "", "排序、链接和其他属性"),
	);
	const advanced = element("div", "fields");
	const inputs = {};
	function inputFor(key, label, type = "text", target = grid) {
		const input = element(type === "textarea" ? "textarea" : "input");
		input.id = `project-${key}`;
		if (type === "textarea") input.rows = 3;
		else input.type = type;
		if (type === "number") input.step = "any";
		if (type === "checkbox") input.checked = Boolean(data[key]);
		else
			input.value =
				key === "tags" ? (data.tags ?? []).join("\n") : (data[key] ?? "");
		const caption = element(
			"label",
			type === "checkbox" ? "toggle" : "",
			label,
		);
		caption.htmlFor = input.id;
		const slot = element(
			"div",
			type === "textarea" ? "field wide" : "field",
			caption,
		);
		if (type === "checkbox") caption.append(input);
		else slot.append(input);
		input.addEventListener("input", changed);
		target.append(slot);
		inputs[key] = input;
		return slot;
	}
	inputFor("title", "项目名称");
	inputFor("published", "发布日期", "date");
	inputs.title.required = inputs.published.required = true;
	const status = translatedSelect(
		{ ...projectStatuses, __custom: "自定义状态" },
		Object.hasOwn(projectStatuses, data.status ?? "")
			? (data.status ?? "")
			: "__custom",
	);
	status.id = "project-status-select";
	const statusCaption = element("label", "", "项目状态");
	statusCaption.htmlFor = status.id;
	grid.append(element("div", "field", statusCaption, status));
	inputFor("draft", "设为草稿", "checkbox").append(
		help("草稿会从公开项目列表中隐藏。"),
	);
	const customStatus = inputFor("status", "自定义状态名称");
	inputs.status.required = true;
	function updateStatus() {
		customStatus.hidden = inputs.status.disabled = status.value !== "__custom";
	}
	updateStatus();
	status.addEventListener("change", () => {
		updateStatus();
		changed();
	});
	inputFor("description", "项目简介", "textarea");

	const cover = inputFor("image", "封面地址");
	cover.classList.add("wide");
	inputs.image.placeholder = "图片网址、公共路径或项目相对路径";
	const upload = button("上传封面", { icon: "image" });
	upload.addEventListener("click", () => {
		const generation = state.generation;
		chooseFile(".avif,.gif,.jpeg,.jpg,.png,.webp", (file) =>
			withFeedback(async () => {
				if (file.size > 12 * 1024 * 1024)
					throw new Error("封面图片超过 12 MB。");
				const { url } = await request(fileApi("media", file.name, "media"), {
					method: "PUT",
					body: file,
					headers: { "Content-Type": "application/octet-stream" },
				});
				if (generation !== state.generation) return;
				inputs.image.value = url;
				changed();
				announce("封面已上传，保存项目后生效。");
			}, upload),
		);
	});
	cover.append(element("div", "project-cover-input", inputs.image, upload));
	inputFor("order", "排序权重（越大越靠前）", "number", advanced);
	inputFor("slug", "自定义链接路径", "text", advanced);
	inputFor("lang", "页面语言", "text", advanced);
	inputs.lang.placeholder = "例如 zh_CN";
	inputFor("tags", "标签（每行一个）", "textarea", advanced);
	const list = element("div", "array-rows");
	const links = new Map();
	let count = 0;
	function addLink(link = {}) {
		const row = element("fieldset", "record");
		const title = element("legend", "", link.label || "新链接");
		const fields = element("div", "fields");
		const values = {};
		const id = ++count;
		for (const [key, label] of [
			["label", "链接文字"],
			["value", "链接地址"],
			["icon", "图标（可选）"],
		]) {
			const input = element("input");
			input.id = `project-link-${id}-${key}`;
			input.value = link[key] ?? "";
			input.required = key !== "icon";
			input.addEventListener("input", () => {
				title.textContent = values.label.value || "新链接";
				changed();
			});
			const caption = element("label", "", label);
			caption.htmlFor = input.id;
			values[key] = input;
			fields.append(element("div", "field", caption, input));
		}
		const remove = button("移除链接", { style: "danger" });
		remove.addEventListener("click", () => {
			links.delete(row);
			row.remove();
			changed();
			add.focus();
		});
		row.append(title, fields, element("div", "record-actions", remove));
		links.set(row, values);
		list.append(row);
		return values.label;
	}
	const add = button("添加链接", { icon: "plus" });
	add.addEventListener("click", () => {
		addLink().focus();
		changed();
	});
	for (const link of data.link ?? []) addLink(link);
	more.append(
		advanced,
		element("div", "array-editor", element("h4", "", "项目链接"), list, add),
	);
	base.append(grid, more);
	base.addEventListener(
		"invalid",
		(event) => {
			if (more.contains(event.target)) more.open = true;
		},
		true,
	);

	function values() {
		return {
			title: inputs.title.value.trim(),
			published: inputs.published.value,
			description: inputs.description.value.trim(),
			image: inputs.image.value.trim(),
			status:
				status.value === "__custom" ? inputs.status.value.trim() : status.value,
			draft: inputs.draft.checked,
			order: inputs.order.value === "" ? null : inputs.order.valueAsNumber,
			slug: inputs.slug.value.trim(),
			lang: inputs.lang.value.trim(),
			tags: inputs.tags.value
				.split("\n")
				.map((tag) => tag.trim())
				.filter(Boolean),
			link: Array.from(links.values(), (row) =>
				Object.fromEntries(
					Object.entries(row).map(([key, input]) => [key, input.value.trim()]),
				),
			),
		};
	}
	const initial = values();
	let suggestedTitle = "";
	return {
		node: base,
		read: () =>
			Object.fromEntries(
				Object.entries(values()).filter(([key, value]) =>
					create
						? value !== "" &&
							value !== null &&
							(!Array.isArray(value) || value.length > 0)
						: JSON.stringify(value) !== JSON.stringify(initial[key]),
				),
			),
		suggestTitle(title) {
			if (inputs.title.value === suggestedTitle) {
				inputs.title.value = suggestedTitle = title;
			}
		},
	};
}

function closeDocument() {
	if (!mayLeave()) return;
	state.generation++;
	state.document = null;
	state.dirty = false;
	renderDocuments();
	const heading = view.querySelector(".document-list h2");
	heading.tabIndex = -1;
	heading.focus();
}

function renderDocuments(restored) {
	documentCheckpoint = undefined;
	const kind = state.page;
	const current = state.document;
	const isProject = kind === "projects";
	const singular = kind === "posts" ? "文章" : isProject ? "项目" : "说说";
	const search = element("input");
	search.type = "search";
	search.placeholder = isProject ? "按名称或文件名搜索" : "按文件名搜索";
	search.setAttribute("aria-label", `搜索${singular}文件`);
	const list = element("div", "file-list");
	function renderList() {
		const query = search.value.trim().toLowerCase();
		const visible = state.files.filter((file) =>
			[file.name, file.title].some((value) =>
				value?.toLowerCase().includes(query),
			),
		);
		const items = visible.map((file) => {
			const name = element(
				"span",
				"",
				file.title || file.name,
				element(
					"small",
					"",
					file.title ? file.name : dateFormat.format(new Date(file.modified)),
				),
			);
			if (isProject && (file.status || file.draft)) {
				const status = Object.hasOwn(projectStatuses, file.status)
					? projectStatuses[file.status]
					: file.status;
				name.append(
					element(
						"small",
						"",
						[file.draft && "草稿", status].filter(Boolean).join(" · "),
					),
				);
			}
			const item = element("button", "file", name, icon("chevron"));
			item.type = "button";
			item.setAttribute("aria-pressed", String(file.name === current?.name));
			item.addEventListener("click", () => {
				if (!mayLeave() || file.name === current?.name) return;
				const generation = ++state.generation;
				void withFeedback(async () => {
					const data = await request(fileApi(kind, file.name));
					if (generation !== state.generation) return;
					state.dirty = false;
					state.document = data;
					renderDocuments();
					const target = matchMedia("(max-width: 690px)").matches
						? byId("document-back")
						: byId("document-source");
					target.focus();
				}, item);
			});
			return item;
		});
		list.replaceChildren(
			...(items.length
				? items
				: [
						element(
							"p",
							"empty",
							search.value ? "未找到匹配的文件。" : "这里还没有内容。",
						),
					]),
		);
	}
	search.addEventListener("input", renderList);
	renderList();
	const index = element(
		"section",
		"card",
		cardHeader(`${singular}列表`, `${state.files.length} 个文件`),
		element("div", "search", search),
		list,
	);
	const create = button(`新建${singular}`, { icon: "plus", style: "primary" });
	const newDraft = button("继续本地草稿");
	let hasNewDraft = false;
	newDraft.hidden = true;
	void readDraft(kind, "")
		.then((draft) => {
			if (!draft || !index.isConnected) return;
			hasNewDraft = true;
			newDraft.hidden = false;
			newDraft.addEventListener("click", () => {
				if (!mayLeave()) return;
				state.generation++;
				state.document = createText(kind);
				state.dirty = true;
				renderDocuments(draft);
				byId("document-back").focus();
			});
		})
		.catch(() => {});
	const importMd = button("导入 Markdown");
	create.addEventListener("click", () => {
		if (!mayLeave()) return;
		if (
			hasNewDraft &&
			!window.confirm("新建内容将替换此栏目已有的本地新建草稿。继续？")
		)
			return;
		state.generation++;
		state.dirty = false;
		state.document = createText(kind);
		renderDocuments();
		byId("document-name").focus();
	});
	importMd.addEventListener("click", () => {
		if (!mayLeave()) return;
		if (
			hasNewDraft &&
			!window.confirm("导入内容将替换此栏目已有的本地新建草稿。继续？")
		)
			return;
		chooseFile(".md,text/markdown", (file) =>
			withFeedback(async () => {
				if (!/\.md$/i.test(file.name) || file.size > 2 * 1024 * 1024)
					throw new Error("请选择 2 MB 以内的 Markdown 文件。");
				const content = await file.text();
				if (state.page !== kind) return;
				state.generation++;
				state.document = { name: file.name, content, create: true };
				if (
					isProject &&
					!/^\uFEFF?(?:[ \t\r\n]*\n)?(?:---|\+\+\+)[ \t]*\r?\n/.test(content)
				) {
					state.document.project = {
						...createText(kind).project,
						title: file.name.replace(/\.md$/i, ""),
					};
				}
				state.dirty = true;
				renderDocuments();
				checkpointDraft();
			}, importMd),
		);
	});
	const actions = element("div", "actions", importMd, create);
	if (!current) {
		actions.prepend(newDraft);
		index.firstElementChild.append(actions);
	}
	const back = button(`返回${singular}列表`);
	back.id = "document-back";
	back.classList.add("document-back");
	back.addEventListener("click", closeDocument);
	if (current) actions.prepend(back);
	const editor = element(
		"section",
		"card",
		cardHeader(
			current
				? current.create
					? `新建${singular}`
					: `编辑${singular}`
				: "Markdown 编辑",
			"",
			...(current ? [actions] : []),
		),
	);
	if (!current) {
		editor.append(
			element(
				"p",
				"card-body empty",
				`选择一个文件继续编辑，或新建${singular}。`,
			),
		);
	} else {
		const form = element("form");
		const name = element("input");
		name.id = "document-name";
		name.value = restored?.filename ?? current.name;
		name.required = true;
		name.readOnly = !current.create;
		name.placeholder = isProject
			? "my-project.md"
			: kind === "posts"
				? "example.md 或 guide/index.md"
				: "我的说说.md";
		const nameLabel = element("label", "", "文件名");
		nameLabel.htmlFor = name.id;
		const projectData = restored ? restored.project : current.project;
		const project = projectData && projectForm(projectData, current.create);
		const usePostProperties = kind === "posts" && !current.readOnly;
		const source = markdownEditor({
			id: "document-source",
			value: restored?.content ?? current.content,
			readOnly: Boolean(current.readOnly),
			request,
			changed,
			showProperties: !project && !usePostProperties,
			motionPhotos: kind === "posts" || kind === "dynamic",
		});
		const properties =
			usePostProperties &&
			postPropertiesEditor(source, {
				request,
				changed,
				restored: restored?.postProperties,
			});
		const fields = element(
			"div",
			"card-body editor-fields",
			element("div", "field", nameLabel, name),
			...(project ? [project.node] : []),
			...(properties ? [properties.node] : []),
			source.editor,
		);
		name.addEventListener("input", () => {
			if (isProject && current.create)
				project?.suggestTitle(
					name.value.trim().replace(/\.md$/i, "").split("/").at(-1),
				);
			if (current.suggestTitle) {
				const suggested = name.value
					.trim()
					.replace(/\.md$/i, "")
					.split("/")
					.at(-1);
				properties?.suggestTitle(suggested || "未命名文章");
			}
			changed();
		});
		const footer = element("footer", "card-foot");
		const draftStatus = element(
			"span",
			"help",
			restored ? "已恢复本地草稿。" : "",
		);
		draftStatus.setAttribute("role", "status");
		footer.append(current.readOnly ? help("MDX 正文为只读。") : draftStatus);
		const draftKey = current.create ? "" : current.name;
		const formData = () => ({
			content: source.value,
			create: Boolean(current.create),
			revision: current.revision,
			...(project && { project: project.read() }),
			...(properties && { postProperties: properties.edits }),
		});
		if (!current.readOnly) {
			documentCheckpoint = () => {
				const draft = { filename: name.value, ...formData() };
				void storeDraft(kind, draftKey, draft).then(
					() => {
						draftStatus.textContent = "本地草稿已保存。";
					},
					() => {
						draftStatus.textContent = "无法保存到本机，请尝试保存到服务器。";
					},
				);
			};
			if (!restored) {
				void readDraft(kind, draftKey)
					.then((draft) => {
						if (!draft || !form.isConnected || state.dirty) return;
						const conflict = draft.revision !== current.revision;
						const restore = button(conflict ? "载入旧草稿…" : "恢复本地草稿");
						const discard = button("删除本地草稿");
						const panel = element(
							"div",
							"card-body draft-recovery",
							help(
								conflict
									? "服务器已有更新，本地保留了此前编辑的内容。"
									: "此设备上有未提交的草稿。",
							),
							element("div", "actions", restore, discard),
						);
						restore.addEventListener("click", () => {
							if (
								state.dirty &&
								!window.confirm("将本地草稿载入编辑器并替换当前输入？")
							)
								return;
							if (
								conflict &&
								!window.confirm(
									"载入旧草稿后，请核对内容。再次保存会覆盖当前服务器版本。确定继续？",
								)
							)
								return;
							state.dirty = true;
							renderDocuments(draft);
							checkpointDraft();
							byId("document-back").focus();
						});
						discard.addEventListener("click", () => {
							if (!window.confirm("删除此设备上保存的草稿？")) return;
							void withFeedback(async () => {
								await removeDraft(kind, draftKey);
								panel.remove();
							}, discard);
						});
						form.prepend(panel);
					})
					.catch(() => {});
			}
		}
		if (!current.create) {
			const remove = button("删除", { style: "danger" });
			remove.addEventListener("click", () => {
				if (!window.confirm(`确认删除 ${current.name}？`)) return;
				void withFeedback(async () => {
					const generation = state.generation;
					await request(fileApi(kind, current.name), {
						method: "DELETE",
						json: { revision: current.revision },
					});
					await removeDraft(kind, draftKey).catch(console.error);
					if (generation !== state.generation) return;
					state.dirty = false;
					await navigate(kind);
					announce("文件已删除。");
				}, remove);
			});
			footer.append(remove);
		}
		if (!current.readOnly) {
			const save = button(`保存${singular}`, {
				type: "submit",
				style: "primary",
				icon: "save",
			});
			footer.append(save);
			form.addEventListener("submit", (event) => {
				event.preventDefault();
				void withFeedback(async () => {
					const generation = state.generation;
					let filename = name.value.trim();
					if (current.create && !/\.md$/i.test(filename)) filename += ".md";
					checkpointDraft();
					form.inert = true;
					let saved;
					try {
						saved = await request(fileApi(kind, filename), {
							method: "PUT",
							json: formData(),
						});
					} finally {
						form.inert = false;
					}
					if (generation !== state.generation) return;
					state.dirty = false;
					state.document = saved;
					if (current.create) {
						state.files = [
							{
								name: saved.name,
								title: saved.project?.title,
								modified: new Date().toISOString(),
							},
							...state.files,
						];
					}
					const cleanup = removeDraft(kind, draftKey);
					renderDocuments();
					announce(`${singular}已保存。`);
					view
						.querySelector("button[type=submit]")
						?.focus({ preventScroll: true });
					await cleanup.catch(console.error);
					const files = await request(`/api/files?kind=${kind}`).catch(
						() => null,
					);
					if (files && generation === state.generation) state.files = files;
				}, save);
			});
		}
		form.append(fields, footer);
		editor.append(form);
	}
	const split = element(
		"div",
		current ? "split document-split has-document" : "split document-split",
		index,
		editor,
	);
	index.classList.add("document-list");
	editor.classList.add("document-editor");
	view.replaceChildren(split);
}

function renderMedia() {
	const accepted = ".avif,.gif,.jpeg,.jpg,.png,.webp";
	async function store(file, name, control, replace = false) {
		await withFeedback(async () => {
			if (file.size > 12 * 1024 * 1024) throw new Error("图片超过 12 MB。");
			await request(
				fileApi("media", name, "media", { replace: String(replace) }),
				{
					method: "PUT",
					body: file,
					headers: { "Content-Type": "application/octet-stream" },
				},
			);
			if (state.page !== "media") return;
			await navigate("media");
			announce(replace ? "图片已替换。" : "图片已上传。");
		}, control);
	}
	const upload = button("上传图片", { icon: "plus", style: "primary" });
	upload.addEventListener("click", () =>
		chooseFile(accepted, (file) => store(file, file.name, upload)),
	);
	const grid = element("div", "card-body media-grid");
	for (const file of state.files) {
		const image = element("img", "media-thumb");
		image.src = fileApi("media", file.name, "media", { v: file.modified });
		image.alt = file.name;
		image.loading = "lazy";
		const copy = button("复制地址", { icon: "copy" });
		copy.addEventListener("click", () => {
			void navigator.clipboard.writeText(file.url).then(
				() => announce("已复制图片地址。"),
				() => announce(file.url),
			);
		});
		const replace = button("替换");
		replace.addEventListener("click", () =>
			chooseFile(accepted, (selection) =>
				store(selection, file.name, replace, true),
			),
		);
		const remove = button("删除", { style: "danger" });
		remove.addEventListener("click", () => {
			if (
				!window.confirm(
					`确认删除 ${file.name}？文章中的现有图片链接可能会失效。`,
				)
			)
				return;
			void withFeedback(async () => {
				await request(fileApi("media", file.name), {
					method: "DELETE",
					json: {},
				});
				if (state.page === "media") await navigate("media");
				announce("图片已删除。");
			}, remove);
		});
		const commands = element("div", "actions", copy, replace, remove);
		const data = element(
			"div",
			"media-info",
			element("strong", "", file.name),
			element("code", "", file.url),
			commands,
		);
		grid.append(element("article", "media-card", image, data));
	}
	const caption = "支持 PNG、JPEG、WebP、AVIF 和 GIF，单张上限 12 MB。";
	const empty = element("p", "card-body empty", "素材库还没有图片。");
	view.replaceChildren(
		element(
			"section",
			"card",
			cardHeader("图片素材", caption, upload),
			state.files.length ? grid : empty,
		),
	);
}

async function refreshPublish(generation) {
	clearTimeout(publishTimer);
	const query = ++publishQuery;
	try {
		const data = await request("/api/publish");
		if (generation !== state.generation || query !== publishQuery) return;
		inlineFeedback();
		renderPublish(data, generation);
	} catch (error) {
		if (generation !== state.generation || query !== publishQuery) return;
		inlineFeedback(error.message);
		publishTimer = setTimeout(() => void refreshPublish(generation), 4000);
	}
}
function renderPublish(data, generation) {
	clearTimeout(publishTimer);
	const labels = {
		idle: "等待发布",
		building: "正在构建",
		success: "已发布",
		failure: "发布失败",
	};
	const status = element("span", "status", labels[data.phase]);
	status.dataset.phase = data.phase;
	status.setAttribute("role", "status");
	const publish = button("开始发布", { style: "primary", icon: "publish" });
	publish.disabled = data.phase === "building";
	const current = data.publishedAt
		? `当前线上版本发布于 ${dateFormat.format(new Date(data.publishedAt))}`
		: "尚未发布站点。";
	const summary = element("div", "publish-summary", status, help(current));
	const siteLink = byId("site-link");
	if (data.phase === "success" && !siteLink.hidden) {
		const link = siteLink.cloneNode(true);
		link.removeAttribute("id");
		link.className = "button";
		summary.append(link);
	}
	const logs = element("pre", "publish-log", data.log || "等待构建输出…");
	logs.setAttribute("aria-label", "构建日志");
	logs.tabIndex = 0;
	const oldLog = view.querySelector(".publish-log");
	const pinBottom =
		!oldLog ||
		oldLog.scrollHeight - oldLog.scrollTop - oldLog.clientHeight < 32;
	const oldPosition = oldLog?.scrollTop ?? 0;
	const focusedLog = document.activeElement === oldLog;
	const body = element("div", "card-body", summary, logs);
	view.replaceChildren(
		element(
			"section",
			"card",
			cardHeader("静态站点发布", "发布时会构建所有已保存的变更。", publish),
			body,
		),
	);
	if (focusedLog) logs.focus({ preventScroll: true });
	logs.scrollTop = pinBottom ? logs.scrollHeight : oldPosition;
	publish.addEventListener("click", () => {
		if (!window.confirm("构建并发布所有已保存的变更？")) return;
		void withFeedback(async () => {
			clearTimeout(publishTimer);
			publishQuery++;
			try {
				const running = await request("/api/publish", { method: "POST" });
				if (generation === state.generation) renderPublish(running, generation);
			} catch (error) {
				if (generation !== state.generation) return;
				publishTimer = setTimeout(() => void refreshPublish(generation), 4000);
				throw error;
			}
		}, publish);
	});
	if (data.phase === "building") {
		publishTimer = setTimeout(() => void refreshPublish(generation), 1400);
	}
}

function enter() {
	showSession(true);
	if (!android) {
		void navigate("config");
		return;
	}
	void navigate(localStorage.getItem(androidPublishPage) ? "publish" : "posts");
	void request(`/api/config/${initialGroup}`)
		.then((options) => {
			if (state.loaded) updateSite(options);
		})
		.catch(() => {});
}
byId("login-form").addEventListener("submit", async (event) => {
	event.preventDefault();
	const submit = event.target.querySelector("button");
	const errorBox = byId("login-error");
	errorBox.textContent = "";
	submit.disabled = true;
	try {
		await request("/api/session", {
			method: "POST",
			json: { password: byId("login-password").value },
		});
		event.target.reset();
		enter();
	} catch (error) {
		errorBox.textContent = error.message;
	} finally {
		submit.disabled = false;
	}
});
byId("logout").addEventListener("click", (event) => {
	if (!mayLeave()) return;
	void withFeedback(async () => {
		await request("/api/session", { method: "DELETE" });
		showSession(false);
	}, event.currentTarget);
});
byId("go-publish").addEventListener(
	"click",
	() => void navigate("publish", "", true),
);
byId("brand").addEventListener("click", (event) => {
	event.preventDefault();
	void navigate("config", initialGroup, true);
});
for (const nav of document.querySelectorAll("[data-route]")) {
	nav.addEventListener("click", () => {
		if (!nav.hasAttribute("aria-current"))
			void navigate(nav.dataset.route, initialGroup, true);
	});
}
function toggleTheme() {
	const current =
		localStorage.getItem(themeStorageKey) ??
		document.documentElement.dataset.theme;
	const next = current === "dark" ? "light" : "dark";
	localStorage.setItem(themeStorageKey, next);
	if (
		document.startViewTransition &&
		!matchMedia("(prefers-reduced-motion: reduce)").matches
	) {
		document.startViewTransition(() =>
			setTheme(localStorage.getItem(themeStorageKey)),
		);
	} else {
		setTheme(next);
	}
}
for (const button of themeButtons)
	button.addEventListener("click", toggleTheme);
window.addEventListener("beforeunload", (event) => {
	if (state.dirty) {
		checkpointDraft();
		event.preventDefault();
	}
});
function refreshIfPublishing() {
	if (state.loaded && state.page === "publish")
		void refreshPublish(state.generation);
}
document.addEventListener("visibilitychange", () => {
	if (document.hidden) checkpointDraft();
	else refreshIfPublishing();
});
window.addEventListener("online", refreshIfPublishing);
window.addEventListener("firefly-admin-pause", checkpointDraft);
window.addEventListener("firefly-admin-resume", refreshIfPublishing);
if (android) {
	window.fireflyAdminBack = () => {
		if (!state.loaded) return false;
		if (
			state.document &&
			["posts", "dynamic", "projects"].includes(state.page)
		) {
			closeDocument();
			return true;
		}
		if (state.page === "posts") return false;
		void navigate("posts", initialGroup, true);
		return true;
	};
}
setTheme(localStorage.getItem(themeStorageKey));
request("/api/session").then(
	({ active }) => {
		if (active) enter();
		else showSession(false);
	},
	(error) => {
		showSession(false);
		byId("login-error").textContent = error.message;
	},
);
