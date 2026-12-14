import { readDraft, removeDraft, storeDraft } from "./drafts.js";
import { galleryManager } from "./gallery.js";
import {
	createLocationControl,
	createWeatherControl,
	resolveWeather,
} from "./location-weather.js";
import { markdownEditor } from "./markdown-editor.js";
import { createImageFieldControl, previewSrc } from "./media-picker.js";
import { postPropertiesEditor } from "./post-properties.js";
import { postTaxonomyManager } from "./post-taxonomy.js";
import {
	absoluteWebUrl,
	badge,
	button,
	cardHeader,
	chooseLocalFile,
	confirmDialog,
	element,
	help,
	icon,
	tabBar,
} from "./ui.js";

const byId = (id) => document.getElementById(id);
const view = byId("view");
const android = /\bFireflyAdminAndroid\//.test(navigator.userAgent);
const androidPublishPage = "firefly-admin-android-publish";
const docsRoot = "https://docs-firefly.cuteleaf.cn/zh/guide/";

const mobileOverflowRoutes = new Set([
	"projects",
	"pages",
	"media",
	"settings",
	"publish",
]);

const routes = {
	overview: {
		title: "概览",
		description: "查看博客内容统计、快捷创作入口与线上发布状态。",
	},
	posts: {
		title: "文章",
		description: "撰写与管理 Markdown 文章，维护分类标签体系与阅读排版设置。",
		defaultTab: "list",
		tabs: [
			{ id: "list", title: "文章管理", icon: "article" },
			{ id: "taxonomy", title: "分类 · 标签 · 系列", icon: "book" },
			{ id: "reading", title: "阅读与排版设置", icon: "settings" },
		],
	},
	dynamic: {
		title: "说说",
		description: "记录日常短文与实况照片，支持本地维护或接入 Memos 数据源。",
		defaultTab: "list",
		tabs: [
			{ id: "list", title: "说说管理", icon: "bubble" },
			{ id: "settings", title: "说说设置与 Memos", icon: "settings" },
		],
	},
	projects: {
		title: "项目管理",
		description: "管理博客项目的简介、状态、封面、链接和详细介绍。",
	},
	gallery: {
		title: "相册管理",
		description: "上传和整理相册照片，设置封面、瀑布流列宽与相册密码保护。",
	},
	pages: {
		title: "专栏页面",
		description: "一站式管理友情链接、书签导航、关于与留言板、打赏和追番收藏。",
		defaultTab: "friends",
		tabs: [
			{ id: "friends", title: "友情链接", icon: "users" },
			{ id: "booknav", title: "书签导航", icon: "link" },
			{ id: "spec", title: "关于与留言板", icon: "article" },
			{ id: "sponsor", title: "打赏赞助", icon: "heart" },
			{ id: "collections", title: "追番与收藏", icon: "sparkle" },
		],
	},
	media: {
		title: "媒体库",
		description: "管理博客上传的图片素材、本地歌单音频与音乐播放器。",
		defaultTab: "images",
		tabs: [
			{ id: "images", title: "图片素材", icon: "image" },
			{ id: "music", title: "音乐与歌单", icon: "music" },
		],
	},
	settings: {
		title: "外观与设置",
		description:
			"配置站点与博主资料、主题字体、横幅壁纸、导航侧栏及评论统计集成。",
		defaultTab: "site",
		tabs: [
			{ id: "site", title: "站点与作者", icon: "users" },
			{ id: "theme", title: "主题与字体", icon: "palette" },
			{ id: "wallpaper", title: "横幅与壁纸", icon: "image" },
			{ id: "navigation", title: "导航与页脚", icon: "pages" },
			{ id: "sidebar", title: "侧栏与公告", icon: "layout" },
			{ id: "integrations", title: "评论 · 统计 · 特效", icon: "sparkle" },
		],
	},
	publish: {
		title: "发布站点",
		description: "构建静态站点产物，构建成功后自动更新线上博客。",
	},
};

const projectStatuses = {
	"": "未设置",
	planning: "计划中",
	developing: "开发中",
	published: "已发布",
	archived: "已归档",
};

const dateFormat = new Intl.DateTimeFormat("zh-CN", {
	dateStyle: "medium",
	timeStyle: "short",
});

// Dynamic timestamps are authored as face-value wall-clock times stored in UTC (see src/utils/date-utils.ts).
const dynamicDateFormat = new Intl.DateTimeFormat("zh-CN", {
	dateStyle: "medium",
	timeStyle: "short",
	timeZone: "UTC",
});

const state = {
	siteName: "Firefly",
	page: "overview",
	tab: "",
	subTab: "",
	loaded: false,
	dirty: false,
	pendingPublish: false,
	generation: 0,
	document: null,
	files: [],
	postFilter: "all",
	postCategory: "",
	breadcrumbExtra: [],
};

let publishTimer;
let publishQuery = 0;
let noticeTimer;
let draftTimer;
let documentCheckpoint;
let onDocumentDirty;
let suppressHashEvent = false;
let lastSyncedHash = "";
const dirtyCards = new Map();

const batchSaveBar = byId("batch-save-bar");
const batchSaveText = byId("batch-save-text");
const batchSaveAllBtn = byId("batch-save-all");
const batchDiscardBtn = byId("batch-discard");

function hasUnsavedChanges() {
	return state.dirty || dirtyCards.size > 0;
}

function syncBatchSaveBar() {
	if (!batchSaveBar) return;
	for (const card of [...dirtyCards.keys()]) {
		if (!card.isConnected) dirtyCards.delete(card);
	}
	const count = dirtyCards.size;
	batchSaveBar.hidden = !state.loaded || count === 0;
	if (count > 0 && batchSaveText) {
		batchSaveText.textContent =
			count === 1
				? "当前页面有 1 处未保存的修改"
				: `当前页面有 ${count} 张卡片存在未保存修改`;
	}
}

function clearDirtyCards() {
	dirtyCards.clear();
	syncBatchSaveBar();
}

async function saveAllDirtyCards() {
	const entries = [...dirtyCards.entries()];
	if (!entries.length) return;
	if (batchSaveAllBtn) batchSaveAllBtn.disabled = true;
	if (batchDiscardBtn) batchDiscardBtn.disabled = true;
	let savedCount = 0;
	let failed = false;
	try {
		for (const [, entry] of entries) {
			const ok = await entry.save();
			if (ok) savedCount++;
			else {
				failed = true;
				break;
			}
		}
		if (!failed && savedCount > 1) {
			announce(`已全部保存 ${savedCount} 项配置修改。`);
		}
	} finally {
		if (batchSaveAllBtn) batchSaveAllBtn.disabled = false;
		if (batchDiscardBtn) batchDiscardBtn.disabled = false;
		syncBatchSaveBar();
	}
}

batchSaveAllBtn?.addEventListener("click", () => void saveAllDirtyCards());
batchDiscardBtn?.addEventListener("click", async () => {
	if (!dirtyCards.size) return;
	if (
		!(await confirmDialog(
			`确定放弃当前页面 ${dirtyCards.size} 处未保存的配置修改并恢复原值？`,
			{
				title: "放弃未保存修改",
				confirmLabel: "放弃修改",
				danger: true,
			},
		))
	)
		return;
	const entries = [...dirtyCards.values()];
	dirtyCards.clear();
	for (const entry of entries) entry.reset();
	syncBatchSaveBar();
	announce("已还原未保存的修改。");
});

/* --------------------------------------------------------------------------
   Feedback, Dirty State, Session & Theme Helpers
   -------------------------------------------------------------------------- */
