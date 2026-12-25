# HITORI CUT: a montage desk

## Direction

A tool for making videos, not a landing page. The footage is the only thing with colour; everything round it is graphite without a tint. No hero pictures, no gradients, no glow, no cards inside cards, no text that explains what a label already says.

Every workspace is the same desk: material on the left, the picture in the middle, what belongs to the chosen thing on the right, tracks below. The person learns it once.

## Where things live

- `src/ui/tokens.css`: every colour, size of type, radius, shadow and duration. No other file names a colour. Night is the default, `data-theme=day` is the light one.
- `src/ui/base.css`: buttons, fields, chips, ranges, switches, progress, notes, dialogs.
- `src/ui/shell.css`, `Shell.tsx`: the bar at the top, the rail with the four workspaces, «Ещё».
- `src/ui/desk.css`, `Monitor.tsx`, `Timeline.tsx`, `Tabs.tsx`: the montage desk for the short reel and for YouTube.
- `src/ui/feed.css`, `archive.css`, `editor.css`: the other three workspaces.
- `src/ui/glyphs.ts`, `Glyph.tsx`: one family of icons (Phosphor, regular weight), only the ones in use.

## Rules

- **Colour means something.** Cyan: playing, chosen, in work. It is the accent of the captions and of the channel in the finished videos as well. The tracks have their own dull colours: narration cyan, shots amber, music green. Green, amber and red are kept for done, careful and broken. White is the main button, and there is one on a screen.
- **Type.** Onest for the interface, Martian Mono for times and numbers that change, Unbounded Black only for the name and for what is burnt into the videos. Six sizes, 11.5 to 30 px.
- **Space** goes in steps of 4. Panels touch each other with a hairline between them, like in an editing program; only what floats has a shadow.
- **Words.** Short plain Russian, no praise for the program, no exclamation marks. A button says what happens. Numbers are real: a stage, a measured share, the time that has passed.
- **Movement** is short (0.14 s, 0.28 s) and only answers the person. With reduced motion there is none.
- The theme never touches the video: no filters over the picture, the same captions and the same logo in both.
- Everything works with the keyboard, focus is always visible, the panels keep their names and roles.
- On a phone the rail goes to the bottom, the desk becomes one column: picture, tracks, finished videos, settings. Empty tracks and an empty list are not shown there.
- For a finger every target is 44 px, and fields have letters of 16 px, so that an iPhone does not zoom into them (`src/ui/touch.css`).
- A film is shown by its cover: in the list, and in the player until play is pressed. What lies in the person's folder already is not asked to be downloaded with a white button.
- Finished films stand in the list as covers over the whole panel, and their titles go without the tail they all share. Phrases of the narrator are never cut, kills are short ticks on the track.
- A problem or unfinished work is one short strip: what happened, what comes next, and its buttons in one line. It never lies on the settings.
- The picture of the videos has its own look (stamps, comic cards, paint, posters). None of it comes into the interface.

## Fonts and icons

Onest 1.x and Martian Mono (variable, Cyrillic and Latin subsets of Google Fonts) and Unbounded Black are served from `public/fonts`, licences in `public/licenses`. Manrope is only used for the small lines burnt into the videos. The icons are paths from Phosphor Icons 2 (MIT). Nothing is loaded from elsewhere.
