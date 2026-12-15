export type Theme = "system" | "light" | "dark" | "forge";
type ResolvedTheme = "light" | "dark" | "forge";

let mql: MediaQueryList | null = null;
let listener: (() => void) | null = null;

function detach() {
  if (mql && listener) mql.removeEventListener("change", listener);
  mql = null;
  listener = null;
}

/** 应用主题：设置 <html data-theme>；system 时跟随 prefers-color-scheme。 */
export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  const resolve = (): ResolvedTheme => {
    if (theme === "system") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return theme;
  };

  root.dataset.theme = resolve();
  detach();

  if (theme === "system") {
    mql = window.matchMedia("(prefers-color-scheme: dark)");
    listener = () => {
      root.dataset.theme = resolve();
    };
    mql.addEventListener("change", listener);
  }
}