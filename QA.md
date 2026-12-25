# Verification notes

## Automated checks

- 909 TypeScript unit tests, including import URL/MP4 validation, absolute client timeouts, audio PCM/remux checks, plus the original editor coverage:
- Original coverage includes analysis, planner, project validation, FFmpeg command construction, audio probing, output dimensions/SAR, clip boundaries and the thirty-second ceiling.
- TypeScript type check and Vite production build pass.
- `npm audit`: zero reported vulnerabilities for the locked dependency tree at verification time.

## Both public sites as a new visitor sees them (v2.4.1)

Version 2.4.0 was opened on GitHub Pages and on Cloudflare in Chrome on Windows with an empty profile, on GitHub machines. On both: every page at the width of a desk and of a phone, four clips of the feed, a clip taken into the editor, an own recording exported at 1080p60 and found again in the archive, the offline copy (99 files, about half a minute, 310 MB) with an export without network, and four reels, two with the voice of the site and two with own narrations. No page threw an error; one request to GitHub was answered with 503 and the reel was made all the same.

**Found and repaired.** Kuaishou shows its pages to the importer no more, so «По ссылке» refused every link, even of clips that play in the feed. Those are fetched directly now; for any other link the site says plainly what a person can do. The menu still called the version 2.3. On both sites the button for a long video was pressed too: one film was made, the other broke off after 23 minutes, because 2.4.1 was published meanwhile and the scripts of 2.4.0 were gone. Since then `scripts/keep-parts.mjs` leaves the parts of earlier builds beside the new ones for two days.

## Films that differ, and a third round of repairs (v2.4.0)

All tests, the types and the build ran on GitHub machines on the joined state; each repair has its own test. Six films of ten to twelve minutes were made shortly before the release from the same line of work, each with an opening scene, a kind of cover and a title of its own; their pictures were looked at, their sound was only measured. Not tried by hand: a phone, a full disk and two real tabs on one draft.

## A second round of repairs (v2.3.2)

All tests, the types and the build ran on GitHub machines on the joined state. Each repair has its own test. Not tried by hand: a phone, a browser that saves nothing, and a real lost connection in the middle of a film. No new film was made with this version before the release.

## Repairs of export, editor, offline copy, series and feed (v2.3.1)

All tests, the types and the build ran on GitHub machines on the joined state. The repairs were written side by side and each has its own test. Not tried by hand: the offline copy on a full disk, and a lost connection in the middle of a real film.

## Films people stay for, and work that survives a crash (v2.3.0)

**Two whole films** were made with the one button from the public feed, in Chrome on GitHub machines without a graphics card (720p30), from the joined state shortly before the release. 11:24 out of 13 clips with 67 kills took 40 minutes, 10:38 out of 8 clips with 63 kills took 35. Loudness −14.0 LUFS, peak −1.6 dBFS or lower, the page needed up to 227 MB. Title, named chapters, tags, first comment, subtitles and three covers were there. One beginning, one set of covers and both texts were looked at, not the whole films.

**What these pictures show and is not good yet.** The player cut out for a cover can have a ragged edge. In one film the paint after the opening fight said «Катка 2» before the hello; the matches are counted from the hello on now, which is tested on the plan but not yet seen in a film. Six clips were in both films: each was made by a browser of its own that knew nothing of the other.

**Three reels** were made in a row from the same state: 16.5 to 17.3 s, 5 to 8 kills, −12.8 LUFS, 30, 48 and 60 fps after their recordings. The window that goes after the enemy is tested with made-up marks, not on a phone.

**Newer than these films and reels, and proven only by unit tests:** no reel without a kill, scenes that begin before the shot, words off the crosshair, kills louder than the talk, the line of the whole film, the ready voice of the site. The word about a browser that cannot make videos and the larger targets for fingers have no test.

**Titles and texts.** Every kind of story is tested for its condition: no number that was not counted, nothing about walls unless the cheat is seen, no «целая катка» over clips. Nobody knows yet whether they bring more clicks.

**Structure.** With made-up recordings: results, clapper boards and test pictures go, every hit stays, the opening fight is counted once and all times move with it, a whole match keeps its long ways.

**Music and tricks.** Turns, drops and swells are tested on the plan and on computed sound: a drop begins at its moment, the voice is not pushed by hits, blocks of any size give the same sound. A second look counts no kill twice, and what comes later moves by its length. Nobody has listened to a whole film.

**Endurance.** The memory of the work, the countdown, the press for the folder, three broken attempts, a second tab, a sleeping computer, a full disk and half-written files are tested with a made-up browser and folder. A real computer was not switched off in the middle of a film, and no endless series ran for a night. A trial of this part in a real browser on GitHub ended before the page opened, so it shows nothing.

**Status lines of another cheat.** Found by pure green letters that stand still in most pieces. A long video passes such a clip of the feed over and blurs nothing there; a reel, which never shows the sides, may still take it. Letters of another colour in a corner are not found.

**The desk** was looked at in Chrome at the size of a computer and of a phone: empty, working, finished, failed, a list of films, night and day; that was before the last changes of its start page. No real phone was used.

**Not checked:** 1080p films of this version, a film out of a real whole match (the list of whole matches was empty in the trials), other browsers than Chrome.

## One button for YouTube (v2.2.0)

**One press, one film.** The button «Сделать видео» was pressed in Chrome with clips of the public feed: it chose the clips, joined them in the order of play, found every kill and shot, spoke, drew three covers and wrote title, description, tags, chapters and subtitles. A film of 13 minutes with 7 clips and 59 kills took 27 minutes on a laptop with four threads that had other work; the memory of the page stayed below 160 MB. A series was started and stopped: the finished films stayed, each in a folder of its own.

**The voice.** 479 of 481 lines are recorded. They were chosen from more than a thousand takes by recognition, stress, pauses and loudness (−16 LUFS ± 0.2). The two others and big sums that nobody recorded are never chosen. Five simulated films took 709 lines and every one of them has a recording.

**Covers and montage.** Looked at one by one, at full size and 160 pixels wide. Stamps for two and more kills, the crown and the numbers come from confirmed kills only; the crosshair, the line of the kill and the invitation stay free.

**Honest words.** «Целая катка» is said only over one recording of eight minutes and more, «сквозь стены» only over clips in which the cheat is seen.

**Not checked:** nobody listened to a whole film, an endless series did not run for hours, and a list of whole matches is empty so far: 187 long recordings were judged and none showed a visible cheat in Metro.

## Narrations take turns, reels in a row (v2.1.0)

**Sixteen narrations in one file.** The words of fifteen new recordings were recognised with the site's own model, compared with the written texts and snapped to the sound. The file with all sixteen and the tune (14.9 MB) was opened in Chrome through the same button a person uses: every narration came with its words, no model was downloaded.

**A series.** Three reels in a row were made from the public feed in Chrome with a chosen folder: other clips and another narration each time, a file and its text for each. The memory of the page was watched through the whole run and did not grow from reel to reel. An endless series was only simulated in tests, not left running for hours.

## New look, a clearer reel, a whole match (v2.0.0)

**The look.** Every page was rebuilt on one set of colours, sizes and icons (`src/ui`), and 37 old style files are gone. Montage, feed, archive, editor and the YouTube mode were driven in Chrome and looked at in 1920x1080, 1440x900, 1280x720 and 390x844, dark and light: empty, loading, offline, a broken file, working, finished. The desk of the editor fits one screen without scrolling from 1280x720 on. Splitting, trimming, cutting, layering sounds, recording a voice, saving and opening a project and a finished export were clicked through. No real phone was used, only its size in Chrome.

**The reel.** Two reels from the same recordings were made before and after and compared scene by scene. The first scene now begins with the enemy in sight, the words stand below the line of the kill, the invitation is one strip above the fight, and dark scenes can be seen. Sharpness has the limit of the 720 lines most recordings have.

**A whole match.** A recording of 16:27 became a film of 11:50 on the built site (720p, 17 minutes of work on a busy laptop): 5 of 5 kills are called, speech covers 75 % of the time, the longest silence is 2.35 s, 114 lines and none twice. 1080p, a tune and «Как в записи» were not tried with a whole match. Nobody has listened to it.

**A missing encoder file** used to leave the export waiting for ever. Now both files are fetched first, and a missing one is an error in words.

## The game's small line at the lower edge (v1.28.0)

The game writes its version, the date and the ping in tiny letters at the very bottom left. Every video the page makes loses that strip now: the reel in both layouts with its blurred fill, the long video, the preview and both exporters.

