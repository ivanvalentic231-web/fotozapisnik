'use strict';
// Izrada A4 PDF-a bez vanjskih biblioteka: ugrađeni font s hrvatskim znakovima, JPEG fotografije, jedna stranica.
// Bez DOM-a, pa se provjerava i u Nodeu (tests/web-alati.test.cjs).
const PdfZapisnik = (() => {
  const W = 595.28, H = 841.89, M = 42;
  const BOJA = {ink: '#1B2A3A', muted: '#5A6472', green: '#1F6F4A', greenDark: '#17543A', line: '#DDE2E6'};
  const PODNOZJE = 'Izrađeno besplatnim web alatom FotoZapisnik';
  const STRANICA = 'https://ivanvalentic231-web.github.io/fotozapisnik/';

  // ---------- Font ----------
  function citajFont(buffer) {
    const v = new DataView(buffer), t = {};
    for (let i = 0; i < v.getUint16(4); i++) {
      const o = 12 + i * 16;
      t[String.fromCharCode(...new Uint8Array(buffer, o, 4))] = v.getUint32(o + 8);
    }
    const c = t.cmap + v.getUint32(t.cmap + 8), n = v.getUint16(c + 6) / 2, mapa = new Map();
    for (let i = 0; i < n; i++) {
      const kod = v.getUint16(c + 14 + 2 * i);
      if (kod !== 0xFFFF) mapa.set(kod, (kod + v.getUint16(c + 16 + 4 * n + 2 * i)) & 0xFFFF);
    }
    const em = v.getUint16(t.head + 18), brojSirina = v.getUint16(t.hhea + 34);
    const sirina = g => v.getUint16(t.hmtx + 4 * Math.min(g, brojSirina - 1)) * 1000 / em;
    const mjera = o => Math.round(v.getInt16(o) * 1000 / em);
    return {buffer, mapa, sirina, bbox: [36, 38, 40, 42].map(o => mjera(t.head + o)), gore: mjera(t.hhea + 4), dolje: mjera(t.hhea + 6)};
  }

  // ---------- Tekst ----------
  const ocisti = (s, max) => String(s == null ? '' : s).normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').trim().slice(0, max);
  const glifovi = (font, s) => [...s].map(z => font.mapa.get(z.codePointAt(0)) || font.mapa.get(63));
  const duljina = (font, s, vel) => glifovi(font, s).reduce((zbroj, g) => zbroj + font.sirina(g), 0) * vel / 1000;

  function prelomi(font, s, vel, sirina) {
    const redovi = [];
    for (const odlomak of s.split('\n')) {
      let red = '';
      for (let rijec of odlomak.split(/ +/)) {
        const probni = red ? red + ' ' + rijec : rijec;
        if (duljina(font, probni, vel) <= sirina) { red = probni; continue; }
        if (red) redovi.push(red);
        while (duljina(font, rijec, vel) > sirina) { // riječ dulja od retka
          const znakovi = [...rijec];
          let k = znakovi.length - 1;
          while (k > 1 && duljina(font, znakovi.slice(0, k).join(''), vel) > sirina) k--;
          redovi.push(znakovi.slice(0, k).join(''));
          rijec = znakovi.slice(k).join('');
        }
        red = rijec;
      }
      redovi.push(red);
    }
    return redovi;
  }
  // Previše praznih redaka ne smije istisnuti fotografije sa stranice.
  function opisRadova(s) {
    const redovi = ocisti(s, 500).split('\n').map(r => r.trim()).filter(Boolean);
    return redovi.length <= 6 ? redovi.join('\n') : [...redovi.slice(0, 5), redovi.slice(5).join(' ')].join('\n');
  }

  // ---------- PDF ----------
  const br = x => (Math.round(x * 100) / 100).toString();
  const rgb = hex => [1, 3, 5].map(i => br(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');
  const hex4 = g => g.toString(16).padStart(4, '0').toUpperCase();
  const utf16 = s => '<FEFF' + [...Array(s.length).keys()].map(i => hex4(s.charCodeAt(i))).join('') + '>';

  function izradi(podaci, fontovi) {
    const F = {r: citajFont(fontovi.regular), b: citajFont(fontovi.bold)};
    const koristeno = {r: new Map(), b: new Map()};
    const op = [];
    const tekst = (s, x, y, vel, {f = 'r', boja = BOJA.ink, desno = false} = {}) => {
      if (!s) return;
      const g = glifovi(F[f], s), znakovi = [...s];
      g.forEach((id, i) => koristeno[f].set(id, F[f].mapa.has(znakovi[i].codePointAt(0)) ? znakovi[i] : '?'));
      op.push(`BT /F${f} ${br(vel)} Tf ${rgb(boja)} rg ${br(desno ? x - duljina(F[f], s, vel) : x)} ${br(H - y)} Td <${g.map(hex4).join('')}> Tj ET`);
    };
    const crta = (x1, y1, x2, y2, deb, boja) => op.push(`${rgb(boja)} RG ${br(deb)} w ${br(x1)} ${br(H - y1)} m ${br(x2)} ${br(H - y2)} l S`);
    const okvir = (x, y, w, h) => op.push(`${rgb(BOJA.line)} RG 0.8 w ${br(x)} ${br(H - y - h)} ${br(w)} ${br(h)} re S`);

    const izvodjac = ocisti(podaci.izvodjac, 80).replace(/\n/g, ' '), klijent = ocisti(podaci.klijent, 80).replace(/\n/g, ' ');
    const opis = opisRadova(podaci.opis), lista = (podaci.lista || []).map(s => ocisti(s, 80)).filter(Boolean);
    const slike = (podaci.slike || []).filter(Boolean);
    const sirina = W - 2 * M, stupac = (sirina - 14) / 2;

    // Zaglavlje
    let y = M + 14;
    const redoviIzvodjac = prelomi(F.b, izvodjac, 15, sirina - 130);
    redoviIzvodjac.forEach((r, i) => tekst(r, M, y + i * 19, 15, {f: 'b'}));
    tekst('Datum', W - M, y - 3, 9.5, {boja: BOJA.muted, desno: true});
    tekst(podaci.datum, W - M, y + 12, 12, {f: 'b', boja: BOJA.green, desno: true});
    y += Math.max(14, (redoviIzvodjac.length - 1) * 19) + 12;
    crta(M, y, W - M, y, 2.2, BOJA.green);
    y += 30;
    tekst('Zapisnik o izvedenim radovima', M, y, 17, {f: 'b'});
    y += 16;

    // Klijent i opis
    const redoviKlijent = prelomi(F.r, klijent, 11.5, sirina - 28), redoviOpis = prelomi(F.r, opis, 11, sirina - 28);
    const visina = 12 + 13 + redoviKlijent.length * 15 + 8 + 13 + redoviOpis.length * 14.5 + 6;
    okvir(M, y, sirina, visina);
    let yy = y + 20;
    tekst('Klijent', M + 14, yy, 9, {f: 'b', boja: BOJA.muted});
    redoviKlijent.forEach(r => { yy += 15; tekst(r, M + 14, yy, 11.5); });
    yy += 21;
    tekst('Opis radova', M + 14, yy, 9, {f: 'b', boja: BOJA.muted});
    redoviOpis.forEach(r => { yy += 14.5; tekst(r, M + 14, yy, 11); });
    y += visina;

    // Fotografije dobiju prostor koji ostane kad se rezerviraju lista i potpisi.
    const redoviListe = lista.map(s => prelomi(F.r, s, 11, sirina - 24));
    const visinaListe = lista.length ? 30 + redoviListe.reduce((z, r) => z + r.length * 14 + 5, 0) : 0;
    const DNO = H - M - 112;
    const objekti = [];
    if (slike.length) {
      y += 26;
      tekst('Fotografije', M, y, 12.5, {f: 'b', boja: BOJA.greenDark});
      y += 9;
      const visinaSlike = Math.max(80, Math.min(stupac * 3 / 4, DNO - visinaListe - y - 24));
      slike.forEach((s, i) => {
        const x = M + i * (stupac + 14), k = Math.min((stupac - 4) / s.sirina, (visinaSlike - 4) / s.visina);
        const w = s.sirina * k, h = s.visina * k;
        okvir(x, y, stupac, visinaSlike);
        op.push(`q ${br(w)} 0 0 ${br(h)} ${br(x + (stupac - w) / 2)} ${br(H - y - (visinaSlike + h) / 2)} cm /S${i} Do Q`);
        tekst(s.oznaka, x, y + visinaSlike + 14, 10.5, {f: 'b', boja: BOJA.greenDark});
      });
      y += visinaSlike + 18;
    }
    if (lista.length) {
      y += 24;
      tekst('Kontrolna lista', M, y, 12.5, {f: 'b', boja: BOJA.greenDark});
      y += 5;
      redoviListe.forEach(redovi => {
        y += 5;
        op.push(`${rgb(BOJA.green)} RG 1.8 w 1 J 1 j ${br(M + 3)} ${br(H - y - 9)} m ${br(M + 6.5)} ${br(H - y - 12.5)} l ${br(M + 13)} ${br(H - y - 4.5)} l S 0 J 0 j`);
        redovi.forEach(r => { y += 14; tekst(r, M + 24, y - 1.5, 11); });
      });
    }

    // Potpisi i podnožje uvijek na dnu
    const yp = H - M - 30;
    [['Izvođač', izvodjac], ['Klijent (primio/la)', klijent]].forEach(([naziv, ime], i) => {
      const x = M + i * (stupac + 14);
      tekst(naziv, x, yp - 58, 9, {f: 'b', boja: BOJA.muted});
      crta(x, yp - 14, x + stupac, yp - 14, 0.8, BOJA.ink);
      tekst(prelomi(F.r, ime, 9.5, stupac)[0], x, yp - 2, 9.5);
    });
    crta(M, H - M - 12, W - M, H - M - 12, 0.6, BOJA.line);
    tekst(PODNOZJE, M, H - M, 8.5, {boja: BOJA.muted});
    const krajVeze = M + duljina(F.r, PODNOZJE, 8.5);

    // ---------- Sastavljanje datoteke ----------
    const enc = new TextEncoder();
    const dodaj = (rjecnik, tok) => { objekti.push({rjecnik, tok}); return objekti.length; };
    const KATALOG = dodaj(), STRANICE = dodaj(), LIST = dodaj();
    const sadrzaj = dodaj('', enc.encode(op.join('\n')));
    const fontObjekt = (f, ime) => {
      const font = F[f], ids = [...koristeno[f].keys()].sort((a, b) => a - b);
      const datoteka = dodaj(`/Length1 ${font.buffer.byteLength}`, new Uint8Array(font.buffer));
      const opisnik = dodaj(`<</Type/FontDescriptor/FontName/${ime}/Flags 32/FontBBox[${font.bbox.join(' ')}]/ItalicAngle 0/Ascent ${font.gore}/Descent ${font.dolje}/CapHeight 716/StemV ${f === 'b' ? 140 : 80}/FontFile2 ${datoteka} 0 R>>`);
      const cid = dodaj(`<</Type/Font/Subtype/CIDFontType2/BaseFont/${ime}/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor ${opisnik} 0 R/DW 556/W[${ids.map(g => `${g}[${Math.round(font.sirina(g))}]`).join(' ')}]/CIDToGIDMap/Identity>>`);
      let mapa = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo <</Registry(Adobe)/Ordering(UCS)/Supplement 0>> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange\n';
      for (let i = 0; i < ids.length; i += 100) {
        const dio = ids.slice(i, i + 100);
        mapa += `${dio.length} beginbfchar\n${dio.map(g => `<${hex4(g)}> <${hex4(koristeno[f].get(g).charCodeAt(0))}>`).join('\n')}\nendbfchar\n`;
      }
      const unicode = dodaj('', enc.encode(mapa + 'endcmap CMapName currentdict /CMap defineresource pop end end'));
      return dodaj(`<</Type/Font/Subtype/Type0/BaseFont/${ime}/Encoding/Identity-H/DescendantFonts[${cid} 0 R]/ToUnicode ${unicode} 0 R>>`);
    };
    const fr = fontObjekt('r', 'FZSANR+FZSans-Regular'), fb = fontObjekt('b', 'FZSANB+FZSans-Bold');
    const slikeId = slike.map(s => dodaj(`/Type/XObject/Subtype/Image/Width ${s.sirina}/Height ${s.visina}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`, s.jpeg));
    const veza = dodaj(`<</Type/Annot/Subtype/Link/Rect[${M} ${br(M - 3)} ${br(krajVeze)} ${br(M + 9)}]/Border[0 0 0]/A<</S/URI/URI(${STRANICA})>>>>`);
    const info = dodaj(`<</Title${utf16('Zapisnik o izvedenim radovima')}/Producer${utf16('FotoZapisnik web alat')}>>`);
    objekti[KATALOG - 1].rjecnik = `<</Type/Catalog/Pages ${STRANICE} 0 R/Lang(hr-HR)/ViewerPreferences<</DisplayDocTitle true>>>>`;
    objekti[STRANICE - 1].rjecnik = `<</Type/Pages/Kids[${LIST} 0 R]/Count 1>>`;
    objekti[LIST - 1].rjecnik = `<</Type/Page/Parent ${STRANICE} 0 R/MediaBox[0 0 ${W} ${H}]/Contents ${sadrzaj} 0 R/Annots[${veza} 0 R]/Resources<</Font<</Fr ${fr} 0 R/Fb ${fb} 0 R>>/XObject<<${slikeId.map((id, i) => `/S${i} ${id} 0 R`).join('')}>>>>>>`;

    const dijelovi = [], pomaci = [];
    let pomak = 0;
    const pisi = d => { const b = typeof d === 'string' ? enc.encode(d) : d; dijelovi.push(b); pomak += b.length; };
    pisi('%PDF-1.7\n');
    pisi(new Uint8Array([37, 226, 227, 207, 211, 10]));
    objekti.forEach((o, i) => {
      pomaci.push(pomak);
      if (o.tok) { pisi(`${i + 1} 0 obj\n<<${o.rjecnik}/Length ${o.tok.length}>>\nstream\n`); pisi(o.tok); pisi('\nendstream\nendobj\n'); }
      else pisi(`${i + 1} 0 obj\n${o.rjecnik}\nendobj\n`);
    });
    const xref = pomak;
    pisi(`xref\n0 ${objekti.length + 1}\n0000000000 65535 f \n${pomaci.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}` +
      `trailer\n<</Size ${objekti.length + 1}/Root ${KATALOG} 0 R/Info ${info} 0 R>>\nstartxref\n${xref}\n%%EOF\n`);
    const cijeli = new Uint8Array(pomak);
    dijelovi.reduce((o, d) => { cijeli.set(d, o); return o + d.length; }, 0);
    return cijeli;
  }

  return {izradi, opisRadova, PODNOZJE};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PdfZapisnik;
