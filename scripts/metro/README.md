# Clip judge

A small network that looks at single frames and answers: is a cheat overlay drawn on this picture, is it Metro Royale, is it a fight, or is it the game's own report review. `scripts/metro_index.py` uses it to find clips, `scripts/metro_visible.py` to tell how clearly the cheat is drawn right before every kill. Both run on a GitHub runner; the site and the offline bundle never load it.

- `overlay-1.onnx`: input `frames` (n × 3 × 448 × 800, RGB, 0–255). Outputs `overlay` (n), `scene` (n × 3: Metro Royale, fight, report review), `style` (n × 96, the look of the overlay) and `area` (n, the painted share of the picture, used only to order the feed).
- `metro.json`: thresholds, the centre of the style space and the style vectors of the owner's 13 own edits. A vector is 96 numbers and cannot be turned back into a picture. The videos themselves are not in this repository.

## Rule

A clip is accepted when at least two frames show an overlay, the clearest third of all frames is strong on average, the frames look like a Metro Royale fight, and the clear frames do not come from the report review (`Judge.cheats`, `Judge.verdict`). The report review paints every player by itself, so it looks like a cheat although nobody is using one.

## Clips for a person

The network was never shown modified files of the game, which paint players and things in flat colours without a line or a box around them. It turns such clips down. So `paint` in `scripts/metro_index.py` measures how much of a picture is pure red, green, blue or violet, and a clip with two such pictures, or with an overlay a little under the bar, is written into `near` of `state.json`. It is not in the feed. A person looks at it and decides:

- a good one goes into `accepted.json` as `{id: {title, author, duration, preview}}`, the way the search names it, and the next round puts it into the library;
- a foreign advert goes into `src/metro-refused.json` with the reason.

The workflow with `again` asks for modified files once more and looks a second time at known clips whose captions have the words of cheats. `RULE` tells which of them were seen by the present rule.

## Training

- Architecture: the first 13 blocks of torchvision's MobileNetV3-Large (stride 16) with a heat map of 28 × 50 cells. The overlay score of a frame is the mean of the five strongest cells, so a small skeleton far away counts as much as a large one.
- Material: frames of public Kuaishou previews labelled by eye, overlays drawn by a script on ordinary gameplay (skeletons, boxes, corner boxes, glowing bodies, lines, labels), drawn decoys that are not cheats (captions, banners, rings, bars), and the owner's edits, which were used only on the owner's computer.
- Hard negatives: bright skins and chains of the player's own character, scope reticles, loot beams, smoke, menus, PC PUBG and other games.

## Measured

The rule was applied to 19 375 clips that the real search had found and that never took part in training. Every clip it accepted was then looked at by eye:

- it accepted 19 clips, 15 of them rightly. The four wrong ones showed no cheat;
- 20 suitable clips are known among them and it found 15. Suitable clips that nobody noticed are not counted, so the real share is lower;
- suitable clips are rare: about one in four hundred of all clips the search returns.

The library started with 53 clips that were all confirmed by eye. Everything after that is added by the network alone.

On 25 December 2026 a wide search asked 14 099 questions, none of them among the 12 000 the library remembered, and brought 5 788 clips the library had not seen:

- the rule accepted 11. All 11 show a cheat in Metro Royale;
- 6 of the 11 were left out by eye: names of foreign cheat shops or bots over the whole picture, or a cheat menu that covers it. The network does not know what an advert is, so clips added by the network alone can carry one;
- the first half of the questions brought 4 111 new clips and the second half 1 571, so this search is close to its end.

## Whole matches

`scripts/metro_matches.py` looks for recordings of 8 to 40 minutes. The rule is the one above and four more conditions: a cheat on at least a quarter of the frames, in at least five of eight equal parts of the recording, the game on at least 70 % of the frames, and a picture at least 1.2 times as wide as it is high.

Of the 187 recordings of that length found on 25 December 2026 none passed. The clearest one reached .58 where .9 is needed, and it is PUBG for the computer. People who show a cheat post short clips; the longest one in the library lasts 4 minutes and 20 seconds. An original of 12 to 18 minutes weighs 115 to 489 MB.

## Limits

- Thin lines on a distant enemy can be lost at 800 × 448. A clip without two clear frames is rejected.
- The network sees pictures, not intentions. Staged, edited or demonstration footage looks the same as real use.
- "Fight" is the weakest of the four answers and is only used to drop obvious non-gameplay.