**Where it stands.** Key frames of all 53 clips of the public feed and of nine other recordings, phones and tablets, were measured; the few on which the edge was not found by the rule were judged by eye. Counted from the lower edge of the game's own picture, the letters of the version end at 2.65 % at most, those of the ping at 4.12 % at most. A clip that somebody had cropped before and one with a blurred lower edge show no such line.

**The cut is 4.2 %**, 30 lines of 720 or 45 of 1080. For the version alone 3 % would do. The other 1.2 % take the ping along: at 3 to 3.4 % stubs of its letters stay on phones. The price is the game's health bar, which stands just as low. It is gone or a thin line is left of it, on some recordings half of it. The orange bar above it stays.

**Black bars.** Five clips of the feed and two of the other recordings have bars above and below the game, from 13 lines up, so a cut from the edge of the file would take nothing but black. The reel now looks for bars on the pieces it shows, with the rule of the long video, and they go first. With fewer than three bright looks nothing is taken for a bar. A reel from several recordings has one cut for all of them: beside one with bars the others lose as much.

**Looked at in the finished files**, made in Chrome on the built site: five reels from four recordings (three fill the screen, one shows the whole frame on a blurred fill, one comes from a recording with bars of 69 lines) and a long video at 720p from two recordings, one of them with bars (2:38, 16 kills). The lowest 8 % were cut out at ten moments of each and read: neither the version nor the ping is left anywhere, and no bars. Nothing is stretched, the logo, the counter and the invitation stand where they stood. A long video that 1.27 made from the same two recordings shows the line.

**The words.** The captions still keep off the line of the kill. That line now stands about 3 % lower on the screen, so the captions follow by .01 to .04 of the height. On 9 of 48 clips with counted kills they change from below it to above it. The reading of ammo, kills and names works on the recording as before; one reel had the same 85 shots as in 1.27.

**The editor.** A reel opened with **Править вручную** shows the same picture, and its export was the same as the reel at eight moments, point for point. An ordinary recording opened there is not cut, both sliders stand at 0. The filter of the software fallback was run by a desktop FFmpeg on two recordings and gave the same layout; the fallback itself was not run in a browser. A project saved by 1.27 opens as it was, without the cut at the bottom.

## Video for YouTube (v1.27.0)

**Two recordings in Chrome on the built site** (300 s of footage, 720p30, 3 minutes ordered, narrator on, no music, still with the sound of the recordings): 2:55 of video with 20 kills after 180 s of work, −14.2 LUFS, peak −1.8 dBFS, no stretch below −45 dBFS longer than 0.15 s. Around all 20 kills the counter changes within two frames of the game's own line. The voice model came to 22 MB, 51 phrases took 21 s. Changing two phrases and making a video again took 75 s before the last changes.

**Only the shots.** The game is now made of the reel's clean gunshots, and the sound of the recordings is not opened at all. The largest check is a video of 7:25 from eight recordings with 69 kills, made on the built site (720p30, narrator, no tune): 929 shots, 52 of them in a recording without a readable counter, by the flashes.

- *Nothing of the recordings gets in.* The sound of the MP4 was compared with the mix that the plan promises, computed again outside the browser: no delay, a match of 0.9997 or better in ten places, and 36 dB below the whole is left, the loss of the AAC. In 68 places that rest was searched for the sound the recording has there: the best match has a gain of -55 dB, the middle one -77 dB.
- *The shots stand with their pictures.* Against the frame of the video that shows the number fall: off by 0.0 to 2.1 ms on average, 4 to 12 ms either way, 95 % within 33 ms, at worst 42 ms. The even rhythm of a weapon differs from the frames of the recording itself by about as much. In another video the counter was read once more in the finished MP4: 413 falls, 407 with a sound within 70 ms, -0.5 ms on average.
- *Slow motion.* Ten rounds of a machine pistol fall into a piece at half speed. Their sounds come every 105 ms instead of 52, 2.5 ms late on average and 20 ms either way. Seen in the frames, the number stands still for twice as long there as well. In three videos no shot sounds under a held picture. No hurried piece with shots came up in these videos; that part is only covered by tests.
- *Loudness.* A track of shots is silent most of the time, so its loudness is a bad measure: with the rule for recordings one shot came out 1.4 dB over the voice in dense fire and 3.4 dB when five of six shots were taken away. Now the single shot is set. Over 40 ms it is 2.9 dB over the voice between phrases and 10.2 dB under it while somebody speaks, however many there are. In the parts of speech that have a shot in them the voice leads by 15 dB, in the band of the consonants by 10 dB, and by 5 dB in the worst tenth. The whole is at -14.1 LUFS with a true peak of -1.5 dBFS; a video with a tune came to -14.6 LUFS and -1.8 dBFS. A video without a narrator and with a few lone shots stays at -18 to -19 LUFS (computed, not made in a browser), because -14 would press every shot flat.
- *Silence.* Without a tune 111 s of the 7:25 are quieter than -50 dBFS, the longest stretch 5 s. The page says so next to the choice of the tune. With a tune there was none.
- *Time and memory.* Reading 447 s of footage took 160 s, about 0.36 s for a second; mixing and building 123 s. Only the stretches in the video are read. In a video of 1:19 three changed phrases needed 8.5 s to be read instead of 77, and the video was made again in 31 s. The small pictures of the counter are let go after some 6000 of them, and shots, speech and tune are laid down second by second: the largest process of Chrome had 436 MB, the page 48 MB. Stopping during «Ловлю выстрелы» took 9 ms.
- *The reader is shared with the reel* and was changed for long videos: counters are read in groups, and the shapes of the weapons come back from the graphics card in batches. On three recordings with 25 pieces both ways gave the same shots and weapons.

**The last check on the built site.** Three minutes at 1080p with the narrator, from two recordings with a tune (2:32, 16 kills, 365 shots, 244 s of work) and from the feed in an empty browser (2:55, 25 kills, 466 shots, 413 s): −14.5 and −14.1 LUFS, −1.5 and −1.6 dBFS, all phrases complete and in their places. Nine bursts of the two were compared by eye, frame by frame, one of them in slow motion: 108 falls of the number, 108 shots, within about one frame. The sound of the recordings was at the level of chance. The kind of weapon is a guess: a shotgun sounds like a marksman rifle, and one weapon may change its voice between two pieces. A finished video used to keep its old tune when it was made again. Now the tune and the game sound that are chosen go into it; that took 90 s for 2:57, with 1.5 s for the shots. Two reels came out as in 1.26: the same 85 and 104 shots at the same times, the narration at 0 ms, −12.7 LUFS. A reel and a video refuse each other politely, and a tune that was refused is no longer kept for the next reels. Settings stored by 1.25 and 1.26 open without a loss.

Nobody has listened to these videos: everything above is measured.

**Foreign logos beside the middle.** The look for names used to see only the middle 9:16, which is all a phone shows. The first video for YouTube therefore still carried half of a cheat's logo at 66 % of the width. Now a wide picture is looked at through three such windows. On what stands still before the kills in 37 horizontal clips of the feed the rule finds logos, menus and captions in seven and takes none of the game's own signs for one. The short video keeps the old look and its results.

**Kills read a second time.** Ten readings a second missed kills whose lines follow at once and dated others by the fire before them, up to half a second early. The long video therefore reads the seconds around every own result again at 30 a second (`closer.ts`, 13 and 16 s for the two recordings above); the short video keeps its look and its results. The browser's own readings of six recordings give 55 kills. The 20 of the video and every one on which Chrome and ffmpeg disagree were looked at in the picture: none is invented, one of two within a third of a second is missed. Chrome and ffmpeg scale a picture differently, so a rule has to hold for the browser's readings.

**Boxes that are searched.** The window with loot is a sheet with straight edges that stands still while the world moves (`panels.ts`). It was found on the one recording that shows it and nowhere in five others.

**The browser's own check** of its codecs took 20 and 40 s in a freshly opened Chrome, so the first recording is looked through meanwhile.

## The white sentence of the Chinese client (v1.27.0)

The detector knew only the light blue line of the international game. The Chinese client writes a white sentence in the middle of the screen, "you with this weapon knocked (or eliminated) that name", and every recording of it gave nothing but guesses from the sound. `src/auto/sentence.ts` reads the first word and the verb from the same ten pictures a second, by comparing them with three small pictures of these letters.

**Compared with the pictures by eye**, every line of four recordings: 59 sentences, at 640 and 720 lines, with letters of 14 to 18 pixels.

| Recording | sentences | read | events | false |
| --- | --- | --- | --- | --- |
| 49 s, phone, 1280×640 | 19 | 19 | 19 | 0 |
| 52 s, phone, 1280×640 | 14 | 14 | 13 | 0 |
| 185 s, computer, 1280×720 | 25 | 25 | 24 | 0 |
| 17 s, phone, 1016×720 | 1 | 1 | 1 | 0 |

