import { badge, button, element, help } from "./ui.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const RECENT_STORAGE_KEY = "firefly-admin-recent-locations";

const POPULAR_CITIES = [
	"北京",
	"上海",
	"广州",
	"深圳",
	"杭州",
	"成都",
	"南京",
	"武汉",
	"西安",
	"重庆",
	"苏州",
	"厦门",
	"长沙",
	"青岛",
	"大理",
	"香港",
	"东京",
];

export const WEATHER_PRESETS = [
	{
		id: "sunny",
		label: "晴",
		aliases: ["晴", "晴天", "晴朗", "大晴天", "sun", "clear"],
		paths: [
			"M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
			"M12 2.5v2.2M12 19.3v2.2M4.93 4.93l1.56 1.56M17.51 17.51l1.56 1.56M2.5 12h2.2M19.3 12h2.2M4.93 19.07l1.56-1.56M17.51 6.49l1.56-1.56",
		],
	},
	{
		id: "partly-cloudy",
		label: "多云",
		aliases: ["多云", "晴间多云", "少云", "partly_cloudy"],
		paths: [
			"M10 4.2v1.6M4.9 6.3l1.1 1.1M3.2 11h1.6M13.5 7.5a3.5 3.5 0 0 0-6.4 1.9",
			"M8.5 19h8.3a3.7 3.7 0 0 0 .4-7.38A5 5 0 0 0 7.6 10.3 3.8 3.8 0 0 0 8.5 19Z",
		],
	},
	{
		id: "cloudy",
		label: "阴",
		aliases: ["阴", "阴天", "overcast"],
		paths: [
			"M6.8 18.5h10.4a4.3 4.3 0 0 0 .5-8.57A5.8 5.8 0 0 0 6.5 8.6a4.5 4.5 0 0 0 .3 9.9Z",
		],
	},
	{
		id: "light-rain",
		label: "小雨",
		aliases: ["小雨", "阵雨", "毛毛雨", "细雨", "微雨", "rain", "drizzle"],
		paths: [
			"M6.8 15.2h10.2a3.8 3.8 0 0 0 .4-7.58A5.2 5.2 0 0 0 7.2 6.5a4 4 0 0 0-.4 8.7Z",
			"M9 18l-1 2.5M13 18l-1 2.5M17 18l-1 2.5",
		],
	},
	{
		id: "heavy-rain",
		label: "大雨",
		aliases: ["大雨", "中雨", "暴雨", "倾盆大雨"],
		paths: [
			"M6.8 14.5h10.2a3.8 3.8 0 0 0 .4-7.58A5.2 5.2 0 0 0 7.2 5.8a4 4 0 0 0-.4 8.7Z",
			"M8.5 17.2 6.8 21.2M12.5 17.2l-1.7 4M16.5 17.2l-1.7 4",
		],
	},
	{
		id: "thunderstorm",
		label: "雷阵雨",
		aliases: ["雷阵雨", "雷雨", "暴风雨", "打雷", "thunder"],
		paths: [
			"M6.8 14.8h10.2a3.8 3.8 0 0 0 .4-7.58A5.2 5.2 0 0 0 7.2 6.1a4 4 0 0 0-.4 8.7Z",
			"M13 15.2 10.2 19h3.1l-1.1 3.2",
		],
	},
	{
		id: "snow",
		label: "雪",
		aliases: ["雪", "小雪", "中雪", "大雪", "暴雪", "雨夹雪", "snowy"],
		paths: [
			"M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9",
			"M9.8 4.8 12 7l2.2-2.2M9.8 19.2 12 17l2.2 2.2",
		],
	},
	{
		id: "fog",
		label: "雾",
		aliases: ["雾", "薄雾", "大雾", "霾", "雾霾", "mist", "haze"],
		paths: ["M4 9h16M6 13h14M4 17h12M8 5h8"],
	},
	{
		id: "windy",
		label: "有风",
		aliases: ["有风", "微风", "大风", "狂风", "台风", "wind"],
		paths: [
			"M3 8.5h11.5a2.5 2.5 0 1 0-2.3-3.5",
			"M3 12.5h15a2.5 2.5 0 1 1-2.3 3.5",
			"M3 16.5h7.5a2 2 0 1 1-1.8 2.8",
		],
	},
	{
		id: "clear-night",
		label: "晴夜",
		aliases: ["晴夜", "夜晚", "月夜", "星空", "night"],
		paths: [
			"M19.5 14.5A7.8 7.8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z",
			"M17.5 4.5v2.4M16.3 5.7h2.4",
		],
	},
	{
		id: "rainbow",
		label: "彩虹",
		aliases: ["彩虹", "雨后彩虹"],
		paths: [
			"M3 17a9 9 0 0 1 18 0",
			"M6.2 17a5.8 5.8 0 0 1 11.6 0",
			"M9.4 17a2.6 2.6 0 0 1 5.2 0",
		],
	},
	{
		id: "frost",
		label: "严寒",
		aliases: ["严寒", "降温", "寒冷", "霜冻", "结冰", "cold"],
		paths: [
			"M12 14.5V5a2 2 0 1 0-4 0v9.5a4 4 0 1 0 4 0Z",
			"M10 17.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2ZM16 6h4M18 4v4M16.5 11.5h3",
		],
	},
];

