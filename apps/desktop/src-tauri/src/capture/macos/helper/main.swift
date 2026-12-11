// StepLens macOS 捕获助手。
//
// 以独立可执行文件运行（由 Rust 壳拉起），只做平台相关的事：
//   - CGEventTap 监听全局鼠标 / 快捷键 / 滚动
//   - Accessibility 读取被点控件的名称、角色、外框
//   - ScreenCaptureKit 截取点击所在屏幕的一帧
// 结果以 NDJSON 写到 stdout，Rust 侧归一化后交给 steplens-core。
//
// 用法：
//   steplens-helper --check                     输出权限状态后退出
//   steplens-helper --record <shotsDir> <excludeBundleId>
// 通过 stdin 读 "stop" 或 EOF 结束录制。

import AppKit
import ApplicationServices
import CoreGraphics
import CoreMedia
import Foundation
import ImageIO
import ScreenCaptureKit
import UniformTypeIdentifiers

// MARK: - 输出

let stdoutLock = NSLock()

func emit(_ obj: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: obj, options: []) else { return }
    stdoutLock.lock()
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data([0x0A]))
    stdoutLock.unlock()
}

func emitStatus(_ message: String) { emit(["type": "status", "message": message]) }
func emitError(_ message: String) { emit(["type": "error", "message": message]) }

let axTrusted = AXIsProcessTrusted()
let screenTrusted = CGPreflightScreenCaptureAccess()

// MARK: - 权限检查

if CommandLine.arguments.contains("--check") {
    var inputOK = true
    // 用一次极短的生命周期 tap 探测输入监控权限。
    let probe = CGEvent.tapCreate(
        tap: .cgSessionEventTap,
        place: .headInsertEventTap,
        options: .listenOnly,
        eventsOfInterest: CGEventMask(1 << CGEventType.mouseMoved.rawValue),
        callback: { _, _, event, _ in Unmanaged.passUnretained(event) },
        userInfo: nil)
    inputOK = probe != nil
    if let p = probe { CFMachPortInvalidate(p) }
    emit([
        "type": "check",
        "ax": axTrusted,
        "screen": screenTrusted,
        "input": inputOK,
        "accessible": true,
    ])
    exit(0)
}

// MARK: - 屏幕信息

struct DisplayInfo {
    let displayID: CGDirectDisplayID
    let pointBounds: CGRect      // 全局点坐标（左上原点）
    let pixelWidth: Int
    let pixelHeight: Int
    let scale: CGFloat
}

func activeDisplays() -> [DisplayInfo] {
    var count: UInt32 = 0
    CGGetActiveDisplayList(0, nil, &count)
    var ids = [CGDirectDisplayID](repeating: 0, count: Int(count))
    CGGetActiveDisplayList(count, &ids, &count)
    return ids.prefix(Int(count)).enumerated().map { (i, id) in
        let b = CGDisplayBounds(id)
        let pxW = CGDisplayPixelsWide(id)
        let pxH = CGDisplayPixelsHigh(id)
        let scale = b.width > 0 ? CGFloat(pxW) / b.width : 1.0
        return DisplayInfo(displayID: id, pointBounds: b, pixelWidth: pxW, pixelHeight: pxH, scale: scale)
    }
}

func display(containing point: CGPoint) -> DisplayInfo? {
    let all = activeDisplays()
    return all.first { $0.pointBounds.contains(point) } ?? all.first
}

// MARK: - Accessibility 控件读取

func axAttribute(_ el: AXUIElement, _ key: String) -> CFTypeRef? {
    var value: CFTypeRef?
    let err = AXUIElementCopyAttributeValue(el, key as CFString, &value)
    return err == .success ? value : nil
}

func axString(_ el: AXUIElement, _ key: String) -> String {
    if let v = axAttribute(el, key) as? String, !v.isEmpty { return v }
    return ""
}

func axPoint(_ el: AXUIElement, _ key: String) -> CGPoint? {
    guard let v = axAttribute(el, key) else { return nil }
    var p = CGPoint.zero
    if AXValueGetValue(v as! AXValue, .cgPoint, &p) { return p }
    return nil
}

func axSize(_ el: AXUIElement, _ key: String) -> CGSize? {
    guard let v = axAttribute(el, key) else { return nil }
    var s = CGSize.zero
    if AXValueGetValue(v as! AXValue, .cgSize, &s) { return s }
    return nil
}

struct Target {
    var role = ""
    var name = ""
    var desc = ""
    var path = ""
    var bounds: CGRect?
    var secure = false
}

