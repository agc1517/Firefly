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
	if (options.icon) node.append(icon(options.icon));
	node.append(label);
	return node;
}

export function help(text) {
	return element("p", "help", text);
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
	const copy = element("div", "", element("h2", "", title));
	if (caption) copy.append(element("p", "", caption));
	const header = element("header", "card-head", copy);
	if (actions) header.append(actions);
	return header;
}
