#!/usr/bin/env python3
"""Izrađuje mali podskup fonta Liberation Sans (SIL OFL 1.1) za PDF u web alatu.

python scripts/izradi_font.py LiberationSans-Regular.ttf LiberationSans-Bold.ttf
Font se zbog odredbe o rezerviranom imenu preimenuje u "FZ Sans". Samo standardna biblioteka.
"""
import struct
import sys
from pathlib import Path

CILJ = Path(__file__).resolve().parent.parent / 'alati/besplatni-fotozapisnik-pdf-online/fontovi'
ZNAKOVI = sorted({*range(0x20, 0x7F), *range(0xA0, 0x180), *map(ord, '–—‘’‚“”„•…€™≤≥≈−→Ω')})


def tablice(b):
    n = struct.unpack('>H', b[4:6])[0]
    return {b[12 + i * 16:16 + i * 16].decode(): b[o:o + l]
            for i in range(n) for o, l in [struct.unpack('>II', b[20 + i * 16:28 + i * 16])]}


def cmap4(t):
    for i in range(struct.unpack('>H', t[2:4])[0]):
        pid, eid, off = struct.unpack('>HHI', t[4 + i * 8:12 + i * 8])
        if (pid, eid) == (3, 1) and struct.unpack('>H', t[off:off + 2])[0] == 4:
            s = t[off:]
            n = struct.unpack('>H', s[6:8])[0] // 2
            kraj = struct.unpack(f'>{n}H', s[14:14 + 2 * n])
            poc, delta, ro = (struct.unpack(f'>{n}H', s[16 + 2 * n * k:16 + 2 * n * (k + 1)]) for k in (1, 2, 3))
            m = {}
            for j in range(n):
                for c in range(poc[j], kraj[j] + 1):
                    if c == 0xFFFF:
                        continue
                    if ro[j] == 0:
                        g = (c + delta[j]) & 0xFFFF
                    else:
                        p = 16 + 6 * n + 2 * j + ro[j] + 2 * (c - poc[j])
                        g = struct.unpack('>H', s[p:p + 2])[0]
                        g = (g + delta[j]) & 0xFFFF if g else 0
                    if g:
                        m[c] = g
            return m
    raise SystemExit('Nema Unicode cmap tablice.')


def dijelovi(g):
    """Pomaci (indeks glifa, zastavice) u složenom glifu."""
    p, out = 10, []
    while True:
        z = struct.unpack('>H', g[p:p + 2])[0]
        out.append(p)
        p += 4 + (4 if z & 1 else 2) + (2 if z & 8 else 4 if z & 0x40 else 8 if z & 0x80 else 0)
        if not z & 0x20:
            return out, p


def bez_uputa(g):
    n = struct.unpack('>h', g[:2])[0]
    if n >= 0:
        p = 10 + 2 * n
        duljina = struct.unpack('>H', g[p:p + 2])[0]
        return g[:p] + b'\0\0' + g[p + 2 + duljina:]
    mjesta, kraj = dijelovi(g)
    g = bytearray(g[:kraj])
    for p in mjesta:
        z = struct.unpack('>H', g[p:p + 2])[0] & ~0x100
        g[p:p + 2] = struct.pack('>H', z)
    return bytes(g)