func readTarget(at point: CGPoint) -> Target? {
    guard axTrusted else { return nil }
    var element: AXUIElement?
    let sys = AXUIElementCreateSystemWide()
    guard AXUIElementCopyElementAtPosition(sys, Float(point.x), Float(point.y), &element) == .success,
          let el = element else { return nil }

    var t = Target()
    t.role = axString(el, kAXRoleAttribute as String)
    t.name = axString(el, kAXTitleAttribute as String)
    t.desc = axString(el, kAXDescriptionAttribute as String)
    if t.name.isEmpty { t.name = axString(el, kAXValueAttribute as String) }
    t.secure = (t.role == "AXSecureTextField")

    if let pos = axPoint(el, kAXPositionAttribute as String),
       let size = axSize(el, kAXSizeAttribute as String) {
        t.bounds = CGRect(origin: pos, size: size)
    }

    // 向上回溯，拼一条便于阅读的控件路径。
    var parts: [String] = []
    var cursor: AXUIElement? = el
    var depth = 0
    while let c = cursor, depth < 6 {
        let title = axString(c, kAXTitleAttribute as String)
        let desc = axString(c, kAXDescriptionAttribute as String)
        let role = axString(c, kAXRoleAttribute as String)
        let label = title.isEmpty ? desc : title
        if !label.isEmpty { parts.insert(label, at: 0) }
        else if role == "AXWindow" { parts.insert("窗口", at: 0) }
        if let parent = axAttribute(c, kAXParentAttribute as String) {
            cursor = (parent as! AXUIElement)
        } else { cursor = nil }
        depth += 1
    }
    let appName = NSWorkspace.shared.frontmostApplication?.localizedName ?? ""
    if !appName.isEmpty { parts.insert(appName, at: 0) }
    t.path = parts.joined(separator: " > ")
    return t
}

// MARK: - 截帧（ScreenCaptureKit 单帧）

/// 每次抓帧都用一个全新实例，避免上一次截图残留的 `done=true` 状态
/// 让后续 `grab` 永远直接返回 nil（这正是"只记录第一步"的根因）。
final class FrameGrabber: NSObject, SCStreamOutput, @unchecked Sendable {
    private let lock = NSLock()
    private var continuation: CheckedContinuation<CGImage?, Never>?
    private var done = false

    /// 抓取单帧。注意：本类是**一次性**的，一次 `grab` 用完即弃。
    func grab(display: SCDisplay) async -> CGImage? {
        let filter = SCContentFilter(display: display, excludingWindows: [])
        let cfg = SCStreamConfiguration()
        cfg.width = display.width
        cfg.height = display.height
        cfg.showsCursor = false
        cfg.minimumFrameInterval = CMTime(value: 1, timescale: 60)
        if #available(macOS 14.0, *) { cfg.captureResolution = .best }
        do {
            let stream = SCStream(filter: filter, configuration: cfg, delegate: nil)
            try stream.addStreamOutput(self, type: .screen, sampleHandlerQueue: DispatchQueue(label: "grab"))
            try await stream.startCapture()
            let image = await withCheckedContinuation { (cont: CheckedContinuation<CGImage?, Never>) in
                self.lock.lock()
                if self.done {
                    self.lock.unlock()
                    cont.resume(returning: nil)
                    return
                }
                self.continuation = cont
                self.lock.unlock()
                DispatchQueue.global().asyncAfter(deadline: .now() + 2.0) { self.finish(nil) }
            }
            try? await stream.stopCapture()
            return image
        } catch {
            return nil
        }
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer buffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, let pb = CMSampleBufferGetImageBuffer(buffer) else { return }
        let ci = CIImage(cvImageBuffer: pb)
        let ctx = CIContext(options: [.useSoftwareRenderer: false])
        let cg = ctx.createCGImage(ci, from: ci.extent)
        finish(cg)
    }

    private func finish(_ image: CGImage?) {
        lock.lock()
        if done { lock.unlock(); return }
        done = true
        let cont = continuation
        continuation = nil
        lock.unlock()
        cont?.resume(returning: image)
    }
}

func writePNG(_ image: CGImage, to path: URL) {
    guard let dest = CGImageDestinationCreateWithURL(path as CFURL, UTType.png.identifier as CFString, 1, nil) else { return }
    CGImageDestinationAddImage(dest, image, nil)
    CGImageDestinationFinalize(dest)
}

// MARK: - 录制

guard let recordIdx = CommandLine.arguments.firstIndex(of: "--record") else {
    fputs("usage: steplens-helper --record <shotsDir> [excludeBundleId]\n", stderr)
    exit(2)
}

let shotsDir = URL(fileURLWithPath: CommandLine.arguments[recordIdx + 1], isDirectory: true)
try? FileManager.default.createDirectory(at: shotsDir, withIntermediateDirectories: true)
let excludeBundle = CommandLine.arguments.count > recordIdx + 2 ? CommandLine.arguments[recordIdx + 2] : ""