function inlineFeedback(text = "") {
	const box = byId("main-feedback");
	box.textContent = text;
	box.hidden = !text;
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

function setPendingPublish(pending) {
	state.pendingPublish = pending;
	const dot = byId("publish-dirty-dot");
	if (dot) dot.hidden = !pending;
	const label = byId("publish-btn-label");
	if (label) label.textContent = pending ? "发布站点 · 待更新" : "发布站点";
}

function markSaved(message, { clearDocDirty = true } = {}) {
	if (clearDocDirty) state.dirty = false;
	setPendingPublish(true);
	if (message) announce(message);
}

function changed() {
	state.dirty = true;
	onDocumentDirty?.();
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

async function confirmLeave() {
	if (!hasUnsavedChanges()) return true;
	checkpointDraft();
	return confirmDialog("当前页面有尚未保存到服务器的修改，确定离开？", {
		title: "存在未保存的修改",
		confirmLabel: "离开此页",
		cancelLabel: "继续编辑",
		danger: true,
	});
}

function setTheme(value) {
	const mode =
		value ||
		(matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
	document.documentElement.dataset.theme = mode;
	for (const id of ["theme", "login-theme"]) {
		const control = byId(id);
		if (!control) continue;
		control.setAttribute(
			"aria-label",
			mode === "dark" ? "切换浅色配色" : "切换深色配色",
		);
		control.lastElementChild.replaceWith(
			icon(mode === "dark" ? "sun" : "moon"),
		);
	}
}

function closeMobileMore() {
	const menu = byId("mobile-more-menu");
	const trigger = byId("nav-more");
	if (menu) menu.hidden = true;
	if (trigger) trigger.setAttribute("aria-expanded", "false");
}

const backToTopBtn = byId("back-to-top");
let backToTopVisible = false;

function updateBackToTop() {
	if (!backToTopBtn) return;
	const y = window.scrollY || document.documentElement.scrollTop || 0;
	const nextVisible = state.loaded && (backToTopVisible ? y > 180 : y > 240);
	if (nextVisible === backToTopVisible) return;
	backToTopVisible = nextVisible;
	backToTopBtn.dataset.visible = String(nextVisible);
	backToTopBtn.inert = !nextVisible;
}

function showSession(active) {
	state.loaded = active;
	byId("login").hidden = active;
	byId("shell").hidden = !active;
	closeMobileMore();
	updateBackToTop();
	if (!active) {
		checkpointDraft();
		documentCheckpoint = undefined;
		clearTimeout(publishTimer);
		state.dirty = false;
		clearDirtyCards();
		state.generation++;
		view.replaceChildren();
		byId("login-password").focus();
	}
}

let reloginPromise = null;

function promptRelogin() {
	if (reloginPromise) return reloginPromise;
	const dialog = byId("relogin-dialog");
	const form = byId("relogin-form");
	const passwordInput = byId("relogin-password");
	const errorBox = byId("relogin-error");
	const cancelBtn = byId("relogin-cancel");
	const submitBtn = byId("relogin-submit");
	if (!dialog || !form || !passwordInput) {
		showSession(false);
		return Promise.resolve(false);
	}
	reloginPromise = new Promise((resolve) => {
		let settled = false;
		const finish = (ok) => {
			if (settled) return;
			settled = true;
			reloginPromise = null;
			form.removeEventListener("submit", onSubmit);
			cancelBtn?.removeEventListener("click", onCancel);
			dialog.removeEventListener("cancel", onCancel);
			if (dialog.open) dialog.close();
			if (!ok) showSession(false);
			resolve(ok);
		};
		const onCancel = (event) => {
			event?.preventDefault?.();
			finish(false);
		};
		const onSubmit = async (event) => {
			event.preventDefault();
			errorBox.hidden = true;
			submitBtn.disabled = true;
			if (cancelBtn) cancelBtn.disabled = true;
			try {
				const res = await fetch("/api/session", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ password: passwordInput.value }),
				});
				const payload = await res.json();
				if (!res.ok) throw new Error(payload.error || "管理密码不正确。");
				passwordInput.value = "";
				announce("身份已重新验证，继续操作。");
				finish(true);
			} catch (err) {
				errorBox.textContent = err.message;
				errorBox.hidden = false;
				passwordInput.select();
			} finally {
				submitBtn.disabled = false;
				if (cancelBtn) cancelBtn.disabled = false;
			}
		};
		errorBox.hidden = true;
		passwordInput.value = "";
		form.addEventListener("submit", onSubmit);
		cancelBtn?.addEventListener("click", onCancel);
		dialog.addEventListener("cancel", onCancel);
		dialog.showModal();
		passwordInput.focus();
	});
	return reloginPromise;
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
		if (
			response.status === 401 &&
			state.loaded &&
			url !== "/api/session" &&
			!options._retried
		) {
			const relogged = await promptRelogin();
			if (relogged) {
				return request(url, { ...options, _retried: true });
			}
		}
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

function rgbChannels(text) {
	const parts = String(text ?? "")
		.trim()
		.split(/\s*[,，]\s*/);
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

function updateSite(data) {
	const values = Object.fromEntries(
		data.fields.map(({ key, value }) => [
			key.replace(/^siteConfig\./, ""),
			value,
		]),
	);
	if (values.title) {
		state.siteName = values.title;
		byId("brand-name").textContent = state.siteName;
		byId("hero-site").textContent = state.siteName;
		if (byId("login-brand-name"))
			byId("login-brand-name").textContent = state.siteName;
		document.title = `${state.siteName} · 管理后台`;
	}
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
	if (Object.hasOwn(values, "site_url")) {
		const link = byId("site-link");
		const url = absoluteWebUrl(values.site_url);
		link.hidden = !url;
		if (url) link.href = url.href;
	}
	renderBreadcrumb(state.breadcrumbExtra);
}

/* --------------------------------------------------------------------------
   Interactive Multi-Level Clickable Breadcrumb Navigation
   -------------------------------------------------------------------------- */
function renderBreadcrumb(extra = []) {
	state.breadcrumbExtra = extra;
	const container = byId("topbar-breadcrumb");
	if (!container) return;

	const spec = routes[state.page] ?? routes.overview;
	const defaultTab = spec.defaultTab ?? "";
	const activeTab = spec.tabs?.find((item) => item.id === state.tab);
	const items = [];

	const rootLabel = `${state.siteName} 工作台`;
	if (state.page === "overview") {
		items.push({ label: rootLabel, root: true });
		items.push({ label: "概览" });
	} else {
		items.push({
			label: rootLabel,
			root: true,
			onClick: () => void navigate("overview", "", true),
		});
		const hasDeeperLevel = Boolean(activeTab || extra.length);
		items.push({
			label: spec.title,
			onClick: hasDeeperLevel
				? () => {
						if (
							state.tab === defaultTab &&
							state.document &&
							["posts", "dynamic", "projects"].includes(state.page)
						) {
							void closeDocument();
						} else {
							void navigate(state.page, defaultTab, true);
						}
					}
				: null,
		});
		if (activeTab) {
			items.push({
				label: activeTab.title,
				onClick: extra.length
					? () => {
							if (state.document && ["posts", "dynamic"].includes(state.page)) {
								void closeDocument();
							} else {
								void navigate(state.page, activeTab.id, true);
							}
						}
					: null,
			});
		}
		for (const entry of extra) items.push(entry);
	}

	const list = element("ol", "breadcrumb-list");
	items.forEach((item, index) => {
		const isLast = index === items.length - 1;
		const li = element("li", "breadcrumb-item");
		if (index > 0) {
			const sep = element("span", "breadcrumb-sep", "/");
			sep.setAttribute("aria-hidden", "true");
			li.append(sep);
		}
		if (!isLast && item.onClick) {
			const link = element(
				"button",
				`breadcrumb-link${item.root ? " breadcrumb-root" : ""}`,
				item.label,
			);
			link.type = "button";
			link.addEventListener("click", item.onClick);
			li.append(link);
		} else {
			const current = element(
				"span",
				`breadcrumb-current${item.root ? " breadcrumb-root" : ""}`,
				item.label,
			);
			if (isLast) current.setAttribute("aria-current", "page");
			li.append(current);
		}
		list.append(li);
	});
	container.replaceChildren(list);
}

/* --------------------------------------------------------------------------
   Router, URL Hash Sync & Top-Level Navigation
   -------------------------------------------------------------------------- */
function buildRouteHash() {
	const base = `#/${state.page}${state.tab ? `/${state.tab}` : ""}`;
	const params = new URLSearchParams();
	if (
		state.document &&
		!state.document.create &&
		state.document.name &&
		["posts", "dynamic", "projects"].includes(state.page)
	) {
		params.set("file", state.document.name);
	}
	if (state.subTab) params.set("sub", state.subTab);
	const query = params.toString();
	return query ? `${base}?${query}` : base;
}

function syncRouteHash(replace = false) {
	if (!state.loaded) return;
	const nextHash = buildRouteHash();
	lastSyncedHash = nextHash;
	if (window.location.hash === nextHash) return;
	if (replace) {
		history.replaceState(null, "", nextHash);
	} else {
		suppressHashEvent = true;
		window.location.hash = nextHash;
		queueMicrotask(() => {
			suppressHashEvent = false;
		});
	}
}

function parseRouteHash(rawHash = window.location.hash) {
	const clean = String(rawHash || "").replace(/^#\/?/, "");
	if (!clean) return null;
	const [pathPart, queryPart = ""] = clean.split("?");
	const [rawPage = "", rawTab = ""] = pathPart.split("/");
	let page = "";
	let tab = "";
	try {
		page = decodeURIComponent(rawPage);
		tab = decodeURIComponent(rawTab);
	} catch {
		return null;
	}
	if (!page || !Object.hasOwn(routes, page)) return null;
	const params = new URLSearchParams(queryPart);
	return {
		page,
		tab,
		openFile: params.get("file") || "",
		subTab: params.get("sub") || "",
	};
}

function highlightMatchingSettingField(keyword) {
	const q = String(keyword || "")
		.trim()
		.toLowerCase();
	if (!q) return;
	const candidates = [
		...view.querySelectorAll("[data-field]"),
		...view.querySelectorAll(".card"),
	];
	const target = candidates.find((el) =>
		(el.dataset.field || el.querySelector("h2, h3")?.textContent || "")
			.toLowerCase()
			.includes(q),
	);
	if (!target) return;
	target.classList.remove("is-highlighted-field");
	void target.offsetWidth;
	target.classList.add("is-highlighted-field");
	target.scrollIntoView({ behavior: "smooth", block: "center" });
}

async function navigate(destination, tab = "", focus = false, options = {}) {
	const page = Object.hasOwn(routes, destination) ? destination : "overview";
	if (!options.skipConfirm && !(await confirmLeave())) return false;
	closeMobileMore();
	clearTimeout(publishTimer);
	documentCheckpoint = undefined;
	onDocumentDirty = undefined;
	state.dirty = false;
	clearDirtyCards();
	state.page = page;
	const spec = routes[page];
	state.tab = spec.tabs?.some((item) => item.id === tab)
		? tab
		: (spec.defaultTab ?? "");
	state.subTab = options.subTab ?? "";
	state.document = null;
	if (options.postFilter !== undefined) state.postFilter = options.postFilter;
	else if (page !== "posts") state.postFilter = "all";
	if (page !== "posts") state.postCategory = "";

	if (android) {
		if (page === "publish") localStorage.setItem(androidPublishPage, "1");
		else localStorage.removeItem(androidPublishPage);
	}

	const hero = document.querySelector(".hero");
	if (hero) hero.dataset.compact = String(page !== "overview");

	const generation = ++state.generation;
	inlineFeedback();

	for (const nav of document.querySelectorAll("[data-route]")) {
		if (nav.dataset.route === page) nav.setAttribute("aria-current", "page");
		else nav.removeAttribute("aria-current");
	}
	const moreTrigger = byId("nav-more");
	if (moreTrigger) {
		moreTrigger.dataset.active = String(mobileOverflowRoutes.has(page));
	}

	byId("page-title").textContent = spec.title;
	byId("page-description").textContent = spec.description;
	renderBreadcrumb([]);

	const loading = element("div", "card card-body empty", "正在加载…");
	if (spec.tabs) {
		view.replaceChildren(
			element(
				"div",
				"view-stack",
				tabBar(
					spec.tabs,
					state.tab,
					(nextTab) => void navigate(page, nextTab, true),
				),
				loading,
			),
		);
	} else {
		view.replaceChildren(loading);
	}
	if (focus) byId("main").focus();

	await withFeedback(async () => {
		if (page === "overview") {
			await renderOverview(generation);
		} else if (page === "posts") {
			await renderPostsRoute(generation, options);
		} else if (page === "dynamic") {
			await renderDynamicRoute(generation, options);
		} else if (page === "projects") {
			await renderProjectsRoute(generation, options);
		} else if (page === "gallery") {
			await renderGalleryRoute(generation);
		} else if (page === "pages") {
			await renderPagesRoute(generation);
		} else if (page === "media") {
			await renderMediaRoute(generation);
		} else if (page === "settings") {
			await renderSettingsRoute(generation);
		} else if (page === "publish") {
			await refreshPublish(generation);
		}
	});
	if (generation === state.generation) {
		if (!options.fromHash) syncRouteHash(Boolean(options.replaceHash));
		else lastSyncedHash = window.location.hash;
		if (options.highlightQuery) {
			highlightMatchingSettingField(options.highlightQuery);
		}
	}
	updateBackToTop();
	return true;
}

function mountTabbedView(page, ...nodes) {
	const spec = routes[page];
	if (!spec.tabs) {
		view.replaceChildren(
			nodes.length === 1 ? nodes[0] : element("div", "view-stack", ...nodes),
		);
		return;
	}
	const bar = tabBar(
		spec.tabs,
		state.tab,
		(nextTab) => void navigate(page, nextTab, true),
	);
	view.replaceChildren(element("div", "view-stack", bar, ...nodes));
}

/* --------------------------------------------------------------------------
   Co-located Page Enable Switch (Syncs siteConfig.pages.<pageKey>)
   -------------------------------------------------------------------------- */
function createPageToggleControl(pagesState, pageKey, labelText, onSaved) {
	const field = pagesState?.fields?.find((item) => item.key === pageKey);
	if (!field || field.readOnly) return null;
	const checkbox = element("input");
	checkbox.type = "checkbox";
	checkbox.checked = Boolean(field.value);
	const statusText = element(
		"span",
		"",
		checkbox.checked ? `${labelText}：已启用` : `${labelText}：已关闭`,
	);
	const wrapper = element(
		"label",
		"toggle inline-page-toggle",
		statusText,
		checkbox,
	);
	checkbox.addEventListener("change", async () => {
		const desired = checkbox.checked;
		checkbox.disabled = true;
		try {
			const updated = await request("/api/config/pages", {
				method: "PUT",
				json: {
					revision: pagesState.revision,
					values: { [pageKey]: desired },
				},
			});
			pagesState.revision = updated.revision;
			pagesState.fields = updated.fields;
			statusText.textContent = desired
				? `${labelText}：已启用`
				: `${labelText}：已关闭`;
			markSaved(
				desired
					? `已启用「${labelText}」，发布后对访客可见。`
					: `已关闭「${labelText}」，发布后前台将隐藏入口。`,
			);
			await onSaved?.(desired, updated);
		} catch (error) {
			checkbox.checked = !desired;
			inlineFeedback(error.message);
		} finally {
			checkbox.disabled = false;
		}
	});
	return wrapper;
}

/* --------------------------------------------------------------------------
   Shared Config Form Engine (Media Picker + Mode-Driven Conditional Sections)
   -------------------------------------------------------------------------- */
const recordFields = {
	friends: [
		["title", "网站名称", "text", true],
		["siteurl", "网站链接", "url", true],
		["weight", "排序权重", "number"],
		["enabled", "启用友链", "toggle"],
		["imgurl", "头像或 Logo", "image"],
		["desc", "网站简介", "textarea"],
		["tags", "标签（每行一个）", "lines"],
	],
	tracks: [
		["name", "曲名", "text", true],
		["artist", "艺术家"],
		["url", "音频地址", "text", true],
		["cover", "封面图片", "image"],
		["lrc", "歌词内容或 LRC 文件路径", "textarea"],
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
	avatar: "头像图片",
	amount: "金额",
	qrCode: "收款码图片",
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

const imagePropertyKeys = new Set([
	"avatar",
	"qrCode",
	"imgurl",
	"cover",
	"src",
	"valueDark",
]);

function isImagePropertyKey(fullKey, prop = "") {
	if (imagePropertyKeys.has(prop)) return !fullKey.includes("fontsList");
	return (
		fullKey.endsWith(".avatar") ||
		fullKey.endsWith(".qrCode") ||
		fullKey.endsWith(".cover") ||
		fullKey.endsWith(".logo.value") ||
		fullKey.endsWith(".logo.valueDark") ||
		fullKey.endsWith(".ad.image.src")
	);
}

const prosePropertyKeys = new Set([
	"description",
	"desc",
	"bio",
	"usage",
	"content",
	"welcomeMessage",
	"lrc",
]);

function isProsePropertyKey(fullKey, prop = "") {
	const leaf = prop || fullKey.split(".").at(-1);
	return prosePropertyKeys.has(leaf);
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

function arrayEditor(field, id, onChanged = changed) {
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
		const useImagePicker =
			kind === "string" &&
			!options &&
			!value.includes("\n") &&
			isImagePropertyKey(field.key, key);
		const isProse =
			kind === "string" &&
			!options &&
			!useImagePicker &&
			(value.includes("\n") || isProsePropertyKey(field.key, key));
		const control = options
			? translatedSelect(options, value)
			: element(
					isProse ? "textarea" : "input",
					isProse && !value.includes("\n") ? "short-textarea" : "",
				);
		if (isProse) control.rows = value.includes("\n") ? 3 : 2;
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
		control.addEventListener("input", onChanged);
		const caption = element("label", kind === "boolean" ? "toggle" : "", label);
		caption.htmlFor = control.id;
		if (kind === "boolean") caption.append(control);
		const controlNode = useImagePicker
			? createImageFieldControl(control, { request, notify: announce }).node
			: control;
		const wide = useImagePicker || isProse;
		return {
			wide,
			node: element(
				"div",
				wide ? "field wide" : "field",
				caption,
				...(kind === "boolean" ? [] : [controlNode]),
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
		const scalarNodes = [];
		const wideNodes = [];
		const toggleNodes = [];
		const nestedNodes = [];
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
			if (typeof original === "boolean") {
				toggleNodes.push(control.node);
			} else if (
				Array.isArray(original) ||
				(original && typeof original === "object")
			) {
				nestedNodes.push(control.node);
			} else if (control.wide) {
				wideNodes.push(control.node);
			} else {
				scalarNodes.push(control.node);
			}
		}
		grid.append(...scalarNodes, ...wideNodes);
		if (toggleNodes.length) {
			grid.append(element("div", "settings-toggles wide", ...toggleNodes));
		}
		grid.append(...nestedNodes);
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
			const down = button("下移");
			const remove = button("移除", { style: "danger" });
			up.disabled = down.disabled = remove.disabled = field.readOnly;
			up.addEventListener("click", () => {
				if (!row.previousElementSibling) return;
				list.insertBefore(row, row.previousElementSibling);
				onChanged();
				up.focus();
			});
			down.addEventListener("click", () => {
				if (!row.nextElementSibling) return;
				list.insertBefore(row.nextElementSibling, row);
				onChanged();
				down.focus();
			});
			remove.addEventListener("click", async () => {
				const currentVal = control.read();
				const itemLabel = record
					? String(recordTitle(currentVal))
					: String(currentVal ?? "").trim();
				const hasData = record
					? Object.values(currentVal ?? {}).some((v) =>
							Array.isArray(v) ? v.length > 0 : Boolean(v),
						)
					: Boolean(itemLabel);
				if (
					hasData &&
					!(await confirmDialog(`确定移除「${itemLabel || "此项"}」？`, {
						title: "移除列表项",
						confirmLabel: "移除",
						danger: true,
					}))
				)
					return;
				rows.delete(row);
				row.remove();
				empty.hidden = rows.size > 0;
				onChanged();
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
			row.append(element("div", "actions", up, down, remove));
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
							Object.entries(example).map(([name, val]) => [
								name,
								typeof val === "string" ? "" : val,
							]),
						)
					: typeof example === "number"
						? 0
						: typeof example === "boolean"
							? false
							: "");
			append(item, true);
			onChanged();
			list.lastElementChild.querySelector("select, input, textarea")?.focus();
		});
		return {
			node: element("div", "array-editor", list, empty, add),
			read: () => Array.from(list.children, (row) => rows.get(row)()),
		};
	}
	return listFor(field.value, rootKey);
}

function recordEditor(field, onChanged = changed) {
	const container = element("div", "record-list");
	const rows = new Map();
	const list = element("div", "record-list");
	const friends = field.kind === "friends";
	const label = friends ? "友链" : "曲目";
	let count = 0;

	const searchInput = element("input");
	searchInput.type = "search";
	searchInput.placeholder = friends
		? "搜索友链名称、链接或简介…"
		: "搜索曲名、艺术家或路径…";
	searchInput.setAttribute("aria-label", `筛选${label}`);
	const toggleAllBtn = button("全部展开");
	let allExpanded = false;
	const toolbar = element("div", "record-toolbar", searchInput, toggleAllBtn);

	function syncToolbar() {
		toolbar.hidden = rows.size <= 3;
		const cards = [...list.children].filter((el) => !el.hidden);
		allExpanded = cards.length > 0 && cards.every((el) => el.open);
		toggleAllBtn.textContent = allExpanded ? "全部收起" : "全部展开";
	}

	toggleAllBtn.addEventListener("click", () => {
		const nextOpen = !allExpanded;
		for (const card of list.children) {
			if (!card.hidden) card.open = nextOpen;
		}
		syncToolbar();
	});

	function filterList() {
		const q = searchInput.value.trim().toLowerCase();
		let visibleCount = 0;
		for (const [card, entry] of rows) {
			if (!q) {
				card.hidden = false;
				visibleCount++;
				continue;
			}
			const text = entry.searchText().toLowerCase();
			const match = text.includes(q);
			card.hidden = !match;
			if (match) visibleCount++;
		}
		filterEmpty.hidden = !q || visibleCount > 0;
		syncToolbar();
	}
	searchInput.addEventListener("input", filterList);

	function add(value, fresh = false) {
		count++;
		const inputs = new Map();
		const card = element("details", "record-card");
		card.open = fresh;
		card.addEventListener(
			"invalid",
			() => {
				card.open = true;
			},
			true,
		);
		card.addEventListener("toggle", syncToolbar);

		const avatarWrap = element(
			"span",
			"record-avatar",
			icon(friends ? "users" : "music"),
		);
		const avatarImg = element("img");
		avatarImg.alt = "";
		avatarImg.loading = "lazy";
		avatarImg.hidden = true;
		avatarImg.addEventListener("load", () => {
			avatarImg.hidden = false;
			avatarWrap.classList.add("has-image");
		});
		avatarImg.addEventListener("error", () => {
			avatarImg.hidden = true;
			avatarWrap.classList.remove("has-image");
		});
		avatarWrap.append(avatarImg);

		const titleStrong = element("strong", "");
		const statusPill = element("span", "");
		const subSmall = element("small", "record-summary-sub");

		const up = button("上移");
		const down = button("下移");
		const remove = button("移除", { style: "danger", icon: "trash" });
		up.disabled = down.disabled = remove.disabled = field.readOnly;
		const stopSummaryToggle = (event) => event.stopPropagation();

		const summaryActions = element("div", "actions", up, down, remove);
		summaryActions.addEventListener("click", stopSummaryToggle);

		const summary = element(
			"summary",
			"",
			element(
				"div",
				"record-summary-main",
				avatarWrap,
				element(
					"div",
					"record-summary-copy",
					element("div", "record-summary-title", titleStrong, statusPill),
					subSmall,
				),
			),
			summaryActions,
		);

		const grid = element("div", "fields");
		for (const [key, text, kind = "text", required = false] of recordFields[
			field.kind
		]) {
			const multi = kind === "textarea" || kind === "lines";
			const wide = multi || kind === "image";
			const slot = element("div", wide ? "field wide" : "field");
			const input = multi
				? element("textarea", key === "desc" ? "short-textarea" : "")
				: element("input");
			if (multi) input.rows = key === "desc" ? 2 : 3;
			input.id = `record-${count}-${key}`;
			if (!multi) {
				input.type =
					kind === "toggle" ? "checkbox" : kind === "image" ? "text" : kind;
			}
			input.required = required || kind === "number";
			input.disabled = field.readOnly;
			if (kind === "number") input.step = "any";
			if (kind === "toggle") input.checked = value[key] ?? false;
			else {
				input.value =
					kind === "lines" ? (value[key] || []).join("\n") : (value[key] ?? "");
			}
			const caption = element("label", kind === "toggle" ? "toggle" : "", text);
			caption.htmlFor = input.id;
			if (kind === "toggle") {
				caption.append(input);
				slot.append(caption);
			} else if (kind === "image") {
				slot.append(
					caption,
					createImageFieldControl(input, { request, notify: announce }).node,
				);
			} else {
				slot.append(caption, input);
			}
			inputs.set(key, { input, kind });
			grid.append(slot);
		}

		function syncSummary() {
			const primaryName =
				inputs.get(friends ? "title" : "name")?.input.value.trim() ||
				`新${label}`;
			titleStrong.textContent = primaryName;
			const imgRaw =
				inputs.get(friends ? "imgurl" : "cover")?.input.value.trim() || "";
			const resolvedSrc = previewSrc(imgRaw);
			if (!resolvedSrc) {
				avatarImg.hidden = true;
				avatarImg.removeAttribute("src");
				avatarWrap.classList.remove("has-image");
			} else if (avatarImg.getAttribute("src") !== resolvedSrc) {
				avatarImg.src = resolvedSrc;
			}
			if (friends) {
				const enabled = Boolean(inputs.get("enabled")?.input.checked);
				const weight = inputs.get("weight")?.input.value;
				statusPill.replaceChildren(
					badge(enabled ? "启用中" : "已停用", enabled ? "accent" : "subtle"),
					...(weight && weight !== "0"
						? [badge(`权重 ${weight}`, "subtle")]
						: []),
				);
				const urlText = inputs.get("siteurl")?.input.value.trim() || "";
				const descText = inputs.get("desc")?.input.value.trim() || "";
				subSmall.textContent =
					[urlText, descText].filter(Boolean).join(" · ") ||
					"点击展开填写友链资料";
			} else {
				const artistText = inputs.get("artist")?.input.value.trim() || "";
				const urlText = inputs.get("url")?.input.value.trim() || "";
				statusPill.replaceChildren(
					...(artistText ? [badge(artistText, "subtle")] : []),
				);
				subSmall.textContent = urlText || "点击展开填写音频地址与封面";
			}
		}

		for (const { input } of inputs.values()) {
			input.addEventListener("input", () => {
				syncSummary();
				onChanged();
			});
			input.addEventListener("change", syncSummary);
		}
		syncSummary();

		up.addEventListener("click", () => {
			if (!card.previousElementSibling) return;
			list.insertBefore(card, card.previousElementSibling);
			onChanged();
			up.focus();
		});
		down.addEventListener("click", () => {
			if (!card.nextElementSibling) return;
			list.insertBefore(card.nextElementSibling, card);
			onChanged();
			down.focus();
		});
		remove.addEventListener("click", async () => {
			const nameText = titleStrong.textContent.trim();
			if (
				nameText &&
				nameText !== `新${label}` &&
				!(await confirmDialog(`确定移除${label}「${nameText}」？`, {
					title: `移除${label}`,
					confirmLabel: "确认移除",
					danger: true,
				}))
			)
				return;
			rows.delete(card);
			card.remove();
			onChanged();
			empty.hidden = rows.size > 0;
			filterList();
		});

		card.append(summary, element("div", "record-card-body", grid));
		rows.set(card, {
			original: value,
			inputs,
			searchText: () =>
				Array.from(inputs.values(), ({ input, kind }) =>
					kind === "toggle" ? "" : input.value,
				).join(" "),
		});
		list.append(card);
		syncToolbar();
	}

	const empty = help(`这里还没有${label}。`);
	const filterEmpty = help(`没有匹配的${label}。`);
	filterEmpty.hidden = true;
	for (const item of field.value ?? []) add(item, false);
	empty.hidden = rows.size > 0;
	syncToolbar();
	const addButton = button(`新增${label}`, { icon: "plus" });
	addButton.disabled = field.readOnly;
	addButton.addEventListener("click", () => {
		if (searchInput.value) {
			searchInput.value = "";
			filterList();
		}
		add(friends ? { enabled: true, weight: 0 } : {}, true);
		onChanged();
		empty.hidden = true;
		list.lastElementChild.querySelector("input")?.focus();
	});
	container.append(
		toolbar,
		list,
		empty,
		filterEmpty,
		element("div", "actions", addButton),
	);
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

function applyConditionalRules(groupId, sectionsEl, controlNodes) {
	const getVal = (key) => {
		const entry = controlNodes.get(key);
		if (!entry) return undefined;
		return entry.control.type === "checkbox"
			? entry.control.checked
			: entry.control.value;
	};
	const bind = (key, fn) => {
		const entry = controlNodes.get(key);
		if (!entry) return;
		entry.control.addEventListener("input", fn);
		entry.control.addEventListener("change", fn);
		fn();
	};

	if (groupId === "advanced-comments") {
		const providerMap = {
			twikoo: "Twikoo 评论",
			waline: "Waline 评论",
			artalk: "Artalk 评论",
			giscus: "Giscus 评论",
			disqus: "Disqus 评论",
		};
		bind("commentConfig.type", () => {
			const selected = getVal("commentConfig.type");
			const activeSection = providerMap[selected] ?? "__none__";
			for (const section of sectionsEl.children) {
				const name = section.dataset.section ?? "";
				if (!name || name === "常用设置") continue;
				section.hidden = !name.startsWith(activeSection);
			}
		});
	} else if (groupId === "advanced-wallpaper") {
		bind("backgroundWallpaper.mode", () => {
			const mode = getVal("backgroundWallpaper.mode");
			for (const section of sectionsEl.children) {
				const name = section.dataset.section ?? "";
				if (!name || name === "常用设置") continue;
				if (mode === "none") {
					section.hidden = true;
				} else if (mode === "banner") {
					section.hidden =
						name.startsWith("透明覆盖模式") || name.startsWith("全屏模式");
				} else if (mode === "overlay") {
					section.hidden =
						name.startsWith("横幅模式") ||
						name.startsWith("全屏模式") ||
						name.startsWith("通用壁纸设置");
				} else if (mode === "fullscreen") {
					section.hidden = name.startsWith("横幅模式");
				}
			}
		});
	} else if (groupId === "advanced-dynamic") {
		bind("dynamicConfig.memos.enable", () => {
			const enabled = Boolean(getVal("dynamicConfig.memos.enable"));
			for (const [key, { slot }] of controlNodes) {
				if (
					key === "dynamicConfig.memos.apiUrl" ||
					key === "dynamicConfig.memos.parent"
				) {
					slot.hidden = !enabled;
				}
			}
		});
	} else if (groupId === "advanced-music") {
		bind("musicPlayerConfig.mode", () => {
			const mode = getVal("musicPlayerConfig.mode");
			for (const section of sectionsEl.children) {
				const name = section.dataset.section ?? "";
				if (name.startsWith("Meting 音源")) {
					section.hidden = mode !== "meting";
				}
			}
		});
	} else if (groupId === "advanced-effects") {
		bind("sakuraConfig.enable", () => {
			const enabled = Boolean(getVal("sakuraConfig.enable"));
			for (const [key, { slot }] of controlNodes) {
				if (key !== "sakuraConfig.enable") slot.hidden = !enabled;
			}
			for (const section of sectionsEl.children) {
				if (section.dataset.section && section.dataset.section !== "常用设置") {
					section.hidden = !enabled;
				}
			}
		});
	} else if (groupId === "advanced-character") {
		const updatePio = () => {
			const spineOn = Boolean(getVal("spineModelConfig.enable"));
			const l2dOn = Boolean(getVal("live2dWidgetConfig.enable"));
			for (const [key, { slot }] of controlNodes) {
				if (
					key.startsWith("spineModelConfig.") &&
					key !== "spineModelConfig.enable"
				) {
					slot.hidden = !spineOn;
				}
				if (
					key.startsWith("live2dWidgetConfig.") &&
					key !== "live2dWidgetConfig.enable"
				) {
					slot.hidden = !l2dOn;
				}
			}
			for (const section of sectionsEl.children) {
				const name = section.dataset.section ?? "";
				if (name.startsWith("Spine 模型 /")) section.hidden = !spineOn;
				if (name.startsWith("Live2D 模型 /")) section.hidden = !l2dOn;
			}
		};
		bind("spineModelConfig.enable", updatePio);
		bind("live2dWidgetConfig.enable", updatePio);
	} else if (groupId === "advanced-cover") {
		bind("coverImageConfig.randomCoverImage.enable", () => {
			const enabled = Boolean(
				getVal("coverImageConfig.randomCoverImage.enable"),
			);
			const apis = controlNodes.get("coverImageConfig.randomCoverImage.apis");
			if (apis) apis.slot.hidden = !enabled;
		});
	}
}

function buildConfigCard(
	groupId,
	initialOptions,
	{
		title,
		description = "",
		headerAction = null,
		docSlug = "",
		fieldFilter = null,
		saveLabel = "保存设置",
		onSaved = null,
	} = {},
) {
	let options = initialOptions;
	const wrapper = element("div", "config-card-slot");

	function render() {
		dirtyCards.delete(wrapper);
		syncBatchSaveBar();
		const visibleFields = fieldFilter
			? options.fields.filter(fieldFilter)
			: options.fields;
		const form = element("form", "card");
		const sections = element("div", "settings-sections");
		const groups = new Map();
		const hasSections =
			new Set(visibleFields.map((item) => item.section)).size > 1;
		const controls = new Map();
		const controlNodes = new Map();
		const dirtyBadge = badge("未保存", "warning");
		dirtyBadge.classList.add("card-dirty-badge");
		dirtyBadge.hidden = true;
		const cardError = element("p", "feedback card-feedback");
		cardError.setAttribute("role", "alert");
		cardError.hidden = true;

		let saveBtn;
		let saveCard = async () => true;
		function markCardDirty() {
			cardError.hidden = true;
			dirtyBadge.hidden = false;
			if (!dirtyCards.has(wrapper)) {
				dirtyCards.set(wrapper, {
					label: title || options.name,
					save: () => saveCard(),
					reset: () => render(),
				});
				syncBatchSaveBar();
			}
		}

		for (const field of visibleFields) {
			const section = field.section ?? "";
			if (!groups.has(section)) {
				const container = element("section", "card-body settings-section");
				container.dataset.section = section;
				if (section && hasSections)
					container.append(element("h3", "", section));
				sections.append(container);
				groups.set(section, {
					container,
					leadToggles: element("div", "settings-toggles"),
					scalarSlots: [],
					wideSlots: [],
					fieldsGrid: element("div", "fields"),
					tailToggles: element("div", "settings-toggles"),
					hasNonToggle: false,
				});
			}
			const group = groups.get(section);
			if (field.kind === "friends" || field.kind === "tracks") {
				const { container, read } = recordEditor(field, markCardDirty);
				const slot = element("div", "field wide", container);
				slot.dataset.field = [field.label, section].join(" ");
				group.hasNonToggle = true;
				group.wideSlots.push(slot);
				if (field.readOnly) {
					group.wideSlots.push(
						element(
							"p",
							"feedback wide",
							"这份列表使用了源码表达式，可在项目中维护。",
						),
					);
				} else {
					controls.set(field, { read, initial: JSON.stringify(read()) });
				}
				continue;
			}
			if (field.kind === "json") {
				const { node, read } = arrayEditor(field, field.key, markCardDirty);
				const slot = element(
					"div",
					"field wide",
					element("h4", "", field.label),
					node,
				);
				slot.dataset.field = [field.label, section].join(" ");
				group.hasNonToggle = true;
				group.wideSlots.push(slot);
				if (!field.readOnly) {
					controls.set(field, { read, initial: JSON.stringify(read()) });
				}
				continue;
			}
			const useImage =
				field.kind !== "toggle" &&
				(field.kind === "image" || isImagePropertyKey(field.key));
			const isProse =
				["textarea", "images", "lines"].includes(field.kind) ||
				(field.kind === "text" && !useImage && isProsePropertyKey(field.key));
			const wide = isProse || useImage;
			const slot = element("div", `field${wide ? " wide" : ""}`);
			slot.dataset.field = [field.label, section].join(" ");
			const id = `field-${groupId}-${field.key}`;
			const label = element(
				"label",
				field.kind === "toggle" ? "toggle" : "",
				field.label,
			);
			label.htmlFor = id;
			let control;
			if (field.kind === "select") {
				control = translatedSelect(field.options, field.value);
			} else if (isProse) {
				const isLong =
					field.kind === "lines" && field.key.includes(".subtitle");
				const isShort = field.kind === "text";
				control = element(
					"textarea",
					isLong ? "long" : isShort ? "short-textarea" : "",
				);
				control.rows = isLong ? 4 : isShort ? 2 : 3;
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
							.map((pos) =>
								Number.parseInt(picker.value.slice(pos, pos + 2), 16),
							)
							.join(", ");
						markCardDirty();
					});
					slot.append(label, element("div", "rgb-input", control, picker));
				} else if (useImage) {
					slot.append(
						label,
						createImageFieldControl(control, { request, notify: announce })
							.node,
					);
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
				control.addEventListener("input", markCardDirty);
				controls.set(field, {
					read: () => controlValue(field, control),
					initial: JSON.stringify(
						field.kind === "rgb" ? field.value : controlValue(field, control),
					),
				});
			}
			controlNodes.set(field.key, { control, slot });
			if (field.kind === "toggle") {
				(group.hasNonToggle ? group.tailToggles : group.leadToggles).append(
					slot,
				);
			} else {
				group.hasNonToggle = true;
				(wide ? group.wideSlots : group.scalarSlots).push(slot);
			}
		}

		for (const group of groups.values()) {
			if (group.leadToggles.childElementCount) {
				group.container.append(group.leadToggles);
			}
			if (group.scalarSlots.length || group.wideSlots.length) {
				group.fieldsGrid.append(...group.scalarSlots, ...group.wideSlots);
				group.container.append(group.fieldsGrid);
			}
			if (group.tailToggles.childElementCount) {
				group.container.append(group.tailToggles);
			}
		}

		applyConditionalRules(groupId, sections, controlNodes);

		const tools = [];
		if (visibleFields.length > 14) {
			const filter = element("input");
			filter.id = `config-filter-${groupId}`;
			filter.type = "search";
			filter.placeholder = "按中文名称快速筛选此卡片中的设置项…";
			const label = element("label", "", "筛选配置项");
			label.htmlFor = filter.id;
			const empty = element("p", "card-body empty", "没有匹配的设置。");
			empty.hidden = true;
			filter.addEventListener("input", () => {
				const query = filter.value.trim().toLowerCase();
				if (!query) {
					for (const item of sections.querySelectorAll("[data-field]"))
						item.hidden = false;
					for (const section of sections.children) section.hidden = false;
					applyConditionalRules(groupId, sections, controlNodes);
					empty.hidden = true;
					return;
				}
				for (const item of sections.querySelectorAll("[data-field]")) {
					item.hidden = !item.dataset.field.toLowerCase().includes(query);
				}
				for (const section of sections.children) {
					section.hidden = !section.querySelector("[data-field]:not([hidden])");
				}
				empty.hidden = Array.from(sections.children).some((s) => !s.hidden);
			});
			tools.push(
				element("div", "card-body field config-field-filter", label, filter),
				empty,
			);
		}

		if (visibleFields.length === 0) {
			sections.append(
				element("p", "card-body empty", "此模块暂时没有可显示的配置。"),
			);
		}

		saveBtn = button(saveLabel, {
			type: "submit",
			icon: "save",
			style: "primary",
		});

		const headRight = element("div", "actions");
		if (docSlug) {
			const docs = element("a", "settings-doc", "配置文档", icon("external"));
			docs.href = `${docsRoot + docSlug}.html`;
			docs.target = "_blank";
			docs.rel = "noopener noreferrer";
			headRight.append(docs);
		}
		if (headerAction) headRight.append(headerAction);

		const headEl = cardHeader(
			title || options.name,
			description,
			headRight.childElementCount ? headRight : undefined,
		);
		headEl.querySelector("h2")?.append(dirtyBadge);

		form.append(
			headEl,
			...tools,
			sections,
			cardError,
			element(
				"footer",
				"card-foot",
				help("保存后，点击右上角「发布站点」更新线上博客。"),
				saveBtn,
			),
		);

		saveCard = async () => {
			if (!form.reportValidity()) return false;
			const generation = state.generation;
			cardError.hidden = true;
			saveBtn.disabled = true;
			try {
				const values = {};
				for (const [field, { read, initial }] of controls) {
					const value = read();
					if (JSON.stringify(value) !== initial) values[field.key] = value;
				}
				const updated = await request(`/api/config/${groupId}`, {
					method: "PUT",
					json: { values, revision: options.revision },
				});
				if (generation !== state.generation) return false;
				options = updated;
				if (
					groupId === "advanced-site" ||
					groupId === "advanced-site-info" ||
					groupId === "advanced-theme"
				) {
					updateSite(updated);
				}
				dirtyCards.delete(wrapper);
				syncBatchSaveBar();
				markSaved(`已保存「${title || options.name}」。`, {
					clearDocDirty: false,
				});
				render();
				await onSaved?.(updated);
				wrapper.querySelector("button[type=submit]")?.focus({
					preventScroll: true,
				});
				return true;
			} catch (error) {
				cardError.textContent = error.message;
				cardError.hidden = false;
				cardError.scrollIntoView({ behavior: "smooth", block: "nearest" });
				announce(`保存失败：${error.message}`);
				return false;
			} finally {
				saveBtn.disabled = false;
			}
		};

		form.addEventListener("submit", (event) => {
			event.preventDefault();
			void saveCard();
		});

		wrapper.replaceChildren(form);
	}

	render();
	wrapper.updateOptions = (nextOptions) => {
		if (dirtyCards.has(wrapper)) {
			options = { ...options, revision: nextOptions.revision };
			return;
		}
		options = nextOptions;
		render();
	};
	return wrapper;
}

function buildFixedFileCard({
	kind,
	file,
	title,
	description = "",
	rawLabel = "",
	headerAction = null,
	initialData,
}) {
	let data = initialData;
	const wrapper = element("div", "fixed-file-slot");

	function render() {
		dirtyCards.delete(wrapper);
		syncBatchSaveBar();
		const form = element("form", "card");
		const body = element("div", "card-body field");
		const dirtyBadge = badge("未保存", "warning");
		dirtyBadge.classList.add("card-dirty-badge");
		dirtyBadge.hidden = true;
		const cardError = element("p", "feedback card-feedback");
		cardError.setAttribute("role", "alert");
		cardError.hidden = true;

		let saveFixed = async () => true;
		function markCardDirty() {
			cardError.hidden = true;
			dirtyBadge.hidden = false;
			if (!dirtyCards.has(wrapper)) {
				dirtyCards.set(wrapper, {
					label: title,
					save: () => saveFixed(),
					reset: () => render(),
				});
				syncBatchSaveBar();
			}
		}

		let editorControl;
		if (rawLabel) {
			const textarea = element("textarea", "source");
			textarea.id = `fixed-source-${kind}`;
			textarea.value = data.content;
			textarea.spellcheck = false;
			textarea.addEventListener("input", markCardDirty);
			const label = element("label", "", rawLabel);
			label.htmlFor = textarea.id;
			body.append(label, textarea);
			editorControl = textarea;
		} else {
			editorControl = markdownEditor({
				id: `fixed-source-${kind}`,
				value: data.content,
				request,
				changed: markCardDirty,
			});
			body.append(editorControl.editor);
		}
		const save = button(`保存${title}`, {
			type: "submit",
			icon: "save",
			style: "primary",
		});
		const headEl = cardHeader(title, description, headerAction);
		headEl.querySelector("h2")?.append(dirtyBadge);
		form.append(
			headEl,
			body,
			cardError,
			element("footer", "card-foot", help("保存后发布站点即可生效。"), save),
		);
		saveFixed = async () => {
			const generation = state.generation;
			cardError.hidden = true;
			save.disabled = true;
			try {
				const saved = await request(fileApi(kind, file), {
					method: "PUT",
					json: { content: editorControl.value, revision: data.revision },
				});
				if (generation !== state.generation) return false;
				data = saved;
				dirtyCards.delete(wrapper);
				syncBatchSaveBar();
				markSaved(`${title}已保存。`, { clearDocDirty: false });
				render();
				wrapper.querySelector("button[type=submit]")?.focus({
					preventScroll: true,
				});
				return true;
			} catch (error) {
				cardError.textContent = error.message;
				cardError.hidden = false;
				cardError.scrollIntoView({ behavior: "smooth", block: "nearest" });
				announce(`保存失败：${error.message}`);
				return false;
			} finally {
				save.disabled = false;
			}
		};
		form.addEventListener("submit", (event) => {
			event.preventDefault();
			void saveFixed();
		});
		wrapper.replaceChildren(form);
	}

	render();
	return wrapper;
}

/* --------------------------------------------------------------------------
   1. Overview Dashboard Route (overview)
   -------------------------------------------------------------------------- */
async function renderOverview(generation) {
	const data = await request("/api/overview");
	if (generation !== state.generation) return;

	const { counts } = data;
	const stats = [
		{
			label: "博客文章",
			iconName: "article",
			value: counts.posts,
			meta: [
				counts.postDrafts
					? badge(`${counts.postDrafts} 篇草稿`, "warning")
					: "无未发草稿",
				...(counts.postPinned
					? [badge(`${counts.postPinned} 置顶`, "accent")]
					: []),
			],
			onClick: () => void navigate("posts", "list", true),
		},
		{
			label: "说说动态",
			iconName: "bubble",
			value: counts.dynamic,
			meta: ["点击管理日常记录"],
			onClick: () => void navigate("dynamic", "list", true),
		},
		{
			label: "项目展示",
			iconName: "layout",
			value: counts.projects,
			meta: [
				counts.projectDrafts
					? badge(`${counts.projectDrafts} 个草稿`, "warning")
					: "全部项目就绪",
			],
			onClick: () => void navigate("projects", "", true),
		},
		{
			label: "相册与照片",
			iconName: "book",
			value: counts.albums,
			meta: [`共 ${counts.photos} 张照片`],
			onClick: () => void navigate("gallery", "albums", true),
		},
		{
			label: "友情链接",
			iconName: "pages",
			value: counts.friends,
			meta: [`${counts.friendsEnabled} 个启用中`],
			onClick: () => void navigate("pages", "friends", true),
		},
		{
			label: "媒体图片库",
			iconName: "image",
			value: counts.media,
			meta: ["管理已上传图片与音乐"],
			onClick: () => void navigate("media", "images", true),
		},
	];

	const statGrid = element(
		"section",
		"overview-stats",
		...stats.map((item) => {
			const card = element(
				"button",
				"stat-card",
				element(
					"div",
					"stat-card-top",
					element("span", "", item.label),
					element("span", "stat-icon", icon(item.iconName)),
				),
				element("div", "stat-value", String(item.value)),
				element("div", "stat-meta", ...item.meta),
			);
			card.type = "button";
			card.addEventListener("click", item.onClick);
			return card;
		}),
	);

	// Quick Creation Actions Card
	const newPostBtn = button("写新文章", { icon: "plus", style: "primary" });
	newPostBtn.addEventListener(
		"click",
		() => void navigate("posts", "list", true, { startNew: true }),
	);
	const newDynamicBtn = button("发一条说说", { icon: "bubble" });
	newDynamicBtn.addEventListener(
		"click",
		() => void navigate("dynamic", "list", true, { startNew: true }),
	);
	let viewDraftsBtn = null;
	if (counts.postDrafts > 0) {
		viewDraftsBtn = button(`查看草稿 (${counts.postDrafts})`);
		viewDraftsBtn.addEventListener(
			"click",
			() => void navigate("posts", "list", true, { postFilter: "draft" }),
		);
	}
	const uploadMediaBtn = button("上传图片素材", { icon: "image" });
	uploadMediaBtn.addEventListener(
		"click",
		() => void navigate("media", "images", true),
	);
	const editThemeBtn = button("主题与壁纸", { icon: "settings" });
	editThemeBtn.addEventListener(
		"click",
		() => void navigate("settings", "theme", true),
	);
	const editFriendsBtn = button("管理友链", { icon: "pages" });
	editFriendsBtn.addEventListener(
		"click",
		() => void navigate("pages", "friends", true),
	);

	const quickCard = element(
		"section",
		"card",
		cardHeader("快捷操作", "常用内容创作与高频维护直达入口。"),
		element(
			"div",
			"card-body quick-actions",
			newPostBtn,
			newDynamicBtn,
			...(counts.postDrafts > 0 ? [viewDraftsBtn] : []),
			uploadMediaBtn,
			editFriendsBtn,
			editThemeBtn,
		),
	);

	// Publish Summary Card on Overview
	const pubLabels = {
		idle: "等待发布",
		building: "正在构建",
		success: "已发布",
		failure: "发布失败",
	};
	const pubPhase = data.publish?.phase ?? "idle";
	if (data.publish?.hasPendingChanges !== undefined) {
		setPendingPublish(Boolean(data.publish.hasPendingChanges));
	}
	const pubStatus = element("span", "status", pubLabels[pubPhase]);
	pubStatus.dataset.phase = pubPhase;
	const pubTime = data.publish?.publishedAt
		? `最近一次成功发布于 ${dateFormat.format(new Date(data.publish.publishedAt))}${data.publish.hasPendingChanges ? "（之后有新的已保存修改待发布）" : ""}`
		: data.publish?.hasPendingChanges
			? "已有已保存修改，尚未构建发布。"
			: "尚未在此后台执行过构建发布。";
	const openPublishBtn = button(
		pubPhase === "building" ? "查看构建日志" : "前往构建发布",
		{
			icon: "publish",
			style: state.pendingPublish ? "primary" : "",
		},
	);
	openPublishBtn.addEventListener(
		"click",
		() => void navigate("publish", "", true),
	);
	const publishOverviewCard = element(
		"section",
		"card",
		cardHeader("线上发布状态", pubTime, openPublishBtn),
		element(
			"div",
			"card-body publish-summary",
			pubStatus,
			help(
				state.pendingPublish
					? "本次会话已有保存的配置或内容变更，准备就绪后请点击发布更新线上站点。"
					: "保存任何文章或设置后，通过「发布站点」重新生成静态页面。",
			),
		),
	);

	// Recent Posts & Recent Dynamic Columns
	const recentPostsCard = element(
		"section",
		"card",
		cardHeader(
			"最近更新的文章",
			"",
			(() => {
				const all = button("全部文章");
				all.addEventListener(
					"click",
					() => void navigate("posts", "list", true),
				);
				return all;
			})(),
		),
		data.recentPosts.length
			? element(
					"div",
					"card-body recent-list",
					...data.recentPosts.map((post) => {
						const row = element(
							"button",
							"recent-item",
							element(
								"div",
								"",
								element("strong", "", post.title || post.name),
								element(
									"small",
									"",
									[post.published || post.name, post.category]
										.filter(Boolean)
										.join(" · "),
								),
							),
							element(
								"div",
								"actions",
								...(post.pinned ? [badge("置顶", "accent")] : []),
								...(post.draft ? [badge("草稿", "warning")] : []),
								icon("chevron"),
							),
						);
						row.type = "button";
						row.addEventListener(
							"click",
							() =>
								void navigate("posts", "list", true, { openFile: post.name }),
						);
						return row;
					}),
				)
			: element(
					"p",
					"card-body empty",
					"还没有文章，点击上方「写新文章」开始创作。",
				),
	);

	// Quick Controls Card: Visitor Display Panel Switch + Quick Announcement Jump
	const quickControlsBody = element("div", "card-body editor-fields");
	if (data.display?.enableField && !data.display.enableField.readOnly) {
		const toggleInput = element("input");
		toggleInput.type = "checkbox";
		toggleInput.checked = Boolean(data.display.enableField.value);
		let displayRevision = data.display.revision;
		toggleInput.addEventListener("change", async () => {
			const desired = toggleInput.checked;
			toggleInput.disabled = true;
			try {
				const saved = await request("/api/config/advanced-display", {
					method: "PUT",
					json: {
						revision: displayRevision,
						values: { "displaySettingsConfig.enable": desired },
					},
				});
				displayRevision = saved.revision;
				markSaved(
					desired
						? "已开启前台访客视图调节面板。"
						: "已关闭前台访客视图调节面板。",
				);
			} catch (error) {
				toggleInput.checked = !desired;
				inlineFeedback(error.message);
			} finally {
				toggleInput.disabled = false;
			}
		});
		quickControlsBody.append(
			element(
				"div",
				"field",
				element("label", "toggle", "启用前台访客视图调节面板", toggleInput),
				help("生产环境关闭可减小首屏脚本体积；调试主题与壁纸时建议开启。"),
			),
		);
	}
	const announcementContent =
		data.announcement?.fields?.find(
			(item) => item.key === "announcementConfig.content",
		)?.value ?? "";
	const editAnnounceBtn = button("编辑站点公告");
	editAnnounceBtn.addEventListener(
		"click",
		() => void navigate("settings", "sidebar", true),
	);
	quickControlsBody.append(
		element(
			"div",
			"field",
			element("span", "property-label", "当前站点公告"),
			help(announcementContent || "（当前未填写公告内容）"),
			element("div", "actions", editAnnounceBtn),
		),
	);
	const quickControlsCard = element(
		"section",
		"card",
		cardHeader("常用站点开关", "高频全局状态快捷调整。"),
		quickControlsBody,
	);

	view.replaceChildren(
		element(
			"div",
			"view-stack",
			statGrid,
			quickCard,
			publishOverviewCard,
			element("div", "overview-columns", recentPostsCard, quickControlsCard),
		),
	);
}

/* --------------------------------------------------------------------------
   2. Posts Route (posts: list | taxonomy | reading)
   -------------------------------------------------------------------------- */
async function renderPostsRoute(generation, options = {}) {
	if (state.tab === "taxonomy") {
		const data = await request("/api/post-taxonomy");
		if (generation !== state.generation) return;
		mountTabbedView(
			"posts",
			postTaxonomyManager(data, {
				request,
				notify: (msg) => markSaved(msg),
				onOpenPost: (filename) =>
					void navigate("posts", "list", true, { openFile: filename }),
			}),
		);
		return;
	}
	if (state.tab === "reading") {
		const [reading, cover, license, code, mermaid, plantuml] =
			await Promise.all([
				request("/api/config/advanced-reading"),
				request("/api/config/advanced-cover"),
				request("/api/config/advanced-license"),
				request("/api/config/advanced-code"),
				request("/api/config/advanced-mermaid"),
				request("/api/config/advanced-plantuml"),
			]);
		if (generation !== state.generation) return;
		mountTabbedView(
			"posts",
			buildConfigCard("advanced-reading", reading, {
				title: "文章列表、详情页与 RSS 订阅",
				description:
					"配置首页文章卡片布局、分类标签样式、沉浸阅读和 RSS 输出。",
				docSlug: "site",
			}),
			buildConfigCard("advanced-cover", cover, {
				title: "文章封面图策略",
				description: "控制详情页封面展示方式以及无封面时的随机封面 API。",
				docSlug: "cover-image",
			}),
			buildConfigCard("advanced-license", license, {
				title: "文章版权协议",
				description:
					"文章底部或顶部展示的知识共享许可协议（如 CC BY-NC-SA 4.0）。",
				docSlug: "license",
			}),
			buildConfigCard("advanced-code", code, {
				title: "代码块高亮与插件",
				description: "配置亮暗色代码高亮主题、长代码自动折叠、语言徽章与图标。",
				docSlug: "code-block",
			}),
			element(
				"div",
				"overview-columns",
				buildConfigCard("advanced-mermaid", mermaid, {
					title: "Mermaid 图表主题",
					description: "构建期渲染 Mermaid 流程图的明暗配色。",
					docSlug: "mermaid",
				}),
				buildConfigCard("advanced-plantuml", plantuml, {
					title: "PlantUML 图表服务",
					description: "PlantUML 渲染开关、服务地址与明暗主题。",
					docSlug: "plantuml",
				}),
			),
		);
		return;
	}

	const files = await request("/api/files?kind=posts");
	if (generation !== state.generation) return;
	state.files = files;
	if (options.startNew) {
		state.document = createText("posts");
	} else if (options.openFile) {
		state.document = await request(fileApi("posts", options.openFile)).catch(
			() => null,
		);
		if (generation !== state.generation) return;
	}
	renderDocuments();
}

/* --------------------------------------------------------------------------
   3. Dynamic Route (dynamic: list | settings)
   -------------------------------------------------------------------------- */
async function renderDynamicRoute(generation, options = {}) {
	const pagesState = await request("/api/config/pages").catch(() => null);
	if (generation !== state.generation) return;

	if (state.tab === "settings") {
		const dynamicOpts = await request("/api/config/advanced-dynamic");
		if (generation !== state.generation) return;
		const toggle = createPageToggleControl(pagesState, "dynamic", "说说页面");
		mountTabbedView(
			"dynamic",
			buildConfigCard("advanced-dynamic", dynamicOpts, {
				title: "说说页面与 Memos 同步",
				description: "配置说说每页展示条数、评论区开关或对接外部 Memos 实例。",
				docSlug: "dynamic",
				headerAction: toggle,
			}),
		);
		return;
	}

	const files = await request("/api/files?kind=dynamic");
	if (generation !== state.generation) return;
	state.files = files;
	if (options.startNew) {
		state.document = createText("dynamic");
	} else if (options.openFile) {
		state.document = await request(fileApi("dynamic", options.openFile)).catch(
			() => null,
		);
		if (generation !== state.generation) return;
	}
	renderDocuments(undefined, pagesState);
}

/* --------------------------------------------------------------------------
   4. Projects Route (projects)
   -------------------------------------------------------------------------- */
async function renderProjectsRoute(generation, options = {}) {
	const [files, pagesState] = await Promise.all([
		request("/api/files?kind=projects"),
		request("/api/config/pages").catch(() => null),
	]);
	if (generation !== state.generation) return;
	state.files = files;
	if (options.startNew) {
		state.document = createText("projects");
	} else if (options.openFile) {
		state.document = await request(fileApi("projects", options.openFile)).catch(
			() => null,
		);
		if (generation !== state.generation) return;
	}
	renderDocuments(undefined, pagesState);
}

/* --------------------------------------------------------------------------
   5. Gallery Route (gallery: albums | layout)
   -------------------------------------------------------------------------- */
async function renderGalleryRoute(generation) {
	const [pagesState, albums, galleryLayout] = await Promise.all([
		request("/api/config/pages").catch(() => null),
		request("/api/albums"),
		request("/api/config/advanced-gallery").catch(() => null),
	]);
	if (generation !== state.generation) return;
	const toggle = createPageToggleControl(pagesState, "gallery", "相册页面");

	const manager = galleryManager(albums, {
		request,
		changed,
		mayLeave: confirmLeave,
		dirty: () => state.dirty,
		clean: () => {
			state.dirty = false;
		},
		notify: (msg) => markSaved(msg),
		headerAction: toggle,
		onAlbumChange(activeAlbum) {
			if (!activeAlbum) {
				renderBreadcrumb([]);
			} else {
				renderBreadcrumb([
					{
						label: activeAlbum.name,
					},
				]);
			}
		},
	});
	const nodes = [manager];
	if (galleryLayout) {
		const layoutDetails = element(
			"details",
			"card post-properties",
			element("summary", "", "相册瀑布流显示设置（最小列宽）"),
			buildConfigCard("advanced-gallery", galleryLayout, {
				title: "相册瀑布流布局",
				description:
					"设置前台相册照片瀑布流的最小列宽（px），列宽越小每行展示列数越多。",
				docSlug: "gallery",
			}),
		);
		nodes.push(layoutDetails);
	}
	mountTabbedView("gallery", ...nodes);
}

/* --------------------------------------------------------------------------
   6. Pages & Directories Route (pages: friends | booknav | spec | sponsor | collections)
   -------------------------------------------------------------------------- */
async function renderPagesRoute(generation) {
	const pagesState = await request("/api/config/pages").catch(() => null);
	if (generation !== state.generation) return;

	if (state.tab === "friends") {
		const [friendsList, friendsSettings, friendsMdx] = await Promise.all([
			request("/api/config/friends"),
			request("/api/config/advanced-friends"),
			request(fileApi("friends-spec", "friends.mdx")).catch(() => null),
		]);
		if (generation !== state.generation) return;
		const toggle = createPageToggleControl(pagesState, "friends", "友情链接页");
		let friendsListCard;
		let friendsSettingsCard;
		friendsListCard = buildConfigCard("friends", friendsList, {
			title: "友情链接名录",
			description: "添加、排序和启停友链卡片，支持直接从媒体库选择友链头像。",
			docSlug: "friends",
			headerAction: toggle,
			saveLabel: "保存友链列表",
			onSaved: async () => {
				const fresh = await request("/api/config/advanced-friends").catch(
					() => null,
				);
				if (fresh && generation === state.generation)
					friendsSettingsCard.updateOptions(fresh);
			},
		});
		friendsSettingsCard = buildConfigCard("advanced-friends", friendsSettings, {
			title: "本站互换资料与友链页设置",
			description: "配置展示给访客复制的本站友链信息、申请须知及随机排序开关。",
			docSlug: "friends",
			onSaved: async () => {
				const fresh = await request("/api/config/friends").catch(() => null);
				if (fresh && generation === state.generation)
					friendsListCard.updateOptions(fresh);
			},
		});
		const cards = [friendsListCard, friendsSettingsCard];
		if (friendsMdx) {
			const mdxDetails = element(
				"details",
				"card post-properties",
				element(
					"summary",
					"",
					"高级：编辑友链页底部自定义 MDX 模板（friends.mdx）",
				),
				buildFixedFileCard({
					kind: "friends-spec",
					file: "friends.mdx",
					title: "友链页自定义 MDX",
					description:
						"默认已自动读取上方「本站互换资料与申请须知」，通常无需手动修改此模板。",
					rawLabel: "friends.mdx 源码",
					initialData: friendsMdx,
				}),
			);
			cards.push(mdxDetails);
		}
		mountTabbedView("pages", ...cards);
		return;
	}

	if (state.tab === "booknav") {
		const booknavOpts = await request("/api/config/advanced-booknav");
		if (generation !== state.generation) return;
		const toggle = createPageToggleControl(pagesState, "booknav", "书签导航页");
		mountTabbedView(
			"pages",
			buildConfigCard("advanced-booknav", booknavOpts, {
				title: "书签导航分类与链接",
				description:
					"管理书签分类分组与组内网址卡片，未填图标时可自动拉取目标站点 Favicon。",
				docSlug: "booknav",
				headerAction: toggle,
			}),
		);
		return;
	}

	if (state.tab === "spec") {
		const activeSpec = state.subTab === "guestbook" ? "guestbook" : "about";
		const specMeta =
			activeSpec === "guestbook"
				? {
						kind: "guestbook",
						file: "guestbook.md",
						title: "留言板页面内容",
						description:
							"编辑留言板顶部的欢迎语与留言须知（需同时启用评论系统）。",
					}
				: {
						kind: "about",
						file: "about.md",
						title: "关于页内容",
						description: "编辑博客「关于」页面的个人介绍与站点故事。",
					};
		const doc = await request(fileApi(specMeta.kind, specMeta.file));
		if (generation !== state.generation) return;

		renderBreadcrumb(
			activeSpec === "guestbook"
				? [
						{
							label: "留言板",
						},
					]
				: [{ label: "关于页" }],
		);

		const switcher = element(
			"div",
			"md-modes",
			...["about", "guestbook"].map((id) => {
				const btn = button(
					id === "about" ? "关于页 (about.md)" : "留言板 (guestbook.md)",
				);
				btn.setAttribute("aria-pressed", String(id === activeSpec));
				btn.addEventListener("click", () => {
					if (id === activeSpec) return;
					void navigate("pages", "spec", true, { subTab: id });
				});
				return btn;
			}),
		);
		switcher.setAttribute("role", "group");
		switcher.setAttribute("aria-label", "页面文件切换");
		const guestbookToggle =
			activeSpec === "guestbook"
				? createPageToggleControl(pagesState, "guestbook", "留言板页面")
				: null;
		const headerRight = element(
			"div",
			"actions",
			switcher,
			...(guestbookToggle ? [guestbookToggle] : []),
		);
		mountTabbedView(
			"pages",
			buildFixedFileCard({
				...specMeta,
				headerAction: headerRight,
				initialData: doc,
			}),
		);
		return;
	}

	if (state.tab === "sponsor") {
		const sponsorOpts = await request("/api/config/advanced-sponsor");
		if (generation !== state.generation) return;
		const toggle = createPageToggleControl(pagesState, "sponsor", "打赏页面");
		mountTabbedView(
			"pages",
			buildConfigCard("advanced-sponsor", sponsorOpts, {
				title: "打赏收款方式与赞助名单",
				description:
					"配置微信/支付宝收款码、爱发电/Ko-fi 链接、文章底部打赏按钮及打赏记录。",
				docSlug: "sponsor",
				headerAction: toggle,
			}),
		);
		return;
	}

	if (state.tab === "collections") {
		let collectionsOpts = await request("/api/config/advanced-collections");
		if (generation !== state.generation) return;

		const platforms = [
			[
				"bilibili",
				"哔哩哔哩追番",
				"配置 Bilibili 用户 UID 展示追番列表。",
				"siteConfig.bilibili.",
			],
			[
				"bangumi",
				"番组计划 (Bangumi)",
				"配置 Bangumi 用户 ID、数据拉取模式与分类排序。",
				"siteConfig.bangumi.",
			],
			[
				"vndb",
				"VNDB 视觉小说收藏",
				"配置 VNDB 用户 ID、封面本地缓存与 NSFW 过滤策略。",
				"siteConfig.vndb.",
			],
			[
				"mal",
				"MyAnimeList 收藏",
				"配置 MyAnimeList 用户名、Client ID 与条目详情链接。",
				"siteConfig.mal.",
			],
		];

		const platformCards = [];
		const refreshSiblingRevisions = async () => {
			const fresh = await request("/api/config/advanced-collections");
			collectionsOpts = fresh;
			for (const entry of platformCards) entry.card.updateOptions(fresh);
		};

		for (const [pageKey, title, desc, prefix] of platforms) {
			let cardWrapper;
			const isEnabled = Boolean(
				pagesState?.fields?.find((f) => f.key === pageKey)?.value,
			);
			const toggle = createPageToggleControl(
				pagesState,
				pageKey,
				title,
				async (enabled) => {
					if (cardWrapper) cardWrapper.dataset.disabled = String(!enabled);
					await refreshSiblingRevisions();
				},
			);
			const card = buildConfigCard("advanced-collections", collectionsOpts, {
				title,
				description: desc,
				headerAction: toggle,
				fieldFilter: (field) => field.key.startsWith(prefix),
				saveLabel: `保存${title.split(" ")[0]}设置`,
				onSaved: async (updated) => {
					collectionsOpts = updated;
					if (pagesState) {
						const freshPages = await request("/api/config/pages").catch(
							() => null,
						);
						if (freshPages) {
							pagesState.revision = freshPages.revision;
							pagesState.fields = freshPages.fields;
						}
					}
					for (const other of platformCards) {
						if (other.card !== card) other.card.updateOptions(updated);
					}
				},
			});
			cardWrapper = element("div", "platform-card", card);
			cardWrapper.dataset.disabled = String(!isEnabled);
			platformCards.push({ card, wrapper: cardWrapper });
		}

		mountTabbedView("pages", ...platformCards.map((item) => item.wrapper));
	}
}

/* --------------------------------------------------------------------------
   7. Media & Music Route (media: images | music)
   -------------------------------------------------------------------------- */
async function renderMediaRoute(generation) {
	if (state.tab === "music") {
		const [musicSettings, localPlaylist, initialAudioFiles] = await Promise.all(
			[
				request("/api/config/advanced-music"),
				request("/api/config/localmusic"),
				request("/api/files?kind=audio").catch(() => []),
			],
		);
		if (generation !== state.generation) return;

		let currentPlaylistData = localPlaylist;
		let audioFiles = initialAudioFiles;
		let playlistSlot;
		const audioFilesDetails = element("details", "card post-properties");
		const audioSummaryTitle = element("summary", "");
		const audioFilesBody = element("div", "card-body audio-file-list");
		audioFilesDetails.append(audioSummaryTitle, audioFilesBody);

		function renderAudioFilesManager() {
			const usedUrls = new Set(
				(currentPlaylistData.fields?.[0]?.value ?? [])
					.map((item) => item?.url)
					.filter(Boolean),
			);
			const unusedCount = audioFiles.filter(
				(f) => f.url && !usedUrls.has(f.url),
			).length;
			audioSummaryTitle.textContent = `服务器已上传音频文件（共 ${audioFiles.length} 个${unusedCount ? ` · ${unusedCount} 个未在歌单引用` : ""}）`;
			audioFilesDetails.hidden = audioFiles.length === 0;
			audioFilesBody.replaceChildren(
				...audioFiles.map((file) => {
					const inUse = Boolean(file.url && usedUrls.has(file.url));
					const copyBtn = button("复制路径", { icon: "copy" });
					copyBtn.addEventListener("click", () => {
						const pathText = file.url || `/assets/music/${file.name}`;
						void navigator.clipboard.writeText(pathText).then(
							() => announce("已复制音频路径。"),
							() => announce(pathText),
						);
					});
					const delBtn = button("删除文件", {
						style: "danger",
						icon: "trash",
					});
					delBtn.addEventListener("click", async () => {
						const warn = inUse
							? `音频「${file.name}」当前仍在本地歌单中使用，删除后会导致播放失效。确认永久删除？`
							: `确认从服务器永久删除未引用的音频文件「${file.name}」？`;
						if (
							!(await confirmDialog(warn, {
								title: "删除本地音频文件",
								confirmLabel: "永久删除",
								danger: true,
							}))
						)
							return;
						await withFeedback(async () => {
							await request(fileApi("audio", file.name), {
								method: "DELETE",
								json: {},
							});
							audioFiles = await request("/api/files?kind=audio").catch(
								() => [],
							);
							renderAudioFilesManager();
							markSaved("音频文件已删除。");
						}, delBtn);
					});
					return element(
						"div",
						"audio-file-row",
						element(
							"div",
							"audio-file-meta",
							element("strong", "", file.name),
							badge(
								inUse ? "歌单使用中" : "未引用",
								inUse ? "accent" : "warning",
							),
							...(file.size
								? [element("small", "help", formatBytes(file.size))]
								: []),
						),
						element("div", "actions", copyBtn, delBtn),
					);
				}),
			);
		}
		renderAudioFilesManager();

		const uploadBtn = button("上传本地音频", {
			icon: "plus",
			style: "primary",
		});
		uploadBtn.disabled = localPlaylist.fields[0]?.readOnly;
		uploadBtn.addEventListener("click", () => {
			if (hasUnsavedChanges()) {
				inlineFeedback(
					"请先点击底部保存或放弃当前未提交的歌单/播放器修改，再上传新音频。",
				);
				return;
			}
			chooseLocalFile(".mp3,.wav,.ogg,.m4a,.flac", (file) =>
				withFeedback(async () => {
					if (file.size > 40 * 1024 * 1024)
						throw new Error("单个音频文件不能超过 40 MB。");
					const updated = await request(fileApi("audio", file.name, "audio"), {
						method: "PUT",
						body: file,
						headers: { "Content-Type": "application/octet-stream" },
					});
					if (generation !== state.generation) return;
					currentPlaylistData = updated;
					playlistSlot.updateOptions(updated);
					const [freshSettings, freshAudioFiles] = await Promise.all([
						request("/api/config/advanced-music"),
						request("/api/files?kind=audio").catch(() => audioFiles),
					]);
					if (generation === state.generation) {
						settingsSlot.updateOptions(freshSettings);
						audioFiles = freshAudioFiles;
						renderAudioFilesManager();
					}
					markSaved("音频已上传并自动解析元数据加入本地歌单。");
				}, uploadBtn),
			);
		});

		const settingsSlot = buildConfigCard("advanced-music", musicSettings, {
			title: "音乐播放器与音源模式",
			description:
				"控制导航栏与侧边栏播放器开关、播放顺序，并在本地歌单与 Meting 在线音源间切换。",
			docSlug: "music",
			onSaved: async () => {
				const freshLocal = await request("/api/config/localmusic").catch(
					() => null,
				);
				if (freshLocal && generation === state.generation) {
					currentPlaylistData = freshLocal;
					playlistSlot.updateOptions(freshLocal);
					renderAudioFilesManager();
				}
			},
		});

		playlistSlot = buildConfigCard("localmusic", localPlaylist, {
			title: "本地歌单曲目管理",
			description:
				"上传 MP3 / WAV / OGG / M4A / FLAC 自动读取曲名、艺术家、内嵌封面与歌词（单文件上限 40 MB）。",
			headerAction: uploadBtn,
			saveLabel: "保存本地歌单",
			onSaved: async (updated) => {
				currentPlaylistData = updated;
				renderAudioFilesManager();
				const freshMusic = await request("/api/config/advanced-music").catch(
					() => null,
				);
				if (freshMusic && generation === state.generation)
					settingsSlot.updateOptions(freshMusic);
			},
		});

		mountTabbedView("media", settingsSlot, playlistSlot, audioFilesDetails);
		return;
	}

	const files = await request("/api/files?kind=media");
	if (generation !== state.generation) return;
	state.files = files;
	renderMediaLibrary();
}

function formatBytes(bytes) {
	if (!Number.isFinite(bytes) || bytes < 0) return "";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function renderMediaLibrary() {
	const accepted = ".avif,.gif,.jpeg,.jpg,.png,.webp";
	let searchQuery = "";
	const uploadStatus = element("p", "help media-upload-status");
	uploadStatus.setAttribute("role", "status");
	uploadStatus.hidden = true;

	let titleHeading;
	async function reloadMediaList() {
		const fresh = await request("/api/files?kind=media");
		if (state.page !== "media" || state.tab !== "images") return;
		state.files = fresh;
		if (titleHeading)
			titleHeading.textContent = `图片素材库（${state.files.length}）`;
		filterWrap.hidden = state.files.length <= 4;
		paintGrid();
	}

	async function uploadBatch(files, control) {
		const list = [...files].filter(
			(file) =>
				file.type.startsWith("image/") ||
				/\.(avif|gif|jpe?g|png|webp)$/i.test(file.name),
		);
		if (!list.length) return;
		await withFeedback(async () => {
			let uploaded = 0;
			uploadStatus.hidden = false;
			try {
				for (let i = 0; i < list.length; i++) {
					const file = list[i];
					if (file.size > 12 * 1024 * 1024) {
						throw new Error(`${file.name} 超过 12 MB。`);
					}
					uploadStatus.textContent =
						list.length > 1
							? `正在上传 (${i + 1}/${list.length})：${file.name}…`
							: `正在上传：${file.name}…`;
					await request(
						fileApi("media", file.name, "media", { replace: "false" }),
						{
							method: "PUT",
							body: file,
							headers: { "Content-Type": "application/octet-stream" },
						},
					);
					uploaded++;
				}
				if (state.page !== "media" || state.tab !== "images") return;
				markSaved(
					uploaded > 1 ? `已批量上传 ${uploaded} 张图片。` : "图片已上传。",
				);
				await reloadMediaList();
			} finally {
				uploadStatus.textContent = "";
				uploadStatus.hidden = true;
			}
		}, control);
	}

	async function replaceOne(file, name, control) {
		await withFeedback(async () => {
			if (file.size > 12 * 1024 * 1024) throw new Error("图片超过 12 MB。");
			await request(fileApi("media", name, "media", { replace: "true" }), {
				method: "PUT",
				body: file,
				headers: { "Content-Type": "application/octet-stream" },
			});
			if (state.page !== "media" || state.tab !== "images") return;
			markSaved("图片已替换。");
			await reloadMediaList();
		}, control);
	}

	const upload = button("上传图片（可多选）", {
		icon: "plus",
		style: "primary",
	});
	upload.addEventListener("click", () =>
		chooseLocalFile(accepted, (files) => uploadBatch(files, upload), true),
	);

	const search = element("input");
	search.type = "search";
	search.placeholder = "按图片文件名搜索…";
	search.setAttribute("aria-label", "搜索图片素材");
	const filterWrap = element(
		"div",
		"card-body field config-field-filter",
		search,
	);
	filterWrap.hidden = state.files.length <= 4;
	const gridContainer = element("div");

	function paintGrid() {
		const filtered = state.files.filter((file) =>
			file.name.toLowerCase().includes(searchQuery),
		);
		if (!filtered.length) {
			const emptyBtn = !state.files.length
				? button("立即上传图片", { icon: "plus", style: "primary" })
				: null;
			emptyBtn?.addEventListener("click", () => upload.click());
			gridContainer.replaceChildren(
				element(
					"div",
					"card-body empty",
					element(
						"p",
						"",
						state.files.length
							? "没有匹配的图片素材。"
							: "素材库还没有图片，支持点击上传或直接拖拽图片到此区域。",
					),
					...(emptyBtn
						? [element("div", "actions empty-actions", emptyBtn)]
						: []),
				),
			);
			return;
		}
		const grid = element("div", "card-body media-grid");
		for (const file of filtered) {
			const image = element("img", "media-thumb");
			image.src = fileApi("media", file.name, "media", { v: file.modified });
			image.alt = file.name;
			image.loading = "lazy";
			const copyUrl = button("复制地址", { icon: "copy" });
			copyUrl.addEventListener("click", () => {
				void navigator.clipboard.writeText(file.url).then(
					() => announce("已复制图片地址。"),
					() => announce(file.url),
				);
			});
			const copyMd = button("复制 MD");
			copyMd.addEventListener("click", () => {
				const md = `![${file.name.replace(/[[\]]/g, "")}](${file.url})`;
				void navigator.clipboard.writeText(md).then(
					() => announce("已复制 Markdown 图片语法。"),
					() => announce(md),
				);
			});
			const replace = button("替换");
			replace.addEventListener("click", () =>
				chooseLocalFile(accepted, (selection) =>
					replaceOne(selection, file.name, replace),
				),
			);
			const remove = button("删除", { style: "danger", icon: "trash" });
			remove.addEventListener("click", async () => {
				if (
					!(await confirmDialog(
						`确认删除图片「${file.name}」？\n引用了此地址的文章或配置图片可能会失效。`,
						{
							title: "删除图片素材",
							confirmLabel: "确认删除",
							danger: true,
						},
					))
				)
					return;
				void withFeedback(async () => {
					await request(fileApi("media", file.name), {
						method: "DELETE",
						json: {},
					});
					markSaved("图片已删除。");
					await reloadMediaList();
				}, remove);
			});
			const sizeLabel = formatBytes(file.size);
			grid.append(
				element(
					"article",
					"media-card",
					image,
					element(
						"div",
						"media-info",
						element("strong", "", file.name),
						...(sizeLabel ? [element("small", "help", sizeLabel)] : []),
						element("code", "", file.url),
						element("div", "actions", copyUrl, copyMd, replace, remove),
					),
				),
			);
		}
		gridContainer.replaceChildren(grid);
	}

	search.addEventListener("input", () => {
		searchQuery = search.value.trim().toLowerCase();
		paintGrid();
	});
	paintGrid();

	const headerEl = cardHeader(
		`图片素材库（${state.files.length}）`,
		"支持 PNG、JPEG、WebP、AVIF 和 GIF，单张上限 12 MB；支持多选或直接拖拽图片到此卡片上传。",
		upload,
	);
	titleHeading = headerEl.querySelector("h2");

	const section = element(
		"section",
		"card media-drop-zone",
		headerEl,
		uploadStatus,
		filterWrap,
		gridContainer,
	);
	section.addEventListener("dragover", (event) => {
		if (event.dataTransfer?.types?.includes("Files")) {
			event.preventDefault();
			section.classList.add("is-drop-target");
		}
	});
	section.addEventListener("dragleave", (event) => {
		if (!section.contains(event.relatedTarget)) {
			section.classList.remove("is-drop-target");
		}
	});
	section.addEventListener("drop", (event) => {
		section.classList.remove("is-drop-target");
		const dropped = event.dataTransfer?.files;
		if (!dropped?.length) return;
		event.preventDefault();
		void uploadBatch(dropped, upload);
	});
	mountTabbedView("media", section);
}

/* --------------------------------------------------------------------------
   8. Appearance & System Settings Route (settings: 6 Focused Tabs)
   -------------------------------------------------------------------------- */
async function renderSettingsRoute(generation) {
	if (state.tab === "site") {
		const [siteInfo, profile, pagesOpts] = await Promise.all([
			request("/api/config/advanced-site-info"),
			request("/api/config/advanced-profile"),
			request("/api/config/pages"),
		]);
		if (generation !== state.generation) return;

		let siteCard;
		let pagesCard;
		siteCard = buildConfigCard("advanced-site-info", siteInfo, {
			title: "站点基础资料与标签图标",
			description:
				"配置站名、副标题、站点域名、SEO 关键词、语言、时区及浏览器 Favicon。",
			docSlug: "site",
			onSaved: async () => {
				const freshPages = await request("/api/config/pages").catch(() => null);
				if (freshPages && generation === state.generation)
					pagesCard.updateOptions(freshPages);
			},
		});
		const profileCard = buildConfigCard("advanced-profile", profile, {
			title: "博主资料与社交链接",
			description:
				"配置侧边栏与关于页使用的作者头像、昵称、签名和社交主页图标。",
			docSlug: "profile",
		});
		pagesCard = buildConfigCard("pages", pagesOpts, {
			title: "全站功能页面开关总览",
			description:
				"统一控制各功能专页的访问权限与导航菜单显隐（与各专栏页顶部的快捷开关实时同步）。",
			docSlug: "site",
			onSaved: async () => {
				const freshSite = await request("/api/config/advanced-site-info").catch(
					() => null,
				);
				if (freshSite && generation === state.generation)
					siteCard.updateOptions(freshSite);
			},
		});
		mountTabbedView("settings", siteCard, profileCard, pagesCard);
		return;
	}

	if (state.tab === "theme") {
		const [themeOpts, fontOpts] = await Promise.all([
			request("/api/config/advanced-theme"),
			request("/api/config/advanced-font"),
		]);
		if (generation !== state.generation) return;
		mountTabbedView(
			"settings",
			buildConfigCard("advanced-theme", themeOpts, {
				title: "主题配色与卡片风格",
				description:
					"配置全局主题色（前后台共享）、默认明暗模式、页面最大宽度与卡片边框/跟随主题色效果。",
				docSlug: "site",
			}),
			buildConfigCard("advanced-font", fontOpts, {
				title: "站点字体与字库",
				description:
					"配置全局字体、横幅主副标题字体、代码块等宽字体与构建期字体子集化。",
				docSlug: "font",
			}),
		);
		return;
	}

	if (state.tab === "wallpaper") {
		const wallpaperOpts = await request("/api/config/advanced-wallpaper");
		if (generation !== state.generation) return;
		mountTabbedView(
			"settings",
			buildConfigCard("advanced-wallpaper", wallpaperOpts, {
				title: "首页横幅、壁纸与波浪动效",
				description:
					"选择壁纸模式后下方会自动仅展示该模式生效的配置项，支持桌面/移动端壁纸、视频与打字机标语。",
				docSlug: "wallpaper",
			}),
		);
		return;
	}

	if (state.tab === "navigation") {
		const [navbarStyle, navbarMenu, footerDoc] = await Promise.all([
			request("/api/config/advanced-navbar-style"),
			request("/api/config/advanced-navbar"),
			request(fileApi("footer", "FooterConfig.html")),
		]);
		if (generation !== state.generation) return;
		mountTabbedView(
			"settings",
			buildConfigCard("advanced-navbar-style", navbarStyle, {
				title: "导航栏标识与吸顶外观",
				description:
					"配置顶部导航栏标题、亮/暗色 Logo、菜单对齐与吸顶隐藏行为。",
				docSlug: "site",
			}),
			buildConfigCard("advanced-navbar", navbarMenu, {
				title: "导航菜单链接与站内搜索",
				description: "自定义预置菜单名称与图标、外链分组子菜单及站内搜索方式。",
				docSlug: "navbar",
			}),
			buildFixedFileCard({
				kind: "footer",
				file: "FooterConfig.html",
				title: "自定义页脚 (FooterConfig.html)",
				description: "在页面底部追加备案号、徽章或自定义 HTML 内容。",
				rawLabel: "页脚 HTML 源码",
				initialData: footerDoc,
			}),
		);
		return;
	}

	if (state.tab === "sidebar") {
		const [announcementOpts, sidebarOpts] = await Promise.all([
			request("/api/config/advanced-announcement"),
			request("/api/config/advanced-sidebar"),
		]);
		if (generation !== state.generation) return;
		mountTabbedView(
			"settings",
			buildConfigCard("advanced-announcement", announcementOpts, {
				title: "站点公告栏",
				description: "设置侧边栏公告标题、正文内容、可关闭状态与详情跳转按钮。",
				docSlug: "announcement",
			}),
			buildConfigCard("advanced-sidebar", sidebarOpts, {
				title: "侧边栏布局与小组件编排",
				description:
					"配置单/双侧栏模式，以及左侧、右侧和移动端底部小组件的排序、吸顶与专属参数。",
				docSlug: "sidebar",
			}),
		);
		return;
	}

	if (state.tab === "integrations") {
		const [comments, analytics, display, effects, character, images] =
			await Promise.all([
				request("/api/config/advanced-comments"),
				request("/api/config/advanced-analytics"),
				request("/api/config/advanced-display"),
				request("/api/config/advanced-effects"),
				request("/api/config/advanced-character"),
				request("/api/config/advanced-images"),
			]);
		if (generation !== state.generation) return;
		mountTabbedView(
			"settings",
			buildConfigCard("advanced-comments", comments, {
				title: "评论系统",
				description:
					"选择评论服务商后将自动展开对应后端的连接配置（关闭时自动收起）。",
				docSlug: "comment",
			}),
			buildConfigCard("advanced-analytics", analytics, {
				title: "访问统计与分析",
				description:
					"集成 Google Analytics、Microsoft Clarity、Umami 或 51LA 统计。",
				docSlug: "site",
			}),
			buildConfigCard("advanced-display", display, {
				title: "前台访客视图调节面板",
				description:
					"控制是否允许访客在前台自行切换主题色、壁纸模式、列表布局与动效。",
				docSlug: "display-settings",
			}),
			element(
				"div",
				"overview-columns",
				buildConfigCard("advanced-effects", effects, {
					title: "樱花飘落特效",
					description: "开启后可调节花瓣数量、尺寸、透明度与飘落速度。",
					docSlug: "effects",
				}),
				buildConfigCard("advanced-images", images, {
					title: "构建期图片优化与防盗链",
					description:
						"设置 Astro 本地图片压缩格式（WebP/AVIF）、质量与 no-referrer 域名。",
					docSlug: "site",
				}),
			),
			buildConfigCard("advanced-character", character, {
				title: "看板娘模型 (Spine / Live2D)",
				description:
					"启用 Spine 或 Live2D 看板娘后将展开对应的模型路径、位置与互动台词配置。",
				docSlug: "pio",
			}),
		);
	}
}

/* --------------------------------------------------------------------------
   Shared Document Split Workspace (Posts, Dynamic & Projects)
   -------------------------------------------------------------------------- */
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
	if (kind === "dynamic") {
		return {
			name: `${published.replace(" ", "-").replaceAll(":", "")}.md`,
			content: `---\npublished: ${published}\n---\n\n`,
			create: true,
			dynamic: {
				published: `${published.replace(" ", "T")}.000Z`,
				pinned: false,
				location: "",
				weather: "",
			},
		};
	}
	if (kind === "projects") {
		return {
			name: "",
			content: "",
			create: true,
			project: { title: "", published: published.slice(0, 10), draft: true },
		};
	}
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

function toDynamicDatetimeInputValue(isoString) {
	const date = isoString ? new Date(isoString) : new Date();
	if (!Number.isFinite(date.getTime())) return "";
	return date.toISOString().slice(0, 16);
}

function fromDynamicDatetimeInputValue(rawValue) {
	const text = String(rawValue ?? "").trim();
	if (!text) return "";
	if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)) {
		return `${text}:00.000Z`;
	}
	if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(text)) {
		return `${text}.000Z`;
	}
	const parsed = new Date(text);
	return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : "";
}

function dynamicForm(data, create) {
	const base = element(
		"fieldset",
		"record dynamic-properties",
		element("legend", "", "说说属性"),
	);
	const grid = element("div", "fields");

	const timeInput = element("input");
	timeInput.type = "datetime-local";
	timeInput.id = "dynamic-published";
	timeInput.required = true;
	timeInput.value = toDynamicDatetimeInputValue(data.published);
	timeInput.addEventListener("input", changed);
	const timeLabel = element("label", "", "发布时间");
	timeLabel.htmlFor = timeInput.id;

	const weatherInput = element("input");
	weatherInput.id = "dynamic-weather";
	weatherInput.value = data.weather ?? "";
	weatherInput.addEventListener("input", changed);
	const weatherControl = createWeatherControl(weatherInput);
	const weatherLabel = element("label", "", "发布天气");
	weatherLabel.htmlFor = weatherControl.triggerId;

	const locInput = element("input");
	locInput.type = "text";
	locInput.id = "dynamic-location";
	locInput.maxLength = 160;
	locInput.placeholder = "可手动输入，或点击右侧定位 / 选择";
	locInput.value = data.location ?? "";
	locInput.addEventListener("input", changed);
	const locLabel = element("label", "", "发布地点");
	locLabel.htmlFor = locInput.id;
	const locControl = createLocationControl(locInput, {
		request,
		notify: announce,
		onWeatherDetected: (w) => weatherControl.setValue(w),
	});

	const pinInput = element("input");
	pinInput.type = "checkbox";
	pinInput.id = "dynamic-pinned";
	pinInput.checked = Boolean(data.pinned);
	pinInput.addEventListener("change", changed);
	const pinLabel = element("label", "toggle", "置顶这条说说", pinInput);
	pinLabel.htmlFor = pinInput.id;

	grid.append(
		element("div", "field", timeLabel, timeInput),
		element("div", "field", pinLabel),
		element("div", "field", locLabel, locControl.node),
		element("div", "field", weatherLabel, weatherControl.node),
	);
	base.append(grid);

	const snapshot = () => ({
		published: fromDynamicDatetimeInputValue(timeInput.value),
		location: locInput.value.trim(),
		weather: weatherInput.value.trim(),
		pinned: pinInput.checked,
	});
	const initial = snapshot();

	return {
		node: base,
		read() {
			const current = snapshot();
			if (create) return current;
			return Object.fromEntries(
				Object.entries(current).filter(
					([key, val]) => JSON.stringify(val) !== JSON.stringify(initial[key]),
				),
			);
		},
	};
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
		else {
			input.value =
				key === "tags" ? (data.tags ?? []).join("\n") : (data[key] ?? "");
		}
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

	const coverInput = element("input");
	coverInput.type = "text";
	coverInput.id = "project-image";
	coverInput.value = data.image ?? "";
	coverInput.placeholder = "可从媒体库选图、填图片网址或项目相对路径";
	coverInput.addEventListener("input", changed);
	inputs.image = coverInput;
	const coverCaption = element("label", "", "封面图片");
	coverCaption.htmlFor = coverInput.id;
	grid.append(
		element(
			"div",
			"field wide",
			coverCaption,
			createImageFieldControl(coverInput, { request, notify: announce }).node,
		),
	);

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
		const linkValues = {};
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
				title.textContent = linkValues.label.value || "新链接";
				changed();
			});
			const caption = element("label", "", label);
			caption.htmlFor = input.id;
			linkValues[key] = input;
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
		links.set(row, linkValues);
		list.append(row);
		return linkValues.label;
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