The two sentences without an event came with a cut or within 0.2 s after what the finder took for one, and the older rule leaves such results out for both kinds of line. One event is doubtful (0.74): its line was cut off after two readings.

**The first moment.** A line fades in within one picture, and a floor with a pattern hides it for a little longer. So the reader looks back at the pictures right before it: four of the 59 results are now dated 0.1 or 0.2 s earlier, and in the pictures the line stands there already. In about six others the last picture before shows a trace too faint for it, 0.1 s earlier.

**Other sizes and poor pictures**: pieces of 8 to 10 s with 14 of these lines, not every piece at every size. At 1920×1080, 1080×540, 854×480 and with a heavy recompression (CRF 34) at the first size every line is read once, and so are the lines of the two 2:1 recordings at 1600×716; one of them, with an enemy drawn over its first word, up to 0.4 s late. At 640×360 one of four small lines is lost. **The limit** is 854×480 at CRF 34: four of 13 lines are lost and three come 0.4 to 1.7 s late. Letters out of shape are a limit as well: of a 16:9 recording stretched to 1600×716 three of four lines are read, all of them as doubtful, and of the 1016×720 one stretched to 16:9 or wider its only line is not.

**One line or two.** The game centres every line, so another weapon or a longer name moves the words by more than they ever stray by themselves (0.06 of a letter). Only a name of the same width keeps them in place, and then the letters decide. Put one right after the other in the same place, 357 of 426 pairs of real lines are two results (84 %); the rest look too much alike and count as one. The door panel that the game draws behind a name, laid over 43 real lines at five places and two heights, made two results out of one in 10 of 860 cases. Something drawn over the name for half a second did so in 30 of 430. When it stays to the end of the line, nothing tells it from a new name of the same width: about half are counted twice.

**Refused**, as they should be: a mate knocked or eliminated somebody, somebody knocked the player or a mate, first-aid kits and drinks in use, and the white Chinese captions of two other recordings. Of 3,600 made-up captions in three Chinese fonts over real pictures one passed; it began with "you" and held the verb. A nickname that ends with the very letter of "you", written right in front of "using", would pass too; the game leaves a space there. **Not read:** "that name was eliminated in the end", three times in the third recording. It does not say by whom, but the points beside it and the knocks before show that these were the player's as well.

**The usual HUD** gives the same as before: everything the finder says about 17 recordings without this sentence is identical, to the last digit, 206 events in all, and no sentence was read in 10,776 pictures of the 14 of them that have at least 540 lines.

**The part of the picture that is read** is wider now where the frame is narrower than about 2:1, because the size of the letters follows the height: in the 1016×720 recording the sentence begins left of the old part. The older reader still gets exactly its own part.

**Time of a reading** in Node on a busy laptop: 1.9 to 2.2 ms in the median with a sentence, 0.4 to 1.0 ms without one; the older reader takes 4.4 to 8.3 ms in the same run. Eight pictures are kept to look back at, about 9 MB.

`RULES` went from 4 to 5: a recording of the feed with this sentence stands there with no kills until it is counted again.

## Three sound tracks, and nothing of the recording's own sound (v1.26.0)

The recordings carry other people's songs, voices and effects, mixed at the source and packed at 50 to 70 kbit/s. Every way of separating that runs in a browser was tried on them. At best the song stayed about 11 dB under the shots and the shots came out thin, so the recording's sound is not used at all any more.

**The shots are found in the picture.** The ammo counter tells when each round left the magazine: against 198 shots marked by hand none was wrong and 99.5% were found. Where no counter can be read the muzzle flash is used, which finds about half of them. Each moment gets a clean recorded gunshot (37 of them, CC0, seven kinds of weapon). A scene with neither a counter nor a flash stays without shots.

**Measured in four finished MP4s.** Nothing of the original sound was found, down to -62 dB. The narration starts at 0 ms, is complete and has a correlation of 0.9998 with its file. The shots are off by 3 to 12 ms on average and by 46 ms at worst, in a recording of 30 frames per second. The whole is at -12.7 LUFS with a true peak of -1.1 dBFS; the narration is at -13.1 LUFS, the shots about 10 dB and the tune about 13.5 dB below it. The drop of the tune meets the first kill within 12 ms. The picture is bit for bit the one the older version made.

**Changing the tune or a volume** under a finished reel takes about seven seconds and copies the picture as it is.

**Not checked:** Firefox, Safari and phones. Silencers are not recognised.

## First the enemy, then the shot (v1.25.0)

Scenes used to begin with the shooting itself. In 15 clear recordings half of the scenes began less than 0.31 s before the first shot, and most openings in the middle of the fire, so nobody could find the enemy in time.

**Where a fight begins** was the oldest shot within 1.6 s of the last one. The sound of six recordings with 83 kills shows that the fire lasts longer: 0.7 s in the median, 3.6 s for one kill in four. Now the first shot after a pause is searched within 4.2 s, a long pause is worth a longer fight, and a cut inside the recording ends the search.

**The planner keeps time for a look** before that shot: about 1.3 s, 0.9 s in the opening, not reaching back into earlier shooting. Longer scenes leave room for fewer of them, five or six instead of seven. That was the point of the change.

**Checked by eye** on picture strips of 20 scenes from three recordings: the marked enemy stands in the picture before the first shot in nearly all of them. Where the recording itself was cut right before the fight nothing earlier exists, and such a scene counts for less. No recording that carried a voice before was lost, three more carry one now.

## Good clips that were turned away (v1.24.0)

One of the ten strongest clear recordings was never offered on the public site: five of its twenty results met five of the seven of a used recording within 0.15 s, and that was enough to call it a repost.

**What was wrong.** Kills come in bursts everywhere, so a few of them fall into step by chance. In the 53 recordings of the feed four pairs were called the same, counting the one above, and none of them was: the brightness of the pictures had a correlation between −0.27 and 0.41.

**Now the brightness of the picture has to agree** (a correlation of 0.7 or more) as soon as at least eight seconds of both can be compared. The numbers were already published for every recording. Where the brightness is not known, five results must meet, and three quarters of all results in the common part on both sides.

**A tenth of a second.** A recording of 28.8 s with eight kills, the cheat plainly drawn at every one of them, was downloaded and then refused for good: the page dated the last kill at 28.5 s and the job on GitHub at 28.4 s, and with 0.26 s left after it that kill did not count. Six kills remained, 18.1 s for a voice of 18.5 s. Now the dates that promised the edit are used when the page has just seen the same kills in the same file but falls short. In a real browser with an empty profile this recording is now the first video, 28 s after the folder was chosen.

**Clips refused for their fights by the older rules** are looked at once more.

**Checked on the same numbers.** No pair of the feed is called the same any more. Of 380 made-up copies, trimmed at both ends, darker or brighter, with every tenth result missing and times off by up to 0.18 s, 378 are found, as many as before; without the brightness 304.

## When the clear clips run out (v1.23.0)

On 24 December 2026 the feed had 53 recordings, 27 of them could carry the voice and 13 of those were clear. Sixty presses in a row were calculated on the published numbers, with the time of a look taken from the public site.

**The same choice, less waiting.** The first thirteen presses took the same clips as version 1.22. One of them went through five recordings before, 104 s by calculation and 119 s on the public site, although the numbers already said that the other four were weaker. Now it takes one, 34 s by calculation.

**The fourteenth press** used to take a recording with somebody's words without asking. Now it asks, before any download.

**Another edit of the same recording** showed one new scene of seven. Now kills nobody has seen come before the shown ones of about the same strength. The first try preferred them so much that a video of the recording with twenty results was made of knocks far away; it was thrown away after a look at the finished file, and the preference was softened. A recording with fewer than about ten results gives one video.

## The cheat should be seen (v1.23.0)

The finder's network looked at three pictures before each of the 315 results in the 27 recordings that can carry the voice. Its numbers were compared by eye with the pictures of two recordings, 32 results: bright marked enemies got 0.8 to 1, scenes without a mark 0.1 to 0.4. In 18 recordings the cheat is seen at nearly every kill of the best edit (0.9 on average or more), so nothing changes there. Nine have fights without it. They now count for less and stand lower in the order: the first recording taken shows the cheat at all 13 results, the one that led before at 10 of 14.

## Foreign names and stickers (v1.22.0)

A look through all 53 recordings of the feed on 24 December 2026 showed somebody's Telegram channel in three of them and the name of another cheat or a sticker at the top of about twenty more. Version 1.21 looked for them over the whole recording. One of its five videos made on the public site still showed the name of another cheat for two seconds, because the game had pushed it lower for a while, and large foreign letters low in the picture.

