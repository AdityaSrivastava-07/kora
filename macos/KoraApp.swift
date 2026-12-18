import Cocoa
import WebKit

struct KoraConfig: Decodable {
    let projectDir: String
    let nodeBinDir: String
    let npmBinDir: String
    let port: Int
}

final class KoraAppDelegate: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var loadingOverlay: NSView!
    private var loadingLabel: NSTextField!
    private var spinner: NSProgressIndicator!

    private var config: KoraConfig!
    private var spawnedServerProcess: Process?
    private var serverLogHandle: FileHandle?

    private let koraBackground = NSColor(srgbRed: 19.0 / 255.0, green: 19.0 / 255.0, blue: 20.0 / 255.0, alpha: 1.0)
    private let koraTextMuted = NSColor(srgbRed: 154.0 / 255.0, green: 160.0 / 255.0, blue: 166.0 / 255.0, alpha: 1.0)

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        config = loadConfig()
        setupMenuBar()
        setupWindow()
        NSApp.activate(ignoringOtherApps: true)
        startServicesAndLoad()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            window.makeKeyAndOrderFront(nil)
        }
        NSApp.activate(ignoringOtherApps: true)
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        if let proc = spawnedServerProcess, proc.isRunning {
            let pid = proc.processIdentifier
            proc.terminate()
            DispatchQueue.global().asyncAfter(deadline: .now() + 0.5) {
                if proc.isRunning {
                    kill(pid, SIGKILL)
                }
            }
            let pidPath = koraHomePath("kora.pid")
            if let content = try? String(contentsOfFile: pidPath, encoding: .utf8),
               content.trimmingCharacters(in: .whitespacesAndNewlines) == String(pid) {
                try? FileManager.default.removeItem(atPath: pidPath)
            }
        }
        try? serverLogHandle?.close()
    }

    // MARK: - Config & Paths

    private func loadConfig() -> KoraConfig {
        if let url = Bundle.main.url(forResource: "kora-config", withExtension: "json"),
           let data = try? Data(contentsOf: url),
           let decoded = try? JSONDecoder().decode(KoraConfig.self, from: data) {
            return decoded
        }
        return KoraConfig(
            projectDir: FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Desktop/kora").path,
            nodeBinDir: "/usr/local/bin",
            npmBinDir: "/usr/local/bin",
            port: 3001
        )
    }

    private func koraHomeDirectory() -> URL {
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".kora", isDirectory: true)
    }

    private func koraHomePath(_ filename: String) -> String {
        koraHomeDirectory().appendingPathComponent(filename).path
    }

    private func buildRuntimePath() -> String {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser.path
        var parts: [String] = []

        if !config.nodeBinDir.isEmpty { parts.append(config.nodeBinDir) }
        if !config.npmBinDir.isEmpty && config.npmBinDir != config.nodeBinDir { parts.append(config.npmBinDir) }
        parts.append(contentsOf: ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"])

        let voltaBin = "\(home)/.volta/bin"
        if fm.fileExists(atPath: voltaBin) { parts.append(voltaBin) }

        let fnmBin = "\(home)/.local/share/fnm/aliases/default/bin"
        if fm.fileExists(atPath: fnmBin) { parts.append(fnmBin) }

        let nvmDir = "\(home)/.nvm/versions/node"
        if let entries = try? fm.contentsOfDirectory(atPath: nvmDir) {
            let sorted = entries.sorted { $0.compare($1, options: .numeric) == .orderedDescending }
            if let latest = sorted.first {
                let candidate = "\(nvmDir)/\(latest)/bin"
                if fm.fileExists(atPath: candidate) {
                    parts.append(candidate)
                }
            }
        }

        if let existing = ProcessInfo.processInfo.environment["PATH"], !existing.isEmpty {
            parts.append(existing)
        }
        return parts.joined(separator: ":")
    }

    private func findExecutable(_ name: String, in pathString: String) -> String? {
        let fm = FileManager.default
        for dir in pathString.split(separator: ":") {
            let candidate = "\(dir)/\(name)"
            if fm.isExecutableFile(atPath: candidate) {
                return candidate
            }
        }
        return nil
    }

    // MARK: - Window & WebView

    private func setupWindow() {
        let initialRect = NSRect(x: 0, y: 0, width: 1200, height: 800)
        window = NSWindow(
            contentRect: initialRect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Kora"
        window.minSize = NSSize(width: 720, height: 520)
        window.backgroundColor = koraBackground
        window.appearance = NSAppearance(named: .darkAqua)
        window.titlebarAppearsTransparent = true
        window.isReleasedWhenClosed = false
        window.center()
        window.setFrameAutosaveName("KoraMainWindow")

        let container = NSView(frame: window.contentView?.bounds ?? initialRect)
        container.autoresizingMask = [.width, .height]
        container.wantsLayer = true
        container.layer?.backgroundColor = koraBackground.cgColor
        window.contentView = container

        let webConfig = WKWebViewConfiguration()
        webConfig.websiteDataStore = WKWebsiteDataStore.default()

        webView = WKWebView(frame: container.bounds, configuration: webConfig)
        webView.autoresizingMask = [.width, .height]
        webView.uiDelegate = self
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        webView.underPageBackgroundColor = koraBackground
        webView.isHidden = true
        container.addSubview(webView)

        loadingOverlay = NSView(frame: container.bounds)
        loadingOverlay.autoresizingMask = [.width, .height]
        loadingOverlay.wantsLayer = true
        loadingOverlay.layer?.backgroundColor = koraBackground.cgColor

        let stack = NSStackView()
        stack.orientation = .vertical
        stack.alignment = .centerX
        stack.spacing = 12
        stack.translatesAutoresizingMaskIntoConstraints = false

        spinner = NSProgressIndicator()
        spinner.style = .spinning
        spinner.controlSize = .regular
        spinner.appearance = NSAppearance(named: .darkAqua)
        spinner.startAnimation(nil)

        loadingLabel = NSTextField(labelWithString: "Starting Kora...")
        loadingLabel.font = NSFont.systemFont(ofSize: 13.5, weight: .medium)
        loadingLabel.textColor = koraTextMuted

        stack.addArrangedSubview(spinner)
        stack.addArrangedSubview(loadingLabel)
        loadingOverlay.addSubview(stack)

        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: loadingOverlay.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: loadingOverlay.centerYAnchor)
        ])

        container.addSubview(loadingOverlay)
        window.makeKeyAndOrderFront(nil)
    }

    // MARK: - Native Menu Bar

    private func setupMenuBar() {
        let mainMenu = NSMenu()

        // Kora (Application) Menu
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu(title: "Kora")
        appMenu.addItem(withTitle: "Hide Kora", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = appMenu.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Quit Kora", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu

        // Edit Menu (Required for Copy/Paste/Undo/Select All in WKWebView)
        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redoItem = editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
        redoItem.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu

        // View Menu
        let viewMenuItem = NSMenuItem()
        mainMenu.addItem(viewMenuItem)
        let viewMenu = NSMenu(title: "View")
        viewMenu.addItem(withTitle: "Reload", action: #selector(reloadPage(_:)), keyEquivalent: "r")
        viewMenu.addItem(NSMenuItem.separator())
        viewMenu.addItem(withTitle: "Zoom In", action: #selector(zoomIn(_:)), keyEquivalent: "=")
        viewMenu.addItem(withTitle: "Zoom Out", action: #selector(zoomOut(_:)), keyEquivalent: "-")
        viewMenu.addItem(withTitle: "Actual Size", action: #selector(resetZoom(_:)), keyEquivalent: "0")
        viewMenu.addItem(NSMenuItem.separator())
        let fullScreen = viewMenu.addItem(withTitle: "Toggle Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fullScreen.keyEquivalentModifierMask = [.command, .control]
        viewMenuItem.submenu = viewMenu

        // Window Menu
        let windowMenuItem = NSMenuItem()
        mainMenu.addItem(windowMenuItem)
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowMenuItem.submenu = windowMenu
        NSApp.windowsMenu = windowMenu

        NSApp.mainMenu = mainMenu
    }

    @objc private func reloadPage(_ sender: Any?) {
        webView.reload()
    }

    @objc private func zoomIn(_ sender: Any?) {
        webView.pageZoom = min(webView.pageZoom + 0.1, 2.5)
    }

    @objc private func zoomOut(_ sender: Any?) {
        webView.pageZoom = max(webView.pageZoom - 0.1, 0.5)
    }

    @objc private func resetZoom(_ sender: Any?) {
        webView.pageZoom = 1.0
    }

    // MARK: - Ollama & Kora Backend Startup

    private func startServicesAndLoad() {
        let runtimePath = buildRuntimePath()
        let port = config.port
        let koraUrlString = "http://localhost:\(port)/"

        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }

            // 1. Ensure Ollama is running
            if !self.isHttpReady("http://localhost:11434/api/tags", timeout: 1.5) {
                DispatchQueue.main.async {
                    self.loadingLabel.stringValue = "Starting Ollama..."
                }
                self.launchOllama(runtimePath: runtimePath)
                for _ in 0..<20 {
                    if self.isHttpReady("http://localhost:11434/api/tags", timeout: 1.0) {
                        break
                    }
                    Thread.sleep(forTimeInterval: 0.5)
                }
            }

            // 2. Ensure Kora local proxy server is running
            if !self.isHttpReady(koraUrlString, timeout: 1.0) {
                DispatchQueue.main.async {
                    self.loadingLabel.stringValue = "Starting Kora server..."
                }
                do {
                    try self.spawnKoraServer(runtimePath: runtimePath)
                } catch {
                    DispatchQueue.main.async {
                        self.showStartupError("Failed to start local Kora server: \(error.localizedDescription)")
                    }
                    return
                }

                var serverReady = false
                for _ in 0..<60 {
                    if self.isHttpReady(koraUrlString, timeout: 1.0) {
                        serverReady = true
                        break
                    }
                    Thread.sleep(forTimeInterval: 0.25)
                }

                if !serverReady {
                    DispatchQueue.main.async {
                        self.showStartupError("Kora server did not respond on port \(port). Check ~/.kora/kora.log.")
                    }
                    return
                }
            }

            DispatchQueue.main.async {
                self.loadingLabel.stringValue = "Loading Kora..."
                if let url = URL(string: koraUrlString) {
                    self.webView.load(URLRequest(url: url))
                }
            }
        }
    }

    private func isHttpReady(_ urlString: String, timeout: TimeInterval) -> Bool {
        guard let url = URL(string: urlString) else { return false }
        let sem = DispatchSemaphore(value: 0)
        var ok = false

        var req = URLRequest(url: url)
        req.timeoutInterval = timeout
        req.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData

        let task = URLSession.shared.dataTask(with: req) { _, response, error in
            if error == nil, let http = response as? HTTPURLResponse, (200...399).contains(http.statusCode) {
                ok = true
            }
            sem.signal()
        }
        task.resume()
        _ = sem.wait(timeout: .now() + timeout + 0.3)
        return ok
    }

    private func launchOllama(runtimePath: String) {
        let fm = FileManager.default
        if fm.fileExists(atPath: "/Applications/Ollama.app") {
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: "/usr/bin/open")
            proc.arguments = ["-ga", "Ollama"]
            try? proc.run()
            proc.waitUntilExit()
        } else if let ollamaBin = findExecutable("ollama", in: runtimePath) {
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: ollamaBin)
            proc.arguments = ["serve"]
            var env = ProcessInfo.processInfo.environment
            env["PATH"] = runtimePath
            proc.environment = env
            try? proc.run()
        }
    }

    private func spawnKoraServer(runtimePath: String) throws {
        guard let nodeBin = findExecutable("node", in: runtimePath) else {
            throw NSError(
                domain: "KoraApp",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "Node.js binary not found in PATH (\(runtimePath))."]
            )
        }

        let bundledServerScript = Bundle.main.resourceURL?
            .appendingPathComponent("app/server/index.js")
            .path
        let devServerScript = URL(fileURLWithPath: config.projectDir)
            .appendingPathComponent("server/index.js")
            .path

        let isBundledRuntime: Bool
        let serverScript: String
        if let bundled = bundledServerScript, FileManager.default.fileExists(atPath: bundled) {
            isBundledRuntime = true
            serverScript = bundled
        } else if FileManager.default.fileExists(atPath: devServerScript) {
            isBundledRuntime = false
            serverScript = devServerScript
        } else {
            throw NSError(
                domain: "KoraApp",
                code: 2,
                userInfo: [NSLocalizedDescriptionKey: "Server script missing at \(devServerScript)."]
            )
        }

        let homeDir = koraHomeDirectory()
        try FileManager.default.createDirectory(at: homeDir, withIntermediateDirectories: true)

        let logUrl = homeDir.appendingPathComponent("kora.log")
        FileManager.default.createFile(atPath: logUrl.path, contents: nil)
        let logHandle = try FileHandle(forWritingTo: logUrl)
        try logHandle.truncate(atOffset: 0)
        self.serverLogHandle = logHandle

        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: nodeBin)
        proc.arguments = [serverScript]
        proc.currentDirectoryURL = homeDir

        var env = ProcessInfo.processInfo.environment
        env["PATH"] = runtimePath
        env["PORT"] = String(config.port)
        if isBundledRuntime && env["KORA_DATA_DIR"] == nil {
            let userDataDir = koraHomePath("data")
            try FileManager.default.createDirectory(atPath: userDataDir, withIntermediateDirectories: true)
            env["KORA_DATA_DIR"] = userDataDir
        }
        proc.environment = env

        proc.standardOutput = logHandle
        proc.standardError = logHandle

        try proc.run()
        self.spawnedServerProcess = proc

        let pidPath = koraHomePath("kora.pid")
        try? String(proc.processIdentifier).write(toFile: pidPath, atomically: true, encoding: .utf8)
    }

    private func showStartupError(_ message: String) {
        spinner.stopAnimation(nil)
        spinner.isHidden = true
        loadingLabel.stringValue = message

        let alert = NSAlert()
        alert.messageText = "Kora could not start"
        alert.informativeText = message
        alert.alertStyle = .critical
        alert.addButton(withTitle: "Quit")
        alert.beginSheetModal(for: window) { _ in
            NSApp.terminate(nil)
        }
    }

    // MARK: - WKNavigationDelegate

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView.isHidden {
            webView.isHidden = false
            loadingOverlay.isHidden = true
            spinner.stopAnimation(nil)
            window.makeFirstResponder(webView)
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        loadingLabel.stringValue = "Failed to load Kora: \(error.localizedDescription)"
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        loadingLabel.stringValue = "Cannot reach Kora at http://localhost:\(config.port): \(error.localizedDescription)"
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        preferences: WKWebpagePreferences,
        decisionHandler: @escaping (WKNavigationActionPolicy, WKWebpagePreferences) -> Void
    ) {
        if navigationAction.shouldPerformDownload {
            decisionHandler(.download, preferences)
            return
        }
        if navigationAction.navigationType == .linkActivated,
           let url = navigationAction.request.url,
           let scheme = url.scheme?.lowercased(),
           scheme == "http" || scheme == "https" {
            let host = (url.host ?? "").lowercased()
            if host != "localhost" && host != "127.0.0.1" {
                NSWorkspace.shared.open(url)
                decisionHandler(.cancel, preferences)
                return
            }
        }
        decisionHandler(.allow, preferences)
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationResponse: WKNavigationResponse,
        decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
    ) {
        if let http = navigationResponse.response as? HTTPURLResponse,
           let disp = http.value(forHTTPHeaderField: "Content-Disposition"),
           disp.lowercased().contains("attachment") {
            decisionHandler(.download)
            return
        }
        if !navigationResponse.canShowMIMEType {
            decisionHandler(.download)
            return
        }
        decisionHandler(.allow)
    }

    func webView(
        _ webView: WKWebView,
        navigationAction: WKNavigationAction,
        didBecome download: WKDownload
    ) {
        download.delegate = self
    }

    func webView(
        _ webView: WKWebView,
        navigationResponse: WKNavigationResponse,
        didBecome download: WKDownload
    ) {
        download.delegate = self
    }

    // MARK: - WKDownloadDelegate

    func download(
        _ download: WKDownload,
        decideDestinationUsing response: URLResponse,
        suggestedFilename: String,
        completionHandler: @escaping (URL?) -> Void
    ) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        panel.beginSheetModal(for: window) { result in
            if result == .OK {
                completionHandler(panel.url)
            } else {
                completionHandler(nil)
            }
        }
    }

    // MARK: - WKUIDelegate

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url {
            let host = (url.host ?? "").lowercased()
            if host != "localhost" && host != "127.0.0.1" {
                NSWorkspace.shared.open(url)
            } else {
                webView.load(navigationAction.request)
            }
        }
        return nil
    }

    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping ([URL]?) -> Void
    ) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection

        panel.beginSheetModal(for: window) { response in
            if response == .OK {
                completionHandler(panel.urls)
            } else {
                completionHandler(nil)
            }
        }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = "Kora"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        alert.beginSheetModal(for: window) { _ in
            completionHandler()
        }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = "Kora"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window) { response in
            completionHandler(response == .alertFirstButtonReturn)
        }
    }

    @available(macOS 12.0, *)
    func webView(
        _ webView: WKWebView,
        requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        type: WKMediaCaptureType,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        let host = origin.host.lowercased()
        if (host == "localhost" || host == "127.0.0.1") && type == .microphone {
            decisionHandler(.grant)
        } else {
            decisionHandler(.deny)
        }
    }
}

let app = NSApplication.shared
let delegate = KoraAppDelegate()
app.delegate = delegate
app.run()
