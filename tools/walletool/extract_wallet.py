#!/usr/bin/env python3
"""
extract_wallet.py  –  Pure-Python Bitcoin wallet.dat key extractor
No external dependencies – uses only the Python standard library.

Usage
-----
    python extract_wallet.py wallet.dat
    python extract_wallet.py wallet.dat -v litecoin
    python extract_wallet.py wallet.dat --hex           # show raw hex in addition
"""
import struct
import sys
import hashlib
import binascii
import argparse
import sqlite3
from pathlib import Path

# ──────────────────────────────────────────────────────────────────────────────
#  Berkeley DB Hash constants
# ──────────────────────────────────────────────────────────────────────────────
HASH_MAGIC  = 0x00061561
BTREE_MAGIC = 0x00053162

P_HASH      = 13   # hash data page
P_OVERFLOW  =  7   # overflow data page
P_HASHMETA  =  8   # hash meta page

H_KEYDATA   = 1    # inline item in a hash page
H_OFFPAGE   = 3    # overflow reference in a hash page


# ──────────────────────────────────────────────────────────────────────────────
#  Berkeley DB Hash parser
# ──────────────────────────────────────────────────────────────────────────────

def parse_bdb_hash(filename: str) -> list:
    """
    Parse every key/value pair from a Berkeley DB hash database file.
    Returns a list of (key_bytes, value_bytes) tuples.
    """
    data = Path(filename).read_bytes()

    # ── detect byte order from the meta page (page 0) magic at byte 12 ──
    endian = None
    for fmt in ('<I', '>I'):
        maybe_magic = struct.unpack_from(fmt, data, 12)[0]
        if maybe_magic in (HASH_MAGIC, BTREE_MAGIC):
            endian = fmt[0]
            break
    if endian is None:
        raise ValueError(
            "File does not appear to be a Berkeley DB hash database "
            "(magic bytes not found at offset 12)."
        )

    u16 = endian + 'H'
    u32 = endian + 'I'

    pagesize = struct.unpack_from(u32, data, 20)[0]
    if pagesize == 0 or pagesize > 65536:
        raise ValueError(f"Unexpected page size: {pagesize}")

    total_pages = len(data) // pagesize
    records: list = []

    for pn in range(total_pages):
        pstart = pn * pagesize
        page   = data[pstart: pstart + pagesize]
        if len(page) < 26:
            break

        ptype = page[25]
        if ptype != P_HASH:
            continue

        n_items = struct.unpack_from(u16, page, 20)[0]
        if n_items == 0 or n_items % 2 != 0:
            continue

        # Index of 2-byte offsets starts at byte 26
        offsets = [
            struct.unpack_from(u16, page, 26 + i * 2)[0]
            for i in range(n_items)
        ]

        # Items are paired: even index = key, odd index = value
        for i in range(0, n_items, 2):
            key = _read_item(page, offsets[i],     endian, data, pagesize)
            val = _read_item(page, offsets[i + 1], endian, data, pagesize)
            if key is not None and val is not None:
                records.append((key, val))

    return records


def _read_item(page: bytes, offset: int, endian: str,
               all_data: bytes, pagesize: int):
    """Read one item from a hash page; follow overflow chain if needed."""
    if offset == 0 or offset >= len(page):
        return None

    itype = page[offset + 2]
    u16 = endian + 'H'
    u32 = endian + 'I'

    if itype == H_KEYDATA:
        length = struct.unpack_from(u16, page, offset)[0]
        return bytes(page[offset + 3: offset + 3 + length])

    elif itype == H_OFFPAGE:
        # struct _hoffpage: unused(2) + type(1) + unused(1) + pgno(4) + tlen(4)
        pgno = struct.unpack_from(u32, page, offset + 4)[0]
        tlen = struct.unpack_from(u32, page, offset + 8)[0]
        return _read_overflow(all_data, pgno, pagesize, tlen)

    return None


def _read_overflow(data: bytes, pgno: int, pagesize: int, total_length: int) -> bytes:
    """Concatenate overflow pages to reconstruct a large item."""
    result = bytearray()
    while pgno and len(result) < total_length:
        pstart = pgno * pagesize
        page   = data[pstart: pstart + pagesize]
        if len(page) < 26:
            break
        # next_pgno is at bytes 16-19 in the generic page header
        next_pgno = struct.unpack_from('<I', page, 16)[0]
        result   += page[26: pagesize]
        pgno      = next_pgno
    return bytes(result[:total_length])


