# Minecraft VTuber Engine

Webcam face and arm tracking that drives a 3D voxel model built from any Minecraft skin. It runs in your browser from a
small local server, and works **fully offline** after the first install: the tracking models and engine are stored in the
project folder, and your webcam and mic are processed on your computer.

Prefer an installed app? The same features ship as **MC Skin VTuber Studio** for Windows, macOS and Linux on itch.io.

*NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.*

## Images
<img width="92" height="80" alt="image" src="https://github.com/user-attachments/assets/fd60c484-dc3f-41b7-8514-1bd04814c425" />
<img width="120" height="80" alt="image" src="https://github.com/user-attachments/assets/eafa9cbd-6fe8-44a0-8ac4-7f2d9d412561" />
<img width="60" height="80" alt="image" src="https://github.com/user-attachments/assets/b40a3961-f3f7-4953-ab58-ebafadf1cfad" />
<img width="120" height="80" alt="image" src="https://github.com/user-attachments/assets/14dfa413-58ae-456d-98e7-da8efba5872e" />
<img width="120" height="80" alt="image" src="https://github.com/user-attachments/assets/0592ae00-1aea-41c3-95f1-8f397b822f93" />



<img width="2529" height="1350" alt="image" src="https://github.com/user-attachments/assets/a177f481-4ecb-45d1-bc90-542a954ee5c8" />




## Installation

