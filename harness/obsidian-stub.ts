// Minimal stand-in for the "obsidian" module so the real views render in a plain browser.
import { createElement, icons } from "lucide";

const pascal = (name: string) => name.replace(/(^|-)([a-z0-9])/g, (_, __, c: string) => c.toUpperCase());

export function setIcon(el: HTMLElement, name: string): void {
  const node = (icons as Record<string, unknown>)[pascal(name)];
  el.replaceChildren();
  if (!node) {
    el.textContent = "□";
    console.warn("missing icon", name);
    return;
  }
  const svg = createElement(node as Parameters<typeof createElement>[0]);
  svg.setAttribute("class", "svg-icon");
  el.append(svg);
}

export async function requestUrl(): Promise<never> {
  throw new Error("offline harness");
}
