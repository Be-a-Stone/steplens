import { Capacitor, registerPlugin } from "@capacitor/core";

export type Theme = "system" | "light" | "dark";

type SystemUiPlugin = { setAppearance(options: { dark: boolean }): Promise<void> };
const SystemUi = registerPlugin<SystemUiPlugin>("SystemUi");

let mql: MediaQueryList | null = null;
let listener: (() => void) | null = null;

function detach() {
  if (mql && listener) mql.removeEventListener("change", listener);
  mql = null;
  listener = null;
}

/** 同步 Android 系统栏（状态栏 / 导航栏）图标明暗，Web 预览环境跳过。 */
function syncSystemBars(resolved: "light" | "dark") {
  if (!Capacitor.isNativePlatform()) return;
  SystemUi.setAppearance({ dark: resolved === "dark" }).catch(() => {});
}

/** 应用主题：设置 <html data-theme>；system 时跟随 prefers-color-scheme。 */
export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  const resolve = (): "light" | "dark" => {
    if (theme === "system") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return theme;
  };

  const resolved = resolve();
  root.dataset.theme = resolved;
  syncSystemBars(resolved);
  detach();

  if (theme === "system") {
    mql = window.matchMedia("(prefers-color-scheme: dark)");
    listener = () => {
      const next = resolve();
      root.dataset.theme = next;
      syncSystemBars(next);
    };
    mql.addEventListener("change", listener);
  }
}
