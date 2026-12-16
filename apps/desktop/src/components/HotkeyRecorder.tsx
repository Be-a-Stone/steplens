import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";

type Props = {
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
};

const META_LABEL = /Mac/i.test(navigator.platform) ? "Cmd" : "Win";

const MODIFIER_CODES = new Set([
  "ControlLeft",
  "ControlRight",
  "ShiftLeft",
  "ShiftRight",
  "AltLeft",
  "AltRight",
  "MetaLeft",
  "MetaRight",
  "OSLeft",
  "OSRight",
]);

const PUNCTUATION: Record<string, string> = {
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
};

const NAMED: Record<string, string> = {
  Space: "Space",
  Tab: "Tab",
  Enter: "Enter",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  CapsLock: "CapsLock",
  NumLock: "NumLock",
  ScrollLock: "ScrollLock",
  PrintScreen: "PrintScreen",
  Pause: "Pause",
  NumpadAdd: "NumAdd",
  NumpadSubtract: "NumSubtract",
  NumpadMultiply: "NumMultiply",
  NumpadDivide: "NumDivide",
  NumpadDecimal: "NumDecimal",
  NumpadEqual: "NumEqual",
  NumpadEnter: "NumEnter",
};

/// 把 KeyboardEvent.code 转成 global-hotkey 可解析的键名；不支持返回 null。
function keyToken(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return `Num${code.slice(6)}`;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  return PUNCTUATION[code] ?? NAMED[code] ?? null;
}

/// 兼容 e.code 缺失的输入事件（例如部分合成键盘输入）：从 e.key 推导键名。
function tokenFromEvent(e: KeyboardEvent): string | null {
  if (e.code) {
    const t = keyToken(e.code);
    if (t) return t;
  }
  const key = e.key;
  if (!key) return null;
  if (key === " " || key === "Spacebar" || key === "Space") return "Space";
  if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(key)) return key.toUpperCase();
  if (key.length === 1) {
    const upper = key.toUpperCase();
    if (/[A-Z0-9]/.test(upper)) return upper;
    if ("`-=[]\;',./".includes(key)) return key;
  }
  const named: Record<string, string> = {
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    Enter: "Enter",
    Tab: "Tab",
    Backspace: "Backspace",
    Delete: "Delete",
    Insert: "Insert",
    Home: "Home",
    End: "End",
    PageUp: "PageUp",
    PageDown: "PageDown",
    CapsLock: "CapsLock",
  };
  return named[key] ?? null;
}

function isModifierKey(e: KeyboardEvent): boolean {
  if (MODIFIER_CODES.has(e.code)) return true;
  return ["Control", "Shift", "Alt", "Meta", "OS"].includes(e.key);
}

function activeModifiers(e: KeyboardEvent): string[] {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push("Ctrl");
  if (e.shiftKey) mods.push("Shift");
  if (e.altKey) mods.push("Alt");
  if (e.metaKey) mods.push("Super");
  return mods;
}

function prettyHotkey(value: string): string {
  return value
    .split("+")
    .map((t) => (t === "Super" ? META_LABEL : t))
    .join("+");
}

/// 全局快捷键录制框：点击进入监听，按下组合键后写回；Esc 或失焦取消。
export default function HotkeyRecorder({ value, onChange, ariaLabel }: Props) {
  const [listening, setListening] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const cancel = useCallback(() => {
    setListening(false);
    setHint(null);
  }, []);

  const handleKey = useCallback(
    (e: KeyboardEvent) => {
      if (!listening) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;

      if (isModifierKey(e)) {
        const mods = activeModifiers(e);
        setHint(
          mods.length
            ? `${mods.map((m) => (m === "Super" ? META_LABEL : m)).join("+")}+…`
            : "请按下快捷键组合…",
        );
        return;
      }
      if (
        (e.code === "Escape" || e.key === "Escape") &&
        !e.ctrlKey &&
        !e.shiftKey &&
        !e.altKey &&
        !e.metaKey
      ) {
        cancel();
        return;
      }
      const mods = activeModifiers(e);
      const token = tokenFromEvent(e);
      if (!token) return;
      const isFunctionKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(token);
      if (mods.length === 0 && !isFunctionKey) {
        setHint("需包含 Ctrl / Alt / Shift / Win 中的至少一个修饰键");
        return;
      }
      onChangeRef.current([...mods, token].join("+"));
      setListening(false);
      setHint(null);
    },
    [listening, cancel],
  );

  useEffect(() => {
    if (!listening) return;
    btnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => handleKey(e);
    const onMouseDown = (e: MouseEvent) => {
      if (!btnRef.current?.contains(e.target as Node)) cancel();
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("mousedown", onMouseDown, true);
    // 监听期间暂停已注册的全局快捷键，避免旧组合被系统截获而录不到。
    try {
      api.setHotkeysSuspended(true).catch(() => {});
    } catch {
      /* 忽略暂停失败，仍允许录制 */
    }
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("mousedown", onMouseDown, true);
      try {
        api.setHotkeysSuspended(false).catch(() => {});
      } catch {
        /* 忽略恢复失败 */
      }
    };
  }, [listening, cancel, handleKey]);

  let content: string;
  if (listening) content = hint ?? "请按下快捷键组合…（Esc 取消）";
  else if (value) content = prettyHotkey(value);
  else content = "未设置（点击录制）";

  return (
    <button
      type="button"
      ref={btnRef}
      className={`hotkey-field ${listening ? "listening" : ""} ${value || listening ? "" : "empty"}`}
      onClick={() => {
        if (listening) return;
        setHint(null);
        setListening(true);
      }}
      onBlur={cancel}
      onKeyDown={(e) => {
        if (listening) handleKey(e.nativeEvent);
      }}
      aria-label={ariaLabel ?? "录制快捷键"}
      aria-pressed={listening}
    >
      {content}
    </button>
  );
}
