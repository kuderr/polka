import AppKit
import WebKit

// Standalone review host. The released client uses Tauri and never loads this code.
@main
@MainActor
final class Study: NSObject, NSApplicationDelegate, WKNavigationDelegate {
  private let checking = CommandLine.arguments.contains("--check")
  private let window = NSWindow(
    contentRect: NSRect(x: 0, y: 0, width: 1180, height: 800),
    styleMask: [.titled, .closable, .resizable, .miniaturizable],
    backing: .buffered,
    defer: false
  )
  private var web: WKWebView?
  private var hidden = false
  private var page: URL?

  static func main() {
    let app = NSApplication.shared
    let delegate = Study()
    app.delegate = delegate
    app.setActivationPolicy(delegate.checking ? .prohibited : .regular)
    withExtendedLifetime(delegate) { app.run() }
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    guard let file = Bundle.main.url(forResource: "Polka-lab", withExtension: "html"),
      let source = Bundle.main.url(forResource: "commands", withExtension: "js"),
      let script = try? String(contentsOf: source, encoding: .utf8)
    else { fail("Missing local resources") }
    page = file
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.userContentController.addUserScript(
      WKUserScript(
        source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true
      ))
    let view = WKWebView(frame: window.contentLayoutRect, configuration: config)
    web = view
    view.navigationDelegate = self
    window.contentView = view
    window.isReleasedWhenClosed = false
    window.tabbingMode = .disallowed
    window.title = "Polka Study · Вкладки"
    window.contentMinSize = NSSize(width: 350, height: 580)
    window.center()
    NSApp.mainMenu = makeMenu()
    if !checking { show() }
    var url = URLComponents(url: file, resolvingAgainstBaseURL: false)
    url?.fragment = "tabs"
    guard let start = url?.url else { fail("Invalid resource path") }
    view.loadFileURL(start, allowingReadAccessTo: file)
    if checking {
      Task {
        do { try await Task.sleep(for: .seconds(25)) } catch { return }
        fail("Timed out while checking the offline study")
      }
    }
  }

  private func show() {
    hidden = false
    guard !checking else { return }
    window.makeKeyAndOrderFront(nil)
    if let web { window.makeFirstResponder(web) }
    NSApp.activate()
  }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool
  {
    if !flag { show() }
    return true
  }

  private func makeMenu() -> NSMenu {
    let bar = NSMenu()
    func menu(_ title: String) -> NSMenu {
      let item = bar.addItem(withTitle: title, action: nil, keyEquivalent: "")
      let group = NSMenu(title: title)
      item.submenu = group
      return group
    }
    let app = menu("Polka Study")
    app.addItem(
      withTitle: "Завершить Polka Study", action: #selector(NSApplication.terminate(_:)),
      keyEquivalent: "q")
    let file = menu("Файл")
    for (title, key, command) in [
      ("Новая вкладка…", "t", "new"),
      ("Закрыть вкладку или окно", "w", "close"),
      ("Вернуть закрытую вкладку", "T", "restore"),
    ] {
      let item = file.addItem(
        withTitle: title, action: #selector(performTabCommand(_:)), keyEquivalent: key)
      item.keyEquivalentModifierMask = command == "restore" ? [.command, .shift] : .command
      item.target = self
      item.representedObject = command
    }
    let edit = menu("Правка")
    for (title, key, action) in [
      ("Отменить", "z", "undo:"), ("Повторить", "Z", "redo:"),
      ("Вырезать", "x", "cut:"), ("Скопировать", "c", "copy:"),
      ("Вставить", "v", "paste:"), ("Выбрать всё", "a", "selectAll:"),
    ] {
      edit.addItem(withTitle: title, action: Selector(action), keyEquivalent: key)
    }
    return bar
  }

  @objc private func performTabCommand(_ sender: NSMenuItem) {
    guard let command = sender.representedObject as? String, let web else { return }
    if let event = NSApp.currentEvent, event.type == .keyDown, event.isARepeat { return }
    if hidden || (!checking && !window.isVisible) {
      if command == "close" { return }
      show()
      if command == "restore" { return }
    }
    web.callAsyncJavaScript(
      "return await window.polkaMacStudy(command)",
      arguments: ["command": command], in: nil, in: .page
    ) { [weak self] result in
      guard let self else { return }
      switch result {
      case .success(let value):
        if value as? Bool == true {
          self.hidden = true
          if !self.checking { self.window.performClose(nil) }
        }
      case .failure(let error):
        if self.checking { fail(error.localizedDescription) } else { NSSound.beep() }
      }
    }
  }

  func webView(
    _ view: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
  ) {
    let url = action.request.url
    let local =
      url?.isFileURL == true && url?.path == page?.path && action.targetFrame?.isMainFrame == true
    decisionHandler(local ? .allow : .cancel)
  }

  func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
    guard checking else { return }
    Task {
      do {
        try await checkCommands(in: view) { self.hidden }
        exit(EXIT_SUCCESS)
      } catch {
        fail(String(describing: error))
      }
    }
  }
}

func fail(_ reason: String) -> Never {
  FileHandle.standardError.write(Data((reason + "\n").utf8))
  exit(EXIT_FAILURE)
}
