# HITORI CUT

A personal, browser-based editor for complete gameplay videos, with a reusable local sound library, public Kuaishou-link importer and straightforward local volume/music mixing. Russian UI. No account, paid inference API, AI subscription, forced platform watermark, or export counter. An optional user-supplied transparent hsoftt logo can be embedded. Public-link downloads use a separate bounded service; audio processing and editing stay on the user's device.

**Website:** https://jitteryy.github.io/hitori-cut/

## Use

1. Add 1–10 original recordings, up to five minutes **in total** and 1.5 GiB per file.
2. Choose your own sound, volume, picture format and quality.
3. Click or scrub the filmstrip, then use **Разделить** (Ctrl/Cmd+B or S). Click a piece and press Delete to remove it and close the gap, or drag a highlighted edge. For a range, Shift-drag across the video track, choose **Интервал** or enter start/end seconds, then click **Вырезать из видео** to remove that picture interval and its gameplay sound. Cuts can span recordings. To edit the attached audio instead, select **Музыка / озвучка**, mark the interval on that lane and click **Вырезать из звука**. Neither track's cuts change the other. The separate music track stays continuous across picture cuts; after a cut, if music is longer than the remaining footage, the last frame holds until it ends. Without cuts recordings stay whole.
4. Click **Скачать MP4** below the timeline. The editor renders the previewed framing and timing at the project quality (default 1080p/60) and starts the download automatically. If the browser blocks it, use **Скачать ещё раз** on the finished video.

Defaults remain 1080p, 60 fps, vertical 9:16 with the entire sharp frame over a blurred background, continuous optional music and gameplay audio that is quieter under it (new projects: original 100% on its own, 20% with a narration or music; own sound 80%). 720p/30 fps is a lighter option. Landscape and explicit picture-cropping options remain available; temporal duration is never silently shortened. If total duration exceeds 301 seconds or a resource ceiling cannot be met, export is blocked with an error, not returned as a truncated success.

**Сохранить проект** (Ctrl/Cmd+S) offers two different formats:

- **Сохранить с файлами** creates a named snapshot in this browser, including original footage, music, extra sound layers, cut decisions and the playhead. Open recent projects directly on the welcome screen or use **Открыть проект**. Update the current version or save a new copy. Up to 20 projects or 4 GiB in total, subject to browser quota. A failed update leaves the previous version intact. Clearing site data deletes snapshots; keep your originals separately.
- **Скачать JSON** saves settings, filenames and edit decisions, **not the media**. Open the JSON and reconnect the same originals, then attach music separately.

Autosave remains a separate lightweight draft. If its source files still match a saved project, **Восстановить** reconnects them automatically. Saving a named version remains explicit; removing a snapshot does not delete exported MP4s.

## Automatic edit

