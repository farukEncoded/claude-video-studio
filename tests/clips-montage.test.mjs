import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseTime, parseRange, snapRange } from '../skills/video-studio/scripts/lib/clips.mjs';
import { collectPhotos, photoSeconds, montageSlots, fitMode, titleTime } from '../skills/video-studio/scripts/lib/montage.mjs';
import { fitFilter, mediaInfo } from '../skills/video-studio/scripts/lib/media.mjs';
import { dropFolder } from '../skills/video-studio/scripts/lib/util.mjs';

test('times can be written the way people write them', () => {
  assert.equal(parseTime('75'), 75);
  assert.equal(parseTime('1:15'), 75);
  assert.equal(parseTime('0:01:15.5'), 75.5);
  assert.ok(Number.isNaN(parseTime('later')));
  assert.deepEqual(parseRange('12-34.5'), { start: 12, end: 34.5 });
  assert.deepEqual(parseRange('1:05 to 1:32'), { start: 65, end: 92 });
  assert.throws(() => parseRange('30-20'), /not a time range/);
});

test('a clip never starts or ends inside a word', () => {
  const words = [{ text: 'We', start: 1, end: 1.3 }, { text: 'bake', start: 1.35, end: 1.8 }, { text: 'daily.', start: 1.9, end: 2.4 }, { text: 'Next', start: 3.5, end: 3.9 }];
  const r = snapRange({ start: 1.5, end: 2.2 }, words);
  assert.ok(r.start > 1.3 && r.start < 1.35, `starts between the words: ${r.start}`);
  assert.ok(r.end >= 2.4 && r.end < 3.5, `ends after the word: ${r.end}`);
  assert.deepEqual(snapRange({ start: 10, end: 12 }, words), { start: 10, end: 12 });
});

test('photos come in the order people expect', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-photos-'));
  try {
    for (const f of ['photo10.jpg', 'photo2.JPG', 'photo1.png', 'notes.txt']) fs.writeFileSync(path.join(dir, f), '');
    assert.deepEqual(collectPhotos(dir).map((f) => path.basename(f)), ['photo1.png', 'photo2.JPG', 'photo10.jpg']);
    assert.throws(() => collectPhotos(path.join(dir, 'nope')), /No photo or folder/);
  } finally { dropFolder(dir, { patience: 8000 }); }
});

test('every photo stays long enough to see, longer when it has words', () => {
  const s = photoSeconds([{ text: '' }, { text: 'Hello there' }, { text: '' }], 15, 2.6, 3);
  assert.ok(Math.abs(s.reduce((a, b) => a + b, 0) - 9.4) < 0.2, s.join(' '));
  const tight = photoSeconds(Array.from({ length: 20 }, (_, i) => ({ text: i === 0 ? 'Words' : '' })), 15);
  assert.ok(tight[0] >= 2.6 && tight[1] >= 1.6, tight.join(' '));
  assert.ok(titleTime({ title: 'Our year in pictures, from the first sketch to opening day' }) > titleTime({ title: 'Autumn' }));
});

test('title and end card sit on the first and last photo', () => {
  const s = montageSlots({ copy: { title: 'Autumn', brandName: 'Us' }, titleSeconds: 2.6, end: { seconds: 3 }, photos: [{ seconds: 2 }, { seconds: 3 }] });
  assert.equal(s.total, 10.6);
  assert.deepEqual(s.title, { id: 'title', start: 0, duration: 2.6 });
  assert.equal(s.photos[1].start, 4.6);
  assert.equal(s.photos[1].textEnd, 7.6);
  assert.deepEqual(s.end, { id: 'end', start: 7.6, duration: 3 });
});

test('the size of a photo is known, whatever its format', () => {
  const video = (codec_name, width, height, more = {}) => ({ codec_type: 'video', codec_name, width, height, r_frame_rate: '25/1', disposition: { attached_pic: 0 }, ...more });
  const sound = { codec_type: 'audio', codec_name: 'aac', sample_rate: '48000' }; const cover = { disposition: { attached_pic: 1 } };
  const info = (format_name, duration, ...streams) => { const p = mediaInfo({ format: { format_name, ...(duration ? { duration: String(duration) } : {}), size: '1000' }, streams }, 'x'); return [p.kind, p.width, p.height]; };
  assert.deepEqual(info('image2', 0.04, video('mjpeg', 1600, 1067)), ['image', 1600, 1067]);
  assert.deepEqual(info('jpeg_pipe', 0, video('mjpeg', 1600, 1067)), ['image', 1600, 1067]);
  assert.deepEqual(info('png_pipe', 0, video('png', 800, 600)), ['image', 800, 600]);
  assert.deepEqual(info('webp_pipe', 0.04, video('webp', 800, 600)), ['image', 800, 600]);
  assert.deepEqual(info('mp3', 180, { ...sound, codec_name: 'mp3' }, video('mjpeg', 500, 500, cover)), ['audio', 0, 0]);
  assert.deepEqual(info('mov,mp4,m4a,3gp,3g2,mj2', 12, video('png', 300, 300, cover), video('h264', 1080, 1920), sound), ['video', 1080, 1920]);
  assert.deepEqual(info('avi', 8, video('mjpeg', 640, 480)), ['video', 640, 480]);
  assert.deepEqual(info('mov,mp4,m4a,3gp,3g2,mj2', 8, video('hevc', 1920, 1080, { side_data_list: [{ rotation: -90 }] }), sound), ['video', 1080, 1920]);
});

test('a photo of a very different shape is shown whole', () => {
  assert.equal(fitMode({ w: 4000, h: 3000 }, 1920, 1080), 'cover');
  assert.equal(fitMode({ w: 4000, h: 3000 }, 1080, 1920), 'whole');
  assert.equal(fitMode({ w: 4000, h: 3000, fit: 'cover' }, 1080, 1920), 'cover');
  assert.match(fitFilter(1080, 1920, 'pad', { tag: 3 }), /gblur.*\[bg3\]\[fg3\]overlay/);
  assert.match(fitFilter(1080, 1920, 'crop', { fx: 0.2 }), /crop=1080:1920:\(iw-1080\)\*0\.2/);
});