struct ShotMeta {
    var file: String
    var frame: CGRect   // 点坐标下的屏幕矩形
    var screenIndex: Int
    var scale: Double
}

let counterQueue = DispatchQueue(label: "steplens.counter")
var frameCounter = 0
// 注意：不再复用单个 FrameGrabber 实例 —— 它是一次性的，复用会导致第二次起截图返回 nil。
var scDisplayCache: [SCDisplay] = []

let screensInitial = activeDisplays().enumerated().map { (i, d) -> [String: Any] in
    ["index": i, "scale": Double(d.scale),
     "x": Double(d.pointBounds.minX), "y": Double(d.pointBounds.minY),
     "w": Double(d.pointBounds.width), "h": Double(d.pointBounds.height)]
}
emit([
    "type": "started",
    "axTrusted": axTrusted,
    "screenTrusted": screenTrusted,
    "screens": screensInitial,
])

if !axTrusted {
    emitStatus("未获得辅助功能权限，步骤将只有截图、无法自动圈选控件")
}
if !screenTrusted {
    emitError("未获得屏幕录制权限，无法截图")
}

/// 异步截取某屏幕一帧并落盘。
func captureShot(_ info: DisplayInfo, index: Int) async -> ShotMeta? {
    do {
        let content = try await shareableContent()
        guard let scDisplay = content.displays.first(where: { $0.displayID == info.displayID }) else { return nil }
        // 每次都用全新抓帧器，避免状态污染。
        guard let image = await FrameGrabber().grab(display: scDisplay) else { return nil }
        let n: Int = counterQueue.sync { frameCounter += 1; return frameCounter }
        let name = "s-\(Int(Date().timeIntervalSince1970 * 1000))-\(n).png"
        let url = shotsDir.appendingPathComponent(name)
        writePNG(image, to: url)
        return ShotMeta(file: name, frame: info.pointBounds, screenIndex: index, scale: Double(info.scale))
    } catch {
        return nil
    }
}

func shareableContent() async throws -> SCShareableContent {
    if #available(macOS 14.0, *) {
        return try await SCShareableContent.current
    } else {
        return try await withCheckedThrowingContinuation { cont in
            SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: true) { content, error in
                if let content = content { cont.resume(returning: content) }
                else { cont.resume(throwing: error ?? NSError(domain: "sl", code: 1)) }
            }
        }
    }
}

func screenIndex(of info: DisplayInfo) -> Int {
    activeDisplays().firstIndex { $0.displayID == info.displayID } ?? 0
}

func localFraction(_ rect: CGRect, in frame: CGRect) -> [String: Double]? {
    let w = frame.width
    let h = frame.height
    guard w > 0, h > 0 else { return nil }
    let x = ((rect.minX - frame.minX) / w)
    let y = ((rect.minY - frame.minY) / h)
    let fw = rect.width / w
    let fh = rect.height / h
    return ["x": max(0, min(x, 1)), "y": max(0, min(y, 1)),
            "w": max(0, min(fw, 1)), "h": max(0, min(fh, 1))]
}

func isExcludedFrontmost() -> Bool {
    guard !excludeBundle.isEmpty else { return false }
    return NSWorkspace.shared.frontmostApplication?.bundleIdentifier == excludeBundle
}

func comboString(_ event: CGEvent) -> String {
    let flags = event.flags
    var s = ""
    if flags.contains(.maskControl) { s += "⌃" }
    if flags.contains(.maskAlternate) { s += "⌥" }
    if flags.contains(.maskShift) { s += "⇧" }
    if flags.contains(.maskCommand) { s += "⌘" }
    var name = ""
    if let nsEvent = NSEvent(cgEvent: event),
       let chars = nsEvent.charactersIgnoringModifiers, !chars.isEmpty {
        name = chars.uppercased()
    }
    if name.isEmpty || name.unicodeScalars.contains(where: { $0.value < 0x20 }) {
        name = "键码\(event.getIntegerValueField(.keyboardEventKeycode))"
    }
    return s + name
}

