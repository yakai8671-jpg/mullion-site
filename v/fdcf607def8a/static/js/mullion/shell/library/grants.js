// What a plugin is handed under store:read and store:write (permissions hands it out, with
// what the properties module adds: the candidates for a property, a picture taken in).
// The library: reading is how a picker fills its list; writing is how the Library item
// edits a value that every item pointing at it will see, so the two are separate grants.
// Saved values, by type or by id: what is saved of a type, and what one of them is.
import { deleteValue, libraryLoaded, saveValue, savedOfType, savedTypes, savedValue } from "./library.js";
import { fetchJSON, locate } from "./deps.js";

export const libraryGrants = {
  "store:read": () => ({
    saved: (type) => savedOfType(type),
    value: (id) => savedValue(id),
    types: () => savedTypes(),
    loaded: () => libraryLoaded(),
  }),
  "store:write": () => ({
    save: (value) => saveValue(value),
    remove: (id) => deleteValue(id),
    // A picture or video as a data URL in, the address it is kept at out
    // (backend/blobs.py): for a draft that should hold the address rather
    // than megabytes of the file.
    keepFile: (dataUrl) =>
      fetchJSON("/api/blob/put", { method: "POST", body: { data_url: dataUrl } }).then((body) => body.address),
    // Whether `src` is such an address already (nothing to keep again).
    isKept: (src) => (locate(src) || {}).scheme === "kept",
  }),
};
