# HITORI CUT: night studio

## Brief

Replace the pale, fine-type interface with a comfortable non-white editor, visibly heavier typography and substantial controls. Keep all editing, Kuaishou and local sound-library behavior.

## Direction

A slate-blue editing desk, not a neon gaming landing page. Preview is the dark monitor; the media shelf and settings are quieter surrounding tools; the full-width timeline remains the place where footage is arranged.

```text
[ HITORI CUT                                  offline / source ]
[ Montage ] [ Kuaishou ]
[ Large, heavy title                        project actions   ]
[ media + sounds ] [ preview monitor ] [ settings + selection ]
[ timeline clips / soundtrack                                ]
[ output details                                 export MP4  ]
```

On tablets the settings span both columns; on phones the shelf, monitor, settings and timeline form one column. Text and controls are not shrunk to fit a desktop arrangement.

## Tokens

- Canvas: `#101722`, low-chroma blue graphite.
- Shelf: `#192332`, a lifted slate surface.
- Raised control: `#222f43`.
- Text: `#edf2fb`, softened off-white; secondary text `#a8b6cd`.
- Selection/action: `#c0caff`, pale periwinkle with dark text.
- Successful output: `#a5dfc7`, muted mint, reserved for export/success.

Manrope, self-hosted variable Cyrillic and Latin subsets (400–800), SIL Open Font License. Headings use 800; control labels 700–800; explanatory copy 500–600. Main desktop heading is 45 px, panel headings 18–23 px, controls 12–15 px. Small operational notes remain at least 11–12 px, not the previous 9 px.

## Restraint / review against the brief

- No white surfaces, neon accents, gradients, stock gamer artwork or decorative counters.
- Surface differences encode the actual editor hierarchy, not identical promotional cards.
- Heavy type and filled action controls provide the weight requested by the user; icons use stronger strokes or filled silhouettes.
- Only the preview has a pronounced shadow. Focus outlines remain clear and keyboard-accessible.
- Dark browser controls, an initial dark HTML background and matching PWA chrome prevent bright flashes. No runtime font CDN request.
- No ambient animation. Reduced-motion preferences also disable control transitions.
- Changes concern presentation and copy, not codecs, separation models, stored sound IDs/database names, quotas or server services.

## Font provenance

Manrope by its upstream authors, redistributed unchanged with `public/licenses/manrope-OFL.txt`.

Downloaded static Google Fonts v23 assets:

- Cyrillic: `https://fonts.gstatic.com/s/manrope/v23/xn7gYHE41ni1AdIRggOxSuXd.woff2`
- Latin: `https://fonts.gstatic.com/s/manrope/v23/xn7gYHE41ni1AdIRggexSg.woff2`

The two font files total 38,884 bytes. Both are included in the web/offline distributions and served from the application's own origin.
