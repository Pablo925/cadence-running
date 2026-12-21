# Cadence — Suivi d'entraînement running

Application PWA personnalisée (ordinateur & Google Pixel 11 Pro) synchronisée en temps réel avec l'API [Intervals.icu](https://intervals.icu).

## Confidentialité
- Ce dépôt contient uniquement le code applicatif et les 15 planches d'exercices de renforcement.
- **Aucune donnée personnelle** (sorties, calendrier, suivi santé) ni **aucune clé API** n'est stockée dans le code.
- Chaque appareil se connecte directement à Intervals.icu ; la clé API reste stockée uniquement dans le `localStorage` du navigateur local.

## Utilisation & Synchronisation temps réel
1. Ouvre l'application en ligne.
2. Récupère ta clé API dans **Intervals.icu → Paramètres → Developer Settings → API Key**.
3. Colle la clé sur l'écran d'accueil de Cadence et clique sur **Connecter & synchroniser**.

## Installation sur Google Pixel 11 Pro (PWA)
1. Ouvre l'URL HTTPS de l'application dans **Google Chrome**.
2. Appuie sur le menu **`⋮`** → **Ajouter à l'écran d'accueil** → **Installer**.

## Développement local
```bash
npm install
npm run dev
```