# ──────────────────────────────────────────────────────────────────────────────
#  Bitcoin Core compact-integer / string serialization
# ──────────────────────────────────────────────────────────────────────────────

def read_compact(buf: bytes, pos: int):
    """Return (value, new_pos)."""
    b = buf[pos]
    if b < 0xfd:
        return b, pos + 1
    elif b == 0xfd:
        return struct.unpack_from('<H', buf, pos + 1)[0], pos + 3
    elif b == 0xfe:
        return struct.unpack_from('<I', buf, pos + 1)[0], pos + 5
    else:
        return struct.unpack_from('<Q', buf, pos + 1)[0], pos + 9


def read_string(buf: bytes, pos: int):
    """Deserialize a Bitcoin Core std::string (compact-size length + bytes)."""
    length, pos = read_compact(buf, pos)
    return buf[pos: pos + length], pos + length


def decode_db_key(raw_key: bytes):
    """
    Split a raw wallet.dat DB key into (type_bytes, param_bytes).
    The first field is always the record-type string ("key", "wkey", etc.).
    """
    try:
        ktype, pos = read_string(raw_key, 0)
        return ktype, raw_key[pos:]
    except Exception:
        return None, raw_key


# ──────────────────────────────────────────────────────────────────────────────
#  Cryptographic helpers (standard library only)
# ──────────────────────────────────────────────────────────────────────────────

BASE58 = b'123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'


def b58encode(v: bytes) -> str:
    n = int.from_bytes(v, 'big')
    result = []
    while n:
        n, r = divmod(n, 58)
        result.append(BASE58[r: r + 1])
    for byte in v:
        if byte == 0:
            result.append(b'1')
        else:
            break
    return b''.join(reversed(result)).decode('ascii')


def sha256d(data: bytes) -> bytes:
    return hashlib.sha256(hashlib.sha256(data).digest()).digest()


def _ripemd160(data: bytes) -> bytes:
    try:
        h = hashlib.new('ripemd160')
        h.update(data)
        return h.digest()
    except ValueError:
        # RIPEMD-160 not available in this OpenSSL build – pure Python fallback
        return _ripemd160_pure(data)


def hash160(data: bytes) -> bytes:
    return _ripemd160(hashlib.sha256(data).digest())


def pubkey_to_address(pubkey: bytes, version_byte: int = 0x00) -> str:
    h    = hash160(pubkey)
    pay  = bytes([version_byte]) + h
    chk  = sha256d(pay)[:4]
    return b58encode(pay + chk)


def privkey_der_to_raw32(der: bytes) -> bytes:
    """
    Extract the 32-byte scalar from a DER / SEC 1 EC private key.
    Searches for the OCTET STRING tag (0x04) with length 0x20 (32).
    """
    i = 0
    while i < len(der) - 33:
        if der[i] == 0x04 and der[i + 1] == 0x20:
            return der[i + 2: i + 34]
        i += 1
    return b''


def privkey_to_wif(raw32: bytes, compressed: bool = True,
                   wif_prefix: int = 0x80) -> str:
    ext = bytes([wif_prefix]) + raw32
    if compressed:
        ext += b'\x01'
    return b58encode(ext + sha256d(ext)[:4])


# ──────────────────────────────────────────────────────────────────────────────
#  Pure-Python RIPEMD-160 (only used if OpenSSL doesn't provide it)
# ──────────────────────────────────────────────────────────────────────────────