### Requirements
- **[Node.js](https://nodejs.org/) 18 or newer.** It's used only to install the libraries and run a small local web server. Choose the LTS installer, and check it worked with `node --version`.
- **Google Chrome or Microsoft Edge.** Other browsers haven't been tested.
- **A webcam.** A **microphone** is optional, for mouth movement.
- **An internet connection for the first install**, to download the libraries and the tracking models. After that it runs offline.

### Steps
1. **Get the code.** Clone the repository, or download it as a ZIP and extract it somewhere, for example `Documents\Minecraft VTuber`.
   ```
   git clone https://github.com/niam-n/minecraft-vtuber.git "Minecraft VTuber"
   cd "Minecraft VTuber"
   ```
2. **Install** the libraries (three.js, MediaPipe and lil-gui go into `node_modules/`) and the tracking models (into `models/`):
   ```
   npm install
   ```
   On Windows you can skip this step, because `start.bat` runs it automatically every time it starts. Models already in
   `models/` aren't downloaded again.

### Running it
- **Windows:** double-click **`start.bat`**. It starts the server and opens the app in its own Chrome or Edge window. That window keeps running at full speed when a fullscreen game covers it (see *Fullscreen games* below). It uses its own browser profile, stored in `data/browser`, so the first time it asks again for camera and mic permission.
- **Any system:** run `npm start`, then open http://localhost:8417.

Keep the terminal window open while you use the app, and press Ctrl+C in it to stop. The first time you start the webcam and microphone, the browser asks for permission. Click **Allow**.

You must open the page through the server. Opening `index.html` directly won't work, because browsers only allow webcam access on `localhost` or `https`.

### Updating
Pull or download the new version, run `npm install` again, then restart. Your settings, skin, painted faces and background are kept.

### Troubleshooting
- **`EADDRINUSE` error when starting:** another copy is probably already running (or the MC Skin VTuber Studio app), so close it. Or use a different port: `PORT=9000 npm start` (macOS/Linux) or `set PORT=9000 && npm start` (Windows Command Prompt).
- **Webcam permission denied:** click the camera icon in the address bar, allow the camera and the microphone, then reload.
- **Webcam is black or won't start:** another app (OBS, Discord, Zoom, Teams) may be using it. Close that app, or in OBS use the overlay instead of capturing the webcam directly.
- **"Face tracking failed to load":** the models aren't in `models/`. Connect to the internet and run `npm install` again.
- **Fullscreen games (e.g. Minecraft) stop the tracking:** when a window is covered, Windows tells the browser it's hidden, and the browser slows down or pauses that page, including the webcam. Open the app with `start.bat`, whose window is launched with that turned off. If you open the app in a normal browser tab instead, put it on a second monitor, or play in windowed or borderless mode. If Windows or another app does switch the webcam off, the app reconnects to it by itself.
- **Low FPS:** turn on *Performance → Show FPS counter* and try *Fast preset*, and make sure hardware acceleration is on in your browser settings.

## Using it
- **Skin:** drag a skin PNG onto the page or use *Upload skin PNG*. 64×64, legacy 64×32 and HD skins all work, and slim
  arms are detected automatically.
- **Tracking:** press **Start webcam**, look straight at the camera, then press **Calibrate** (or **C**).
- **Recorded video export:** press **Upload video** next to *Start webcam* to pick a recorded video, choose **720p** or **1080p** and **MP4** or **WebM**, and export a matching-length tracked avatar video with original audio.
- **Faces:** *Expressions → Open face editor* paints the face for *Normal*, *Eyes closed*, *Talking* and *Loud*.
- **Face designer:** *Expressions → Open face designer* builds a Story Mode-style face from separate parts: eyes, pupils
  that follow where you look, a closed eye, eyebrows that rise and lower with yours, and a mouth that smiles, frowns and
  opens as you talk (built from settings, or painted shapes). Each part has its own pixel grid; drag it into place on the
  face and scroll to resize it. New setups start with it on (the default design is made for the default skin); turn off
  *Use designed eyes* or *Use designed mouth* to go back to the simple eyes (blink) or mouth (talking faces); mix them
  freely, e.g. designed eyes with the simple mouth. Settings saved by older versions keep it off.
- **One eye:** if you have one eye, set *Accessibility → Eye tracking* to *My left eye only* or *My right eye only* (your own
  side, whether or not *Mirror* is on). That eye then drives blinks and pupils for both of the avatar's eyes, and the other
  side of your face is ignored for them. Press **Calibrate** again after changing it.
- **Text size:** *Accessibility → Text size* zooms the settings panel.
- **Mouth:** *Mouth (mic + face)* picks whether the mic, your mouth, or both open it.
- **Nametag:** *Nametag → Show nametag* puts a Minecraft-style name above the head ("Player" until you type a *Name*).
  *Attach mode* makes it face the camera, turn with the head, or sit fixed on the head in 3D. *Text sharpness* only changes
  how crisp the text is; use *Size* to make it bigger.
- **Hair motion:** *Model → Hair motion* (on by default) lets the head's outer layer hang from the top of the head and trail a little
  behind when you turn or nod. *Hair motion amount* sets how far.
- **Background:** upload an image or a looping video, or use a colour or green screen.
- **Settings search:** type in the search box at the top of the panel to find a setting.
- **H** hides all UI. Drag to orbit, scroll to zoom, right-drag to pan.

## Getting the model into your stream or call
1. **OBS / Streamlabs Browser Source (recommended, transparent):** *Sources → + → Browser*, URL
   `http://localhost:8417/overlay`, width/height = your canvas (e.g. 1920 × 1080). Leave *Shutdown source when not
   visible* and *Refresh browser when scene becomes active* unchecked. The control page's *OBS* section then shows
   **1 connected**. Keep the control page running while you stream: it does the tracking.
2. **Output window, for anything that captures windows** (OBS Window Capture, Discord or Zoom screen share): in the
   *OBS* section, click **Open output window**. It shows only the model, on green, and follows the main window live.
   In OBS, add a **Chroma Key** filter to remove the green.
3. **Discord / Zoom / Teams as your camera, through OBS Virtual Camera:** set up option 1 in an OBS scene, click
   **Start Virtual Camera** in OBS, then pick **OBS Virtual Camera** as your camera in Discord (*Settings → Voice & Video*)
   or Zoom. The call shows the whole OBS scene, so add a background behind the model in OBS.

Settings, skin, painted faces and background are stored by the server in `data/`, which is how the OBS overlay (with its
own browser storage) gets them. Use *Save / load files* to export everything to a file, or to move your setup to or from
the MC Skin VTuber Studio app.

## Development
`npm run check` runs the tests (poses, overlay relay, face tracking sides, follow camera).

## Files
- `server.js`: local server. It serves the page, stores shared state in `data/` and relays tracking to the OBS overlay
- `src/`: the page (tracking, model, face designer, UI), shared with the MC Skin VTuber Studio app
- `scripts/get-models.js`: downloads the tracking models into `models/` (run by `npm install`)
- `scripts/check-*.mjs`: the tests
- `start.bat`: Windows launcher (installs, starts the server, opens the full-speed browser window)
- `src/fonts/Monocraft.ttf`: the nametag's Minecraft-style font, [Monocraft](https://github.com/IdreesInc/Monocraft) by Idrees
  Hassan, under the SIL Open Font License 1.1 (`src/fonts/Monocraft-LICENSE.txt`)

## Credits
- **Original project & engine:** Created by **[niam-n](https://github.com/niam-n)** — upstream repository at [niam-n/minecraft-vtuber](https://github.com/niam-n/minecraft-vtuber).
- **Recorded video export:** Added by **[JackStarkmk50](https://github.com/JackStarkmk50)** — recorded video upload, frame-by-frame tracking, and GPU WebCodecs 720p/1080p MP4/WebM export (powered by [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) and [webm-muxer](https://github.com/Vanilagy/webm-muxer)).
