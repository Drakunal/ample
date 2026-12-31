import Foundation

/// A private recovery copy for the app's single ledger.
/// Use a dedicated subdirectory of Application Support. Its contents are excluded from backup.
public final class AmpleStore: Sendable {
    // Serialize the entire read/compare/replace across plugin instances in this process.
    private static let lock = NSLock()
    private let directory: URL
    private let file: URL

    public init(directory: URL) {
        self.directory = directory
        self.file = directory.appendingPathComponent("nest-state.json", isDirectory: false)
    }

    /// Only absence of the file returns nil. Corrupt or inaccessible data throws.
    public func loadState() throws -> String? {
        try Self.lock.withLock {
            try read()?.json
        }
    }

    public enum ExpectedCopy: Sendable {
        case any, missing, snapshot(String)
    }

    /// A false result means the existing copy was protected. The caller can report
    /// this without repeating an already committed expense.
    public func saveState(json: String, force: Bool, expecting: ExpectedCopy = .any) throws -> Bool {
        let candidate = try Snapshot(json)
        return try Self.lock.withLock {
            let previous = try read()
            // A lost acknowledgement can replay an already committed replacement.
            // Identical UTF-8 needs no write. An explicit absence check stays strict.
            if let previous, previous.json.utf8.elementsEqual(json.utf8) {
                if case .missing = expecting { return false }
                return true
            }
            // Replace and Undo may clear rows. Even a forced write must still
            // refer to the exact private copy that the user reviewed.
            switch expecting {
            case .any: break
            case .missing: guard previous == nil else { return false }
            case .snapshot(let expected):
                guard previous?.json.utf8.elementsEqual(expected.utf8) == true else { return false }
            }
            if let previous {
                // A v1 migration preserves the original timestamp. A distinct
                // same-version payload with the same timestamp has no clear winner.
                guard candidate.version >= previous.version,
                      candidate.savedAt >= previous.savedAt,
                      candidate.savedAt > previous.savedAt || candidate.version > previous.version
                else { return false }

                // Undo of the first spend and Start over can intentionally clear a ledger.
                guard force || previous.populated.isSubset(of: candidate.populated) else { return false }
            }

            try prepareDirectory()
            var options: Data.WritingOptions = [.atomic]
            #if os(iOS)
            options.insert(.completeFileProtection)
            #endif
            try Data(json.utf8).write(to: file, options: options)
            return true
        }
    }

    private func read() throws -> Snapshot? {
        guard directory.isFileURL else { throw StoreError.invalidLocation }
        // fileExists(atPath:) can also return false for a permissions failure.
        // Reject symlinks and special files instead of following or replacing them.
        if try !exists(directory, type: .typeDirectory) { return nil }
        if try !exists(file, type: .typeRegular) { return nil }
        let data = try Data(contentsOf: file)
        guard let text = String(data: data, encoding: .utf8) else { throw StoreError.invalidState }
        return try Snapshot(text)
    }

    private func exists(_ url: URL, type: FileAttributeType) throws -> Bool {
        do {
            let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
            guard attributes[.type] as? FileAttributeType == type else { throw StoreError.invalidLocation }
            return true
        } catch let error as CocoaError where error.code == .fileReadNoSuchFile {
            return false
        }
    }

    private func prepareDirectory() throws {
        let manager = FileManager.default
        try manager.createDirectory(at: directory, withIntermediateDirectories: true)
        #if os(iOS)
        try manager.setAttributes([.protectionKey: FileProtectionType.complete], ofItemAtPath: directory.path)
        #endif
        // Atomic replacement changes the file. Keep the policy on its parent.
        var folder = directory
        var attributes = URLResourceValues()
        attributes.isExcludedFromBackup = true
        try folder.setResourceValues(attributes)
    }
}

private enum StoreError: Error {
    case invalidState, invalidLocation
}

// The shared JavaScript owns migration and normalization. Read only the fields
// needed to recognize a supported ledger and protect the previous copy.
private struct Snapshot {
    typealias Object = [String: Any]

    let json: String
    let version: Int
    let savedAt: Int
    let populated: Set<String>

    init(_ json: String) throws {
        guard Self.hasStrictDelimiters(json),
              let plan = try JSONSerialization.jsonObject(with: Data(json.utf8)) as? Object,
              let version = Self.integer(plan["version"]),
              let savedAt = Self.integer(plan["savedAt"] ?? 0),
              plan["items"] != nil, plan["entries"] != nil
        else { throw StoreError.invalidState }

        // Retaining a budget line must not mask accidental loss of the last expense.
        var populated = Set<String>()
        for key in ["items", "entries", "sources", "invest", "contribs", "loans"] {
            guard let value = plan[key] else { continue }
            guard let rows = value as? [Object] else { throw StoreError.invalidState }
            if !rows.isEmpty { populated.insert(key) }
        }
        if plan["sources"] == nil, let incomes = plan["incomes"] as? [Object],
           incomes.contains(where: { ($0["amount"] as? Double ?? 0) > 0 }) {
            populated.insert("sources")
        }

        let hasGoals: Bool
        switch version {
        case 1:
            guard plan["goal"] is Object, let fund = plan["fund"] as? Object,
                  let moves = fund["moves"] as? [Object] else { throw StoreError.invalidState }
            hasGoals = !moves.isEmpty || (fund["start"] as? Double ?? 0) > 0 || plan["goalSet"] as? Bool == true
        case 2:
            guard let goals = plan["goals"] as? [Object] else { throw StoreError.invalidState }
            hasGoals = !goals.isEmpty
        default:
            throw StoreError.invalidState
        }

        if hasGoals { populated.insert("goals") }
        self.json = json
        self.version = version
        self.savedAt = savedAt
        self.populated = populated
    }

    // JSON booleans bridge to NSNumber as well. Use JavaScript's safe integer range.
    private static func integer(_ value: Any?) -> Int? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
              let value = number as? Int, (0...9_007_199_254_740_991).contains(value) else { return nil }
        return value
    }

    // Foundation accepts BOMs and trailing commas that JSON.parse rejects.
    // Ignore commas inside quoted notes, including those after escaped quotes.
    private static func hasStrictDelimiters(_ json: String) -> Bool {
        if json.hasPrefix("\u{feff}") { return false }
        var quoted = false, escaped = false, comma = false
        for byte in json.utf8 {
            if byte == 0 { return false }
            if escaped { escaped = false; continue }
            if quoted && byte == UInt8(ascii: "\\") { escaped = true; continue }
            if byte == UInt8(ascii: "\"") { quoted.toggle() }
            if quoted || byte == 32 || byte == 9 || byte == 10 || byte == 13 { continue }
            if comma && (byte == UInt8(ascii: "]") || byte == UInt8(ascii: "}")) { return false }
            comma = byte == UInt8(ascii: ",")
        }
        return true
    }
}
