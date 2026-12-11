import {
	absoluteWebUrl,
	button,
	chooseLocalFile,
	element,
	icon,
} from "./ui.js";

const acceptedImages = ".avif,.gif,.jpeg,.jpg,.png,.webp";

export function previewSrc(raw) {
	const value = String(raw ?? "").trim();
	if (!value) return "";
	const motion = /^\/assets\/motion-photos\/([0-9a-f-]{36})\/cover\.jpg$/i.exec(
		value,
	)?.[1];
	if (motion) return `/api/motion-photo?id=${motion}`;
	if (value.startsWith("/assets/uploads/")) {
		try {
			const name = value
				.slice("/assets/uploads/".length)
				.split("/")
				.map(decodeURIComponent)
				.join("/");
			return `/api/media?${new URLSearchParams({ name })}`;
		} catch {
			return "";
		}
	}
	if (value.startsWith("/gallery/")) {
		try {
			const [, , album, name, ...rest] = value
				.split("/")
				.map(decodeURIComponent);
			if (album && name && !rest.length) {
				return `/api/album-photo?${new URLSearchParams({
					album,
					name,
					thumb: "1",
				})}`;
			}
		} catch {
			return "";
		}
	}
	const parsed = absoluteWebUrl(value);
	if (parsed?.protocol === "https:") {
		return parsed.href;
	}
	return "";
}

export function openMediaPicker({ request, notify, onSelect }) {
	const dialog = element("dialog", "photo-dialog media-picker-dialog");
	dialog.setAttribute("aria-label", "从媒体库选择或上传图片");
	const search = element("input");
	search.type = "search";
	search.placeholder = "搜索已上传的图片文件名…";
	search.setAttribute("aria-label", "搜索媒体库图片");
	const status = element("p", "help");
	status.setAttribute("role", "status");
	const grid = element("div", "media-picker-grid");
	const upload = button("上传新图片", { icon: "plus", style: "primary" });
	const close = button("关闭");

	let files = [];
	let closed = false;

	function teardown() {
		if (closed) return;
		closed = true;
		if (dialog.open) dialog.close();
		dialog.remove();
	}

	function choose(url) {
		onSelect(url);
		teardown();
	}

	function paint() {
		const query = search.value.trim().toLowerCase();
		const matching = files.filter((item) =>
			item.name.toLowerCase().includes(query),
		);
		if (!matching.length) {
			grid.replaceChildren(
				element(
					"p",
					"empty",
					files.length
						? "没有匹配的图片文件。"
						: "媒体库还没有图片，点击右上角即可上传并选用。",
				),
			);
			return;
		}
		grid.replaceChildren(
			...matching.map((file) => {
				const img = element("img", "media-picker-thumb");
				img.src = `/api/media?${new URLSearchParams({
					name: file.name,
					v: file.modified,
				})}`;
				img.alt = file.name;
				img.loading = "lazy";
				const caption = element("strong", "", file.name);
				caption.title = file.name;
				const card = element("button", "media-picker-item", img, caption);
				card.type = "button";
				card.addEventListener("click", () => choose(file.url));
				return card;
			}),
		);
	}

	async function load() {
		status.textContent = "正在加载媒体库…";
		try {
			files = await request("/api/files?kind=media");
			if (closed) return;
			status.textContent = `共 ${files.length} 张素材图片，点击即可选用。`;
			paint();
		} catch (error) {
			if (!closed) status.textContent = error.message;
		}
	}

	upload.addEventListener("click", () => {
		chooseLocalFile(acceptedImages, async (file) => {
			if (file.size > 12 * 1024 * 1024) {
				status.textContent = "图片大小不能超过 12 MB。";
				return;
			}
			upload.disabled = true;
			status.textContent = `正在上传 ${file.name}…`;
			try {
				const saved = await request(
					`/api/media?${new URLSearchParams({ name: file.name, kind: "media" })}`,
					{
						method: "PUT",
						body: file,
						headers: { "Content-Type": "application/octet-stream" },
					},
				);
				if (closed) return;
				notify?.("图片已上传并填入。");
				choose(saved.url);
			} catch (error) {
				if (!closed) status.textContent = error.message;
			} finally {
				upload.disabled = false;
			}
		});
	});

	search.addEventListener("input", paint);
	close.addEventListener("click", teardown);
	dialog.addEventListener("close", teardown);
	dialog.addEventListener("click", (event) => {
		if (event.target === dialog) teardown();
	});

	dialog.append(
		element(
			"header",
			"media-picker-head",
			element("h3", "", "选择或上传图片"),
			element("div", "actions", upload, close),
		),
		element("div", "media-picker-bar", search, status),
		grid,
	);
	document.body.append(dialog);
	dialog.showModal();
	search.focus();
	void load();
}

export function createImageFieldControl(input, { request, notify }) {
	const thumb = element("span", "image-field-thumb", icon("image"));
	const img = element("img");
	img.alt = "";
	img.hidden = true;
	img.addEventListener("load", () => {
		img.hidden = false;
		thumb.classList.add("has-image");
	});
	img.addEventListener("error", () => {
		img.hidden = true;
		thumb.classList.remove("has-image");
	});
	thumb.append(img);

	function syncPreview() {
		const src = previewSrc(input.value);
		if (!src) {
			img.hidden = true;
			img.removeAttribute("src");
			thumb.classList.remove("has-image");
			return;
		}
		if (img.getAttribute("src") !== src) img.src = src;
	}

	const pick = button("选图 / 上传", { icon: "image" });
	pick.disabled = input.disabled || input.readOnly;
	pick.addEventListener("click", () => {
		if (input.disabled || input.readOnly) return;
		openMediaPicker({
			request,
			notify,
			onSelect(url) {
				input.value = url;
				syncPreview();
				input.dispatchEvent(new Event("input", { bubbles: true }));
				input.focus();
			},
		});
	});

	input.addEventListener("input", syncPreview);
	syncPreview();

	return {
		node: element("div", "image-field-control", thumb, input, pick),
		syncPreview,
	};
}
