/* What this module uses of other modules, handed in by setup (index.js). */
export let derivesFrom;
export let setShareResolver;
export let registerPart;
export let getItem;
export let linkLoops;
export let portAddress;
export let portInfo;
export let portLabel;
export let portSpec;
export let releaseLinkAt;
export let samePort;
export let setShareLookup;
export let stepsOf;
export let writable;
export let registerReceiver;

export function connect(apis) {
  ({ derivesFrom, setShareResolver } = apis.registry);
  ({ registerPart } = apis.layout);
  ({ getItem } = apis.items);
  ({ registerReceiver } = apis.carry);
  ({ linkLoops, portAddress, portInfo, portLabel, portSpec, releaseLinkAt, samePort, setShareLookup, stepsOf, writable } = apis.ports);
}
