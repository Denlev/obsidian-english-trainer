# Free courses

Courses made from free sources (CC BY, public domain) and from our own texts. Unlike the books in
`materials/` (never in git), these may be kept and shared.

## Layout

```
courses/<course-id>/course.json      CourseInfo (src/course.ts); "id" equals the folder name
courses/<course-id>/units/<id>.json  CourseUnit, one per unit marked "ready": true
courses/<course-id>/SOURCES.md       every unit: title, author, link, licence, what was changed
courses/<course-id>/img/             pictures, only if their licence allows it
```

The release script packages these courses once as `free-courses.json`. A local install includes this asset, and the harness serves the original course folders. Manually installed courses in the plugin's `materials/` folder are still supported.

## Rules

- Only CC BY / CC BY-SA / CC0 / public domain texts. Skip anything NC, ND or "all rights reserved",
  and third-party parts inside a free page (agency photos, Reuters/AP texts in VOA articles).
- A unit that uses a source ends its text with a line in Markdown:
  `*Источник: [Title](url), Author, licence. Adapted.*` For audio that exists online:
  `[🎧 Слушать оригинал](url)`. No audio files in the repo.
- Units follow the existing story format (`kind: "story"`): text split into rule blocks with a Russian
  summary (`ru`), a glossary (word, English explanation, Russian), and exercises of the existing types
  (choice, gap, write, open, match). Instructions in English with `ru`.
- `npm test` checks every course here (tests/courses.test.ts).
