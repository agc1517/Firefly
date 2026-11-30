const byId = (id) => document.getElementById(id);
const view = byId("view");
const pages = {
	config: ["站点配置", "修改站点设置、页面内容和本地歌单。"],
	posts: ["文章", "编辑 Markdown 文章，保存后即可在后台发布。"],
	dynamic: ["说说", "更新博客上的短文和日常记录。"],
	media: ["图片", "上传博客图片，复制地址后插入文章、说说或站点配置。"],
	publish: ["发布", "构建静态站点，成功后更新线上博客。"],
};
const configTabs = {
	site: "站点信息",
	profile: "作者资料",
	wallpaper: "首页横幅",
	pages: "页面开关",
	music: "音乐",
	localmusic: "本地歌单",
	friends: "友链",
	about: "关于",
	announcement: "公告",
	advanced: "更多设置",
};
const fixedPages = {
	about: {
		title: "关于页",
		file: "about.md",
		source: "src/content/spec/about.md",
	},
	guestbook: {
		title: "留言页",
		file: "guestbook.md",
		source: "src/content/spec/guestbook.md",
	},
	footer: {
		title: "页脚",
		file: "FooterConfig.html",
		source: "src/config/FooterConfig.html",
	},
};
const advancedView = (group) =>
	group.startsWith("advanced-") || group === "guestbook" || group === "footer";
let modules = [];
const dateFormat = new Intl.DateTimeFormat("zh-CN", {
	dateStyle: "medium",
	timeStyle: "short",
});
const state = {
	page: "config",
	group: "site",
	loaded: false,
	dirty: false,
	generation: 0,
	document: null,
	files: [],
};
let publishTimer;
let noticeTimer;

