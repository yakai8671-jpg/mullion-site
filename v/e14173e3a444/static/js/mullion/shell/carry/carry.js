/* carry: what is carried, where it may be put down, and who is called when it is
 * (docs/drag-and-ports-proposal.md 3). No DOM: the page reports what is picked up
 * and what it is held over (mount/portdrag.js today, the renderer later), and asks
 * here what each place offers. What happens when it is put down stays with whoever
 * owns that: ports pastes and links, shares makes the same property, a list puts an
 * entry in another place.
 *
 * What is carried is described by its kind of thing: { type: "port", address } --
 * a property, an entry of a list or a field of one, picked up by its grip. More
 * kinds (a window, a file from outside) come with the renderer.
 *
 * A receiver is registered once, by the module that owns what it does:
 *   registerReceiver(name, { carries: "port", order, offer(to, carried) })
 * `offer` answers, for one place (`to`, an address) and what is carried, the
 * guides it offers there, each
 *   { guide, icon, effect, run(carried), disabled?, title? }
 * -- `guide` the name of the guide (paste, link, share, move), `effect` what the
 * pointer says (copy, link, move), `run` what is done when it is put down there,
 * `title` the translation key said on a guide that is shown but cannot be used.
 * Guides are offered in the receivers' `order`. */

const receivers = [];

export function registerReceiver(name, receiver) {
  if (typeof name !== "string" || !name) throw new Error("a receiver needs a name");
  if (!receiver || typeof receiver.offer !== "function" || typeof receiver.carries !== "string") {
    throw new Error(`receiver ${name} needs what it carries and an offer function`);
  }
  if (receivers.some((one) => one.name === name)) throw new Error(`receiver ${name} registered twice`);
  receivers.push({ name, order: Number(receiver.order) || 0, carries: receiver.carries, offer: receiver.offer });
  receivers.sort((a, b) => a.order - b.order);
}

// What is carried when a port's grip is taken hold of.
export const carriedPort = (address) => ({ type: "port", address });

// Every guide the place `to` offers for what is carried, in order. Empty when it
// offers nothing (the page then puts no guides there).
export function offersFor(carried, to) {
  if (!carried || !to) return [];
  const out = [];
  for (const one of receivers) {
    if (one.carries !== carried.type) continue;
    const offers = one.offer(to, carried) || [];
    for (const offer of offers) {
      if (!offer || typeof offer.run !== "function" || typeof offer.guide !== "string") continue;
      out.push({ receiver: one.name, effect: "copy", ...offer });
    }
  }
  return out;
}

/** The receivers by name and what they carry, for a reader of the page (the wiki, a test). */
export const receiverNames = () => receivers.map((one) => ({ name: one.name, carries: one.carries, order: one.order }));
