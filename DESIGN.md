# HITORI CUT: night studio

## Brief

Replace the pale, fine-type interface with a comfortable non-white editor, visibly heavier typography and substantial controls. Keep all editing, Kuaishou and local sound-library behavior.

## Direction

A slate-blue editing desk, not a neon gaming landing page. Preview is the dark monitor; the media shelf and settings are quieter surrounding tools; the full-width source sequence shows complete recordings in their original order, not editable cuts.

```text
[ HITORI CUT                                  offline / source ]
[ Video ] [ Kuaishou ]
[ Large, heavy title                        project actions   ]
[ media + sounds ] [ preview monitor ] [ settings + selection ]
[ complete source ranges / soundtrack                        ]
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

## Complete-video desk refinement

The current task is preparation, not automatic highlight editing. The title and guide say what the app really does: add a video, choose sound/logo, save the entire recording. Numbering represents these real steps; no decorative score or fabricated readiness counter is shown.

- Keep the established slate/Manrope language rather than replacing it with a fashionable unrelated theme. Darker monitor, lifted media shelf, substantial controls and restrained mint for real selected/ready states.
- Keep page chrome compact so the upload/monitor tools remain near the first screen. Portrait and landscape presets remain shortcuts, not a second competing editor.
- Save is beside the monitor and at the final source-sequence check. An experimental fixed save dock was removed after it obstructed the source-restore button in an actual interaction test. No floating action bar covers the user's controls. The tall preview panel stays in normal flow rather than sticking beyond a short desktop viewport and making its bottom controls unreachable.
- Source/output facts are genuine geometry and selected settings, with no invented source FPS/detail. Progress shows measured elapsed time and the encoder's fraction, not a guaranteed ETA.
- Sound shelves have explicit selected/playing states, bounded scrolling and safe destructive actions. A mobile library does not expand into an unbounded list of 100 sounds.
- The hsoftt wordmark uses its genuine alpha channel at 45% visibility by default, with no Telegram icon or call to action. The same proportional lower-right rectangle is shared by preview, native rendering and software rendering; the image is not a CSS-only promise.
- "My copies" is a practical data-safety surface: local original audio bytes and names can be saved/restored, while project JSON and the offline app are honestly distinguished from media backups.
- Maintain visible focus, reduced motion, comfortable touch targets and 320px operation. Local user media can lack captions; do not mistake automated interface checks for complete media accessibility certification.

## Font provenance

Manrope by its upstream authors, redistributed unchanged with `public/licenses/manrope-OFL.txt`.

Downloaded static Google Fonts v23 assets:

- Cyrillic: `https://fonts.gstatic.com/s/manrope/v23/xn7gYHE41ni1AdIRggOxSuXd.woff2`
- Latin: `https://fonts.gstatic.com/s/manrope/v23/xn7gYHE41ni1AdIRggexSg.woff2`

The two font files total 38,884 bytes. Both are included in the web/offline distributions and served from the application's own origin.
