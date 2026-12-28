import sqlite3
import sys
from collections import Counter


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


if len(sys.argv) != 2:
    print("Usage: list_wallet_record_types.py <wallet.dat>")
    raise SystemExit(1)

p = sys.argv[1]
con = sqlite3.connect(p)
cur = con.cursor()
rows = cur.execute("SELECT key, value FROM main").fetchall()
con.close()

ctr = Counter()
samples = {}
for k, v in rows:
    try:
        t, pos = read_string(k, 0)
        t = t.decode("ascii", errors="replace")
    except Exception:
        t = "<decode-error>"
        pos = 0
    ctr[t] += 1
    if t not in samples:
        samples[t] = (k.hex(), bytes(v).hex()[:120])

print("Record type counts:")
for t, c in sorted(ctr.items(), key=lambda x: (-x[1], x[0])):
    print(f" - {t}: {c}")

print("\nSamples:")
for t, (kh, vh) in samples.items():
    print(f"[{t}] key={kh} value={vh}")
