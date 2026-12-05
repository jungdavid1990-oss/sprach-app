// Sprach-App – Kernlogik. Sätze liegen in sprachen/*.js.
'use strict';

const SPRACH_APP = {
  themen: [],          // aus sprachen/themen.js
  sprachen: {},        // code -> {code, name, stimme, zahlen, saetze}
  neueSprache(s) { this.sprachen[s.code] = s; },
};

(function () {
  const $ = (id) => document.getElementById(id);
  const SPEICHER = 'sprachapp_v1';
  const GELERNT_AB = 3;              // Kasten, ab dem ein Satz als "gelernt" zählt
  const GEWICHT = [8, 5, 3, 2, 1, 0.5]; // wie oft ein Satz je Kasten drankommt

  let zustand = laden();
  let aktuell = null;        // {id, thema, deutsch, ziel}
  let letzteId = null;
  let bewertet = false;
  let hoertZu = false;
  let stimmen = [];

  // ---------- Speichern ----------
  function laden() {
    try { return JSON.parse(localStorage.getItem(SPEICHER)) || {}; } catch { return {}; }
  }
  function sichern() {
    try { localStorage.setItem(SPEICHER, JSON.stringify(zustand)); } catch { /* egal */ }
  }
  function fortschritt(lang) {
    zustand.fortschritt = zustand.fortschritt || {};
    zustand.fortschritt[lang] = zustand.fortschritt[lang] || {};
    return zustand.fortschritt[lang];
  }

  // ---------- Satzauswahl ----------
  function saetzeListe() {
    const s = SPRACH_APP.sprachen[zustand.sprache];
    const liste = [];
    for (const t of SPRACH_APP.themen) {
      if (zustand.thema !== 'alle' && zustand.thema !== t.id) continue;
      for (const [id, deutsch] of Object.entries(t.saetze)) {
        if (s.saetze[id]) liste.push({ id, thema: t.name, deutsch, ziel: s.saetze[id] });
      }
    }
    return liste;
  }

  function naechsterSatz() {
    const liste = saetzeListe();
    if (!liste.length) return null;
    const fp = fortschritt(zustand.sprache);
    let kandidaten = liste.length > 1 ? liste.filter(x => x.id !== letzteId) : liste;
    const gewichte = kandidaten.map(x => GEWICHT[(fp[x.id] && fp[x.id].kasten) || 0]);
    let r = Math.random() * gewichte.reduce((a, b) => a + b, 0);
    for (let i = 0; i < kandidaten.length; i++) { r -= gewichte[i]; if (r <= 0) return kandidaten[i]; }
    return kandidaten[kandidaten.length - 1];
  }

  // ---------- Vergleich ----------
  function woerterVon(text) {
    return text.toLowerCase().replace(/[’'`]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  }
  function locker(w) {
    return w.normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').replace(/ß/g, 'ss');
  }

  // Vergleicht Zielsatz mit Versuch. Ergebnis: Wertung 0..1 und Farbe je Anzeige-Wort.
  function vergleichen(ziel, versuch, zahlen) {
    const anzeige = ziel.split(/\s+/).map(w => ({ text: w, tokens: woerterVon(w) }));
    const zielTok = anzeige.flatMap((a, i) => a.tokens.map(t => ({ t, i })));
    let versTok = woerterVon(versuch).map(t => (zahlen && zahlen[t]) ? woerterVon(zahlen[t]) : [t]).flat();

    // Längste gemeinsame Teilfolge (locker, ohne Akzente)
    const n = zielTok.length, m = versTok.length;
    const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        L[i][j] = locker(zielTok[i].t) === locker(versTok[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const status = new Array(n).fill('fehlt');
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (locker(zielTok[i].t) === locker(versTok[j])) {
        status[i] = zielTok[i].t === versTok[j] ? 'ok' : 'akzent'; i++; j++;
      } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
    }
    const treffer = status.filter(s => s !== 'fehlt').length;
    const wertung = (n + m) ? (2 * treffer) / (n + m) : 0;

    const farben = anzeige.map(() => null);
    zielTok.forEach((z, k) => {
      const alt = farben[z.i];
      const neu = status[k];
      farben[z.i] = (alt === 'fehlt' || neu === 'fehlt') ? 'fehlt' : (alt === 'akzent' || neu === 'akzent') ? 'akzent' : 'ok';
    });
    return { wertung, anzeige, farben, nurAkzente: status.includes('akzent') };
  }

  // ---------- Vorlesen ----------
  function stimmenLaden() {
    stimmen = speechSynthesis.getVoices();
    const s = SPRACH_APP.sprachen[zustand.sprache];
    const prefix = s.stimme.slice(0, 2);
    const passend = stimmen
      .filter(v => v.lang.toLowerCase().startsWith(prefix))
      .sort((a, b) => punkte(b, s.stimme) - punkte(a, s.stimme));
    const sel = $('wahlStimme');
    sel.innerHTML = '';
    for (const v of passend) {
      const o = document.createElement('option');
      o.value = v.name; o.textContent = v.name.replace(/^Microsoft /, '').replace(/ - .*$/, '') + ` (${v.lang})`;
      sel.appendChild(o);
    }
    const gemerkt = (zustand.stimmen || {})[zustand.sprache];
    if (gemerkt && passend.some(v => v.name === gemerkt)) sel.value = gemerkt;
    if (!passend.length) {
      const o = document.createElement('option'); o.textContent = 'keine Stimme gefunden'; sel.appendChild(o);
    }
  }
  function punkte(v, wunsch) {
    let p = 0;
    if (/Natural|Online|Neural/i.test(v.name)) p += 10;
    if (v.lang === wunsch) p += 5;
    if (!v.localService) p += 1;
    return p;
  }
  function grundTempo() { return parseFloat($('tempo').value) || 0.85; }

  // Kurzer, leiser Zweiklang bei richtiger Antwort (ohne Tondatei)
  let tonKontext = null;
  function erfolgston() {
    if (!$('tonAn').checked) return;
    try {
      tonKontext = tonKontext || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = tonKontext.currentTime;
      [[659.25, 0], [987.77, 0.12]].forEach(([freq, start]) => {
        const osz = tonKontext.createOscillator();
        const lautst = tonKontext.createGain();
        osz.type = 'sine'; osz.frequency.value = freq;
        lautst.gain.setValueAtTime(0, t0 + start);
        lautst.gain.linearRampToValueAtTime(0.12, t0 + start + 0.02);
        lautst.gain.exponentialRampToValueAtTime(0.001, t0 + start + 0.35);
        osz.connect(lautst).connect(tonKontext.destination);
        osz.start(t0 + start); osz.stop(t0 + start + 0.4);
      });
    } catch { /* kein Ton möglich */ }
  }

  function deutschZeigen(zeigen) {
    $('kDeutsch').classList.toggle('versteckt', !zeigen);
    $('btnDeutsch').hidden = zeigen || zustand.modus !== 'hoeren';
  }

  function vorlesen(text, tempo = grundTempo()) {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const s = SPRACH_APP.sprachen[zustand.sprache];
    const v = stimmen.find(x => x.name === $('wahlStimme').value);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = s.stimme;
    u.rate = tempo;
    speechSynthesis.speak(u);
  }

  // ---------- Spracherkennung ----------
  const Erkennung = window.SpeechRecognition || window.webkitSpeechRecognition;
  let erkennung = null;

  function sprechen() {
    if (!Erkennung) { hinweis('Spracherkennung geht hier nicht. Bitte die App in Microsoft Edge öffnen.'); return; }
    if (hoertZu) { erkennung && erkennung.stop(); return; }
    speechSynthesis.cancel();
    erkennung = new Erkennung();
    erkennung.lang = SPRACH_APP.sprachen[zustand.sprache].stimme;
    erkennung.interimResults = false;
    erkennung.maxAlternatives = 5;
    erkennung.onresult = (e) => {
      const alts = Array.from(e.results[0]).map(a => a.transcript);
      auswerten(alts);
    };
    erkennung.onerror = (e) => {
      const text = {
        'not-allowed': 'Mikrofon ist blockiert. Oben in der Adressleiste das Mikrofon erlauben.',
        'no-speech': 'Ich habe nichts gehört. Nochmal auf „Sprechen“ drücken.',
        'network': 'Die Spracherkennung braucht Internet.',
        'audio-capture': 'Kein Mikrofon gefunden.',
      }[e.error] || ('Fehler bei der Spracherkennung: ' + e.error);
      hinweis(text);
    };
    erkennung.onend = () => { hoertZu = false; $('btnSprechen').classList.remove('hoert'); $('btnSprechen').textContent = '🎤 Sprechen'; };
    hinweis('');
    erkennung.start();
    hoertZu = true;
    $('btnSprechen').classList.add('hoert');
    $('btnSprechen').textContent = '■ Ich höre zu …';
  }

  // ---------- Auswertung ----------
  function auswerten(versuche) {
    const s = SPRACH_APP.sprachen[zustand.sprache];
    let bestes = null, besterText = '';
    for (const v of versuche) {
      const r = vergleichen(aktuell.ziel, v, s.zahlen);
      if (!bestes || r.wertung > bestes.wertung) { bestes = r; besterText = v; }
    }
    const schreibModus = zustand.modus === 'schreiben';
    zeigeErgebnis(bestes, besterText, schreibModus);
    if (!bewertet) { einordnen(bestes.wertung); bewertet = true; }
    if (bestes.wertung >= 0.85) erfolgston();
    $('kZiel').classList.remove('versteckt');
    deutschZeigen(true);
    if (zustand.modus !== 'hoeren') { $('kZiel').textContent = aktuell.ziel; vorlesen(aktuell.ziel); }
  }

  function zeigeErgebnis(r, text, schreibModus) {
    const prozent = Math.round(r.wertung * 100);
    let urteil = prozent >= 90 ? 'Super!' : prozent >= 70 ? 'Gut, fast richtig.' : prozent >= 40 ? 'Teilweise richtig.' : 'Nochmal versuchen.';
    if (schreibModus && r.nurAkzente && prozent >= 90) urteil += ' Achte auf die Akzente (gelb).';
    $('wertung').textContent = `${prozent} % – ${urteil}`;
    const w = $('woerter'); w.innerHTML = '';
    r.anzeige.forEach((a, i) => {
      const span = document.createElement('span');
      const farbe = r.farben[i];
      if (farbe === 'akzent' && !schreibModus) span.className = 'ok';
      else if (farbe) span.className = farbe;
      span.textContent = a.text + ' ';
      w.appendChild(span);
    });
    $('verstanden').textContent = (schreibModus ? 'Geschrieben: ' : 'Verstanden: ') + (text || '–');
    $('ergebnis').hidden = false;
  }

  // Lernkasten: gut gesagt -> eins hoch, schlecht -> eins runter
  function einordnen(wertung) {
    const fp = fortschritt(zustand.sprache);
    const e = fp[aktuell.id] || { kasten: 0, versuche: 0 };
    e.versuche++;
    if (wertung >= 0.85) e.kasten = Math.min(5, e.kasten + 1);
    else if (wertung < 0.6) e.kasten = Math.max(0, e.kasten - 1);
    e.zuletzt = Date.now();
    fp[aktuell.id] = e;
    sichern();
    standZeigen();
  }

  // ---------- Anzeige ----------
  function karteZeigen() {
    aktuell = naechsterSatz();
    bewertet = false;
    $('ergebnis').hidden = true;
    $('eingabe').value = '';
    hinweis('');
    const k = $('karte');
    k.className = 'karte modus-' + zustand.modus;
    if (!aktuell) { $('kZiel').textContent = 'Keine Sätze für diese Auswahl.'; $('kDeutsch').textContent = ''; return; }
    letzteId = aktuell.id;
    $('kThema').textContent = aktuell.thema;
    $('kDeutsch').textContent = aktuell.deutsch;
    const hoeren = zustand.modus === 'hoeren';
    $('kZiel').textContent = hoeren ? aktuell.ziel : '';
    $('kZiel').classList.toggle('versteckt', hoeren && $('textVerstecken').checked);
    deutschZeigen(!hoeren || $('deutschSofort').checked);
    $('bereichSchreiben').hidden = zustand.modus !== 'schreiben';
    $('btnSprechen').hidden = zustand.modus === 'schreiben';
    $('btnHoeren').hidden = !hoeren;
    $('btnLangsam').hidden = !hoeren;
    $('textVerstecken').parentElement.hidden = !hoeren;
    $('deutschSofort').parentElement.hidden = !hoeren;
    if (hoeren) setTimeout(() => vorlesen(aktuell.ziel), 250);
    if (zustand.modus === 'schreiben') $('eingabe').focus();
  }

  function standZeigen() {
    const fp = fortschritt(zustand.sprache);
    const s = SPRACH_APP.sprachen[zustand.sprache];
    const box = $('stand'); box.innerHTML = '';
    for (const t of SPRACH_APP.themen) {
      const ids = Object.keys(t.saetze).filter(id => s.saetze[id]);
      const gelernt = ids.filter(id => fp[id] && fp[id].kasten >= GELERNT_AB).length;
      const d = document.createElement('div');
      d.innerHTML = `<strong>${t.name}</strong>: ${gelernt} von ${ids.length} gelernt<div class="balken"><span style="width:${ids.length ? 100 * gelernt / ids.length : 0}%"></span></div>`;
      box.appendChild(d);
    }
  }

  function hinweis(t) { $('hinweis').textContent = t; }

  function auswahlFuellen() {
    const ws = $('wahlSprache');
    for (const s of Object.values(SPRACH_APP.sprachen)) {
      const o = document.createElement('option'); o.value = s.code; o.textContent = s.name; ws.appendChild(o);
    }
    const wt = $('wahlThema');
    wt.innerHTML = '<option value="alle">Alle Themen</option>';
    for (const t of SPRACH_APP.themen) {
      const o = document.createElement('option'); o.value = t.id; o.textContent = t.name; wt.appendChild(o);
    }
    if (!SPRACH_APP.sprachen[zustand.sprache]) zustand.sprache = Object.keys(SPRACH_APP.sprachen)[0];
    zustand.thema = zustand.thema || 'alle';
    zustand.modus = zustand.modus || 'hoeren';
    ws.value = zustand.sprache; wt.value = zustand.thema; $('wahlModus').value = zustand.modus;
    $('textVerstecken').checked = !!zustand.textVerstecken;
    $('deutschSofort').checked = !!zustand.deutschSofort;
    $('tonAn').checked = zustand.tonAn !== false;
    $('tempo').value = zustand.tempo || 0.85;
    $('tempoWert').textContent = Math.round($('tempo').value * 100) + ' %';
  }

  // ---------- Start ----------
  document.addEventListener('DOMContentLoaded', () => {
    auswahlFuellen();
    stimmenLaden();
    speechSynthesis.onvoiceschanged = stimmenLaden;

    $('wahlSprache').onchange = (e) => { zustand.sprache = e.target.value; sichern(); stimmenLaden(); standZeigen(); karteZeigen(); };
    $('wahlThema').onchange = (e) => { zustand.thema = e.target.value; sichern(); karteZeigen(); };
    $('wahlModus').onchange = (e) => { zustand.modus = e.target.value; sichern(); karteZeigen(); };
    $('wahlStimme').onchange = (e) => {
      zustand.stimmen = zustand.stimmen || {}; zustand.stimmen[zustand.sprache] = e.target.value; sichern();
      if (aktuell) vorlesen(aktuell.ziel);
    };
    $('textVerstecken').onchange = (e) => {
      zustand.textVerstecken = e.target.checked; sichern();
      if (!bewertet) $('kZiel').classList.toggle('versteckt', e.target.checked);
    };
    $('deutschSofort').onchange = (e) => {
      zustand.deutschSofort = e.target.checked; sichern();
      if (!bewertet) deutschZeigen(e.target.checked);
    };
    $('btnDeutsch').onclick = () => deutschZeigen(true);
    $('tonAn').onchange = (e) => { zustand.tonAn = e.target.checked; sichern(); if (e.target.checked) erfolgston(); };
    $('tempo').oninput = (e) => { $('tempoWert').textContent = Math.round(e.target.value * 100) + ' %'; };
    $('tempo').onchange = (e) => { zustand.tempo = parseFloat(e.target.value); sichern(); if (aktuell) vorlesen(aktuell.ziel); };
    $('btnHoeren').onclick = () => aktuell && vorlesen(aktuell.ziel);
    $('btnLangsam').onclick = () => aktuell && vorlesen(aktuell.ziel, grundTempo() * 0.75);
    $('btnSprechen').onclick = sprechen;
    $('btnPruefen').onclick = () => { if (aktuell && $('eingabe').value.trim()) auswerten([$('eingabe').value]); };
    $('eingabe').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (bewertet) karteZeigen(); else $('btnPruefen').click(); } };
    $('btnWeiter').onclick = karteZeigen;

    document.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (e.code === 'Space') { e.preventDefault(); if (zustand.modus !== 'schreiben') sprechen(); }
      else if (e.key === 'Enter') { e.preventDefault(); karteZeigen(); }
      else if (e.key === 'a' && zustand.modus === 'hoeren') vorlesen(aktuell.ziel);
      else if (e.key === 'l' && zustand.modus === 'hoeren') vorlesen(aktuell.ziel, grundTempo() * 0.75);
    });

    standZeigen();
    karteZeigen();
  });

  window.SPRACH_APP_TEST = { vergleichen }; // für Tests

  // Installierbar + offline (nur über http/https)
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
