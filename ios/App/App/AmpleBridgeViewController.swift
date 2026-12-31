import Capacitor
import WebKit

final class AmpleBridgeViewController: CAPBridgeViewController {
    override func instanceDescriptor() -> InstanceDescriptor {
        let descriptor = super.instanceDescriptor()
        // Capacitor's debug log can include the first part of a returned ledger.
        descriptor.loggingBehavior = .none
        return descriptor
    }

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        // Set this independently of plugin discovery. A failed registration must
        // never turn a previously protected installation into a local-only one.
        webView?.configuration.userContentController.addUserScript(WKUserScript(
            source: "window.ampleRequiresPhoneCopy = true;",
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))
        bridge?.registerPluginInstance(NestBackupPlugin())
        bridge?.registerPluginInstance(AmpleFilesPlugin())
    }
}
