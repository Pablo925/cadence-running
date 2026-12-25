# Mémoire partagée — Cadence (`cadence-running`)

> Dernière mise à jour : 2026-12-25 · Limite stricte : **150 lignes max**. Ne jamais stocker de données personnelles ni de clés API ici.

## Vue d'ensemble & Stack
- **Projet** : **Cadence**, PWA personnelle de suivi running (desktop & mobile OLED lumineux / Google Pixel, objectif Semi-Marathon de Paris 2027), synchronisée en temps réel avec l'API [Intervals.icu](https://intervals.icu).
- **Frontend** : React `19.3`, TypeScript `~7.0`, Vite `8.4` (`base: './'`), `lucide-react`, police unique **`Inter`** (`400;500;600;700`, `cv02/cv03/cv04/cv11`, `tabular-nums`), CSS modulaire (`src/styles/*.css` avec design tokens dans `tokens.css`).
- **Qualité & Build** : `oxlint` (`npm run lint`), `tsc -b && vite build` (`npm run build`). Pas de framework CSS ni de librairie de state externe.
- **PWA & Déploiement** : GitHub Pages via `.github/workflows/deploy-pages.yml` (Node 22, push sur `main`), Service Worker manuel (`public/sw.js`, cache `cadence-run-v8`), manifest (`public/manifest.webmanifest`, `short_name: "Cadence"`), icônes `public/icons/`.
- **Scripts utilitaires (`scripts/`)** : `fetch_snapshot.py` (snapshot local ignoré par Git), `optimize_exercise_images.py` (conversion WebP), `build_standalone_html.py` (bundle HTML autonome avec médias en base64).
- **Structure clé (`src/`)** :
  - `views/` : 5 onglets (`OverviewView`, `PlanningView`, `ProgressView`, `StrengthView`, `HealthCoachView`) routés par hash (`#overview`…`#health`).
  - `context/TrainingContext.tsx` : état global, cache `localStorage`, file offline (`_pending`), sync bidirectionnelle Intervals.icu et sync `theme-color`.
  - `services/intervalsApi.ts` : client REST `https://intervals.icu/api/v1` (auth Basic `API_KEY:<key>`).
  - `data/` : `strengthLibrary.ts` (bibliothèque d'exercices), `exerciseAssets.ts` (allowlist `AVAILABLE_EXERCISE_VIDEOS` et résolution WebP/MP4).
  - `utils/` : `sessionMatching.ts`, `sessionClassifier.ts`, `workoutParser.ts`, `coachCodec.ts`, `raceEstimator.ts`, `readinessHelper.ts`, `formatters.ts`, `useModalBackClose.ts`.
  - `components/` : `layout/` (`AppShell`, `BrandMark`), `planning/` (`WorkoutDetailModal`), `progress/` (`RacePaceSimulator`, `ActivityDetailModal`), `strength/` (`GuidedWorkoutModal`, `MuscleBalanceMap`, `ExerciseIllustration`), `charts/` (`FitnessLoadChart`, etc.), `settings/`, `common/` (`StructuredDescription`).

## Décisions d'architecture
- **Confidentialité 100 % locale** : aucune donnée athlète ni clé API dans le dépôt (`public/snapshot.json` et `.env*` dans `.gitignore`). Fallbacks neutres dans `SettingsModal.tsx` et `AppShell.tsx`. Clé API et cache uniquement dans `localStorage` (`cadence_intervals_key`, `cadence_cached_data`, `cadence_local_*`, `cadence_guided_*`, `cadence_race_target_secs`, `cadence_theme`).
- **Direction visuelle « Obsidian Craft » (2026-12-25)** :
  - **Typographie unique `Inter`** : `--font-display`, `--font-sans` et `--font-mono` unifiés sur `Inter` (avec `tabular-nums`) pour éliminer le mélange `Outfit`/`Plus Jakarta Sans`/`JetBrains Mono` ; `--font-code` (monospace système) réservé uniquement à `.settings-key-input`.
  - **Contraste OLED haute lisibilité** : toile pure `#07080A`, surfaces `#11141A` / `#171B23`, reflet spéculaire supérieur, textes `#F7F8FA` / `#9EA6B5` / `#70798A`, accents vifs (`#FF6B43`, `#30D17B`, `#F5A623`, `#5CA8FF`, violet `#A78BFA` sombre / `#7C3AED` clair pour `--session-long`).
  - **CTAs mats par discipline (Option 2B)** : Terracotta mat (`--btn-primary-bg: #DF5630` sombre / `#D9532F` clair, sans box-shadow néon) pour Course/actions principales ; Bleu Ardoise (`--btn-strength-bg: #3B74CC` sombre / `#2E5CA3` clair, texte `#FFFFFF`) pour Renforcement.
  - **Navigation mobile & dock 100 % opaque (Option 3B)** : topbar affichant le titre d'onglet actif + bouton icône `RefreshCw` (point de statut uniquement si hors-ligne/pending/erreur, fin de la pilule `● Live` permanente) ; `.view-title-desktop` masque le `<h1>` redondant sur mobile `< 1024 px` ; dock flottant 100 % opaque (`#151820` sombre / `#FFFFFF` clair) précédé d'un masque dégradé `.mobile-bottombar-fade`.
  - **5 vues rationalisées** :
    - *Accueil* : suppression du KPI volume dupliqué, strip objectif épuré, carte *Aujourd'hui* sans pills d'exercices empilées (résumé `·`), cartes *À venir* compactes, bande KPI unifiée 3 colonnes (`Forme · Cadence 30j · Santé`), *Bilan Coach* cliquable et *Check-in du jour* séparé si non saisi.
    - *Planning* : **barre gauche encastrée `.cal-session-card::before` conservée intacte**, suppression des bordures concurrentes verte/orange, lignes *Repos* compactes (`is-rest`), titres nettoyés via `cleanEventDisplayName()` / `cleanCoachNoteTitle()`.
    - *Progrès* : filtres sur une ligne mobile (`white-space: nowrap`), synthèse 2×2 (4 cols desktop) `.progress-summary-card`, **`Forme & Charge` conservé à 100 % de son niveau de détail** (poids typographiques affinés).
    - *Renfo & Modale guidée* : liste d'exercices structurée `.strength-plan-list`, correction bug `+ + Circuit complet` → `<Plus /> Ajouter le circuit complet`, kicker guidé compact (`compactGuidedKicker()`), repos non dupliqué, plaque d'illustration adoucie en sombre (`#CFCBC3`, `brightness(0.84)`).
    - *Santé* : `Tout RAS` dans l'en-tête Check-in, `Raideur matinale` sur 3 colonnes (`Aucune / Légère / Raide`), *Indicateurs généraux (1–4)* et formulaire *Nouvelle note* du Journal Coach repliables par défaut.
- **Sync offline-first & flush réel** : écritures (`localWellness` → `localActFeedback` → `localNotes` → `completedStrengthLogs` → `localActMessages`) marquées `_pending: true` et flushées séquentiellement par `flushPendingChanges()` avec verrou `syncInFlightRef` et reprise sur `online`.
- **Check-in santé & encodage coach** : métadonnées en tête des commentaires wellness via `[CADENCE achille=X itb=Y matin=ok|mild|stiff]` (`coachCodec.ts`). Sur date vierge, douleurs et raideur démarrent à `null`, pips tactiles `0..10` (`40 px`), calcul auto de `injury` sur l'échelle stricte **`1–4`** (`0–1`→`1`, `2–3`→`2`, `4–5`→`3`, `6+`→`4`).
- **Thème & barres système mobiles sans flash** : script pré-paint dans `index.html` synchronisant `data-theme`, `colorScheme` et `theme-color` (`#07080A` / `#F7F6F2`). `manifest.webmanifest` en network-first dans `sw.js`.
- **Classification course & détection Renfo unifiées** : `isStrengthEvent()` (`sessionMatching.ts`) + `sessionClassifier.ts` (`classifyCalendarEvent` et `classifyActivity` symétriques, règles Sortie longue `>= 13 km`/`>= 80 min` et zone `11–13 km`/`70–80 min` + mots-clés explicites).
- **Modales compatibles geste retour Android** : `useModalBackClose` (`history.state.cadenceModal`). `ActivityDetailModal` hébergée globalement dans `App.tsx`.
- **Mode guidé renfo & médias découplés** : `GuidedWorkoutModal.tsx` (Wake Lock, pastilles `36 px`, repos manuel, Bilan pré-coché si 0 série cochée) + `buildUnifiedStrengthLogs()`. 15 planches `.webp` (`public/exercises/`), support `.mp4` via `AVAILABLE_EXERCISE_VIDEOS` (pipeline Google Flow Frames to Video + `ffmpeg`).
- **Simulateur Semi-Marathon local** : `raceEstimator.ts` (LT2 + Riegel `1.06`, splits `5/10/15/21,1 km`, cadence 30j) dans `ProgressView` et `WorkoutDetailModal`.

## État actuel & En cours
- **Fonctionnel** :
  - Sync temps réel bidirectionnelle Intervals.icu + flush offline réel.
  - 5 vues + modales habillées en **Obsidian Craft** (`Inter`, OLED haut contraste, CTAs mats, dock 100 % opaque + fade mask).
  - QA Playwright validée sur `412×915` (sombre & clair) et `1280×800` (sombre) : 0 erreur console, 0 débordement horizontal, police `Inter` chargée.
- **Dernier état dépôt** : Refonte frontend **Obsidian Craft** (`cadence-run-v8`), `npm run lint` (0 erreur, 6 warnings préexistants) et `npm run build` OK, prêt/poussé sur `main` (GitHub Pages).
- **Chantiers ouverts / À suivre** :
  - **Vidéos `.mp4` de renforcement** : `AVAILABLE_EXERCISE_VIDEOS` encore vide (`15` `.webp`, `0` `.mp4`) ; pipeline Google Flow + `ffmpeg` prêt.
  - **Backlog optionnel** : pastille pré-séance *Feu vert / Adapter / Alléger*, frise séances/HSR sur la courbe tendon 30j + badge `J+1`, mémoire de charge HSR (`-1/+1 kg`), suivi d'usure chaussures.
  - **Validation appareil réel** : vérifier contraste OLED en plein soleil, confort du dock opaque + fade mask, filtre Progrès et check-in Santé repliable sur Pixel.
  - **Maintenance & Perf optionnels** : `codeSplitting` (bundle `> 500 kB`), nettoyage des 6 warnings `oxlint` préexistants (`TrainingContext.tsx`, `StructuredDescription.tsx`).

## Pièges connus & Contraintes
- **Service Worker (`public/sw.js`)** : ne **jamais** cacher `intervals.icu` ni les requêtes non-GET. Incrémenter `CACHE_NAME` (actuellement `cadence-run-v8`) lors de changements majeurs d'app shell ou de médias. Network-first pour `snapshot.json`, `manifest.webmanifest` et navigation.
- **Ordre CSS `.type-dot`** : la classe de base `.type-dot` ne doit être définie **qu'une seule fois** dans `src/styles/components.css` (jamais redéfinie dans `charts.css` chargé plus tard, sinon elle écrase `.type-dot-strength`/`.type-dot-done` de même spécificité).
- **Modales flex verticales (`components.css` / `strength.css`)** : toujours garder `flex-shrink: 0` sur `.modal-header`, `.modal-footer`, `.guided-step-strip`, `.guided-collapsible` et `.modal-body > *` pour éviter l'écrasement vertical des zones `overflow: hidden/auto`.
- **Transition modale → modale (`useModalBackClose.ts`)** : `window.history.back()` asynchrone — protégé via `pendingBackTimer` + `currentGuardOwner`.
- **Bootstrap sync (`TrainingContext.tsx`)** : ne jamais appeler `setSyncError` pour un état de chargement.
- **IDs de dégradés SVG** : toujours scoper avec `useId()` (ex. `BrandMark`, `FitnessLoadChart`).
- **API Intervals.icu (`wellness`)** : `PUT` partiel ; n'inclure `injury` que si au moins une douleur est saisie, échelle stricte **`1–4`** (`0` → HTTP 422).
- **Environnement & Lint/TS stricts** : `node_modules` absent à l'init VM (`npm ci`). `verbatimModuleSyntax: true`, `erasableSyntaxOnly: true`, `noUnusedLocals`, `noUnusedParameters`, `react/rules-of-hooks: error`, `react/only-export-components: warn` (6 warnings préexistants).
- **Git & confidentialité** : **déploiement direct autorisé** — une fois `npm run lint` (0 erreur) et `npm run build` OK, commiter, `git pull --rebase origin main` et pousser sur `main`. Ne jamais commiter `public/snapshot.json`, clé API, ID athlète ou donnée personnelle/médicale ; supprimer `public/snapshot.json` et `dist/snapshot.json` après tout test local synthétique.

## Journal récent
- `2026-12-25` (Refonte UI/UX « Obsidian Craft ») : Harmonisation design sur les 5 onglets, modales et navigation (`index.html`, `tokens.css`, `base.css`, `components.css`, `layout.css`, `planning.css`, `progress.css`, `charts.css`, `strength.css`, `exercise-media.css`, `health.css`, `AppShell.tsx`, `OverviewView.tsx`, `PlanningView.tsx`, `ProgressView.tsx`, `StrengthView.tsx`, `GuidedWorkoutModal.tsx`, `HealthCoachView.tsx`, `sessionClassifier.ts`, `sw.js` → `cadence-run-v8`) — police unique `Inter` (`tabular-nums`), contraste OLED préservé (`#07080A` / `#F7F8FA` / accents vifs, violet `#A78BFA`/`#7C3AED` conservé pour `--session-long`), CTAs mats par discipline (Terracotta `#DF5630` / Bleu Ardoise `#3B74CC`), dock 100 % opaque + fade mask, suppression double titre mobile & pilule `Live` permanente, bande KPI Accueil unifiée, Planning avec barre gauche encastrée préservée, Progrès 2×2 + `Forme & Charge` complet, Renfo structuré (`+ +` corrigé), Santé repliable (`Tout RAS` en en-tête, Indicateurs 1–4 & Nouvelle note pliés). Fix spécificité `.type-dot` dans `charts.css`, nettoyage `[RENFO FAIT]`/`[COACH]` et filtres Progrès 1 ligne. `lint` 0 erreur, `build` OK, QA Playwright mobile (dark/light) & desktop OK.
- `2026-12-24` (Fix classification Sortie longue S10-3) : Durcissement symétrique de `sessionClassifier.ts` (`isExplicitLongRunTitle()` élargi + règle `>= 13 km`/`>= 80 min` et zone `11–13 km`/`70–80 min` avec bloc intégré).
- `2026-12-24` (Bandeau semaine & dock) : Retrait sous-titre dates sous `Semaine X`, flèches `<`/`>` masquées sur mobile `< 720 px`, autorisation permanente de commit/push/déploiement enregistrée.
- `2026-12-23` (Mode guidé Renfo) : Simplification hybride de `GuidedWorkoutModal.tsx` (retrait tempo/vibreur/bip/repos auto, pastilles `36 px`, Bilan pré-coché si 0 série, `painScore` `0–10`).
- `2026-12-22` (Forme & Charge Option 3) : Refonte `FitnessLoadChart.tsx` & `readinessHelper.ts` (double panneau SVG, lissage ATL 3j, jauge 5 zones, scrub tactile/clavier).
- `2026-12-22` (Fix 422 `injury` & Obsidian Track) : Mapping `injury` `1–4` dans `TrainingContext.tsx`/`intervalsApi.ts` ; passage sombre OLED `#07080A` et épuration textuelle globale.
