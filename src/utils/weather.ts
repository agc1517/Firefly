export type WeatherKey =
	| "sunny"
	| "partly-cloudy"
	| "cloudy"
	| "light-rain"
	| "heavy-rain"
	| "thunderstorm"
	| "snow"
	| "fog"
	| "windy"
	| "clear-night"
	| "rainbow"
	| "frost";

export type WeatherPreset = {
	id: WeatherKey;
	label: string;
	aliases: readonly string[];
	paths: readonly string[];
};

export type ResolvedWeather = {
	id: WeatherKey;
	label: string;
	paths: readonly string[];
};

export const WEATHER_PRESETS: readonly WeatherPreset[] = [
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

const presetById = new Map<string, WeatherPreset>(
	WEATHER_PRESETS.map((item) => [item.id, item]),
);

const presetByAlias = new Map<string, WeatherPreset>();
for (const preset of WEATHER_PRESETS) {
	presetByAlias.set(preset.id.toLowerCase(), preset);
	presetByAlias.set(preset.label.toLowerCase(), preset);
	for (const alias of preset.aliases) {
		presetByAlias.set(alias.toLowerCase(), preset);
	}
}

export function resolveWeather(
	raw: string | null | undefined,
): ResolvedWeather | null {
	const value = typeof raw === "string" ? raw.trim() : "";
	if (!value) return null;
	const exact = presetById.get(value) ?? presetByAlias.get(value.toLowerCase());
	if (exact) {
		return {
			id: exact.id,
			label: exact.label,
			paths: exact.paths,
		};
	}
	const matched = WEATHER_PRESETS.find(
		(preset) =>
			value.includes(preset.label) ||
			preset.aliases.some((alias) => value.toLowerCase().includes(alias)),
	);
	const fallback = matched ?? presetById.get("partly-cloudy")!;
	return {
		id: fallback.id,
		label: value,
		paths: fallback.paths,
	};
}
