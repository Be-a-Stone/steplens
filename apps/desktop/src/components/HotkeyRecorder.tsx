import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";

type Props = {
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
};

const IS_MAC =
  typeof navigator !== "undefined" &&
  (/Mac/i.test(navigator.platform || "") || /Macintosh|Mac OS X/i.test(navigator.userAgent || ""));

/// macOS 习惯的符号表示。
const MAC_SYMBOLS: Record<string, string> = {
  Command: "⌘",
  Super: "⌘",
  Cmd: "⌘",
  Option: "⌥",
  Alt: "⌥",
  Control: "⌃",
  Ctrl: "⌃",
  Shift: "⇧",
};

export function isMacPlatform(): boolean {
  return IS_MAC;
}

/// 将内部快捷键值格式化为当前平台的习惯显示：macOS 使用 ⌘⌥⌃⇧ 符号，其它平台保留 Ctrl+Shift 形式。
export function prettyHotkey(value: string): string {
  const tokens = value.split("+").map((t) => t.trim()).filter(Boolean);
  if (!tokens.length) return "";
  if (IS_MAC) {
    return tokens
      .map((t) => MAC_SYMBOLS[t] ?? t)
      .join("");
  }
  return tokens
    .map((t) => (t === "Super" ? "Win" : t))
    .join("+");
}

/// 平台习惯的修饰键说明文案。
export function modifierHintText(): string {
  return IS_MAC ? "⌘ Command / ⌥ Option / ⌃ Control / ⇧ Shift" : "Ctrl / Alt / Shift / Win";
}

/// 校验快捷键列表中是否存在重复组合；返回可直接展示的错误信息，无冲突返回 null。
export function findHotkeyConflict(
  entries: { label: string; value: string }[],
): string | null {
  const seen = new Map<string, string>();
  for (const entry of entries) {
    const raw = entry.value.trim();
    if (!raw) continue;
    const norm = raw.toLowerCase();
    const prev = seen.get(norm);
    if (prev) {
      return `快捷键冲突：「${prev}」与「${entry.label}」不能使用相同的组合（${raw}）`;
    }
    seen.set(norm, entry.label);
  }
  return null;
}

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
export function tokenFromEvent(e: KeyboardEvent): string | null {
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

export function activeModifiers(e: KeyboardEvent): string[] {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push(IS_MAC ? "Control" : "Ctrl");
  if (e.shiftKey) mods.push("Shift");
  if (e.altKey) mods.push(IS_MAC ? "Option" : "Alt");
  if (e.metaKey) mods.push(IS_MAC ? "Command" : "Super");
  // macOS 按习惯把修饰键顺序固定为 ⌘ Command、⌥ Option、⌃ Control、⇧ Shift。
  if (IS_MAC) {
    const displayOrder = ["Command", "Option", "Control", "Shift"];
    mods.sort((a, b) => displayOrder.indexOf(a) - displayOrder.indexOf(b));
  }
  return mods;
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
        if (!mods.length) {
          setHint("请按下快捷键组合…");
          return;
        }
        const joined = IS_MAC ? mods.map((m) => MAC_SYMBOLS[m] ?? m).join("") : mods.join("+");
        setHint(`${joined}${IS_MAC ? "" : "+"}…`);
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
      if (
        (e.code === "Backspace" || e.code === "Delete" || e.key === "Backspace" || e.key === "Delete") &&
        !e.ctrlKey &&
        !e.shiftKey &&
        !e.altKey &&
        !e.metaKey
      ) {
        // 清除并停用该快捷键。
        onChangeRef.current("");
        setListening(false);
        setHint(null);
        return;
      }
      const mods = activeModifiers(e);
      const token = tokenFromEvent(e);
      if (!token) return;
      const isFunctionKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(token);
      if (mods.length === 0 && !isFunctionKey) {
        setHint(
          IS_MAC
            ? "需包含 ⌘ Command / ⌥ Option / ⌃ Control / ⇧ Shift 中的至少一个修饰键"
            : "需包含 Ctrl / Alt / Shift / Win 中的至少一个修饰键",
        );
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
  if (listening) content = hint ?? "请按下快捷键组合…（Esc 取消，Backspace 清除）";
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
