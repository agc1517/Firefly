import {
	createLocationControl,
	createWeatherControl,
} from "./location-weather.js";
import { splitDocument } from "./markdown-editor.js";
import { createImageFieldControl } from "./media-picker.js";
import { badge, button, element, help } from "./ui.js";

export const taxonomyLabels = {
	series: "系列",
	category: "分类",
	tags: "标签",
};

function propertyField(label, control, wide = false) {
	const caption = element("label", "", label);
	caption.htmlFor = control.id;
	return element("div", wide ? "field wide" : "field", caption, control);
}

function taxonomyPicker(key, initial, options, update) {
	const label = taxonomyLabels[key];
	const multiple = key === "tags";
	const current = multiple ? initial : initial?.trim();
	let selected = multiple
		? [...new Set(current ?? [])]
		: current
			? [current]
			: [];
	const available = new Set([...options, ...selected]);
	const chosen = element("div", "taxonomy-chips");
	chosen.setAttribute("role", "status");
	const search = element("input");
	search.type = "search";
	search.id = `post-${key}-search`;
	search.placeholder = `输入${label}名称`;
	const issue = help("");
	issue.id = `${search.id}-issue`;
	issue.setAttribute("aria-live", "polite");
	search.setAttribute("aria-describedby", issue.id);
	const results = element("div", "taxonomy-results");
	const summary = element("summary", "", `选择或新建${label}`);
	const picker = element(
		"details",
		"taxonomy-picker",
		summary,
		propertyField(`搜索${label}`, search),
		issue,
		results,
	);
	picker.addEventListener("toggle", () => {
		if (picker.open) search.focus();
	});

	function refresh() {
		chosen.replaceChildren(
			...selected.map((value) => {
				const remove = button("×");
				remove.setAttribute("aria-label", `移除${label} ${value}`);
				remove.addEventListener("click", () => {
					selected = selected.filter((item) => item !== value);
					commit();
					(picker.open ? search : summary).focus();
				});
				return element("span", "taxonomy-chip", value, remove);
			}),
		);
		const query = search.value.trim();
		const matching = [...available].filter(
			(name) =>
				!selected.includes(name) &&
				name.toLowerCase().includes(query.toLowerCase()),
		);
		const controls = matching.map((value) => {
			const choose = button(value);
			choose.addEventListener("click", () => select(value));
			return choose;
		});
		if (query && !available.has(query)) {
			const create = button(`新建${label}「${query}」`, { icon: "plus" });
			create.addEventListener("click", () => select(query));
			controls.unshift(create);
		}
		results.replaceChildren(
			...(controls.length
				? controls
				: [help(query ? "没有其他匹配项。" : "输入名称即可新建。")]),
		);
	}
	function commit() {
		refresh();
		update(multiple ? selected : (selected[0] ?? ""));
	}
	function select(value) {
		if (
			!available.has(value) &&
			(value.length > 120 || /\p{Cc}/u.test(value))
		) {
			issue.textContent = "名称须为 1–120 个字符，且不能包含控制字符。";
			search.setAttribute("aria-invalid", "true");
			search.focus();
			return;
		}
		if (!selected.includes(value)) {
			available.add(value);
			selected = multiple ? [...selected, value] : [value];
		}
		search.value = "";
		issue.textContent = "";
		search.removeAttribute("aria-invalid");
		commit();
		if (multiple) search.focus();
		else {
			picker.open = false;
			summary.focus();
		}
	}
	search.addEventListener("input", () => {
		issue.textContent = "";
		search.removeAttribute("aria-invalid");
		refresh();
	});
	picker.addEventListener("keydown", (event) => {
		if (event.isComposing) return;
		if (event.key === "Escape") {
			picker.open = false;
			summary.focus();
		} else if (event.key === "Enter" && event.target === search) {
			event.preventDefault();
			if (search.value.trim()) select(search.value.trim());
		}
	});
	refresh();
	return element(
		"div",
		"field",
		element("span", "property-label", label),
		chosen,
		picker,
	);
}

