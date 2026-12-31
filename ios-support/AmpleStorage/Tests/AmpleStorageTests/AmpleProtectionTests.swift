#if os(iOS)
import XCTest
import AmpleStorage

final class AmpleProtectionTests: XCTestCase {
    private func checkReplacement(_ verify: (URL) throws -> Void) throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let store = AmpleStore(directory: folder)
        for stamp in 1...2 {
            let json = #"{"version":2,"savedAt":\#(stamp),"items":[],"entries":[],"goals":[]}"#
            XCTAssertTrue(try store.saveState(json: json, force: false))
            try verify(folder)
            XCTAssertEqual(try AmpleStore(directory: folder).loadState(), json)
        }
    }

    func testBackupExclusionSurvivesAtomicReplacement() throws {
        try checkReplacement { folder in
            let policy = try folder.resourceValues(forKeys: [.isExcludedFromBackupKey])
            XCTAssertEqual(policy.isExcludedFromBackup, true)
        }
    }

    func testCompleteFileProtectionForRecoveryAndStagedExports() throws {
        #if targetEnvironment(simulator)
        // Probe Foundation independently of Ample. Some runtimes expose no
        // protection class even for a directly protected control file.
        let control = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: control) }
        try Data("control".utf8).write(to: control, options: .completeFileProtection)
        let attributes = try FileManager.default.attributesOfItem(atPath: control.path)
        try XCTSkipIf(attributes[.protectionKey] == nil,
                      "Simulator returned no protection class for an independent control file. Run on iPhone.")
        #endif

        func checkProtection(_ file: URL) throws {
            for url in [file.deletingLastPathComponent(), file] {
                let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
                XCTAssertEqual(attributes[.protectionKey] as? FileProtectionType, .complete)
            }
        }
        try checkReplacement { try checkProtection($0.appendingPathComponent("nest-state.json")) }
        let export = try BackupFiles().stage("{}")
        defer { export.remove() }
        try checkProtection(export.url)
    }
}
#endif
