# QC checklist (before telling the person it is done)

Look at real frames (`studio sheet <mp4>`, `studio hf snapshot <p> --review`), not only at command output.

## Truth and words
- [ ] Every price, discount, number, rating, quote, award and claim is in BRIEF.md "Approved claims" or the person's
      own site/files. Nothing invented; no leftover placeholder ("Your big promise", "Customer name", "example.com").
- [ ] Brand name, product names and URL spelled exactly as the brand writes them (check captions too).
- [ ] The CTA words in the voice, on screen and on the ad button match.
- [ ] Language: one language per version; fonts render (no boxes), RTL reads right to left, numbers correct.

## Picture
- [ ] Frame 0 already shows the hook or product (it is the thumbnail).
- [ ] Text inside the safe zone for its platform; nothing cut by a crop or covered by captions.
- [ ] Captions readable (3 words, pill, accent word), never over faces, products or on-screen text.
- [ ] Logo or brand name visible on the end card, end card held ≥ 2 s.
- [ ] Nothing still for more than 3 s unless deliberate; no empty frames at cuts.
- [ ] `studio check` reports 0 errors; only the expected structure warnings remain.

## Sound
- [ ] Voice clear, no clipped words at line starts/ends, natural pace (~2.5 words/s in English).
- [ ] Music under the voice, fades in and out, ends with the video. Their own track: rights confirmed by them.
      Downloaded track: `CREDITS.md` exists; for CC BY / BY-SA, give them the credit line for the post.
- [ ] Exports at −14 LUFS, true peak ≤ −1 dB (`studio export` reports it).

## Files
- [ ] Right sizes per platform (9:16 1080x1920, 4:5 1080x1350, 16:9 1920x1080, 1:1 1080x1080), H.264 + AAC, 30 fps.
- [ ] Length within the platform's good range (`platforms.md`), and what was asked.
- [ ] File names say platform and size; paths given to the person.
- [ ] Realistic AI voices or faces: remind the person that some platforms ask advertisers to label AI-generated
      content.

## Clean up
- [ ] No preview servers or long jobs left running (`studio hf preview` stopped).
- [ ] Projects and exports in the person's output folder (`config get outputDir`), nothing left in temp folders they
      need.