const presetById = new Map(WEATHER_PRESETS.map((item) => [item.id, item]));
const presetByAlias = new Map();
for (const preset of WEATHER_PRESETS) {
	presetByAlias.set(preset.id.toLowerCase(), preset);
	presetByAlias.set(preset.label.toLowerCase(), preset);
	for (const alias of preset.aliases) {
		presetByAlias.set(alias.toLowerCase(), preset);
	}
}

export function resolveWeather(raw) {
	const value = typeof raw === "string" ? raw.trim() : "";
	if (!value) return null;
	const exact = presetById.get(value) ?? presetByAlias.get(value.toLowerCase());
	if (exact) {
		return { id: exact.id, label: exact.label, paths: exact.paths };
	}
	const matched = WEATHER_PRESETS.find(
		(preset) =>
			value.includes(preset.label) ||
			preset.aliases.some((alias) => value.toLowerCase().includes(alias)),
	);
	const fallback = matched ?? presetById.get("partly-cloudy");
	return { id: fallback.id, label: value, paths: fallback.paths };
}

function makeSvgIcon(paths, className = "icon") {
	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("class", className);
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("aria-hidden", "true");
	for (const d of paths) {
		const path = document.createElementNS(SVG_NS, "path");
		path.setAttribute("d", d);
		svg.append(path);
	}
	return svg;
}

export function weatherSvg(rawOrId, className = "icon") {
	const resolved = resolveWeather(rawOrId) ?? presetById.get("partly-cloudy");
	return makeSvgIcon(resolved.paths, className);
}

export function locationPinSvg(className = "icon") {
	return makeSvgIcon(
		[
			"M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 1 1 13 0c0 5.4-6.5 11-6.5 11Z",
			"M12 12.3a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6Z",
		],
		className,
	);
}

function readLocalRecentLocations() {
	try {
		const parsed = JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY) || "[]");
		return Array.isArray(parsed)
			? parsed.filter((x) => typeof x === "string" && x.trim())
			: [];
	} catch {
		return [];
	}
}

function rememberLocation(place) {
	const clean = typeof place === "string" ? place.trim() : "";
	if (!clean) return;
	try {
		const next = [
			clean,
			...readLocalRecentLocations().filter((item) => item !== clean),
		].slice(0, 12);
		localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
	} catch {
		// Ignore storage quota / privacy mode errors.
	}
}

