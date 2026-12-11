export function createLanguageTracker(t){let r=null;return{start(){r=t()},changed(){const e=t();return e===r?!1:(r=e,!0)}}}
