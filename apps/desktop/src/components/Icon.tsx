import type { ReactNode } from "react";

export type IconName =
  | "settings"
  | "plus"
  | "check"
  | "warning"
  | "doc"
  | "app"
  | "clock"
  | "arrowRight"
  | "arrowLeft"
  | "trash"
  | "image"
  | "refresh"
  | "play"
  | "pause"
  | "stop"
  | "grip"
  | "cursor"
  | "crop"
  | "blur"
  | "eyeOff"
  | "chevronUp"
  | "chevronDown"
  | "chevronLeft"
  | "chevronRight"
  | "sparkles"
  | "export"
  | "close"
  | "minus"
  | "square"
  | "text"
  | "folder"
  | "keyboard"
  | "monitor"
  | "download"
  | "share"
  | "scroll"
  | "info"
  | "git"
  | "star"
  | "shield"
  | "guide";

type Props = {
  name: IconName;
  size?: number;
  className?: string;
  strokeWidth?: number;
};

function paths(name: IconName): ReactNode {
  switch (name) {
    case "settings":
      return (
        <>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </>
      );
    case "plus":
      return <path d="M12 5v14M5 12h14" />;
    case "check":
      return <path d="M20 6 9 17l-5-5" />;
    case "warning":
      return (
        <>
          <path d="M10.3 3.9 1.9 18a2 2 0 0 0 1.7 3h16.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
          <path d="M12 9v4M12 17h.01" />
        </>
      );
    case "doc":
      return (
        <>
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5M9 13h6M9 17h4" />
        </>
      );
    case "app":
      return (
        <>
          <path d="M21 8 12 3 3 8v8l9 5 9-5z" />
          <path d="M3 8l9 5 9-5M12 13v8" />
        </>
      );
    case "clock":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </>
      );
    case "arrowRight":
      return <path d="M5 12h14M13 6l6 6-6 6" />;
    case "arrowLeft":
      return <path d="M19 12H5M11 6l-6 6 6 6" />;
    case "trash":
      return (
        <>
          <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6" />
        </>
      );
    case "image":
      return (
        <>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <circle cx="8.5" cy="9.5" r="1.5" />
          <path d="m21 16-5-5L5 20" />
        </>
      );
    case "refresh":
      return (
        <>
          <path d="M21 12a9 9 0 1 1-2.6-6.4L21 8" />
          <path d="M21 3v5h-5" />
        </>
      );
    case "play":
      return <path d="M8 5v14l11-7z" fill="currentColor" stroke="none" />;
    case "pause":
      return (
        <>
          <rect x="7" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none" />
          <rect x="13.5" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none" />
        </>
      );
    case "stop":
      return <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />;
    case "grip":
      return (
        <g fill="currentColor" stroke="none">
          <circle cx="9" cy="6" r="1.4" />
          <circle cx="15" cy="6" r="1.4" />
          <circle cx="9" cy="12" r="1.4" />
          <circle cx="15" cy="12" r="1.4" />
          <circle cx="9" cy="18" r="1.4" />
          <circle cx="15" cy="18" r="1.4" />
        </g>
      );
    case "cursor":
      return <path d="M4 3.5 11.5 21l2.3-6.2L20 12.5z" />;
    case "crop":
      return (
        <>
          <path d="M6 2v14a2 2 0 0 0 2 2h14" />
          <path d="M2 6h14a2 2 0 0 1 2 2v14" />
        </>
      );
    case "blur":
      return (
        <>
          <circle cx="12" cy="12" r="8.5" strokeDasharray="2.5 3.5" />
          <circle cx="12" cy="12" r="3" />
        </>
      );
    case "eyeOff":
      return (
        <>
          <path d="M3 3l18 18" />
          <path d="M10.6 5.1A10.9 10.9 0 0 1 12 5c7 0 10 7 10 7a17 17 0 0 1-3 3.9M6.2 7.2A17 17 0 0 0 2 12s3 7 10 7a10.9 10.9 0 0 0 4-.8" />
          <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
        </>
      );
    case "chevronUp":
      return <path d="m6 15 6-6 6 6" />;
    case "chevronDown":
      return <path d="m6 9 6 6 6-6" />;
    case "chevronLeft":
      return <path d="m15 6-6 6 6 6" />;
    case "chevronRight":
      return <path d="m9 6 6 6-6 6" />;
    case "sparkles":
      return (
        <>
          <path d="M12 3l1.8 4.7L18.5 9.5 13.8 11.3 12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" />
          <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
        </>
      );
    case "export":
      return <path d="M12 3v12M7.5 10.5 12 15l4.5-4.5M5 21h14" />;
    case "close":
      return <path d="M6 6l12 12M18 6 6 18" />;
    case "minus":
      return <path d="M5 12h14" />;
    case "square":
      return <rect x="4.5" y="4.5" width="15" height="15" rx="2" />;
    case "text":
      return <path d="M4 6h16M12 6v12M8 18h8" />;
    case "folder":
      return (
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      );
    case "keyboard":
      return (
        <>
          <rect x="2" y="6" width="20" height="12" rx="2" />
          <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" />
        </>
      );
    case "monitor":
      return (
        <>
          <rect x="2" y="3" width="20" height="14" rx="2" />
          <path d="M8 21h8M12 17v4" />
        </>
      );
    case "download":
      return (
        <>
          <path d="M12 3v12M7 10l5 5 5-5" />
          <path d="M5 21h14" />
        </>
      );
    case "share":
      return (
        <>
          <circle cx="18" cy="5" r="3" />
          <circle cx="6" cy="12" r="3" />
          <circle cx="18" cy="19" r="3" />
          <path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />
        </>
      );
    case "scroll":
      return (
        <>
          <rect x="8" y="3" width="8" height="18" rx="4" />
          <path d="M12 7v3" />
        </>
      );
    case "info":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 7.5h.01" />
        </>
      );
    case "star":
      return (
        <path d="M12 3.2l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.5 6.8 19.2l1-5.8L3.6 9.3l5.8-.8z" />
      );
    case "shield":
      return (
        <>
          <path d="M12 3 4.5 6v6c0 4.4 3.2 7.8 7.5 9 4.3-1.2 7.5-4.6 7.5-9V6z" />
          <path d="m9 12 2 2 4-4" />
        </>
      );
    case "guide":
      return (
        <>
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" />
          <path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5" />
          <path d="M9 8h7M9 12h5" />
        </>
      );
    case "git":
      return (
        <>
          <circle cx="6" cy="5" r="2" />
          <circle cx="6" cy="19" r="2" />
          <circle cx="18" cy="9" r="2" />
          <path d="M6 7v10M6 15c0-4 12-2 12-4V11" />
        </>
      );
    default:
      return null;
  }
}

export default function Icon({ name, size = 18, className, strokeWidth = 1.8 }: Props) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths(name)}
    </svg>
  );
}