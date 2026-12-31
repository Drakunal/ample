// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "AmpleStorage",
    platforms: [.iOS(.v15), .macOS(.v12)],
    products: [.library(name: "AmpleStorage", targets: ["AmpleStorage"])],
    targets: [
        .target(name: "AmpleStorage"),
        .testTarget(name: "AmpleStorageTests", dependencies: ["AmpleStorage"])
    ]
)
