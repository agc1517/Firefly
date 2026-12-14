import { openMediaPicker } from "./media-picker.js";
import {
	button,
	element,
	help,
	motionPhotoInput,
	uploadMotionPhoto,
} from "./ui.js";

export function splitDocument(source) {
	const header = /^\uFEFF?(?:[ \t\r\n]*\n)?(---|\+\+\+)[ \t]*\r?\n/.exec(
		source,
	);
	if (!header) return { body: source };
	const [opening, fence] = header;
	const remainder = source.slice(opening.length);
	const closingPattern =
		fence === "---" ? /^---[ \t]*(?:\r?\n|$)/m : /^\+\+\+[ \t]*(?:\r?\n|$)/m;
	const closing = closingPattern.exec(remainder);
	if (!closing) return { body: source };
	return {
		body: remainder.slice(closing.index + closing[0].length),
		properties: remainder.slice(0, closing.index),
		opening,
		closing: closing[0],
	};
}

export function markdownEditor({
	id,
	value,
	request,
	changed,
	readOnly = false,
	showProperties = true,
	motionPhotos = false,
}) {
	const parts = splitDocument(value);
	const source = element("textarea", "md-source");
	source.id = id;
	source.setAttribute("aria-label", "Markdown 正文");
	const blankLine =
		parts.properties === undefined
			? ""
			: (/^\r?\n/.exec(parts.body)?.[0] ?? "");
	source.value = parts.body.slice(blankLine.length);
	const originalBody = source.value;
	source.spellcheck = false;
	source.readOnly = readOnly;
	const editor = element("div", "md-editor");
	const preview = element("div", "md-preview");
	preview.setAttribute("role", "region");
	preview.setAttribute("aria-label", "Markdown 预览");
	preview.id = `${id}-preview`;
	preview.tabIndex = 0;
	const count = element("span", "md-count");
	const modes = element("div", "md-modes");
	modes.setAttribute("role", "group");
	modes.setAttribute("aria-label", "编辑器视图");
	const toolbar = element("div", "md-toolbar");
	toolbar.setAttribute("role", "group");
	toolbar.setAttribute("aria-label", "Markdown 格式工具");
	let properties;
	let originalProperties;
	let replacementProperties;
	let mode;
	let timer;
	let revision = 0;
	let controller;

	if (showProperties && parts.properties !== undefined) {
		const metadata = element("details", "md-properties");
		properties = element("textarea", "md-metadata");
		properties.id = `${id}-metadata`;
		properties.rows = 6;
		properties.value = parts.properties;
		originalProperties = properties.value;
		properties.readOnly = readOnly;
		properties.spellcheck = false;
		const label = element("label", "", "文档属性原文");
		label.htmlFor = properties.id;
		metadata.append(
			element("summary", "", "文档属性"),
			element(
				"div",
				"field",
				label,
				properties,
				help("标题、时间、标签等信息保存在文件顶部。"),
			),
		);
		properties.addEventListener("input", changed);
		editor.append(metadata);
	}

	async function renderPreview() {
		const generation = ++revision;
		controller?.abort();
		if (!source.value.trim()) {
			preview.replaceChildren(help("预览将显示在这里。"));
			return;
		}
		controller = new AbortController();
		try {
			const { html } = await request("/api/markdown-preview", {
				method: "POST",
				json: { content: source.value },
				signal: controller.signal,
			});
			if (generation === revision && editor.isConnected)
				preview.innerHTML = html;
		} catch (error) {
			if (
				generation === revision &&
				editor.isConnected &&
				error.name !== "AbortError"
			)
				preview.replaceChildren(help(error.message));
		}
	}

	function refresh() {
		const trimmed = source.value.trim();
		const chars = trimmed.length;
		const minutes = chars ? Math.max(1, Math.round(chars / 400)) : 0;
		count.textContent =
			new Intl.NumberFormat("zh-CN").format(chars) +
			" 字符" +
			(minutes ? ` · 约 ${minutes} 分钟阅读` : "");
		clearTimeout(timer);
		controller?.abort();
		revision++;
		if (mode !== "write") timer = setTimeout(renderPreview, 240);
	}

	for (const [value, label] of [
		["write", "编辑"],
		["split", "分栏"],
		["preview", "预览"],
	]) {
		const control = button(label);
		control.dataset.mode = value;
		control.setAttribute("aria-controls", `${id} ${preview.id}`);
		control.addEventListener("click", () => setMode(value));
		modes.append(control);
	}
	function setMode(value) {
		mode = value;
		editor.dataset.mode = value;
		for (const button of modes.children)
			button.setAttribute(
				"aria-pressed",
				String(button.dataset.mode === value),
			);
		toolbar.hidden = readOnly || value === "preview";
		source.hidden = value === "preview";
		preview.hidden = value === "write";
		refresh();
	}

	function insert(
		prefix,
		fallback,
		suffix = "",
		lineStyle = "",
		useSelection = true,
	) {
		const { selectionStart, selectionEnd, value } = source;
		const text =
			(useSelection && value.slice(selectionStart, selectionEnd)) || fallback;
		const lineBreaks = lineStyle === "block" ? "\n\n" : "\n";
		const before =
			lineStyle && selectionStart
				? lineBreaks.slice(
						/\n*$/.exec(value.slice(0, selectionStart))[0].length,
					)
				: "";
		const after =
			lineStyle && selectionEnd < value.length
				? lineBreaks.slice(/^\n*/.exec(value.slice(selectionEnd))[0].length)
				: "";
		source.focus();
		source.setRangeText(
			before + prefix + text + suffix + after,
			selectionStart,
			selectionEnd,
			"end",
		);
		source.setSelectionRange(
			selectionStart + before.length + prefix.length,
			selectionStart + before.length + prefix.length + text.length,
		);
		source.dispatchEvent(new Event("input", { bubbles: true }));
	}
	const fence = "```";
	const formats = [
		["标题", "heading", "二级标题", "## ", "标题", "", true],
		["加粗", "bold", "加粗 (Ctrl+B)", "**", "文字", "**"],
		["斜体", "italic", "斜体 (Ctrl+I)", "*", "文字", "*"],
		["引用", "quote", "引用段落", "> ", "引用内容", "", true],
		[
			"提示",
			"callout",
			"插入提示块 (> [!NOTE])",
			"> [!NOTE]\n> ",
			"提示内容",
			"",
			"block",
		],
		["列表", "list", "无序列表", "- ", "列表项", "", true],
		["编号", "list-num", "有序列表", "1. ", "列表项", "", true],
		["代码", "code", "代码块", `${fence}\n`, "代码", `\n${fence}`, "block"],
		["链接", "link", "插入链接 (Ctrl+K)", "[", "链接文字", "](https://)"],
		[
			"表格",
			"table",
			"插入表格",
			"",
			"| 标题 | 标题 |\n| --- | --- |\n| 内容 | 内容 |",
			"",
			"block",
			false,
		],
	];
	for (const [label, iconName, tip, ...format] of formats) {
		const control = button(label, { icon: iconName, title: tip });
		control.addEventListener("click", () => insert(...format));
		toolbar.append(control);
	}
	const sep = element("span", "md-toolbar-sep");
	sep.setAttribute("aria-hidden", "true");
	toolbar.append(sep);

	function insertLinkShortcut() {
		const { selectionStart, selectionEnd, value } = source;
		const selected = value.slice(selectionStart, selectionEnd);
		if (selected) {
			const urlPlaceholder = "https://";
			const replacement = `[${selected}](${urlPlaceholder})`;
			source.focus();
			source.setRangeText(replacement, selectionStart, selectionEnd, "end");
			const urlStart = selectionStart + selected.length + 3;
			source.setSelectionRange(urlStart, urlStart + urlPlaceholder.length);
			source.dispatchEvent(new Event("input", { bubbles: true }));
		} else {
			insert("[", "链接文字", "](https://)");
		}
	}
	const image = element("input");
	image.type = "file";
	image.accept = ".avif,.gif,.jpeg,.jpg,.png,.webp";
	image.multiple = true;
	image.hidden = true;
	const pickMedia = button("媒体库插图", { icon: "image" });
	const upload = button("上传图片", { icon: "plus" });
	const imageStatus = element("span", "help");
	imageStatus.setAttribute("role", "status");

	const mimeToExt = {
		"image/png": ".png",
		"image/jpeg": ".jpg",
		"image/webp": ".webp",
		"image/gif": ".gif",
		"image/avif": ".avif",
	};
	function safeUploadFilename(file, index = 0) {
		const raw = (file.name || "").trim();
		const generic = !raw || /^image\.(png|jpe?g|webp|gif|avif)$/i.test(raw);
		if (!generic && /\.(avif|gif|jpe?g|png|webp)$/i.test(raw)) return raw;
		const ext = mimeToExt[file.type] || ".png";
		const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
		const suffix = `${crypto.randomUUID().slice(0, 8)}${index ? `-${index + 1}` : ""}`;
		return `paste-${stamp}-${suffix}${ext}`;
	}

	async function uploadImageFiles(fileList) {
		if (upload.disabled) return;
		const list = [...fileList].filter(
			(f) =>
				f.type.startsWith("image/") ||
				/\.(avif|gif|jpe?g|png|webp)$/i.test(f.name),
		);
		if (!list.length) return;
		upload.disabled = true;
		pickMedia.disabled = true;
		try {
			for (let i = 0; i < list.length; i++) {
				const file = list[i];
				if (file.size > 12 * 1024 * 1024) {
					throw new Error(`${file.name || "图片"} 超过 12 MB。`);
				}
				const uploadName = safeUploadFilename(file, i);
				imageStatus.textContent =
					list.length > 1
						? `正在上传 (${i + 1}/${list.length})…`
						: "正在上传图片…";
				const { url } = await request(
					`/api/media?${new URLSearchParams({ name: uploadName, kind: "media" })}`,
					{
						method: "PUT",
						body: file,
						headers: { "Content-Type": "application/octet-stream" },
					},
				);
				if (!editor.isConnected) return;
				insert(
					"![",
					uploadName.replace(/[[\]]/g, ""),
					`](${url})`,
					"block",
					false,
				);
			}
			imageStatus.textContent =
				list.length > 1 ? `已插入 ${list.length} 张图片。` : "";
		} catch (error) {
			imageStatus.textContent = error.message;
		} finally {
			upload.disabled = false;
			pickMedia.disabled = false;
		}
	}

	pickMedia.addEventListener("click", () => {
		openMediaPicker({
			request,
			notify: (msg) => {
				imageStatus.textContent = msg;
			},
			onSelect: (url) => {
				const alt = decodeURIComponent(url.split("/").at(-1) || "图片").replace(
					/[[\]]/g,
					"",
				);
				insert("![", alt, `](${url})`, "block", false);
			},
		});
	});
	upload.addEventListener("click", () => image.click());
	image.addEventListener("change", () => {
		const selected = image.files ? [...image.files] : [];
		image.value = "";
		if (selected.length) void uploadImageFiles(selected);
	});
	if (!readOnly) {
		source.addEventListener("paste", (event) => {
			const files = [...(event.clipboardData?.files ?? [])].filter((f) =>
				f.type.startsWith("image/"),
			);
			if (!files.length) return;
			event.preventDefault();
			void uploadImageFiles(files);
		});
		source.addEventListener("dragover", (event) => {
			if (event.dataTransfer?.types?.includes("Files")) {
				event.preventDefault();
				source.classList.add("is-drop-target");
			}
		});
		source.addEventListener("dragleave", () => {
			source.classList.remove("is-drop-target");
		});
		source.addEventListener("drop", (event) => {
			source.classList.remove("is-drop-target");
			const files = [...(event.dataTransfer?.files ?? [])].filter(
				(f) =>
					f.type.startsWith("image/") ||
					/\.(avif|gif|jpe?g|png|webp)$/i.test(f.name),
			);
			if (!files.length) return;
			event.preventDefault();
			void uploadImageFiles(files);
		});
	}
	toolbar.append(pickMedia, upload, image, imageStatus);
	if (motionPhotos) {
		const picker = motionPhotoInput();
		const live = button("上传实况照片", { icon: "image" });
		live.addEventListener("click", () => picker.click());
		picker.addEventListener("change", async () => {
			const file = picker.files[0];
			picker.value = "";
			if (!file) return;
			live.disabled = true;
			imageStatus.textContent = "正在处理实况照片…";
			try {
				const { url } = await uploadMotionPhoto(request, file);
				if (!editor.isConnected) return;
				insert("![", "实况照片", `](${url})`, "block", false);
				imageStatus.textContent = "已插入实况照片。";
			} catch (error) {
				imageStatus.textContent = error.message;
			} finally {
				live.disabled = false;
			}
		});
		toolbar.append(live, picker);
	}
	const fullscreenBtn = button("全屏", {
		icon: "expand",
		title: "切换全屏专注写作 (Esc 退出)",
	});
	let isFullscreen = false;
	function setFullscreen(next) {
		isFullscreen = next;
		editor.classList.toggle("is-fullscreen", next);
		fullscreenBtn.setAttribute("aria-pressed", String(next));
		fullscreenBtn.title = next
			? "退出全屏写作 (Esc)"
			: "切换全屏专注写作 (Esc 退出)";
		const nextBtn = button(next ? "退出全屏" : "全屏", {
			icon: next ? "collapse" : "expand",
		});
		fullscreenBtn.replaceChildren(...nextBtn.childNodes);
	}
	fullscreenBtn.addEventListener("click", () => {
		setFullscreen(!isFullscreen);
		if (!source.hidden) source.focus();
	});

	source.addEventListener("input", () => {
		changed();
		refresh();
	});
	source.addEventListener("keydown", (event) => {
		if (
			readOnly ||
			event.isComposing ||
			event.key !== "Enter" ||
			event.shiftKey ||
			event.ctrlKey ||
			event.metaKey ||
			event.altKey
		)
			return;
		const { selectionStart, selectionEnd, value } = source;
		if (selectionStart !== selectionEnd) return;
		const lineStart = value.lastIndexOf("\n", selectionStart - 1) + 1;
		const currentLine = value.slice(lineStart, selectionStart);
		const listMatch =
			/^([ \t]*)(?:([-*+])(\s+\[[ xX]\])?|(\d+)\.)[ \t]+(.*)$/.exec(
				currentLine,
			);
		if (!listMatch) return;
		const [, indent, bullet, task, num, content] = listMatch;
		event.preventDefault();
		if (!content.trim()) {
			source.setRangeText("", lineStart, selectionStart, "end");
		} else {
			const nextMarker = bullet
				? `${indent}${bullet}${task ? " [ ]" : ""} `
				: `${indent}${Number(num) + 1}. `;
			source.setRangeText(
				`\n${nextMarker}`,
				selectionStart,
				selectionEnd,
				"end",
			);
		}
		source.dispatchEvent(new Event("input", { bubbles: true }));
	});
	editor.addEventListener("keydown", (event) => {
		if (event.key === "Escape" && isFullscreen) {
			event.preventDefault();
			event.stopPropagation();
			setFullscreen(false);
			return;
		}
		if (readOnly || !(event.metaKey || event.ctrlKey) || event.altKey) return;
		if (event.key.toLowerCase() === "s") {
			event.preventDefault();
			editor.closest("form")?.requestSubmit();
		}
		if (event.target !== source) return;
		const shortcut = event.key.toLowerCase();
		if (shortcut === "b" || shortcut === "i") {
			event.preventDefault();
			insert(...formats[shortcut === "b" ? 1 : 2].slice(3));
		} else if (shortcut === "k") {
			event.preventDefault();
			insertLinkShortcut();
		}
	});
	const footerTip = element(
		"span",
		"md-footer-tip",
		readOnly ? "只读预览" : "支持粘贴 / 拖拽图片 · Ctrl+S 保存",
	);
	editor.append(
		element(
			"div",
			"md-top",
			element("strong", "", "Markdown"),
			element("div", "md-toolbar-end", modes, fullscreenBtn),
		),
		toolbar,
		element("div", "md-panes", source, preview),
		element("div", "md-footer", footerTip, count),
	);
	setMode(
		readOnly
			? "write"
			: matchMedia("(min-width: 1250px)").matches
				? "split"
				: "write",
	);
	return {
		editor,
		get attributes() {
			return replacementProperties ?? parts.properties ?? "";
		},
		setAttributes(value) {
			replacementProperties = value;
		},
		get value() {
			if (
				source.value === originalBody &&
				replacementProperties === undefined &&
				properties?.value === originalProperties
			)
				return value;
			const attributes =
				replacementProperties ?? properties?.value ?? parts.properties;
			if (attributes === undefined) return source.value;
			const eol = (parts.opening ?? value).includes("\r\n") ? "\r\n" : "\n";
			const separator = attributes && !attributes.endsWith("\n") ? eol : "";
			const bom = value.startsWith("\uFEFF") ? "\uFEFF" : "";
			const body =
				source.value === originalBody
					? parts.body.slice(blankLine.length)
					: source.value;
			return (
				(parts.opening ?? `${bom}---${eol}`) +
				attributes +
				separator +
				(parts.closing
					? parts.closing.endsWith("\n") || !body
						? parts.closing
						: parts.closing + eol
					: `---${eol}${eol}`) +
				blankLine +
				(parts.opening
					? body
					: body.slice(body.startsWith(bom) ? bom.length : 0))
			);
		},
	};
}