export function createWeatherControl(input) {
	const triggerId = input.id || "";
	input.type = "hidden";
	if (triggerId) input.removeAttribute("id");
	const triggerIconWrap = element("span", "weather-trigger-icon");
	const triggerLabel = element("span", "weather-trigger-label");
	const trigger = element(
		"button",
		"button weather-trigger",
		triggerIconWrap,
		triggerLabel,
	);
	trigger.type = "button";
	if (triggerId) trigger.id = triggerId;

	const clearBtn = button("清除");
	clearBtn.classList.add("weather-clear-btn");

	function syncDisplay() {
		const resolved = resolveWeather(input.value);
		trigger.disabled = input.disabled;
		clearBtn.disabled = input.disabled;
		if (resolved) {
			triggerIconWrap.replaceChildren(weatherSvg(resolved.id, "icon"));
			triggerLabel.textContent = resolved.label;
			trigger.dataset.selected = "true";
			clearBtn.hidden = false;
		} else {
			triggerIconWrap.replaceChildren(weatherSvg("partly-cloudy", "icon"));
			triggerLabel.textContent = "选择天气图标…";
			trigger.dataset.selected = "false";
			clearBtn.hidden = true;
		}
	}

	function setValue(nextValue, fireEvent = true) {
		if (input.disabled) return;
		const normalized = String(nextValue ?? "").trim();
		if (input.value === normalized) {
			syncDisplay();
			return;
		}
		input.value = normalized;
		syncDisplay();
		if (fireEvent) {
			input.dispatchEvent(new Event("input", { bubbles: true }));
			input.dispatchEvent(new Event("change", { bubbles: true }));
		}
	}

	clearBtn.addEventListener("click", () => {
		if (input.disabled) return;
		setValue("");
	});

	trigger.addEventListener("click", () => {
		if (input.disabled) return;
		openWeatherPicker({
			currentValue: input.value,
			onSelect: (val) => setValue(val),
		});
	});

	input.addEventListener("input", syncDisplay);
	syncDisplay();

	return {
		node: element("div", "weather-field-control", input, trigger, clearBtn),
		setValue,
		triggerId,
	};
}

export function openWeatherPicker({ currentValue = "", onSelect }) {
	const dialog = element("dialog", "photo-dialog weather-picker-dialog");
	dialog.setAttribute("aria-label", "选择天气图标");
	const closeBtn = button("关闭");
	const clearBtn = button("不显示天气");
	const currentResolved = resolveWeather(currentValue);

	let closed = false;
	function teardown() {
		if (closed) return;
		closed = true;
		if (dialog.open) dialog.close();
		dialog.remove();
	}

	function choose(val) {
		onSelect(val);
		teardown();
	}

	const grid = element(
		"div",
		"weather-picker-grid",
		...WEATHER_PRESETS.map((preset) => {
			const isActive =
				currentResolved?.id === preset.id &&
				(currentValue === preset.id || currentValue === preset.label);
			const card = element(
				"button",
				"weather-picker-item",
				weatherSvg(preset.id, "icon weather-picker-svg"),
				element("strong", "", preset.label),
			);
			card.type = "button";
			card.setAttribute("aria-pressed", String(isActive));
			card.addEventListener("click", () => choose(preset.id));
			return card;
		}),
	);

	const customInput = element("input");
	customInput.type = "text";
	customInput.maxLength = 40;
	customInput.placeholder = "自定义天气文案，如：阵雨转晴 · 22°C";
	if (
		currentValue &&
		!WEATHER_PRESETS.some(
			(p) => p.id === currentValue || p.label === currentValue,
		)
	) {
		customInput.value = currentValue;
	}
	const applyCustomBtn = button("应用", { type: "submit" });
	const customForm = element(
		"form",
		"weather-custom-form",
		customInput,
		applyCustomBtn,
	);
	customForm.addEventListener("submit", (event) => {
		event.preventDefault();
		choose(customInput.value.trim());
	});

	clearBtn.addEventListener("click", () => choose(""));
	closeBtn.addEventListener("click", teardown);
	dialog.addEventListener("close", teardown);
	dialog.addEventListener("click", (event) => {
		if (event.target === dialog) teardown();
	});

	dialog.append(
		element(
			"div",
			"media-picker-head",
			element("h3", "", "选择天气与图标"),
			element("div", "actions", clearBtn, closeBtn),
		),
		grid,
		element(
			"div",
			"field weather-custom-field",
			element("label", "", "或输入自定义天气描述（自动匹配图标）"),
			customForm,
		),
	);
	document.body.append(dialog);
	dialog.showModal();
}

