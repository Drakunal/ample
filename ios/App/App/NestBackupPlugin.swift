import AmpleStorage
import Capacitor
import Foundation

@objc(NestBackupPlugin)
final class NestBackupPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "NestBackupPlugin"
    let jsName = "NestBackup"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "loadState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveState", returnType: CAPPluginReturnPromise)
    ]

    // Keep file operations in submission order and off the UI thread.
    private let io = DispatchQueue(label: "org.ample.recovery")

    private func store() throws -> AmpleStore {
        let support = try FileManager.default.url(
            for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true
        )
        return AmpleStore(directory: support.appendingPathComponent("Ample", isDirectory: true))
    }

    @objc func loadState(_ call: CAPPluginCall) {
        io.async {
            do {
                if let json = try self.store().loadState() {
                    call.resolve(["json": json])
                } else {
                    // An explicit empty object is the only "no copy yet" response.
                    call.resolve([:])
                }
            } catch {
                call.reject("Could not read the phone copy.")
            }
        }
    }

    @objc func saveState(_ call: CAPPluginCall) {
        guard let json = call.getString("json") else {
            call.reject("Missing phone copy.")
            return
        }
        let force = call.getBool("force") ?? false
        io.async {
            do {
                let written = try self.store().saveState(json: json, force: force)
                call.resolve(["written": written])
            } catch {
                call.reject("Could not save the phone copy.")
            }
        }
    }
}
