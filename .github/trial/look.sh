#!/bin/bash
# look.sh <folder>: everything one needs to judge its videos without opening them. A film: all-NN.jpg (a picture every 2 s, 30 a sheet), start-N.jpg (the first 16 s, four a second),
# end-1.jpg (the last 15 s), covers.jpg (the covers as small as in the list of YouTube). A reel: reelN-N.jpg (four a second). measured.txt: black, frozen and silent places, loudness.
cd "$1" || exit 1; shopt -s nullglob; ff() { ffmpeg -hide_banner -nostats -loglevel error -y "$@"; }
# A picture is taken where it stands, so the time written on it is its own (the filter fps wrote the time of the picture before).
each() { echo "select=isnan(prev_selected_t)+gt(floor(t/$1+.001)\\,floor(prev_selected_t/$1+.001))"; }
time="drawtext=fontfile='C\:/Windows/Fonts/arial.ttf':text='%{pts\:hms}':x=6:y=6:fontsize=20:fontcolor=white:box=1:boxcolor=black@0.6"
for f in *.mp4; do
  n=${f%.mp4}; long=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f" | cut -d. -f1)
  if [ "$n" = film ]; then
    ff -i "$f" -vf "$(each 2),scale=384:-2,$time,tile=6x5:padding=4" -fps_mode passthrough -q:v 4 all-%02d.jpg &
    ff -t 16 -i "$f" -vf "$(each .25),scale=480:-2,$time,tile=4x4:padding=4" -fps_mode passthrough -q:v 3 start-%d.jpg
    ff -ss $((long > 15 ? long - 15 : 0)) -copyts -i "$f" -vf "$(each .5),scale=480:-2,$time,tile=5x6:padding=4" -frames:v 1 -q:v 3 end-1.jpg
    wait
  else ff -i "$f" -vf "$(each .25),scale=270:-2,$time,tile=10x4:padding=4" -fps_mode passthrough -q:v 3 "$n-%d.jpg"; fi
  { echo "== $f"; ffmpeg -hide_banner -nostats -i "$f" -vf "blackdetect=d=0.2:pix_th=0.08,freezedetect=n=-55dB:d=1" -af "silencedetect=n=-45dB:d=1,ebur128=peak=true:framelog=quiet" -f null - 2>&1 \
    | grep -vE -- '->|mjpeg|wrapped' | grep -E 'Duration|Stream #0.*(Video|Audio)|black_start|freeze_|silence_|I: |LRA: |Peak: |[Ee]rror' | sed -E 's/^\[[^]]*\] *//; s/lavfi\.freezedetect\.//' | awk '!seen[$0]++'; } >> measured.txt
done
covers=(cover*.jpg cover*.png); if [ ${#covers[@]} -gt 0 ]; then ff $(printf -- '-i %s ' "${covers[@]}") -filter_complex "$(for i in "${!covers[@]}"; do printf '[%d:v]scale=360:202,pad=370:212:5:5[c%d];' "$i" "$i"; done)$(for i in "${!covers[@]}"; do printf '[c%d]' "$i"; done)hstack=inputs=${#covers[@]}" -frames:v 1 -q:v 2 covers.jpg 2>/dev/null || cp "${covers[0]}" covers.jpg; fi
ls -la > files.txt; echo "$(ls | wc -l) files"
