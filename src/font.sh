#!/bin/bash
set -e
font="${CJK_FONT:-/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc}"
: > art/titles.bin
for a in 水深与焦散 波纹与高光 动态倒影 岸边白沫 四点浮力 转弯尾浪 基础水面 完整效果; do
 magick -size 132x36 xc:black -fill white -font "$font" -pointsize 22 -gravity West -annotate +0-1 "$a" -depth 8 gray:- >> art/titles.bin
done
for a in 01 02 03 04 05 06;do
 magick -size 132x36 xc:black -fill white -font DejaVu-Sans-Bold -pointsize 21 -gravity West -annotate +0+0 "$a" -depth 8 gray:- >> art/titles.bin
done