Open [Автомонтаж](https://jitteryy.github.io/hitori-cut/#auto) and choose the narrations once: one `.hitori-sounds` file with everything, a folder, or up to 24 recordings together. After that one press makes a finished vertical video of about the narration's length: one narration once and uncut, clean gunshots in step with the picture, your tune behind them, one-word captions, a short opening title, a kill counter, an invitation to the channel over the last seconds, and the logo.

- **Without a narration of your own** one press on **Взять голос сайта** brings six ready ones and two tunes (`src/auto/site-voice.ts`). They are put together from recorded lines of the narrator of the long video. As soon as an own narration is added, they step aside and stay in the list.
- A browser that cannot make videos says so before the button is pressed.
- **Собрать ролик** (later **Собрать новый ролик**) takes the clip of the feed below that gives the strongest video for this narration. The kills in the feed are counted beforehand (see [below](#what-needs-the-network)), so usually one download is enough; the page still looks through the clip itself before it cuts anything. Clips nobody counted yet come after the strong ones, and without the numbers several originals are tried until one carries the whole narration.
- **The narrations take turns.** Every one that is switched on in **Звук → Озвучки** speaks in one reel, whole and alone; the one that has been silent the longest is next, and the page remembers this between visits. **Другая сборка** takes the next one too.
- **Several videos in a row:** 1, 3, 5, 10 or ∞. Every finished one is put into **Мои видео** and, if a folder is chosen, written there as an MP4 with a `.txt` next to it (title and description with hashtags). Finished ones can be watched while the next is made. A clip that does not work is skipped; three misses in a row end the series and say why. When the fresh clips are over, it goes on with the ones used longest ago, with other scenes and another narration. Stopping keeps everything that is finished. When nothing can be downloaded, it waits and tries again for about eight hours. The tab has to stay open and the computer awake: the page asks the browser not to switch the screen off.
- **After a crash the work goes on.** What was asked for is remembered until it is done or stopped. When the page is opened again after a crash, a closed tab or a switched-off computer, it says what happened and begins again by itself after ten seconds; **Не продолжать** ends it. It waits for a press when the browser wants to be asked for the folder again, when the work broke off three times without a new video, or when it is older than twelve hours. The video that was being made begins anew, the finished ones count. One browser makes one video at a time, also with several tabs. This holds for reels and for films.
- **Every clip is used once.** When only soft or jerky recordings and ones with somebody else's words are left, the page says so before it downloads anything. **Собрать из прошлых роликов** makes another edit of a clear clip that was used before, first of all with the kills nobody has seen yet; **Взять новый как есть** takes one of those that are left. A clip with somebody's name or advert that cannot be cut away is only taken by that button.
- **Videos made elsewhere** are not known to this browser. If the folder with the narration also has `used-sources.txt`, or any text file with links to Kuaishou clips is given in **Настройки → Уже использованные ролики**, those clips and reposts of the same fights are left alone.
- **Смонтировать** next to the feed clip or at an imported link, **Свой файл** on the montage desk, and **Автомонтаж** above an open montage make the same edit from exactly that footage. The choice is never replaced. If the usual rules find too little, the result is labelled as a draft; if there is no fight, it says so and makes nothing.
- **Другая сборка** changes the selection: another opening, and kills that were not in the video yet come first. Where the recording has no more of them, at least a quarter of the scenes are different. If the footage has no other good selection, it says so.
- **Several narrations** take turns, up to 24. The one that was heard longest ago speaks next, whole and once. Each can be listened to, corrected, or left out of the turns under **Звук → Озвучки**. **Сохранить всё одним файлом** writes the narrations, their checked words and the tunes into one `.hitori-sounds` file, and another browser takes everything from it at once. A narration that is in the list already keeps its words, its name and its switch when its file comes again, and the page says so. `scripts/voice-pack.mts` makes the same file from recordings on a disk.
- **Several reels in a row**: 1, 3, 5, 10 or without an end. A finished reel can be watched while the next one is made. One that fails is passed over; three failures in a row end the series. When every fresh clip is used, earlier ones come again with other scenes and another narration, and the page says so.
- **A folder for finished videos** is chosen once (Chrome and Edge on a computer). Every reel then lies there by itself, with its title and description in a text file beside it. **Мои видео** shows it from there, so it does not lie on the disk twice. Before every video the page asks the disk itself how much fits, and says so when there is no room.
- **В редактор** opens the reel as an ordinary project with the same pieces, words, title and mix. The montage that was open is saved as its own project first.

The narration, checked words, title phrases, invitation, logo strength, framing and mix are kept in this browser. If the site data was cleared, the screen names the file to choose again. Words are recognised on the device (GigaAM, 225 MB, first use only) and can be corrected; **Слова в файл** writes them to a small file that restores them without the model, also by itself while the narration is in the list. **Сохранить всё одним файлом** writes all narrations byte for byte with their checked words and the tunes into one `.hitori-sounds` file for another browser or a phone. `node node_modules/tsx/dist/cli.mjs scripts/voice-pack.mts <list.json> <out.hitori-sounds>` makes the same file on a computer.

### Sound

A reel has three tracks and nothing else. **Nothing of the recording's own sound gets in**: no songs, voices or noises of the clip.

1. **The narration**, always whole, in front of everything, never cut or played faster. The page compares it with the file sample by sample before it hands out the video.
2. **Shots.** The page reads the number of rounds next to the weapon in every frame of the chosen pieces: it falls by one in the very picture of the shot. A clean recorded gunshot from the site's own kit (`public/sounds`, CC0) is placed there. The white shape in the yellow frame tells the weapon, so a sniper rifle does not sound like a machine pistol. The sound track of a recording is no help for this: it runs from 0.1 s early to 0.4 s late. Where the counter is covered, an even row of flashes at the muzzle counts. Only when nothing at all was seen in the whole reel, automatic fire is laid over the stretches where the recording is clearly full of it, and the screen asks to check it. How the shots were found stands under the reel.
3. **A tune**, chosen once with **Добавить мелодию**, up to eight in the list. It starts so that its drop meets the first kill, and gives way to the words and the shots.

Under a finished reel another tune and the two volumes can be chosen. Only the sound is made again: the picture is copied as it is, and the copy in **Мои видео** is replaced. In the editor the three tracks lie apart, as the narration and two sound layers.

The tune and the narration stay in the browser. Mind the rights to the tune when you publish.

### Title, counter and invitation

- The opening title uses the heavy letters of the captions, and one part of it is coloured: the number, otherwise the point of the phrase. It is there from the very first frame, because that frame becomes the cover.
- The **kill counter** grows at the moment the game reports each kill. It appears only when every kill in the video is confirmed, so its last number is the number in the title. The marks are stored with the pieces: cutting, moving or splitting a piece in the editor keeps them right.
- The **invitation** comes with the last phrase of the narration: a question, the card of the channel and a finger that presses its button. The fight goes on under it, and the crosshair and the captions stay free. Every video asks another question.
- **Nobody else is advertised.** Many recordings carry somebody's Telegram channel, the name of another cheat or a sticker at the top. Before it makes the video, the page looks several times at every piece it has chosen: whatever keeps still while the fight goes on was laid over it. Words at the top are cut away, the picture comes a little closer and still fills the screen. Where large letters, a face or a menu stand lower, the clip is passed over: neither alone nor together with another short one nor as another edit of an earlier clip does it become a reel by itself, also when nothing else is left. What a person chose is never refused: an own file, a clip of the feed, **Взять новый как есть** and another edit of a finished reel. Of two equal fights the one without subtitles wins. In the editor the cut is the slider **Срезать сверху**.
- **The game's small line is gone.** At its lower edge the game writes its version, the date and the ping. The lowest 4.2 % of the game's picture are cut off in every video, with a blurred fill as well, and the frame comes that little bit closer, so nothing is stretched. Black bars that are part of a recording go too, because the line stands above them. In the editor this is the slider **Срезать снизу**; a recording that a person opens there without **Автомонтаж** is not cut by itself.
- The captions stay above the place where the phone app writes the name and the description, and off the crosshair.
- A word of one or two letters shares the screen with the next word, so nothing flashes by.
- Under a finished video there is a ready text for publishing under **Подпись для публикации**.

All of it can be changed or turned off in **Настройки → Призыв и счётчик**, and for a single video in the editor (**Призыв в конце**, **Счётчик киллов**). Projects of earlier versions keep their look. The preview and both exporters draw from the same module, `src/overlay.ts`.

### How moments are found

Everything runs in the browser. A worker decodes the recording and reads the place where the game itself reports a result: the notice line with its squad badge and the small sign between the two names, the reward row and the red kill counter. Gunfire in the sound track shows where the fight begins: with the first shot after a pause.

- The sign in the line decides: a gravestone or a cross-hair is an **elimination**, a crawling man is a **knock** and is never called a kill. A small linear classifier learnt from marked lines reads it. The game rewards loot as well, so a reward without a readable line proves nothing. Where only the sign cannot be read, the reward that came with the line, or the red counter, decides. Badge and shots only make a result more certain. Lines of a squad mate are ignored, unless the game rewards the player for them: that enemy was knocked by the player and only finished by the mate. A notice that stays on screen is counted once, also when somebody runs in front of it or the recording is slowed down. The game writes the reward at once and its own line up to 0.4 seconds later, so an old line under a new reward is not one more kill.
- Sound or movement alone gives a guess, used only in a labelled draft. The screen shows confirmed kills, knocks and doubtful moments separately, and the title counts only confirmed kills. It names a number only when no kill in the video is in doubt.
- Cuts already present in the recording are found first, and a piece never crosses one. When the whole picture changes at once, the mini-map tells whether it was a cut or only a scope: the map is the part of the corner that hardly moves from frame to frame and still differs over the whole recording.
- A piece does not begin or end with a scrap of another picture. If a cut, a scope or a flash lies within half a second of its edge, the edges of all pieces move a little and the length stays the same. Neighbouring pieces cannot overlap, so nothing is shown twice.
- **The cheat should be seen.** For the clips of the feed the finder's network looks at three pictures right before every kill and says how clearly an enemy is marked there. A kill where nothing of the cheat is seen counts for about half, so the video and the choice of the clip go to the fights that show it. In your own files nobody has looked, there every kill counts the same.
- **First the enemy, then the shot.** A scene begins about 0.8 s before the first shot (**Настройки → Картинка → Смотреть на врага до выстрела**, 0.5 to 2.5 s) and about two seconds before the fall at most, however long the shooting lasts, but not in an earlier burst and never before a cut of the recording. Where the shooting never pauses, the kill comes at least about a second after the beginning. A scene without such a look counts for less. Where a cheat draws in pure green or red, the page looks eight times a second for these colours in the part a phone shows, and the scene begins when the enemy comes into sight, or just before the aim comes to him.
- **The window follows the enemy.** A phone shows about a third of a wide recording, and before the shooting the enemy often stands at its side. Where his marks can be traced back from the aim, the window goes slowly towards him, by at most 0.16 of the height, and is back in the middle when he falls (`src/auto/follow.ts`). Nobody else moves it.
- **No video without a kill.** Knocks alone make no reel, except a labelled draft from your own choice of footage. Scenes that begin in the middle of the shooting are only taken where the others cannot fill the time.
- Somebody falls about every two seconds, the first one after a little more than one, and half a second later the next scene begins; only where the footage is short the scenes last longer. A strong moment closes the video, and five to eight scenes are preferred. A kill that the network cannot see marked in the picture is no part of another scene and counts for little. A fight in the dark counts for less, because little of it is seen on a phone. Half a second before somebody falls the picture comes a third closer and stays so to the end of the scene: on a phone an enemy fifty metres away is as large as a fly. The captions and the logo go out of the way of the game's own line, which moves down with it. This can be turned off, and under the invitation there is none.
- Menus, the bag and pictures laid over the game are left out. If somebody's subtitles stay in the picture, the captions move away from them.

It reads the game's own HUD. Recordings with a hidden, covered or very small HUD give nothing. When kills follow each other so fast that a line cannot be read, that kill is marked as doubtful.

### What a complaint changes

Under a finished video, up to four remarks can be marked. They are plain numbers in this browser, not model training, and **Сбросить оценки** puts them back.

| Remark | 1st | 2nd | 3rd |
| --- | --- | --- | --- |
| Слабые киллы: least confidence | 0.7 | 0.8, no knocks | |
| Есть паузы: look at the enemy before the first shot (0.8 s, a setting) / whole lead-in (4.8 s) | 0.65 / 3.3 s | 0.5 / 2.6 s | 0.4 / 2.1 s |
| Плохая картинка: least share of sharp frames in a feed clip (50%) | 80% | 90% | 95% |
| Много эффектов | no push | no coloured words, no kill counter | |

### What needs the network

Only the automatic choice and feed clips: the list comes from the `metro-index` branch, the counted kills from the `metro-fights` branch, the originals from the public Kuaishou servers. After every search the workflow **Count kills in Metro clips** looks through the new clips of the list on a GitHub runner with the very rules of the page (`src/auto/observe.ts`), asks the finder's network how clearly the cheat is drawn at every kill (`scripts/metro_visible.py`), and publishes plain numbers, about 2 KB a clip and never a picture. They decide what is downloaded first, and their dates are used when the page sees the same kills but falls a tenth of a second short; without them the search works as before, only longer. Raise `RULES` in `src/auto/known.ts` when the rules change, and every clip is counted again. Some of these servers give a few dozen kilobytes a second per connection, so a slow file is finished in parts. While one clip is examined the next one is downloaded. Used clips and reposts of the same fights (the same rhythm of kills and the same changes of brightness) are not taken again; votes in the feed are read but never changed. Own files work without a network. Nothing is uploaded and nothing is published automatically.

### Picture

The output is 1080×1920 H.264 High with AAC 48 kHz. The frame rate follows the recording: 60 fps only when it really has them, 48 for the few made at 38 to 49, 30 otherwise. Most originals are 720p and are enlarged on the graphics card (`src/picture.ts`): a quiet pass against the noise of the recording, then EASU and RCAS of AMD's FSR 1. That keeps edges clean, it does not bring back details that were never recorded, and the screen states the source size. Without WebGL2 the plain canvas does the scaling. Black, white and the middle brightness are measured once per piece and corrected gently, so dark scenes can be seen on a phone and nothing flickers. There is one lossy encode, at up to 12 Mbit/s.

## Video for YouTube

The second choice on the automatic montage tab makes a horizontal video of ten minutes and more: whole matches with a brazen first-person narrator from the hello to the goodbye, called kills, clean gunshots, ducked music, a kill counter, chapters, a cover and everything that is typed on YouTube. Everything happens on this device.

- **Сделать видео** is the only button that is needed. A whole match of the feed that was in no video yet comes first (`matches.json`); as long as there is none, clips are shown one after another, each in its own order, with a word before every new one, until they fill ten minutes. Clips no video has shown are taken first, then the ones shown longest ago, and then the page says so. The memory is separate from the short video. At most 28 clips are downloaded for one video.
- **How a film of clips is built:** the best fight that comes later stands before the hello for a few seconds, a strong clip opens, the strongest one closes. Results screens, the end of the player before them, clapper boards and test pictures are left out, and the longest waits between two hits lose their middle, only as much as the film can spare. A whole match is told from its beginning and keeps its long ways.
- **Several videos in a row:** 1, 3, 5, 10 or ∞, each of other clips, lines and order and with another title. Finished ones can be watched while the next is made. One that fails is tried once more and then replaced; three failures in a row stop the series and say why. Without the internet it waits and tries again for about eight hours. After a crash it goes on as the reels do.
- **Папка для готовых видео** gives every video a folder of its own with the MP4, up to three covers, `Название, описание, теги.txt` and `Субтитры.srt`. The film lies only there, and **Мои видео** opens it from the folder; where the browser cannot do that, the three newest copies are kept. Without a folder **Скачать всё** gives the four files.
- **Из своих записей** takes up to 16 files of up to 40 minutes each and tells them the same way. A broken file among good ones is left out and named, and so is the same match given twice; when no video comes out, every file that was left out is named with its reason.
- **Обложка:** three pictures of 1280×720 for every video (YouTube can try three on the viewers). They are drawn posters of different kinds: a giant number, a wall with and without the cheat, a crowd, a board of targets, a crosshair (`cover-poster.ts`). The player is cut out of the clearest frames on the device (U²-Net small, 4.6 MB, Apache-2.0); where that gives nothing usable, a drawn soldier stands there. The enemies on a poster are drawn, not footage. The words say only what the video shows. If no poster can be made, the earlier covers out of frames take its place. **Другая обложка** shows the next one, then draws more. A video whose cover fails is kept.
- **Монтаж:** kills, streaks, new places and slow motion get zooms, stickers and quiet sounds of their own (`effects.ts`, `montage.ts`). The best kills in a row are seen a second time in slow motion with a paper cut-out at the end, other streaks get a held picture (`tricks.ts`); a meter counts kills in a row, comic cards come where nobody is fought, paint runs over the change to another match, and a line of the whole film shows now and then how many kills are behind and how many are still to come. A second look is never counted again. They follow from the layout and keep away from the crosshair and the line of the kill.
- **Музыка** changes from video to video, or is one tune of the site, one of the library, or none. It follows the film (`score.ts`): low and dark where nothing happens, a swell before a kill, the strongest bar on the largest moments. A kill is a little louder than the talk around it (`impact.ts`). When the tunes change by themselves, another match gets another one; up to three are used in a film, and their authors stand in the description. **Звук игры** is «Только выстрелы» unless the person chooses otherwise: the songs, voices and noises of the recordings are not even opened, and every shot is a clean recorded one from the kit of the reel, at the moment the ammo counter falls. «Как в записи» keeps the sound of the recordings, with everything that was mixed into it. A recording without any shots is named.
- 1080p (60 fps when most of the shown footage has it and the video is no longer than 20 minutes) or 720p30. When there is not enough to show the video gets shorter and says why; nothing is stretched.
- A foreign name at the top is cut away over the whole width. A feed clip with one that cannot be cut away is passed over; in a person's own recording it stays and the page says so. The same goes for the small green lines of another cheat in a lower corner: nothing is blurred there, because hidden lines would make somebody else's cheat look like the user's own.
- The game's version, date and ping at the lower edge are cut off as in the reel (`src/auto/borders.ts`).
- The result has a title, a description with named chapters, tags, a first comment to pin and `.srt` to copy (`titles.ts`, `texts.ts`). A title tells a story in its first letters and uses a number only when it was counted in this film; earlier titles are not repeated. Every phrase can be changed and spoken again. When another tune or game sound is chosen under a finished video, **Пересобрать готовое видео с этим звуком** puts it into the same video; the changed phrases go with it. The narrator is a synthetic voice.
- **The voice.** Every saying of a whole match was spoken beforehand, chosen out of several takes and lies in `public/narrator` (**Built with Fish Audio**, Drama 3; `public/licenses/narrator-NOTICE.txt`). Such lines are there at once and with the time of every word, and the model of the browser is not loaded. A line that is not recorded or that the person has changed is read by the small synthetic voice on the device (`public/models/PROVENANCE.md`, 22 MB the first time). To record new sayings: `scripts/build-narrator.py`.
- **Free music.** Eight tunes in `public/music` that their authors gave to everybody (CC0 1.0), made into loops by `scripts/build-tunes.py`; authors and pages in `public/licenses/music-CC0.txt`.
- The file is opened again and checked (length, size, sound, first and last frame) before it is offered. A copy goes to **Мои видео** when it fits there; otherwise it lives only until the page is closed or the next video is finished.

`src/youtube/` holds the parts: `closer.ts` (the frame at which every kill is written), `picks.ts` (which clips, in which order), `whole.ts` and `bragger.ts` (what is shown and said), `fire.ts` (which stretches are read for shots and where a shot stands in the video; finding and playing them is the work of `src/auto/sound`), `render.ts` (picture and sound), `speech.ts` (the narrator), `tricks.ts` (second looks and held pictures), `score.ts` (how the music follows), `titles.ts` and `texts.ts` (everything that is typed), `make-cover.ts` (the covers; `cover-poster.ts` draws the posters, `cover-plain.ts` is the simple one), `keep.ts` (what earlier videos were made of), `runner.ts` (the job from beginning to end and the series, tested without a browser), `live.ts` (the real parts). `src/one-job.ts` lets only one video be made at a time, in all tabs together; `src/wish.ts` and `src/endurance.ts` carry the work over a crash, `src/room.ts` asks how much fits on the disk.

## Find footage with visible overlays

Open [Kuaishou](https://jitteryy.github.io/hitori-cut/#kuaishou) for an endless vertical feed of PUBG Mobile Metro Royale fights in which cheat overlays are visible on screen. The clip plays in the centre and opens just before the first visible overlay. Clips with a large overlay and a look close to the owner's own edits come first. Scroll, swipe, use ↑ / ↓ or the arrows.

- **Смонтировать** makes the finished video from this clip, see *Automatic edit*.
- **В монтаж** sends the clip to the editor with one click and opens it at the first moment with a visible overlay. It takes the public file the feed is already playing, which is also what the importer returns, so a clip that was watched opens almost at once. If this fails or takes longer than 20 seconds, the importer joins and the first complete file wins.
- **Не то** removes a clip and shows the next one immediately; **Отменить** brings it back. **На потом** saves it. Both votes, clips sent to the editor and earlier imports change the order of everything that follows and of the personal **Топ-10**.
- When unseen clips run out, the best ones repeat and are marked **Повтор**. Unrelated videos are never used as a filler. New finds appear after the current clip without a reload. Clips with foreign adverts are named in `src/metro-refused.json`; the search and the site leave them out for good.
- Votes and the watch history store only IDs, in this browser.

### How the search works

The `Find Metro clips` workflow runs on GitHub, several times a day and without an open browser. Each run:

1. asks the public Kuaishou search up to 1200 questions, three at a time and for at most 16 minutes. `scripts/metro_queries.py` prefers words, hashtags, authors and names of tools that led to accepted clips and keeps trying new ones;
2. reads only the key frames of every new clip, spread over its whole length (`scripts/kuaishou_frames.py`, usually below 2 MB per clip);
3. lets a small network look at the frames (`scripts/metro/`, see its README). It scores a visible overlay, Metro Royale and a fight, and it recognises the game's own report review, which paints players as well. Titles and hashtags decide what is checked first and rule out other games and the report review; they never let a clip in;
4. adds accepted clips to a library that never forgets, re-checks that older entries are still public, and publishes `library.json` and `state.json` as a single commit on the `metro-index` branch (`scripts/metro_publish.py`; what was changed there by hand during the round is kept). They contain public data of the clips, scores, a style vector and what the search needs for the next round, no media. To refuse a clip for good, add its ID and a reason to `src/metro-refused.json`: the search and the site leave it out;
5. looks at recordings of 8 to 40 minutes the search came across (`scripts/metro_matches.py`), 24 frames of each and up to 96 after a hint. A whole match with a cheat drawn all the way goes to `matches.json` on the same branch, and a sheet of frames of every accepted one is kept with the run for two weeks. Such recordings are next to absent: see `scripts/metro/README.md`.

The network can be wrong, and an overlay on the screen is not proof of cheating: some clips are staged or edited. The feed always shows when the search last ran. GitHub delays or skips scheduled runs and pauses schedules after 60 days without repository activity; `workflow_dispatch` starts a run by hand.

## My videos

Open [Мои видео](https://jitteryy.github.io/hitori-cut/#videos) to play, sort, filter, download or remove finished videos saved in this browser. **В редактор** appends a recording to the open project without removing its archive copy. New editor exports are copied there automatically. In Kuaishou results, use **В «Мои видео»** to keep a particular version. If local storage is full or unavailable the editor still offers the finished MP4 for download. Earlier downloads are not scanned automatically: choose the files from Downloads to add them. Clearing site data deletes these local copies, so keep important MP4 files on disk.

## Complete-video workflow

- Focus either track to zoom with **+ / −**, reset with **0**, mark an interval with **I / O** and play just that interval with **P**. The time ruler, real frames, audio waveform and both selection handles share the same window. Use **Оставить выделенное** to keep only the chosen video without changing music. Actual audio peaks are shown for supported sizes and formats; the track stays editable without a waveform.
- Each mixer channel has a mute button. **Начать от курсора** places an extra sound at the playhead. Mixer levels apply to both preview and export. Choose 720p/1080p and 30/60 fps directly in the export dialog.
- On the focused video track, Q/W trims the current fragment before/after the cursor, ↑/↓ jumps between edit points, and Delete or Backspace removes a selected fragment or marked interval. Dragging over video snaps to frames and nearby cuts; hold Alt for unsnapped scrubbing. Splits alone do not interrupt playback or force extra decoder seeks. Each retained fragment needs at least 0.2 seconds; one project can contain up to 100 fragments.
- The timeline starts with one full range per recording. Manual range deletion closes the gap without changing music offsets; undo/redo, autosave and project JSON retain the kept ranges. Original files are untouched.
- Output presets include **TikTok / Shorts · 9:16** (vertical 1080p/60, full sharp frame over blur, with your logo setting preserved), YouTube (landscape 1080p/60, contain), and quick export (vertical 720p/30). They preserve audio, the opening title and current cut decisions. The editor warns if the sharp picture fills less than half a vertical frame; select crop only after checking that the target and HUD stay visible.
- Full export first tries native WebCodecs encoding with the chosen contain/blur/crop framing, including local MP4 inputs up to the editor's 1.5 GiB limit through bounded Blob slices; the ordinary Kuaishou quality converter retains its strict original-aspect contract. Native intermediates are remuxed without another video encode. Unsupported native capability uses a bounded software fallback; operational errors are not silently hidden.
- Full-video rendering has a250MiB combined intermediate/output cap, duration-derived bitrate bounds, 30-minute per-command software timeouts and explicit final duration verification. It preserves the final partial video frame by rounding **up**, not trimming to a short target. Low-frame-rate sources still repeat frames for60fps; no new motion/detail is invented.
- Undo/redo retains up to 40 steps. One drag of a slider or one typed text is one step, every cut keeps its own. The whole-video flag survives history copies, JSON, autosave and reconnect. Opening a legacy cut project preserves its sound/output settings but explicitly uses complete source recordings instead of its old cuts; the original JSON file is untouched.
- Keyboard: **Space** plays/pauses, arrows seek five seconds, **Ctrl/Cmd+Z** undoes settings, **Ctrl/Cmd+Shift+Z** redoes, **Ctrl/Cmd+S** saves the project, **Ctrl/Cmd+O** adds video, and **Ctrl/Cmd+Enter** exports MP4. Text and number fields retain native editing; sliders, switches and lists have none, so undo works there too. No kill-marking shortcut runs in whole-video mode.
- Before a vertical full-video export, **Проверить первые 3 секунды** plays just the opening with the current mix and decorations. Scrub to your chosen start and use **Вырезать видео до курсора** to remove only the picture and its game audio before that point. Independent music/voice stays put; undo restores the original opening.
- Preflight checks complete source coverage/order, file availability, duration bounds, short soundtracks and framing/upscale risks. If music would hold the final frame, **Обрезать звук по концу видео** removes just the excess audio from the edit; undo restores it. The encoder validates again before loading/encoding.

## A simpler working desk

Choose a format on the start screen, then open footage or use **Все инструменты** for advanced settings before import. In **Твои записи**, move recordings up and down without losing cuts; undo and redo include the order. On a focused timeline, I and O mark the range and Escape clears it. **Скачать MP4** exports the current project without reformatting it. Smaller screens have direct links to the player, tracks, files, audio and framing. Fullscreen-width layouts keep the monitor central; phones have comfortable controls and bounded sound lists. Original waveform, game sounds, own music and the hsoftt choice stay separate from source-file storage.

Long operations show actual percentage, elapsed time and cancellation — no fabricated completion estimate. Errors distinguish memory/capability/output verification and retain expandable technical details. An accidentally removed source can be returned in place with **Вернуть**. The paused blur preview refreshes after the first decoded frame and seeking; it no longer stays an empty slate until playback starts. Volume, logo visibility and crop position can be adjusted live without stopping playback. **Во весь экран** expands the complete presentation (including blur/logo), not just the raw video; export exits that mode so progress/cancel controls remain reachable. Global file drops do not navigate away and lose the editor.

New downloads keep the source's filename plus quality/optionalhsoftt suffix instead of always producing indistinguishable `hitori-cut.mp4` copies. Full-export WASM workers are released at each completed job to prevent heap accumulation across repeated edits/native-software switches.

## Your transparent hsoftt logo

The bundled transparent watermark combines the original Telegram icon with the outlined `hsoftt` lettering. The icon is artwork only, not a profile link. This changes the editor's overlay, not graphics already burned into a source video.

**Настройки → Надпись в начале** adds your text to the center of the preview and exported MP4. It starts on the first frame and fades out during the last half of the opening two seconds. Line breaks are supported; turning the option off keeps the text in your project but leaves it out of the video.

**Логотип hsoftt** is enabled at 45% in new projects. Existing projects retain their logo setting, including when it is off. Preview, native Canvas encoding and the FFmpeg fallback use the same layout: a compact right-side mark for portrait (16.5% of frame width, 15% right inset, vertically centered at 80%), and bottom right at 20% for landscape. Check the preview against your gameplay HUD. Use **Заметность логотипа** or disable it. Settings survive projects, recovery and undo. It remains throughout the entire video without trimming or changing audio. Native encoding draws it once per newly drawn source frame, so repeated frames do not accumulate opacity; the software fallback loops the transparent PNG for the complete requested duration.

When enabled, the logo is embedded in the finished MP4. Kuaishou downloads do not add a logo or remove burned-in creator marks.

## Editing a Kuaishou clip for TikTok or Shorts

In **Kuaishou**, download the best available original, then use **Открыть в редакторе**. Select **TikTok / Shorts · 9:16**, check the framing and optional Telegram logo in preview, and use **Скачать MP4**. The obsolete Douyin finishing pass has been removed; saved projects open without it. Export does not automatically add zoom, grain, an opening fade or a speed change. Only publish footage you own or have permission to use; changing format or adding a logo does not guarantee recommendations or change moderation.

## Recoverable local drafts

Editing decisions and the selected library sound ID autosave locally after edits and on page hide. After reload, choose **Восстановить**, then reconnect the original videos. A unique name/size/duration match also supports files whose modification timestamp changed. Ambiguous matches are never guessed. Saved library audio can reconnect automatically.

Drafts contain settings, marks and cut decisions, **not video bytes**. They are browser/origin-local, not a server backup. Old or corrupt drafts are not silently overwritten; discard is explicit. New work is kept even while the last montage waits for an answer: that one is put aside (up to five) and offered again later. Manual project JSON downloads remain available.

## Portable backups of your sound library

To add a private pack to the **live editor in your default browser**, run `python scripts/import-local-sounds.py "path/to/library.hitori-sounds"`. It opens Hitori Cut and offers that one file from `127.0.0.1` for up to ten minutes or until import succeeds. The music is not included in the site, sent to GitHub, or added to other browsers. If the browser asks about local network access, it is connecting to this helper on your own computer.

**Мои копии → Подготовить копию звуков** creates a `.hitori-sounds` file containing original audio bytes, display names, original filenames and bounded metadata. It is a real content backup, unlike projectJSON or the application's portable ZIP. Download the prepared copy and keep it independently of browser storage. The file is **not encrypted**; keep private recordings private.

**Восстановить из копии** verifies the complete format, exact size bounds and everySHA256 before adding anything; supported audio metadata is checked too. It adds missing sounds without clearing the library, changing already-saved names, or replacing the currently selected music. A corrupt/truncated copy is rejected; duplicate bytes are skipped. Capacity is preflighted (100tracks/500MiB). A late browser-quota/concurrency failure or cancellation during commits may leave explicitly reported already-added tracks, never delete existing data. Restored display names apply only to new records in the same IndexedDB transaction that deduplicates them.

The binary format uses a bounded UTF-8 manifest plus originalBlob parts, without base64 or a full-library ArrayBuffer. SHA hashing is sequential and limited to one≤150MiB file at a time. No sound is uploaded to any server. Archive extensions/paths never cause filesystem extraction. Application ZIPs/releases still exclude personal recordings/backups.

## Record your own narration

In **Твои звуки → Своя озвучка**, explicitly click **Записать с микрофона**. Permission is requested only then. A native AudioWorklet records up to 60 seconds of mono PCM, shows time/level, and releases microphone tracks on stop/cancel/errors. Review the WAV and choose **Сохранить в библиотеку**; it then behaves like any saved sound. Canceling a pending permission request prevents late capture.

There is no speech API, audio upload or paid inference. HTTPS/localhost, microphone permission and AudioWorklet support are required. One library sound (music **or** narration) is active at a time, alongside the gameplay audio; this is not simultaneous multi-track narration/music mixing.

### Word-by-word subtitles

In the video editor, choose a narration under **Твои звуки**, then click **Субтитры** below the selected sound. The first use loads GigaAM v3 CTC (Russian, 225 MB of INT8 weights). Inference runs on the device; the audio is never uploaded. To replace an old transcript, select **Распознать заново**. This bypasses the transcript cache and preserves existing words and edits if recognition fails or is cancelled. Words appear one at a time near the bottom in extra-bold white Unbounded, with a soft shadow and short horizontal motion trails. Preview and MP4 use the same timed animation. The preview respects the system’s reduced-motion preference. Check the preview, then use **Исправить слова** to fix an individual word or replace every exact match in this recording. Save recurring corrections to the browser dictionary explicitly to apply them to new transcriptions (for example, `патов` → `паков` in gaming narration). Recognition can still mishear words, so review the captions before exporting them into the MP4. Click **Субтитры** again to hide them.

Words follow the attached narration, not the gameplay sound: changing its start or cutting a portion re-times the captions, including over a held final frame. Project JSON and autosave store the enabled transcript, including corrections, tied to the exact sound content. Reconnect that same sound after restoring a project.

## Night studio interface

All workspaces share one montage desk: material on the left, the picture in the middle, settings on the right, tracks below. Graphite is the default, the light theme is under **Ещё**; the browser remembers the choice. On a phone the desk becomes one column and the workspaces move to the bottom. The theme changes nothing in a video. Values, rules and the origin of fonts and icons are in `DESIGN.md`.

## Reusable sound library

In the video editor, **Выбрать** sets the primary soundtrack (including the voice used for subtitles). **Наложить** adds a separate library sound without replacing it. Add up to three extra sounds. In **Громкость дорожек**, adjust the source video, primary soundtrack and each added layer independently from 0% to 100%, including during playback. Set each added layer’s start time there as well. The layers play together, stop at the end of the existing edit and are mixed into the exported MP4. Removing a layer does not delete its library file. Drafts and project JSON remember layers by library ID; restore the same audio files first when moving a project to another browser.

In **Твои звуки**, click **Добавить звуки** and select music, narration or sound-effect files. Files are saved in this browser's IndexedDB, not just kept in memory. If the montage has no soundtrack, the first successfully saved sound is selected. Otherwise uploading only adds to the library without replacing the active soundtrack. Use **Выбрать** to switch tracks for any later video.

- Upload up to 20 files per batch. Limits: 100 distinct sounds, 150 MiB/file, 500 MiB total, up to one hour per sound. Browser/device quotas may be smaller and are reported without claiming success.
- Search by title/original filename; sort by recent/name/duration. Preview has an explicit player and stop state. Rename, download an original or safely confirm deletion under **Ещё**. Re-uploading identical bytes does not duplicate storage or undo a rename.
- One library sound is active per montage, using the existing start-offset and volume controls. This is not a multi-layer sound-effects timeline.
- Files/names survive normal reloads and closing the browser. **They are local to this browser profile and origin**: another browser/device or the portable localhost copy has a separate library. Nothing is uploaded or synchronized to the server.
- Manual site-data cleanup, private browsing, storage pressure or browser settings can remove local data. Keep originals separately. **Где хранятся звуки? → Защитить от автоочистки** requests persistent storage if supported; the browser may decline, and manual cleanup still deletes it.
- Project JSON stores the selected sound's name/settings, not library bytes. Removing a library item does not remove an already attached copy from the current montage.

## Kuaishou links, quieter original audio and your own sounds

Short shares and direct mobile video links support both Kuaishou `photo` and `long-video` pages. Paste the complete **Share** message, including Chinese/English text; Chinese quote/bracket wrappers around the URL are handled too. Only public single-video pages on the approved hosts are accepted; profile pages, login-only/private videos and access restrictions are not bypassed.

Open **[Kuaishou](https://jitteryy.github.io/hitori-cut/#kuaishou)**, paste up to ten public links or share messages and click **Загрузить в лучшем качестве**. The downloader ranks the primary video's publicly offered renditions by source dimensions, frame rate and bitrate, then downloads the best available MP4. The full frame, timing and original video packets are retained; fake 1080p, frame duplication and automatic TikTok formatting are not applied. A larger output cannot recover detail the source doesn't contain.

By default the complete original file is returned without running the encoder. The browser checks the MP4 container and labels its dimensions and approximate source FPS from a short packet sample. Playback support depends on the browser and codec; if preview fails, the file is still downloadable for use in a player. To make a TikTok version or otherwise reframe it, open a playable clip in the editor and choose its export settings there.

**Watermark scope:** a direct platform stream may omit a platform-added watermark. Burned-in creator names/logos/text are **not removed, inpainted or certified absent**. Do not represent somebody else's footage as your own.

**Mixing is optional.** Original audio defaults to 100%, with no processing unless you turn it down or add an audible track. It linearly lowers **all original audio together**: gunshots, footsteps, existing music and commentary. It does not distinguish or remove any voice/music source and applies no spectral masks, gates, dynamic compression, synthetic effects or auto-boost. Changing volume still requires high-bitrate AAC encoding; that is not a bit-exact copy of the compressed original audio.

**Добавить свой звук** is available directly beside the links. It uses the same persistent browser sound library as the montage editor: upload a collection once, choose one active soundtrack, preview/rename/remove/download it later. Default own-track gain is80%; choose its start offset. The selected section begins at video time0, never loops, is padded with silence if short and trimmed at the video end. Clearing the selected sound and applying again removes the prior overlay, including on silent original footage.

The float sum is measured before any integer conversion; a single shared attenuation is applied only if required for peak safety, then decoded AAC peaks are checked. This avoids clipping without reshaping dynamics. Audio changes copy the source video packets without re-encoding them. When a mix is applied, the untouched original is available separately. No silent multichannel downmixing: mono/stereo is supported, and mono is duplicated to stereo only when mixing it with stereo audio.

Sound files remain local. Results plus the currently loaded own track share a600MiB retained-media budget. Removing a saved library item does not erase an already selected copy; clearing site data/private mode/eviction can erase the library. Download finished videos before closing the tab. Clips without added tracks use 100% clip-audio level when handed to the editor. With an added track, the editor receives the untouched source and loads the chosen audio separately with the applied start and volume settings.

Retired separation experiments remain in source history/files for reference, but are not imported by the regular UI. Standard builds/portable ZIPs do not include their generated model weights or ONNX runtime, and normal processing does not download/run them.

The public downloader has conservative resource limits: one download worker, bounded queue/cache, 250 MiB per video, a 120-second share-page deadline followed by one shared eight-minute CDN-media budget across all rendition attempts, a separate eight-minute client-transfer bound, ten-minute expiry, at most two file-read attempts per job and one active reader. The browser separates its eleven-minute server-resolution budget from the eight-minute transfer budget, and retries one interrupted/truncated transfer using the same cached job, not another upstream import. The isolated HTTPS proxy uses TCP HTTP/1.1 or HTTP/2 rather than HTTP/3 for these large downloads. Admission is capped at 24 jobs per rolling day and 12 per hour. Behind the shipped loopback proxy the hourly limit is shared, not a user identity. These are download-service safeguards, **not an export quota**. Received files are deleted through the client API cleanup; stale jobs expire automatically.

The static editor and local volume/music processing can work from the portable local copy. **Fetching a new Kuaishou link still requires internet and an available downloader.** Backend source is in the repository under `backend/`; it is not hosted by GitHub Pages and not part of the archive. See `backend/README.md` and `deploy-media/README.md` for operation. A website/free DNS provider or Kuaishou itself can change; this is not a promise of permanent service availability.

## Important limitations

- Normal export does not recognize kills or select highlights: it retains all input footage. Only **Автомонтаж** selects moments, and it reads them from the game's HUD. Legacy heuristic planner source/tests are retained for compatibility, not invoked by the whole-video interface.
- Full browser audio decoding is deliberately capped at 24 MiB / 90 seconds for a video, and 24 MiB / 180 seconds for music. Longer/larger recordings use bounded visual sampling instead. Music can still be used in the export when automatic tempo detection is unavailable.
- Visual analysis samples at most 60 frames per recording. Short events can be missed. Automatic tempo and beat alignment are approximate, not perfect music understanding.
- Short music is padded with silence after it ends, not silently repeated. Choose a long enough music section.
- Export re-encodes the selected video using H.264, CRF 18 with Lanczos scaling, and AAC audio. It is not lossless or a guarantee of unchanged quality. 60 fps cannot add real motion detail absent from a 30 fps source. Platforms apply their own compression.
- Browser-native decoding must support each source for analysis/preview. Standard H.264 MP4 is recommended. HEVC/MKV support varies.
- Prefer current desktop Chrome or Edge. 1080p/60 fps can be slow and memory-intensive; keep the tab open. Phones may run out of memory. Choose 720p/30 fps if needed.
- The single-thread WebAssembly engine does not need SharedArrayBuffer, COOP/COEP headers, or a backend. WORKERFS reads original files in slices. Where unavailable, the copying fallback rejects files over 64 MiB rather than copying gigabytes into memory.
- Use only footage and music you have permission to publish. No rights are granted to third-party tracks. The app does not publish, spam, or guarantee sales/views.

## Keep a copy independent of hosting

GitHub Pages and browser storage are not guaranteed forever. There are two backups:

### Built offline release (recommended)

Download `hitori-cut-offline.zip` from the repository's Releases, extract it, and run `start-windows.cmd`. Python 3 or Node.js must be installed. The launcher serves the included **prebuilt** editor on `http://127.0.0.1:8789/hitori-cut/`; no npm, account, internet connection, or model is required. Keep its terminal open while editing.

Other systems:

```sh
python3 serve-local.py
# or
node serve-local.mjs
```

Do not open `index.html` with `file://`: browser workers need HTTP(S), including local loopback HTTP.

### Browser offline cache

Click **Работать без интернета** in the **Ещё** menu of the website. It caches the app, video encoder, audio models and runtime (roughly 300 MB in this build) in that browser. Revisit the same URL offline. After an update of the site only changed files are loaded and the earlier copy goes, except for files that an open tab still needs; a download that broke off goes on where it stopped. The browser may evict storage or clear it with site data; the downloadable release is the stronger backup. Uploaded recordings and output files are not cached by the service worker.

## Develop and build

Node.js 22.12+ (24 recommended):

```sh
npm ci
npm test
npm run dev
# http://127.0.0.1:5178/hitori-cut/

npm run build
python serve-local.py
# Optional headless local launch: python serve-local.py --no-open
# Node fallback: node serve-local.mjs --no-open
```

`postinstall` vendors pinned single-thread FFmpeg and native-video dependency license texts. React, FFmpeg, the transparent logo and fonts are bundled locally. Standard builds neither download nor ship the retired separation models/ONNX runtime, and no external inference API is used. Link import uses the configured separate media endpoint; it never uploads locally selected recordings or audio.

Optional desktop-only format/memory stress check (about 1 GiB observed Node RSS for the 500 MiB case):

```sh
node --import tsx scripts/check-sound-backup.mjs 500
```

The development-only `scripts/render-matrix.browser.js` runs actual native/software render combinations after a documented local fixture is supplied. `scripts/soak-render.browser.js` adds bounded longevity/cancellation checks (default 95 minutes, metadata-only results). Neither is loaded by the app or deployed as an automatic user test.

Create a portable built archive:

```sh
npm run build
python scripts/package-offline.py
```

## GitHub Pages

This source is a standalone repository; it contains no shop configuration, Telegram sessions, tokens, or recordings. The base path is `/hitori-cut/`. Enable Pages with the GitHub Actions source. `.github/workflows/pages.yml` tests, builds and deploys `dist` on pushes to `main`.

There is no need to commit generated WASM or `dist`. The workflow obtains pinned dependencies using `package-lock.json`. The prebuilt offline release contains the complete runtime so it remains usable without future package downloads.

## Privacy and safety

Locally selected media stays on the device. Playback uses object URLs and workers; explicit project saves, sound library entries and finished MP4s use browser storage. There is no analytics beacon, advertising tracker, user database, or video-upload endpoint. For Kuaishou import, the link is sent to the dedicated downloader, which fetches a public stream into a private temporary cache and transfers it to the browser. Standard processing uses no model separation. Hosting still processes ordinary request technical data. Cancelling encoding terminates the worker; later work starts a fresh one. Finished videos are kept in this browser until you delete them, and **В редактор** also saves the clip and the earlier edit as projects; on a shared computer delete them before you leave. Saved sound-library files and project-decision drafts are intentionally stored locally in this browser; sound backups are explicit downloads. Download projects/results yourself before closing the page.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the GPL-licensed FFmpeg engine, wrapper and React licenses, corresponding source locations and rebuild information.
