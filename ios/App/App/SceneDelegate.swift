import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var handledAddSpend = false

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        // UIKit normally supplies the window and root from Main.storyboard.
        if window == nil {
            let newWindow = UIWindow(windowScene: windowScene)
            newWindow.rootViewController = AmpleBridgeViewController()
            window = newWindow
            newWindow.makeKeyAndVisible()
        }

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
        if let item = connectionOptions.shortcutItem {
            _ = handleShortcut(item)
        }
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem,
                     completionHandler: @escaping (Bool) -> Void) {
        completionHandler(handleShortcut(shortcutItem))
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        handledAddSpend = false
    }

    private func handleShortcut(_ item: UIApplicationShortcutItem) -> Bool {
        guard let bundleID = Bundle.main.bundleIdentifier,
              item.type == bundleID + ".add-spend",
              let controller = window?.rootViewController as? AmpleBridgeViewController else { return false }
        // A connection option and a callback during the same activation
        // represent one request, even if the user already dismissed the form.
        if handledAddSpend { return true }
        controller.loadViewIfNeeded()
        guard let app = controller.bridge?.plugin(withName: "App") else { return false }
        handledAddSpend = true
        // Retain the event for a cold WebView without setting a launch URL
        // that could replay after Cancel. No public URL scheme is registered.
        app.notifyListeners("appUrlOpen", data: ["url": "nest://add"], retainUntilConsumed: true)
        return true
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
