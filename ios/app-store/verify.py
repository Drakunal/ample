"""Offline checks for this draft's English copy and native iPhone captures."""

from pathlib import Path
from struct import unpack
from zlib import crc32


LOCALE = Path(__file__).resolve().parent / "en-GB"


def check_text():
    for field, maximum in (("name", 30), ("subtitle", 30), ("promotional_text", 170),
                           ("description", 4000), ("keywords", 100), ("review_notes", 4000)):
        value = (LOCALE / (field + ".txt")).read_text(encoding="utf-8").strip()
        if field == "keywords":
            words = value.casefold().split(",")
            if len(words) != len(set(words)) or any(len(w.strip()) < 3 for w in words):
                raise ValueError("Check repeated or short keywords")
        if field in ("keywords", "review_notes"):
            size, unit = len(value.encode("utf-8")), "bytes"
        else:
            size, unit = len(value), "characters"
        minimum = 2 if field == "name" else 1
        if not minimum <= size <= maximum:
            raise ValueError(f"Invalid {field} length ({size} {unit})")
        print(f"{field}: {size}/{maximum} {unit}")


def check_png(path, dimensions):
    # The captures in this package are opaque, 8-bit RGB PNGs.
    data = path.read_bytes()
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError(f"Invalid PNG header in {path.name}")
    offset, chunks = 8, []
    while offset + 12 <= len(data):
        length, kind = unpack(">I4s", data[offset:offset + 8])
        end = offset + 8 + length
        if end + 4 > len(data) or crc32(data[offset + 4:end]) != int.from_bytes(data[end:end + 4], "big"):
            raise ValueError(f"Damaged PNG chunk in {path.name}")
        chunks.append(kind)
        offset = end + 4
    if (offset != len(data) or not chunks or chunks[0] != b"IHDR" or chunks[-1] != b"IEND"
            or b"IDAT" not in chunks or b"tRNS" in chunks or b"acTL" in chunks
            or unpack(">IIBB", data[16:26]) != (*dimensions, 8, 2)):
        raise ValueError(f"Expected a static RGB PNG at {dimensions} for {path.name}")


def check_screens():
    first = None
    for width, height in ((1206, 2622), (1320, 2868)):
        folder = LOCALE / "screenshots" / f"iphone-{width}x{height}"
        files = sorted(folder.glob("*.png"))
        names = [p.name for p in files]
        if not 1 <= len(files) <= 10 or (first is not None and names != first):
            raise ValueError(f"Check screenshot count and order in {folder.name}")
        first = names
        for path in files:
            check_png(path, (width, height))
        print(f"{folder.name}: {len(files)} opaque RGB screenshots")


if __name__ == "__main__":
    check_text()
    check_screens()
