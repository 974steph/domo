"use strict";

// Tableau de bord du poêle : lit data/poele.json (produit par l'historian) et trace des graphiques SVG.
// Réserve de pellets, indicateurs, sacs par semaine et par mois, température du salon avec les marches
// du poêle, pleins, marches.
(function () {
  const REFRESH_MS = 5 * 60 * 1000;
  const SVG = "http://www.w3.org/2000/svg";
  const MARGE = { haut: 18, droite: 12, bas: 26, gauche: 40 };
  const HAUTEUR_SERIE = 260;
  const NIVEAUX = ["niveau1", "niveau2", "niveau3", "niveau4", "niveau5"];
  const HORS_PUISSANCE = "hors";

  const el = {
    message: document.getElementById("message"),
    contenu: document.getElementById("reserve-contenu"),
    restant: document.getElementById("restant"),
    restantUnite: document.getElementById("restant-unite"),
    restantTexte: document.getElementById("restant-texte"),
    jauge: document.getElementById("jauge"),
    jaugePlein: document.getElementById("jauge-plein"),
    jaugeLegende: document.getElementById("jauge-legende"),
    temps: document.getElementById("temps"),
    tempsJauge: document.getElementById("temps-jauge"),
    tempsPlein: document.getElementById("temps-plein"),
    tempsFin: document.getElementById("temps-fin"),
    kpi: document.getElementById("kpi"),
    kpiNote: document.getElementById("kpi-note"),
    periodes: document.getElementById("periodes"),
    serie: document.getElementById("serie"),
    pleins: document.getElementById("pleins"),
    pleinsLegende: document.getElementById("pleins-legende"),
    marches: document.querySelector("#marches tbody"),
    sacsNote: document.getElementById("sacs-note"),
    sacsSemaines: document.querySelector("#sacs-semaines tbody"),
    sacsMois: document.querySelector("#sacs-mois tbody"),
    infobulle: document.getElementById("infobulle"),
  };

  const etat = { donnees: null, jours: 3 };

  // ------------------------------------------------------------------ utilitaires

  function nombre(valeur, decimales) {
    if (valeur == null) return "–";
    return valeur.toLocaleString("fr-FR", { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
  }

  function date(iso, avecHeure) {
    const options = { day: "numeric", month: "short" };
    if (avecHeure) { options.hour = "2-digit"; options.minute = "2-digit"; }
    return new Date(iso).toLocaleString("fr-FR", options);
  }

  function jourSemaine(moment) {
    return moment.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" });
  }

  function heure(moment) {
    return moment.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  }

  function duree(heures) {
    const minutes = Math.round(heures * 60);
    return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
  }

  function creer(nom, attributs, parent) {
    const noeud = document.createElementNS(SVG, nom);
    for (const cle in attributs || {}) noeud.setAttribute(cle, attributs[cle]);
    if (parent) parent.appendChild(noeud);
    return noeud;
  }

  function texte(parent, x, y, contenu, attributs) {
    const noeud = creer("text", Object.assign({ x, y }, attributs), parent);
    noeud.textContent = contenu;
    return noeud;
  }

  // Graduations « rondes » : quatre à six traits entre min et max.
  function graduations(min, max) {
    const ecart = Math.max(max - min, 1);
    const brut = ecart / 4;
    const puissance = Math.pow(10, Math.floor(Math.log10(brut)));
    const pas = [1, 2, 5, 10].map((m) => m * puissance).find((p) => p >= brut);
    const debut = Math.floor(min / pas) * pas;
    const valeurs = [];
    for (let v = debut; v <= max + pas / 2; v += pas) valeurs.push(Math.round(v * 100) / 100);
    return valeurs;
  }

  // ------------------------------------------------------------------ infobulle

  function montrerInfobulle(evenement, tete, lignes) {
    const bulle = el.infobulle;
    bulle.replaceChildren();
    const entete = document.createElement("div");
    entete.className = "tete";
    entete.textContent = tete;
    bulle.appendChild(entete);
    for (const ligne of lignes) {
      const rang = document.createElement("div");
      rang.className = "ligne";
      if (ligne.couleur) {
        const cle = document.createElement("i");
        cle.className = "cle";
        cle.style.background = ligne.couleur;
        rang.appendChild(cle);
      }
      const nom = document.createElement("span");
      nom.textContent = ligne.nom;
      const valeur = document.createElement("b");
      valeur.textContent = ligne.valeur;
      rang.append(nom, valeur);
      bulle.appendChild(rang);
    }
    bulle.hidden = false;
    const largeur = bulle.offsetWidth;
    const hauteur = bulle.offsetHeight;
    let x = evenement.clientX + 14;
    if (x + largeur > window.innerWidth - 8) x = evenement.clientX - largeur - 14;
    let y = evenement.clientY - hauteur - 10;
    if (y < 8) y = evenement.clientY + 16;
    bulle.style.left = `${Math.max(8, x)}px`;
    bulle.style.top = `${y}px`;
  }

  function cacherInfobulle() { el.infobulle.hidden = true; }

  // ------------------------------------------------------------------ réserve de pellets

  function dessinerReserve(donnees) {
    const actuel = donnees.actuel;
    if (!actuel) {
      el.message.textContent = "Pas encore de rechargement signalé : publiez-en un sur poele/rechargement/set.";
      el.message.hidden = false;
      el.contenu.hidden = true;
      return;
    }
    el.message.hidden = true;
    el.contenu.hidden = false;
    dessinerTemps(actuel);
    const depuis = `${nombre(actuel.heures_depuis, 0)} h de marche depuis le plein`
      + (actuel.allumages_depuis != null ? `, ${actuel.allumages_depuis} allumage${actuel.allumages_depuis > 1 ? "s" : ""}` : "");
    if (actuel.restant_h == null) {
      el.restant.textContent = nombre(actuel.heures_depuis, 0);
      el.restantUnite.textContent = "h de marche depuis le rechargement";
      el.restantTexte.textContent = "Durée d'un plein inconnue : elle apparaîtra au prochain rechargement.";
      el.jauge.hidden = true;
      el.jaugeLegende.textContent = depuis;
      return;
    }
    el.restant.textContent = `≈ ${nombre(actuel.restant_h, 0)}`;
    el.restantUnite.textContent = "h de marche restantes";
    el.restantTexte.textContent = actuel.jours_restants == null ? "" : `soit environ ${nombre(actuel.jours_restants, 1)} jour${actuel.jours_restants >= 2 ? "s" : ""}`;
    const part = Math.min(1, Math.max(0, actuel.restant_h / actuel.plein_tenu_heures));
    el.jauge.hidden = false;
    el.jauge.setAttribute("aria-label", `Il reste environ ${Math.round(part * 100)} % d'un plein`);
    el.jaugePlein.style.width = `${Math.round(part * 100)}%`;
    el.jaugePlein.classList.toggle("bas", actuel.restant_h <= 2);
    el.jaugeLegende.textContent = `${depuis} · un plein tient ${nombre(actuel.plein_tenu_heures, 0)} h`;
  }

  // Durée prévue du sac en cours, en jours : du plein au bac vide estimé (null sans estimation).
  function dureeSacEnCours(actuel) {
    if (!actuel || !actuel.epuisement) return null;
    return (new Date(actuel.epuisement).getTime() - new Date(actuel.depuis).getTime()) / (24 * 3600 * 1000);
  }

  // Temps restant avant le bac vide : une jauge qui se vide, pleine au rechargement, vide à l'épuisement estimé.
  function dessinerTemps(actuel) {
    const debut = new Date(actuel.depuis).getTime();
    const fin = actuel.epuisement ? new Date(actuel.epuisement).getTime() : null;
    if (fin == null || fin <= debut) {
      el.temps.hidden = true;
      return;
    }
    const part = Math.min(1, Math.max(0, (fin - Date.now()) / (fin - debut)));
    el.temps.hidden = false;
    el.tempsJauge.setAttribute("aria-label", `Temps restant avant le bac vide : environ ${Math.round(part * 100)} %`);
    el.tempsPlein.style.width = `${Math.round(part * 100)}%`;
    el.tempsFin.textContent = date(actuel.epuisement, true);
  }

  // ------------------------------------------------------------------ indicateurs

  function verdictConfort(pct) {
    if (pct >= 95) return "😄";
    if (pct >= 75) return "🙂";
    if (pct >= 50) return "😐";
    return "🥶";
  }

  // Prochain démarrage : [heure, jour] (« aujourd'hui », « demain » ou la date), « En marche », ou null.
  function prochainDemarrage(demarrage) {
    if (!demarrage) return [null, ""];
    if (demarrage.en_marche) return ["En marche", ""];
    if (!demarrage.prevu) return [null, ""];
    const moment = new Date(demarrage.prevu);
    const jours = Math.round((new Date(moment).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / (24 * 3600 * 1000));
    const jour = jours <= 0 ? "aujourd'hui" : jours === 1 ? "demain" : date(demarrage.prevu);
    return [heure(moment), jour];
  }

  function dessinerIndicateurs(donnees) {
    const kpi = donnees.kpi;
    const [demarrage, jourDemarrage] = prochainDemarrage(donnees.demarrage);
    const definitions = [
      ["Prochain démarrage", demarrage, 0, jourDemarrage, "Heure à laquelle le service allumera le poêle si le salon refroidit au rythme prévu (refroidissement_prevision de poele.yaml), préchauffe comprise : une estimation, recalculée chaque minute."],
      ["Autonomie d'un plein", kpi.autonomie_h, 1, "h de marche", "Heures de marche entre deux rechargements."],
      ["Consommation", kpi.kg_par_jour, 1, "kg par jour", "Quantité ajoutée au rechargement ÷ jours écoulés."],
      ["Durée d'un sac, moyenne", kpi.jours_par_sac, 1, "jours", "Jours écoulés entre deux rechargements (moyenne des derniers pleins)."],
      ["Durée d'un sac, sac en cours", dureeSacEnCours(donnees.actuel), 1, "jours", "Du dernier rechargement au bac vide estimé (heures de marche restantes au rythme des 7 derniers jours).", true],
      ["Sacs par semaine, 7 derniers jours", kpi.sacs_par_semaine, 1, "sacs", "Rythme des 7 derniers jours (heures de marche × kg par heure ÷ sac).", true],
      ["Par heure de marche", kpi.kg_par_h, 2, "kg/h", "Trop fort si le bac n'était pas vide avant le rechargement."],
      ["Pour monter d'un degré", kpi.kg_par_degre, 2, "kg/°C", "kg par heure ÷ (montée + déperdition) : ordre de grandeur, à confirmer avec la température extérieure.", true],
      ["Allumages", kpi.allumages_par_jour, 1, "par jour", "Moyenne sur 7 jours."],
      ["Coût d'un allumage", kpi.cout_allumage_h, 2, "h de compteur", "Heures du compteur hors niveaux de puissance, par allumage (allumage et arrêt ensemble)."],
      ["Phase d'allumage", kpi.allumage_min, 0, "min", "Durée moyenne de l'allumage : le poêle consomme des pellets sans chauffer la pièce."],
      ["Phase d'arrêt", kpi.arret_min, 0, "min", "Durée moyenne de l'arrêt : plus de pellets amenés, le foyer chauffe encore."],
      ["Marches courtes", kpi.marches_courtes_pct, 0, "% (moins d'1 h)", "Part des marches de moins d'une heure sur 7 jours."],
      ["Confort", kpi.confort_1h_pct == null ? null : verdictConfort(kpi.confort_1h_pct), 0, "", `${kpi.confort_1h_pct == null ? "" : `${kpi.confort_1h_pct} % de la dernière heure. `}Part du temps où le salon atteint 19 °C (20 °C de 18 h à 22 h 30). 😄 95 % et plus ; 🙂 75 à 95 ; 😐 50 à 75 ; 🥶 moins de 50.`],
      ["Niveau 1", kpi.part_niveau1 == null ? null : kpi.part_niveau1 * 100, 0, "% des heures", "Part des heures de marche au niveau de puissance le plus bas."],
      ["Montée", kpi.montee_c_h, 1, "°C/h", "Gain du salon pendant la première heure de marche."],
      ["Déperdition", kpi.deperdition_c_h, 2, "°C/h", "Baisse du salon quand le poêle est éteint depuis plusieurs heures."],
    ];
    el.kpi.replaceChildren();
    for (const [nom, valeur, decimales, unite, aide, estime] of definitions) {
      const bloc = document.createElement("div");
      if (estime) bloc.className = "estimation";
      bloc.title = aide;
      const dt = document.createElement("dt");
      dt.textContent = nom;
      const dd = document.createElement("dd");
      dd.textContent = typeof valeur === "string" ? valeur : nombre(valeur, decimales);
      if (typeof valeur === "string" && /\p{Extended_Pictographic}/u.test(valeur)) dd.className = "emoticone";
      else if (valeur != null && unite) {
        const petit = document.createElement("small");
        petit.textContent = unite;
        dd.appendChild(petit);
      }
      bloc.append(dt, dd);
      el.kpi.appendChild(bloc);
    }
    const nbPleins = kpi.pleins_pris_en_compte;
    el.kpiNote.textContent = nbPleins
      ? `Les valeurs « par plein » reposent sur ${nbPleins} plein${nbPleins > 1 ? "s" : ""} complet${nbPleins > 1 ? "s" : ""}.`
      : "Les valeurs « par plein » apparaîtront au deuxième rechargement signalé.";
  }

  // ------------------------------------------------------------------ température du salon et marches

  function dessinerSerie(donnees) {
    const serie = donnees.serie;
    el.serie.replaceChildren();
    if (!serie || !serie.salon.length) return;
    const pas = serie.pas_min * 60 * 1000;
    const debutSerie = new Date(serie.debut).getTime();
    const total = serie.salon.length;
    const fin = debutSerie + total * pas;
    const jours = etat.jours;
    const premier = Math.max(0, total - Math.round((jours * 24 * 60) / serie.pas_min));
    const t0 = debutSerie + premier * pas;
    const largeur = Math.max(320, el.serie.clientWidth);
    const hauteur = HAUTEUR_SERIE;
    const zone = { x0: MARGE.gauche, x1: largeur - MARGE.droite, y0: MARGE.haut, y1: hauteur - MARGE.bas };

    const valeurs = [];
    for (let i = premier; i < total; i++) {
      if (serie.salon[i] != null) valeurs.push(serie.salon[i]);
      if (serie.consigne[i] != null) valeurs.push(serie.consigne[i]);
    }
    if (!valeurs.length) { el.serie.textContent = "Aucune mesure sur cette période."; return; }
    const ticks = graduations(Math.floor(Math.min(...valeurs) - 0.5), Math.ceil(Math.max(...valeurs) + 0.5));
    const ymin = ticks[0];
    const ymax = ticks[ticks.length - 1];
    const x = (t) => zone.x0 + ((t - t0) / (fin - t0)) * (zone.x1 - zone.x0);
    const y = (v) => zone.y1 - ((v - ymin) / (ymax - ymin)) * (zone.y1 - zone.y0);

    const svg = creer("svg", { viewBox: `0 0 ${largeur} ${hauteur}`, role: "img", tabindex: "0",
      "aria-label": `Température du salon et marches du poêle sur ${jours} jour${jours > 1 ? "s" : ""}` }, el.serie);

    for (const v of ticks) {
      creer("line", { class: "grille", x1: zone.x0, x2: zone.x1, y1: y(v), y2: y(v) }, svg);
      texte(svg, zone.x0 - 6, y(v) + 4, nombre(v, 0), { "text-anchor": "end" });
    }

    // Marches du poêle : une bande par suite de tranches « en marche ».
    let debutBande = null;
    for (let i = premier; i <= total; i++) {
      const allume = i < total && serie.poele[i] === 1;
      if (allume && debutBande === null) debutBande = i;
      if (!allume && debutBande !== null) {
        const gauche = x(debutSerie + debutBande * pas);
        creer("rect", { class: "bande", x: gauche, y: zone.y0, width: Math.max(1, x(debutSerie + i * pas) - gauche), height: zone.y1 - zone.y0 }, svg);
        debutBande = null;
      }
    }

    // Axe du temps : toutes les 6 h sur 24 h, sinon un libellé par jour centré sur sa partie visible.
    if (jours === 1) {
      const premierRepere = new Date(t0);
      premierRepere.setMinutes(0, 0, 0);
      premierRepere.setHours(Math.ceil(premierRepere.getHours() / 6) * 6);
      for (let t = premierRepere.getTime(); t <= fin; t += 6 * 3600 * 1000) {
        texte(svg, x(t), hauteur - 8, heure(new Date(t)), { "text-anchor": "middle" });
      }
    } else {
      const jour = new Date(t0);
      jour.setHours(0, 0, 0, 0);
      while (jour.getTime() < fin) {
        const debutJour = jour.getTime();
        const suivant = new Date(jour);
        suivant.setDate(suivant.getDate() + 1);
        const gauche = x(Math.max(debutJour, t0));
        const droite = x(Math.min(suivant.getTime(), fin));
        if (debutJour >= t0) creer("line", { class: "jour", x1: gauche, x2: gauche, y1: zone.y0, y2: zone.y1 }, svg);
        if (droite - gauche >= 40) texte(svg, (gauche + droite) / 2, hauteur - 8, jourSemaine(jour), { "text-anchor": "middle" });
        jour.setTime(suivant.getTime());
      }
    }

    // Consigne planifiée : en escalier.
    let trace = "";
    let precedent = null;
    for (let i = premier; i < total; i++) {
      const v = serie.consigne[i];
      if (v == null) { precedent = null; continue; }
      const gauche = x(debutSerie + i * pas);
      const droite = x(debutSerie + (i + 1) * pas);
      trace += precedent === null ? `M${gauche},${y(v)}` : (precedent === v ? "" : `V${y(v)}`);
      trace += `H${droite}`;
      precedent = v;
    }
    if (trace) creer("path", { class: "consigne", d: trace }, svg);

    // Température du salon : une courbe, des trous là où il n'y a pas de mesure.
    let courbe = "";
    let enCours = false;
    for (let i = premier; i < total; i++) {
      const v = serie.salon[i];
      if (v == null) { enCours = false; continue; }
      const px = x(debutSerie + (i + 0.5) * pas);
      courbe += `${enCours ? "L" : "M"}${px},${y(v)}`;
      enCours = true;
    }
    if (courbe) creer("path", { class: "courbe", d: courbe }, svg);

    // Rechargements.
    for (const recharge of donnees.recharges || []) {
      const t = new Date(recharge.date).getTime();
      if (t < t0 || t > fin) continue;
      creer("line", { class: "recharge", x1: x(t), x2: x(t), y1: zone.y0, y2: zone.y1 }, svg);
      texte(svg, x(t) + 4, zone.y0 + 10, recharge.kg ? `${nombre(recharge.kg, 0)} kg` : "plein", { class: "recharge-texte" });
    }

    // Survol : un repère vertical qui suit la tranche la plus proche, et une infobulle.
    const repere = creer("line", { class: "repere", y1: zone.y0, y2: zone.y1, visibility: "hidden" }, svg);
    const point = creer("circle", { class: "point", r: 4, visibility: "hidden" }, svg);
    let index = total - 1;

    function afficher(i, evenement) {
      i = Math.min(total - 1, Math.max(premier, i));
      index = i;
      const milieu = debutSerie + (i + 0.5) * pas;
      repere.setAttribute("x1", x(milieu));
      repere.setAttribute("x2", x(milieu));
      repere.setAttribute("visibility", "visible");
      const v = serie.salon[i];
      if (v != null) {
        point.setAttribute("cx", x(milieu));
        point.setAttribute("cy", y(v));
        point.setAttribute("visibility", "visible");
      } else {
        point.setAttribute("visibility", "hidden");
      }
      const lignes = [
        { nom: "Salon", valeur: v == null ? "–" : `${nombre(v, 1)} °C`, couleur: "var(--accent)" },
        { nom: "Consigne", valeur: serie.consigne[i] == null ? "–" : `${nombre(serie.consigne[i], 0)} °C`, couleur: "var(--consigne)" },
        { nom: "Poêle", valeur: serie.poele[i] === 1 ? "en marche" : "arrêté", couleur: "var(--poele)" },
      ];
      const moment = new Date(debutSerie + i * pas);
      const position = evenement || { clientX: svg.getBoundingClientRect().left + x(milieu), clientY: svg.getBoundingClientRect().top + zone.y0 + 40 };
      montrerInfobulle(position, `${jourSemaine(moment)} ${heure(moment)}`, lignes);
    }

    function masquer() {
      repere.setAttribute("visibility", "hidden");
      point.setAttribute("visibility", "hidden");
      cacherInfobulle();
    }

    svg.addEventListener("pointermove", (evenement) => {
      const boite = svg.getBoundingClientRect();
      const px = ((evenement.clientX - boite.left) / boite.width) * largeur;
      const t = t0 + ((px - zone.x0) / (zone.x1 - zone.x0)) * (fin - t0);
      afficher(Math.floor((t - debutSerie) / pas), evenement);
    });
    svg.addEventListener("pointerleave", masquer);
    svg.addEventListener("blur", masquer);
    svg.addEventListener("keydown", (evenement) => {
      if (evenement.key === "ArrowLeft") { afficher(index - 1); evenement.preventDefault(); }
      else if (evenement.key === "ArrowRight") { afficher(index + 1); evenement.preventDefault(); }
      else if (evenement.key === "Escape") masquer();
    });
  }

  // ------------------------------------------------------------------ pleins

  function segmentsDuPlein(plein) {
    const parNiveau = plein.par_puissance_h;
    if (!parNiveau) return [{ cle: HORS_PUISSANCE, nom: "Total", heures: plein.heures_marche }];
    const segments = parNiveau.map((h, i) => ({ cle: NIVEAUX[i], nom: `Niveau ${i + 1}`, heures: h || 0 }));
    const hors = plein.hors_puissance_h || 0;
    if (plein.allumage_h != null && plein.arret_h != null) {
      // L'allumage consomme sans chauffer ; à l'arrêt, le foyer chauffe encore : deux conséquences distinctes.
      segments.push({ cle: "allumage", nom: "Allumage", heures: plein.allumage_h, decimales: 1 });
      segments.push({ cle: "arret", nom: "Arrêt", heures: plein.arret_h, decimales: 1 });
      const reste = hors - plein.allumage_h - plein.arret_h;
      if (reste > 0.05) segments.push({ cle: HORS_PUISSANCE, nom: "Autre hors niveaux", heures: reste, decimales: 1 });
    } else if (hors > 0) {
      segments.push({ cle: HORS_PUISSANCE, nom: "Allumage et arrêt", heures: hors, decimales: 1 });
    }
    return segments.filter((segment) => segment.heures > 0);
  }

  // Un segment carré à gauche (la ligne de base), arrondi à droite quand il termine la barre.
  function formeSegment(x, y, largeur, hauteur, rayon) {
    const r = Math.min(rayon, largeur / 2);
    if (r === 0) return `M${x},${y}h${largeur}v${hauteur}h${-largeur}z`;
    return `M${x},${y}h${largeur - r}a${r},${r} 0 0 1 ${r},${r}v${hauteur - 2 * r}a${r},${r} 0 0 1 ${-r},${r}h${-(largeur - r)}z`;
  }

  function dessinerPleins(donnees) {
    const pleins = donnees.pleins || [];
    el.pleins.replaceChildren();
    el.pleinsLegende.replaceChildren();
    if (!pleins.length) {
      el.pleins.textContent = "Aucun plein complet pour l'instant.";
      return;
    }
    const largeur = Math.max(320, el.pleins.clientWidth);
    const epaisseur = 24;
    const ligne = 56;
    const droite = 110;
    const hauteur = pleins.length * ligne + 4;
    const maximum = Math.max(...pleins.map((plein) => plein.heures_marche));
    const echelle = (largeur - droite) / maximum;
    const svg = creer("svg", { viewBox: `0 0 ${largeur} ${hauteur}`, role: "img",
      "aria-label": "Heures de marche de chaque plein, par niveau de puissance" }, el.pleins);

    pleins.forEach((plein, rang) => {
      const haut = rang * ligne + 22;
      texte(svg, 0, haut - 7, `${date(plein.debut, false)} → ${date(plein.fin, false)}`, { class: "rang-texte" });
      let position = 0;
      const segments = segmentsDuPlein(plein);
      segments.forEach((segment, i) => {
        const w = Math.max(1, segment.heures * echelle - 2);
        const dernier = i === segments.length - 1;
        const forme = creer("path", { class: "segment", d: formeSegment(position, haut, w, epaisseur, dernier ? 4 : 0), tabindex: "0" }, svg);
        forme.style.fill = `var(--${segment.cle})`;
        const lignes = [{ nom: segment.nom, valeur: `${nombre(segment.heures, segment.decimales || 0)} h`, couleur: `var(--${segment.cle})` }];
        const survol = (evenement) => montrerInfobulle(evenement, `${date(plein.debut, false)} → ${date(plein.fin, false)}`, lignes);
        forme.addEventListener("pointermove", survol);
        forme.addEventListener("pointerleave", cacherInfobulle);
        forme.addEventListener("focus", () => {
          const boite = forme.getBoundingClientRect();
          survol({ clientX: boite.left + boite.width / 2, clientY: boite.top });
        });
        forme.addEventListener("blur", cacherInfobulle);
        position += segment.heures * echelle;
      });
      const resume = `${nombre(plein.heures_marche, 0)} h` + (plein.kg ? ` · ${nombre(plein.kg, 0)} kg` : "");
      texte(svg, position + 8, haut + 16, resume, { class: "rang-valeur" });
    });

    // Légende : les couleurs réellement tracées, dans l'ordre des niveaux puis des phases.
    const vus = new Map();
    for (const plein of pleins) {
      for (const segment of segmentsDuPlein(plein)) vus.set(`${segment.cle}|${segment.nom}`, segment);
    }
    const ordre = [...NIVEAUX, "allumage", "arret", HORS_PUISSANCE];
    const entrees = [...vus.values()].sort((a, b) => ordre.indexOf(a.cle) - ordre.indexOf(b.cle));
    for (const segment of entrees) {
      const entree = document.createElement("span");
      const cleCouleur = document.createElement("i");
      cleCouleur.className = "cle-niveau";
      cleCouleur.style.background = `var(--${segment.cle})`;
      entree.append(cleCouleur, segment.nom);
      el.pleinsLegende.appendChild(entree);
    }
  }

  // ------------------------------------------------------------------ sacs par semaine et par mois

  function libelleSemaine(debut) {
    return new Date(`${debut}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  }

  function libelleMois(debut) {
    return new Date(`${debut}-15T12:00:00`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  }

  function ecart(pourcent) {
    if (pourcent == null) return "–";
    return `${pourcent > 0 ? "+" : pourcent < 0 ? "−" : ""}${Math.abs(pourcent)} %`;
  }

  function remplirSacs(corps, periodes, libelle) {
    corps.replaceChildren();
    for (const periode of periodes.slice().reverse()) {
      const ligne = corps.insertRow();
      if (periode.en_cours) ligne.classList.add("partielle");
      const cellules = [
        libelle(periode.debut),
        periode.heures == null ? "–" : `${nombre(periode.heures, 0)} h`,
        nombre(periode.sacs_estimes, 1),
        nombre(periode.sacs_recharges, 1),
        ecart(periode.variation_pct),
      ];
      cellules.forEach((contenu, i) => {
        const cellule = ligne.insertCell();
        cellule.textContent = contenu;
        if (i > 0) cellule.className = "num";
      });
    }
  }

  function dessinerSacs(donnees) {
    const sacs = donnees.sacs;
    if (!sacs) return;
    el.sacsNote.textContent = `Un sac = ${nombre(sacs.sac_kg, 0)} kg (la quantité de chaque rechargement signalé).`;
    remplirSacs(el.sacsSemaines, sacs.semaines || [], libelleSemaine);
    remplirSacs(el.sacsMois, sacs.mois || [], libelleMois);
  }

  // ------------------------------------------------------------------ marches

  function dessinerMarches(donnees) {
    el.marches.replaceChildren();
    const marches = (donnees.marches || []).slice().reverse();
    if (!marches.length) {
      const ligne = el.marches.insertRow();
      const cellule = ligne.insertCell();
      cellule.colSpan = 6;
      cellule.textContent = "Aucune marche enregistrée.";
      return;
    }
    for (const marche of marches) {
      const ligne = el.marches.insertRow();
      if (marche.courte) ligne.classList.add("courte");
      if (marche.fin == null) ligne.classList.add("en-cours");
      const cellules = [
        date(marche.debut, true),
        duree(marche.duree_h),
        marche.salon_debut == null ? "–" : `${nombre(marche.salon_debut, 1)} °C`,
        marche.salon_pic == null ? "–" : `${nombre(marche.salon_pic, 1)} °C`,
        marche.montee_c_h == null ? "–" : `${nombre(marche.montee_c_h, 1)} °C/h`,
        `${nombre(marche.depassement_cch, 1)} °C·h`,
      ];
      cellules.forEach((contenu, i) => {
        const cellule = ligne.insertCell();
        cellule.textContent = contenu;
        if (i > 0) cellule.className = "num";
      });
    }
  }

  // ------------------------------------------------------------------ chargement

  function dessinerTout() {
    const donnees = etat.donnees;
    if (!donnees) {
      el.message.textContent = "Données indisponibles pour l'instant.";
      el.message.hidden = false;
      el.contenu.hidden = true;
      return;
    }
    dessinerReserve(donnees);
    dessinerIndicateurs(donnees);
    dessinerSacs(donnees);
    dessinerSerie(donnees);
    dessinerPleins(donnees);
    dessinerMarches(donnees);
  }

  async function charger() {
    try {
      const reponse = await fetch("data/poele.json", { cache: "no-cache" });
      etat.donnees = reponse.ok ? await reponse.json() : null;
    } catch (erreur) {
      etat.donnees = null;
    }
    dessinerTout();
  }

  function choisirPeriode(jours) {
    etat.jours = jours;
    for (const bouton of el.periodes.querySelectorAll("button")) {
      bouton.setAttribute("aria-pressed", String(Number(bouton.dataset.jours) === jours));
    }
    if (etat.donnees) dessinerSerie(etat.donnees);
  }

  el.periodes.addEventListener("click", (evenement) => {
    const bouton = evenement.target.closest("button");
    if (bouton) choisirPeriode(Number(bouton.dataset.jours));
  });

  let redimension = null;
  window.addEventListener("resize", () => {
    clearTimeout(redimension);
    redimension = setTimeout(() => { if (etat.donnees) { dessinerSerie(etat.donnees); dessinerPleins(etat.donnees); } }, 150);
  });

  choisirPeriode(etat.jours);
  charger();
  setInterval(charger, REFRESH_MS);
})();