Now `src/auto/names.ts` looks only at the pieces that will be shown, nine times each, over the whole visible middle. In a fight the world never keeps still: in 180 pieces of 27 recordings only what was laid over the picture had the same edges in all nine looks. Close edges form one line. At the top such lines are cut away, a large number of enemies under a name goes with them. Lower down, dense large letters, a square sticker or a menu that is there in at least 60 % of the pieces keeps the recording out of every reel that the page makes by itself; weapons, buttons, the map and the circle of the aim do not count.

**On the 27 recordings that can carry the voice** every name seen by eye went away. 22 of them can be used, with 0 to 17.5 % cut at the top. Four are passed over: a face, large letters, a menu and a status line below 20 %. One name that would cost 19.5 % is cut away, and that recording is taken last. The look at an edit takes about 1.3 s. The job on GitHub does the same, so the page knows beforehand which recordings to leave alone; on three recordings its answer was the same as that of the page's rule on separately taken frames.

Not found: thin words that change during the fight, and small labels.

**The recording with the lowered name** and **one with a channel in three lines**, one press each: 34 and 48 s, no name left in the overview of the finished file.

**Preview against MP4** with the cut, seven moments: mean difference 3.6–6.9 of 255. **Fast exporter against FFmpeg alone**, five moments: 2.1–3.8 over the full screen, 3.3–6.2 over the blurred fill. All three calculate from the same numbers in `src/picture.ts`, which a unit test compares for every way of framing.

## The look of the reel (v1.20.0)

The heavy title, the kill counter and the invitation come from one module, `src/overlay.ts`. The preview, the fast exporter and the FFmpeg exporter only call it.

**Preview against MP4**, seven moments of one reel from the first frame to the last second: mean difference 2.1–4.8 of 255. **Fast exporter against FFmpeg alone** (a browser without WebCodecs), eight moments of a short edit with every part of the look: 1.3–3.7 of 255. Both were also compared by eye.

**Counter**: it grows on the frame where the game reports the kill. Unit tests prove that its last number equals the confirmed kills of the edit and the number in the title, that a split, moved or trimmed piece keeps its marks, and that one doubtful kill removes the counter. The first version looked for the marks by the ID of the recording and lost them when the kills came from the counted list; the test for this found it.

**Local files** with the whole look, one press to a finished file: 54 s (60 fps), 38 s (30 fps), 51 s without any network. The text for publishing, its copy button and every field of the settings were tried in the dark and the light theme and at 390 pixels without sideways scrolling. Projects without the new fields open and export as before.

The local preview server answers with `Vary: Origin`, so the offline copy cannot be reloaded from it. GitHub Pages does not; check that part on the public site.

## Automatic edit (v1.19.0)

Checked in desktop Chrome on Windows with a private narration and public clips. No media, transcript or finished video is in the repository; unit tests use fixtures drawn by code.

**Detector against manual marks**, 53 recordings of the feed (13 to 293 seconds, nine languages of names), every line marked by eye:

| | marked | found | missed | extra |
| --- | --- | --- | --- | --- |
| Eliminations | 259 | 249 | 10 | 3 |
| Knocks | 156 | 150 | 6 | 5 |

None of the three extra eliminations is invented: two are one line dated twice, one is a knock and its kill marked as a single line. The owner of a line was wrong 4 times. Six lines that were already on screen right after somebody's cut are left out on purpose. **The rules were tuned on these same recordings, so expect less on new ones.** Only the sign classifier has an honest check, learnt without the recording it is tested on: 376 of 392 lines right, 2 wrong, the rest not readable.

The rules of 1.18 were first measured on 10 recordings (52 of 52 eliminations). A wider sample of 36 showed what that hid: 24 of 156 eliminations missed, 10 false ones, and 50 false knocks beside 80 real ones. Loot rewards were the main reason, so a reward alone no longer counts.

**Kills counted on GitHub against the browser**, the same 53 recordings through FFmpeg and through Chrome: 361 results in both, 18 only in the browser, 13 only on the server. The order of the best clips is the same but for close races. In two dark recordings the mini-map is not recognised on the server, so they are cut into more pieces and only rated too low. 53 clips take about 11 minutes on one runner.

**Edits of all 53 recordings** made by the whole engine in Chrome on GitHub runners: 25 ordinary reels, 13 labelled drafts, 15 refusals because the recording has too few kills for the narration. The contact sheets were looked at one by one.

**Foreign cuts**, 20 recordings, 65 cuts marked by eye: 64 found, and 2 of 169 scopes, flashes and fast turns were taken for a cut. The rule before it found 22. In the best edits of 14 recordings the pieces that began or ended with a scrap of another picture (under 0.26 s) went from 27 to 3. Since 1.19 the edges also avoid pieces of up to half a second: in 71 edits of 38 recordings 104 of them under 0.46 s became 22.

**The public site with 1.19**, a new visitor, one press: the strongest clip of the feed at once, one download, 1 min 12 s to a finished file with 8 kills. Without the counted kills the same press downloads 4 clips and takes 1 min 23 s. A local file: 46 s. With the whole feed used up, another edit of an earlier clip: 45 s. The kills in these files were counted by eye and agree with their titles.

**Paths** (checked with 1.18), each to a decoded, playable file: automatic choice (45 s to 1 min 50 s, mostly the download), a clip of the feed, an imported link, a local file (20–46 s), recordings open in the editor, a repeated run after a browser restart with another clip and title, a remake with another opening, manual changes of a reopened reel and a second export. The ordinary whole-video export still works.

**Refusals and stops**: feed offline, media hosts unreachable, 403, a file cut short, MPEG-4 Part 2, a recording without fights, loud noise without fights, too few kills, deleted narration. Each has its own message, and the last good reel stays. A silent clip gives a normal reel. Stopping takes 0.1–0.2 seconds during analysis, rendering and a remake, and leaves the history unchanged.

**Somebody's subtitles low in the picture**: found in 11 of 13 recordings that have them, never where there are none.

**Somebody else's words over the picture**: the share of the title's place that keeps the same edges for the whole recording was 34% and 37% in the two covered recordings and 0.1–6.9% in the nine others. The limit is 18%.

**Output**: 18.47 s for an 18.07 s narration, H.264 High yuv420p 1080×1920, 30, 48 or 60 fps like the source, AAC 48 kHz about 260 kbit/s. Preview and MP4 compared at nine moments: mean difference 1.7–2.9 of 255. A 12 Mbit/s encode against a 60 Mbit/s one: PSNR 47.2 dB at 60 fps, 51.2 dB at 30 fps.

**Frame rate**: 5 of the 53 recordings run at 39 to 48 frames a second. At 30 a reel from one of them (48) showed 25.4 different pictures a second and the slowest tenth stayed for 67 ms; at 48 it shows 33.1, and 42 ms. The file has 886 even frames, the narration starts at 0 ms, and the 9 kills and 4 knocks named on the page were counted by eye. Repeated frames in the other reels (0.7%, 13% and 20%) are in their recordings already (2.3%, 14% and 20%).

**Picture**: the originals of the feed are 720p, enlarged up to 2.7 times. On identical moving and dark frames plain scaling was compared with sharpening, brightening, a large restoration network (realesr-general-x4v3, BSD-3) and twelve small ones trained to copy it on WebGPU.

| | closeness to the large network | flicker of still places | time for one frame |
| --- | --- | --- | --- |
| plain scaling (used) | 28.5 dB | 0.27–1.74 | none |
| small network, 24 channels, 8 blocks | 33.4 dB | 0.29–1.89 | 99 ms on an Intel HD 630 |
| large network | | | 3.2–5.8 s on four processor cores |

The small networks remove compression blocks and straighten lines, but bring no detail back. On a phone-sized picture the difference is hard to see, and a reel would take 30 to 110 seconds longer. So no network is shipped and nothing on the page claims one. Brightening a very dark fight only turns black into grey, and sharpening makes the blocks stand out.

**Fixed during the checks**: two close fights could overlap in the plan and stop the edit; a repeatable generator now checks thousands of plans. A crawling server held a download for minutes; the rest of such a file is now fetched in parts (0.06 → about 2 MB/s on the same clip).

Not verified: phones, Firefox and Safari, sources above 1080p, recordings with a moved or hidden HUD.

## Real browser smoke tests

Only synthetic test footage and a synthetic audio tone were used. No customer recordings or Telegram data were uploaded or included in the repository.

