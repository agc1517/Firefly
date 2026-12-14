export function element(tag, className, ...children) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	node.append(...children);
	return node;
}

export function icon(name) {
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.classList.add("icon");
	svg.setAttribute("aria-hidden", "true");
	const use = document.createElementNS(svg.namespaceURI, "use");
	use.setAttribute("href", `#i-${name}`);
	svg.append(use);
	return svg;
}

export function button(label, options = {}) {
	const node = element(
		"button",
		`button${options.style ? ` ${options.style}` : ""}`,
	);
	node.type = options.type || "button";
	if (options.title) node.title = options.title;
	if (options.ariaLabel) node.setAttribute("aria-label", options.ariaLabel);
	if (options.icon) node.append(icon(options.icon));
	if (label !== "") node.append(label);
	return node;
}

export function help(text) {
	return element("p", "help", text);
}

export function absoluteWebUrl(value) {
	if (typeof value !== "string") return null;
	try {
		const url = new URL(value);
		if (
			["http:", "https:"].includes(url.protocol) &&
			!url.username &&
			!url.password
		)
			return url;
	} catch {
		return null;
	}
	return null;
}

export function badge(text, tone = "") {
	return element("span", `badge${tone ? ` badge-${tone}` : ""}`, text);
}

export function tabBar(items, currentId, onSelect, label = "栏目视图切换") {
	const nav = element("nav", "card subnav-tabs");
	nav.setAttribute("aria-label", label);
	for (const item of items) {
		const tab = button(item.title, { icon: item.icon });
		tab.dataset.tab = item.id;
		tab.setAttribute("aria-pressed", String(item.id === currentId));
		if (item.badge) tab.append(badge(item.badge, "subtle"));
		tab.addEventListener("click", () => {
			if (item.id !== currentId) onSelect(item.id);
		});
		nav.append(tab);
	}
	return nav;
}

export function chooseLocalFile(accept, action, multiple = false) {
	const input = element("input");
	input.type = "file";
	input.accept = accept;
	input.multiple = multiple;
	input.addEventListener(
		"change",
		() => {
			if (!input.files?.length) return;
			void action(multiple ? [...input.files] : input.files[0]);
		},
		{ once: true },
	);
	input.click();
}

export function motionPhotoInput() {
	const input = element("input");
	input.type = "file";
	input.accept = ".jpg,.jpeg,.heic,.heif,.avif,application/octet-stream";
	input.hidden = true;
	return input;
}

export function uploadMotionPhoto(request, file, album) {
	if (file.size > 32 * 1024 * 1024)
		throw new Error("实况照片原片最多支持 32 MB。");
	const query = album ? `?${new URLSearchParams({ album })}` : "";
	return request(`/api/motion-photo${query}`, {
		method: "POST",
		body: file,
		headers: { "Content-Type": "application/octet-stream" },
	});
}

export function cardHeader(title, caption, actions) {
	const copy = element("div", "card-head-copy", element("h2", "", title));
	if (caption) copy.append(element("p", "", caption));
	const header = element("header", "card-head", copy);
	if (actions) header.append(actions);
	return header;
}

export function confirmDialog(
	message,
	{
		title = "请确认操作",
		confirmLabel = "确认",
		cancelLabel = "取消",
		danger = false,
	} = {},
) {
	return new Promise((resolve) => {
		const dialog = element(
			"dialog",
			"photo-dialog taxonomy-dialog confirm-dialog",
		);
		dialog.setAttribute("aria-label", title);
		const cancelBtn = button(cancelLabel);
		const confirmBtn = button(confirmLabel, {
			style: danger ? "danger" : "primary",
			icon: danger ? "trash" : "check",
		});
		let settled = false;
		function finish(result) {
			if (settled) return;
			settled = true;
			if (dialog.open) dialog.close();
			dialog.remove();
			resolve(result);
		}
		cancelBtn.addEventListener("click", () => finish(false));
		confirmBtn.addEventListener("click", () => finish(true));
		dialog.addEventListener("cancel", (event) => {
			event.preventDefault();
			finish(false);
		});
		dialog.addEventListener("close", () => finish(false));
		dialog.addEventListener("click", (event) => {
			if (event.target === dialog) finish(false);
		});
		dialog.append(
			element("div", "media-picker-head", element("h3", "", title)),
			element(
				"div",
				"taxonomy-dialog-form",
				element("p", "confirm-dialog-message", message),
				element(
					"div",
					"actions taxonomy-dialog-actions",
					cancelBtn,
					confirmBtn,
				),
			),
		);
		document.body.append(dialog);
		dialog.showModal();
		(danger ? cancelBtn : confirmBtn).focus();
	});
}
