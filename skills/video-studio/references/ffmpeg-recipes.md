# FFmpeg recipes

Run through `studio ffmpeg ...` / `studio ffprobe ...` (finds the binary on every OS). Never overwrite the input;
write a new file. Delivery files still go through `studio export` for size and loudness. `ENC` below means:

```
-c:v libx264 -profile:v high -pix_fmt yuv420p -crf 18 -preset slow -c:a aac -b:a 160k -ar 48000 -movflags +faststart -map_metadata -1
```

`-map_metadata -1` takes out the place, date and phone model that phones write into every film. The `studio` commands do
that by themselves; own commands with `-c copy` need it before the file goes online.

## Trim

```
studio ffmpeg -ss 3.2 -to 18.5 -i in.mp4 ENC trimmed.mp4          # frame-accurate (re-encode)
studio ffmpeg -ss 00:00:03 -i in.mp4 -t 15 -c copy quick.mp4       # instant, cuts on keyframes only
```

## Keep segments (cut retakes / false starts)

Find the bad spans with `studio transcript in.mp4 --json`. Simple way: `studio clip` the good parts, then `studio join`
them. In one step:

```
studio ffmpeg -i in.mp4 -filter_complex "[0:v]trim=0:4.2,setpts=PTS-STARTPTS[v0];[0:a]atrim=0:4.2,asetpts=PTS-STARTPTS,afade=t=out:st=4.188:d=0.012[a0];[0:v]trim=6.8:15.1,setpts=PTS-STARTPTS[v1];[0:a]atrim=6.8:15.1,asetpts=PTS-STARTPTS,afade=t=in:d=0.012[a1];[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]" -map "[v]" -map "[a]" ENC kept.mp4
```
(`studio cut-silence` builds exactly this graph for silences; many segments → it uses a filter script file.)

## Join clips by hand

`studio join a.mp4 b.mp4` matches sizes, speed and missing sound by itself. For special cases, with everything already
the same size, fps and audio layout:

```
studio ffmpeg -i intro.mp4 -i main.mp4 -i end.mp4 -filter_complex "[0:v][0:a][1:v][1:a][2:v][2:a]concat=n=3:v=1:a=1[v][a]" -map "[v]" -map "[a]" ENC joined.mp4
```
A clip without audio: add silence first: `-f lavfi -t <dur> -i anullsrc=r=48000:cl=stereo` and use it as that clip's audio.

## Logo in the corner (no project)

```
studio ffmpeg -i in.mp4 -loop 1 -i logo.png -filter_complex "[1:v]scale=150:-1,format=rgba,fade=in:st=0.3:d=0.5:alpha=1[lg];[0:v][lg]overlay=W-w-48:48:shortest=1" -c:v libx264 -pix_fmt yuv420p -crf 18 -preset slow -c:a copy -movflags +faststart logo.mp4
```
Width about 14% of the video's short side (150 px at 1080). Top-left: `overlay=48:48`. `-loop 1` keeps the logo
image alive for the whole video; `shortest=1` ends with the video.

## Music under voice by hand

`studio mix video.mp4 --music music.mp3` does this. To tune the numbers yourself:

```
studio ffmpeg -i video.mp4 -i music.mp3 -filter_complex "[1:a]volume=0.35,afade=t=in:d=1,afade=t=out:st=<dur-2>:d=2[m];[m][0:a]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[duck];[0:a][duck]amix=inputs=2:duration=first:normalize=0[a]" -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 160k -shortest mixed.mp4
```
Then `studio export mixed.mp4 --platform ...` for −14 LUFS. Music only (no voice): `-filter_complex "[1:a]afade=t=in:d=1,afade=t=out:st=<dur-2>:d=2[a]" -map 0:v -map "[a]" -shortest`.

## Speed, freeze, reverse

```
studio ffmpeg -i in.mp4 -filter_complex "[0:v]setpts=PTS/1.25[v];[0:a]atempo=1.25[a]" -map "[v]" -map "[a]" ENC faster.mp4
studio ffmpeg -i in.mp4 -vf "tpad=stop_mode=clone:stop_duration=2" -af "apad=pad_dur=2" ENC hold-last-frame.mp4
```
`atempo` takes 0.5–2.0 per filter; chain two for more.

## Rotate, flip, fix sideways phone video

```
studio ffmpeg -i in.mp4 -vf "transpose=1" ENC rotated.mp4      # 90° clockwise (2 = counter-clockwise)
studio ffmpeg -i in.mp4 -vf "hflip" ENC mirrored.mp4
```

## Extract audio, frames, GIF

```
studio ffmpeg -i in.mp4 -vn -ac 1 -ar 48000 voice.wav
studio ffmpeg -ss 2.5 -i in.mp4 -frames:v 1 -q:v 2 thumb.jpg
studio ffmpeg -i in.mp4 -vf "fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse" preview.gif
```

## Burn existing subtitles (quick, no styling control)

```
studio ffmpeg -i in.mp4 -vf "subtitles=subs.srt:force_style='Fontsize=18,PrimaryColour=&H00FFFFFF,OutlineColour=&H80000000,BorderStyle=3,MarginV=120'" ENC subbed.mp4
```
For brand-styled, word-highlight captions use `studio caption <video> --transcript subs.srt` instead.
Windows paths inside `subtitles=` need escaping (`C\:/path/subs.srt`); simplest is to run from the file's folder.

## Inspect

```
studio ffprobe -v error -show_entries format=duration:stream=codec_name,width,height,r_frame_rate,sample_rate -of json in.mp4
studio ffmpeg -i in.mp4 -af ebur128=peak=true -f null -     # loudness report (last lines)
studio ffmpeg -i in.mp4 -af silencedetect=noise=-35dB:d=0.4 -f null -   # where the pauses are
```
