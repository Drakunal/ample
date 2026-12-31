import Darwin
import Foundation

/// Transient document-picker copies only. Ledger validation and migration stay in JavaScript.
public struct BackupFiles: Sendable {
    public enum Failure: Error { case invalidFile, tooLarge }
    public static let byteLimit = 8 * 1024 * 1024

    private let temporary: URL
    private let inbox: URL?
    private var exports: URL { temporary.appendingPathComponent("AmpleExports", isDirectory: true) }

    public init(temporaryDirectory: URL = FileManager.default.temporaryDirectory,
                bundleIdentifier: String? = Bundle.main.bundleIdentifier) {
        temporary = temporaryDirectory
        if let bundleIdentifier, !bundleIdentifier.isEmpty, !bundleIdentifier.contains("/") {
            inbox = temporaryDirectory.appendingPathComponent(bundleIdentifier + "-Inbox", isDirectory: true)
        } else {
            inbox = nil
        }
    }

    public struct Export: Sendable {
        public let url: URL

        public func remove() {
            try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
        }
    }

    /// Call once at process start, before opening any new pickers.
    public func removeAbandonedCopies() {
        let manager = FileManager.default
        try? manager.removeItem(at: exports)
        guard let inbox,
              (try? manager.attributesOfItem(atPath: inbox.path)[.type] as? FileAttributeType) == .typeDirectory,
              let copies = try? manager.contentsOfDirectory(at: inbox, includingPropertiesForKeys: nil)
        else { return }
        for copy in copies where (try? manager.attributesOfItem(atPath: copy.path)[.type] as? FileAttributeType) == .typeRegular {
            unlink(copy.path)
        }
    }

    public func stage(_ json: String, now: Date = Date()) throws -> Export {
        guard !json.isEmpty else { throw Failure.invalidFile }
        guard json.utf8.count <= Self.byteLimit else { throw Failure.tooLarge }

        let date = DateFormatter()
        date.locale = Locale(identifier: "en_US_POSIX")
        date.dateFormat = "yyyy-MM-dd-HHmm"
        let directory = exports.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let file = directory.appendingPathComponent("Ample-backup-\(date.string(from: now)).json")
        let export = Export(url: file)
        do {
            let manager = FileManager.default
            try manager.createDirectory(at: directory, withIntermediateDirectories: true)
            var options: Data.WritingOptions = [.atomic]
            #if os(iOS)
            try manager.setAttributes([.protectionKey: FileProtectionType.complete], ofItemAtPath: directory.path)
            options.insert(.completeFileProtection)
            #endif
            try Data(json.utf8).write(to: file, options: options)
            return export
        } catch {
            export.remove()
            throw error
        }
    }

    /// The picker uses asCopy, so no access to an external security-scoped document is needed.
    public func readCopy(_ url: URL) throws -> String {
        guard url.isFileURL, url.host?.isEmpty != false else { throw Failure.invalidFile }
        defer { discardInboxCopy(url) }

        // Inspect the open descriptor, not a path that could change between stat and read.
        // O_NONBLOCK prevents opening a pipe from hanging the serial queue.
        let fd = open(url.path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
        guard fd >= 0 else {
            if errno == ELOOP { throw Failure.invalidFile }
            throw CocoaError(.fileReadUnknown)
        }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        defer { try? handle.close() }
        var info = stat()
        guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG else { throw Failure.invalidFile }
        guard info.st_size <= Self.byteLimit else { throw Failure.tooLarge }

        // Bound the stream independently of the size hint. One extra byte distinguishes
        // an exact-limit document from a file that grew after fstat.
        var data = Data()
        while let chunk = try handle.read(upToCount: min(64 * 1024, Self.byteLimit + 1 - data.count)),
              !chunk.isEmpty {
            data.append(chunk)
            guard data.count <= Self.byteLimit else { throw Failure.tooLarge }
        }
        guard !data.isEmpty, let text = String(data: data, encoding: .utf8) else { throw Failure.invalidFile }
        return text
    }

    private func discardInboxCopy(_ url: URL) {
        // Only unlink the picker copy in our temporary Inbox. Never recursively delete
        // an imported path or remove the provider's original file.
        let parent = url.deletingLastPathComponent().resolvingSymlinksInPath()
        guard let inbox, parent.lastPathComponent == inbox.lastPathComponent,
              parent.deletingLastPathComponent().path == temporary.resolvingSymlinksInPath().path else { return }
        unlink(url.path)
    }
}
