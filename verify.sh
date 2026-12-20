#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
out="renders/Summer-Harbor-v01.mp4"
ffprobe -v error -count_frames -show_entries stream=codec_type,codec_name,width,height,avg_frame_rate,duration,nb_read_frames,pix_fmt:format=size -of json "$out" > verify/encoding.json
node --input-type=module <<'JS'
import fs from 'node:fs';
const stat=JSON.parse(fs.readFileSync('verify/encoding.json','utf8')),v=stat.streams[0];
if(stat.streams.length!==1||v.width!==1152||v.height!==1152||v.avg_frame_rate!=='60/1'||+v.duration!==12||+v.nb_read_frames!==720)throw Error('Incorrect export');
const poses=fs.readFileSync('tmp/voyage.dat','utf8').trim().split('\n').map(l=>l.split(' ').map(Number));
const dist=poses.slice(1).map((r,i)=>Math.hypot(r[1]-poses[i][1],r[2]-poses[i][2]));
const yaw=poses.slice(1).map((r,i)=>Math.abs(Math.atan2(Math.sin(r[3]-poses[i][3]),Math.cos(r[3]-poses[i][3]))));
if(poses.length!==720||Math.max(...dist)>6||Math.max(...yaw)>.19)throw Error('Check pose continuity');
const report={...stat,projectionDegrees:42,sampleCount:poses.length,peakScreenDelta:Math.max(...dist),peakYawDeltaRad:Math.max(...yaw),speedAtFinish:poses.at(-1)[4],longestTrailSamples:Math.max(...poses.map(r=>r[8]))};
console.log(JSON.stringify(report));
fs.writeFileSync('verify/checks.json',JSON.stringify(report,null,2));
JS
ffmpeg -v error -y -i "$out" -vf "select='eq(n,0)+eq(n,53)+eq(n,156)+eq(n,213)+eq(n,278)+eq(n,333)+eq(n,390)+eq(n,479)+eq(n,530)+eq(n,570)+eq(n,630)+eq(n,719)',scale=360:360:flags=area,tile=4x3:padding=3:color=0x092a37" -frames:v 1 verify/frames.png
ffmpeg -v error -y -ss 9.55 -i "$out" -frames:v 1 verify/hero.png
shasum -a 256 "$out" | tee verify/master.sha256