def _ripemd160_pure(msg: bytes) -> bytes:
    """Pure-Python RIPEMD-160 – correct but slow; used only as a fallback."""
    # rotation amounts (left rounds)
    RL = [11,14,15,12, 5, 8, 7, 9,11,13,14,15, 6, 7, 9, 8,
           7, 6, 8,13,11, 9, 7,15, 7,12,15, 9,11, 7,13,12,
          11,13, 6, 7,14, 9,13,15,14, 8,13, 6, 5,12, 7, 5,
          11,12,14,15,14,15, 9, 8, 9,14, 5, 6, 8, 6, 5,12,
           9,15, 5,11, 6, 8,13,12, 5,12,13,14,11, 8, 5, 6]
    # rotation amounts (right rounds)
    RR = [ 8, 9, 9,11,13,15,15, 5, 7, 7, 8,11,14,14,12, 6,
           9,13,15, 7,12, 8, 9,11, 7, 7,12, 7, 6,15,13,11,
           9, 7,15,11, 8, 6, 6,14,12,13, 5,14,13,13, 7, 5,
          15, 5, 8,11,14,14, 6,14, 6, 9,12, 9,12, 5,15, 8,
           8, 5,12, 9,12, 5,14, 6, 8,13, 6, 5,15,13,11,11]
    # message word selection (left)
    ML = [ 0, 1, 2, 3, 4, 5, 6, 7, 8, 9,10,11,12,13,14,15,
           7, 4,13, 1,10, 6,15, 3,12, 0, 9, 5, 2,14,11, 8,
           3,10,14, 4, 9,15, 8, 1, 2, 7, 0, 6,13,11, 5,12,
           1, 9,11,10, 0, 8,12, 4,13, 3, 7,15,14, 5, 6, 2,
           4, 0, 5, 9, 7,12, 2,10,14, 1, 3, 8,11, 6,15,13]
    # message word selection (right)
    MR = [ 5,14, 7, 0, 9, 2,11, 4,13, 6,15, 8, 1,10, 3,12,
           6,11, 3, 7, 0,13, 5,10,14,15, 8,12, 4, 9, 1, 2,
          15, 5, 1, 3, 7,14, 6, 9,11, 8,12, 2,10, 0, 4,13,
           8, 6, 4, 1, 3,11,15, 0, 5,12, 2,13, 9, 7,10,14,
          12,15,10, 4, 1, 5, 8, 7, 6, 2,13,14, 0, 3, 9,11]

    def f0(x, y, z): return x ^ y ^ z
    def f1(x, y, z): return (x & y) | (~x & z)
    def f2(x, y, z): return (x | ~y) ^ z
    def f3(x, y, z): return (x & z) | (y & ~z)
    def f4(x, y, z): return x ^ (y | ~z)
    FL = [f0, f1, f2, f3, f4]
    FR = [f4, f3, f2, f1, f0]
    KL = [0x00000000, 0x5A827999, 0x6ED9EBA1, 0x8F1BBCDC, 0xA953FD4E]
    KR = [0x50A28BE6, 0x5C4DD124, 0x6D703EF3, 0x7A6D76E9, 0x00000000]

    M  = 0xFFFFFFFF
    msg = bytearray(msg)
    ml  = len(msg) * 8
    msg.append(0x80)
    while len(msg) % 64 != 56:
        msg.append(0)
    msg += ml.to_bytes(8, 'little')

    h = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0]

    for blk in range(0, len(msg), 64):
        X = list(struct.unpack_from('<16I', msg, blk))
        al, bl, cl, dl, el = h
        ar, br, cr, dr, er = h

        for j in range(80):
            rnd = j // 16
            T = (al + FL[rnd](bl, cl, dl) + X[ML[j]] + KL[rnd]) & M
            T = (((T << RL[j]) | (T >> (32 - RL[j]))) & M) + el & M
            al, bl, cl, dl, el = el, T, bl, (cl<<10|cl>>22)&M, dl

            T = (ar + FR[rnd](br, cr, dr) + X[MR[j]] + KR[rnd]) & M
            T = (((T << RR[j]) | (T >> (32 - RR[j]))) & M) + er & M
            ar, br, cr, dr, er = er, T, br, (cr<<10|cr>>22)&M, dr

        T = (h[1] + cl + dr) & M
        h[1] = (h[2] + dl + er) & M
        h[2] = (h[3] + el + ar) & M
        h[3] = (h[4] + al + br) & M
        h[4] = (h[0] + bl + cr) & M
        h[0] = T

    return struct.pack('<5I', *h)


# ──────────────────────────────────────────────────────────────────────────────
#  Main extraction logic
# ──────────────────────────────────────────────────────────────────────────────

COIN_PARAMS = {
    'bitcoin':  {'addr': 0x00, 'wif': 0x80, 'name': 'Bitcoin'},
    'litecoin': {'addr': 0x30, 'wif': 0xb0, 'name': 'Litecoin'},
}


def detect_wallet_format(filename: str) -> str:
    """Detect wallet storage format by magic bytes."""
    head = Path(filename).read_bytes()[:16]
    if head.startswith(b"SQLite format 3\x00"):
        return 'sqlite'
    return 'bdb'


