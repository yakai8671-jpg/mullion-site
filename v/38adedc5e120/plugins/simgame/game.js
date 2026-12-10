/* The game itself: a page with a script of its own, which runs only in the shell's frame (the document
 * control's `run`), where it reaches nothing of Mullion's. It is told what to play by messages:
 *   { width, height, scenes: [{ id, name, objects: [{ id, kind, ... }], events: [{ condition, action }] }], at, turn, empty }
 * -- the whole game each time it changes; `at` is where to start, and where to go whenever `turn` is a new
 * one -- and by { file, blob }, a file an address in it stands for (the page has no origin to ask for it from);
 * and says { at } when the scene shown is another. The events at work are the shown scene's: `happen` is told
 * what happened, and does the action of the first event whose condition that meets. In a scene with no
 * events a click on the screen goes to the next scene.
 *
 * The screen is width x height, scaled to the room there is. An object's x, y is where its centre is. */
export const GAME_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><style>
html, body { margin: 0; height: 100%; overflow: hidden; background: #000; }
#stage { position: absolute; left: 50%; top: 50%; overflow: hidden; background: #111; user-select: none; font-family: system-ui, sans-serif; }
#stage > * { position: absolute; transform-origin: 50% 50%; }
.sprite { max-width: none; max-height: none; }
.sprite.is-live { cursor: pointer; }
.dialogue { pointer-events: none; box-sizing: border-box; width: calc(100% - 120px); min-height: 180px; padding: 22px 30px; border-radius: 14px; background: rgba(10, 12, 24, 0.82); color: #fff; font-size: 30px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.speaker { color: #ffd37a; font-weight: 700; margin-bottom: 4px; }
.empty { left: 0; right: 0; top: 45%; text-align: center; color: #999; font-size: 32px; }
</style></head><body><div id="stage"></div><script>
(function () {
  var stage = document.getElementById("stage");
  var width = 1280, height = 720;
  var scenes = [], at = "", turn = null, words = "";
  var drawn = new Map(), sounds = new Map(), files = new Map();

  // Where a picture or a sound is had from: itself, or the file handed over for its address ("" until it is).
  function where(src) { return /^data:/.test(src) ? src : files.get(src) || ""; }

  function fit() {
    var k = Math.min(innerWidth / width, innerHeight / height);
    stage.style.width = width + "px";
    stage.style.height = height + "px";
    stage.style.transform = "translate(-50%, -50%) scale(" + k + ")";
  }
  addEventListener("resize", fit);
  fit();

  function indexOf(id) { return scenes.findIndex(function (one) { return one.id === id; }); }
  function next(scene) { return scenes[indexOf(scene.id) + 1] || null; }

  function place(el, one) {
    el.style.left = one.x + "px";
    el.style.top = one.y + "px";
    el.style.transform = "translate(-50%, -50%) scale(" + one.scale / 100 + ")";
  }
  function make(kind) {
    var el = document.createElement(kind === "dialogue" ? "div" : "img");
    el.className = kind;
    if (kind === "dialogue") {
      el.append(document.createElement("div"), document.createElement("div"));
      el.firstChild.className = "speaker";
    } else el.draggable = false;
    return el;
  }
  function fill(el, one) {
    if (one.kind === "dialogue") {
      el.firstChild.textContent = one.speaker;
      el.firstChild.hidden = !one.speaker;
      el.lastChild.textContent = one.text;
    } else {
      el.classList.toggle("is-live", Boolean(eventFor({ kind: "spriteClick", sprite: one.id })));
      if (el.getAttribute("src") !== where(one.src)) el.src = where(one.src);
    }
    place(el, one);
  }

  // A sound that loops plays on from scene to scene while the next has the same one.
  function play(list) {
    var want = new Map();
    list.forEach(function (one) {
      want.set(one.loop ? one.src : at + "/" + one.id + "/" + one.src, one);
    });
    sounds.forEach(function (audio, key) {
      if (want.has(key)) return;
      audio.pause();
      sounds.delete(key);
    });
    want.forEach(function (one, key) {
      var audio = sounds.get(key);
      var fresh = !audio;
      if (fresh) { audio = new Audio(where(one.src)); sounds.set(key, audio); }
      audio.volume = Math.max(0, Math.min(1, one.volume / 100));
      audio.loop = one.loop;
      if (fresh) audio.play().catch(function () { audio.waits = true; });
    });
  }
  // What the browser would not start by itself starts with the first click.
  function unblock() {
    sounds.forEach(function (audio) {
      if (!audio.waits) return;
      audio.waits = false;
      audio.play().catch(function () {});
    });
  }

  function draw() {
    var scene = scenes[indexOf(at)] || null;
    var list = [];
    if (scene) {
      scene.objects.forEach(function (one) { if (one.kind === "dialogue" || (one.kind === "sprite" && where(one.src))) list.push(one); });
    }
    var kept = new Map();
    var els = list.map(function (one) {
      var key = scene.id + "/" + one.id;
      var el = drawn.get(key) || make(one.kind);
      el.dataset.id = one.id;
      fill(el, one);
      kept.set(key, el);
      return el;
    });
    drawn = kept;
    stage.style.cursor = scene && !scene.events.length && next(scene) ? "pointer" : "";
    if (!scene) {
      var empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = words;
      els = [empty];
    }
    stage.replaceChildren.apply(stage, els);
    play(scene ? scene.objects.filter(function (one) { return one.kind === "sound" && where(one.src); }) : []);
  }
  function say() { parent.postMessage({ at: at }, "*"); }

  function go(id) {
    if (indexOf(id) < 0) return;
    at = id;
    draw();
    say();
  }

  // The events of the scene shown: what meets a condition, and what an action does.
  var CONDITIONS = {
    spriteClick: function (condition, what) { return condition.sprite === what.sprite; },
  };
  var ACTIONS = {
    goScene: function (action) { go(action.scene); },
  };
  function eventFor(what) {
    var scene = scenes[indexOf(at)];
    return scene && scene.events.find(function (one) {
      return one.condition.kind === what.kind && CONDITIONS[what.kind](one.condition, what);
    });
  }
  function happen(what) {
    var event = eventFor(what);
    if (!event) return false;
    if (ACTIONS[event.action.kind]) ACTIONS[event.action.kind](event.action);
    return true;
  }

  stage.addEventListener("click", function (event) {
    var scene = scenes[indexOf(at)];
    if (scene && scene.events.length) {
      // The sprite in front at that point that an event waits for.
      document.elementsFromPoint(event.clientX, event.clientY).some(function (el) {
        return el.classList.contains("sprite") && happen({ kind: "spriteClick", sprite: el.dataset.id });
      });
    } else {
      var to = scene && next(scene);
      if (to) go(to.id);
    }
    unblock();
  });

  addEventListener("message", function (event) {
    if (event.source !== parent) return;
    var told = event.data || {};
    if (told.file) {
      files.set(told.file, told.blob ? URL.createObjectURL(told.blob) : told.file);
      draw();
      return;
    }
    scenes = told.scenes || [];
    width = told.width || 1280;
    height = told.height || 720;
    fit();
    words = told.empty || "";
    var first = turn === null;
    var moved = first || told.turn !== turn;
    turn = told.turn;
    var to = moved ? told.at : at;
    if (indexOf(to) < 0) to = scenes.length ? scenes[0].id : "";
    // Told to go somewhere: from its start, sounds too.
    if (moved && !first) {
      sounds.forEach(function (audio) { audio.pause(); });
      sounds.clear();
    }
    var was = at;
    at = to;
    draw();
    if (to !== was && to !== told.at) say();
  });
})();
</script></body></html>`;
