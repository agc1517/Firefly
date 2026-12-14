import {
	createLocationControl,
	createWeatherControl,
} from "./location-weather.js";
import { createImageFieldControl, previewSrc } from "./media-picker.js";
import {
	absoluteWebUrl,
	badge,
	button,
	cardHeader,
	confirmDialog,
	element,
	help,
	icon,
	motionPhotoInput,
	uploadMotionPhoto,
} from "./ui.js";

const accepted = ".avif,.gif,.jpeg,.jpg,.png,.webp";
const fields = [
	["name", "相册名称", "text"],
	["description", "相册简介", "textarea"],
	["date", "拍摄日期", "date"],
	["location", "拍摄地点", "text"],
	["weather", "拍摄天气", "text"],
	["tags", "标签（每行一个）", "textarea"],
	["cover", "自定义封面地址", "text"],
];

const endpoint = (route, album, name) =>
	`/api/${route}?${new URLSearchParams({ album, ...(name && { name }) })}`;

function photoSource(album, photo, thumbnail) {
	if (photo.motion) return `/api/motion-photo?id=${photo.motion}`;
	const motion = /^\/assets\/motion-photos\/([0-9a-f-]{36})\/cover\.jpg$/.exec(
		photo.url,
	)?.[1];
	if (motion) return `/api/motion-photo?id=${motion}`;
	if (photo.name)
		return (
			endpoint("album-photo", album, photo.name) + (thumbnail ? "&thumb=1" : "")
		);
	if (photo.url.startsWith("/assets/uploads/")) {
		try {
			return (
				"/api/media?" +
				new URLSearchParams({ name: decodeURIComponent(photo.url.slice(16)) })
			);
		} catch {
			return "";
		}
	}
	if (photo.url.startsWith("/gallery/")) {
		try {
			const [, , id, name, ...extra] = photo.url
				.split("/")
				.map(decodeURIComponent);
			if (id === album && name && !extra.length)
				return endpoint("album-photo", id, name);
		} catch {
			return "";
		}
	}
	const url = absoluteWebUrl(photo.url);
	return url?.protocol === "https:" ? url.href : "";
}

function image(album, photo, className) {
	const frame = element("div", className);
	const thumbnail = className === "photo-image";
	const src = photoSource(album, photo, thumbnail);
	const status = element("span", "", src ? "加载中…" : "暂时无法预览");
	const fallback = element("p", "photo-fallback", icon("image"), status);
	const id = photo.motion ? "实况照片" : photo.name || photo.url;
	const img = element("img");
	img.alt = id;
	img.loading = thumbnail ? "lazy" : "eager";
	img.hidden = !src;
	img.addEventListener("load", () => {
		fallback.hidden = true;
	});
	img.addEventListener("error", () => {
		img.hidden = true;
		status.textContent = "暂时无法预览";
		fallback.hidden = false;
	});
	if (src) img.src = src;
	frame.append(img, fallback);
	return frame;
}

