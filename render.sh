#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p tmp renders verify
[[ -d node_modules/three ]] || npm install --ignore-scripts --no-audit --no-fund
node src/helm.mjs
magick art/shore.png -filter Mitchell -resize 576x576 -unsharp 0x0.72+0.58+0.02 -depth 8 rgb:tmp/bg.bin
"${CXX:-c++}" -std=c++17 -O3 -ffast-math -pthread src/main.cpp -o tmp/harbor
echo 'Render start'
export JOBS="${JOBS:-4}"
out="renders/Summer-Harbor-v01.mp4"
./tmp/harbor tour | ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgb24 -s 576x576 -framerate 60 -i - -an \
 -vf "scale=1152:1152:flags=neighbor:out_color_matrix=bt709:out_range=tv,format=yuv420p" \
 -color_primaries bt709 -color_trc bt709 -colorspace bt709 -c:v libx264 -preset fast -crf 15 -threads 4 -g 60 -movflags +faststart \
 -metadata title="Summer Harbor | Cozywater · 42°" -metadata comment="Pixel water study. Cozywater core by Ohad Barzilay (Civax) · MIT." tmp/master.mp4
frames=$(ffprobe -v error -select_streams v:0 -show_entries stream=nb_frames -of csv=p=0 tmp/master.mp4)
[[ "$frames" = 720 ]]
mv -f tmp/master.mp4 "$out"
bash verify.sh
echo 'Render done'

