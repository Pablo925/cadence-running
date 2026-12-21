# Mémoire partagée — Cadence (`cadence-running`)

> Dernière mise à jour : 2026-12-21 · Limite stricte : **150 lignes max**. Ne jamais stocker de données personnelles ni de clés API ici.

## Vue d'ensemble & Stack
- **Projet** : **Cadence**, PWA personnelle de suivi running (desktop & mobile / Google Pixel 11 Pro, objectif Semi-Marathon de Paris 2027), synchronisée en temps réel avec l'API [Intervals.icu](https://intervals.icu).
- **Frontend** : React `19.3`, TypeScript `~7.0`, Vite `8.4` (`base: './'`), `lucide-react`, CSS modulaire (`src/styles/*.css` avec design tokens dans `tokens.css`, incluant `--session-*`).
- **Qualité & Build** : `oxlint` (`npm run lint`), `tsc -b && vite build` (`npm run build`). Pas de framework CSS ni de librairie de state externe.
- **PWA & Déploiement** : GitHub Pages via `.github/workflows/deploy-pages.yml` (Node 22, push sur `main`), Service Worker manuel (`public/sw.js`, cache `cadence-run-v6`), manifest (`public/manifest.webmanifest`, `short_name: "Cadence"`), icônes `public/icons/` (`icon.svg`, `icon-{192,512}.png`, `icon-maskable-{192,512}.png`, `apple-touch-icon.png`).
- **Scripts utilitaires (`scripts/`)** : `fetch_snapshot.py` (snapshot local ignoré par Git), `optimize_exercise_images.py` (conversion WebP), `build_standalone_html.py` (bundle HTML autonome avec médias en base64).
- **Structure clé (`src/`)** :
  - `views/` : 5 onglets (`OverviewView`, `PlanningView`, `ProgressView`, `StrengthView`, `HealthCoachView`) routés par hash (`#overview`…`#health`).
  - `context/TrainingContext.tsx` : état global, cache `localStorage`, file offline (`_pending`), sync bidirectionnelle Intervals.icu et sync `theme-color`.
  - `services/intervalsApi.ts` : client REST `https://intervals.icu/api/v1` (auth Basic `API_KEY:<key>`).
  - `data/` : `strengthLibrary.ts` (bibliothèque d'exercices), `exerciseAssets.ts` (allowlist `AVAILABLE_EXERCISE_VIDEOS` et résolution WebP/MP4).
  - `utils/` : `sessionMatching.ts`, `sessionClassifier.ts`, `workoutParser.ts`, `coachCodec.ts`, `raceEstimator.ts`, `readinessHelper.ts`, `formatters.ts`, `useModalBackClose.ts`.
  - `components/` : `layout/` (`AppShell`, `BrandMark`), `planning/` (`WorkoutDetailModal`), `progress/` (`RacePaceSimulator`), `strength/` (`GuidedWorkoutModal`, `MuscleBalanceMap`, `ExerciseIllustration`), `charts/`, `settings/`, `common/` (`StructuredDescription`).

## Décisions d'architecture
- **Confidentialité 100 % locale** : aucune donnée athlète ni clé API dans le dépôt (`public/snapshot.json` et `.env*` dans `.gitignore`). La clé API et le cache résident uniquement dans `localStorage` (`cadence_intervals_key`, `cadence_cached_data`, `cadence_local_*`, `cadence_theme`).
- **Sync offline-first optimiste** : les écritures (check-ins santé, notes, logs de renfo, feedback activité) sont appliquées localement avec `_pending: true`, puis flushées vers Intervals.icu lors de la synchro.
- **Encodage des check-ins coach** : métadonnées structurées sérialisées en tête des commentaires wellness via `[CADENCE achille=X itb=Y matin=ok|mild|stiff]` (`src/utils/coachCodec.ts`) pour compatibilité native avec Intervals.icu.
- **Thème & barres système mobiles sans flash** : script synchrone pré-paint dans `index.html` lisant `cadence_theme` pour appliquer `data-theme`, `colorScheme` et `meta[name="theme-color"]` (`#15181E` dark / `#FFFFFF` light). La barre gestuelle basse Chrome WebAPK restant liée statiquement au manifest (`#15181E`), `public/manifest.webmanifest` est servi en network-first dans `sw.js`.
- **Icône adaptative Track-C & `BrandMark`** : icônes PNG `any` et `maskable` séparées dans `manifest.webmanifest` ; composant SVG `BrandMark.tsx` scoping ses IDs de dégradés via React `useId()` pour éviter tout conflit entre sidebar desktop et topbar mobile.
- **UI épurée & lisibilité des notes** : `StructuredDescription.tsx` transforme les notes/protocoles denses en étapes numérotées, puces et callouts d'alerte (et retire le DSL brut quand un graphique de blocs existe) ; réutilisé dans `WorkoutDetailModal`, `StrengthView`, `HealthCoachView` et via `extractSummaryExcerpt` dans `OverviewView`.
- **Navigation semaine & classification sémantique** : bandeau semaine de l'accueil (`OverviewView.tsx`) en carrousel CSS `scroll-snap-type: x mandatory` (4 semaines passées à fin de plan, synchro `ResizeObserver` + `rAF`, boutons desktop `<`/`>` et pilule `En cours`) ; couleurs de séances centralisées dans `src/utils/sessionClassifier.ts`.
- **Modales compatibles geste retour Android** : `useModalBackClose` synchronise les modales avec `history.state.cadenceModal` et permet d'intercepter la fermeture (modifications non sauvegardées).
- **Médias de renforcement découplés** : 15 planches `.webp` dans `public/exercises/`, support vidéo `.mp4` en boucle (muet, tap play/pause, lightbox) via `AVAILABLE_EXERCISE_VIDEOS` (`src/data/exerciseAssets.ts`) avec fallback WebP automatique et support `window.__CADENCE_ASSETS__` pour le build standalone.
- **Pipeline vidéo Google Flow retenu** : pour une exécution biomécanique fiable (échec du mode Text-to-Video trop verbeux sur le 1er essai), privilégier **Frames to Video (Première + Dernière image studio alignées)** + prompt court, puis compression `ffmpeg` (`libx264`, `yuv420p`, `-movflags +faststart`, `-an`, `720px`, boucle aller-retour si demi-rep, cible ~300–600 Ko). Transfert des bruts via Google Drive (`gdrive`) ou branche Git temporaire (upload `.mp4` direct non supporté dans le chat distant).
- **Estimation semi-marathon purement locale** : `src/utils/raceEstimator.ts` calcule les projections (Riegel `1.06`, allure LT2, even/negative split, cadence/foulée) côté client sans backend.
- **Chemins relatifs (`./`)** : `vite.config.ts`, `manifest.webmanifest` et `sw.js` utilisent des chemins relatifs pour fonctionner sous n'importe quel sous-chemin GitHub Pages.

## État actuel & En cours
- **Fonctionnel** :
  - Connexion & sync temps réel Intervals.icu (activités, calendrier, wellness incluant HRV/FC repos/sommeil, messages d'activité, feedback `feel`/`icu_rpe`/description).
  - 5 vues complètes : Accueil (bandeau semaine swipeable façon Runna, Programme du jour, À venir, aperçu coach condensé), Planning (calendrier jour par jour + détail séance), Progression (courbes charge/allure/HR/zones + simulateur semi-marathon), Renfo (15 exercices guidés, focus Achille/ITB/anti-FHL, carte d'équilibre musculaire, logs unifiés, consignes dépliables), Santé & Coach (check-in structuré, biométrie HRV/FC repos/sommeil 30j).
  - Navigation mobile, thème clair/sombre synchronisé avec la barre système, PWA installable.
- **Dernier état dépôt** : `8cbaf75` (sync mémoire + améliorations UX `c7cc8b2` et lecteur vidéo `9054428`), déployable sur `main` via GitHub Actions.
- **Chantiers ouverts / À suivre** :
  - **Vidéos `.mp4` de renforcement** : infrastructure prête mais `AVAILABLE_EXERCISE_VIDEOS` encore vide (`15` `.webp`, `0` `.mp4` dans `public/exercises/`). Premier essai `soleus-floor-hsr.mp4` (`1280×720`, `4 s`, Flow Omni 1.2 Flash en Text-to-Video) rejeté biomécaniquement (2 pieds au sol, biais étirement au mur). Prochaine étape : valider l'Option 1 (générer paire Première/Dernière image → Flow Frames to Video → boucle `ffmpeg` → déploiement + bump `CACHE_NAME` à `cadence-run-v7` dans `public/sw.js`) puis dérouler sur les 15 exercices (ou Option 2 : prompt court Text-to-Video 6–8 s).
  - **Validation appareil réel** : vérifier flush offline, geste retour sur modales imbriquées, lisibilité du simulateur semi-marathon et couleur de barre système Android après mise à jour WebAPK.
  - **Refactoring & Perf optionnels** : découpage de code (`codeSplitting` / dynamic import, bundle principal `> 500 kB`) et nettoyage des warnings `oxlint` préexistants (`TrainingContext.tsx`, `StructuredDescription.tsx`).

## Pièges connus & Contraintes
- **Service Worker (`public/sw.js`)** : ne **jamais** cacher `intervals.icu` ni les requêtes non-GET. Incrémenter `CACHE_NAME` (actuellement `cadence-run-v6`) lors de changements majeurs d'app shell, d'icônes ou d'ajout de vidéos. Network-first pour `snapshot.json`, `manifest.webmanifest` et navigation.
- **IDs de dégradés SVG** : `display: none` sur la sidebar desktop n'empêche pas Chrome mobile de résoudre `url(#id)` sur le premier nœud caché du DOM → toujours scoper les IDs avec `useId()` (ex. `BrandMark`).
- **Déduplication des séances & notes `[RENFO FAIT]`** : `PlanningView.tsx` et `OverviewView.tsx` s'appuient sur `src/utils/sessionMatching.ts` (`buildEventCompletionMap`, `usedStrengthNoteIds`, `buildTodayAndUpcomingSummary`, `buildUnifiedStrengthLogs`, `isStrengthEvent`). Les notes `[RENFO FAIT]` ne doivent **jamais** matcher `isStrengthEvent()` et doivent être dédupliquées contre `completedStrengthLogs` du même jour ; filtrer « À venir » sur `dateIso > todayIso` et garder les cartes terminées du jour compactes.
- **Parsing exercices de renfo (`workoutParser.ts`)** : garde regex retirant les tournures négatives (ex. « sans charger le mollet ») avant de matcher `gastroc-step-horizontal`. Planches WebP au format `720×405` RGB (`#F7F6F2` + `#D9532F`) sans texte intégré.
- **API Intervals.icu (`wellness`)** : un `PUT /api/v1/athlete/{id}/wellness/{date}` partiel (`{"id": date, ...}`) préserve les champs non fournis (HRV, sommeil, notes). Ne jamais écraser des valeurs wellness existantes sans confirmation explicite.
- **Génération & encodage vidéo** : `ffmpeg` n'est pas préinstallé sur la VM (`apt-get install -y ffmpeg` avant post-traitement). Éviter les prompts Text-to-Video trop denses dans Flow (les détails angulaires/tempo figent le modèle ou déclenchent un biais d'étirement) et supprimer toute branche Git temporaire d'upload de `.mp4` bruts après compression.
- **Règles TypeScript / Lint strictes** : `verbatimModuleSyntax: true`, `erasableSyntaxOnly: true`, `noUnusedLocals`, `noUnusedParameters`, `react/rules-of-hooks: error`, `react/only-export-components: warn` (ex. helpers exportés par `StructuredDescription.tsx`). Utiliser `import type` pour les types.
- **Git & confidentialité** : toujours faire `git pull --rebase origin main` avant un push si des commits externes ont pu être poussés. Ne jamais commiter `public/snapshot.json`, de clé API, d'ID athlète ou de données personnelles/médicales ; après un aperçu local avec `snapshot.json` synthétique, supprimer `public/snapshot.json` **et** `dist/snapshot.json`.
- **Optimisation médias** : `scripts/optimize_exercise_images.py` référence un ancien chemin d'artefacts absolu ; vérifier/paramétrer `ARTIFACT_DIR` avant de le relancer.

## Journal récent
- `2026-12-21` (sync mémoire) : Fusion des décisions PWA/thème/icône, UI `StructuredDescription`, carrousel semaine, retour test Flow `soleus-floor-hsr.mp4` et pipeline vidéo recommandé.
- `2026-12-21` (`8cbaf75`) : Sync mémoire partagée (Programme du jour et garde parser renfo).
- `2026-12-21` (`c7cc8b2`) : Améliorations UX majeures (flush offline, feedback direct, nav mobile, renfo guidé, logs unifiés, `useModalBackClose`) et simulateur Semi-Marathon (`RacePaceSimulator`, `raceEstimator.ts`).
- `2026-12-20` (`9054428`) : Lecteur vidéo en boucle avec fallback WebP pour les exercices de renfo (`exerciseAssets.ts`, `ExerciseIllustration.tsx`).
- `2026-12-20` (`979f592`) : Bandeau semaine accueil swipeable horizontalement (passé et futur).
- `2026-12-20` (`28c769d`) : Allègement `OverviewView` et formatage des notes/protocoles (`StructuredDescription.tsx`).
- `2026-12-19` (`fc2d4e9`) : Bandeau semaine façon Runna, calendrier planning jour par jour (`sessionClassifier.ts`) et déduplication des coches renfo.
- `2026-12-19` (`8f62e5f`) : Fix des IDs de dégradés SVG dupliqués dans `BrandMark` sur mobile.
- `2026-12-19` (`047397c`) : Refonte icône adaptative Track-C (`public/icons/*`, `manifest.webmanifest`).
- `2026-12-18` (`fd7bfe3`) : Consignes anti-FHL/varus, garde regex `workoutParser.ts` et ajout des exercices *Short Foot* / *Ankle Eversion* (15 planches WebP).