def extract_wallet_sqlite(filename: str, coin: str = 'bitcoin', show_hex: bool = False):
    """
    Read modern Bitcoin Core SQLite wallet schema.
    Private keys are encrypted in current Core versions; plaintext WIF is rarely present.
    """
    params = COIN_PARAMS.get(coin.lower(), COIN_PARAMS['bitcoin'])
    addr_ver = params['addr']

    print(f"[*] Coin     : {params['name']}")
    print(f"[*] File     : {filename}")
    print("[*] Detected : SQLite wallet")
    print("[*] Reading SQLite tables ...")
    print()

    conn = sqlite3.connect(filename)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    # Try to discover useful tables without assuming one exact schema version.
    cur.execute("SELECT name FROM sqlite_master WHERE type='table'")
    tables = {r[0] for r in cur.fetchall()}

    keys = []
    encrypted = False

    # Newer wallets keep data in key/value-style records in table 'main'.
    if 'main' in tables:
        rows = cur.execute("SELECT key, value FROM main").fetchall()
        for row in rows:
            raw_k = row['key']
            raw_v = row['value']
            if raw_k is None or raw_v is None:
                continue
            ktype, param = decode_db_key(raw_k)
            if ktype is None:
                continue

            if ktype == b'ckey':
                encrypted = True
                try:
                    pubkey, _ = read_string(param, 0)
                    address = pubkey_to_address(pubkey, addr_ver)
                    entry = {
                        'address': address,
                        'pubkey': pubkey.hex(),
                        'encrypted_privkey': bytes(raw_v).hex(),
                        'type': 'encrypted',
                        'record': 'ckey',
                    }
                    keys.append(entry)
                except Exception:
                    pass

            elif ktype == b'mkey':
                encrypted = True

            elif ktype in (b'key', b'wkey'):
                try:
                    pubkey, _ = read_string(param, 0)
                    address = pubkey_to_address(pubkey, addr_ver)
                    privkey_der, _ = read_string(raw_v, 0)
                    raw32 = privkey_der_to_raw32(privkey_der)
                    if raw32:
                        compressed = len(pubkey) == 33
                        wif = privkey_to_wif(raw32, compressed, params['wif'])
                        keys.append({
                            'address': address,
                            'wif': wif,
                            'pubkey': pubkey.hex(),
                            'raw32': raw32.hex(),
                            'type': 'plain',
                            'record': ktype.decode(),
                        })
                except Exception:
                    pass

    sep = '─' * 110
    if encrypted:
        print("  ⚠  WALLET IS ENCRYPTED (normal for modern Bitcoin Core) ⚠")
        print("  This output can list addresses and encrypted key blobs, but not decrypted WIF without passphrase.")
        print()

    print(sep)
    print(f"  {'ADDRESS':<36}  {'TYPE':<10}  {'PRIVATE KEY (WIF) / ENCRYPTED DATA'}")
    print(sep)
    for e in keys:
        if e['type'] == 'plain':
            print(f"  {e['address']:<36}  {'plain':<10}  {e['wif']}")
            if show_hex:
                print(f"  {'':36}  {'hex':<10}  {e['raw32']}")
        else:
            trunc = e['encrypted_privkey'][:64] + '…'
            print(f"  {e['address']:<36}  {'encrypted':<10}  {trunc}")
            if show_hex:
                print(f"  {'':36}  {'full hex':<10}  {e['encrypted_privkey']}")
    print(sep)
    print(f"\n  Total keys: {len(keys)}")
    if not keys:
        print("\n  No key records decoded from SQLite tables.")

    conn.close()


