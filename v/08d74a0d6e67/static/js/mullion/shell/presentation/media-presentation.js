// What the shell says about a picture or file it is handed: how big is too big, and what kind
// of picture a file is (read off its own type, its name, or the address it came from).
export function tooLargeText(size, max, { t, formatBytes }) {
  return t("mu.value.imageTooLarge", { size: formatBytes(size), max: formatBytes(max) });
}

// The image media type of a file, or "" when nothing says it is a picture. The server hands
// files over as octet-stream, so the blob's own type counts only when it is an image's.
export function pictureMime({ type = "", name = "", src = "" }, { mediaOfName, locate }) {
  if (type && type.startsWith("image/")) return type;
  const named = name ? mediaOfName(name) : null;
  if (named && named.media === "image") return named.mime;
  const found = src ? locate(src) : null;
  if (found && found.media === "image" && found.mime) return found.mime;
  return "";
}
