// A picture fetched from an address (one pasted or carried onto an image card), as what a file
// would say of itself: its bytes, a name and the image type. The server hands files over as
// octet-stream, so the kind is read off the address, which names the file (`filename` or `path`).
// `server` is the server module's api (its fetch, not the page's).
export function createPictureFetch({ server, pictureMime }) {
  return {
    async fetchPicture(src) {
      const blob = await (await server.fetch(src)).blob();
      // Only the query is read, so any base does for an address relative to the page.
      const params = new URL(src, "http://page.invalid/").searchParams;
      const name = (params.get("filename") || params.get("path") || "").split(/[\\/]/).pop() || "image.png";
      const type = blob.type.startsWith("image/") ? blob.type : pictureMime({ src }) || "image/png";
      return { blob, name, type };
    },
  };
}