- Imported two 13-second H.264 MP4 files: one with audio and one silent.
- Imported a separate 40-second WAV file.
- Automatic selection created a non-overlapping 20-second timeline.
- Actual single-thread WebAssembly export produced an MP4 that the browser decoded as **720 x 1280, duration 20.0 seconds**, with mixed AAC audio.
- Repeated the workflow on the public GitHub Pages origin after caching the app, with browser network emulation set **offline**. Export succeeded without remote requests.
- Cancelled an actively encoding export. The UI recovered, no output was reported, and a new export using a fresh worker succeeded while still offline.
- Played the multi-source montage preview and observed music/video montage-time synchronization across a source transition.
- Verified the mobile layout at 390 x 844 without horizontal page overflow.
- Verified service-worker activation and caching of all runtime assets, including the WASM engine; no third-party runtime resource requests were observed.

## Workflow, drafts and microphone verification

- 128 frontend tests pass: history copying/bounds/redo, atomic/corrupt draft storage, presets/strong opening/preflight, safe media relinking, and native microphone PCM/WAV/lifecycle/worklet behavior, plus previous coverage.
- Production Chromium: output preset undo returned 720p/30 to 1080p/60 and enabled redo. Physical **K** added a visible manual mark.
- **Собрать черновик MP4** completed analysis + real encoding in one pass: **20.0 seconds, 720 x 1280 MP4** from two synthetic recordings and a library WAV.
- Reload → restore draft → reconnect original videos recovered five timeline clips, a manual mark, 720p settings and the selected library soundtrack.
- Real AudioContext/AudioWorklet browser smoke used an explicitly substituted synthetic 440 Hz microphone stream, **not the physical microphone**. Stop produced a valid 34.992-second WAV; stream tracks were ended. Saving added the recording to IndexedDB. Hardware permission/device quality are not claimed verified by this synthetic test.
- Microphone tests also cover late permission cancellation, worklet load cancellation, physical track loss, PCM memory/time ceilings, downmixing and silent monitor output.
- Stored media is not uploaded or embedded in project/draft JSON. All test recordings stay outside the repository.

## Night studio redesign verification

- Editor, Kuaishou form, stored-sound controls and output states share dark slate surfaces and self-hosted Manrope (verified browser-computed weight 800 / 46 px on the importer heading). Both Cyrillic/Latin font requests are same-origin and load successfully.
- Screenshot review at 1440 x 1080 and 390 x 844; checks at 320 px and 1024 px showed no horizontal document overflow. A five-clip timeline scrolls inside its own container, not the page. At 1024 px the settings form has two correctly separated columns.
- Native sound preview also fits the 320 px layout. Mobile form fields use 16 px text. Initial HTML background, native color scheme and PWA colors are dark.
- Idle editor and importer axe scans: **0 violations, 0 incomplete** after fixing the navigation landmark. These are automated checks, not a claim of full accessibility certification.
- Existing IndexedDB sound entries remained available after the UI update. A stored WAV plus two synthetic videos completed another real **20.0-second, 720 x 1280 MP4** export in the redesigned production build.
- All 83 frontend tests pass. Downloader/audio inference logic, database names and merchant services were not changed for this redesign.

## Persistent sound-library verification

- 16 IndexedDB tests using `fake-indexeddb`: byte-preserving CRUD/reopen, content deduplication preserving renamed metadata, metadata-only listing, concurrent writers/count/byte budgets, rollback/quota failures, commit-vs-request success, blocked/unavailable storage and version-change cleanup.
- Five browser-audio metadata tests: supported duration, input/time/size validation, decoder failure, cancellation, timeout, and temporary media/URL cleanup.
- Real production browser: batch-imported two synthetic WAVs, previewed a track, renamed it, reloaded and found both files with the saved name, then selected a stored File for the normal editor. After a full browser close/restart, remaining saved tracks were still present.
- Real export using a library-loaded soundtrack and two synthetic recordings completed as **20.0 seconds, 720 x 1280 MP4**.
- Re-uploading identical bytes kept the two-item library count. Deleting a selected item removed it from the library but retained its active montage copy.
- Library-only axe scan: **0 violations, 0 incomplete checks**. At 390 x 844, no horizontal document overflow.
- This verifies local browser storage, not server backup, cross-device synchronization or immunity to clearing browser/site data.

## Complete-video studio polish and data safety (v1.11.0)

- Clear editor path, compact numbered workflow, source/output geometry facts, save action beside the preview (not a fixed overlay covering controls), measured elapsed-time/progress, technical error details and actionable memory/capability hints. Ctrl/Cmd+S/O/Enter, safe global file dropping, undo-remove of a source and meaningful quality/source-based download names. Whole videos, natural non-AI audio, existing library and hsoftt branding stay intact.
- Kuaishou UI now follows links→sound→quality→ready files. Result cards clearly distinguish originals/upscaling/failedHD, compare original/result and route from per-result sound settings back to the shared library. The literal **Добавить свой звук** action and four-argument editor handoff remain. No extra automatic POST/reimport or backend policy changes.
- Library UX: search/title/original filename, sorting, selected/listening states, a real preview player, safe rename/delete confirmations and bounded/collapsible lists. Clone UI checked 100 sounds at 320px and synthetic microphone→10s WAV→save/reload, not a physical microphone. Recording/upload does not overwrite existing selection.
- Added **Мои копии**: content-bearing `.hitori-sounds` backups with exact byte bounds/SHA256 verification, supported-audio checks and additive, no-overwrite restore. Real browser roundtrip exported two actual WAV files (**5,251,751 bytes**) and restored them in an isolated second profile with a custom display name. Second restore added 0/skipped 2; byte-corrupted copy was rejected; both original restored sounds persisted after reload and no soundtrack was auto-selected.
- Opt-in `node --import tsx scripts/check-sound-backup.mjs 500` roundtripped **524,288,000 bytes / 4 WAVs**, archive 524,288,763 bytes, every digest verified in 3.95s; peak observed **Node** RSS 940 MiB. This is a Node format/memory check, not proof of every browser at500MiB or limited-memory-phone reliability. Default fast tests remain small.
- Fixed confirmed cancellation leak: source/music/output URLs are owned synchronously in a cleanup pool. Thumbnail generation observes AbortSignal; cancelled/unmounted preparation cannot attach a late video. Real delayed-thumbnail UI fault injection created 2 URLs/revoked 2, attached 0; immediate retry succeeded. Unit tests also cover provisional/completed URLs on unmount.
- Fixed pending-project undo-remove: open[A,B], attachB, removeB, attachA, returnB now restores[A,B] and completes recovery/unblocks export. Shared reconciliation logic is tested and this exact UI scenario was repeated successfully.
- Paused blur preview now paints on decoded-frame/canplay/seek events rather than remaining empty until Play. Actual initial canvas alpha 255 verified. 320px layouts do not horizontally overflow. Automated axe checks found 0 violations; generic ARIA labels were corrected; manual source-caption assessment remains necessary.
- Stress rendering exposed retained FFmpeg heap trouble: the initial repeated-export run hit a memory-access failure and later stalled after 49 cases. Full exports now release their WASM worker at the job boundary. After this fix the **entire 96-case real browser render matrix passed** in 214.34s: 48 native encoders + 48 forced software runs, 720/1080, 30/60, portrait/landscape, blur/contain/crop, logo off/on, a 0.5s real fixture. Every full result passed actual video packet-count/duration checks. This is a short-fixture matrix, not 96 full-length gameplay runs. Reusable dev-only matrix script is included.
- Blocked logoPNG fetch→cancel propagated the actual abort signal, issued no partial output and retained the source; immediate fresh export succeeded. Native/FFmpeg logo paths remain consistent, and duplicated native frames do not accumulate opacity.
- Latest real whole105.1s gameplay GUI export, originalaudio20%, no added test song,55%hsoftt,1080×1920/60blur: **123.91s**, **157,859,958bytes**,6306frames, video105.099s, independently decoded in full. Final104.9s results screen/HUD and logo visually checked. Audio independently decoded/resampled for measurement:0sample lag, coefficient0.19913, correlation0.99960, maxpeak0.25011. These establish signal preservation/valid output, not perfect subjective listening or lossless AAC. A non-overwriting copy was placed in Downloads as`HITORI-Whole-hsoftt-1080p60.mp4`.
- Fullscreen preview includes the actual presentation/logo and preserves its output aspect ratio; starting export viaCtrl+Enter exits fullscreen so progress/cancel stay reachable. Real browser case passed. Live gain/logo adjustment was verified while playback continued (game gain 0.4/logo 0.45, no pause); a slowed preview had both media rates 0.5 and ~58ms sync difference. Whole-source preview now reaches the actual ended event rather than the old25ms clip cutoff. New projects use original20% / own80%; saved explicit gains are unchanged. The tall preview was made non-sticky after a 600px-high viewport exposed unreachable bottom controls. On phones the monitor precedes the audio shelf and quick output presets collapse.
- A local render-error boundary prevents a blank page and offers reload/recovery without clearing storage. Tests cover normal pass-through, escaped diagnostics and recovery copy.
- Additional browser-only500MiB backup format+hash+audio-metadata check passed:4valid125MiB PCM WAVs, archive524,288,763bytes, four durations2730.66575s,5.07s. No IndexedDB writes were performed in this stress check; the real UI restore evidence remains the5.25MB roundtrip above.
- 245 frontend tests, 54 backend tests, TypeScript and production build pass. Backend remains unchanged; merchant services are untouched.

