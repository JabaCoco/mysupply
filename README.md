# MySupply

Appli web (PWA) pour apprendre la supply chain : actu, cours, atelier pratique (Excel, calculs, études de cas, simulateurs, Power Query et Power BI), anglais professionnel et révisions.

- Gratuite, sans API payante, sans abonnement, sans aucun appel à une IA dans l'appli.
- Elle fonctionne **hors ligne** une fois installée.
- **Tes données restent d'abord sur ton appareil** (base locale du navigateur, IndexedDB). Le compte est facultatif : il sert seulement à retrouver ta progression sur un autre appareil (voir « Les comptes »). Aucun cours ni donnée personnelle ne se trouve dans le code.

---

## 1. Lancer l'appli sur ton PC

À faire une seule fois, dans le dossier du projet :

```
npm install
```

Puis, à chaque fois que tu veux la lancer :

```
npm run dev
```

Ouvre http://localhost:5173 dans ton navigateur. Pour arrêter : `Ctrl + C` dans le terminal.

### Vérifier avant de publier

```
npm run verify   # contrôle automatique du contenu (calculs refaits, bonnes réponses, formats, sécurité)
npm run lint     # style du code
npm run build    # fabrique la version finale (dossier dist)
```

Les trois doivent se terminer sans erreur. (`npm run lint` affiche quelques anciens « warning » : ils ne bloquent rien.)

---

## 2. La mettre en ligne (GitHub Pages, gratuit)

L'appli est publiée à l'adresse https://jabacoco.github.io/mysupply/.

La publication est **automatique** : le fichier `.github/workflows/deploy.yml` fabrique et publie le site

- à chaque `git push` sur la branche `main` ;
- toutes les 2 heures (pour rafraîchir l'Actu) ;
- à la main : onglet **Actions** du dépôt → « Déploiement » → **Run workflow**.

Pour envoyer une mise à jour, dans le dossier du projet :

```
git add -A
git commit -m "Description de la modification"
git push
```

Puis suis la publication dans l'onglet **Actions** du dépôt : deux étapes, `build` puis `deploy`, doivent passer au vert (1 à 3 minutes). Recharge ensuite l'appli avec `Ctrl + F5`.

Règles à respecter : dépôt public, donc **aucun secret** dans le code (jamais de clé secrète Supabase), jamais de `git push --force` sauf réécriture d'historique voulue.

Tester la version « comme en ligne » sur ton PC (PowerShell) :

```
$env:VITE_BASE='/mysupply/'; npm run build; npm run preview
```

puis http://localhost:4173/mysupply/

### Installer l'appli
- **PC (Chrome ou Edge)** : icône « Installer » dans la barre d'adresse.
- **iPhone (Safari)** : bouton Partager → **Sur l'écran d'accueil**.

---

## 3. Sauvegarder ta progression

Ta progression est dans le navigateur de chaque appareil. Elle peut disparaître si tu effaces les données du site, ou si **Safari sur iPhone** n'est pas ouvert pendant environ 7 jours (l'appli installée sur l'écran d'accueil est moins exposée, mais a un stockage séparé de Safari).

**Sauvegarde manuelle (filet de sécurité)** : onglet **Révisions → Sauvegarde**.
- **Exporter** : crée un fichier (sur iPhone, une feuille de partage ; sur PC, un téléchargement). Range-le en lieu sûr.
- **Importer** : choisis « Fusionner » (ne perd rien, garde la progression la plus avancée) ou « Remplacer ».
- Fais un export avant tout gros changement (changement de téléphone, suppression de compte…).

---

## 4. Les comptes (facultatifs)

Un compte permet de **retrouver et fusionner ta progression entre plusieurs appareils** (PC ↔ téléphone). L'appli marche très bien sans compte.