export function postPropertiesEditor(
	source,
	{ request, changed, notify, restored, defaultOpen = true },
) {
	let edits = { ...restored };
	const structured = element("div", "fields post-fields");
	const raw = element("textarea", "md-metadata");
	raw.id = "post-properties-yaml";
	raw.rows = 9;
	raw.spellcheck = false;
	const rawField = propertyField("文件头原文", raw);
	rawField.hidden = true;
	const status = help("正在读取文档属性…");
	status.setAttribute("role", "status");
	const switchMode = button("编辑 YAML");
	switchMode.disabled = true;
	const summaryPills = element("span", "post-properties-pills");
	const summaryEl = element(
		"summary",
		"",
		element(
			"span",
			"post-properties-head",
			element("span", "", "文档属性"),
			summaryPills,
		),
	);
	const wrapper = element(
		"details",
		"post-properties",
		summaryEl,
		structured,
		rawField,
		element("div", "actions", switchMode),
		status,
	);
	wrapper.open = Boolean(defaultOpen || Object.keys(edits).length > 0);
	wrapper.addEventListener(
		"invalid",
		() => {
			wrapper.open = true;
		},
		true,
	);
	let values = {};
	let options = {};
	let titleInput;
	let titleEdited = Object.hasOwn(edits, "title");
	let rawMode = false;
	const inspect = (properties) =>
		request("/api/post-properties", {
			method: "POST",
			json: { content: source.value, properties },
		});

	function currentVal(key) {
		return Object.hasOwn(edits, key) ? edits[key] : values[key];
	}

	function syncSummaryPills() {
		if (rawMode) {
			summaryPills.replaceChildren(badge("YAML 模式", "subtle"));
			return;
		}
		const pills = [];
		if (currentVal("draft")) pills.push(badge("草稿", "warning"));
		else pills.push(badge("公开", "accent"));
		if (currentVal("pinned")) pills.push(badge("置顶", "accent"));
		const pub = currentVal("published");
		if (pub) pills.push(badge(pub, "subtle"));
		const cat = currentVal("category");
		if (cat) pills.push(badge(cat, "subtle"));
		const ser = currentVal("series");
		if (ser) pills.push(badge(`系列：${ser}`, "subtle"));
		const tags = currentVal("tags");
		if (Array.isArray(tags) && tags.length) {
			pills.push(badge(`${tags.length} 个标签`, "subtle"));
		}
		summaryPills.replaceChildren(...pills);
	}

	function update(key, value) {
		const initial = values[key];
		if (JSON.stringify(value) === JSON.stringify(initial)) delete edits[key];
		else edits[key] = value;
		syncSummaryPills();
		changed();
	}
	function renderFields() {
		const advanced = element("div", "fields");
		const inputs = [
			["title", "标题", "text", true],
			["description", "摘要", "textarea", true],
			["published", "发布日期", "date"],
			["updated", "更新日期", "date"],
		];
		function inputFor([key, label, type, wide]) {
			const control = element(type === "textarea" ? "textarea" : "input");
			if (control.tagName === "INPUT") control.type = type;
			control.id = `post-${key}`;
			control.value = Object.hasOwn(edits, key)
				? (edits[key] ?? "")
				: (values[key] ?? "");
			if (type === "number") control.step = "any";
			if (key === "title") titleInput = control;
			if (["title", "published"].includes(key)) control.required = true;
			control.addEventListener("input", () => {
				if (key === "title") titleEdited = true;
				update(
					key,
					type === "number"
						? Number.isFinite(control.valueAsNumber)
							? control.valueAsNumber
							: null
						: control.value,
				);
			});
			return propertyField(label, control, wide);
		}
		const order = inputFor(["seriesOrder", "系列顺序", "number"]);
		order.append(help("数字越小越靠前，可留空。"));
		const series = edits.series ?? values.series ?? "";
		order.hidden = !series.trim();
		const pickers = Object.keys(taxonomyLabels).map((key) =>
			taxonomyPicker(
				key,
				edits[key] ?? values[key],
				options[key] ?? [],
				(value) => {
					if (key === "series") {
						order.hidden = !value;
						if (
							!value &&
							(Object.hasOwn(edits, "seriesOrder") ||
								values.seriesOrder !== undefined)
						) {
							order.querySelector("input").value = "";
							update("seriesOrder", null);
						}
					}
					update(key, value);
				},
			),
		);
		const switches = element("div", "post-switches wide");
		for (const [key, label] of [
			["draft", "草稿"],
			["pinned", "置顶"],
			["comment", "允许评论"],
		]) {
			const control = element("input");
			control.type = "checkbox";
			control.checked = edits[key] ?? values[key] ?? key === "comment";
			control.addEventListener("change", () => update(key, control.checked));
			switches.append(element("label", "toggle", label, control));
		}
		const coverInput = element("input");
		coverInput.type = "text";
		coverInput.id = "post-image";
		coverInput.value = Object.hasOwn(edits, "image")
			? (edits.image ?? "")
			: (values.image ?? "");
		coverInput.placeholder =
			"可从媒体库选择、填图片网址，或填 api 使用随机封面";
		coverInput.addEventListener("input", () =>
			update("image", coverInput.value),
		);
		const coverCaption = element("label", "", "封面图片");
		coverCaption.htmlFor = coverInput.id;
		const coverField = element(
			"div",
			"field wide",
			coverCaption,
			createImageFieldControl(coverInput, { request, notify }).node,
		);

		const weatherInput = element("input");
		weatherInput.id = "post-weather";
		weatherInput.value = Object.hasOwn(edits, "weather")
			? (edits["weather"] ?? "")
			: (values.weather ?? "");
		weatherInput.addEventListener("input", () =>
			update("weather", weatherInput.value),
		);
		const weatherControl = createWeatherControl(weatherInput);
		const weatherCaption = element("label", "", "天气（可选）");
		weatherCaption.htmlFor = weatherControl.triggerId;
		const weatherField = element(
			"div",
			"field",
			weatherCaption,
			weatherControl.node,
		);

		const locationInput = element("input");
		locationInput.type = "text";
		locationInput.id = "post-location";
		locationInput.maxLength = 160;
		locationInput.value = Object.hasOwn(edits, "location")
			? (edits["location"] ?? "")
			: (values.location ?? "");
		locationInput.addEventListener("input", () =>
			update("location", locationInput.value),
		);
		const locationCaption = element("label", "", "写作地点（可选）");
		locationCaption.htmlFor = locationInput.id;
		const locationField = element(
			"div",
			"field",
			locationCaption,
			createLocationControl(locationInput, {
				request,
				notify,
				onWeatherDetected: (w) => weatherControl.setValue(w),
			}).node,
		);

		for (const input of [
			["lang", "文章语言", "text"],
			["author", "作者", "text"],
			["slug", "自定义链接路径", "text"],
			["sourceLink", "转载来源", "text"],
			["licenseName", "许可证名称", "text"],
			["licenseUrl", "许可证地址", "text"],
			["password", "文章密码", "password"],
			["passwordHint", "密码提示", "text"],
		])
			advanced.append(inputFor(input));
		structured.replaceChildren(
			...inputs.map(inputFor),
			locationField,
			weatherField,
			coverField,
			pickers[1],
			pickers[0],
			order,
			pickers[2],
			switches,
			element(
				"details",
				"post-advanced wide",
				element("summary", "", "高级属性"),
				advanced,
			),
		);
	}

	function showRaw(active) {
		rawMode = active;
		structured.hidden = active;
		for (const control of structured.querySelectorAll("input, textarea"))
			control.disabled = active;
		rawField.hidden = !active;
		switchMode.textContent = active ? "返回属性表单" : "编辑 YAML";
		if (active) {
			wrapper.open = true;
			raw.value = source.attributes;
		}
		syncSummaryPills();
	}
	raw.addEventListener("input", () => {
		titleEdited = true;
		source.setAttributes(raw.value);
		changed();
	});
	switchMode.addEventListener("click", async () => {
		switchMode.disabled = true;
		status.textContent = "";
		try {
			if (rawMode) {
				if (splitDocument(source.value).opening?.includes("+++"))
					throw new Error("TOML 文件头请在原文中编辑。");
				({ values } = await inspect());
				renderFields();
				showRaw(false);
				titleInput.focus();
			} else {
				if (Object.keys(edits).length) {
					const { content } = await inspect(edits);
					source.setAttributes(splitDocument(content).properties ?? "");
					edits = {};
				}
				showRaw(true);
				raw.focus();
			}
		} catch (error) {
			status.textContent = error.message;
		} finally {
			switchMode.disabled = false;
		}
	});
	void Promise.allSettled([
		request("/api/post-taxonomy?options"),
		inspect(),
	]).then(([taxonomy, metadata]) => {
		try {
			if (metadata.status === "rejected") throw metadata.reason;
			({ values } = metadata.value);
			if (splitDocument(source.value).opening?.includes("+++"))
				throw new Error("TOML 文件头可在原文中编辑。");
			if (taxonomy.status === "fulfilled") options = taxonomy.value;
			renderFields();
			syncSummaryPills();
			status.textContent =
				taxonomy.status === "rejected"
					? `可选项加载失败：${taxonomy.reason.message}`
					: "";
		} catch (error) {
			status.textContent = error.message;
			showRaw(true);
		} finally {
			switchMode.disabled = false;
		}
	});
	return {
		node: wrapper,
		get edits() {
			return edits;
		},
		suggestTitle(title) {
			if (rawMode || titleEdited) return;
			edits.title = title;
			if (titleInput) titleInput.value = title;
		},
	};
}
