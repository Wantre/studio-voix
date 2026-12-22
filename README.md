# Studio voix

Un studio de musique complet dans le navigateur : crée une prod, enregistre ta voix, enlève tes respirations, règle l'autotune, mixe et exporte.

**[Ouvrir le studio](https://wantre.github.io/studio-voix/)** (rien à installer, Chrome ou Edge conseillé)

![L'accueil dans le monde Éclipse](docs/accueil.jpg)

## Ce qu'on peut faire

**Créer**
- Un morceau complet en un clic : 9 styles (trap mélo, drill, boom bap, planant, afro, jersey, phonk, house, lo-fi), écrits dans ta tonalité et modifiables note par note
- 31 instruments, 8 batteries, piano roll, boîte à rythmes avec swing et roulements, automation
- Fredonner une mélodie ou beatboxer une batterie : ta voix devient des notes
- Importer MP3, WAV ou MIDI, avec tempo et tonalité trouvés automatiquement

**Chanter ou rapper**
- Anti-respiration : les souffles avant les phrases sont repérés et baissés, avec trois réglages (respirations, sensibilité, bruit de fond)
- Autotune calé sur la gamme du morceau, et chaque note se corrige à la main
- 12 styles de voix, doublages et harmonies, plusieurs prises en boucle
- Paroles avec rimes en couleur, compte des syllabes et prompteur
- Un [assistant voix](https://wantre.github.io/studio-voix/voix.html) qui écoute ta voix et règle l'autotune pour elle

**Finir**
- 19 effets, table de mixage et « Mixer pour moi », qui règle les niveaux tout seul
- Export WAV, pistes séparées, MIDI et projet complet

![L'arrangement et la batterie](docs/morceau.jpg)

## Quatre mondes

L'interface change de matière et de couleurs selon le monde choisi. Le décor 3D réagit à la musique. En vue Scène, chaque piste devient un objet : tire-le vers le haut pour monter le volume, sur les côtés pour le placer à gauche ou à droite.

| Éclipse | Escalier |
| --- | --- |
| ![Éclipse](docs/scene-eclipse.jpg) | ![Escalier](docs/scene-escalier.jpg) |
| **Marée** | **Sillons** |
| ![Marée](docs/scene-maree.jpg) | ![Sillons](docs/scene-sillons.jpg) |

## Vie privée

Ta voix n'est envoyée nulle part : tout le calcul se fait sur ton appareil. En ligne, les morceaux sont gardés dans ton navigateur. Effacer les données du site les efface aussi, donc exporte tes projets importants (Fichier, Exporter le projet complet).

## Sur ton PC

La version locale range tout dans un dossier `prises` et exporte aussi en MP3. Il faut [Node.js](https://nodejs.org), et [ffmpeg](https://ffmpeg.org) pour le MP3.

```
git clone https://github.com/Wantre/studio-voix.git
cd studio-voix
node server.mjs --open
```

Sous Windows, un double-clic sur `Lancer.bat` suffit.

## À savoir

- Pas de plugins VST : un navigateur ne peut pas les charger.
- Pas de travail à plusieurs en temps réel.
- Mets un casque filaire pour enregistrer, puis mesure le décalage une fois dans Outils, Micro et casque.
- Utilisable sur téléphone, mais pensé pour un ordinateur.

## Technique

JavaScript, Web Audio, AudioWorklet et WebGL 2, sans aucune dépendance. Les sons, les décors et les textures sont calculés par le code.

```
npm test                          # moteur audio
node test/studio.mjs sortie       # parcours complet dans Chrome
```
