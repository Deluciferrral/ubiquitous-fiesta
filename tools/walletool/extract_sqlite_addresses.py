import sqlite3
import sys


def read_compact(buf: bytes, pos: int):
    b = buf[pos]
    if b < 0xFD:
        return b, pos + 1
    if b == 0xFD:
        return int.from_bytes(buf[pos + 1:pos + 3], "little"), pos + 3
    if b == 0xFE:
        return int.from_bytes(buf[pos + 1:pos + 5], "little"), pos + 5
    return int.from_bytes(buf[pos + 1:pos + 9], "little"), pos + 9


def read_string(buf: bytes, pos: int):
    n, pos = read_compact(buf, pos)
    return buf[pos:pos + n], pos + n


def extract_addresses(wallet_path: str):
    con = sqlite3.connect(wallet_path)
    cur = con.cursor()
    rows = cur.execute("SELECT key, value FROM main").fetchall()

    addrs = set()
    for key_blob, _ in rows:
        try:
            ktype, pos = read_string(key_blob, 0)
            ktype = ktype.decode("ascii", errors="replace")
        except Exception:
            continue

        if ktype not in ("name", "purpose", "destdata"):
            continue

        rest = key_blob[pos:]
        if not rest or rest[0] != 0x2A:
            continue

        addr = rest[1:].decode("utf-8", errors="replace")
        if addr.startswith(("bc1", "1", "3", "ltc1", "L", "M")):
            addrs.add(addr)

    con.close()
    return sorted(addrs)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Usage: extract_sqlite_addresses.py <wallet.dat>")
        raise SystemExit(1)

    addresses = extract_addresses(sys.argv[1])
    print("ADDRESSES:")
    for a in addresses:
        print(a)
    print(f"COUNT={len(addresses)}")
