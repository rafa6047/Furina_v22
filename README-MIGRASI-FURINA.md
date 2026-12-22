# Migrasi Fitur SC Furina

Target hanya **FURINA-MD**. Cantarella, Mornye, Ourin, dan project lain tidak diubah.

## Command baru / diperbarui

| Command | Fungsi | Source |
|---|---|---|
| `.idelyric3 <judul> [mulai] [akhir] [hitam\|putih] [60fps\|120fps]` | Video lirik gaya IDE Rust 720x1280 | `lib/idelyric3.js` (IDE Lyric 3 asli) |
| `.lirikbrat <judul>` / `.lirikvid2 <judul>` | Video lirik Brat 720x720 | `lib/lirikbrat.js` (kode dari owner, utuh) |
| `.pixiv <kata kunci>` | Cari artwork Pixiv | `scrape/pixiv.js` (Codeku 7630ec) |
| `.pixivdl <url/id>` | Download artwork Pixiv | `scrape/pixiv.js` |
| `.vidgap <url>` | Download via VidGap (Playwright) | `scrape/vidgap.js` (Codeku sz06td) |
| `.venice <pertanyaan>` | Chat Venice AI | `scrape/venice.js` (Codeku 487a56) |
| `.veniceimg <prompt>` | Gambar Venice AI | `scrape/venice.js` |
| `.venicemodels [text\|image\|video\|audio]` | Daftar model Venice | `scrape/venice.js` |
| `.play <judul/url>` | Cari + kirim audio YouTube (satu handler) | `lib/play_service.js` + `scrape/youtube-codeku.js` (Codeku 4cn70c) |
| `.ytmp3 <judul/url>` | Download audio YouTube | sama |
| `.ytmp4 [kualitas] <url>` | Download video YouTube 144/240/360/720/1080p | sama |
| `.ytsearch <kata kunci>` | Cari YouTube, pilih MP3/MP4 | sama |

Format Lirik Brat yang didukung (persis aslinya):

```text
.lirikbrat ayo senyumlah
.lirikbrat ayo senyumlah | awal
.lirikbrat seluruh cinta | 1:15-1:45
.lirikbrat ayo senyumlah | tersenyum ayo
```

## Install dependency baru

Dua dependency ditambahkan ke `package.json` Furina (dependency utama tidak diganti):

```bash
npm install
npx playwright install chromium
```

- `@napi-rs/canvas` — wajib untuk `.idelyric3`.
- `playwright` + browser Chromium — wajib untuk `.vidgap`. Tanpa ini bot tetap
  jalan; `.vidgap` membalas instruksi instalasi.
- FFmpeg dengan `libx264` + filter `ass` (libass) — wajib untuk `.idelyric3`
  dan `.lirikbrat`. Kode memakai `@ffmpeg-installer/ffmpeg` / `ffmpeg-static`
  dari dependency Furina bila `ffmpeg` sistem tidak ada di PATH.
  Cek: `ffmpeg -hide_banner -encoders | grep libx264` dan
  `ffmpeg -hide_banner -filters | grep ass`.

Audio `.idelyric3` dicari lewat jalur audio Furina (`lib/play_service.js`)
lebih dulu, lalu seluruh jalur asli IDE Lyric 3 (yt-dlp di `bin/yt-dlp`,
ytdl-core, Piped, API audio) tetap jadi fallback. Reply audio/video lagu
juga tetap didukung seperti aslinya.

GIF opsional Lirik Brat: taruh file `monkey.gif` di `temp/lirikbrat/monkey.gif`
maka otomatis dioverlay seperti source aslinya.

## API key yang harus diisi

Jangan tulis key asli di repo publik. Isi lewat environment variable
(atau `global.*` di `settings.js`):

```bash
YONZ_API_KEY=isi_key_yonz_kamu
VENICE_API_KEY=isi_key_venice_kamu
```

- `YONZ_API_KEY` — wajib untuk `.lirikbrat` / `.lirikvid2`
  (pencarian lagu, lirik, dan Gemini pemilihan reff).
  Placeholder `isisendiri` dari source tidak dipakai.
- `VENICE_API_KEY` — wajib untuk `.venice` / `.veniceimg`
  (daftar di venice.ai/settings/api). `.venicemodels` tidak butuh key.

Tanpa key, command membalas instruksi pengisian, bukan error mentah.

## Catatan provider YouTube

`.play`, `.ytmp3`, `.ytmp4`, `.ytsearch` sekarang memakai source Codeku
(search Innertube youtube.com + converter cnv/y2mate) sebagai provider utama.
Bila provider utama gagal (mis. `cnv.cx` memblokir IP server dengan 403),
audio jatuh ke provider lama Furina (Savetube/Invidious, Azbry, YTConvert)
dan video jatuh ke downloader lama (`fitur/youtubedl.js`, batas 90 detik).
Semua hasil divalidasi magic bytes + MIME sebelum dikirim ke WhatsApp:
audio `audio/mpeg`, video `video/mp4` faststart.

## File yang dibuat

- `lib/idelyric3.js`, `lib/lirikbrat.js`, `lib/codeku_commands.js`
- `scrape/pixiv.js`, `scrape/vidgap.js`, `scrape/venice.js`,
  `scrape/youtube-codeku.js`
- `README-MIGRASI-FURINA.md`, `.env.example`

## File yang diperbarui

- `Furina.js` — require modul baru, case command baru, `.ytsearch` dan
  `.ytmp4` diperbarui di handler yang sama (tidak ada handler duplikat).
- `lib/play_service.js` — provider Codeku, `searchYoutubeList`,
  `downloadVideo`, validasi video, remux faststart.
- `lib/listmenu.js` — menu download/maker menampilkan command final.
- `package.json` — tambah `@napi-rs/canvas`, `playwright`.
- `settings.js` — `global.yonzApiKey`, `global.veniceApiKey` dari env.
