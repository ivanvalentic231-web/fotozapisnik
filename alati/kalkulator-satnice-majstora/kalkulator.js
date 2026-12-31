'use strict';
// Kalkulator satnice. Račun je odvojen od sučelja pa se provjerava u Nodeu (tests/web-alati.test.cjs).
// Iznosi za 2027.: prosječna plaća 2.166 €, Zakon o doprinosima i Zakon o porezu na dohodak (NN 142/2026).
const Satnica = (() => {
  const MARZA = 0.25;
  const PDV = 0.25;
  const PRAG = 60000; // godišnji primici: prag za paušalni obrt i za ulazak u sustav PDV-a
  const PAUSAL = [
    {do: 11300, porez: 203.4, doprinosi: 316.24},
    {do: 15300, porez: 275.4, doprinosi: 316.24},
    {do: 19900, porez: 358.2, doprinosi: 316.24},
    {do: 30600, porez: 550.8, doprinosi: 316.24},
    {do: 40000, porez: 720, doprinosi: 316.24},
    {do: 50000, porez: 1800, doprinosi: 355.78},
    {do: 60000, porez: 3240, doprinosi: 395.3}
  ];
  const OBRT_DOPRINOSI = 513.89;
  const NAJNIZA_OSNOVICA = 1407.9;
  // Uobičajeni režijski troškovi; korisnik ih mijenja u jednom iznosu.
  const REZIJE = {
    pausalni: [['knjigovodstvo', 50], ['telefon i internet', 35], ['osiguranje', 25], ['ostalo', 30]],
    obrt: [['knjigovodstvo', 110], ['telefon i internet', 35], ['osiguranje', 25], ['ostalo', 40]],
    doo: [['knjigovodstvo', 200], ['telefon i internet', 35], ['osiguranje', 40], ['ostalo', 60]]
  };
  const zbroj = lista => lista.reduce((ukupno, stavka) => ukupno + stavka[1], 0);

  function cijene({neto, fiksno, vozilo, sati}) {
    const trosak = neto + fiksno + vozilo;
    const nula = trosak / Math.max(1, sati);
    const satnica = Math.max(0, Math.ceil(nula * (1 + MARZA) - 1e-9));
    // Izlazak: jedan naplativi sat (vožnja u oba smjera i pregled kvara), zaokružen na 5 €.
    const izlazak = Math.ceil(satnica / 5) * 5;
    return {trosak, nula, satnica, izlazak, sPdv: satnica * (1 + PDV), godisnje: satnica * sati * 12};
  }

  // Mjesečna porezna osnovica potrebna za željeni neto: odbitak 600 €, stope 20 % i 30 %, prag 5.000 €.
  function osnovica(neto) {
    const iznad = Math.max(0, neto - 600);
    return iznad <= 4000 ? iznad / 0.8 : 5000 + (iznad - 4000) / 0.7;
  }

  function predlozak(vrsta, {neto, vozilo, sati}) {
    const rezije = REZIJE[vrsta];
    if (vrsta === 'pausalni') {
      let razred, fiksno;
      for (razred of PAUSAL) {
        fiksno = Math.round(razred.doprinosi + razred.porez / 12 + zbroj(rezije));
        if (cijene({neto, fiksno, vozilo, sati}).godisnje <= razred.do) break;
      }
      return {fiksno, stavke: [['doprinosi', razred.doprinosi], ['paušalni porez', razred.porez / 12], ...rezije]};
    }
    const dohodak = Math.min(neto, 600) + osnovica(neto);
    if (vrsta === 'obrt') {
      const porez = dohodak - neto;
      return {fiksno: Math.round(OBRT_DOPRINOSI + porez + zbroj(rezije)), stavke: [['doprinosi', OBRT_DOPRINOSI], ['porez na dohodak', porez], ...rezije]};
    }
    const bruto = Math.max(dohodak / 0.8, NAJNIZA_OSNOVICA);
    const davanja = bruto * 1.165 - neto;
    return {fiksno: Math.round(davanja + zbroj(rezije)), stavke: [['doprinosi i porez na plaću', davanja], ...rezije]};
  }

  return {cijene, predlozak, PRAG};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Satnica;

if (typeof document !== 'undefined') (() => {
  const el = id => document.getElementById(id);
  const cijeli = new Intl.NumberFormat('hr-HR', {maximumFractionDigits: 0, useGrouping: 'always'});
  const dvije = new Intl.NumberFormat('hr-HR', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const NAJMANJE_SATI = 20; // ispod toga satnica nema smisla (prazno ili napola upisano polje)
  const POLJA = ['neto', 'fiksno', 'vozilo', 'sati'];
  const vrste = [...document.querySelectorAll('input[name="vrsta"]')];

  const broj = id => {
    const v = Number(String(el(id).value).replace(',', '.'));
    return Number.isFinite(v) ? Math.min(Math.max(v, 0), Number(el(id).max)) : 0;
  };

  function prikazi() {
    const unos = {neto: broj('neto'), vozilo: broj('vozilo'), sati: broj('sati')};
    const imaSati = unos.sati >= NAJMANJE_SATI;
    const vrsta = (vrste.find(v => v.checked) || {}).value;
    if (vrsta) {
      const p = Satnica.predlozak(vrsta, imaSati ? unos : {...unos, sati: 105});
      el('fiksno').value = el('fiksno-klizac').value = p.fiksno;
      el('razrada').textContent = 'U iznosu: ' + p.stavke.map(([ime, iznos]) => `${ime} ${cijeli.format(iznos)} €`).join(', ') + '.';
    } else {
      el('razrada').textContent = 'Tvoj iznos. Odaberi oblik poslovanja ako želiš naš izračun.';
    }
    const r = Satnica.cijene({...unos, fiksno: broj('fiksno')});
    const ispis = (oblik, iznos, mjera) => imaSati ? oblik.format(iznos) + mjera : '–';
    el('r-satnica').textContent = ispis(cijeli, r.satnica, '');
    el('r-nula').textContent = ispis(dvije, r.nula, ' €/h');
    el('r-izlazak').textContent = ispis(cijeli, r.izlazak, ' €');
    el('r-pdv').textContent = ispis(dvije, r.sPdv, ' €/h');
    el('b-satnica').textContent = ispis(cijeli, r.satnica, ' €/h');
    el('b-izlazak').textContent = ispis(cijeli, r.izlazak, ' €');
    el('r-trosak').textContent = cijeli.format(r.trosak) + ' €';

    const poruke = [];
    if (!imaSati) poruke.push(`Upiši koliko sati mjesečno naplatiš, najmanje ${NAJMANJE_SATI}.`);
    if (imaSati && r.godisnje > Satnica.PRAG) {
      poruke.push(`Uz ovu satnicu godišnje naplatiš oko ${cijeli.format(r.godisnje)} €, više od praga od 60.000 €. ` +
        (vrsta === 'pausalni' ? 'Paušalni obrt tada više nije moguć i ulaziš u sustav PDV-a.' : 'Ulaziš u sustav PDV-a pa privatnom klijentu računaj cijenu s PDV-om.'));
    }
    if (unos.sati > 130) poruke.push('Više od 130 naplativih sati mjesečno rijetko tko radi sam. Provjeri jesi li oduzeo vožnju, ponude i nabavu.');
    el('upozorenje').textContent = poruke.join(' ');
  }

  for (const id of POLJA) {
    const polje = el(id), klizac = el(id + '-klizac');
    const promjena = izvor => {
      if (id === 'fiksno') vrste.forEach(v => { v.checked = false; });
      if (izvor === klizac) polje.value = klizac.value; else klizac.value = broj(id);
      prikazi();
    };
    klizac.addEventListener('input', () => promjena(klizac));
    polje.addEventListener('input', () => promjena(polje));
    polje.addEventListener('blur', () => { polje.value = broj(id); prikazi(); });
  }
  vrste.forEach(v => v.addEventListener('change', prikazi));
  prikazi();
})();
