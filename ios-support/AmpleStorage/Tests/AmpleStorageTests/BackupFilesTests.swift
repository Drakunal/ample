import Darwin
import Foundation
import Testing
import AmpleStorage

private func inTemporaryFolder(_ test: (URL, BackupFiles) throws -> Void) throws {
    let manager = FileManager.default
    let folder = manager.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try manager.createDirectory(at: folder, withIntermediateDirectories: false)
    defer { try? manager.removeItem(at: folder) }
    try test(folder, BackupFiles(temporaryDirectory: folder, bundleIdentifier: "Ample"))
}

@Test func stagingUsesUniqueDirectoriesAndPreservesEveryByte() throws {
    try inTemporaryFolder { _, files in
        let json = "  {\"note\":\"Café ₹480 🌙\"}\n"
        let now = Date()
        let first = try files.stage(json, now: now)
        let second = try files.stage(json, now: now)
        #expect(first.url != second.url)
        #expect(first.url.lastPathComponent == second.url.lastPathComponent)
        #expect(first.url.lastPathComponent.range(of: #"^Ample-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$"#,
                                                 options: .regularExpression) != nil)
        #expect(try Data(contentsOf: first.url) == Data(json.utf8))
        first.remove()
        #expect(!FileManager.default.fileExists(atPath: first.url.deletingLastPathComponent().path))
        let copy = try files.readCopy(second.url)
        #expect(copy.utf8.elementsEqual(json.utf8))
        second.remove()
    }
}

@Test func interruptedExportCleanupLeavesRecoveryAndUnrelatedFilesAlone() throws {
    try inTemporaryFolder { folder, files in
        let external = folder.appendingPathComponent("backup.json")
        try Data("keep".utf8).write(to: external)
        let store = AmpleStore(directory: folder.appendingPathComponent("Ample"))
        let json = #"{"version":2,"entries":[],"goals":[],"items":[]}"#
        #expect(try store.saveState(json: json, force: false))
        let export = try files.stage(json)
        files.removeAbandonedCopies()
        #expect(!FileManager.default.fileExists(atPath: export.url.path))
        #expect(try store.loadState() == json)
        #expect(try Data(contentsOf: external) == Data("keep".utf8))
    }
}

@Test func launchOnlyCleansRegularPickerCopiesInThisAppsInbox() throws {
    try inTemporaryFolder { folder, files in
        let manager = FileManager.default
        let inbox = folder.appendingPathComponent("Ample-Inbox")
        let nested = inbox.appendingPathComponent("folder/file.json")
        let other = folder.appendingPathComponent("Other-Inbox/personal.json")
        let stale = inbox.appendingPathComponent("abandoned.json")
        let link = inbox.appendingPathComponent("link.json")
        for url in [nested, other, stale] {
            try manager.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data("{}".utf8).write(to: url)
        }
        try manager.createSymbolicLink(at: link, withDestinationURL: other)
        files.removeAbandonedCopies()
        #expect(!manager.fileExists(atPath: stale.path))
        for url in [nested, other, link] {
            #expect(try Data(contentsOf: url) == Data("{}".utf8))
        }
        #expect(try files.readCopy(other) == "{}")
        #expect(manager.fileExists(atPath: other.path))
    }
}

@Test func failedExportAndUnreadableImportAreRetryable() throws {
    try inTemporaryFolder { folder, files in
        let manager = FileManager.default
        let blocked = folder.appendingPathComponent("AmpleExports")
        try Data("keep".utf8).write(to: blocked)
        #expect(throws: (any Error).self) { _ = try files.stage("{}") }
        #expect(try Data(contentsOf: blocked) == Data("keep".utf8))
        try manager.removeItem(at: blocked)
        let retry = try files.stage("{}")
        retry.remove()

        let inbox = folder.appendingPathComponent("Ample-Inbox")
        try manager.createDirectory(at: inbox, withIntermediateDirectories: false)
        let file = inbox.appendingPathComponent("unreadable.json")
        try Data("{}".utf8).write(to: file)
        try manager.setAttributes([.posixPermissions: 0o000], ofItemAtPath: file.path)
        if !manager.isReadableFile(atPath: file.path) {
            #expect(throws: (any Error).self) { _ = try files.readCopy(file) }
            #expect(!manager.fileExists(atPath: file.path))
        }
        try Data("{}".utf8).write(to: file, options: .atomic)
        #expect(try files.readCopy(file) == "{}")
    }
}

@Test func transferLimitCountsUTF8BytesAndAcceptsExactlyEightMiB() throws {
    try inTemporaryFolder { folder, files in
        let exact = String(repeating: "🌙", count: 2 * 1024 * 1024)
        let export = try files.stage(exact)
        #expect(try files.readCopy(export.url).utf8.count == 8 * 1024 * 1024)
        #expect(throws: BackupFiles.Failure.tooLarge) { _ = try files.stage(exact + "x") }
        let excess = folder.appendingPathComponent("large.json")
        try Data((exact + "x").utf8).write(to: excess)
        #expect(throws: BackupFiles.Failure.tooLarge) { _ = try files.readCopy(excess) }
    }
}

@Test func importDisallowsEmptyInvalidOrNonRegularFiles() throws {
    try inTemporaryFolder { folder, files in
        let file = folder.appendingPathComponent("input.json")
        try Data().write(to: file)
        #expect(throws: BackupFiles.Failure.invalidFile) { _ = try files.readCopy(file) }
        try Data([0xFF, 0x80]).write(to: file)
        #expect(throws: BackupFiles.Failure.invalidFile) { _ = try files.readCopy(file) }
        try Data("{}".utf8).write(to: file)
        let link = folder.appendingPathComponent("link.json")
        try FileManager.default.createSymbolicLink(at: link, withDestinationURL: file)
        #expect(throws: BackupFiles.Failure.invalidFile) { _ = try files.readCopy(link) }
        #expect(throws: BackupFiles.Failure.invalidFile) { _ = try files.readCopy(folder) }
        let pipe = folder.appendingPathComponent("pipe.json")
        try #require(mkfifo(pipe.path, 0o600) == 0)
        #expect(throws: BackupFiles.Failure.invalidFile) { _ = try files.readCopy(pipe) }
        let remote = try #require(URL(string: "https://example.invalid/example.json"))
        #expect(throws: BackupFiles.Failure.invalidFile) { _ = try files.readCopy(remote) }
        var url = try #require(URLComponents(url: file, resolvingAgainstBaseURL: false))
        url.host = "example.invalid"
        #expect(throws: BackupFiles.Failure.invalidFile) { _ = try files.readCopy(try #require(url.url)) }
    }
}

@Test func importRemovesOnlyTheTemporaryPickerCopyEvenOnFailure() throws {
    try inTemporaryFolder { folder, files in
        let inbox = folder.appendingPathComponent("Ample-Inbox")
        try FileManager.default.createDirectory(at: inbox, withIntermediateDirectories: false)
        let outside = folder.appendingPathComponent("external.json")
        try Data("{}".utf8).write(to: outside)
        let copy = inbox.appendingPathComponent("import.json")
        try FileManager.default.copyItem(at: outside, to: copy)
        #expect(try files.readCopy(copy) == "{}")
        #expect(!FileManager.default.fileExists(atPath: copy.path))
        try Data([0xFF]).write(to: copy)
        #expect(throws: BackupFiles.Failure.invalidFile) { _ = try files.readCopy(copy) }
        #expect(!FileManager.default.fileExists(atPath: copy.path))
        #expect(try files.readCopy(outside) == "{}")
        #expect(try Data(contentsOf: outside) == Data("{}".utf8))
    }
}
