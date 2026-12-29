// The Mac app: the window of the menu. The menu itself is launcher/menu.mjs, which this starts and
// which says what to show, a line for each: "app:progress 0.5", "app:window <address>",
// "app:choose <title>" and "app:error <text>". It is told "folder <path>", and "closed" and "opened" for
// the window. The app stays until the menu has ended, which it does after the match.
import AppKit
import WebKit

final class App: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate {
    let name = Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as! String
    let menu = Process()
    let toMenu = Pipe(), fromMenu = Pipe()
    var unread = Data()
    var window: NSWindow!
    var page: WKWebView!
    var pageColor: NSKeyValueObservation?
    let cover = NSVisualEffectView()
    let bar = NSProgressIndicator()

    func applicationDidFinishLaunching(_: Notification) {
        signal(SIGPIPE, SIG_IGN)
        makeMainMenu()
        makeWindow()
        startMenu()
    }

    func makeMainMenu() {
        // Without these no text can be copied or pasted by its keys.
        let edit = NSMenu(title: "Edit")
        for (title, action, key) in [("Undo", "undo:", "z"), ("Cut", "cut:", "x"), ("Copy", "copy:", "c"),
                                     ("Paste", "paste:", "v"), ("Select All", "selectAll:", "a")] {
            edit.addItem(withTitle: title, action: Selector(action), keyEquivalent: key)
        }
        let own = NSMenu()
        own.addItem(withTitle: "Hide \(name)", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        own.addItem(withTitle: "Close \(name)", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "q")
        let windows = NSMenu(title: "Window")
        windows.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windows.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        let all = NSMenu()
        for x in [own, edit, windows] {
            let item = NSMenuItem()
            item.submenu = x
            all.addItem(item)
        }
        NSApp.mainMenu = all
    }

    func makeWindow() {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1240, height: 820),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = name
        window.titlebarAppearsTransparent = true
        window.isReleasedWhenClosed = false
        window.contentMinSize = NSSize(width: 720, height: 520)
        window.appearance = NSAppearance(named: .darkAqua)
        window.center()
        window.setFrameAutosaveName("menu")
        window.delegate = self

        page = WKWebView(frame: window.contentView!.bounds)
        page.autoresizingMask = [.width, .height]
        page.navigationDelegate = self
        page.uiDelegate = self
        window.contentView!.addSubview(page)
        // The title bar has the color of the page below it.
        pageColor = page.observe(\.underPageBackgroundColor) { [unowned self] page, _ in
            guard page.url != nil, let color = page.underPageBackgroundColor.usingColorSpace(.sRGB) else { return }
            window.backgroundColor = color
            window.appearance = NSAppearance(named: color.brightnessComponent < 0.5 ? .darkAqua : .aqua)
        }

        cover.frame = window.contentView!.bounds
        cover.autoresizingMask = [.width, .height]
        cover.material = .windowBackground
        let icon = NSImageView(image: NSApp.applicationIconImage)
        icon.imageScaling = .scaleProportionallyUpOrDown
        bar.isIndeterminate = true
        bar.maxValue = 1
        bar.setAccessibilityLabel(name)
        for x in [icon, bar] {
            x.translatesAutoresizingMaskIntoConstraints = false
            cover.addSubview(x)
            x.centerXAnchor.constraint(equalTo: cover.centerXAnchor).isActive = true
        }
        NSLayoutConstraint.activate([
            icon.widthAnchor.constraint(equalToConstant: 96), icon.heightAnchor.constraint(equalToConstant: 96),
            icon.centerYAnchor.constraint(equalTo: cover.centerYAnchor, constant: -32),
            bar.widthAnchor.constraint(equalToConstant: 280), bar.topAnchor.constraint(equalTo: icon.bottomAnchor, constant: 24),
        ])
        window.contentView!.addSubview(cover)
        bar.startAnimation(nil)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate()
    }

    func startMenu() {
        let files = Bundle.main.resourceURL!
        menu.executableURL = files.appendingPathComponent("node")
        menu.arguments = [files.appendingPathComponent("launcher/menu.mjs").path]
        menu.environment = ProcessInfo.processInfo.environment
            .merging(["SB_LANGUAGES": Locale.preferredLanguages.joined(separator: ",")]) { $1 }
        menu.standardInput = toMenu
        menu.standardOutput = fromMenu
        fromMenu.fileHandleForReading.readabilityHandler = { [unowned self] file in
            let data = file.availableData
            if data.isEmpty { file.readabilityHandler = nil }
            DispatchQueue.main.async { self.read(data) }
        }
        menu.terminationHandler = { _ in DispatchQueue.main.async { NSApp.terminate(nil) } }
        do { try menu.run() } catch {
            tell(error.localizedDescription)
            NSApp.terminate(nil)
        }
    }

    func read(_ data: Data) {
        unread.append(data)
        while let end = unread.firstIndex(of: 10) {
            let line = String(decoding: unread[..<end], as: UTF8.self)
            unread.removeSubrange(...end)
            guard line.hasPrefix("app:"), let space = line.firstIndex(of: " ") else { continue }
            let rest = String(line[line.index(after: space)...])
            switch line[..<space] {
            case "app:progress": show(Double(rest) ?? 0)
            case "app:window": if let url = URL(string: rest) { page.load(URLRequest(url: url)) }
            case "app:choose": choose(rest)
            case "app:error": tell(rest)
            default: break
            }
        }
    }

    /// While the game is put together, instead of the page. Over the page if it is there already.
    func show(_ done: Double) {
        cover.isHidden = done >= 1 && page.url != nil
        bar.isIndeterminate = done >= 1
        bar.doubleValue = done
    }

    func say(_ line: String) { try? toMenu.fileHandleForWriting.write(contentsOf: Data((line + "\n").utf8)) }

    func choose(_ title: String) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.message = title
        panel.directoryURL = URL(fileURLWithPath: "/Applications")
        panel.beginSheetModal(for: window) { [unowned self] answer in
            let path = answer == .OK ? panel.url?.path ?? "" : ""
            say("folder " + path)
        }
    }

    func tell(_ text: String) {
        cover.isHidden = page.url != nil
        let alert = NSAlert()
        alert.messageText = name
        alert.informativeText = text
        alert.runModal()
    }

    func webView(_: WKWebView, didFinish _: WKNavigation!) { cover.isHidden = true }

    // The page's own programs ended.
    func webViewWebContentProcessDidTerminate(_ page: WKWebView) { page.reload() }

    // The only page here is the menu's. Links open in the player's browser.
    func webView(_: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.host == "127.0.0.1" ? .allow : .cancel)
    }

    func webView(_: WKWebView, createWebViewWith _: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures _: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, url.scheme == "https" { NSWorkspace.shared.open(url) }
        return nil
    }

    func windowWillClose(_: Notification) { say("closed") }

    // The window was closed while a match or an update went on.
    func applicationShouldHandleReopen(_: NSApplication, hasVisibleWindows _: Bool) -> Bool {
        if !window.isVisible && !window.isMiniaturized { say("opened") }
        window.makeKeyAndOrderFront(nil)
        return false
    }

    // Quitting is closing the window: the menu ends by itself, after the match if there is one.
    func applicationShouldTerminate(_: NSApplication) -> NSApplication.TerminateReply {
        if !menu.isRunning { return .terminateNow }
        if window.isVisible || window.isMiniaturized { window.close() }
        return .terminateCancel
    }
}

let app = App()
NSApplication.shared.delegate = app
NSApplication.shared.setActivationPolicy(.regular)
NSApplication.shared.run()
