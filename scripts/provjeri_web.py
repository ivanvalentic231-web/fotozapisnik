#!/usr/bin/env python3
"""Provjera weba prije objave: poveznice, sidra, SEO oznake, JSON-LD, sitemap i zaostali predlošci.

python scripts/provjeri_web.py    (izlazni kod 1 ako nešto ne valja)
"""
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
BASE = 'https://ivanvalentic231-web.github.io/fotozapisnik/'
PLAY = 'https://play.google.com/store/apps/details?id=com.ivan.fotozapisnik'


class Stranica(HTMLParser):
    def __init__(self, html):
        super().__init__(convert_charrefs=True)
        self.veze, self.idovi, self.meta, self.ld, self.greske = [], [], {}, [], []
        self.title = self.canonical = self.jezik = None
        self.h1, self._u, self.tekst = 0, None, []
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self._u = 'ld' if tag == 'script' and a.get('type') == 'application/ld+json' else tag
        if 'id' in a:
            self.idovi.append(a['id'])
        for k in ('href', 'src', 'poster'):
            if a.get(k):
                self.veze.append(a[k])
        if tag == 'html':
            self.jezik = a.get('lang')
        if tag == 'h1':
            self.h1 += 1
        if tag == 'img' and 'alt' not in a:
            self.greske.append(f'slika bez alt: {a.get("src")}')
        if tag == 'meta':
            self.meta[a.get('name') or a.get('property')] = a.get('content')
        if tag == 'link' and a.get('rel') == 'canonical':
            self.canonical = a['href']
        if 'style' in a:
            self.greske.append('atribut style (CSP ga blokira)')

    def handle_endtag(self, tag):
        self._u = None

    def handle_data(self, d):
        if self._u == 'title':
            self.title = d
        elif self._u == 'ld':
            self.ld.append(d)
        elif self._u not in ('script', 'style'):
            self.tekst.append(d)


def main():
    greske, broj_veza = [], 0
    stranice = {p: Stranica(p.read_text(encoding='utf-8')) for p in sorted(ROOT.rglob('*.html'))}
    for p, s in stranice.items():
        ime = p.relative_to(ROOT).as_posix()
        javi = lambda t: greske.append(f'{ime}: {t}')
        for g in s.greske:
            javi(g)
        if len(s.idovi) != len(set(s.idovi)):
            javi('dvostruki id')
        for v in s.veze:
            broj_veza += 1
            u = urlsplit(v)
            if u.scheme in ('http', 'https', 'mailto'):
                if u.netloc == 'play.google.com' and not v.startswith(PLAY):
                    javi(f'pogrešna Play poveznica {v}')
                if v.startswith(BASE) and v != s.canonical:
                    javi(f'apsolutna poveznica na vlastiti web {v}')
                continue
            if v.startswith('/'):
                javi(f'putanja od korijena puca pod /fotozapisnik/: {v}')
                continue
            cilj = (p.parent / unquote(u.path)).resolve() if u.path else p
            if cilj.is_dir():
                if not u.path.endswith('/'):
                    javi(f'mapa bez završne kose crte: {v}')
                cilj = cilj / 'index.html'
            if not cilj.is_file() or ROOT not in cilj.parents:
                javi(f'404: {v}')
            elif u.fragment and u.fragment not in stranice[cilj].idovi:
                javi(f'nema sidra: {v}')
        tekst = ' '.join(s.tekst)
        if re.search(r'lorem ipsum|TODO|\{\{|\}\}|undefined|\bNaN\b', tekst, re.I):
            javi('zaostali predložak u tekstu')
        if ime == 'privacy.html':
            continue
        adresa = BASE + ime.removesuffix('index.html')
        if s.canonical != adresa or s.meta.get('og:url') != adresa:
            javi('canonical ili og:url nije točan')
        if s.jezik != 'hr' or s.h1 != 1 or not s.title or len(s.title) > 66 or not 70 <= len(s.meta.get('description') or '') <= 220:
            javi('jezik, h1, title ili description')
        if any(not s.meta.get(k) for k in ('viewport', 'og:title', 'og:description', 'og:image')):
            javi('nedostaje viewport ili OpenGraph')
        elif not (ROOT / s.meta['og:image'].removeprefix(BASE)).is_file():
            javi('og:image ne postoji')
        if ime != 'index.html':
            tipovi = {}
            for blok in s.ld:
                tipovi |= {x['@type']: x for x in json.loads(blok)['@graph']}
            if not {'FAQPage'} <= tipovi.keys() or not {'SoftwareApplication', 'WebApplication'} & tipovi.keys():
                javi('nepotpun JSON-LD')
            else:
                pitanja = tipovi['FAQPage']['mainEntity']
                if len(pitanja) != 4 or any(q['name'] not in tekst or q['acceptedAnswer']['text'] not in tekst for q in pitanja):
                    javi('FAQ u JSON-LD-u nije isti kao na stranici')
    for polje, uzmi in (('title', lambda s: s.title), ('description', lambda s: s.meta.get('description'))):
        sve = [uzmi(s) for p, s in stranice.items() if p.name != 'privacy.html']
        if len(sve) != len(set(sve)):
            greske.append(f'{polje} se ponavlja')

    karta = set(re.findall(r'<loc>(.*?)</loc>', (ROOT / 'sitemap.xml').read_text(encoding='utf-8')))
    ocekivano = {BASE + p.relative_to(ROOT).as_posix().removesuffix('index.html') for p in stranice}
    if karta != ocekivano:
        greske.append(f'sitemap se razlikuje: {karta ^ ocekivano}')
    if f'Sitemap: {BASE}sitemap.xml' not in (ROOT / 'robots.txt').read_text(encoding='utf-8'):
        greske.append('robots.txt nema sitemap')
    for v in re.findall(re.escape(BASE) + r'[^)\s]*', (ROOT / 'llms.txt').read_text(encoding='utf-8')):
        if v not in ocekivano:
            greske.append(f'llms.txt: nepoznata adresa {v}')
    # Svaka podstranica mora biti dostupna s naslovnice.
    s_naslovnice = {(ROOT / v / 'index.html').resolve() for v in stranice[ROOT / 'index.html'].veze if not urlsplit(v).scheme and v.endswith('/')}
    for p in stranice:
        if p.name == 'index.html' and p.parent != ROOT and p not in s_naslovnice:
            greske.append(f'naslovnica ne vodi na {p.parent.name}')
    print(f'{len(stranice)} stranica, {broj_veza} poveznica, {len(karta)} adresa u sitemapu')
    print('\n'.join('GREŠKA ' + g for g in greske) or 'Sve u redu.')
    return bool(greske)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main())
