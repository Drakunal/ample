import AmpleStorage
import Capacitor
import UIKit
import UniformTypeIdentifiers

// A second bridge in the same process must not sweep an export still in use.
private let fileIO: DispatchQueue = {
    let queue = DispatchQueue(label: "org.ample.files", qos: .userInitiated)
    queue.async { BackupFiles().removeAbandonedCopies() }
    return queue
}()

@objc(AmpleFilesPlugin)
final class AmpleFilesPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "AmpleFilesPlugin"
    let jsName = "AmpleFiles"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "exportFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "importFile", returnType: CAPPluginReturnPromise)
    ]

    @MainActor private var active: PickerRequest?

    override func load() {
        _ = fileIO // Queue cleanup on launch, even if Files is never opened.
    }

    @objc func exportFile(_ call: CAPPluginCall) {
        guard let json = call.getString("json") else {
            call.reject("Missing backup.", "INVALID_FILE")
            return
        }
        DispatchQueue.main.async { self.start(call, exporting: json) }
    }

    @objc func importFile(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.start(call, exporting: nil) }
    }

    @MainActor private func start(_ call: CAPPluginCall, exporting json: String?) {
        guard active == nil else {
            call.reject("Finish the open Files request first.", "BUSY")
            return
        }
        let request = PickerRequest(call: call, plugin: self)
        active = request
        request.start(exporting: json)
    }

    // UIKit's delegates are weak. Retain one request through staging, presentation
    // and reading, then discard its picker identity before any asynchronous work.
    @MainActor private final class PickerRequest: NSObject, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
        private weak var plugin: AmpleFilesPlugin?
        private let call: CAPPluginCall
        private var picker: UIDocumentPickerViewController?
        private weak var presentation: UIPresentationController?
        private var didPresent = false
        private var staged: BackupFiles.Export?

        init(call: CAPPluginCall, plugin: AmpleFilesPlugin) {
            self.call = call
            self.plugin = plugin
        }

        deinit {
            if let staged { fileIO.async { staged.remove() } }
        }

        private var presenter: CAPBridgeViewController? {
            guard let plugin, let bridge = plugin.bridge,
                  let host = bridge.viewController as? CAPBridgeViewController,
                  host.bridge === bridge, bridge.plugin(withName: plugin.jsName) === plugin else { return nil }
            return host
        }

        func start(exporting json: String?) {
            guard let json else {
                present(UIDocumentPickerViewController(forOpeningContentTypes: [.json], asCopy: true))
                return
            }
            fileIO.async {
                let result = Result { try BackupFiles().stage(json) }
                DispatchQueue.main.async {
                    switch result {
                    case .success(let file):
                        self.staged = file
                        self.present(UIDocumentPickerViewController(forExporting: [file.url], asCopy: true))
                    case .failure(let error):
                        self.finish(.failure(error))
                    }
                }
            }
        }

        private func present(_ controller: UIDocumentPickerViewController) {
            guard let host = presenter,
                  host.viewIfLoaded?.window?.windowScene?.activationState == .foregroundActive,
                  !host.isBeingDismissed, host.presentedViewController == nil else {
                finish(.failure(CocoaError(.userCancelled)))
                return
            }
            picker = controller
            controller.delegate = self
            controller.allowsMultipleSelection = false
            // UIKit can present Files through a wrapper. The picker's own
            // presentingViewController may remain nil even while Files is visible.
            host.present(controller, animated: true) { [weak self, weak host, weak controller] in
                guard let self, let controller, self.picker === controller else { return }
                self.didPresent = true
                self.presentation = host?.presentedViewController?.presentationController ?? controller.presentationController
                self.presentation?.delegate = self
            }
            controller.presentationController?.delegate = self
            // A refused presentation may never call its completion. Bound only the
            // initial presentation attempt. There is no deadline on user selection.
            DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self, weak host, weak controller] in
                guard let self, let controller, self.picker === controller, !self.didPresent,
                      host?.presentedViewController == nil, controller.viewIfLoaded?.window == nil else { return }
                self.finish(.failure(CocoaError(.userCancelled)))
            }
        }

        func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
            guard picker != nil, presentationController === presentation || presentationController.presentedViewController === picker else { return }
            finish(.success(["cancelled": true]))
        }

        func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
            guard controller === picker else { return }
            finish(.success(["cancelled": true]))
        }

        func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
            guard controller === picker else { return }
            picker = nil
            guard urls.count == 1, let url = urls.first else {
                finish(.failure(BackupFiles.Failure.invalidFile))
                return
            }
            if staged != nil {
                // The destination belongs to the user. Never open it or return its path.
                finish(.success(["cancelled": false]))
                return
            }
            fileIO.async {
                let result = Result { try BackupFiles().readCopy(url) }
                DispatchQueue.main.async {
                    self.finish(result.map { ["cancelled": false, "json": $0] })
                }
            }
        }

        private func finish(_ result: Result<PluginCallResultData, Error>) {
            if let staged {
                self.staged = nil
                fileIO.async { staged.remove() }
            }
            guard let plugin, plugin.active === self else { return }
            plugin.active = nil
            picker = nil
            guard presenter != nil else { return } // A replacement bridge has its own callbacks.
            switch result {
            case .success(let data): call.resolve(data)
            case .failure(BackupFiles.Failure.tooLarge):
                call.reject("The backup exceeds 8 MiB.", "TOO_LARGE")
            case .failure(BackupFiles.Failure.invalidFile):
                call.reject("Choose a valid backup file.", "INVALID_FILE")
            case .failure:
                // Provider errors can contain sensitive paths. Keep them off the bridge.
                call.reject("Could not complete the Files request.", "IO")
            }
        }
    }
}
