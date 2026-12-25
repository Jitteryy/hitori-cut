"""How clearly a cheat is drawn right before every result of a fight.

`metro-fights.ts` gives a downloaded clip and the times of its results, the finder's own network looks at the
pictures. Prints one number from 0 to 1 for every time, or null where no picture could be read. The videos of
the site should show what they are about: an enemy that the game would have hidden.
"""
import json
import sys

import cv2

from metro_index import Judge, picture

# The enemy is on the screen shortly before the game reports the result.
BEFORE = (1., .65, .3)
BATCH = 8


def frames(file, moments):
    """(moment, picture) for every moment the clip still has, in one pass."""
    cv2.setNumThreads(1)
    video = cv2.VideoCapture(file, cv2.CAP_FFMPEG)
    rate = video.get(cv2.CAP_PROP_FPS)
    half = .5 / rate if 1 <= rate <= 240 else 1 / 60
    waiting = sorted(set(moments), reverse=True)
    while waiting and video.grab():
        now = video.get(cv2.CAP_PROP_POS_MSEC) / 1000
        if now < waiting[-1] - half:
            continue
        ok, frame = video.retrieve()
        if not ok or min(frame.shape[:2]) < 160 or max(frame.shape[:2]) > 4096:
            break
        shown = picture(frame)
        while waiting and now >= waiting[-1] - half:
            yield waiting.pop(), shown


def visible(file, times, judge):
    clear, batch = {}, []

    def look():
        for (moment, _), answer in zip(batch, judge.look([shown for _, shown in batch])):
            clear[moment] = answer['overlay']
        batch.clear()

    for item in frames(file, [max(0., round(time - early, 3)) for time in times for early in BEFORE]):
        batch.append(item)
        if len(batch) == BATCH:
            look()
    if batch:
        look()
    result = []
    for time in times:
        # Two clear pictures are proof, one odd frame is not.
        best = sorted((clear[m] for m in {max(0., round(time - early, 3)) for early in BEFORE} if m in clear), reverse=True)[:2]
        result.append(round(sum(best) / len(best), 2) if best else None)
    return result


if __name__ == '__main__':
    print(json.dumps(visible(sys.argv[1], [float(time) for time in sys.argv[2:]], Judge())))