### Local large-input acceleration (v1.11.1)

The editor's existing 1.5 GiB input allowance now reaches the sliced native path instead of being unnecessarily diverted into software encoding above 250 MiB. Only explicit editor framing enables that limit; the ordinary public-link quality converter and backend keep their 250 MiB cap. Full output/intermediate/duration bounds and the 64 MiB copy fallback are unchanged.

A real browser MP4 with a valid appended `free` box measured **314,633,590 bytes**. Its original whole-file `arrayBuffer()` was made to throw as a QA guard. A complete 720p/30/blur/logo export succeeded in **2.45s**, using **one native encoder and zero whole-input copies**, actual 0.5s output. This is a large-file-access fixture, not 300 MiB of unique gameplay content or proof of all codecs at 1.5 GiB. Boundary unit tests retain the strict 250 MiB non-editor contract.

### Unmocked deployed full workflow (v1.11.0)

Production Pages accepted the reported `Kc22Nlv2` public share message with default original audio 20% and 1080p/60. No stages/network responses were mocked: **one import POST, one file GET, one DELETE**, full source 1152×720/60 → 1728×1080/60 result, **147.84s**. Opening its retained native-size processed file in the editor kept original clip gain at100% to avoid double attenuation and enabled55%hsoftt. Full vertical1080p/60 editor export completed in **123.15s**, actual105.20s, correct ready/download link and quality-based filename, no second import request. It did not use NN separation or a test soundtrack.

The deployed run passed the actual MP4 packet-count/geometry/duration guards. A separate independent desktop download of this public Blob could not be captured: the task browser reported its known download-cancel issue and Chrome blocked a QA-only loopback receiver fetch. Do not equate that artifact-transfer limitation with an app/video-processing failure or claim an independent full native decode of this specific production Blob. The independently decoded local full-length delivery above remains separate evidence.

### Sustained longevity check and offline delivery

The opt-in `scripts/soak-render.browser.js` ran for **95m 38s** against the local Vite origin, not a public import service. **1,756 real export attempts**: **1,598 successes, 158 intentionally requested cancellations, 0 unexpected failures**. Successful cases included 1,198 native and 400 software exports, all 720/1080 and 30/60 choices; **18 complete 105.1s runs** and **122 complete silent 13s runs** (plus 12 intentional silent-case cancellations). Each returned full-video file passed the renderer's actual packet-count/geometry/duration guards. Outputs were discarded instead of accumulating files. Sampled JS heap ranged 5.9–176.6 MiB and ended at 10.6 MiB; this is **not direct WASM/native/GPU RSS measurement**. Detailed metadata is outside Git at `Temp/hitori-cut-qa/soak-render-report.json`.

Downloaded the actual **v1.11.1 portable release ZIP**, extracted it, and used its unchanged Python static Handler (only the optional desktop-browser opener was bypassed for QA). With all HTTPS requests blocked in the isolated task browser, restored the 5.25MB sound backup and exported both complete local fixtures plus a library-loaded own WAV: **13.5s, 720p/30, hsoftt loaded at1024px**, no external resource requests. This verifies the portable artifact/runtime, not just a local development build. The Node launcher was also checked with `--no-open`: PNG and font assets return their correct MIME types and `nosniff` remains enabled.

The v1.11.2 packaging polish updates stale PWA/search metadata that still described 20–30s cuts, adds optional headless launch without opening a desktop browser, and explicitly serves PNG/fonts in the Node fallback. Encoding/data behavior is unchanged.

Final production v1.11.2 website-cache check also passed: installed the explicit offline copy, set the task browser network offline, reloaded the public website from its service worker, uploaded a local 0.5s fixture and completed real 1080p/60 whole-video export with the 1024px hsoftt artwork. `navigator.onLine` was false, the MP4 played at 0.5s and no processing error occurred. Offline was reset afterward. New public-link acquisition still requires internet; cache retention is not a guarantee against browser/site-data cleanup.

## Transparent hsoftt branding (v1.10.0)

- Original supplied `hsoftt.png` is actually a transparentRGBA PNG (not a JPEG despite the image viewer transport); no destructive black keying was applied. Prepared local asset1024×305,~266KiB, real alpha. Only nearly invisible outer padding was cropped/resized; original Downloads file was not changed.
- Shared geometry/opacity helper drives CSS preview, nativeCanvas and FFmpeg image overlay. Default55% visibility, bottom-right safe margins,30% portrait width /20% landscape width. Checkbox and visibility slider persist through history, JSON, autosave and old-project recovery. Original Kuaishou download/quality path is not branded unless passed into the editor.
- Production-build UI ran the actual105.1s gameplay + retained ownWAV at1080×1920/60blur with the logo: **133.66s**, **157,860,978bytes**, **6306frames**, video105.099s (existing1ms mux tolerance). Complete file independently decoded. Middle frame visually checked: transparent, no rectangular black background, actual encoded bottom-right artwork, not CSS-only. Audio and full timeline remain.
- Real FFmpeg/WASM software fallback was forced by disabling nativeVideoEncoder capability only inside an isolated QA browser.0.5s source→landscape1280×720/30 with transparentPNG overlay succeeded; actual encoded frame visually checked. This is a real software run, not native or filter-string-only evidence.
-217frontend tests/TypeScript/build passed. Added PNG/RGBA/size/dimension checks, all output orientations, Canvasalpha/state preservation, full-duration software overlay and silence-input numbering, no double-overlay on native remux, off/missing-logo failures and project/history persistence. Asset is packaged/cached locally; no external image service.

## Whole-video export instead of automatic cuts (v1.9.0)

- Standard editor defaults to `keepFullVideo:true`. It derives one complete range per source, starting at0 and ending at the original duration, in upload order. No action analysis, opening-score reorder,20/25/30 buttons, trim/replace controls or kill-mark shortcut runs in this mode. Audio library, own soundtrack/offset/volume, framing, resolution/FPS and Kuaishou download workflow remain.
- Strict whole-video coverage/order validation runs in UI, project recovery and renderer. More than301seconds combined blocks export with a message; nothing is silently shortened. Full drafts may retain up to10 whole sources/3010seconds for recovery/removing excess inputs. Legacy JSON remains readable; the editor explicitly reopens complete originals instead of applying the old cut decisions. Mode survives undo/redo, autosave and reconnect; incomplete pending projects cannot export a missing-source subset.
- Native WebCodecs fast path now supports the editor's explicit blur/contain/crop framing and720/1080p at30/60fps. The original-aspect Kuaishou converter contract remains strict when no framing is requested. Full frame counts round up. Native intermediates copy video and use Float32PCM audio to avoid clipping over-full-scale decoded source peaks before volume attenuation; total bitrate/PCM/output budgets and cancellation/timeouts remain bounded.
- Real production-build browser UI test loaded the actual40,462,871-byte105.1-second gameplay, selected an8-second own WAV from the persistent library and used default **vertical1080p/60, full sharp frame over blur, game25%/music85%**. One-click whole-video export finished in **120.77seconds**, producing **157,840,004bytes**, actualvideo1080×1920, SAR1:1, **6306frames**, video end105.099seconds. Full output decoded independently with native FFmpeg without errors.
- The first full run exposed an overstrict tail check: Matroska→MP4 stream-copy rounds end time by1ms. Fixed with a bounded2ms mux tolerance **plus exact final video-packet count**, not a broad duration waiver. Complete MP4 video metadata/count is checked separately from audio/container duration. No partial output was offered on the initial rejected attempt.
- Actual source/result scenes independently compared at0.2s,52s and104.9s; sharp-region SSIM0.938/0.914/0.945 after presentation scaling/cropping for measurement. This establishes scene/time coverage, not lossless quality or subjective listening perfection. The final104.9s frame was visually checked: the original ending/results screen and full HUD remain.
- Additional real UI/native test joined two complete synthetic sources (0.5s with audio, then13s silent) at720p/30: actual output13.5s, no minimum20s padding/cut requirement. Changing the preset and undoing returned720p/30 with both complete ranges intact and no cut controls.
- Reload/recover/relink of that full project automatically restored the saved own sound and full source range before export. At320px, populated editor scroll width remained320px. Frontend **212tests**, backend **54tests**, TypeScript and production build passed. No backend/merchant-service changes.

