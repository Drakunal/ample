import Foundation
import Testing
import AmpleStorage

private struct Fixture {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    var file: URL { directory.appendingPathComponent("nest-state.json") }
    var store: AmpleStore { AmpleStore(directory: directory) }

    func cleanUp() { try? FileManager.default.removeItem(at: directory) }
}

private func ledger(_ time: Int, amount: Int? = nil) -> String {
    let rows = amount.map { #"{"id":"dinner","itemId":"other","amount":\#($0),"date":"2026-12-21","at":1,"note":"Dinner"}"# } ?? ""
    return #"{"version":2,"savedAt":\#(time),"items":[],"entries":[\#(rows)],"goals":[]}"#
}

@Test func firstLaunchAndColdRestart() throws {
    let fixture = Fixture()
    defer { fixture.cleanUp() }
    let store = fixture.store
    #expect(try store.loadState() == nil)
    let json = ledger(1, amount: 480)
    #expect(try store.saveState(json: json, force: false))
    #expect(try fixture.store.loadState() == json)
}

@Test func restoreRequiresTheExactReviewedCopyEvenWhenForced() throws {
    let fixture = Fixture()
    defer { fixture.cleanUp() }
    let stored = ledger(1, amount: 480).replacingOccurrences(of: "Dinner", with: "Café")
    let equivalent = stored.decomposedStringWithCanonicalMapping
    #expect(stored == equivalent)
    #expect(!stored.utf8.elementsEqual(equivalent.utf8))
    let replacement = ledger(10)
    #expect(try !fixture.store.saveState(json: replacement, force: true, expecting: .snapshot(stored)))
    #expect(try fixture.store.loadState() == nil)
    #expect(try fixture.store.saveState(json: stored, force: true, expecting: .missing))
    #expect(try !fixture.store.saveState(json: replacement, force: true, expecting: .missing))
    #expect(try !fixture.store.saveState(json: replacement, force: true, expecting: .snapshot(equivalent)))
    #expect(try !fixture.store.saveState(json: replacement, force: false, expecting: .snapshot(stored)))
    #expect(try Data(contentsOf: fixture.file) == Data(stored.utf8))
    #expect(try fixture.store.saveState(json: replacement, force: true, expecting: .snapshot(stored)))
    #expect(try fixture.store.saveState(json: replacement, force: true, expecting: .snapshot(stored)))
    #expect(try !fixture.store.saveState(json: replacement + " ", force: true, expecting: .snapshot(stored)))
    #expect(try !fixture.store.saveState(json: replacement, force: true, expecting: .missing))
    #expect(try fixture.store.loadState() == replacement)
}

@Test func restoreAndUndoRejectInterveningWritesAcrossStoreInstances() throws {
    let fixture = Fixture()
    defer { fixture.cleanUp() }
    let original = ledger(10, amount: 480)
    #expect(try fixture.store.saveState(json: original, force: false))
    let later = ledger(11, amount: 900)
    #expect(try fixture.store.saveState(json: later, force: false))
    #expect(try !fixture.store.saveState(json: ledger(12), force: true, expecting: .snapshot(original)))
    #expect(try !fixture.store.saveState(json: ledger(5), force: true, expecting: .snapshot(later)))
    #expect(try fixture.store.loadState() == later)
    #expect(try fixture.store.saveState(json: ledger(12), force: true, expecting: .snapshot(later)))
    #expect(try fixture.store.saveState(json: ledger(13, amount: 200), force: false))
    #expect(try !fixture.store.saveState(json: ledger(14, amount: 900), force: true, expecting: .snapshot(ledger(12))))
    #expect(try fixture.store.loadState() == ledger(13, amount: 200))
}

@Test func updatePreservesUTF8FormattingAndUnknownFields() throws {
    let fixture = Fixture()
    defer { fixture.cleanUp() }
    let store = fixture.store
    #expect(try store.saveState(json: ledger(1), force: false))
    let json = """
      {
        "version": 2,
        "savedAt": 1797834674742,
        "created": "2026-12",
        "items": [{"id":"travel","name":"Travel","hist":[{"from":"2026-12","amount":1000}]}],
        "entries": [{"id":"one","itemId":"travel","date":"2026-12-08","note":"₹480 · 夜 🌙","amount":480.00}],
        "goals": [{"id":"trip","by":"2029-01","name":"Cafe\u{301}"}],
        "loans": [{"id":"loan","amount":11.50,"date":"2026-12-07"}],
        "extra": {"unknown":true,"punctuation":"literal \\", ] and , }"}
      }

    """
    #expect(try store.saveState(json: json, force: false))
    #expect(try Data(contentsOf: fixture.file) == Data(json.utf8))
    let reloaded = try #require(try fixture.store.loadState())
    #expect(reloaded.utf8.elementsEqual(json.utf8))
    #expect(try FileManager.default.contentsOfDirectory(atPath: fixture.directory.path) == ["nest-state.json"])
}

@Test func repeatedSavesAreIdempotentAndTimestampConflictsPreserveBytes() throws {
    let fixture = Fixture()
    defer { fixture.cleanUp() }
    let store = fixture.store
    let original = ledger(500, amount: 99)
    #expect(try store.saveState(json: original, force: false))
    #expect(try store.saveState(json: original, force: false))
    for force in [false, true] {
        for stale in [ledger(499, amount: 50), ledger(500, amount: 50), original + "\n"] {
            let accepted = try store.saveState(json: stale, force: force)
            #expect(!accepted)
        }
    }
    #expect(try fixture.store.loadState() == original)
}

@Test func undoMayRemoveLastSpendWithoutRemovingBudget() throws {
    let fixture = Fixture()
    defer { fixture.cleanUp() }
    let withBudget = { (json: String) in
        json.replacingOccurrences(of: #""items":[]"#, with: #""items":[{"id":"food","planned":300}]"#)
    }
    let original = withBudget(ledger(1, amount: 480))
    let undone = withBudget(ledger(2))
    let store = fixture.store
    #expect(try store.saveState(json: original, force: true))
    #expect(try store.saveState(json: undone, force: false) == false)
    #expect(try fixture.store.loadState() == original)
    #expect(try store.saveState(json: undone, force: true))
    #expect(try fixture.store.loadState() == undone)
}

@Test func startOverRequiresForceAndANewerTimestamp() throws {
    let fixture = Fixture()
    defer { fixture.cleanUp() }
    let store = fixture.store
    let old = #"{"version":2,"items":[],"entries":[],"goals":[{"id":"home"}],"loans":[{"id":"owed"}],"savedAt":50}"#
    #expect(try store.saveState(json: old, force: false))
    #expect(try store.saveState(json: ledger(51), force: false) == false)
    #expect(try store.saveState(json: ledger(49), force: true) == false)
    #expect(try store.saveState(json: ledger(50), force: true) == false)
    #expect(try fixture.store.loadState() == old)
    #expect(try store.saveState(json: ledger(51), force: true))
    #expect(try fixture.store.loadState() == ledger(51))
}

@Test func v1MigrationPreservesTheTimestampAndCannotBeReversed() throws {
    let fixture = Fixture()
    defer { fixture.cleanUp() }
    let store = fixture.store
    let old = #"{"version":1,"items":[],"entries":[],"fund":{"start":300,"moves":[]},"goal":{"price":2000000}}"#
    let migrated = #"{"version":2,"items":[],"entries":[],"goals":[{"kind":"house","start":300}],"savedAt":0}"#
    #expect(try store.saveState(json: old, force: false))
    #expect(try fixture.store.loadState() == old)
    #expect(try store.saveState(json: ledger(0), force: false) == false)
    #expect(try store.saveState(json: migrated, force: false))
    #expect(try store.saveState(json: old, force: true) == false)
    #expect(try fixture.store.loadState() == migrated)
}

@Test func invalidIncomingDocumentsLeaveTheGoodCopyIntact() throws {
    let fixture = Fixture()
    defer { fixture.cleanUp() }
    let store = fixture.store
    let good = ledger(5, amount: 12)
    #expect(try store.saveState(json: good, force: false))
    let invalid = [
        "", "{", "null", "[]", "{}", "\u{feff}" + good,
        #"{"version":2,"items":[],"entries":[]}"#,
        #"{"version":2,"items":[],"entries":[],"goals":[], }"#,
        #"{"version":2,"items":[],"entries":[],"goals":[{},]}"#,
        #"{"version":3,"items":[],"entries":[],"goals":[]}"#,
        #"{"version":1,"items":[],"entries":[],"fund":{},"goal":{}}"#,
        #"{"version":1,"items":[],"entries":[],"fund":{"moves":[]}}"#,
        #"{"version":true,"items":[],"entries":[],"fund":{"moves":[]},"goal":{}}"#,
        #"{"version":2,"items":[],"entries":[null],"goals":[]}"#,
        #"{"version":2,"items":[],"entries":[],"goals":{},"loans":[]}"#
    ]
    for json in invalid {
        #expect(throws: (any Error).self) { try store.saveState(json: json, force: true) }
    }
    #expect(try fixture.store.loadState() == good)
}

@Test func invalidTimestampsCannotBypassOrdering() throws {
    let fixture = Fixture()
    defer { fixture.cleanUp() }
    let store = fixture.store
    for timestamp in ["true", "null", #""123""#, "-1", "0.75", "9007199254740992"] {
        let invalid = #"{"version":2,"items":[],"entries":[],"goals":[],"savedAt":\#(timestamp)}"#
        #expect(throws: (any Error).self) { try store.saveState(json: invalid, force: true) }
    }
    #expect(try store.loadState() == nil)
    #expect(try store.saveState(json: ledger(9_007_199_254_740_991), force: false))
}

@Test func corruptPrivateFileStopsEvenForcedWrites() throws {
    let fixture = Fixture()
    defer { fixture.cleanUp() }
    let store = fixture.store
    try FileManager.default.createDirectory(at: fixture.directory, withIntermediateDirectories: true)
    for damaged in [Data(), Data([0xff]), Data("{".utf8), Data(#"{"version":99,"items":[],"entries":[],"goals":[]}"#.utf8)] {
        try damaged.write(to: fixture.file)
        #expect(throws: (any Error).self) { try store.loadState() }
        #expect(throws: (any Error).self) { try store.saveState(json: ledger(100), force: true) }
        #expect(try Data(contentsOf: fixture.file) == damaged)
    }
}

@Test func directoryAtFilePathIsAnError() throws {
    let fixture = Fixture()
    defer { fixture.cleanUp() }
    try FileManager.default.createDirectory(at: fixture.file, withIntermediateDirectories: true)
    let store = fixture.store
    #expect(throws: (any Error).self) { try store.loadState() }
    #expect(throws: (any Error).self) { try store.saveState(json: ledger(1), force: true) }
    #expect(try FileManager.default.contentsOfDirectory(atPath: fixture.file.path).isEmpty)
}

@Test func fileAtDirectoryPathIsAnError() throws {
    let fixture = Fixture()
    defer { fixture.cleanUp() }
    let sentinel = Data([1, 2, 3])
    try sentinel.write(to: fixture.directory)
    let store = fixture.store
    #expect(throws: (any Error).self) { try store.loadState() }
    #expect(throws: (any Error).self) { try store.saveState(json: ledger(1), force: false) }
    #expect(try Data(contentsOf: fixture.directory) == sentinel)
}

@Test func brokenSymbolicLinkIsNotAnAbsentFile() throws {
    let fixture = Fixture()
    defer { fixture.cleanUp() }
    let manager = FileManager.default
    try manager.createDirectory(at: fixture.directory, withIntermediateDirectories: true)
    let target = fixture.directory.appendingPathComponent("absent")
    try manager.createSymbolicLink(at: fixture.file, withDestinationURL: target)
    let store = fixture.store
    #expect(throws: (any Error).self) { try store.loadState() }
    #expect(throws: (any Error).self) { try store.saveState(json: ledger(1), force: true) }
    #expect(try manager.destinationOfSymbolicLink(atPath: fixture.file.path) == target.path)
}

@Test func concurrentStoreInstancesRetainTheNewestCommittedState() async throws {
    let fixture = Fixture()
    defer { fixture.cleanUp() }
    try await withThrowingTaskGroup(of: Void.self) { group in
        for stamp in 1...24 {
            group.addTask {
                let store = fixture.store
                _ = try store.saveState(json: ledger(stamp, amount: stamp), force: true)
                let loaded = try store.loadState()
                #expect(loaded != nil)
            }
        }
        try await group.waitForAll()
    }
    #expect(try fixture.store.loadState() == ledger(24, amount: 24))
}