export function createLocationControl(
	input,
	{ request, notify, onWeatherDetected = null },
) {
	if (!input.placeholder) {
		input.placeholder = "可手动输入，或点击右侧定位 / 选择";
	}
	const pinBadge = element("span", "location-pin-badge", locationPinSvg());
	const pickBtn = button("定位 / 选择");
	pickBtn.prepend(locationPinSvg());
	pickBtn.disabled = input.disabled;

	pickBtn.addEventListener("click", () => {
		if (input.disabled) return;
		openLocationPicker({
			request,
			currentValue: input.value,
			onSelect(place, detectedWeather) {
				rememberLocation(place);
				input.value = place;
				input.dispatchEvent(new Event("input", { bubbles: true }));
				input.dispatchEvent(new Event("change", { bubbles: true }));
				if (detectedWeather && onWeatherDetected) {
					onWeatherDetected(detectedWeather);
					const resolved = resolveWeather(detectedWeather);
					notify?.(
						`已填入地点「${place}」${resolved ? `并同步天气「${resolved.label}」` : ""}。`,
					);
				}
			},
			onWeatherOnly(detectedWeather) {
				if (detectedWeather && onWeatherDetected) {
					onWeatherDetected(detectedWeather);
					const resolved = resolveWeather(detectedWeather);
					notify?.(`已同步当前天气「${resolved?.label || detectedWeather}」。`);
				}
			},
		});
	});

	input.addEventListener("change", () => {
		if (input.value.trim()) rememberLocation(input.value.trim());
	});

	return {
		node: element("div", "location-field-control", pinBadge, input, pickBtn),
	};
}