function element(tag, className, ...children) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	node.append(...children);
	return node;
}
function icon(name) {
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.classList.add("icon");
	svg.setAttribute("aria-hidden", "true");
	const use = document.createElementNS(svg.namespaceURI, "use");
	use.setAttribute("href", `#i-${name}`);
	svg.append(use);
	return svg;
}
function button(label, options = {}) {
	const node = element(
		"button",
		`button${options.style ? ` ${options.style}` : ""}`,
	);
	node.type = options.type || "button";
	if (options.icon) node.append(icon(options.icon));
	node.append(label);
	return node;
}
function help(text) {
	return element("p", "help", text);
}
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
function cardHeader(title, caption, actions) {
	const copy = element("div", "", element("h2", "", title));
	if (caption) copy.append(element("p", "", caption));
	const header = element("header", "card-head", copy);
	if (actions) header.append(actions);
	return header;
}
function changed() {
	state.dirty = true;
}
function mayLeave() {
	return !state.dirty || window.confirm("有尚未保存的修改，确定离开？");
}
function setTheme(value) {
	const mode =
		value ||
		(matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
	document.documentElement.dataset.theme = mode;
	const theme = byId("theme");
	theme.setAttribute(
		"aria-label",
		mode === "dark" ? "切换浅色配色" : "切换深色配色",
	);
	theme.lastElementChild.replaceWith(icon(mode === "dark" ? "sun" : "moon"));
}
function showSession(active) {
	state.loaded = active;
	byId("login").hidden = active;
	byId("shell").hidden = !active;
	if (!active) {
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
	if (field.kind === "json") {
		try {
			return JSON.parse(control.value);
		} catch {
			throw new Error(`${field.label}需要有效的 JSON 数组。`);
		}
	}
	if (field.kind === "lines" || field.kind === "images") {
		return control.value
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean);
	}
	return control.value.trim();
}

async function navigate(page, group = "site", focus = false) {
	if (!mayLeave()) return;
	clearTimeout(publishTimer);
	state.dirty = false;
	state.page = page;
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
	view.replaceChildren(element("div", "card card-body empty", "正在加载…"));
	if (focus) byId("main").focus();
	await withFeedback(async () => {
		if (page === "config") {
			if (advancedView(group) && !modules.length)
				modules = await request("/api/config-modules");
			if (generation !== state.generation) return;
			if (Object.hasOwn(fixedPages, group)) {
				const config = fixedPages[group];
				const document = await request(fileApi(group, config.file));
				if (generation === state.generation) renderFixedPage(config, document);
				return;
			}
			const options = await request(`/api/config/${group}`);
			if (generation !== state.generation) return;
			if (group === "site" || group === "advanced-site") updateSite(options);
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

function configNavigation() {
	const tabs = element("div", "tabs");
	tabs.setAttribute("role", "group");
	tabs.setAttribute("aria-label", "配置分组");
	for (const [id, label] of Object.entries(configTabs)) {
		const tab = element("button", "tab", label);
		tab.type = "button";
		tab.setAttribute(
			"aria-pressed",
			String(
				state.group === id || (id === "advanced" && advancedView(state.group)),
			),
		);
		tab.addEventListener("click", () => {
			const target = id === "advanced" ? "advanced-sidebar" : id;
			if (
				state.group !== target &&
				!(id === "advanced" && advancedView(state.group))
			)
				void navigate("config", target);
		});
		tabs.append(tab);
	}
	return tabs;
}

function moduleSelector(filter) {
	const label = element("label", "", "配置模块");
	const select = element("select");
	select.id = "config-module";
	label.htmlFor = select.id;
	for (const item of [
		...modules,
		{ id: "guestbook", name: "留言页内容" },
		{ id: "footer", name: "自定义页脚" },
	]) {
		const option = element("option", "", item.name);
		option.value = item.id;
		select.append(option);
	}
	select.value = state.group;
	select.addEventListener("change", () => {
		const target = select.value;
		select.value = state.group;
		void navigate("config", target);
	});
	const row = element(
		"div",
		"card card-body config-tools",
		element("div", "field", label, select),
	);
	if (filter) row.append(filter);
	return row;
}

function renderFixedPage(config, data) {
	const group = state.group;
	const form = element("form", "card");
	const input = element("textarea", "source");
	input.id = "fixed-page-source";
	input.value = data.content;
	input.spellcheck = false;
	const label = element(
		"label",
		"",
		group === "footer" ? "页脚 HTML" : "Markdown 内容",
	);
	label.htmlFor = input.id;
	input.addEventListener("input", changed);
	const save = button(`保存${config.title}`, {
		type: "submit",
		icon: "save",
		style: "primary",
	});
	form.append(
		cardHeader(`编辑${config.title}`, config.source),
		element("div", "card-body field", label, input),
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
	const tools = advancedView(group) ? [moduleSelector()] : [];
	view.replaceChildren(configNavigation(), ...tools, form);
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
	const fields = element("div", "card-body fields");
	const controls = new Map();
	for (const field of options.fields) {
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
		const multiline = ["textarea", "images", "lines", "json"].includes(
			field.kind,
		);
		const wide = multiline || field.kind === "url";
		const slot = element("div", `field${wide ? " wide" : ""}`);
		slot.dataset.field = field.label;
		const id = `field-${field.key}`;
		const label = element(
			"label",
			field.kind === "toggle" ? "toggle" : "",
			field.label,
		);
		label.htmlFor = id;
		let control;
		if (field.kind === "select") {
			control = element("select");
			for (const [value, text] of Object.entries(field.options)) {
				const option = element("option", "", text);
				option.value = value;
				control.append(option);
			}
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
			control.value =
				field.kind === "json"
					? JSON.stringify(field.value, null, 2)
					: Array.isArray(field.value)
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
	let action;
	let description;
	if (group === "localmusic") {
		description =
			"上传即加入本地歌单。支持 MP3、WAV、OGG、M4A 和 FLAC，单个文件上限 40 MB。";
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
	if (advancedView(group))
		description = modules.find((item) => item.id === group)?.file;
	form.append(
		cardHeader(options.name, description, action),
		fields,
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
			if (group === "site" || group === "advanced-site") updateSite(updated);
			renderConfig(updated);
			announce("已保存站点配置。");
			view.querySelector("button[type=submit]").focus();
		}, save);
	});
	const tools = [];
	if (advancedView(group)) {
		const filter = element("input");
		filter.id = "config-filter";
		filter.type = "search";
		const label = element("label", "", "筛选设置项");
		label.htmlFor = filter.id;
		filter.addEventListener("input", () => {
			const query = filter.value.trim().toLowerCase();
			for (const item of fields.querySelectorAll("[data-field]")) {
				item.hidden = !item.dataset.field.toLowerCase().includes(query);
			}
		});
		tools.push(moduleSelector(element("div", "field", label, filter)));
	}
	view.replaceChildren(configNavigation(), ...tools, form);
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

function renderDocuments() {
	const kind = state.page;
	const current = state.document;
	const article = kind === "posts";
	const singular = article ? "文章" : "说说";
	const search = element("input");
	search.type = "search";
	search.placeholder = "按文件名搜索";
	search.setAttribute("aria-label", `搜索${singular}文件`);
	const list = element("div", "file-list");
	function renderList() {
		const visible = state.files.filter((file) =>
			file.name.toLowerCase().includes(search.value.trim().toLowerCase()),
		);
		const items = visible.map((file) => {
			const name = element(
				"span",
				"",
				file.name,
				element("small", "", dateFormat.format(new Date(file.modified))),
			);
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
					byId("document-source").focus();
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
	const importMd = button("导入 Markdown");
	create.addEventListener("click", () => {
		if (!mayLeave()) return;
		state.generation++;
		state.dirty = false;
		state.document = createText(kind);
		renderDocuments();
		byId("document-name").focus();
	});
	importMd.addEventListener("click", () => {
		if (!mayLeave()) return;
		chooseFile(".md,text/markdown", (file) =>
			withFeedback(async () => {
				if (!/\.md$/i.test(file.name) || file.size > 2 * 1024 * 1024)
					throw new Error("请选择 2 MB 以内的 Markdown 文件。");
				const content = await file.text();
				if (state.page !== kind) return;
				state.generation++;
				state.document = { name: file.name, content, create: true };
				state.dirty = true;
				renderDocuments();
			}, importMd),
		);
	});
	const actions = element("div", "actions", importMd, create);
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
			actions,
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
		name.value = current.name;
		name.required = true;
		name.readOnly = !current.create;
		name.placeholder = article ? "example.md 或 guide/index.md" : "我的说说.md";
		const nameLabel = element("label", "", "文件名");
		nameLabel.htmlFor = name.id;
		const source = element("textarea", "source");
		source.id = "document-source";
		source.value = current.content;
		source.required = true;
		source.readOnly = Boolean(current.readOnly);
		source.spellcheck = false;
		const sourceLabel = element("label", "", "Markdown 内容");
		sourceLabel.htmlFor = source.id;
		const fields = element(
			"div",
			"card-body editor-fields",
			element("div", "field", nameLabel, name),
			element("div", "field", sourceLabel, source),
		);
		name.addEventListener("input", () => {
			if (current.suggestTitle && source.value === current.content) {
				const suggested = name.value
					.trim()
					.replace(/\.md$/i, "")
					.split("/")
					.at(-1);
				source.value = current.content = current.content.replace(
					/^title: .+$/m,
					`title: ${JSON.stringify(suggested || "未命名文章")}`,
				);
			}
			changed();
		});
		source.addEventListener("input", changed);
		if (current.readOnly) {
			form.append(
				fields,
				element(
					"footer",
					"card-foot",
					help("MDX 包含组件代码，后台仅提供查看。"),
				),
			);
		} else {
			const save = button(`保存${singular}`, {
				type: "submit",
				style: "primary",
				icon: "save",
			});
			const footer = element(
				"footer",
				"card-foot",
				help("保存到项目 Markdown 文件。"),
			);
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
						if (generation !== state.generation) return;
						state.dirty = false;
						await navigate(kind);
						announce("文件已删除。");
					}, remove);
				});
				footer.append(remove);
			}
			footer.append(save);
			form.append(fields, footer);
			form.addEventListener("submit", (event) => {
				event.preventDefault();
				void withFeedback(async () => {
					const generation = state.generation;
					let filename = name.value.trim();
					if (current.create && !/\.md$/i.test(filename)) filename += ".md";
					const saved = await request(fileApi(kind, filename), {
						method: "PUT",
						json: {
							content: source.value,
							create: Boolean(current.create),
							revision: current.revision,
						},
					});
					if (generation !== state.generation) return;
					state.dirty = false;
					state.document = saved;
					state.files = await request(`/api/files?kind=${kind}`);
					if (generation !== state.generation) return;
					renderDocuments();
					inlineFeedback();
					announce(`${singular}已保存。`);
					view.querySelector("button[type=submit]").focus();
				}, save);
			});
		}
		editor.append(form);
	}
	view.replaceChildren(element("div", "split", index, editor));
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
	const data = await request("/api/publish");
	if (generation !== state.generation) return;
	renderPublish(data, generation);
}
function renderPublish(data, generation) {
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
			const running = await request("/api/publish", { method: "POST" });
			if (generation === state.generation) renderPublish(running, generation);
		}, publish);
	});
	if (data.phase === "building") {
		publishTimer = setTimeout(
			() => void withFeedback(() => refreshPublish(generation)),
			1400,
		);
	}
}

function enter() {
	showSession(true);
	void navigate("config");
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
	void navigate("config", "site", true);
});
for (const nav of document.querySelectorAll("[data-route]")) {
	nav.addEventListener("click", () => {
		if (state.page !== nav.dataset.route)
			void navigate(nav.dataset.route, "site", true);
	});
}
byId("theme").addEventListener("click", () => {
	const next =
		document.documentElement.dataset.theme === "dark" ? "light" : "dark";
	localStorage.setItem("firefly-admin-theme", next);
	setTheme(next);
});
window.addEventListener("beforeunload", (event) => {
	if (state.dirty) event.preventDefault();
});
setTheme(localStorage.getItem("firefly-admin-theme"));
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
