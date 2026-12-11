import*as e from"./registry.js";const{connect:r,...o}=e;export default{setup(t){return r(t.use("i18n"),{write:t.slot("write"),defaultOf:t.slot("defaultOf"),format:t.slot("format")}),{...o}}};