function scrollToDocumentEditor() {
	const target =
		view.querySelector(".document-editor") ??
		view.querySelector(".document-split");
	if (!target) return;
	const offset = matchMedia("(max-width: 690px)").matches ? 12 : 88;
	const top = target.getBoundingClientRect().top + window.scrollY - offset;
	window.scrollTo({
		top: Math.max(0, top),
		behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
			? "auto"
			: "smooth",
	});
}

async function closeDocument() {
	if (!(await confirmLeave())) return;
	state.generation++;
	onDocumentDirty = undefined;
	state.document = null;
	state.dirty = false;
	renderDocuments();
	syncRouteHash();
	const heading = view.querySelector(".document-list h2");
	if (heading) {
		heading.tabIndex = -1;
		heading.focus();
	}
}

let cachedPagesForDocs = null;

function renderDocuments(restored, pagesState = cachedPagesForDocs) {
	cachedPagesForDocs = pagesState;
	documentCheckpoint = undefined;
	onDocumentDirty = undefined;
	const kind = state.page;
	const current = state.document;
	const isProject = kind === "projects";
	const isPost = kind === "posts";
	const isDynamic = kind === "dynamic";
	const singular = isPost ? "文章" : isProject ? "项目" : "说说";

	renderBreadcrumb(
		current
			? [
					{
						label: current.create
							? `新建${singular}`
							: current.project?.title || current.name,
					},
				]
			: [],
	);

	const search = element("input");
	search.type = "search";
	search.placeholder = isPost
		? "搜索标题、文件名、分类或标签…"
		: isProject
			? "按项目名称或文件名搜索…"
			: "搜索说说内容或文件名…";
	search.setAttribute("aria-label", `搜索${singular}`);

	let filterControls = null;
	let refreshFilterCounts = () => {};
	if (isPost) {
		const pills = element("div", "filter-pills");
		const categories = [
			...new Set(state.files.map((f) => f.category).filter(Boolean)),
		].sort((a, b) => a.localeCompare(b, "zh-CN"));

		const filterDefs = [
			["all", () => `全部 (${state.files.length})`],
			["draft", () => `草稿 (${state.files.filter((f) => f.draft).length})`],
			["pinned", () => `置顶 (${state.files.filter((f) => f.pinned).length})`],
		];

		for (const [id, getLabel] of filterDefs) {
			const pill = button(getLabel());
			pill.setAttribute("aria-pressed", String(state.postFilter === id));
			pill.addEventListener("click", () => {
				state.postFilter = id;
				for (const [idx, child] of [...pills.children].entries()) {
					child.setAttribute("aria-pressed", String(filterDefs[idx][0] === id));
				}
				renderList();
			});
			pills.append(pill);
		}
		refreshFilterCounts = () => {
			for (const [idx, child] of [...pills.children].entries()) {
				child.textContent = filterDefs[idx][1]();
			}
		};

		const controls = [pills];
		if (categories.length) {
			const catSelect = element("select");
			catSelect.setAttribute("aria-label", "按分类筛选文章");
			const allOpt = element("option", "", "全部分类");
			allOpt.value = "";
			catSelect.append(
				allOpt,
				...categories.map((cat) => {
					const opt = element("option", "", `分类：${cat}`);
					opt.value = cat;
					return opt;
				}),
			);
			catSelect.value = state.postCategory;
			catSelect.addEventListener("change", () => {
				state.postCategory = catSelect.value;
				renderList();
			});
			controls.push(catSelect);
		}
		filterControls = element("div", "document-toolbar-filters", ...controls);
	}

	async function quickTogglePostFlag(file, flagKey, control) {
		await withFeedback(async () => {
			const doc = await request(fileApi("posts", file.name));
			const nextVal = !file[flagKey];
			await request(fileApi("posts", file.name), {
				method: "PUT",
				json: {
					content: doc.content,
					revision: doc.revision,
					create: false,
					postProperties: { [flagKey]: nextVal },
				},
			});
			file[flagKey] = nextVal;
			refreshFilterCounts();
			renderList();
			const titleText = file.title || file.name;
			if (flagKey === "pinned") {
				markSaved(
					nextVal ? `已置顶「${titleText}」。` : `已取消置顶「${titleText}」。`,
					{ clearDocDirty: false },
				);
			} else {
				markSaved(
					nextVal
						? `已将「${titleText}」设为草稿。`
						: `已将「${titleText}」设为公开文章。`,
					{ clearDocDirty: false },
				);
			}
		}, control);
	}

	const list = element("div", "file-list");
	function renderList() {
		const query = search.value.trim().toLowerCase();
		const visible = state.files.filter((file) => {
			if (isPost) {
				if (state.postFilter === "draft" && !file.draft) return false;
				if (state.postFilter === "pinned" && !file.pinned) return false;
				if (state.postCategory && file.category !== state.postCategory)
					return false;
			}
			if (!query) return true;
			return [
				file.name,
				file.title,
				file.excerpt,
				file.category,
				file.location,
				...(file.tags ?? []),
			].some((value) => value?.toLowerCase().includes(query));
		});
		const items = visible.map((file) => {
			const primaryTitle = isDynamic
				? file.excerpt || file.name
				: file.title || file.name;
			const secondaryText = isDynamic
				? file.published
					? dynamicDateFormat.format(new Date(file.published))
					: dateFormat.format(new Date(file.modified))
				: file.published
					? `${file.published} · ${file.name}`
					: file.title
						? file.name
						: dateFormat.format(new Date(file.modified));
			const metaRow = element("small", "file-submeta", secondaryText);
			if (file.pinned) metaRow.append(badge("置顶", "accent"));
			if (file.draft) metaRow.append(badge("草稿", "warning"));
			if (isPost && file.category)
				metaRow.append(badge(file.category, "subtle"));
			if (isPost && Array.isArray(file.tags)) {
				for (const tag of file.tags.slice(0, 2)) {
					metaRow.append(badge(`#${tag}`, "subtle"));
				}
			}
			if ((isPost || isDynamic) && file.location)
				metaRow.append(badge(file.location, "subtle"));
			if ((isPost || isDynamic) && file.weather) {
				const resolvedW = resolveWeather(file.weather);
				if (resolvedW) metaRow.append(badge(resolvedW.label, "subtle"));
			}
			if (isProject && file.status) {
				const statusLabel = Object.hasOwn(projectStatuses, file.status)
					? projectStatuses[file.status]
					: file.status;
				if (statusLabel) metaRow.append(badge(statusLabel, "subtle"));
			}

			const coverSrc =
				(isPost || isProject) && file.image && file.image !== "api"
					? previewSrc(file.image)
					: "";
			const thumbWrap = element("span", "file-cover-thumb");
			if (coverSrc) {
				const img = element("img");
				img.src = coverSrc;
				img.alt = "";
				img.loading = "lazy";
				img.addEventListener("load", () =>
					thumbWrap.classList.add("has-image"),
				);
				img.addEventListener("error", () => img.remove());
				thumbWrap.append(img);
			}

			const name = element(
				"span",
				"",
				element("strong", "file-title", primaryTitle),
				metaRow,
			);
			const mainContent = coverSrc
				? element("span", "file-main", thumbWrap, name)
				: name;
			const item = element("button", "file", mainContent, icon("chevron"));
			item.type = "button";
			item.setAttribute("aria-pressed", String(file.name === current?.name));
			item.addEventListener("click", async () => {
				if (file.name === current?.name || !(await confirmLeave())) return;
				const generation = ++state.generation;
				void withFeedback(async () => {
					const data = await request(fileApi(kind, file.name));
					if (generation !== state.generation) return;
					state.dirty = false;
					state.document = data;
					renderDocuments();
					syncRouteHash();
					scrollToDocumentEditor();
					const target = matchMedia("(max-width: 690px)").matches
						? byId("document-back")
						: view.querySelector(".document-editor h2");
					if (target) {
						if (target.tagName === "H2") target.tabIndex = -1;
						target.focus({ preventScroll: true });
					}
				}, item);
			});

			if (isPost && !current && !file.name.toLowerCase().endsWith(".mdx")) {
				const pinBtn = button("", {
					icon: "pin",
					style: "file-quick-btn",
					title: file.pinned ? "取消置顶" : "设为置顶",
					ariaLabel: `${file.pinned ? "取消置顶" : "置顶"} ${primaryTitle}`,
				});
				pinBtn.setAttribute("aria-pressed", String(Boolean(file.pinned)));
				pinBtn.addEventListener("click", () => {
					void quickTogglePostFlag(file, "pinned", pinBtn);
				});
				const draftBtn = button("", {
					icon: "eye",
					style: "file-quick-btn",
					title: file.draft
						? "当前为草稿，点击转为公开"
						: "当前公开，点击转为草稿",
					ariaLabel: `${file.draft ? "公开文章" : "转为草稿"} ${primaryTitle}`,
				});
				draftBtn.setAttribute("aria-pressed", String(!file.draft));
				draftBtn.addEventListener("click", () => {
					void quickTogglePostFlag(file, "draft", draftBtn);
				});
				return element(
					"div",
					"file-row",
					item,
					element("div", "file-quick-actions", pinBtn, draftBtn),
				);
			}
			return item;
		});
		list.replaceChildren(
			...(items.length
				? items
				: [
						element(
							"p",
							"empty",
							query || state.postFilter !== "all" || state.postCategory
								? "没有符合筛选条件的内容。"
								: "这里还没有内容。",
						),
					]),
		);
	}
	search.addEventListener("input", renderList);
	renderList();

	const pageToggle =
		(isDynamic || isProject) && pagesState
			? createPageToggleControl(
					pagesState,
					kind,
					isProject ? "项目页面" : "说说页面",
				)
			: null;

	const toolbar = element(
		"div",
		"document-toolbar",
		...(filterControls ? [filterControls] : []),
		element("div", "document-toolbar-search", search),
	);

	const index = element(
		"section",
		"card document-list",
		cardHeader(`${singular}列表`, `共 ${state.files.length} 项`),
		toolbar,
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
			newDraft.addEventListener("click", async () => {
				if (!(await confirmLeave())) return;
				state.generation++;
				state.document = createText(kind);
				state.dirty = true;
				renderDocuments(draft);
				syncRouteHash();
				byId("document-back")?.focus();
			});
		})
		.catch(() => {});

	const importMd = button("导入 MD");
	create.addEventListener("click", async () => {
		if (!(await confirmLeave())) return;
		if (
			hasNewDraft &&
			!(await confirmDialog(
				"新建内容将替换此栏目尚未提交的本地新建草稿，确定继续？",
				{
					title: "覆盖本地草稿",
					confirmLabel: "继续新建",
					danger: true,
				},
			))
		)
			return;
		state.generation++;
		state.dirty = false;
		state.document = createText(kind);
		renderDocuments();
		syncRouteHash();
		scrollToDocumentEditor();
		(isDynamic
			? byId("document-source")
			: isPost
				? (byId("post-title") ?? byId("document-name"))
				: isProject
					? (byId("project-title") ?? byId("document-name"))
					: byId("document-name")
		)?.focus({ preventScroll: true });
	});
	importMd.addEventListener("click", async () => {
		if (!(await confirmLeave())) return;
		if (
			hasNewDraft &&
			!(await confirmDialog(
				"导入内容将替换此栏目尚未提交的本地新建草稿，确定继续？",
				{
					title: "覆盖本地草稿",
					confirmLabel: "继续导入",
					danger: true,
				},
			))
		)
			return;
		chooseLocalFile(".md,text/markdown", (file) =>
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
				syncRouteHash();
				checkpointDraft();
			}, importMd),
		);
	});

	const actions = element(
		"div",
		"actions",
		...(pageToggle && !current ? [pageToggle] : []),
		importMd,
		create,
	);
	if (!current) {
		actions.prepend(newDraft);
		index.firstElementChild.append(actions);
	}
	const back = button(`返回${singular}列表`);
	back.id = "document-back";
	back.classList.add("document-back");
	back.addEventListener("click", () => void closeDocument());
	if (current) actions.prepend(back);

	const docDirtyBadge = badge("未保存", "warning");
	docDirtyBadge.classList.add("card-dirty-badge");
	docDirtyBadge.hidden = !state.dirty;
	if (current && !current.readOnly) {
		onDocumentDirty = () => {
			docDirtyBadge.hidden = false;
		};
	}

	const editorHead = cardHeader(
		current
			? current.create
				? `新建${singular}`
				: `编辑${singular}`
			: `${singular}编辑器`,
		"",
		current ? actions : pageToggle,
	);
	if (current && !current.readOnly) {
		editorHead.querySelector("h2")?.append(docDirtyBadge);
	}

	const editor = element("section", "card document-editor", editorHead);

	if (!current) {
		editor.append(
			element(
				"p",
				"card-body empty",
				`从左侧选择一项开始编辑，或点击「新建${singular}」。`,
			),
		);
	} else {
		const form = element("form");
		const name = element("input");
		name.id = "document-name";
		name.value = restored?.filename ?? current.name;
		name.required = !current.create && !isDynamic;
		name.readOnly = !current.create;
		name.placeholder = isProject
			? "留空将按项目名称自动生成（如 my-project.md）"
			: isPost
				? "留空将按文章标题自动生成，也可填 guide/index.md"
				: "2026-12-10-180000.md";
		const nameLabel = element("label", "", "文件名");
		nameLabel.htmlFor = name.id;
		const nameField = element("div", "field", nameLabel, name);
		if (isDynamic) nameField.hidden = true;

		const projectData = restored ? restored.project : current.project;
		const project = projectData && projectForm(projectData, current.create);
		const dynamicData = restored ? restored.dynamic : current.dynamic;
		const dynamic =
			isDynamic && dynamicData && dynamicForm(dynamicData, current.create);
		const usePostProperties = isPost && !current.readOnly;

		const source = markdownEditor({
			id: "document-source",
			value: restored?.content ?? current.content,
			readOnly: Boolean(current.readOnly),
			request,
			changed,
			showProperties: !project && !dynamic && !usePostProperties,
			motionPhotos: isPost || isDynamic,
		});
		const properties =
			usePostProperties &&
			postPropertiesEditor(source, {
				request,
				changed,
				notify: announce,
				restored: restored?.postProperties,
				defaultOpen: Boolean(current.create),
			});
		const fields = element(
			"div",
			"card-body editor-fields",
			nameField,
			...(project ? [project.node] : []),
			...(dynamic ? [dynamic.node] : []),
			...(properties ? [properties.node] : []),
			source.editor,
		);
		name.addEventListener("input", () => {
			if (isProject && current.create) {
				project?.suggestTitle(
					name.value.trim().replace(/\.md$/i, "").split("/").at(-1),
				);
			}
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
			...(dynamic && { dynamic: dynamic.read() }),
			...(properties && { postProperties: properties.edits }),
		});

		if (!current.readOnly) {
			documentCheckpoint = () => {
				const draft = { filename: name.value, ...formData() };
				void storeDraft(kind, draftKey, draft).then(
					() => {
						draftStatus.textContent = "本地草稿已自动暂存。";
					},
					() => {
						draftStatus.textContent = "无法暂存到本机，请及时保存到服务器。";
					},
				);
			};
			if (!restored) {
				void readDraft(kind, draftKey)
					.then((draft) => {
						if (!draft || !form.isConnected || state.dirty) return;
						const conflict = draft.revision !== current.revision;
						const restore = button(conflict ? "载入旧草稿…" : "恢复本地草稿");
						const discard = button("丢弃本地草稿");
						const panel = element(
							"div",
							"card-body draft-recovery",
							help(
								conflict
									? "服务器文件已有新版本，本机仍保留了此前未提交的草稿。"
									: "检测到此设备上有未提交的本地草稿。",
							),
							element("div", "actions", restore, discard),
						);
						restore.addEventListener("click", async () => {
							if (
								state.dirty &&
								!(await confirmDialog(
									"将本地草稿载入编辑器并替换当前正在输入的内容？",
									{
										title: "载入本地草稿",
										confirmLabel: "载入草稿",
										danger: true,
									},
								))
							)
								return;
							if (
								conflict &&
								!(await confirmDialog(
									"服务器已有新版本。载入旧草稿后请仔细核对内容，再次保存将覆盖服务器版本。确定继续？",
									{
										title: "版本冲突提示",
										confirmLabel: "仍然载入",
										danger: true,
									},
								))
							)
								return;
							state.dirty = true;
							renderDocuments(draft);
							checkpointDraft();
							byId("document-back")?.focus();
						});
						discard.addEventListener("click", async () => {
							if (
								!(await confirmDialog("删除此设备上暂存的本地草稿？", {
									title: "丢弃本地草稿",
									confirmLabel: "删除草稿",
									danger: true,
								}))
							)
								return;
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
			const remove = button("删除", { style: "danger", icon: "trash" });
			remove.addEventListener("click", async () => {
				if (
					!(await confirmDialog(
						`确认永久删除${singular}「${current.name}」？此操作不可撤销。`,
						{
							title: `删除${singular}`,
							confirmLabel: "永久删除",
							danger: true,
						},
					))
				)
					return;
				void withFeedback(async () => {
					const generation = state.generation;
					await request(fileApi(kind, current.name), {
						method: "DELETE",
						json: { revision: current.revision },
					});
					await removeDraft(kind, draftKey).catch(console.error);
					if (generation !== state.generation) return;
					markSaved(`${singular}已删除。`);
					await navigate(kind, routes[kind].defaultTab ?? "", false, {
						skipConfirm: true,
					});
				}, remove);
			});
			footer.append(remove);
		}

		if (!current.readOnly) {
			const docError = element("p", "feedback card-feedback");
			docError.setAttribute("role", "alert");
			docError.hidden = true;
			const save = button(`保存${singular}`, {
				type: "submit",
				style: "primary",
				icon: "save",
			});
			footer.append(save);
			form.addEventListener("submit", (event) => {
				event.preventDefault();
				docError.hidden = true;
				void (async () => {
					const generation = state.generation;
					let filename = name.value.trim();
					if (current.create && !filename) {
						const rawTitle = (
							byId("post-title")?.value ||
							byId("project-title")?.value ||
							""
						).trim();
						const slug = rawTitle
							.replace(/[<>:"/\\|?*\p{Cc}]+/gu, "")
							.replace(/\s+/g, "-")
							.replace(/^-+|-+$/g, "")
							.slice(0, 60);
						const stamp = new Date()
							.toISOString()
							.replace(/[-:T]/g, "")
							.slice(0, 14);
						filename = `${slug && slug !== "未命名文章" ? slug : `${kind}-${stamp}`}.md`;
						name.value = filename;
					}
					if (current.create && !/\.md$/i.test(filename)) filename += ".md";
					checkpointDraft();
					save.disabled = true;
					form.inert = true;
					let saved;
					try {
						saved = await request(fileApi(kind, filename), {
							method: "PUT",
							json: formData(),
						});
					} catch (error) {
						docError.textContent = error.message;
						docError.hidden = false;
						docError.scrollIntoView({ behavior: "smooth", block: "nearest" });
						announce(`保存失败：${error.message}`);
						return;
					} finally {
						form.inert = false;
						save.disabled = false;
					}
					if (generation !== state.generation) return;
					state.document = saved;
					const cleanup = removeDraft(kind, draftKey);
					markSaved(`${singular}已保存。`);
					const freshFiles = await request(`/api/files?kind=${kind}`).catch(
						() => null,
					);
					if (generation !== state.generation) {
						await cleanup.catch(console.error);
						return;
					}
					if (freshFiles) {
						state.files = freshFiles;
					} else if (current.create) {
						state.files = [
							{
								name: saved.name,
								title: saved.project?.title,
								modified: new Date().toISOString(),
							},
							...state.files,
						];
					}
					renderDocuments();
					syncRouteHash(true);
					view
						.querySelector(".document-editor button[type=submit]")
						?.focus({ preventScroll: true });
					await cleanup.catch(console.error);
				})();
			});
			form.append(fields, docError, footer);
		} else {
			form.append(fields, footer);
		}
		editor.append(form);
	}

	const split = element(
		"div",
		current ? "split document-split has-document" : "split document-split",
		index,
		editor,
	);
	mountTabbedView(kind, split);
}

/* --------------------------------------------------------------------------
   9. Static Site Publish Route (publish)
   -------------------------------------------------------------------------- */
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
	if (data.hasPendingChanges !== undefined) {
		setPendingPublish(Boolean(data.hasPendingChanges));
	} else if (data.phase === "success") {
		setPendingPublish(false);
	}

	const labels = {
		idle: "等待发布",
		building: "正在构建",
		success: "已发布",
		failure: "发布失败",
	};
	const status = element("span", "status", labels[data.phase]);
	status.dataset.phase = data.phase;
	status.setAttribute("role", "status");
	const publish = button("开始构建并发布", {
		style: "primary",
		icon: "publish",
	});
	publish.disabled = data.phase === "building";
	const current = data.publishedAt
		? `当前线上版本发布于 ${dateFormat.format(new Date(data.publishedAt))}`
		: "尚未在此后台发布过站点。";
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
			cardHeader(
				"静态站点构建与发布",
				"发布操作会完整构建所有已保存的文章、媒体与站点配置变更。",
				publish,
			),
			body,
		),
	);
	if (focusedLog) logs.focus({ preventScroll: true });
	logs.scrollTop = pinBottom ? logs.scrollHeight : oldPosition;

	publish.addEventListener("click", async () => {
		if (
			!(await confirmDialog(
				"立即构建并发布所有已保存的变更？\n构建将在后台运行，期间仍可正常浏览管理台。",
				{
					title: "构建并发布站点",
					confirmLabel: "开始构建发布",
				},
			))
		)
			return;
		void withFeedback(async () => {
			clearTimeout(publishTimer);
			publishQuery++;
			try {
				const running = await request("/api/publish", { method: "POST" });
				setPendingPublish(false);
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

/* --------------------------------------------------------------------------
   Bootstrapping & Global Event Listeners
   -------------------------------------------------------------------------- */
function enter() {
	showSession(true);
	void request("/api/config/advanced-site")
		.then((options) => {
			if (state.loaded) updateSite(options);
		})
		.catch(() => {});
	void request("/api/publish")
		.then((pub) => {
			if (state.loaded && pub?.hasPendingChanges !== undefined) {
				setPendingPublish(Boolean(pub.hasPendingChanges));
			}
		})
		.catch(() => {});
	const hashed = parseRouteHash();
	if (hashed) {
		void navigate(hashed.page, hashed.tab, false, {
			openFile: hashed.openFile,
			subTab: hashed.subTab,
			replaceHash: true,
		});
		return;
	}
	if (!android) {
		void navigate("overview", "", false, { replaceHash: true });
		return;
	}
	void navigate(
		localStorage.getItem(androidPublishPage) ? "publish" : "posts",
		"",
		false,
		{ replaceHash: true },
	);
}

window.addEventListener("hashchange", async () => {
	if (
		!state.loaded ||
		suppressHashEvent ||
		window.location.hash === lastSyncedHash
	)
		return;
	const revertHash = () => {
		suppressHashEvent = true;
		window.location.hash = lastSyncedHash || "#/";
		queueMicrotask(() => {
			suppressHashEvent = false;
		});
	};
	const target = parseRouteHash() ?? {
		page: "overview",
		tab: "",
		openFile: "",
		subTab: "",
	};
	const targetTab = target.tab || (routes[target.page]?.defaultTab ?? "");
	if (
		target.page === state.page &&
		targetTab === state.tab &&
		!target.openFile &&
		state.document &&
		["posts", "dynamic", "projects"].includes(state.page)
	) {
		if (!(await confirmLeave())) {
			revertHash();
			return;
		}
		state.generation++;
		onDocumentDirty = undefined;
		state.document = null;
		state.dirty = false;
		lastSyncedHash = window.location.hash;
		renderDocuments();
		return;
	}
	const ok = await navigate(target.page, targetTab, true, {
		openFile: target.openFile,
		subTab: target.subTab,
		fromHash: true,
	});
	if (!ok) revertHash();
});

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

byId("logout").addEventListener("click", async (event) => {
	const control = event.currentTarget;
	if (!(await confirmLeave())) return;
	void withFeedback(async () => {
		await request("/api/session", { method: "DELETE" });
		showSession(false);
	}, control);
});

byId("go-publish").addEventListener(
	"click",
	() => void navigate("publish", "", true),
);

byId("brand").addEventListener("click", (event) => {
	event.preventDefault();
	void navigate("overview", "", true);
});

for (const nav of document.querySelectorAll("[data-route]")) {
	nav.addEventListener("click", () => {
		const targetRoute = nav.dataset.route;
		const defaultTab = routes[targetRoute]?.defaultTab ?? "";
		if (
			state.page !== targetRoute ||
			state.tab !== defaultTab ||
			state.document
		) {
			void navigate(targetRoute, defaultTab, true);
		} else {
			closeMobileMore();
		}
	});
}

const moreTrigger = byId("nav-more");
const moreMenu = byId("mobile-more-menu");
moreTrigger?.addEventListener("click", () => {
	const nextOpen = moreMenu.hidden;
	moreMenu.hidden = !nextOpen;
	moreTrigger.setAttribute("aria-expanded", String(nextOpen));
});
document.addEventListener("click", (event) => {
	if (!moreMenu || moreMenu.hidden) return;
	if (
		!moreMenu.contains(event.target) &&
		!moreTrigger?.contains(event.target)
	) {
		closeMobileMore();
	}
});
document.addEventListener("keydown", (event) => {
	if (event.key === "Escape" && moreMenu && !moreMenu.hidden) {
		closeMobileMore();
		moreTrigger?.focus();
	}
});

function toggleTheme() {
	const next =
		document.documentElement.dataset.theme === "dark" ? "light" : "dark";
	localStorage.setItem("firefly-admin-theme", next);
	if (
		document.startViewTransition &&
		!matchMedia("(prefers-reduced-motion: reduce)").matches
	) {
		document.startViewTransition(() => setTheme(next));
	} else {
		setTheme(next);
	}
}
byId("theme").addEventListener("click", toggleTheme);
byId("login-theme")?.addEventListener("click", toggleTheme);

window.addEventListener("scroll", updateBackToTop, { passive: true });
backToTopBtn?.addEventListener("click", (event) => {
	const instant = matchMedia("(prefers-reduced-motion: reduce)").matches;
	window.scrollTo({ top: 0, behavior: instant ? "auto" : "smooth" });
	if (event.detail === 0) {
		byId("main")?.focus({ preventScroll: true });
	}
});

window.addEventListener("beforeunload", (event) => {
	if (hasUnsavedChanges()) {
		checkpointDraft();
		event.preventDefault();
	}
});

/* --------------------------------------------------------------------------
   Global Command & Settings Search Palette (Ctrl+K / Cmd+K)
   -------------------------------------------------------------------------- */
const commandCatalog = [
	{
		title: "写新文章",
		subtitle: "快捷动作 · 打开 Markdown 文章编辑器",
		keywords: "new post article 新建文章 写作 创作",
		icon: "plus",
		badge: "动作",
		run: () => navigate("posts", "list", true, { startNew: true }),
	},
	{
		title: "发一条说说",
		subtitle: "快捷动作 · 记录日常短文或实况照片",
		keywords: "new dynamic memo 说说 动态 短文",
		icon: "bubble",
		badge: "动作",
		run: () => navigate("dynamic", "list", true, { startNew: true }),
	},
	{
		title: "新建展示项目",
		subtitle: "快捷动作 · 添加新的项目卡片与介绍",
		keywords: "new project 新建项目 作品",
		icon: "layout",
		badge: "动作",
		run: () => navigate("projects", "", true, { startNew: true }),
	},
	{
		title: "发布站点（构建静态页面）",
		subtitle: "发布站点 · 查看构建日志并上线修改",
		keywords: "publish build deploy 构建 发布 部署 上线",
		icon: "publish",
		badge: "系统",
		run: () => navigate("publish", "", true),
	},
	{
		title: "切换浅色 / 深色主题",
		subtitle: "外观 · 切换管理后台亮暗配色",
		keywords: "dark light theme 暗黑 深色 浅色 配色",
		icon: "palette",
		badge: "动作",
		run: () => toggleTheme(),
	},
	{
		title: "工作台概览",
		subtitle: "工作台 · 内容统计、最近文章与常用开关",
		keywords: "overview dashboard home 概览 首页 统计",
		icon: "overview",
		badge: "导航",
		run: () => navigate("overview", "", true),
	},
	{
		title: "文章管理列表",
		subtitle: "文章 · 检索、置顶、草稿筛选与编辑",
		keywords: "posts articles list 文章列表 草稿 置顶",
		icon: "article",
		badge: "内容",
		run: () => navigate("posts", "list", true),
	},
	{
		title: "分类 · 标签 · 系列管理",
		subtitle: "文章 · 批量新建、重命名、合并与系列篇序",
		keywords: "taxonomy category tags series 分类 标签 系列 篇序",
		icon: "book",
		badge: "内容",
		run: () => navigate("posts", "taxonomy", true),
	},
	{
		title: "文章阅读、代码块与图表设置",
		subtitle: "文章 · 卡片布局、RSS、随机封面、版权协议、代码高亮、Mermaid",
		keywords:
			"reading rss feed cover license expressive code block mermaid plantuml 阅读 排版 封面 版权 代码折叠 高亮",
		icon: "settings",
		badge: "设置",
		run: (q) => navigate("posts", "reading", true, { highlightQuery: q }),
	},
	{
		title: "说说管理与 Memos 同步设置",
		subtitle: "说说 · 管理本地说说或配置外部 Memos 数据源",
		keywords: "dynamic memos 说说设置 同步",
		icon: "bubble",
		badge: "设置",
		run: () => navigate("dynamic", "settings", true),
	},
	{
		title: "相册与照片管理",
		subtitle: "相册 · 批量上传照片、实况照片、封面与密码保护",
		keywords: "gallery album photos live 照片 相册 瀑布流 加密",
		icon: "book",
		badge: "内容",
		run: () => navigate("gallery", "", true),
	},
	{
		title: "友情链接名录与互换资料",
		subtitle: "专栏页面 · 管理友链卡片、排序权重与申请须知",
		keywords: "friends links exchange 友链 友情链接 互换",
		icon: "users",
		badge: "专栏",
		run: () => navigate("pages", "friends", true),
	},
	{
		title: "书签导航分类与网址",
		subtitle: "专栏页面 · 维护常用书签分组与网站导航",
		keywords: "booknav bookmarks 书签 网址导航",
		icon: "link",
		badge: "专栏",
		run: () => navigate("pages", "booknav", true),
	},
	{
		title: "关于页 (about.md)",
		subtitle: "专栏页面 · 编辑个人介绍与站点故事",
		keywords: "about 关于页 个人介绍",
		icon: "article",
		badge: "专栏",
		run: () => navigate("pages", "spec", true, { subTab: "about" }),
	},
	{
		title: "留言板 (guestbook.md)",
		subtitle: "专栏页面 · 编辑留言板顶部欢迎语与开关",
		keywords: "guestbook 留言板",
		icon: "bubble",
		badge: "专栏",
		run: () => navigate("pages", "spec", true, { subTab: "guestbook" }),
	},
	{
		title: "打赏赞助与收款码",
		subtitle: "专栏页面 · 微信/支付宝收款码、爱发电与赞助名单",
		keywords: "sponsor donate qrcode 打赏 赞助 收款码 爱发电",
		icon: "heart",
		badge: "专栏",
		run: () => navigate("pages", "sponsor", true),
	},
	{
		title: "追番与收藏（Bilibili / Bangumi / VNDB / MAL）",
		subtitle: "专栏页面 · 配置各平台 UID、封面缓存与 NSFW 过滤",
		keywords:
			"collections anime bilibili bangumi vndb myanimelist mal 追番 番组 视觉小说 收藏",
		icon: "sparkle",
		badge: "专栏",
		run: (q) => navigate("pages", "collections", true, { highlightQuery: q }),
	},
	{
		title: "图片素材库",
		subtitle: "媒体库 · 上传、搜索、替换与复制 Markdown 图片链接",
		keywords: "media images uploads 图片库 素材 上传",
		icon: "image",
		badge: "媒体",
		run: () => navigate("media", "images", true),
	},
	{
		title: "音乐播放器与本地歌单",
		subtitle: "媒体库 · 上传 MP3/FLAC 自动解析歌词封面，或配置 Meting 歌单",
		keywords: "music audio playlist meting lrc netease 音乐 歌单 播放器 歌词",
		icon: "music",
		badge: "媒体",
		run: () => navigate("media", "music", true),
	},
	{
		title: "站点基础资料、作者头像与社交链接",
		subtitle:
			"外观与设置 · 站名、域名、SEO 关键词、Favicon、作者昵称签名、页面总开关",
		keywords:
			"site profile author seo favicon social timezone 站点名称 域名 关键词 头像 昵称 社交 时区 页面开关",
		icon: "users",
		badge: "设置",
		run: (q) => navigate("settings", "site", true, { highlightQuery: q }),
	},
	{
		title: "主题配色、页面宽度与站点字体",
		subtitle: "外观与设置 · 全局主题色 RGB、卡片边框、字体库与子集化",
		keywords:
			"theme color font typography card border 主题色 配色 字体 卡片宽度",
		icon: "palette",
		badge: "设置",
		run: (q) => navigate("settings", "theme", true, { highlightQuery: q }),
	},
	{
		title: "首页横幅、壁纸模式与水波纹动效",
		subtitle: "外观与设置 · 横幅/全屏/透明壁纸、轮播、背景视频与打字机标语",
		keywords:
			"wallpaper banner fullscreen waves typewriter 壁纸 横幅 全屏 水波纹 打字机 视频",
		icon: "image",
		badge: "设置",
		run: (q) => navigate("settings", "wallpaper", true, { highlightQuery: q }),
	},
	{
		title: "导航栏菜单、Logo 与自定义页脚（备案号）",
		subtitle: "外观与设置 · 顶部菜单链接、站内搜索、Logo 与 FooterConfig.html",
		keywords:
			"navbar menu logo search footer icp 导航栏 菜单 搜索 页脚 备案号 HTML",
		icon: "pages",
		badge: "设置",
		run: (q) => navigate("settings", "navigation", true, { highlightQuery: q }),
	},
	{
		title: "侧边栏布局、小组件与站点公告",
		subtitle: "外观与设置 · 单/双侧栏编排、目录/日历/统计组件与公告内容",
		keywords:
			"sidebar widgets announcement calendar toc 侧边栏 小组件 公告 日历 目录",
		icon: "layout",
		badge: "设置",
		run: (q) => navigate("settings", "sidebar", true, { highlightQuery: q }),
	},
	{
		title: "评论系统、访问统计、樱花特效与看板娘",
		subtitle:
			"外观与设置 · Twikoo/Waline/Artalk/Giscus/Disqus、Umami/Clarity/GA、Live2D/Spine、图片优化",
		keywords:
			"comments giscus twikoo waline artalk disqus analytics umami clarity google 51la sakura live2d spine pio webp avif 评论 统计 樱花 看板娘 访客面板 防盗链",
		icon: "sparkle",
		badge: "设置",
		run: (q) =>
			navigate("settings", "integrations", true, { highlightQuery: q }),
	},
];

function setupCommandPalette() {
	const dialog = byId("command-dialog");
	const input = byId("command-input");
	const closeBtn = byId("command-close");
	const resultsEl = byId("command-results");
	const triggerBtn = byId("open-command");
	if (!dialog || !input || !resultsEl) return;

	let activeIndex = 0;
	let currentItems = [];

	function buildItems(rawQuery) {
		const q = rawQuery.trim().toLowerCase();
		const tokens = q ? q.split(/\s+/) : [];
		const dynamicDocItems = [];
		if (
			q &&
			state.files.length &&
			["posts", "dynamic", "projects"].includes(state.page)
		) {
			const pageKind = state.page;
			const kindLabel =
				pageKind === "posts"
					? "文章"
					: pageKind === "projects"
						? "项目"
						: "说说";
			for (const file of state.files) {
				const titleText = file.title || file.excerpt || file.name;
				const hay =
					`${titleText} ${file.name} ${file.category || ""}`.toLowerCase();
				if (tokens.every((t) => hay.includes(t))) {
					dynamicDocItems.push({
						title: titleText,
						subtitle: `当前${kindLabel} · ${file.name}`,
						icon: "article",
						badge: kindLabel,
						run: () =>
							navigate(pageKind, routes[pageKind].defaultTab ?? "", true, {
								openFile: file.name,
							}),
					});
					if (dynamicDocItems.length >= 6) break;
				}
			}
		}

		const matchedCatalog = commandCatalog.filter((entry) => {
			if (!tokens.length) return true;
			const hay =
				`${entry.title} ${entry.subtitle} ${entry.keywords}`.toLowerCase();
			return tokens.every((t) => hay.includes(t));
		});
		return [...dynamicDocItems, ...matchedCatalog];
	}

	function executeItem(item) {
		const rawQ = input.value.trim();
		dialog.close();
		void item.run(rawQ);
	}

	function syncSelection() {
		for (const [idx, node] of [...resultsEl.children].entries()) {
			const selected = idx === activeIndex;
			node.setAttribute("aria-selected", String(selected));
			if (selected) {
				input.setAttribute("aria-activedescendant", node.id);
				node.scrollIntoView({ block: "nearest" });
			}
		}
	}

	function paint() {
		currentItems = buildItems(input.value);
		activeIndex = 0;
		if (!currentItems.length) {
			input.removeAttribute("aria-activedescendant");
			resultsEl.replaceChildren(
				element("p", "empty", "没有找到匹配的功能或配置项。"),
			);
			return;
		}
		resultsEl.replaceChildren(
			...currentItems.map((item, idx) => {
				const row = element(
					"button",
					"command-item",
					element(
						"span",
						"command-item-main",
						icon(item.icon || "arrow"),
						element(
							"span",
							"command-item-text",
							element("strong", "", item.title),
							element("small", "", item.subtitle),
						),
					),
					badge(item.badge, "subtle"),
				);
				row.type = "button";
				row.id = `command-option-${idx}`;
				row.setAttribute("role", "option");
				row.setAttribute("aria-selected", String(idx === 0));
				row.tabIndex = -1;
				row.addEventListener("mouseenter", () => {
					activeIndex = idx;
					syncSelection();
				});
				row.addEventListener("click", () => executeItem(item));
				return row;
			}),
		);
		input.setAttribute("aria-activedescendant", "command-option-0");
	}

	function openPalette() {
		if (!state.loaded) return;
		if (dialog.open) {
			input.focus();
			input.select();
			return;
		}
		input.value = "";
		paint();
		dialog.showModal();
		input.setAttribute("aria-expanded", "true");
		input.focus();
	}

	triggerBtn?.addEventListener("click", openPalette);
	closeBtn?.addEventListener("click", () => dialog.close());
	dialog.addEventListener("close", () => {
		input.setAttribute("aria-expanded", "false");
	});
	dialog.addEventListener("click", (event) => {
		if (event.target === dialog) dialog.close();
	});
	input.addEventListener("input", paint);
	dialog.addEventListener("keydown", (event) => {
		if (event.target !== input || event.isComposing || !currentItems.length)
			return;
		if (event.key === "ArrowDown") {
			event.preventDefault();
			activeIndex = (activeIndex + 1) % currentItems.length;
			syncSelection();
		} else if (event.key === "ArrowUp") {
			event.preventDefault();
			activeIndex =
				(activeIndex - 1 + currentItems.length) % currentItems.length;
			syncSelection();
		} else if (event.key === "Enter") {
			event.preventDefault();
			const chosen = currentItems[activeIndex];
			if (chosen) executeItem(chosen);
		}
	});

	document.addEventListener("keydown", (event) => {
		if (
			!state.loaded ||
			!(event.ctrlKey || event.metaKey) ||
			event.altKey ||
			event.shiftKey ||
			event.key.toLowerCase() !== "k"
		)
			return;
		if (
			event.target?.closest?.(".md-editor") &&
			event.target.tagName === "TEXTAREA" &&
			!event.target.readOnly
		)
			return;
		const openModal = document.querySelector("dialog[open]");
		if (openModal && openModal !== dialog) return;
		event.preventDefault();
		if (dialog.open) dialog.close();
		else openPalette();
	});
}
setupCommandPalette();

document.addEventListener("keydown", (event) => {
	if (
		!state.loaded ||
		!(event.ctrlKey || event.metaKey) ||
		event.altKey ||
		event.key.toLowerCase() !== "s"
	)
		return;
	if (document.querySelector("dialog[open]")) return;
	if (event.target?.closest?.(".md-editor")) return;
	event.preventDefault();
	const activeCard = event.target?.closest?.(
		".config-card-slot, .fixed-file-slot",
	);
	if (activeCard && dirtyCards.has(activeCard)) {
		void dirtyCards.get(activeCard).save();
		return;
	}
	if (dirtyCards.size > 0) {
		void saveAllDirtyCards();
		return;
	}
	const form =
		event.target?.closest?.("#view form") ?? view.querySelector("form");
	form?.requestSubmit();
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
		if (moreMenu && !moreMenu.hidden) {
			closeMobileMore();
			return true;
		}
		if (
			state.document &&
			["posts", "dynamic", "projects"].includes(state.page)
		) {
			void closeDocument();
			return true;
		}
		const defaultTab = routes[state.page]?.defaultTab ?? "";
		if (defaultTab && state.tab !== defaultTab) {
			void navigate(state.page, defaultTab, true);
			return true;
		}
		if (state.page === "posts") return false;
		void navigate("posts", "list", true);
		return true;
	};
}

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