- **Connexion** : pseudo + mot de passe (≥ 8 caractères). Pas d'e-mail : le pseudo devient une adresse interne fictive.
- **Pas de récupération de mot de passe** : si tu l'oublies, le compte est perdu. Note-le, et garde ta sauvegarde (§ 3).
- **Premier appareil** : icône « personne » en haut de l'accueil → créer un compte → « Envoyer et synchroniser ».
- **Autre appareil** : même icône → « Me connecter » → la progression est récupérée. Sur iPhone, l'appli installée et Safari sont deux stockages séparés : connecte-toi dans celui que tu utilises.
- **Synchronisation** : automatique quelques secondes après chaque modification, puis toutes les minutes, et au retour du réseau. Hors ligne, tout est gardé et part au retour du réseau.
- **Fusion** : on garde toujours la progression la plus avancée (XP du jour = le plus haut des deux appareils, pas la somme ; badge = date la plus ancienne ; favori = modification la plus récente). Rien n'est jamais effacé par la synchronisation.
- **Sécurité** : chaque compte ne voit que ses propres lignes (Row Level Security, voir `supabase/schema.sql`). Le code ne contient que l'adresse du projet et la clé **publique**.
- **Supprimer le compte** : page du compte → « Supprimer mon compte… » → taper son pseudo exact. Efface le compte et ses données en ligne ; les données de l'appareil restent.
- Ce qui n'est pas synchronisé : défi du jour et mots d'anglais du jour (propres à chaque appareil), réglages, articles « lus ».

Création du projet Supabase (déjà faite) : `supabase/GUIDE.md`.

---

## 5. Que faire si…

### Supabase est « en pause »
Le projet gratuit est mis en pause après environ 7 jours sans activité. **Rien n'est perdu** : la connexion et la synchronisation sont simplement indisponibles, l'appli continue avec les données de l'appareil.
1. Va sur https://supabase.com/dashboard et connecte-toi.
2. Ouvre le projet `mysupply` → bouton **Restore project** (ou « Resume »). Attends 1 à 2 minutes.
3. Dans l'appli, page du compte → **Synchroniser maintenant**.

Utiliser l'appli connectée au moins une fois par semaine évite la pause.

### L'Actu ne se met plus à jour
Les flux (YouTube et presse) sont téléchargés toutes les 2 heures par le workflow GitHub. Si l'Actu reste figée :
1. Ouvre l'onglet **Actions** du dépôt : le dernier lancement est-il en rouge ? Ouvre-le pour lire l'erreur.
2. **Cause la plus fréquente** : GitHub **désactive les exécutions planifiées** d'un dépôt public sans activité pendant 60 jours. Dans **Actions**, clique sur le bandeau « Enable workflow » (si présent), puis **Run workflow**.
3. Si un seul site manque, c'est que son flux est en panne : il revient tout seul. Pour retirer ou ajouter un site de presse : `feeds.config.mjs` **et** `src/data/sources.js`.
4. Dans l'appli, l'Actu garde le dernier contenu connu hors ligne ; recharge avec `Ctrl + F5` après une publication.

### La publication échoue (« No artifacts named github-pages »)
Onglet Actions → ouvre l'exécution → **Re-run all jobs**. Le workflow est conçu pour éviter ce cas (aucune annulation en cours de publication).

### Une page reste ancienne après une mise à jour
`Ctrl + F5` sur PC. Sur iPhone : ferme complètement l'appli et rouvre-la (la mise à jour est prise au 2e lancement).

---

## 6. Pour les curieux

- Stack : React 19, Vite, Tailwind CSS 4, React Router, Motion, Dexie (IndexedDB), vite-plugin-pwa, Supabase (comptes, facultatif).
- `CLAUDE.md` : description complète du projet (choix techniques, fonctionnement de chaque onglet).
- `A_VERIFIER.md` : ce qui reste incertain ou n'a pas été testé.
- `FORMAT_REVISIONS.md` : format des fichiers de révisions importables.
- `supabase/` : script SQL (table, sécurité) et guide de création du projet.
- `npm run test:supabase` : test de sécurité contre le vrai projet (à lancer à la main, crée puis supprime deux comptes d'essai).
