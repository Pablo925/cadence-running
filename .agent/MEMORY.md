# Mémoire partagée — Cadence (`cadence-running`)

> Dernière mise à jour : 2026-12-21 · Limite stricte : **150 lignes max**. Ne jamais stocker de données personnelles ni de clés API ici.

## Vue d'ensemble & Stack
- **Projet** : **Cadence**, PWA personnelle de suivi running (desktop & mobile / Google Pixel 11 Pro, objectif Semi-Marathon de Paris 2027), synchronisée en temps réel avec l'API [Intervals.icu](https://intervals.icu).
- **Frontend** : React `19.3`, TypeScript `~7.0`, Vite `8.4` (`base: './'`), `lucide-react`, CSS modulaire (`src/styles/*.css` avec design tokens dans `tokens.css`).
- **Qualité & Build** : `oxlint` (`npm run lint`), `tsc -b && vite build` (`npm run build`). Pas de framework CSS ni de librairie de state externe.
- **PWA & Déploiement** : GitHub Pages via `.github/workflows/deploy-pages.yml` (Node 22, push sur `main`), Service Worker manuel (`public/sw.js`, cache `cadence-run-v6`), manifest (`public/manifest.webmanifest`).
- **Scripts utilitaires (`scripts/`)** : `fetch_snapshot.py` (snapshot local ignoré par Git), `optimize_exercise_images.py` (conversion WebP), `build_standalone_html.py` (bundle HTML autonome avec médias en base64).
- **Structure clé (`src/`)** :
  - `views/` : 5 onglets (`OverviewView`, `PlanningView`, `ProgressView`, `StrengthView`, `HealthCoachView`) routés par hash (`#overview`…`#health`).
  - `context/TrainingContext.tsx` : état global, cache `localStorage`, file offline (`_pending`) et sync bidirectionnelle Intervals.icu.
  - `services/intervalsApi.ts` : client REST `https://intervals.icu/api/v1` (auth Basic `API_KEY:<key>`).
  - `data/` : `strengthLibrary.ts` (bibliothèque d'exercices), `exerciseAssets.ts` (résolution WebP/MP4).
  - `utils/` : `sessionMatching.ts`, `sessionClassifier.ts`, `workoutParser.ts`, `coachCodec.ts`, `raceEstimator.ts`, `readinessHelper.ts`, `formatters.ts`, `useModalBackClose.ts`.
  - `components/` : `layout/`, `planning/`, `progress/` (`RacePaceSimulator`), `strength/` (`GuidedWorkoutModal`, `MuscleBalanceMap`, `ExerciseIllustration`), `charts/`, `settings/`, `common/`.

## Décisions d'architecture
- **Confidentialité 100 % locale** : aucune donnée athlète ni clé API dans le dépôt (`public/snapshot.json` et `.env*` dans `.gitignore`). La clé API et le cache résident uniquement dans `localStorage` (`cadence_intervals_key`, `cadence_cached_data`, `cadence_local_*`, `cadence_theme`).
- **Sync offline-first optimiste** : les écritures (check-ins santé, notes, logs de renfo, feedback activité) sont appliquées localement avec `_pending: true`, puis flushées vers Intervals.icu lors de la synchro.
- **Encodage des check-ins coach** : métadonnées structurées sérialisées en tête des commentaires wellness via `[CADENCE achille=X itb=Y matin=ok|mild|stiff]` (`src/utils/coachCodec.ts`) pour compatibilité native avec Intervals.icu.
- **Modales compatibles geste retour Android** : `useModalBackClose` synchronise l'ouverture/fermeture des modales avec `history.state.cadenceModal` et permet d'intercepter la fermeture (confirmation de modifications non sauvegardées).
- **Médias de renforcement découplés** : 15 planches `.webp` dans `public/exercises/`, support vidéo `.mp4` en boucle via la allowlist `AVAILABLE_EXERCISE_VIDEOS` (`src/data/exerciseAssets.ts`) avec fallback WebP automatique et support `window.__CADENCE_ASSETS__` pour le build standalone.
- **Chemins relatifs (`./`)** : `vite.config.ts`, `manifest.webmanifest` et `sw.js` utilisent des chemins relatifs pour fonctionner sous n'importe quel sous-chemin GitHub Pages.
- **Estimation semi-marathon purement locale** : `src/utils/raceEstimator.ts` calcule les projections (modèle Riegel `1.06`, allure LT2, stratégie even/negative split, cadence/foulée) côté client sans backend.

## État actuel & En cours
- **Fonctionnel** :
  - Connexion & sync temps réel Intervals.icu (activités, calendrier, wellness, messages d'activité, feedback `feel`/`icu_rpe`/description).
  - 5 vues complètes : Accueil (bandeau semaine swipeable, Programme du jour, À venir), Planning (calendrier jour par jour + détail séance), Progression (courbes charge/allure/HR/zones + simulateur semi-marathon), Renfo (15 exercices guidés, focus Achille/ITB/anti-FHL, carte d'équilibre musculaire, logs unifiés), Santé & Coach (check-in structuré, biométrie HRV/FC repos/sommeil 30j).
  - Navigation mobile, thème clair/sombre avec `meta[name="theme-color"]` dynamique, PWA installable.
- **Dernier état dépôt** : `7669510` (ajout mémoire partagée `.agent/`) après `c7cc8b2`, déployable sur `main` via GitHub Actions.
- **Chantiers ouverts / À suivre** :
  - **Vidéos `.mp4` de renforcement** : l'infrastructure lecteur boucle + fallback WebP est prête, mais `public/exercises/` contient actuellement 15 `.webp` et `0` `.mp4` (`AVAILABLE_EXERCISE_VIDEOS` encore vide).
  - **Évolutions UX/Data futures** : vérifier sur appareil réel le flush offline, le geste retour sur modales imbriquées et la lisibilité du simulateur semi-marathon.
  - **Refactoring & Perf optionnels** : découpage de code (`codeSplitting` / dynamic import) pour réduire le bundle principal (`> 500 kB`), nettoyage des warnings `oxlint` préexistants dans `src/context/TrainingContext.tsx` (React Compiler / `only-export-components`), et réutilisation de `src/utils/sessionMatching.ts` dans `PlanningView.tsx` si une boucle locale y subsiste.

## Pièges connus & Contraintes
- **Service Worker (`public/sw.js`)** : ne **jamais** cacher `intervals.icu` ni les requêtes non-GET. Incrémenter `CACHE_NAME` (actuellement `cadence-run-v6`) lors de changements majeurs d'app shell ou d'icônes. Network-first pour `snapshot.json`, `manifest.webmanifest` et navigation.
- **IDs de dégradés SVG** : éviter les IDs SVG dupliqués quand un composant icône (ex. `BrandMark`) est rendu simultanément sur desktop et mobile (bug corrigé dans `8f62e5f`).
- **Thème & barre système Android** : `public/manifest.webmanifest` conserve la surface sombre (`#15181E`) pour la barre Android ; `TrainingContext.tsx` met à jour dynamiquement `<meta name="theme-color">` selon `light` (`#FFFFFF`) / `dark` (`#15181E`).
- **Déduplication des séances & notes `[RENFO FAIT]`** : utiliser les helpers de `src/utils/sessionMatching.ts` (`buildEventCompletionMap`, `buildTodayAndUpcomingSummary`, `buildUnifiedStrengthLogs`, `isStrengthEvent`). Les événements `NOTE` préfixés `[RENFO FAIT]` ne doivent **jamais** matcher `isStrengthEvent()` et doivent être dédupliqués contre `completedStrengthLogs` du même jour. Dans `OverviewView`, filtrer « À venir » sur `dateIso > todayIso` et non réalisés, et garder les cartes terminées du jour compactes (sans `WorkoutProfileChart`, accessible dans `WorkoutDetailModal`).
- **Parsing exercices de renfo (`workoutParser.ts`)** : l'expression générique `\bmollet\b` déclenchait des faux positifs sur les tournures négatives (ex. « sans charger le mollet ») — une garde retire ces mentions négatives avant le matching `gastroc-step-horizontal`. Les nouvelles planches WebP suivent le format `720×405` RGB (`#F7F6F2` + `#D9532F`) sans texte intégré.
- **Règles TypeScript / Lint strictes** : `verbatimModuleSyntax: true`, `erasableSyntaxOnly: true`, `noUnusedLocals`, `noUnusedParameters`, `react/rules-of-hooks: error`, `react/only-export-components: warn`. Utiliser `import type` pour les imports de types.
- **Confidentialité & aperçu local** : ne jamais commiter `public/snapshot.json`, de clé API, d'ID athlète ou de données personnelles/médicales. Lors d'un test visuel avec un `public/snapshot.json` synthétique temporaire sous `vite preview`, penser à supprimer `public/snapshot.json` **et** `dist/snapshot.json` après vérification.
- **Optimisation médias** : `scripts/optimize_exercise_images.py` référence encore un ancien chemin d'artefacts absolu ; vérifier/paramétrer `ARTIFACT_DIR` avant de le relancer.

## Journal récent
- `2026-12-21` (`7669510`) : Ajout mémoire partagée `.agent/MEMORY.md`, règle `always_on` et workflow `/sync-memory`.
- `2026-12-21` (`c7cc8b2`) : Améliorations UX majeures (flush sync offline, feedback direct activités, nav mobile, renfo guidé, logs unifiés, `useModalBackClose`) et simulateur Semi-Marathon (`RacePaceSimulator`, `raceEstimator.ts`).
- `2026-12-20` (`9054428`) : Support lecteur vidéo en boucle avec fallback WebP pour les exercices de renforcement (`exerciseAssets.ts`).
- `2026-12-20` (`979f592`) : Bandeau semaine de l'accueil swipeable horizontalement (semaines passées et futures).
- `2026-12-20` (`28c769d`) : Allègement de `OverviewView` et formatage propre des notes/protocoles coach.
- `2026-12-19` (`fc2d4e9`) : Bandeau semaine façon Runna, calendrier planning jour par jour et déduplication des coches renfo.
- `2026-12-19` (`8f62e5f`) : Fix des IDs de dégradés SVG dupliqués dans `BrandMark` sur la topbar mobile.
- `2026-12-19` (`047397c`) : Refonte de l'icône Cadence (Track-C adaptative) et `short_name` épuré.
- `2026-12-18` (`fd7bfe3`) : Consignes anti-FHL/varus, garde regex négative dans `workoutParser.ts` et ajout des exercices illustrés *Short Foot* et *Ankle Eversion* (15 planches `720×405` WebP, routine réhab `24 min`, texte accueil `App.tsx`).
- `2026-12-16` (`32d5c59`) : Création de `src/utils/sessionMatching.ts`, section « Aujourd'hui · Programme du jour » dans `OverviewView.tsx`, exclusion des séances terminées dans « À venir » et `StrengthView.tsx`, styles `.overview-today-*` / `.overview-rest-*` dans `planning.css`.
