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

/** Mirrors the Obsidian controls used by the shared Settings renderer. */
export class Setting {
  readonly settingEl: HTMLDivElement;
  private readonly name: HTMLDivElement;
  private readonly description: HTMLDivElement;
  private readonly controls: HTMLDivElement;

  constructor(host: HTMLElement) {
    this.settingEl = element("div", "setting-item", host);
    const info = element("div", "setting-item-info", this.settingEl);
    this.name = element("div", "setting-item-name", info);
    this.description = element("div", "setting-item-description", info);
    this.controls = element("div", "setting-item-control", this.settingEl);
  }

  setName(name: string): this {
    this.name.textContent = name;
    return this;
  }

  setDesc(text: string): this {
    this.description.textContent = text;
    return this;
  }

  setHeading(): this {
    this.settingEl.classList.add("setting-item-heading");
    return this;
  }

  addDropdown(configure: (control: Dropdown) => void): this {
    configure(new Dropdown(this.controls));
    return this;
  }

  addText(configure: (control: TextInput) => void): this {
    configure(new TextInput(this.controls));
    return this;
  }

  addSlider(configure: (control: Slider) => void): this {
    configure(new Slider(this.controls));
    return this;
  }

  addToggle(configure: (control: Toggle) => void): this {
    configure(new Toggle(this.controls));
    return this;
  }

  addButton(configure: (control: SettingButton) => void): this {
    configure(new SettingButton(this.controls));
    return this;
  }

  addExtraButton(configure: (control: SettingButton) => void): this {
    return this.addButton(configure);
  }
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, host: HTMLElement): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = cls;
  host.append(node);
  return node;
}

class Dropdown {
  readonly selectEl: HTMLSelectElement;

  constructor(host: HTMLElement) {
    this.selectEl = element("select", "dropdown", host);
  }

  addOption(value: string, label: string): this {
    this.selectEl.add(new Option(label, value));
    return this;
  }

  setValue(value: string): this {
    this.selectEl.value = value;
    return this;
  }

  onChange(fn: (value: string) => void): this {
    this.selectEl.addEventListener("change", () => fn(this.selectEl.value));
    return this;
  }
}

class TextInput {
  private readonly input: HTMLInputElement;

  constructor(host: HTMLElement) {
    this.input = element("input", "", host);
  }

  setValue(value: string): this {
    this.input.value = value;
    return this;
  }

  onChange(fn: (value: string) => void): this {
    this.input.addEventListener("input", () => fn(this.input.value));
    return this;
  }
}

class Slider {
  private readonly input: HTMLInputElement;

  constructor(host: HTMLElement) {
    this.input = element("input", "", host);
    this.input.type = "range";
  }

  setLimits(min: number, max: number, step: number): this {
    this.input.min = String(min);
    this.input.max = String(max);
    this.input.step = String(step);
    return this;
  }

  setValue(value: number): this {
    this.input.valueAsNumber = value;
    return this;
  }

  setDynamicTooltip(): this {
    const update = () => { this.input.title = this.input.value; };
    update();
    this.input.addEventListener("input", update);
    return this;
  }

  onChange(fn: (value: number) => void): this {
    this.input.addEventListener("input", () => fn(this.input.valueAsNumber));
    return this;
  }
}

class Toggle {
  private readonly input: HTMLInputElement;

  constructor(host: HTMLElement) {
    this.input = element("input", "", host);
    this.input.type = "checkbox";
  }

  setValue(value: boolean): this {
    this.input.checked = value;
    return this;
  }

  onChange(fn: (value: boolean) => void): this {
    this.input.addEventListener("change", () => fn(this.input.checked));
    return this;
  }
}

class SettingButton {
  private readonly button: HTMLButtonElement;

  constructor(host: HTMLElement) {
    this.button = element("button", "", host);
    this.button.type = "button";
  }

  setButtonText(text: string): this {
    this.button.textContent = text;
    return this;
  }

  setTooltip(text: string): this {
    this.button.title = text;
    this.button.setAttribute("aria-label", text);
    return this;
  }

  setIcon(name: string): this {
    setIcon(this.button, name);
    return this;
  }

  setWarning(): this {
    this.button.classList.add("mod-warning");
    return this;
  }

  onClick(fn: () => void): this {
    this.button.addEventListener("click", fn);
    return this;
  }
}