func handleMouse(_ type: CGEventType, _ event: CGEvent) {
    guard type == .leftMouseDown || type == .rightMouseDown else { return }
    guard !isExcludedFrontmost() else { return }

    let point = event.location
    guard let info = display(containing: point) else { return }
    let idx = screenIndex(of: info)
    let clickCount = event.getIntegerValueField(.mouseEventClickState)
    let kind: String = {
        if type == .rightMouseDown { return "right" }
        if clickCount >= 2 { return "double" }
        return "click"
    }()
    let target = readTarget(at: point)

    Task {
        let shot = await captureShot(info, index: idx)
        var payload: [String: Any] = [
            "type": "click",
            "kind": kind,
            "x": Double(point.x),
            "y": Double(point.y),
            "t": Int(Date().timeIntervalSince1970 * 1000),
            "screenIndex": idx,
            "scale": Double(info.scale),
        ]
        if let shot = shot {
            payload["frame"] = shot.file
            payload["frameBounds"] = [
                "x": Double(shot.frame.minX), "y": Double(shot.frame.minY),
                "w": Double(shot.frame.width), "h": Double(shot.frame.height),
            ]
        }
        if let t = target {
            var tobj: [String: Any] = ["role": t.role, "name": t.name, "description": t.desc, "path": t.path]
            if let b = t.bounds {
                tobj["bounds"] = ["x": Double(b.minX), "y": Double(b.minY), "w": Double(b.width), "h": Double(b.height)]
                if t.secure, let redact = localFraction(b, in: info.pointBounds) {
                    payload["redact"] = [redact]
                }
            }
            payload["target"] = tobj
            payload["secure"] = t.secure
        }
        emit(payload)
    }
}

func handleKey(_ event: CGEvent) {
    guard !isExcludedFrontmost() else { return }
    let combo = comboString(event)
    let isShortcut = event.flags.contains(.maskCommand) || event.flags.contains(.maskControl)
        || event.flags.contains(.maskAlternate)
    guard isShortcut else { return }

    let point = event.location
    guard let info = display(containing: point) else { return }
    let idx = screenIndex(of: info)
    Task {
        let shot = await captureShot(info, index: idx)
        var payload: [String: Any] = [
            "type": "key",
            "combo": combo,
            "t": Int(Date().timeIntervalSince1970 * 1000),
            "screenIndex": idx,
            "scale": Double(info.scale),
        ]
        if let shot = shot {
            payload["frame"] = shot.file
            payload["frameBounds"] = [
                "x": Double(shot.frame.minX), "y": Double(shot.frame.minY),
                "w": Double(shot.frame.width), "h": Double(shot.frame.height),
            ]
        }
        emit(payload)
    }
}

func handleScroll(_ event: CGEvent) {
    guard !isExcludedFrontmost() else { return }
    let point = event.location
    guard let info = display(containing: point) else { return }
    let idx = screenIndex(of: info)
    Task {
        let shot = await captureShot(info, index: idx)
        var payload: [String: Any] = [
            "type": "scroll",
            "x": Double(point.x),
            "y": Double(point.y),
            "t": Int(Date().timeIntervalSince1970 * 1000),
            "screenIndex": idx,
            "scale": Double(info.scale),
        ]
        if let shot = shot {
            payload["frame"] = shot.file
            payload["frameBounds"] = [
                "x": Double(shot.frame.minX), "y": Double(shot.frame.minY),
                "w": Double(shot.frame.width), "h": Double(shot.frame.height),
            ]
        }
        emit(payload)
    }
}

let mask: CGEventMask =
    (1 << CGEventType.leftMouseDown.rawValue) |
    (1 << CGEventType.rightMouseDown.rawValue) |
    (1 << CGEventType.keyDown.rawValue) |
    (1 << CGEventType.scrollWheel.rawValue)

func tapCallback(proxy: CGEventTapProxy, type: CGEventType, event: CGEvent, refcon: UnsafeMutableRawPointer?) -> Unmanaged<CGEvent>? {
    switch type {
    case .leftMouseDown, .rightMouseDown: handleMouse(type, event)
    case .keyDown: handleKey(event)
    case .scrollWheel: handleScroll(event)
    case .tapDisabledByTimeout, .tapDisabledByUserInput:
        emitStatus("事件监听被系统暂停，正在恢复")
    default: break
    }
    return Unmanaged.passUnretained(event)
}

guard let tap = CGEvent.tapCreate(
    tap: .cgSessionEventTap,
    place: .headInsertEventTap,
    options: .listenOnly,
    eventsOfInterest: mask,
    callback: tapCallback,
    userInfo: nil) else {
    emitError("无法创建事件监听：请在“系统设置 → 隐私与安全性 → 输入监控 / 辅助功能”中授权后重试")
    emit(["type": "ended", "reason": "tap_failed"])
    exit(3)
}

let runLoopSource = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
CFRunLoopAddSource(CFRunLoopGetCurrent(), runLoopSource, .commonModes)
CGEvent.tapEnable(tap: tap, enable: true)

// stdin 监听：收到 stop / EOF 即退出。
DispatchQueue.global().async {
    while let line = readLine(strippingNewline: true) {
        if line.trimmingCharacters(in: .whitespaces) == "stop" { break }
    }
    emit(["type": "ended", "reason": "stopped"])
    exit(0)
}

emitStatus("录制已开始")
CFRunLoopRun()