export function openLocationPicker({
	request,
	currentValue = "",
	onSelect,
	onWeatherOnly = null,
}) {
	const dialog = element("dialog", "photo-dialog location-picker-dialog");
	dialog.setAttribute("aria-label", "定位与地点选择");
	const closeBtn = button("关闭");
	const clearBtn = button("清空地点");
	clearBtn.hidden = !currentValue.trim();

	let closed = false;
	let detectedWeatherKey = "";
	const syncWeatherCheck = element("input");
	syncWeatherCheck.type = "checkbox";
	syncWeatherCheck.checked = true;

	function teardown() {
		if (closed) return;
		closed = true;
		if (dialog.open) dialog.close();
		dialog.remove();
	}

	function choose(place, withWeather = false) {
		onSelect(
			place,
			withWeather && syncWeatherCheck.checked ? detectedWeatherKey : "",
		);
		teardown();
	}

	const locateBtn = button("获取当前定位与实时天气", { style: "primary" });
	locateBtn.prepend(locationPinSvg());
	const networkBtn = button("按网络估算城市");
	const locateStatus = help(
		"选择后地点和天气会显示在博客。浏览器定位使用约一公里精度查询地点与天气，网络定位会向 ipwho.is 查询当前网络的城市。",
	);
	locateStatus.setAttribute("role", "status");
	const detectedWrap = element("div", "location-detected-box");
	detectedWrap.hidden = true;

	function renderDetectedResult(data) {
		detectedWrap.replaceChildren();
		const candidates = data?.candidates ?? [];
		const wInfo = data?.weatherInfo;
		detectedWeatherKey = wInfo?.weather ?? "";

		if (detectedWeatherKey) {
			const resolved = resolveWeather(detectedWeatherKey);
			const tempText =
				wInfo.temperature !== null && wInfo.temperature !== undefined
					? ` ${wInfo.temperature}°C`
					: "";
			const weatherOnlyBtn = button("仅填入此天气");
			weatherOnlyBtn.addEventListener("click", () => {
				onWeatherOnly?.(detectedWeatherKey);
				teardown();
			});
			const syncToggle = element(
				"label",
				"location-weather-sync",
				syncWeatherCheck,
				element("span", "", "选地点时同步填入天气"),
			);
			detectedWrap.append(
				element(
					"div",
					"location-weather-banner",
					element(
						"span",
						"location-weather-summary",
						weatherSvg(detectedWeatherKey),
						element(
							"strong",
							"",
							`当地实时天气：${resolved?.label || ""}${tempText}`,
						),
					),
					element("div", "actions", syncToggle, weatherOnlyBtn),
				),
			);
		}

		if (candidates.length) {
			const pills = element(
				"div",
				"location-pill-list",
				...candidates.map((place) => {
					const pill = button(place);
					pill.prepend(locationPinSvg());
					pill.addEventListener("click", () => choose(place, true));
					return pill;
				}),
			);
			detectedWrap.append(help("点击候选地点即可填入。"), pills);
		}
		detectedWrap.hidden = !detectedWrap.childElementCount;
	}

	function requestBrowserCoords() {
		return new Promise((resolve, reject) => {
			if (!navigator.geolocation) {
				reject(new Error("浏览器不支持定位"));
				return;
			}
			navigator.geolocation.getCurrentPosition(
				(pos) =>
					resolve({
						lat: pos.coords.latitude,
						lon: pos.coords.longitude,
					}),
				(err) => reject(err),
				{ enableHighAccuracy: false, timeout: 5500, maximumAge: 180_000 },
			);
		});
	}

	async function requestNetworkCoords() {
		const response = await fetch("https://ipwho.is/", {
			credentials: "omit",
			signal: AbortSignal.timeout(4500),
		});
		if (!response.ok) throw new Error("网络定位暂时不可用。");
		const data = await response.json();
		if (
			data?.success === false ||
			!Number.isFinite(data?.latitude) ||
			!Number.isFinite(data?.longitude)
		)
			throw new Error("未能通过当前网络识别城市。");
		return { lat: data.latitude, lon: data.longitude, city: data.city };
	}

	async function locate(getCoords) {
		locateBtn.disabled = true;
		networkBtn.disabled = true;
		locateStatus.textContent = "正在获取当前位置与当地天气…";
		detectedWrap.hidden = true;
		try {
			const coords = await getCoords();
			if (closed) return;
			const data = await request(
				`/api/location-lookup?${new URLSearchParams({
					lat: coords.lat.toFixed(2),
					lon: coords.lon.toFixed(2),
				})}`,
			);
			if (closed) return;
			if (!data.candidates?.length && coords.city)
				data.candidates = [coords.city];
			locateStatus.textContent = data.candidates?.length
				? "定位完成，请选择地点。"
				: "未找到地点名称，可以搜索或手动输入。";
			renderDetectedResult(data);
		} catch (error) {
			if (!closed)
				locateStatus.textContent =
					error?.code === 1
						? "浏览器没有获得定位授权，可以搜索或手动输入。"
						: "定位暂时不可用，可以搜索或手动输入。";
		} finally {
			locateBtn.disabled = false;
			networkBtn.disabled = false;
		}
	}
	locateBtn.addEventListener("click", () => void locate(requestBrowserCoords));
	networkBtn.addEventListener("click", () => void locate(requestNetworkCoords));

	// Place keyword search
	const searchInput = element("input");
	searchInput.type = "search";
	searchInput.id = "location-picker-query";
	searchInput.maxLength = 120;
	searchInput.placeholder = "搜索城市、区县或地标（如：杭州 西湖、东京）…";
	const searchBtn = button("搜索", { type: "submit" });
	const searchResults = element("div", "location-pill-list");
	const searchStatus = help("");
	searchStatus.hidden = true;
	const searchForm = element(
		"form",
		"weather-custom-form",
		searchInput,
		searchBtn,
	);
	searchForm.addEventListener("submit", async (event) => {
		event.preventDefault();
		const q = searchInput.value.trim();
		if (!q) return;
		searchBtn.disabled = true;
		searchStatus.hidden = false;
		searchStatus.textContent = "正在搜索地点…";
		searchResults.replaceChildren();
		try {
			const { results = [] } = await request(
				`/api/location-lookup?${new URLSearchParams({ q })}`,
			);
			if (closed) return;
			if (!results.length) {
				searchStatus.textContent = `未找到匹配的在线地点，可直接点击使用「${q}」：`;
				const useRaw = button(`直接使用「${q}」`);
				useRaw.addEventListener("click", () => choose(q, false));
				searchResults.append(useRaw);
				return;
			}
			searchStatus.hidden = true;
			for (const item of results) {
				const pill = button(item.label);
				if (item.detail) pill.title = item.detail;
				pill.prepend(locationPinSvg());
				pill.addEventListener("click", () => choose(item.label, false));
				searchResults.append(pill);
			}
		} catch (error) {
			if (!closed) {
				searchStatus.textContent = `${error.message}`;
				const useRaw = button(`直接使用「${q}」`);
				useRaw.addEventListener("click", () => choose(q, false));
				searchResults.append(useRaw);
			}
		} finally {
			searchBtn.disabled = false;
		}
	});

	// Recent & Popular cities pills
	const quickPills = element("div", "location-pill-list");
	function paintQuickPills(serverHistory = []) {
		const merged = [
			...new Set([
				...readLocalRecentLocations(),
				...serverHistory,
				...POPULAR_CITIES,
			]),
		].slice(0, 22);
		const historySet = new Set([
			...readLocalRecentLocations(),
			...serverHistory,
		]);
		quickPills.replaceChildren(
			...merged.map((city) => {
				const pill = button(city);
				if (historySet.has(city)) {
					pill.append(badge("常用", "subtle"));
				}
				pill.addEventListener("click", () => choose(city, false));
				return pill;
			}),
		);
	}
	paintQuickPills();
	void request("/api/location-lookup?history=1")
		.then((res) => {
			if (!closed && Array.isArray(res?.history)) {
				paintQuickPills(res.history);
			}
		})
		.catch(() => {});

	clearBtn.addEventListener("click", () => choose("", false));
	closeBtn.addEventListener("click", teardown);
	dialog.addEventListener("close", teardown);
	dialog.addEventListener("click", (event) => {
		if (event.target === dialog) teardown();
	});

	const searchLabel = element("label", "", "在线搜索城市或地标");
	searchLabel.htmlFor = searchInput.id;
	const attribution = help("地点数据来自 ");
	const mapSource = element("a", "", "© OpenStreetMap contributors");
	mapSource.href = "https://www.openstreetmap.org/copyright";
	const weatherSource = element("a", "", "Open-Meteo");
	weatherSource.href = "https://open-meteo.com/";
	for (const link of [mapSource, weatherSource]) {
		link.target = "_blank";
		link.rel = "noopener noreferrer";
	}
	attribution.append(mapSource, "，天气数据来自 ", weatherSource, "。");
	dialog.append(
		element(
			"div",
			"media-picker-head",
			element("h3", "", "定位与地点选择"),
			element("div", "actions", clearBtn, closeBtn),
		),
		element(
			"div",
			"location-picker-section",
			element("div", "actions", locateBtn, networkBtn),
			locateStatus,
			detectedWrap,
		),
		element(
			"div",
			"field location-picker-section",
			searchLabel,
			searchForm,
			searchStatus,
			searchResults,
		),
		element(
			"div",
			"field location-picker-section",
			element("label", "", "历史常用与热门城市（点击即选）"),
			quickPills,
		),
		attribution,
	);
	document.body.append(dialog);
	dialog.showModal();
	locateBtn.focus();
}