def podskup(ulaz, izlaz, stil):
    t = tablice(ulaz.read_bytes())
    dugi = struct.unpack('>h', t['head'][50:52])[0]
    ng = struct.unpack('>H', t['maxp'][4:6])[0]
    loca = struct.unpack(f'>{ng + 1}I', t['loca'][:4 * ng + 4]) if dugi else [2 * x for x in struct.unpack(f'>{ng + 1}H', t['loca'][:2 * ng + 2])]
    glif = lambda i: t['glyf'][loca[i]:loca[i + 1]]
    mapa = {c: g for c, g in cmap4(t['cmap']).items() if c in ZNAKOVI}
    redom = [0] + sorted(set(mapa.values()))
    for g in redom:  # lista raste dok se dodaju dijelovi složenih glifova
        b = glif(g)
        if b and struct.unpack('>h', b[:2])[0] < 0:
            for p in dijelovi(b)[0]:
                d = struct.unpack('>H', b[p + 2:p + 4])[0]
                if d not in redom:
                    redom.append(d)
    novi = {g: i for i, g in enumerate(redom)}
    glyf, nloca = b'', [0]
    for g in redom:
        b = glif(g)
        if b:
            b = bytearray(bez_uputa(b))
            if struct.unpack('>h', b[:2])[0] < 0:
                for p in dijelovi(b)[0]:
                    b[p + 2:p + 4] = struct.pack('>H', novi[struct.unpack('>H', b[p + 2:p + 4])[0]])
            b = bytes(b) + b'\0' * (-len(b) % 4)
        glyf += b or b''
        nloca.append(len(glyf))
    nh = struct.unpack('>H', t['hhea'][34:36])[0]
    metrika = lambda g: t['hmtx'][4 * g:4 * g + 4] if g < nh else t['hmtx'][4 * nh - 4:4 * nh - 2] + t['hmtx'][4 * nh + 2 * (g - nh):][:2]
    # cmap format 4: jedan segment po znaku, jednostavno i dovoljno za nekoliko stotina znakova
    par = sorted((c, novi[g]) for c, g in mapa.items()) + [(0xFFFF, 0)]
    n = len(par)
    k = max(1, n).bit_length() - 1
    tijelo = struct.pack('>HHHH', 2 * n, 2 << k, k, 2 * n - (2 << k)) + b''.join(struct.pack('>H', c) for c, _ in par) + b'\0\0'
    tijelo += b''.join(struct.pack('>H', c) for c, _ in par)
    tijelo += b''.join(struct.pack('>H', (g - c) & 0xFFFF if c != 0xFFFF else 1) for c, g in par) + b'\0\0' * n
    cmap = struct.pack('>HHHHI', 0, 1, 3, 1, 12) + struct.pack('>HHH', 4, len(tijelo) + 6, 0) + tijelo
    imena = {0: 'Podskup fonta Liberation Sans. Digitized data copyright (c) 2010 Google Corporation; Copyright (c) 2012 Red Hat, Inc.',
             1: 'FZ Sans', 2: stil, 4: f'FZ Sans {stil}', 6: f'FZSans-{stil}', 13: 'SIL Open Font License 1.1', 14: 'https://openfontlicense.org'}
    zapisi, tekst = b'', b''
    for i, v in imena.items():
        e = v.encode('utf-16-be')
        zapisi += struct.pack('>6H', 3, 1, 0x409, i, len(e), len(tekst))
        tekst += e
    head = bytearray(t['head'])
    head[8:12], head[50:52] = b'\0' * 4, struct.pack('>h', 1)
    nove = {
        'cmap': cmap, 'glyf': glyf, 'head': bytes(head),
        'hhea': t['hhea'][:34] + struct.pack('>H', len(redom)), 'hmtx': b''.join(metrika(g) for g in redom),
        'loca': struct.pack(f'>{len(nloca)}I', *nloca),
        'maxp': t['maxp'][:4] + struct.pack('>H', len(redom)) + t['maxp'][6:],
        'name': struct.pack('>HHH', 0, len(imena), 6 + len(zapisi)) + zapisi + tekst,
        'post': struct.pack('>I', 0x30000) + t['post'][4:32],
    }
    n = len(nove)
    k = n.bit_length() - 1
    zbroj = lambda b: sum(struct.unpack(f'>{(len(b) + 3) // 4}I', b + b'\0' * (-len(b) % 4))) & 0xFFFFFFFF
    direktorij, podaci, pomak = b'', b'', 12 + 16 * n
    for ime in sorted(nove):
        b = nove[ime]
        if ime == 'head':
            mjesto = pomak + len(podaci)
        direktorij += ime.encode() + struct.pack('>III', zbroj(b), pomak + len(podaci), len(b))
        podaci += b + b'\0' * (-len(b) % 4)
    font = bytearray(struct.pack('>IHHHH', 0x10000, n, 16 << k, k, 16 * n - (16 << k)) + direktorij + podaci)
    font[mjesto + 8:mjesto + 12] = struct.pack('>I', (0xB1B0AFBA - zbroj(bytes(font))) & 0xFFFFFFFF)
    izlaz.write_bytes(font)
    print(izlaz.name, len(font), 'bajtova,', len(redom), 'glifova; nedostaje:', [hex(c) for c in ZNAKOVI if c not in mapa])


if __name__ == '__main__':
    for put, stil in zip(sys.argv[1:3], ('Regular', 'Bold')):
        podskup(Path(put), CILJ / f'FZSans-{stil}.ttf', stil)
