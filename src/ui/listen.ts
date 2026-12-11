import { button, h, icon } from "./dom.ts";

/**
 * The dictation controls of a course «write» item: a round speaker button and a slow replay.
 * Same look as the dictation in training. The voice is `ctx.speak`; this works even when the
 * speaker buttons of word cards are switched off, because without sound the item has no task.
 */
export function listenControls(ctx: { speak(text: string, slow?: boolean): void }, text: string): HTMLElement {
  const play = h("button", { cls: "ew-listen-play", attr: { type: "button", "aria-label": "Прослушать", title: "Прослушать" } }, [icon("volume-2")]);
  play.addEventListener("click", () => {
    play.classList.remove("is-playing");
    void play.offsetWidth;
    play.classList.add("is-playing");
    ctx.speak(text);
  });
  const slow = button("Медленно", () => ctx.speak(text, true), { cls: "ew-btn-ghost ew-btn-sm", icon: "turtle" });
  return h("div", { cls: "ew-listen ew-mat-listen" }, [h("div", { cls: "ew-listen-controls" }, [play, slow])]);
}
