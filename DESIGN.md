# Hitori Cut: a graphite editing desk

## Direction

Use a quiet, dark studio by default with a switchable light gallery. Keep the monitor and filmstrip in view together, with one full-width timeline below the player. Keep the first interaction direct: scrub, split, select, trim or remove. Offer range selection explicitly or with Shift-drag. Hitori Cut is a working editor. Keep the existing tabs, labels, editing order and actions. Don't add social buttons, stock thumbnails or a promotional splash screen to imitate the reference. The one discovery feed lives in the Kuaishou tab: a single centred clip per screen, its actions in a rail beside it (below it on phones), no thumbnails grid and no counters of likes.

## Surfaces and hierarchy

- Night: canvas `#101116`, panels `#191b23`, raised controls `#232631`, type `#edf0fa`, annotations `#a6aabd`, lilac selection `#b7a1ff`, mint audio `#76ddbe`.
- Day: wall `#fff`, control surface `#f5f5f5`, divider `#dedede`, text `#181818`, secondary text `#606064`. Reserve blue for focus or selection and semantic colours for real statuses.
- Use the bundled Manrope variable fonts for the shell and editing desk, with a local sans-serif fallback. Large titles identify the current workspace; compact labels and explanatory text support the controls.
- The masthead groups the brand, four workspace tabs and local-file utilities on desktop. On mobile the tabs occupy their own row. Settings and media tools reflow without changing their keyboard order.
- The night welcome screen layers a moonlit city panorama and foreground cables. The light version uses a mountain eclipse and a curved contact print. All illustrations are original local assets. The archive reuses the landscape crop. The import and archive headings stay compact to give the footage priority. Saved videos and import results use a responsive gallery without reordering files. The editor's empty preview uses monochrome graphics, not a fabricated gameplay thumbnail.
- Keep media geometry and content separate from the theme: no global filters, video colour treatment, changes to burned captions, or changes to the hsoftt watermark. Status and selection must be visible in both themes; preserve keyboard outlines and reduced-motion preferences.

- Keep named projects separate from final MP4s and lightweight autosave. Recent edits appear only when available, using real local footage, duration and file count. Clearly distinguish browser storage from portable JSON.
- The automatic edit has one obvious action. The finished video stands in the centre, its facts and actions beside it (below it on phones). Progress shows the real stage, measured share and elapsed time, never an invented one. Setup, phrases and mix are folded away after the first use.
- Use one time window for video, audio, the ruler and playhead. Waveforms reflect decoded audio, never decorative bars. Preserve independent music timing for video-only edits and expose selection preview before a destructive action.

## Implementation

`src/gallery.css` loads the late, presentation-only styles for the shell, editor, collections and tools. Preserve the timeline interval geometry, native playback controls, panel semantics, hidden states, file pickers and accessible names. The standalone sound-pack receiver has its own stylesheet. HTML starts dark and restores the stored theme before the first paint. Keep night overrides scoped to the theme attribute. `src/splice.css` contains shared desk geometry and controls.

`src/afterglow.css` and `src/studio-night.css` style welcome interactions. Use one finite opening sequence and short input-driven transitions. Limit pointer parallax to the welcome artwork on fine pointers. Under reduced motion, keep the static composition, all selection cues and the same layout. Do not animate seeking or timeline geometry.

Bundled Manrope font files ship with their existing license (`public/licenses/manrope-OFL.txt`). No external fonts, reference-site assets or tracking are required.
