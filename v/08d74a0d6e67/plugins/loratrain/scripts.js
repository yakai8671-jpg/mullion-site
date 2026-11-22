const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const coerceSample = (value) => {
  const from = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    id: typeof from.id === "string" && from.id ? from.id : "",
    src: typeof from.src === "string" ? from.src : "",
    caption: typeof from.caption === "string" ? from.caption : "",
  };
};

const coerceDataset = (value) => {
  const seen = new Set();
  return (Array.isArray(value) ? value : [])
    .map(coerceSample)
    .filter((one) => one.id && one.src && !seen.has(one.id) && seen.add(one.id));
};

export const types = {
  "loratrain.sample": {
    defaultValue: () => ({ id: "", src: "", caption: "" }),
    coerce: (value) => coerceSample(value),
    coerceList: coerceDataset,
    portRead: (value) => value.src,
  },
};
