// ==UserScript==
// @name         PopSauce Bot
// @namespace    popsauce-bot
// @version      1.2
// @description  Répond automatiquement à PopSauce : base de réponses locale + API IA pour les questions inconnues. Journal exportable en CSV.
// @match        https://*.jklm.fun/games/popsauce*
// @run-at       document-idle
// @sandbox      raw
// @grant        none
// ==/UserScript==

(function () {
  'use strict';
  console.log('[Bot] Script chargé dans', location.href);

  // Le script tourne directement dans la page du jeu (accès au socket).
  // Remplaçants simples des fonctions Tampermonkey :
  const PREFIXE = 'popsauceBot_';
  const GM_getValue = (k, def) => {
    try { const v = localStorage.getItem(PREFIXE + k); return v === null ? def : JSON.parse(v); }
    catch (e) { return def; }
  };
  const GM_setValue = (k, v) => {
    try { localStorage.setItem(PREFIXE + k, JSON.stringify(v)); } catch (e) { console.warn('[Bot] Stockage impossible', e); }
  };
  const GM_xmlhttpRequest = o => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), o.timeout || 8000);
    fetch(o.url, { method: o.method, headers: o.headers, body: o.data, signal: ctrl.signal })
      .then(r => r.text())
      .then(txt => { clearTimeout(t); o.onload({ responseText: txt }); })
      .catch(e => { clearTimeout(t); console.warn('[Bot] Requête échouée', e); (e.name === 'AbortError' ? o.ontimeout : o.onerror)(); });
  };
  const unsafeWindow = window;

  // ---------- Réglages ----------
  const CONFIG = {
    delaiCibleMs: 2500,      // temps de réponse visé depuis l'affichage de la question
    variationMs: 500,        // +/- aléatoire autour du délai cible
    utiliserAPI: true,       // false = base locale uniquement
    fournisseur: 'gemini',   // 'gemini' (offre gratuite) ou 'anthropic' (payant)
    modeleGemini: 'gemini-flash-lite-latest',
    modeleAnthropic: 'claude-haiku-5-5',
  };

  const W = unsafeWindow;
  // Le jeu déclare `const socket`, absent de window : on le lit par son nom.
  const getSocket = () => { try { return socket; } catch (e) { return W.socket; } }; // eslint-disable-line no-undef
  let actif = GM_getValue('actif', true);
  let base = GM_getValue('base', {});        // clé de question -> réponse
  let journal = GM_getValue('journal', []);  // une ligne par question

  let courant = null; // question en cours

  // ---------- Outils ----------
  async function sha1(buffer) {
    const h = await crypto.subtle.digest('SHA-1', buffer);
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // Les données de l'image peuvent arriver en ArrayBuffer, en tableau typé ou en Blob.
  async function octetsImage(data) {
    if (data instanceof Blob) return await data.arrayBuffer();
    if (ArrayBuffer.isView(data)) return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    return data;
  }

  async function cleQuestion(ch) {
    if (ch.image != null) return 'img:' + (await sha1(ch.image.data));
    return 'txt:' + ch.prompt + '|' + ch.text;
  }

  function versBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  function normaliser(s) {
    return (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
  }

  function sauver() {
    GM_setValue('base', base);
    GM_setValue('journal', journal);
  }

  // ---------- Appel à l'IA ----------
  function consigne(ch) {
    return `Jeu de quiz PopSauce. Question : "${ch.prompt}"` +
      (ch.text ? `\nIndice : "${ch.text}"` : '') +
      `\nRéponds UNIQUEMENT par la réponse, la plus courte possible, sans phrase ni ponctuation.`;
  }

  function demanderAIA(ch) {
    return CONFIG.fournisseur === 'gemini' ? demanderAGemini(ch) : demanderAClaude(ch);
  }

  function demanderAGemini(ch) {
    const cle = GM_getValue('cleAPI', '');
    if (!cle) return Promise.resolve(null);

    const parts = [];
    if (ch.image != null)
      parts.push({ inline_data: { mime_type: ch.image.type, data: versBase64(ch.image.data) } });
    parts.push({ text: consigne(ch) });

    return new Promise(resolve => {
      GM_xmlhttpRequest({
        method: 'POST',
        url: `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.modeleGemini}:generateContent`,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': cle },
        data: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { maxOutputTokens: 200, temperature: 0 },
        }),
        timeout: 8000,
        onload: r => {
          try {
            const j = JSON.parse(r.responseText);
            if (j.error) { console.warn('[Bot] Erreur Gemini :', j.error.message); return resolve(null); }
            const txt = j.candidates[0].content.parts.map(p => p.text || '').join('');
            resolve(txt.trim().split('\n')[0] || null);
          } catch (e) { console.warn('[Bot] Réponse Gemini illisible', e); resolve(null); }
        },
        onerror: () => resolve(null),
        ontimeout: () => resolve(null),
      });
    });
  }

  function demanderAClaude(ch) {
    const cle = GM_getValue('cleAPI', '');
    if (!cle) return Promise.resolve(null);

    const contenu = [];
    if (ch.image != null) {
      contenu.push({
        type: 'image',
        source: { type: 'base64', media_type: ch.image.type, data: versBase64(ch.image.data) },
      });
    }
    contenu.push({ type: 'text', text: consigne(ch) });

    return new Promise(resolve => {
      GM_xmlhttpRequest({
        method: 'POST',
        url: 'https://api.anthropic.com/v1/messages',
        headers: {
          'content-type': 'application/json',
          'x-api-key': cle,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        data: JSON.stringify({
          model: CONFIG.modeleAnthropic,
          max_tokens: 30,
          messages: [{ role: 'user', content: contenu }],
        }),
        timeout: 8000,
        onload: r => {
          try {
            const j = JSON.parse(r.responseText);
            if (j.error) { console.warn('[Bot] Erreur API :', j.error.message); return resolve(null); }
            resolve(j.content[0].text.trim().split('\n')[0]);
          } catch (e) { resolve(null); }
        },
        onerror: () => resolve(null),
        ontimeout: () => resolve(null),
      });
    });
  }

  // ---------- Logique du jeu ----------
  async function surNouvelleQuestion(ch) {
    const debut = performance.now();
    if (ch.image != null) ch = { ...ch, image: { ...ch.image, data: await octetsImage(ch.image.data) } };
    const cle = await cleQuestion(ch);
    courant = { cle, debut, prompt: ch.prompt, texte: ch.text || '(image)', reponse: null,
                origine: null, tempsMs: null, correct: false, timer: null };
    console.log('[Bot] Question reçue :', ch.prompt, ch.image ? '(image)' : ch.text);
    if (!actif) return;

    const q = courant;
    let reponse = base[cle] || null;
    q.origine = reponse ? 'base' : 'api';
    if (reponse) console.log('[Bot] Réponse trouvée dans la base :', reponse);
    else if (!CONFIG.utiliserAPI) console.log('[Bot] Question inconnue, API désactivée');
    else if (!GM_getValue('cleAPI', '')) console.warn('[Bot] Question inconnue et aucune clé API enregistrée (bouton « Clé API »)');
    else {
      reponse = await demanderAIA(ch);
      console.log('[Bot] Réponse de l\'IA :', reponse, `(${Math.round(performance.now() - debut)} ms)`);
    }
    if (!reponse || courant !== q) { if (q === courant) q.origine = 'aucune'; return; }

    const cible = CONFIG.delaiCibleMs + (Math.random() * 2 - 1) * CONFIG.variationMs;
    const attente = Math.max(0, cible - (performance.now() - debut));
    q.timer = setTimeout(() => {
      if (courant !== q) return;
      getSocket().emit('submitGuess', reponse);
      q.reponse = reponse;
      q.tempsMs = Math.round(performance.now() - debut);
      console.log('[Bot] Envoyé :', reponse, `après ${q.tempsMs} ms`);
      majPanneau();
    }, attente);
  }

  function surFinQuestion(res) {
    const q = courant;
    courant = null;
    if (!q) return;
    clearTimeout(q.timer);
    if (res && res.source) { // on apprend la bonne réponse
      base[q.cle] = res.source;
      console.log('[Bot] Bonne réponse apprise :', res.source);
    }
    journal.push({
      date: new Date().toISOString(),
      question: q.prompt,
      contenu: q.texte,
      reponseBot: q.reponse || '',
      bonneReponse: res ? res.source : '',
      origine: q.origine || 'désactivé',
      tempsMs: q.tempsMs ?? '',
      correct: q.correct ? 'oui' : 'non',
    });
    sauver();
    majPanneau();
  }

  function surEtatJoueur() {
    // Quand on a trouvé, le jeu masque le champ de réponse.
    const champ = document.querySelector('.bottom .joined .round.guessing');
    if (courant && courant.reponse && champ && champ.hidden) courant.correct = true;
  }

  // ---------- Export CSV ----------
  function exporterCSV() {
    const cols = ['date', 'question', 'contenu', 'reponseBot', 'bonneReponse', 'origine', 'tempsMs', 'correct'];
    const esc = v => '"' + String(v).replace(/"/g, '""') + '"';
    const csv = '\ufeff' + cols.join(';') + '\n' +
      journal.map(l => cols.map(c => esc(l[c])).join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'popsauce-journal.csv';
    a.click();
  }

  // ---------- Petit panneau de contrôle ----------
  const panneau = document.createElement('div');
  panneau.style.cssText = 'position:fixed;top:6px;right:6px;z-index:99999;background:#222c;color:#fff;' +
    'font:12px sans-serif;padding:6px 8px;border-radius:6px;display:flex;gap:6px;align-items:center';
  document.body.appendChild(panneau);

  function bouton(txt, fn) {
    const b = document.createElement('button');
    b.textContent = txt;
    b.style.cssText = 'font:12px sans-serif;cursor:pointer';
    b.onclick = e => { e.preventDefault(); fn(); };
    return b;
  }

  function majPanneau() {
    const n = journal.length;
    const ok = journal.filter(l => l.correct === 'oui').length;
    panneau.innerHTML = '';
    const info = document.createElement('span');
    info.textContent = `Bot ${actif ? 'ON' : 'OFF'} | base : ${Object.keys(base).length} | ` +
      `réussite : ${ok}/${n}`;
    panneau.append(
      info,
      bouton(actif ? 'Pause' : 'Activer', () => { actif = !actif; GM_setValue('actif', actif); majPanneau(); }),
      bouton('Clé API', () => {
        const k = prompt(`Colle ta clé API ${CONFIG.fournisseur === 'gemini' ? 'Google AI Studio' : 'Anthropic'} (laisse vide pour la retirer) :`, '');
        if (k !== null) GM_setValue('cleAPI', k.trim());
      }),
      bouton('Export CSV', exporterCSV),
      bouton('Sauver base', () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(base)], { type: 'application/json' }));
        a.download = 'popsauce-base.json';
        a.click();
      }),
      bouton('Charger base', () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json';
        input.onchange = async () => {
          try {
            const ajout = JSON.parse(await input.files[0].text());
            base = Object.assign(base, ajout);
            sauver();
            majPanneau();
          } catch (e) { alert('Fichier invalide'); }
        };
        input.click();
      }),
      bouton('Vider journal', () => { if (confirm('Effacer le journal ?')) { journal = []; sauver(); majPanneau(); } }),
    );
  }

  // ---------- Branchement sur le socket du jeu ----------
  let essais = 0;
  const attente = setInterval(() => {
    if (!getSocket()) {
      if (++essais === 20) console.warn('[Bot] Socket du jeu introuvable après 6 s');
      return;
    }
    clearInterval(attente);
    getSocket().on('startChallenge', ch => {
      surNouvelleQuestion(ch).catch(e => console.error('[Bot] Erreur sur la question :', e));
    });
    getSocket().on('endChallenge', res => {
      try { surFinQuestion(res); } catch (e) { console.error('[Bot] Erreur en fin de question :', e); }
    });
    // Script chargé en pleine question : on prend la question déjà affichée.
    try {
      const m = milestone; // eslint-disable-line no-undef
      if (m && m.name === 'round' && m.challenge) surNouvelleQuestion(m.challenge).catch(e => console.error('[Bot]', e));
    } catch (e) { /* pas de partie en cours */ }
    getSocket().on('setPlayerState', () => { setTimeout(surEtatJoueur, 0); });
    majPanneau();
    console.log('[Bot] PopSauce bot prêt.');
  }, 300);
})();
