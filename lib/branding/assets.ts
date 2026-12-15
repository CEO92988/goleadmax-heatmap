// The Worker exposes only this asset path for anonymous share visitors.
export function shareAsset(token: string, format: "pdf" | "story" | "icon" | "og") {
  return `/share/${encodeURIComponent(token)}/heatmap.png?format=${format}`;
}

export function reportTheme(path: string) {
  return path.startsWith("/share/") || /^\/tools\/prospects\/(?!new\/?$)[^/]+\/?$/.test(path);
}
