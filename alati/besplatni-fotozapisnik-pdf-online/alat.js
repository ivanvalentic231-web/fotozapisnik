'use strict';
// Sučelje web alata. Podaci i fotografije ostaju u memoriji stranice; CSP dopušta vezu samo prema ovoj stranici.
(() => {
  const el = id => document.getElementById(id);
  const MAX_STRANICA = 1400, KVALITETA = 0.85;
  const slike = {prije: null, poslije: null};
  let fontovi = null, zadnjiUrl = null;

  const danas = () => new Date().toLocaleDateString('hr-HR', {day: 'numeric', month: 'numeric', year: 'numeric'});
  const stavke = () => [...document.querySelectorAll('.stavka')]
    .filter(s => s.querySelector('[type=checkbox]').checked)
    .map(s => s.querySelector('[type=text]').value.trim()).filter(Boolean);

  function poruka(tekst, greska) {
    el('poruka').textContent = tekst;
    el('poruka').classList.toggle('greska', Boolean(greska));
  }

  function ucitajFontove() {
    const jedan = ime => fetch(`fontovi/${ime}.ttf`).then(r => { if (!r.ok) throw new Error('font'); return r.arrayBuffer(); });
    fontovi = fontovi || Promise.all([jedan('FZSans-Regular'), jedan('FZSans-Bold')])
      .then(([regular, bold]) => ({regular, bold}))
      .catch(e => { fontovi = null; throw e; });
    return fontovi;
  }

  // ---------- Pregled uživo (samo širi zasloni) ----------
  function pregled() {
    el('p-izvodjac').textContent = el('izvodjac').value.trim() || 'Naziv tvog obrta';
    el('p-klijent').textContent = el('klijent').value.trim() || 'Ime klijenta';
    el('p-opis').textContent = PdfZapisnik.opisRadova(el('opis').value) || 'Što je napravljeno';
    el('p-datum').textContent = danas();
    el('p-lista').replaceChildren(...stavke().map(t => { const li = document.createElement('li'); li.textContent = t; return li; }));
  }

  // ---------- Fotografije ----------
  function dekodiraj(datoteka) {
    const url = URL.createObjectURL(datoteka), img = new Image();
    img.src = url;
    return img.decode().then(() => ({img, zatvori: () => URL.revokeObjectURL(url)}), e => { URL.revokeObjectURL(url); throw e; });
  }
  function nacrtaj(platno, izvor, sirina, visina) {
    platno.width = sirina;
    platno.height = visina;
    const c = platno.getContext('2d');
    c.fillStyle = '#FFFFFF';
    c.fillRect(0, 0, sirina, visina);
    c.drawImage(izvor, 0, 0, sirina, visina);
  }
  async function ucitajSliku(strana, datoteka) {
    const {img, zatvori} = await dekodiraj(datoteka); // preglednik sam primjenjuje EXIF zakretanje
    try {
      const k = Math.min(1, MAX_STRANICA / Math.max(img.naturalWidth, img.naturalHeight));
      const sirina = Math.max(1, Math.round(img.naturalWidth * k)), visina = Math.max(1, Math.round(img.naturalHeight * k));
      const platno = document.createElement('canvas');
      nacrtaj(platno, img, sirina, visina);
      const blob = await new Promise(r => platno.toBlob(r, 'image/jpeg', KVALITETA));
      if (!blob) throw new Error('slika');
      slike[strana] = {jpeg: new Uint8Array(await blob.arrayBuffer()), sirina, visina, oznaka: strana === 'prije' ? 'Prije' : 'Poslije'};
      for (const cilj of [el(`platno-${strana}`), el(`p-platno-${strana}`)]) nacrtaj(cilj, platno, sirina, visina);
    } finally { zatvori(); }
  }
  function osvjeziSliku(strana) {
    const ima = Boolean(slike[strana]);
    el(`okvir-${strana}`).classList.toggle('ima', ima);
    el(`p-platno-${strana}`).hidden = !ima;
    el(`p-prazno-${strana}`).hidden = ima;
  }
  for (const strana of ['prije', 'poslije']) {
    const ulaz = el(`foto-${strana}`);
    ulaz.addEventListener('change', async () => {
      const datoteka = ulaz.files[0];
      if (!datoteka) return;
      poruka('Pripremam fotografiju…');
      try {
        await ucitajSliku(strana, datoteka);
        poruka(`Fotografija „${strana}” je dodana.`);
      } catch (e) {
        poruka('Ova se datoteka ne može otvoriti kao fotografija. Odaberi JPG ili PNG.', true);
      }
      ulaz.value = '';
      osvjeziSliku(strana);
    });
    el(`ukloni-${strana}`).addEventListener('click', () => { slike[strana] = null; osvjeziSliku(strana); poruka(''); ulaz.focus(); });
  }

  // ---------- Izrada ----------
  const uDatoteku = s => s.replace(/[đĐ]/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

  el('obrazac').addEventListener('submit', async e => {
    e.preventDefault();
    const gumb = el('preuzmi');
    const prazno = ['izvodjac', 'klijent', 'opis'].find(id => !el(id).value.trim());
    for (const id of ['izvodjac', 'klijent', 'opis']) el(id).setAttribute('aria-invalid', String(id === prazno));
    if (prazno) {
      poruka({izvodjac: 'Upiši naziv svog obrta ili tvrtke.', klijent: 'Upiši ime klijenta.', opis: 'Ukratko opiši što je napravljeno.'}[prazno], true);
      el(prazno).focus();
      return;
    }
    gumb.disabled = true;
    poruka('Izrađujem PDF…');
    try {
      const bajtovi = PdfZapisnik.izradi({
        izvodjac: el('izvodjac').value, klijent: el('klijent').value, opis: el('opis').value,
        datum: danas(), lista: stavke(), slike: [slike.prije, slike.poslije]
      }, await ucitajFontove());
      if (zadnjiUrl) URL.revokeObjectURL(zadnjiUrl);
      zadnjiUrl = URL.createObjectURL(new Blob([bajtovi], {type: 'application/pdf'}));
      const veza = document.createElement('a');
      veza.href = zadnjiUrl;
      veza.download = `zapisnik-${uDatoteku(el('klijent').value) || 'radovi'}.pdf`;
      document.body.append(veza);
      veza.click();
      veza.remove();
      el('otvori').href = zadnjiUrl;
      el('nakon').hidden = false;
      el('usporedba').hidden = false;
      poruka('PDF je spreman.');
      el('usporedba-naslov').focus({preventScroll: true});
      el('usporedba').scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
    } catch (greska) {
      poruka('PDF nije izrađen. Osvježi stranicu i provjeri internetsku vezu, pa pokušaj ponovno.', true);
    }
    gumb.disabled = false;
  });

  el('obrazac').addEventListener('input', pregled);
  el('obrazac').addEventListener('focusin', () => { ucitajFontove().catch(() => {}); }, {once: true});
  pregled();
})();
