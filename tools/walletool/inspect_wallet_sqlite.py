import sqlite3
import binascii
import sys

if len(sys.argv) != 2:
    print("Usage: inspect_wallet_sqlite.py <wallet.dat>")
    raise SystemExit(1)

p = sys.argv[1]
con = sqlite3.connect(p)
cur = con.cursor()

print("TABLES:")
tables = [r[0] for r in cur.execute("select name from sqlite_master where type='table' order by name")]
for t in tables:
    print(" -", t)

print("\nDETAILS:")
for t in tables:
    cols = [c[1] for c in cur.execute(f"pragma table_info([{t}])")]
    print(f"\n[{t}] columns: {cols}")
    try:
        count = cur.execute(f"select count(*) from [{t}]").fetchone()[0]
        print("  rows:", count)
        rows = cur.execute(f"select * from [{t}] limit 3").fetchall()
        for i, row in enumerate(rows, 1):
            out = []
            for v in row:
                if isinstance(v, (bytes, bytearray)):
                    hx = binascii.hexlify(bytes(v)).decode()
                    out.append(f"blob({len(v)}):{hx[:120]}")
                else:
                    out.append(repr(v))
            print(f"  row{i}: {out}")
    except Exception as e:
        print("  sample error:", e)

con.close()
