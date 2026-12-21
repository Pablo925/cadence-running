---
description: Synchronise et compacte la mémoire partagée du projet (.agent/MEMORY.md) avec la session en cours.
---

# Synchroniser la mémoire partagée (`/sync-memory`)

1. **Lire la mémoire existante** : ouvre `.agent/MEMORY.md` (ainsi que `git status` / `git log -n 5 --oneline` si utile pour confirmer les changements récents).
2. **Résumer la session en cours** : identifie de façon concise :
   - les **décisions prises** (architecture, conventions, UX, compromis) et leur justification,
   - les **fichiers clés modifiés ou créés**,
   - les **nouveaux pièges / contraintes** découverts ou bugs résolus à ne pas réintroduire,
   - les **prochaines étapes** et chantiers encore ouverts.
3. **Mettre à jour `.agent/MEMORY.md`** :
   - Fusionne les nouvelles informations dans les sections appropriées (`Vue d'ensemble & Stack`, `Décisions d'architecture`, `État actuel & En cours`, `Pièges connus & Contraintes`, `Journal récent`).
   - Mets à jour la date de dernière mise à jour.
   - Supprime ou condense les éléments obsolètes (chantiers terminés, détails dépassés) et garde uniquement les **5 à 10 dernières entrées** dans `Journal récent`.
   - Vérifie que le fichier reste **strictement sous 150 lignes**, sans aucune donnée personnelle ni clé API.
4. **Présenter le résultat** : affiche à l'utilisateur un bref résumé des ajouts, suppressions/archivages effectués et des prochaines étapes retenues.
