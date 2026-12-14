import { taxonomyLabels } from "./post-properties.js";
import {
	badge,
	button,
	cardHeader,
	confirmDialog,
	element,
	help,
} from "./ui.js";

function formField(labelText, control, id) {
	control.id = id;
	const caption = element("label", "", labelText);
	caption.htmlFor = id;
	return element("div", "field", caption, control);
}

export function postTaxonomyManager(
	initial,
	{ request, notify, onOpenPost = null },
) {
	let data = initial;
	let key = "series";
	const selectedByKey = { series: "", category: "", tags: "" };

	const refresh = button("刷新列表");
	const header = cardHeader(
		"系列、分类与标签",
		"切换上方栏目查看全部名称，点击任意项即可管理关联文章。",
		refresh,
	);

	const tabs = element("div", "taxonomy-tabs");
	tabs.setAttribute("role", "group");
	tabs.setAttribute("aria-label", "选项类型");

	const createBtn = button("", { style: "primary", icon: "plus" });
	const createBtnText = element("span", "", "新建系列");
	createBtn.append(createBtnText);

	const bar = element("div", "taxonomy-bar", tabs, createBtn);
	const panel = element("div", "card-body taxonomy-panel");
	const unavailable = element("p", "help");
	const itemsWrap = element("div", "taxonomy-items");
	const detailWrap = element("div", "taxonomy-detail-slot");
	panel.append(unavailable, itemsWrap, detailWrap);

	const status = element("p", "help taxonomy-status");
	status.setAttribute("role", "status");

	const dialog = element("dialog", "photo-dialog taxonomy-dialog");
	dialog.addEventListener("click", (event) => {
		if (event.target === dialog) dialog.close();
	});

	const section = element(
		"section",
		"card taxonomy-manager",
		header,
		bar,
		panel,
		status,
		dialog,
	);

	const tabButtons = new Map();
	for (const [id, label] of Object.entries(taxonomyLabels)) {
		const countBadge = badge("0", "subtle");
		const tab = button(label);
		tab.dataset.type = id;
		tab.append(countBadge);
		tab.addEventListener("click", () => {
			if (key === id) return;
			key = id;
			status.textContent = "";
			render();
		});
		tabButtons.set(id, { tab, countBadge });
		tabs.append(tab);
	}

	createBtn.addEventListener("click", () => openCreateDialog());

	function referencesFor(articles) {
		return articles.map(({ name, revision }) => ({ name, revision }));
	}

	async function executeTaxonomyMutation(
		payload,
		nextSelectedName,
		customMessage = "",
	) {
		const { updated, created } = await request("/api/post-taxonomy", {
			method: "PUT",
			json: { ...payload, key, revision: data.revision },
		});
		const label = taxonomyLabels[key];
		const message =
			customMessage ||
			(created > 1
				? `已新建 ${created} 个${label}。`
				: updated
					? `已保存，同步更新 ${updated} 篇文章。`
					: "已保存。");
		try {
			data = await request("/api/post-taxonomy");
		} catch (error) {
			throw new Error(`${message}列表刷新失败：${error.message}`);
		}
		if (nextSelectedName !== undefined) {
			selectedByKey[key] = nextSelectedName;
		}
		if (section.isConnected) {
			render();
			notify(message);
		}
	}

	async function runInline(action) {
		panel.inert = true;
		bar.inert = true;
		refresh.disabled = true;
		status.textContent = "正在处理…";
		try {
			await action();
			status.textContent = "";
		} catch (error) {
			status.textContent = error.message;
		} finally {
			panel.inert = false;
			bar.inert = false;
			refresh.disabled = false;
		}
	}

	function mountDialog(titleText, formNode, initialFocus) {
		const closeBtn = button("关闭");
		closeBtn.addEventListener("click", () => dialog.close());
		const head = element(
			"div",
			"media-picker-head",
			element("h3", "", titleText),
			closeBtn,
		);
		dialog.replaceChildren(head, formNode);
		dialog.showModal();
		initialFocus?.focus();
	}

	function openCreateDialog() {
		const label = taxonomyLabels[key];
		const isSeries = key === "series";
		const nameInput = element("input");
		nameInput.type = "text";
		nameInput.maxLength = isSeries ? 120 : 2000;
		nameInput.placeholder = isSeries
			? "例如：Go 学习笔记"
			: `输入${label}名称，按回车或用逗号分隔可添加多个`;

		const descInput = element("textarea", "short-textarea");
		descInput.rows = 3;
		descInput.maxLength = 1000;
		descInput.placeholder = "选填：简要介绍该系列的主题，留空则前台不显示简介";

		const pendingNames = [];
		const chipsWrap = element("div", "taxonomy-chips");

		const errorBox = element("p", "form-error");
		errorBox.setAttribute("role", "alert");
		errorBox.hidden = true;

		const cancelBtn = button("取消");
		cancelBtn.addEventListener("click", () => dialog.close());
		const submitBtn = button("", {
			type: "submit",
			style: "primary",
			icon: "plus",
		});
		const submitText = element("span", "", `新建${label}`);
		submitBtn.append(submitText);

		const splitBatchTokens = (raw) =>
			raw
				.split(/[\r\n,，]+/)
				.map((item) => item.trim())
				.filter(Boolean);

		function updateSubmitText() {
			if (isSeries) return;
			const typedCount = splitBatchTokens(nameInput.value).filter(
				(item) => !pendingNames.includes(item),
			).length;
			const total = pendingNames.length + typedCount;
			submitText.textContent =
				total > 1 ? `新建 ${total} 个${label}` : `新建${label}`;
		}

		function renderPendingChips() {
			chipsWrap.replaceChildren(
				...pendingNames.map((value) => {
					const removeChip = button("×");
					removeChip.setAttribute("aria-label", `移除待新建${label} ${value}`);
					removeChip.addEventListener("click", () => {
						const idx = pendingNames.indexOf(value);
						if (idx >= 0) pendingNames.splice(idx, 1);
						renderPendingChips();
						updateSubmitText();
						nameInput.focus();
					});
					return element("span", "taxonomy-chip", value, removeChip);
				}),
			);
			updateSubmitText();
		}

		function pushFromInput() {
			const tokens = splitBatchTokens(nameInput.value);
			if (!tokens.length) return false;
			for (const token of tokens) {
				if (token.length > 120 || /\p{Cc}/u.test(token)) {
					errorBox.textContent = `「${token.slice(0, 24)}」长度需在 1–120 个字符以内，且不能含控制字符。`;
					errorBox.hidden = false;
					nameInput.focus();
					return false;
				}
				if (!pendingNames.includes(token)) pendingNames.push(token);
			}
			errorBox.hidden = true;
			nameInput.value = "";
			renderPendingChips();
			return true;
		}

		let nameFieldNode;
		if (isSeries) {
			nameInput.required = true;
			nameFieldNode = formField(
				`${label}名称`,
				nameInput,
				"taxonomy-dialog-name",
			);
		} else {
			nameInput.id = "taxonomy-dialog-name";
			const caption = element("label", "", `${label}名称（支持添加多个）`);
			caption.htmlFor = nameInput.id;
			const addOneBtn = button("添加", { icon: "plus" });
			addOneBtn.addEventListener("click", () => {
				pushFromInput();
				nameInput.focus();
			});
			nameInput.addEventListener("keydown", (event) => {
				if (event.isComposing) return;
				if (event.key === "Enter") {
					if (nameInput.value.trim()) {
						event.preventDefault();
						pushFromInput();
					}
				}
			});
			nameInput.addEventListener("paste", (event) => {
				const pasted = event.clipboardData?.getData("text") ?? "";
				if (/[\r\n,，]/.test(pasted)) {
					event.preventDefault();
					nameInput.value = `${nameInput.value}${nameInput.value ? "," : ""}${pasted}`;
					pushFromInput();
				}
			});
			nameInput.addEventListener("input", () => updateSubmitText());
			nameFieldNode = element(
				"div",
				"field",
				caption,
				element("div", "taxonomy-batch-row", nameInput, addOneBtn),
				chipsWrap,
				help(
					`输入后按回车、点击「添加」或使用逗号分隔，可一次创建多个${label}。`,
				),
			);
		}

		const form = element(
			"form",
			"taxonomy-dialog-form",
			nameFieldNode,
			...(isSeries
				? [
						formField(
							"系列简介（选填）",
							descInput,
							"taxonomy-dialog-description",
						),
					]
				: []),
			errorBox,
			element("div", "actions taxonomy-dialog-actions", cancelBtn, submitBtn),
		);

		form.addEventListener("submit", async (event) => {
			event.preventDefault();
			if (isSeries) {
				const name = nameInput.value.trim();
				if (!name) return;
				errorBox.hidden = true;
				submitBtn.disabled = true;
				cancelBtn.disabled = true;
				try {
					await executeTaxonomyMutation(
						{
							action: "create",
							name,
							description: descInput.value.trim(),
						},
						name,
						`已新建系列「${name}」。`,
					);
					dialog.close();
				} catch (error) {
					errorBox.textContent = error.message;
					errorBox.hidden = false;
				} finally {
					submitBtn.disabled = false;
					cancelBtn.disabled = false;
				}
				return;
			}

			if (nameInput.value.trim() && !pushFromInput()) return;
			if (!pendingNames.length) {
				errorBox.textContent = `请至少输入一个${label}名称。`;
				errorBox.hidden = false;
				nameInput.focus();
				return;
			}
			errorBox.hidden = true;
			submitBtn.disabled = true;
			cancelBtn.disabled = true;
			try {
				const batch = [...pendingNames];
				await executeTaxonomyMutation(
					{
						action: "create",
						names: batch,
					},
					batch[0],
					batch.length === 1
						? `已新建${label}「${batch[0]}」。`
						: `已批量新建 ${batch.length} 个${label}。`,
				);
				dialog.close();
			} catch (error) {
				errorBox.textContent = error.message;
				errorBox.hidden = false;
			} finally {
				submitBtn.disabled = false;
				cancelBtn.disabled = false;
			}
		});

		mountDialog(`新建${label}`, form, nameInput);
	}

	function openEditDialog(option) {
		const label = taxonomyLabels[key];
		const isSeries = key === "series";
		const nameInput = element("input");
		nameInput.type = "text";
		nameInput.required = true;
		nameInput.maxLength = 120;
		nameInput.value = option.name;

		const descInput = element("textarea", "short-textarea");
		descInput.rows = 3;
		descInput.maxLength = 1000;
		descInput.value = option.description ?? "";
		descInput.placeholder = "选填：简要介绍该系列的主题，留空则前台不显示简介";

		const errorBox = element("p", "form-error");
		errorBox.setAttribute("role", "alert");
		errorBox.hidden = true;

		const cancelBtn = button("取消");
		cancelBtn.addEventListener("click", () => dialog.close());
		const submitBtn = button("保存修改", {
			type: "submit",
			style: "primary",
			icon: "save",
		});

		const form = element(
			"form",
			"taxonomy-dialog-form",
			formField(`${label}名称`, nameInput, "taxonomy-edit-name"),
			...(isSeries
				? [
						formField(
							"系列简介（选填）",
							descInput,
							"taxonomy-edit-description",
						),
					]
				: []),
			errorBox,
			element("div", "actions taxonomy-dialog-actions", cancelBtn, submitBtn),
		);

		form.addEventListener("submit", async (event) => {
			event.preventDefault();
			const nextName = nameInput.value.trim();
			const nextDesc = descInput.value.trim();
			if (!nextName) return;
			const nameChanged = nextName !== option.name;
			const descChanged = isSeries && nextDesc !== (option.description ?? "");
			if (!nameChanged && !descChanged) {
				dialog.close();
				return;
			}
			if (
				nameChanged &&
				option.articles.length &&
				!(await confirmDialog(
					`将「${option.name}」改名为「${nextName}」，并同步更新关联的 ${option.articles.length} 篇文章？`,
					{
						title: `重命名${label}`,
						confirmLabel: "改名并同步",
					},
				))
			) {
				return;
			}
			errorBox.hidden = true;
			submitBtn.disabled = true;
			cancelBtn.disabled = true;
			try {
				if (nameChanged) {
					await executeTaxonomyMutation(
						{
							action: "rename",
							name: option.name,
							target: nextName,
							references: referencesFor(option.articles),
							...(isSeries && { description: nextDesc }),
						},
						nextName,
					);
				} else {
					await executeTaxonomyMutation(
						{
							action: "describe",
							name: option.name,
							description: nextDesc,
						},
						option.name,
					);
				}
				dialog.close();
			} catch (error) {
				errorBox.textContent = error.message;
				errorBox.hidden = false;
			} finally {
				submitBtn.disabled = false;
				cancelBtn.disabled = false;
			}
		});

		mountDialog(isSeries ? "编辑系列" : `重命名${label}`, form, nameInput);
	}

	function openMergeDialog(option, targets) {
		const label = taxonomyLabels[key];
		const select = element("select");
		select.required = true;
		const placeholder = element("option", "", `请选择目标${label}`);
		placeholder.value = "";
		select.append(
			placeholder,
			...targets.map((item) => {
				const opt = element(
					"option",
					"",
					`${item.name}（${item.articles.length} 篇）`,
				);
				opt.value = item.name;
				return opt;
			}),
		);

		const errorBox = element("p", "form-error");
		errorBox.setAttribute("role", "alert");
		errorBox.hidden = true;

		const cancelBtn = button("取消");
		cancelBtn.addEventListener("click", () => dialog.close());
		const submitBtn = button("确认合并", { type: "submit", style: "primary" });

		const form = element(
			"form",
			"taxonomy-dialog-form",
			help(
				option.articles.length
					? `将「${option.name}」下的 ${option.articles.length} 篇文章合并至目标${label}，并移除「${option.name}」。`
					: `移除「${option.name}」并保留目标${label}。`,
			),
			formField(`目标${label}`, select, "taxonomy-merge-target"),
			errorBox,
			element("div", "actions taxonomy-dialog-actions", cancelBtn, submitBtn),
		);

		form.addEventListener("submit", async (event) => {
			event.preventDefault();
			const target = select.value;
			if (!target) return;
			errorBox.hidden = true;
			submitBtn.disabled = true;
			cancelBtn.disabled = true;
			try {
				await executeTaxonomyMutation(
					{
						action: "merge",
						name: option.name,
						target,
						references: referencesFor(option.articles),
					},
					target,
				);
				dialog.close();
			} catch (error) {
				errorBox.textContent = error.message;
				errorBox.hidden = false;
			} finally {
				submitBtn.disabled = false;
				cancelBtn.disabled = false;
			}
		});

		mountDialog(`合并${label}`, form, select);
	}

	function buildDetailPanel(option, allOptions) {
		const label = taxonomyLabels[key];
		const isSeries = key === "series";
		const { name, articles, description = "" } = option;

		const editBtn = button(isSeries ? "编辑系列" : "改名");
		editBtn.addEventListener("click", () => openEditDialog(option));

		const targets = allOptions.filter((item) => item.name !== name);
		const mergeBtn = targets.length ? button("合并到…") : null;
		mergeBtn?.addEventListener("click", () => openMergeDialog(option, targets));

		const removeBtn = button(articles.length ? "解除关联并删除" : "删除", {
			style: "danger",
		});
		removeBtn.addEventListener("click", async () => {
			const promptText = articles.length
				? `移除下方 ${articles.length} 篇文章中的「${name}」${isSeries ? "及对应篇序" : ""}，并删除这个${label}？`
				: `确认删除${label}「${name}」？`;
			if (
				!(await confirmDialog(promptText, {
					title: `删除${label}`,
					confirmLabel: articles.length ? "解除关联并删除" : "确认删除",
					danger: true,
				}))
			)
				return;
			void runInline(() =>
				executeTaxonomyMutation(
					{
						action: "remove",
						name,
						references: referencesFor(articles),
					},
					"",
				),
			);
		});

		const headCopy = element(
			"div",
			"taxonomy-detail-copy",
			element(
				"div",
				"taxonomy-detail-title",
				element("h3", "", name),
				badge(`${articles.length} 篇文章`, "accent"),
			),
		);
		if (isSeries) {
			headCopy.append(
				description
					? element("p", "taxonomy-detail-desc", description)
					: help("暂无系列简介，点击右侧「编辑系列」可补充简介。"),
			);
		}

		const detailHead = element(
			"div",
			"taxonomy-detail-head",
			headCopy,
			element(
				"div",
				"actions",
				editBtn,
				...(mergeBtn ? [mergeBtn] : []),
				removeBtn,
			),
		);

		const detail = element("div", "taxonomy-detail", detailHead);

		if (!articles.length) {
			detail.append(
				element(
					"p",
					"help taxonomy-empty-articles",
					`当前${label}下还没有关联文章。可在文章编辑器的「文档属性」中选择「${name}」。`,
				),
			);
			return detail;
		}

		const orderInputs = [];
		const rows = articles.map((article, idx) => {
			const metaParts = [article.name];
			const info = element(
				"div",
				"taxonomy-article-main",
				element("span", "taxonomy-article-index", String(idx + 1)),
				element(
					"div",
					"taxonomy-article-text",
					element("strong", "", article.title),
					element(
						"small",
						"file-submeta",
						metaParts.join(" · "),
						...(article.draft ? [badge("草稿", "warning")] : []),
					),
				),
			);
			const controls = element("div", "taxonomy-article-controls");
			if (isSeries) {
				const order = element("input");
				order.type = "number";
				order.step = "any";
				order.placeholder = "篇序";
				order.value = article.order ?? "";
				order.setAttribute("aria-label", `${article.title} 的系列顺序`);
				orderInputs[idx] = order;
				controls.append(order);
			}
			if (onOpenPost) {
				const openBtn = button("编辑文章");
				openBtn.addEventListener("click", () => onOpenPost(article.name));
				controls.append(openBtn);
			}
			return element("li", "taxonomy-article", info, controls);
		});

		if (isSeries) {
			const saveOrder = button("保存篇序", {
				type: "submit",
				style: "primary",
				icon: "save",
			});
			saveOrder.disabled = true;
			const changedOrders = () =>
				articles
					.map((item, idx) => ({
						name: item.name,
						order: Number.isFinite(orderInputs[idx].valueAsNumber)
							? orderInputs[idx].valueAsNumber
							: null,
					}))
					.filter(({ order }, idx) => order !== articles[idx].order);

			const orderForm = element(
				"form",
				"taxonomy-orders",
				element("ul", "taxonomy-articles", ...rows),
				element(
					"div",
					"taxonomy-orders-foot",
					help("右侧数字为系列篇序（越小越靠前，留空排在最后）。"),
					saveOrder,
				),
			);
			orderForm.addEventListener("input", () => {
				saveOrder.disabled = !changedOrders().length;
			});
			orderForm.addEventListener("submit", (event) => {
				event.preventDefault();
				const orders = changedOrders();
				if (!orders.length) return;
				void runInline(() =>
					executeTaxonomyMutation(
						{
							action: "sort",
							name,
							references: referencesFor(articles),
							orders,
						},
						name,
					),
				);
			});
			detail.append(orderForm);
		} else {
			detail.append(element("ul", "taxonomy-articles", ...rows));
		}

		return detail;
	}

	function render() {
		const label = taxonomyLabels[key];
		for (const [id, { tab, countBadge }] of tabButtons) {
			tab.setAttribute("aria-pressed", String(id === key));
			countBadge.textContent = String(data.entries[id]?.length ?? 0);
		}
		createBtnText.textContent = `新建${label}`;

		unavailable.hidden = !data.warnings.length;
		unavailable.textContent = data.warnings.length
			? `以下文章的属性暂时无法读取：${data.warnings.join("、")}。`
			: "";

		const options = data.entries[key] ?? [];
		const activeName = selectedByKey[key];
		const activeOption =
			options.find((item) => item.name === activeName) ?? null;
		if (activeName && !activeOption) {
			selectedByKey[key] = "";
		}

		if (!options.length) {
			itemsWrap.replaceChildren(
				element(
					"p",
					"empty",
					`还没有${label}，点击右上方「新建${label}」即可创建。`,
				),
			);
			detailWrap.replaceChildren();
			return;
		}

		const pills = options.map((option) => {
			const selected = option.name === selectedByKey[key];
			const pill = element(
				"button",
				"taxonomy-item-pill",
				element("span", "taxonomy-item-name", option.name),
				element("span", "taxonomy-item-count", String(option.articles.length)),
			);
			pill.type = "button";
			pill.setAttribute("aria-pressed", String(selected));
			if (key === "series" && option.description) {
				pill.title = option.description;
			}
			pill.addEventListener("click", () => {
				selectedByKey[key] = selected ? "" : option.name;
				render();
			});
			return pill;
		});
		itemsWrap.replaceChildren(...pills);

		if (activeOption) {
			detailWrap.replaceChildren(buildDetailPanel(activeOption, options));
		} else {
			detailWrap.replaceChildren(
				element(
					"p",
					"taxonomy-hint",
					`点击上方任意${label}名称，即可在下方查看关联文章${key === "series" ? "、调整篇序或编辑系列简介" : "或执行改名与合并"}。`,
				),
			);
		}
	}

	refresh.addEventListener("click", () => {
		void runInline(async () => {
			data = await request("/api/post-taxonomy");
			render();
		});
	});

	render();
	return section;
}
