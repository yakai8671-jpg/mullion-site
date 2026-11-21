/* What this module uses of other modules, handed in by setup (index.js). */
export let currentFileName;
export let layoutRoot;
export let layoutText;
export let loadLayoutText;
export let operationsHalted;
export let rememberFile;

export function connect(apis) {
  ({ layoutRoot, layoutText } = apis.layout);
  ({ currentFileName, loadLayoutText, operationsHalted, rememberFile } = apis.operations);
}