def extract_wallet(filename: str, coin: str = 'bitcoin', show_hex: bool = False):
    params = COIN_PARAMS.get(coin.lower(), COIN_PARAMS['bitcoin'])
    addr_ver = params['addr']
    wif_ver  = params['wif']

    print(f"[*] Coin     : {params['name']}")
    print(f"[*] File     : {filename}")
    print(f"[*] Reading BDB hash database ...")
    print()

    records = parse_bdb_hash(filename)
    print(f"[*] Raw records found: {len(records)}")

    keys      = []
    names     = {}
    encrypted = False

    for raw_k, raw_v in records:
        ktype, param = decode_db_key(raw_k)
        if ktype is None:
            continue

        # ── address label ──────────────────────────────────────────────────
        if ktype == b'name':
            try:
                addr_bytes, _  = read_string(param, 0)
                label_bytes, _ = read_string(raw_v, 0)
                names[addr_bytes.decode(errors='replace')] = \
                    label_bytes.decode(errors='replace')
            except Exception:
                pass

        # ── unencrypted key ("key" or legacy "wkey") ───────────────────────
        elif ktype in (b'key', b'wkey'):
            try:
                pubkey, _     = read_string(param, 0)
                address       = pubkey_to_address(pubkey, addr_ver)
                # Value is serialized CPrivKey (vector<unsigned char>) = varint + DER
                privkey_der, _ = read_string(raw_v, 0)
                raw32         = privkey_der_to_raw32(privkey_der)
                if raw32:
                    compressed = len(pubkey) == 33
                    wif        = privkey_to_wif(raw32, compressed, wif_ver)
                    keys.append({
                        'address':   address,
                        'wif':       wif,
                        'pubkey':    pubkey.hex(),
                        'raw32':     raw32.hex(),
                        'type':      'plain',
                        'record':    ktype.decode(),
                    })
            except Exception:
                pass

        # ── encrypted key ─────────────────────────────────────────────────
        elif ktype == b'ckey':
            encrypted = True
            try:
                pubkey, _ = read_string(param, 0)
                address   = pubkey_to_address(pubkey, addr_ver)
                enc_hex   = raw_v.hex()
                keys.append({
                    'address':         address,
                    'pubkey':          pubkey.hex(),
                    'encrypted_privkey': enc_hex,
                    'type':            'encrypted',
                    'record':          'ckey',
                })
            except Exception:
                pass

        # ── master key (confirms encryption) ──────────────────────────────
        elif ktype == b'mkey':
            encrypted = True

    # ── Print results ──────────────────────────────────────────────────────
    sep = '─' * 110

    if encrypted:
        print()
        print("  ⚠  WALLET IS ENCRYPTED  ⚠")
        print("  Private keys stored as 'encrypted' require your passphrase to decrypt.")
        print()

    print(sep)
    print(f"  {'ADDRESS':<36}  {'TYPE':<10}  {'PRIVATE KEY (WIF)'}")
    print(sep)

    for e in keys:
        addr  = e['address']
        label = names.get(addr, '')
        tag   = f"  [{label}]" if label else ''

        if e['type'] == 'plain':
            print(f"  {addr:<36}  {'plain':<10}  {e['wif']}{tag}")
            if show_hex:
                print(f"  {'':36}  {'hex':<10}  {e['raw32']}")
        else:
            trunc = e['encrypted_privkey'][:64] + '…'
            print(f"  {addr:<36}  {'encrypted':<10}  {trunc}{tag}")
            if show_hex:
                print(f"  {'':36}  {'full hex':<10}  {e['encrypted_privkey']}")

    print(sep)
    print(f"\n  Total keys: {len(keys)}")

    if not keys:
        print()
        print("  No keys found. Possible reasons:")
        print("  • The wallet is empty (no addresses generated yet)")
        print("  • The file is a different wallet format")
        print("  • The BDB page size is non-standard")

    print()


# ──────────────────────────────────────────────────────────────────────────────
#  CLI entry point
# ──────────────────────────────────────────────────────────────────────────────

if __name__ == '__main__':
    ap = argparse.ArgumentParser(
        description='Pure-Python Bitcoin wallet.dat key extractor (no external deps)',
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples
  python extract_wallet.py wallet.dat
  python extract_wallet.py wallet.dat -v litecoin
  python extract_wallet.py wallet.dat --hex
""")
    ap.add_argument('wallet', help='Path to the wallet.dat file')
    ap.add_argument('-v', '--coin', default='bitcoin',
                    choices=list(COIN_PARAMS.keys()),
                    help='Coin type (default: bitcoin)')
    ap.add_argument('--hex', dest='show_hex', action='store_true',
                    help='Also print raw private key hex alongside WIF')
    args = ap.parse_args()

    try:
        wfmt = detect_wallet_format(args.wallet)
        if wfmt == 'sqlite':
            extract_wallet_sqlite(args.wallet, args.coin, args.show_hex)
        else:
            extract_wallet(args.wallet, args.coin, args.show_hex)
    except FileNotFoundError:
        print(f"[ERROR] File not found: {args.wallet}", file=sys.stderr)
        sys.exit(1)
    except Exception as e:
        print(f"[ERROR] {e}", file=sys.stderr)
        sys.exit(1)
