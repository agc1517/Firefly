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

export function cardHeader(title, caption, actions) {
	const copy = element("div", "", element("h2", "", title));
	if (caption) copy.append(element("p", "", caption));
	const header = element("header", "card-head", copy);
	if (actions) header.append(actions);
	return header;
}
