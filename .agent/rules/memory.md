---
trigger: always_on
description: "Lit et maintient la mémoire partagée du projet (.agent/MEMORY.md) à chaque tâche."
---

# Mémoire partagée du projet

- Avant de commencer toute tâche non triviale, lis `.agent/MEMORY.md` pour t'aligner sur l'état actuel du projet, ses contraintes et les décisions déjà prises.
- Respecte strictement les contraintes, conventions et décisions d'architecture qui y figurent.
- À la fin de chaque tâche importante, mets directement à jour `.agent/MEMORY.md` (en suivant la procédure de `.agent/workflows/sync-memory.md` : fusion des nouveautés, élagage de l'obsolète, 150 lignes max, aucune donnée personnelle ni clé API), puis mentionne brièvement cette mise à jour dans ta réponse.
