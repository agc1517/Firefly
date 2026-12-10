import { taxonomyLabels } from "./post-properties.js";
import { button, cardHeader, element, help } from "./ui.js";

function field(label, input, id) {
	input.id = id;
	const caption = element("label", "", label);
	caption.htmlFor = id;
	return element("div", "field", caption, input);
}

export function postTaxonomyManager(initial, { request, notify }) {
	let data = initial;
	let key = "series";
	const title = cardHeader(
		"系列、分类与标签",
		"管理写文章时可选的名称和文章关联。",
	);
	const tabs = element("div", "actions taxonomy-tabs");
	tabs.setAttribute("role", "group");
	tabs.setAttribute("aria-label", "选项类型");
	const panel = element("div", "card-body taxonomy-panel");
	const status = element("p", "help taxonomy-status");
	status.setAttribute("role", "status");
	const section = element(
		"section",
		"card taxonomy-manager",
		title,
		tabs,
		panel,
		status,
	);
	const refresh = button("刷新列表");
	title.append(refresh);
	const search = element("input");
	search.type = "search";
	const list = element("div", "taxonomy-list");
	const draftName = element("input");
	draftName.required = true;
	draftName.maxLength = 120;
	const add = button("新建系列", {
		type: "submit",
		style: "primary",
		icon: "plus",
	});
	const create = element(
		"form",
		"taxonomy-inline",
		field("新建名称", draftName, "taxonomy-new"),
		add,
	);
	const unavailable = element("p", "help");
	panel.append(
		element(
			"div",
			"taxonomy-tools",
			field("搜索名称", search, "taxonomy-search"),
			create,
		),
		unavailable,
		list,
	);
	search.addEventListener("input", () => renderList());

	for (const [id, label] of Object.entries(taxonomyLabels)) {
		const tab = button(label);
		tab.dataset.type = id;
		tab.addEventListener("click", () => {
			if (key === id) return;
			key = id;
			search.value = "";
			draftName.value = "";
			status.textContent = "";
			render();
		});
		tabs.append(tab);
	}

	function render(openName) {
		const label = taxonomyLabels[key];
		for (const tab of tabs.children)
			tab.setAttribute("aria-pressed", String(tab.dataset.type === key));
		search.placeholder = `搜索${label}`;
		add.textContent = `新建${label}`;
		unavailable.hidden = !data.warnings.length;
		unavailable.textContent = data.warnings.length
			? `以下文章的属性暂时无法读取：${data.warnings.join("、")}。`
			: "";
		renderList(openName);
	}

	function renderList(openName) {
		const query = search.value.trim().toLowerCase();
		const options = data.entries[key].filter(({ name }) =>
			name.toLowerCase().includes(query),
		);
		list.replaceChildren(
			...(options.length
				? options.map((option, index) => record(option, index, openName))
				: [element("p", "empty", query ? "没有匹配的选项。" : "还没有选项。")]),
		);
	}

	function record({ name, articles }, index, openName) {
		const summary = element(
			"summary",
			"taxonomy-summary",
			element("strong", "", name),
			element("span", "help", `${articles.length} 篇文章`),
		);
		const entry = element("details", "taxonomy-record", summary);
		entry.open = name === openName;
		const content = element("div", "taxonomy-record-content");
		entry.append(content);
		function populate() {
			if (content.childElementCount) return;
			const references = articles.map(({ name, revision }) => ({
				name,
				revision,
			}));
			const act = (action, params, activeName) =>
				mutate({ action, name, references, ...params }, activeName);
			const label = taxonomyLabels[key];
			const orderInputs = [];
			const rows = articles.map((article, rowIndex) => {
				const row = element(
					"li",
					"taxonomy-article",
					element(
						"div",
						"",
						element("strong", "", article.title),
						element(
							"small",
							"help",
							`${article.name}${article.draft ? " · 草稿" : ""}`,
						),
					),
				);
				if (key === "series") {
					const order = element("input");
					order.type = "number";
					order.step = "any";
					order.value = article.order ?? "";
					order.setAttribute("aria-label", `${article.title} 的系列顺序`);
					orderInputs[rowIndex] = order;
					row.append(order);
				}
				return row;
			});
			if (rows.length && key === "series") {
				const saveOrder = button("保存篇序", { type: "submit", icon: "save" });
				const orderForm = element(
					"form",
					"taxonomy-orders",
					help("数字越小越靠前，留空的文章排在最后。"),
					element("ul", "taxonomy-articles", ...rows),
					element("div", "actions", saveOrder),
				);
				saveOrder.disabled = true;
				const changedOrders = () =>
					articles
						.map(({ name }, i) => ({
							name,
							order: Number.isFinite(orderInputs[i].valueAsNumber)
								? orderInputs[i].valueAsNumber
								: null,
						}))
						.filter(({ order }, i) => order !== articles[i].order);
				orderForm.addEventListener("input", () => {
					saveOrder.disabled = !changedOrders().length;
				});
				orderForm.addEventListener("submit", (event) => {
					event.preventDefault();
					const orders = changedOrders();
					if (orders.length) void act("sort", { orders }, name);
				});
				content.append(orderForm);
			} else if (rows.length) {
				content.append(element("ul", "taxonomy-articles", ...rows));
			} else {
				content.append(help("还没有文章使用这个选项。"));
			}
			const rename = element("input");
			rename.required = true;
			rename.maxLength = 120;
			const renameForm = element(
				"form",
				"taxonomy-inline",
				field("新名称", rename, `taxonomy-rename-${index}`),
				button("改名", { type: "submit" }),
			);
			renameForm.addEventListener("submit", (event) => {
				event.preventDefault();
				const target = rename.value.trim();
				if (
					articles.length &&
					target &&
					target !== name &&
					!window.confirm(
						`将「${name}」改名为「${target}」，并更新上方 ${articles.length} 篇文章？`,
					)
				)
					return;
				void act("rename", { target }, target);
			});
			const operations = element("div", "taxonomy-operations", renameForm);
			const targets = data.entries[key].filter(
				(option) => option.name !== name,
			);
			if (targets.length) {
				const select = element("select");
				const placeholder = element("option", "", `选择目标${label}`);
				placeholder.value = "";
				select.required = true;
				select.append(
					placeholder,
					...targets.map(({ name }) => {
						const option = element("option", "", name);
						option.value = name;
						return option;
					}),
				);
				const mergeForm = element(
					"form",
					"taxonomy-inline",
					field("合并到", select, `taxonomy-merge-${index}`),
					button("合并", { type: "submit" }),
				);
				mergeForm.addEventListener("submit", (event) => {
					event.preventDefault();
					if (
						!window.confirm(
							`将「${name}」合并到「${select.value}」？将更新上方 ${articles.length} 篇文章。`,
						)
					)
						return;
					void act("merge", { target: select.value }, select.value);
				});
				operations.append(mergeForm);
			}
			const remove = button(articles.length ? "解除关联并删除" : "删除", {
				style: "danger",
			});
			remove.addEventListener("click", () => {
				const confirm = articles.length
					? `移除上方 ${articles.length} 篇文章中的「${name}」${key === "series" ? "及对应篇序" : ""}，然后删除这个${label}？`
					: `删除「${name}」？`;
				if (window.confirm(confirm)) void act("remove", {});
			});
			operations.append(element("div", "actions", remove));
			content.append(operations);
		}
		if (entry.open) populate();
		entry.addEventListener("toggle", () => {
			if (entry.open) populate();
		});
		return entry;
	}

	async function mutate(input, openName) {
		const saved = await run(async () => {
			const { updated } = await request("/api/post-taxonomy", {
				method: "PUT",
				json: { ...input, key, revision: data.revision },
			});
			const message = updated ? `已保存，更新 ${updated} 篇文章。` : "已保存。";
			if (input.action === "create") draftName.value = "";
			if (
				openName &&
				!openName.toLowerCase().includes(search.value.trim().toLowerCase())
			)
				search.value = "";
			try {
				data = await request("/api/post-taxonomy");
			} catch (error) {
				throw new Error(`${message}列表刷新失败，${error.message}`);
			}
			if (!section.isConnected) return;
			render(openName);
			notify(message);
			return true;
		});
		if (saved) (list.querySelector("details[open] summary") ?? search).focus();
	}
	async function run(action) {
		panel.inert = true;
		tabs.inert = true;
		refresh.disabled = true;
		status.textContent = "正在处理…";
		try {
			const result = await action();
			status.textContent = "";
			return result;
		} catch (error) {
			status.textContent = error.message;
		} finally {
			panel.inert = false;
			tabs.inert = false;
			refresh.disabled = false;
		}
	}
	create.addEventListener("submit", (event) => {
		event.preventDefault();
		const name = draftName.value.trim();
		void mutate({ action: "create", name }, name);
	});
	refresh.addEventListener(
		"click",
		() =>
			void run(async () => {
				data = await request("/api/post-taxonomy");
				render();
			}),
	);
	render();
	return section;
}
