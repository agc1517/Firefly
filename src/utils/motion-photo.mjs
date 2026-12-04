export function motionPhotoCoverId(source) {
	if (typeof source !== "string") return undefined;
	return /^\/assets\/motion-photos\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/cover\.jpg$/.exec(
		source,
	)?.[1];
}

export function motionPhotoVideo(source) {
	return motionPhotoCoverId(source)
		? source.replace("cover.jpg", "clip.mp4")
		: undefined;
}
