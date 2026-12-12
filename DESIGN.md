# Hitori Cut: a light gallery for footage

## Direction

Designspiration is the visual reference: a compact masthead, white space, tightly set dark titles, quiet controls and media that carries its own colour. Hitori Cut is still a working editor, not a discovery feed. Keep the existing tabs, labels, editing order and actions. Don't add search, social buttons, stock thumbnails or a promotional splash screen to imitate the reference.

## Surfaces and hierarchy

- Wall `#fff`, control surface `#f5f5f5`, divider `#dedede`, text `#181818`, secondary text `#606064`. Reserve blue for focus or selection and semantic colours for real statuses.
- Use the bundled Manrope variable fonts for the shell and editing desk, with a local sans-serif fallback. Large titles identify the current workspace; compact labels and explanatory text support the controls.
- The masthead groups the brand, three workspace tabs and local-file utilities on desktop. On mobile the tabs occupy their own row. Settings and media tools reflow without changing their keyboard order.
- The welcome screen layers two original local illustrations: a blue-hour mountain eclipse and a curved contact print. The archive reuses the landscape crop. The import and archive headings stay compact to give the footage priority. Saved videos and import results use a responsive gallery without reordering files. The editor's empty preview uses monochrome graphics, not a fabricated gameplay thumbnail.
- Keep media geometry and content separate from the theme: no global filters, video colour treatment, changes to burned captions, or changes to the hsoftt watermark. Status and selection must be visible on the light backgrounds; preserve keyboard outlines and reduced-motion preferences.

- Keep named projects separate from final MP4s and lightweight autosave. Recent edits appear only when available, using real local footage, duration and file count. Clearly distinguish browser storage from portable JSON.
- Use one time window for video, audio, the ruler and playhead. Waveforms reflect decoded audio, never decorative bars. Preserve independent music timing for video-only edits and expose selection preview before a destructive action.

## Implementation

`src/gallery.css` loads the late, presentation-only styles for the shell, editor, collections and tools. Preserve the timeline interval geometry, native playback controls, panel semantics, hidden states, file pickers and accessible names. The standalone sound-pack receiver has its own stylesheet. HTML and installable-app theme colours match the white canvas before startup.

`src/afterglow.css` is the final interaction layer. Use one finite opening sequence and short input-driven transitions. Limit pointer parallax to the welcome artwork on fine pointers. Under reduced motion, keep the static composition, all selection cues and the same layout. Do not animate seeking or timeline geometry.

Bundled Manrope font files ship with their existing license (`public/licenses/manrope-OFL.txt`). No external fonts, reference-site assets or tracking are required.
