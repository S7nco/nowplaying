YOUR OWN FONTS
==============

Put font files (.ttf, .otf, .woff or .woff2) in this folder, or a whole
downloaded font folder. Unzip downloads first.

Then refresh the Theme Editor: they're at the end of Text > Font.
Files here are not tracked by git, so your fonts stay private.

HOW THEY'RE NAMED
A font is called what its file is called, without the weight:
    Open_Sans-Regular.ttf and Open_Sans-Bold.ttf are both "Open Sans",
    and the font weight settings pick between them.

IN A THEME YOU WRITE
Use the name, no @font-face needed:
    --font: "Open Sans";

GOOD TO KNOW
-   A theme you share only has the font's name in it. Anyone who uses it
    needs the font file in this folder too.
-   When you update Now Playing, copy this folder to the new version.