export function galleryManager(
	initial,
	{
		request,
		changed,
		clean,
		dirty,
		mayLeave,
		notify,
		onAlbumChange,
		headerAction = null,
	},
) {
	let catalog = initial;
	let album;
	let photos = [];
	let generation = 0;
	let busy = false;
	const index = element("div", "file-list");
	const detail = element("section", "gallery-detail");
	const error = element("p", "feedback gallery-feedback");
	error.setAttribute("role", "alert");
	error.hidden = true;
	const root = element("div", "gallery-manager", error);
	const add = button("新建相册", { icon: "plus", style: "primary" });
	const headActions = element(
		"div",
		"actions",
		...(headerAction ? [headerAction] : []),
		add,
	);
	const sidebar = element(
		"section",
		"card gallery-index",
		cardHeader(
			"相册列表",
			"选择下方相册管理照片、封面或访问密码。",
			headActions,
		),
		index,
	);
	root.append(element("div", "gallery-layout", sidebar, detail));

	function displayError(message = "") {
		error.textContent = message;
		error.hidden = !message;
	}

	async function run(control, action) {
		if (busy) return;
		busy = true;
		control.disabled = true;
		displayError();
		try {
			await action();
		} catch (error) {
			if (root.isConnected) displayError(error.message);
		} finally {
			busy = false;
			control.disabled = false;
		}
	}

	function renderIndex() {
		add.disabled = !catalog.editable;
		const items = catalog.albums.map((entry) => {
			const thumb = element("span", "album-index-thumb", icon("image"));
			const coverUrl = entry.cover ? previewSrc(entry.cover) : "";
			if (coverUrl) {
				const img = element("img");
				img.src = coverUrl;
				img.alt = "";
				img.loading = "lazy";
				img.addEventListener("load", () => thumb.classList.add("has-image"));
				img.addEventListener("error", () => img.remove());
				thumb.append(img);
			}
			const meta = element(
				"small",
				"file-submeta",
				entry.id,
				...(entry.protected ? [badge("已加密", "accent")] : []),
			);
			const label = element(
				"span",
				"",
				element("strong", "file-title", entry.name || entry.id),
				meta,
			);
			const row = element(
				"button",
				"file album-index-card",
				thumb,
				label,
				icon("chevron"),
			);
			row.type = "button";
			row.setAttribute("aria-pressed", String(entry.id === album?.id));
			row.addEventListener("click", async () => {
				if (busy || entry.id === album?.id || !(await mayLeave())) return;
				void open(entry.id);
			});
			return row;
		});
		index.replaceChildren(...(items.length ? items : [help("还没有相册。")]));
	}

	async function open(id) {
		const current = ++generation;
		clean();
		displayError();
		album = catalog.albums.find((entry) => entry.id === id);
		onAlbumChange?.(
			album ? { id: album.id, name: album.name || album.id } : null,
		);
		renderIndex();
		detail.replaceChildren(
			element("div", "card card-body empty", "正在加载相册…"),
		);
		try {
			const updated = await request(endpoint("album-photos", id));
			if (current === generation && root.isConnected) {
				photos = updated;
				renderAlbum();
			}
		} catch (error) {
			if (current !== generation || !root.isConnected) return;
			photos = [];
			renderAlbum();
			displayError(error.message);
		}
	}

	async function save(id, values, create = false) {
		catalog = await request(endpoint("albums", id), {
			method: "PUT",
			json: { revision: catalog.revision, values, create },
		});
		if (root.isConnected) await open(id);
	}

	function metadata(entry) {
		const creating = !entry;
		const form = element("form", "card album-settings");
		const controls = element("div", "card-body fields");
		const initialValues = {};
		const inputs = {};
		const dirtyBadge = badge("未保存", "warning");
		dirtyBadge.classList.add("card-dirty-badge");
		dirtyBadge.hidden = true;
		const onFieldInput = () => {
			dirtyBadge.hidden = false;
			changed();
		};
		let albumWeatherControl = null;
		const definitions = creating
			? [
					fields[0],
					["id", "相册标识（可留空自动生成）", "text"],
					...fields.slice(1, -1),
				]
			: fields;
		for (const [key, label, kind] of definitions) {
			const input = element(kind === "textarea" ? "textarea" : "input");
			input.id = `album-${key}`;
			if (kind === "textarea") input.rows = 2;
			else input.type = kind;
			input.value =
				key === "tags" ? (entry?.tags ?? []).join("\n") : (entry?.[key] ?? "");
			input.disabled = entry?.locked.includes(key) ?? false;
			input.required = key === "name";
			if (key === "id") {
				input.placeholder = "如 summer-2026";
				input.pattern = "[a-z0-9][a-z0-9\\-]{0,79}";
			}
			if (key === "cover") input.placeholder = "留空时自动选择封面";
			const caption = element("label", "", label);
			caption.htmlFor = input.id;
			initialValues[key] = input.value;
			inputs[key] = input;
			input.addEventListener("input", onFieldInput);
			const wide =
				(kind === "textarea" && key === "description") || key === "cover";
			let controlNode = input;
			if (key === "cover") {
				controlNode = createImageFieldControl(input, { request, notify }).node;
			} else if (key === "location") {
				controlNode = createLocationControl(input, {
					request,
					notify,
					onWeatherDetected: (w) => albumWeatherControl?.setValue(w),
				}).node;
			} else if (key === "weather") {
				albumWeatherControl = createWeatherControl(input);
				controlNode = albumWeatherControl.node;
				caption.htmlFor = albumWeatherControl.triggerId;
			}
			controls.append(
				element("div", `field${wide ? " wide" : ""}`, caption, controlNode),
			);
		}
		const passwordLocked = entry?.locked.includes("password") ?? false;
		const passwordInput = element("input");
		passwordInput.type = "password";
		passwordInput.id = "album-password";
		passwordInput.autocomplete = "new-password";
		passwordInput.disabled = passwordLocked;
		passwordInput.placeholder = entry?.protected
			? "留空保持原密码不变，输入新密码可替换"
			: "留空为公开相册，填写后需密码访问";
		passwordInput.addEventListener("input", onFieldInput);
		const passwordLabel = element(
			"label",
			"",
			entry?.protected ? "修改访问密码" : "设置访问密码（可选）",
		);
		passwordLabel.htmlFor = passwordInput.id;

		const hintInput = element("input");
		hintInput.type = "text";
		hintInput.id = "album-passwordHint";
		hintInput.value = entry?.passwordHint ?? "";
		hintInput.disabled = entry?.locked.includes("passwordHint") ?? false;
		hintInput.placeholder = "密码输入错误时显示的提示语（可选）";
		hintInput.addEventListener("input", onFieldInput);
		initialValues.passwordHint = hintInput.value;
		inputs.passwordHint = hintInput;
		const hintLabel = element("label", "", "密码提示");
		hintLabel.htmlFor = hintInput.id;

		controls.append(
			element("div", "field", passwordLabel, passwordInput),
			element("div", "field", hintLabel, hintInput),
		);

		let clearPasswordCheckbox = null;
		if (entry?.protected && !passwordLocked) {
			clearPasswordCheckbox = element("input");
			clearPasswordCheckbox.type = "checkbox";
			clearPasswordCheckbox.id = "album-clear-password";
			clearPasswordCheckbox.addEventListener("change", () => {
				passwordInput.disabled = clearPasswordCheckbox.checked;
				if (clearPasswordCheckbox.checked) passwordInput.value = "";
				onFieldInput();
			});
			controls.append(
				element(
					"div",
					"field wide",
					element(
						"label",
						"toggle",
						"清除当前访问密码（恢复为公开相册）",
						clearPasswordCheckbox,
					),
				),
			);
		}

		const submit = button(creating ? "创建相册" : "保存相册资料", {
			type: "submit",
			style: "primary",
			icon: "save",
		});
		const actions = element("footer", "card-foot", submit);
		if (!creating) {
			const remove = button("移除相册", { style: "danger", icon: "trash" });
			remove.addEventListener("click", async () => {
				if (
					!(await confirmDialog(
						`从博客相册列表移除「${entry.name || entry.id}」？\n照片原文件仍会保留在服务器目录中。`,
						{
							title: "移除相册",
							confirmLabel: "移除相册",
							danger: true,
						},
					))
				)
					return;
				void run(remove, async () => {
					catalog = await request(endpoint("albums", entry.id), {
						method: "PUT",
						json: { revision: catalog.revision, remove: true },
					});
					if (!root.isConnected) return;
					clean();
					home();
					notify("相册已移除。");
				});
			});
			actions.prepend(remove);
		}
		const headEl = cardHeader(
			creating ? "新建相册" : "相册资料",
			entry?.protected ? "此相册已设置访问密码。" : "",
		);
		headEl.querySelector("h2")?.append(dirtyBadge);
		form.append(headEl, controls, actions);
		form.addEventListener("submit", (event) => {
			event.preventDefault();
			void run(submit, async () => {
				const values = {};
				for (const [key, input] of Object.entries(inputs)) {
					if (
						key === "id" ||
						input.disabled ||
						input.value === initialValues[key]
					)
						continue;
					values[key] =
						key === "tags"
							? input.value
									.split("\n")
									.map((line) => line.trim())
									.filter(Boolean)
							: input.value.trim();
				}
				if (clearPasswordCheckbox?.checked) {
					values.password = "";
				} else if (!passwordInput.disabled && passwordInput.value !== "") {
					values.password = passwordInput.value;
				}
				const generated = inputs.name.value
					.toLowerCase()
					.trim()
					.replace(/[^a-z0-9]+/g, "-")
					.replace(/^-+|-+$/g, "")
					.slice(0, 70);
				const dateId = `album-${new Date().toISOString().slice(0, 10)}`;
				const base = generated && generated !== "index" ? generated : dateId;
				let suggested = base;
				for (
					let number = 2;
					catalog.albums.some((entry) => entry.id === suggested);
					number++
				)
					suggested = `${base}-${number}`;
				const id = entry?.id ?? (inputs.id.value.trim() || suggested);
				await save(id, values, creating);
				if (root.isConnected)
					notify(creating ? "相册已创建，可以上传照片。" : "相册资料已保存。");
			});
		});
		return form;
	}

	function home() {
		album = undefined;
		onAlbumChange?.(null);
		renderIndex();
		detail.replaceChildren(
			element(
				"p",
				"card card-body empty",
				catalog.editable
					? "选择相册管理照片，或新建相册。"
					: "相册列表由源码生成，请在项目中维护。",
			),
		);
		if (catalog.albums.length) void open(catalog.albums[0].id);
	}

	add.addEventListener("click", async () => {
		if (busy || !(await mayLeave())) return;
		generation++;
		clean();
		displayError();
		album = undefined;
		onAlbumChange?.({ creating: true, name: "新建相册" });
		renderIndex();
		detail.replaceChildren(metadata());
		detail.querySelector("input")?.focus();
	});

	function renderAlbum() {
		const { id } = album;
		const upload = button("批量上传照片", { icon: "plus", style: "primary" });
		const live = button("上传实况照片", { icon: "image" });
		const motionPicker = motionPhotoInput();
		const picker = element("input");
		picker.type = "file";
		picker.multiple = true;
		picker.accept = accepted;
		picker.hidden = true;
		const status = element("p", "help");
		status.setAttribute("role", "status");
		const grid = element("div", "album-grid");
		const dialog = element("dialog", "photo-dialog");
		dialog.setAttribute("aria-label", "大图预览");
		const photoView = element("div", "photo-dialog-image");
		const photoTitle = element("p", "photo-dialog-title");
		const previous = button("上一张");
		const next = button("下一张");
		const close = button("关闭预览");
		let photoIndex = 0;
		function enlarge(index) {
			photoIndex = index;
			const photo = photos[index];
			photoTitle.textContent = `${index + 1} / ${photos.length} · ${photo.motion ? "实况照片" : photo.name || photo.url}`;
			photoView.replaceChildren(image(id, photo, "photo-full"));
			previous.disabled = index === 0;
			next.disabled = index === photos.length - 1;
			if (!dialog.open) dialog.showModal();
		}
		previous.addEventListener("click", () => enlarge(photoIndex - 1));
		next.addEventListener("click", () => enlarge(photoIndex + 1));
		close.addEventListener("click", () => dialog.close());
		dialog.addEventListener("click", (event) => {
			if (event.target === dialog) dialog.close();
		});
		dialog.addEventListener("keydown", (event) => {
			if (event.key === "ArrowLeft" && !previous.disabled)
				enlarge(photoIndex - 1);
			if (event.key === "ArrowRight" && !next.disabled) enlarge(photoIndex + 1);
		});
		dialog.append(
			photoView,
			photoTitle,
			element("div", "photo-dialog-actions", previous, next, close),
		);
		const count = element("p", "help");
		const resetCover = button("使用自动封面");
		resetCover.hidden = !album.cover || album.locked.includes("cover");
		resetCover.addEventListener("click", () => {
			if (dirty()) return displayError("请先保存相册资料。");
			void run(resetCover, async () => {
				await save(id, { cover: "" });
				notify("已恢复自动封面。");
			});
		});

		function paintPhotos() {
			count.textContent = `${photos.length} 张照片`;
			const explicit = photos.find(
				(photo) =>
					photo.url === album.cover ||
					(photo.name && album.cover === `/gallery/${id}/${photo.name}`),
			);
			const cover = album.cover
				? explicit
				: photos.find((photo) => /^cover\./i.test(photo.name ?? "")) ||
					photos[0];
			const cards = photos.map((photo, index) => {
				const label = photo.motion ? "实况照片" : photo.name || photo.url;
				const preview = button("", { icon: "image" });
				preview.className = "photo-thumb";
				preview.setAttribute("aria-label", `预览 ${label}`);
				preview.replaceChildren(image(id, photo, "photo-image"));
				preview.addEventListener("click", () => enlarge(index));
				const coverButton = button(
					photo === explicit
						? "当前封面"
						: photo === cover
							? "固定为封面"
							: "设为封面",
				);
				coverButton.disabled =
					photo === explicit || album.locked.includes("cover");
				coverButton.addEventListener("click", () => {
					if (dirty()) return displayError("请先保存相册资料。");
					void run(coverButton, async () => {
						await save(id, { cover: photo.url });
						notify("封面已更新。");
					});
				});
				const remove = button(photo.remote ? "移除" : "删除照片", {
					style: "danger",
				});
				remove.addEventListener("click", async () => {
					if (
						!(await confirmDialog(
							photo.motion
								? "从这个相册移除实况照片？"
								: photo.remote
									? "移除这个外链图片地址？"
									: `永久删除照片「${label}」？此操作不可撤销。`,
							{
								title: photo.remote || photo.motion ? "移除照片" : "删除照片",
								confirmLabel:
									photo.remote || photo.motion ? "确认移除" : "永久删除",
								danger: true,
							},
						))
					)
						return;
					void run(remove, async () => {
						await request(endpoint("album-photos", id), {
							method: "PUT",
							json: {
								remove: true,
								...(photo.remote ? { url: photo.url } : { name: photo.name }),
							},
						});
						await refreshPhotos();
						notify("照片已移除。");
					});
				});
				const caption = element("strong", "", label);
				caption.title = label;
				return element(
					"article",
					"photo-card",
					preview,
					element(
						"div",
						"photo-info",
						caption,
						element("div", "actions", coverButton, remove),
					),
				);
			});
			grid.replaceChildren(
				...(cards.length
					? cards
					: [element("p", "empty", "还没有照片。上传本地图片或添加外链。")]),
			);
		}

		async function refreshPhotos() {
			const updated = await request(endpoint("album-photos", id));
			if (!grid.isConnected) return;
			photos = updated;
			paintPhotos();
		}

		upload.addEventListener("click", () => picker.click());
		live.addEventListener("click", () => motionPicker.click());
		motionPicker.addEventListener("change", () => {
			const file = motionPicker.files[0];
			motionPicker.value = "";
			if (!file) return;
			void run(live, async () => {
				status.textContent = "正在处理实况照片…";
				try {
					await uploadMotionPhoto(request, file, id);
					await refreshPhotos();
					notify("实况照片已添加到相册。");
				} finally {
					status.textContent = "";
				}
			});
		});
		picker.addEventListener("change", () => {
			const files = [...picker.files];
			picker.value = "";
			if (!files.length) return;
			void run(upload, async () => {
				let succeeded = 0;
				const errors = [];
				for (const [index, file] of files.entries()) {
					if (!root.isConnected) return;
					status.textContent = `正在上传 ${index + 1} / ${files.length}`;
					try {
						if (file.size > 12 * 1024 * 1024)
							throw new Error("文件超过 12 MB。");
						await request(endpoint("album-photo", id, file.name), {
							method: "PUT",
							body: file,
							headers: { "Content-Type": "application/octet-stream" },
						});
						succeeded++;
					} catch (error) {
						errors.push(`${file.name}：${error.message}`);
					}
				}
				status.textContent = `成功上传 ${succeeded} / ${files.length} 张照片。`;
				await refreshPhotos();
				if (errors.length) displayError(errors.join("\n"));
			});
		});
		const remote = element("form", "album-link");
		const url = element("input");
		url.type = "url";
		url.required = true;
		url.id = "album-link";
		url.placeholder = "https://example.com/photo.jpg";
		const label = element("label", "", "外链图片地址");
		label.htmlFor = url.id;
		const addUrl = button("添加外链", { type: "submit" });
		remote.append(element("div", "field", label, url), addUrl);
		remote.addEventListener("submit", (event) => {
			event.preventDefault();
			void run(addUrl, async () => {
				await request(endpoint("album-photos", id), {
					method: "PUT",
					json: { url: url.value.trim() },
				});
				url.value = "";
				await refreshPhotos();
				notify("图片链接已添加。");
			});
		});
		const heroCover =
			album.cover && !photos.some((photo) => photo.url === album.cover)
				? image(id, { url: album.cover }, "album-custom-cover")
				: null;
		const photoSection = element(
			"section",
			"card",
			cardHeader(
				album.name || id,
				"上传 JPG、PNG、WebP、AVIF 或 GIF，每张最多 12 MB。",
				element("div", "actions", upload, live),
			),
			element(
				"div",
				"card-body gallery-tools",
				picker,
				motionPicker,
				remote,
				element("div", "gallery-status", count, status, resetCover),
			),
			grid,
			dialog,
		);
		if (heroCover) photoSection.insertBefore(heroCover, grid);
		detail.replaceChildren(photoSection, metadata(album));
		paintPhotos();
	}

	home();
	root.resetAlbumView = async () => {
		if (busy || !(await mayLeave())) return;
		home();
	};
	return root;
}
