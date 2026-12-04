# AfficheTonFa

AfficheTonFa est une plateforme statique de cartographie documentaire interactive. Son tableau Three.js met en scène des fiches sourcées et leurs relations, tandis qu'une vue documentaire reste accessible sans WebGL.

> Les fiches sont ajoutées une par une, avec leurs sources et relations vérifiées. Le projet fournit un outil documentaire ; il ne déduit aucune culpabilité par association.

## Démarrage

```bash
npm ci
npm start
```

Ouvrez `http://localhost:4200/`. Maintenez `Maj` pendant le déplacement d'une fiche. La souris, le tactile et les flèches du clavier contrôlent la caméra.

## Accès et édition du contenu

Le navigateur ouvre la carte et les dossiers avec le mot de passe d’accès. Les fichiers publiés sont chiffrés en AES-GCM. La clé est dérivée du mot de passe avec PBKDF2 dans le navigateur à chaque nouvelle ouverture. Le mot de passe est à conserver hors du dépôt. Les versions antérieures ont déjà été publiées dans l’historique GitHub.

Pour éditer la carte, ouvrez l’archive avec un fichier local contenant le mot de passe, puis modifiez les fichiers dans `private-content`. Ce dossier est ignoré par Git. Après édition, chiffrez à nouveau le contenu avant le build.

```bash
npm run open:content -- /chemin/prive/code-acces.txt
npm run seal:content -- /chemin/prive/code-acces.txt
```

## Vérification et build

```bash
npm run check
```

Le build GitHub Pages est généré dans `dist/web/browser` avec le chemin de base `/AfficheTonFa/`. Le déploiement reste manuel via l'action **Build and deploy GitHub Pages**, afin qu'aucune mise en production publique n'ait lieu sans décision explicite.

## Paquets

- `@affichetonfa/shared-types` : contrats et validation JSON ;
- `@affichetonfa/board-core` : moteur Three.js sans dépendance Angular ;
- `@affichetonfa/board-web-component` : intégration `<investigation-board>` ;
- `apps/web` : application Angular et route iframe.

Consultez la documentation d'[architecture](docs/architecture.md), du [contrat de données](docs/data-schema.md), de l'[intégration](docs/embedding.md), du [développement](docs/development.md) et de la [politique éditoriale](docs/editorial-policy.md).
