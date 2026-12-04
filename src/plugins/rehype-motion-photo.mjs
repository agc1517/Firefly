import { visit } from "unist-util-visit";
import { motionPhotoVideo } from "../utils/motion-photo.mjs";

export default function rehypeMotionPhoto() {
	return (tree) => {
		visit(tree, "element", (node) => {
			if (node.tagName !== "img") return;
			const { src, alt } = node.properties;
			if (typeof src !== "string") return;
			const video = motionPhotoVideo(src);
			if (!video) return;
			node.tagName = "video";
			node.properties = {
				src: video,
				poster: src,
				controls: true,
				playsInline: true,
				preload: "none",
				className: ["motion-photo"],
				ariaLabel: alt || "实况照片",
			};
		});
	};
}