Published v1.9 production smoke also passed: two local source files (0.5s audio +13s silent), the previously saved own soundtrack, default1080p/60blur, complete13.5s MP4 output. Both source ranges stayed in order; no model/ONNX resources loaded. Pages and portable-release workflows succeeded.

## Simple quieter original + own soundtrack (v1.8.0)

- Removed neural-cleanup controls and all separation/mask calls from the regular importer. The source track is now linearly attenuated as a whole (default0.2); an optional user track is added at default0.8. No voice-specific or music-specific removal is claimed. Runtime build output excludes retired model/ONNX asset directories; normal postinstall no longer downloads them.
- Added **Добавить свой звук** directly beside the links, reusing the existing persistent IndexedDB library. Multiple files can be stored; one chosen file overlays the clip. Start offset is explicit, a short file ends in silence and never loops. Both library instances have unique element IDs and refresh on activation; saved sounds are shared with the montage page.
- Float astats measures the sum before integer clipping. A common downward safety gain and decoded-AAC peak check prevent over-full-scale output without a dynamic limiter/compressor, gate, spectral processing or artificial FX. Source mono/stereo stays intact; mono is duplicated only to combine with stereo, never silently downmixed.
- Real **full105-second** original plus matching HD tests passed: quiet-only native+HD processing **22.55s**; own stereo8s track, offset1s, native+HD **24.90s**. Output HD sizes160,116,115 and160,123,785 bytes. Native FFmpeg verified the original HD and both outputs have identical video-packet SHA256 `37bef4c0744f4992d0f231cc3781e2f4b685dcd24d9b69ab14022282225c63d0`.
- Independently decoded actual source/quiet output: measured linear coefficient **0.19955**, correlation **0.999927** (AAC re-encoding is not mathematically lossless). Own-track output after10s has the same original coefficient0.19955, proving the short track was not looped. Maximum decoded peaks were below0.261 in these actual tests.
- Real UI smoke used a synthetic downloaded clip only for network setup; actual FFmpeg float mixing, own-file upload/persistent save and native1080 encode ran. Output showed **Добавлен свой звук**, original20%/own80%; one import POST, no ONNX/model resources and only FFmpeg workers. Duplicate DOM IDs:0. Shared-library visibility and embedded-track handoff were verified: the montage's separately selected music is cleared, so the own track is not doubled. Already-adjusted clip volume is passed at100% to avoid a second default attenuation.
- Published v1.8 production-bundle smoke passed: uploaded an own WAV into the importer library, explicitly reloaded the page, found/selected the saved sound, and processed a synthetic downloaded clip through real float mixing/AAC/native1080 encoding. One import POST, no model/ONNX requests, correct **Добавлен свой звук** badge and20%/80% levels. Editor handoff showed clip volume100% and no separately selected music, avoiding doubled attenuation/overlay. At320px the page had no horizontal overflow and the own-sound button remained visible.
- Added regressions for source/sound bounds, original-only/mute/stereo mixing, float peaks, AAC safety, trimming/padding/no-loop, unsupported multichannel inputs and removal of a prior own overlay from silent footage. **184 frontend tests/build pass; backend behavior and merchant services are unchanged.**

## Gentle original-phase audio (v1.7.0)

- Replaced default effects-only output with a linked, nonnegative spectral attenuation mask applied to the original complex samples. Three MRX estimates are classification evidence; their reconstructed waveforms are not exported as the game sound. Shared stereo masking, unknown residual and fast FX-onset priority retain natural game information; temporal/frequency smoothing avoids abrupt spectral holes. No source component is artificially boosted or replaced by generated shots.
- Default mix parameters: music0.12, voice0.03, naturalness0.08. These are estimator controls, not promises about the actual remaining voice. Shared time/frequency content deliberately leaks rather than claiming impossible perfect voice removal.
- Synthetic reference tests measure retained transients, unclassified game bursts, stationary background attenuation, stereo polarity/quadrature phase, identity settings, no artificial loudness boost, finite bounds and complete overlap-add edges. These tests do not certify subjective PUBG audio quality.
- Actual **full105.19s /40,462,871-byte** gameplay source completed three-stem MRX and natural mixing: native result **42,482,418 bytes**. Its full 1728x1080/60 HD conversion completed in **73.48s**, output **159,642,991 bytes**. Native FFmpeg fully decoded the output successfully: H.264 High, stereo AAC-LC191kb/s,105.20s.
- Real full-length cached-stem remix updated both native and HD audio with no inference/video re-encoding, completing in about26s (a separate first trial about33s). Native FFmpeg verified identical video-packet SHA256 before/after audio replacement: `37bef4c0744f4992d0f231cc3781e2f4b685dcd24d9b69ab14022282225c63d0`.
- Cache review found over-full-scale model/original samples which PCM16 would clip. Retained stems now use bounded Float32 WAV, preserving cancellation peaks and amplitudes; legacy PCM16 can still be read. All retained Blob bytes count against the existing600MiB result budget. Unit tests explicitly preserve peaks above1.0 and reject malformed/nonfinite cache data.
- Final browser UI smoke kept cleanup+1080 enabled; only the public-download network was replaced by a synthetic0.5s file. The model, spectral mixer, native encode and remux were real. Four observed worker cache headers were IEEE Float32(format3). Changing the result to **Голос тише** and applying succeeded with one import POST total; native+HD links remained valid and A/B comparison retained its0.2s playback position. The final build's full105s natural mix was tested separately as described above, not misrepresented as this tiny UI fixture.
- Published v1.7.0 production-bundle smoke also passed real three-stem inference/masking, 1080p encode and the subsequent **Голос тише → Применить баланс звука** operation. Only the download response was a local synthetic fixture; model/codec/remix stages were real. The site returned the successful balance-applied status, kept HD dimensions, showed no error and still counted one import POST.
- New controls fit320px without horizontal overflow. All171 frontend tests/build checks pass; no server/merchant services or model weights were changed. Listening preference remains the user's A/B choice; a functional decode test is not a claim of perfect audible removal.

## Native full-length conversion (v1.6.0)

- Previous smoke tests proved download delivery, not the full requested 105-second cleanup+1080p route. The old single-thread x264 path had a 30-minute ceiling and unbounded CRF bitrate before its final size cap; long busy footage could exceed time, size or memory. The screenshot did not expose its detailed card error, so the precise historic encode exception is not asserted.
- Added a bounded native WebCodecs/Mediabunny path: full-frame high-quality scaling, explicit rational CFR60 samples, H.264 native encoding (hardware preference with native software alternative), AAC packet copy, capped streaming Blob writer. Input/output are independently FFmpeg-probed before HD success. Software fallback remains available with duration-derived VBV and superfast preset.
- Real full-core scenario used the exact **40,462,871-byte, 1152x720/60, 105-second** public-source file, not a tiny substitute: **MRX cleanup enabled**, then full-length 1080p/60 conversion. MRX produced **42,481,036 bytes**; native encoding plus independent input/output probe completed in **76.38 seconds** and produced **159,641,609 bytes**.
- Independent native FFmpeg verified and fully decoded that final actual MP4: **H.264 High, yuv420p, 1728x1080, SAR1:1, DAR8:5, 60fps, 6312 frames, 105.20 seconds**, stereo AAC-LC about192kb/s. A frame from the middle was visually inspected for full HUD/framing. Copies remain outside source control.
- Six native-helper tests pass. Real 0.5-second browser smoke additionally verified actual 15→30 sample repetition with exact `i/60` timestamps, byte-identical AAC packet/timestamp copy, native-software fallback and cancellation/restart. The full 105-second native test is distinct from that short helper smoke.
- A new actual default-flow attempt also exposed a slow-CDN source fetch hitting the former combined120s bound before any File was created. Source handling now separates120s page/480s shared media and660s client-resolution budgets, preserving absolute watchdogs, idle bounds, cache/rate/memory/CPU limits. The candidate loop cannot reset its media deadline. **54 backend tests passed locally/on production Python3.10; 150 frontend tests pass.**
- HD failures now display their detailed reason in the main alert and do not turn an original-only fallback into a completed HD progress bar.
- **Actual deployed website end-to-end passed:** opened the published v1.6.0 page, kept both default controls enabled (**1080p/60 + MRX effects cleanup**), pasted the full reported Chinese/English share message and clicked the ordinary prepare button. No request/response mocks, pre-cleaned imports, disabled stages or replacement fixtures were used in this run. The site reached **Готово:1из1**, both HD/effects badges were present, no error alert appeared, video metadata was **1728x1080 /105.20s /readyState4**, and the primary download Blob contained the complete **159,641,609 bytes**.

