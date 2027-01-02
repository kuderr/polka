#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>
#import <objc/runtime.h>

// A regular NSWindow cannot follow the user into another app's full-screen
// space. Keep Tauri's window as the lifecycle owner and display its WebView
// in a native nonactivating NSPanel while the reference is visible.
@interface PolkaReferencePanel : NSPanel
@property(nonatomic, weak) NSWindow *owner;
@end

@implementation PolkaReferencePanel
- (BOOL)canBecomeKeyWindow { return YES; }
- (BOOL)canBecomeMainWindow { return NO; }
- (void)performClose:(id)sender {
    // Let Tauri's CloseRequested handler hide the pin while preserving it.
    [self.owner performClose:sender];
}
- (void)ownerClosing:(NSNotification *)note {
    [self orderOut:nil];
}
@end

static const char kPanelKey;
static PolkaReferencePanel *referencePanel(NSWindow *owner) {
    return objc_getAssociatedObject(owner, &kPanelKey);
}

static WKWebView *referenceWebView(NSView *view) {
    if ([view isKindOfClass:WKWebView.class]) return (WKWebView *)view;
    for (NSView *child in view.subviews) {
        WKWebView *webView = referenceWebView(child);
        if (webView) return webView;
    }
    return nil;
}

// When AppKit restores the title bar on fullscreen exit, the main window
// can become its own first responder. Restore keyboard input to the WebView
// only if no other control or app has taken focus.
void polka_watch_main_fullscreen(void *handle) {
    NSWindow *main = (__bridge NSWindow *)handle;
    [[NSNotificationCenter defaultCenter] addObserverForName:NSWindowDidExitFullScreenNotification
        object:main queue:nil usingBlock:^(NSNotification *note) {
            NSWindow *window = note.object;
            dispatch_async(dispatch_get_main_queue(), ^{
                if (!NSApp.active || !window.isKeyWindow || window.firstResponder != window ||
                    (window.styleMask & NSWindowStyleMaskFullScreen)) return;
                WKWebView *view = referenceWebView(window.contentView);
                if (view) [window makeFirstResponder:view];
            });
        }];
}

// Tauri's window and the native panel can have different title bar heights.
// Preserve the content area and top-left corner when moving between them.
static void copyContentFrame(NSWindow *from, NSWindow *to) {
    NSRect content = from.contentView.bounds;
    // setFrame:display: can bypass the interactive resize limits.
    content.size.width = MAX(content.size.width, to.contentMinSize.width);
    content.size.height = MAX(content.size.height, to.contentMinSize.height);
    NSRect frame = [to frameRectForContentRect:content];
    frame.origin = NSMakePoint(NSMinX(from.frame), NSMaxY(from.frame) - NSHeight(frame));
    [to setFrame:frame display:NO];
}

bool polka_reference_show(void *handle, bool picker) {
    NSWindow *owner = (__bridge NSWindow *)handle;
    PolkaReferencePanel *panel = referencePanel(owner);
    if (!panel) {
        NSWindowStyleMask style = NSWindowStyleMaskTitled | NSWindowStyleMaskClosable |
            NSWindowStyleMaskResizable | NSWindowStyleMaskNonactivatingPanel;
        panel = [[PolkaReferencePanel alloc] initWithContentRect:[owner contentRectForFrameRect:owner.frame]
            styleMask:style backing:NSBackingStoreBuffered defer:NO];
        if (!panel) return false;
        panel.owner = owner;
        panel.releasedWhenClosed = NO;
        panel.floatingPanel = YES;
        panel.hidesOnDeactivate = NO;
        panel.level = NSFloatingWindowLevel;
        panel.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces |
            NSWindowCollectionBehaviorFullScreenAuxiliary;
        panel.contentMinSize = owner.contentMinSize;
        [panel standardWindowButton:NSWindowZoomButton].enabled = NO;
        objc_setAssociatedObject(owner, &kPanelKey, panel, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        [[NSNotificationCenter defaultCenter] addObserver:panel selector:@selector(ownerClosing:)
            name:NSWindowWillCloseNotification object:owner];
    }
    // Keep the original contentView alive. Tao needs it for the window
    // handle even while the embedded WKWebView has a different parent.
    WKWebView *webView = referenceWebView(panel.contentView) ?: referenceWebView(owner.contentView);
    if (!webView) return false;
    if (webView.window != panel) {
        copyContentFrame(owner, panel);
        [panel.contentView addSubview:webView];
        webView.frame = panel.contentView.bounds;
    }
    panel.title = owner.title;
    if (!panel.visible) [panel orderFrontRegardless];
    if (picker) {
        [panel makeKeyAndOrderFront:nil];
        [panel makeFirstResponder:webView];
    }
    return true;
}

void polka_reference_hide(void *handle) {
    NSWindow *owner = (__bridge NSWindow *)handle;
    NSPanel *panel = referencePanel(owner);
    if (!panel) return;
    [panel orderOut:nil];
    WKWebView *webView = referenceWebView(panel.contentView);
    if (webView) {
        copyContentFrame(panel, owner);
        [owner.contentView addSubview:webView];
        webView.frame = owner.contentView.bounds;
    }
}

void polka_reference_opacity(void *handle, double opacity) {
    referencePanel((__bridge NSWindow *)handle).alphaValue = opacity;
}
