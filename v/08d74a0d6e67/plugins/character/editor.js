/* What the character editor's declaration (items/editor.json) reads its character by.
 *
 * What the editor holds are the character's fields as properties, so each can be edited, carried and loaded
 * where it is shown; the character itself (what the card carries, and what is saved) is read from them and
 * written back to them. Typing is not saving: a character every app refers to changes when it is saved.
 * Saving and replacing the character are the item's actions (`save`, `saveAsNew`, `replace`); the lists are
 * written straight to the arguments.
 */
import { coerceAction, coerceCharacter, findCharacter } from "./model.js";

let seq = 0;
export const actionId = () => `a${Date.now().toString(36)}${(seq++).toString(36)}`;

// The editor's actions: each with an id that stays with it when the list is reordered. The top one is their
// own -- what is shown when nothing else is asked.
export const coerceActions = (value) => {
  const seen = new Set();
  return (Array.isArray(value) ? value : [])
    .filter((one) => one && typeof one === "object")
    .map((one, index) => {
      let id = typeof one.id === "string" && one.id ? one.id : `a${index}`;
      while (seen.has(id)) id = actionId();
      seen.add(id);
      return { id, ...coerceAction(one) };
    });
};

// The character the properties hold.
export const characterOf = (props) =>
  coerceCharacter({
    uid: props.uid,
    name: props.name,
    references: props.references,
    description: props.description,
    outfits: props.outfits,
    sheet: props.sheet,
    actions: coerceActions(props.actions).map(({ id: _id, ...rest }) => rest),
  });

// Whether what is held was never kept, or differs from what was.
export const isDirty = (api, c) => {
  const saved = findCharacter(api, c.uid);
  return { saved, dirty: !saved || JSON.stringify(coerceCharacter(saved.value)) !== JSON.stringify(c) };
};
export const isEmpty = (c) => JSON.stringify({ ...c, uid: "" }) === JSON.stringify(coerceCharacter({}));