## Interrupted video delivery (v1.5.2)

- Customer failures reached ready-file delivery: the proxy reported incomplete upstream responses on HTTP/3 file requests. The proxy's response-header duration is not proof of how long the complete transfer ran. The exact original transport root cause was not independently reproduced.
- As a reliability mitigation, the dedicated proxy now offers TCP HTTP/1.1 and HTTP/2 only, sends `Alt-Svc: clear`, and keeps all Host/CORS/upstream protections. The Caddy config was validated before isolated deployment; no merchant service was restarted.
- Upstream acquisition remains bounded to 120 seconds. Ready-file delivery now has a separate absolute 480-second ceiling, below the unchanged 600-second cache TTL. The browser uses separate 180-second resolution and 480-second transfer budgets.
- A single reconnect retries only the same ready file, within the existing two-start/one-active-reader restriction; it does not submit another upstream import. Broken readers are canceled/released and partial data is discarded. Invalid MP4s and caller cancellations are not retried.
- Added deterministic regressions for mid-body interruption/reconnect, clean truncation/reconnect, exhausted retries, cancellation during reconnect, stage-specific deadlines, slow delivery past the upstream deadline, and safe stream diagnostics. **143 frontend tests and 53 backend tests** cover the updated code; the 53 backend tests also passed on production Python 3.10.
- Failures now distinguish server contact, interrupted file delivery and video verification instead of always blaming the customer's internet. Safe backend stream diagnostics contain only fixed event/type and numeric byte/time fields.
- Actual deployed-site recovery smoke: the reported 105-second public clip was requested once. A QA-only browser wrapper intentionally canceled the first real file response after receiving 16,384 bytes, then raised a stream error. The application displayed reconnect progress, fetched the **same token** a second time, completed **40,462,871 bytes**, verified a playable **1152x720 / 105.1s** video (readyState 4), then issued one DELETE. Counts: **one import POST, two file GETs, one cleanup DELETE**.
- That successful second file transfer took approximately **290 seconds**, longer than both previous 120-second server and 180-second overall-client bounds. This demonstrates the need for separate slow-transfer budgets; it does not establish QUIC as the sole cause of the customer's earlier failure. The injected interruption existed only in the isolated test browser, never in application source. No full 105-second cleanup/1080p encode was claimed.

## Public long-video shares (v1.5.1)

- Reproduced a legitimate short share redirecting to `/fw/long-video/<id>` on the already trusted exact mobile host. The old photo-only path policy rejected it before media discovery.
- Supported both public mobile video families (`photo`, `long-video`) on the two approved exact mobile hosts, for redirects and pasted mobile links. No media-domain suffix was added; public-IP checks, TLS pinning, redirect revalidation, bounded primary selection and resource limits remain unchanged.
- Added complete-message and Chinese-wrapper handling to frontend/backend URL extraction. Regression coverage includes legitimate mobile paths, invalid nested/live/login paths, pinned long-video redirects and private-DNS rejection.
- **50 backend tests passed locally and on production Python 3.10; 137 frontend tests pass.** Restarted only the isolated importer, with health checks; both merchant services stayed active.
- Actual production website smoke used the complete reported share message, not just its URL: downloaded **40,462,871 bytes**, browser metadata **1152x720**, about **105 seconds**, readyState 4. A real browser FFmpeg WORKERFS/null probe confirmed H.264 High **60fps**, square pixels/DAR 8:5 and stereo HE-AAC. The four public variants included 60fps and approximately 30fps; the 60fps variant was selected.
- This regression smoke checked public download and decodability with cleanup disabled/original-size delivery. It does not claim a completed full 105-second MRX/1080p conversion.

## Kuaishou 1080p / 60 fps delivery

- Inspected the reported clip's public mobile manifest and ordinary desktop-share Apollo H264/HEVC resources: both codecs offered **768 x 576, 30 fps**, not a native 1080p/60 original. No credentials, cookies, private endpoint or fabricated HD URL was used.
- Real production browser build: public download → MRX effects separation → full-length HD conversion completed. The actual output decoded as **1440 x 1080, 22.133 seconds**, approximately 15.3 MiB. It is an explicitly disclosed upscale/frame-repeat conversion, not recovered native detail/motion.
- Independent native FFmpeg inspection of that actual output: H.264 High, yuv420p, SAR 1:1, DAR 4:3, **60 fps**, **1328 video frames**, AAC stereo around 192 kb/s; no crop/stretch or 20–30-second montage trimming was used. Original source video had 30 fps, so additional output frames repeat existing motion.
- Eight quality-module tests cover geometry/SAR/rotation/FPS parsing, source-vs-null-output logs, full-duration command, output-size cap, explicit upscaling/60fps encoding flags and cancellation. All 136 frontend tests pass.
- 47 backend tests pass locally and on production Python 3.10, including primary Apollo isolation, H264/HEVC manifests, declared-FPS ranking and rendition-specific backups. No media-host allowlist was expanded for the quality parser.
- The source-sized cleaned file is retained separately for montage editing; compatible-source handoff avoids unnecessary double video encoding. Converted output is labeled HD only after validation; failures retain a clearly marked source.
- Final UI fixture smoke verified all three download Blob URLs (HD, original and native-size effects backup), a native-size result upgraded to HD without revoking its original URL, and editor handoff changing an intentionally selected 720p/30 preset to 1080p/60 while keeping the native-sized source.
- The updated montage Lanczos/blur filter actually executed in the browser FFmpeg core: a one-frame **1080x1920, SAR 1:1, 60fps** H.264 CRF18 smoke returned exit code 0. This is filter validation, not another complete full-length montage test.
- Sample video copies are outside source control. The application does not upload audio/video for encoding; a temporary loopback-only QA receiver was used solely to inspect the actual browser-generated bytes with native FFmpeg.

## Kuaishou / audio cleanup verification

- A reported short-link failure was reproduced: Kuaishou redirects some normal shares to `v.m.chenzhongtech.com/fw/photo/<id>`, which the prior exact allowlist omitted. Added only that exact delegated host/photo path, with regression coverage for pinned/revalidated redirects, forbidden sibling/path variants and private DNS rejection; media CDN policy remains unchanged.
- The reported short link then completed a real production-site download through the VPS: **768 x 576, 22.033 seconds**, approximately 4 MB. The same source also completed real MRX processing/remux in the browser: **768 x 576, 22.13 seconds** with the effects-result badge and a decodable MP4. This is the best publicly offered rendition for that source, not an invented HD upscale. No source footage or signed URLs are committed.
- All-failed batches no longer show a successful «Готово: 0 из 1» result or a full progress bar.

- Backend's 47 mocked tests passed locally and on the actual Ubuntu Python 3.10 host, including public-IP/redirect/TLS pinning, deadline watchdog, bounded file readers, HTTP/CORS, rate/cache/expiry and cleanup behavior. Primary-photo scoping excludes recommendations/advertisements and rejects ambiguous photo identities.
- A real public Kuaishou gameplay share was imported through the deployed HTTPS service into the production browser build, with no login cookies or CAPTCHA bypass.
- The actual self-hosted MRX ONNX model processed the soundtrack in five blocks. The resulting effects-only MP4 decoded in the browser as **1280 x 720, 75.19 seconds**, approximately 24 MB. The model did not run on the VPS. Video was remuxed with stream-copy, not resized or re-encoded.
- Original/processed comparison controls and download links were present. Switching between editor/import tabs retained the result; **Добавить в монтаж** attached the processed File to the normal editor.
- After transfer, server cache contained only its two ownership/lock marker files (12 KiB total). Existing merchant services stayed active. Observed idle importer/proxy RSS remained about 12 / 19 MiB, with separate CPU and memory limits.
- No source footage, signed CDN URLs, customer recordings or inference outputs were added to source control or the offline archive.
- This is a functional test, **not** a measured guarantee that all Chinese dialogue/music was removed or every game effect survived. Burned-in watermark removal is not implemented or certified; no such success is inferred from downloading a direct stream.

## Scope not demonstrated by these tests

- This is not a quality evaluation on real PUBG kills. Audio/motion ranking does not identify kills reliably; manual review remains necessary.
- Synthetic small files do not demonstrate worst-case 1.5 GiB inputs, ten simultaneous five-minute sources, low-memory phones, all HEVC/MKV variants, or 1080p/60 fps performance on every device.
- Automated tests do not guarantee a platform will accept a song or promote an uploaded video.
- Hosting and browser-cache lifetime are not guaranteed. Keep the portable prebuilt release and originals.
