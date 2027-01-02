import AppKit
import WebKit

// Send events only to this process's menu. No accessibility access or global input.
@MainActor
func checkCommands(in web: WKWebView, hidden: () -> Bool) async throws {
  func expectHidden(_ value: Bool) async throws {
    for _ in 0..<90 {
      if hidden() == value { return }
      try await Task.sleep(for: .milliseconds(20))
    }
    fail("Window visibility did not follow the last tab")
  }
  func press(_ character: String) {
    let shifted = character == "T"
    guard
      let event = NSEvent.keyEvent(
        with: .keyDown, location: .zero,
        modifierFlags: shifted ? [.command, .shift] : .command,
        timestamp: ProcessInfo.processInfo.systemUptime,
        windowNumber: web.window?.windowNumber ?? 0, context: nil,
        characters: character, charactersIgnoringModifiers: character,
        isARepeat: false, keyCode: character == "w" ? 13 : 17),
      NSApp.mainMenu?.performKeyEquivalent(with: event) == true
    else { fail("Menu did not handle Command-" + character) }
  }
  func expect(_ predicate: String, line: Int = #line) async throws {
    for _ in 0..<90 {
      if try await web.evaluateJavaScript("Boolean(" + predicate + ")") as? Bool == true { return }
      try await Task.sleep(for: .milliseconds(20))
    }
    fail("Study check failed at line \(line): " + predicate)
  }
  func run(_ script: String) async throws {
    _ = try await web.evaluateJavaScript(script + "; void 0")
  }
  let chooser = "document.querySelector('.placepicker input')"
  let camera = "document.querySelector('.placecanvas .zoomlabel')"
  try await expect("document.querySelector('.lab-tabs [aria-keyshortcuts=\"Meta+T\"]')")
  try await run(
    """
    window.typeIn = (input, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
      input.dispatchEvent(new Event('input',{bubbles:true}))
    }
    typeIn(document.querySelector('.placebar input'),'елей')
    """)
  try await expect("document.querySelectorAll('.placegrid button').length === 1")
  try await run(
    "document.querySelector('.placegrid button').click(); document.querySelector('.placebar input').focus()"
  )
  try await run(
    "document.activeElement.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))")
  press("t")
  try await run(
    "document.activeElement.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))")
  try await expect("!\(chooser)")
  press("t")
  try await expect("\(chooser) && document.activeElement === \(chooser)")
  press("w")
  try await expect(
    "!\(chooser) && !document.querySelector('.placetabs') && document.activeElement.matches('.placebar input')"
  )
  press("t")
  try await expect(chooser)
  try await run("typeIn(\(chooser),'освещения')")
  try await expect("document.querySelectorAll('.placechoice').length === 1")
  try await run("\(chooser).dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))")
  try await expect(camera)
  try await run("document.querySelector('.placecanvas .zoomset button:last-child').click()")
  try await expect("\(camera).innerText === '125%'")
  press("w")
  try await expect(
    "document.querySelector('.placegrid [aria-pressed=true]') && document.querySelector('.placebar input').value === 'елей'"
  )
  press("T")
  try await expect(
    "\(camera)?.innerText === '125%' && document.querySelectorAll('.placetab').length === 2")
  try await run("document.querySelector('.placetab [role=tab]').click()")
  try await expect("document.querySelector('.placegrid')")
  press("w")
  try await expect("\(camera) && !document.querySelector('.placetabs')")
  press("T")
  try await expect(
    "document.querySelector('.placegrid [aria-pressed=true]') && document.querySelector('.placebar input').value === 'елей'"
  )
  press("w")
  try await expect("\(camera) && !document.querySelector('.placetabs')")
  press("w")
  try await expectHidden(true)
  press("T")
  try await expectHidden(false)
  try await expect("\(camera)?.innerText === '125%' && !document.querySelector('.placetabs')")
  press("t")
  try await expect("document.querySelector('.placepicker .placeundo')")
  press("T")
  try await expect("!\(chooser) && document.querySelector('.placegrid [aria-pressed=true]')")
  try await run("document.querySelector('.planbutton').click()")
  try await expect("document.querySelector('.plandialog[open]')")
  press("w")
  try await expect(
    "!document.querySelector('dialog[open]') && document.querySelectorAll('.placetab').length === 2"
  )
  try await run("document.querySelector('.labtabs button').click()")
  try await expect("document.querySelector('.lab-search')")
  press("t")
  try await expect(chooser)
  print(
    "PASS AppKit + WKWebView. Command-T, Command-W, Shift-Command-T, IME guard, modal focus, folder selection, query, board zoom, last window state and cross-scene opening."
  )
}
