# LBI Vehicle Simulation

Top-view vehicle movement simulation for route survey presentations. Version 1 covers:

- Vehicle library: upload the dimensions drawing and turning radius diagram, confirm the values read from them, see the vehicle drawn to scale, and run a turning-circle test.
- Scenes: a critical location on a satellite or normal map, with a path that can include reverse legs.
- Obstacles and hazards: poles, walls, outlines and overhead cables checked against the swept path, each with photos and notes; a removal list; hazard photo pins.
- Playback: play, pause, rewind, speed and seek, with the swept path and clearance margin.
- Video export: MP4 at 30 or 60 frames per second.

Background and decisions are in [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) and [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md). Server setup is in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Run it on your computer

Needs Node.js 22 and MySQL 8.

1. Install packages:
   ```
   npm install
   ```
2. Copy `.env.example` to `.env` if it does not exist yet, then set `DATABASE_URL` to your MySQL user and password. The database `lbi_vehicle_sim` is created for you. `.env.example` lists every setting.
3. Create the tables:
   ```
   npm run db:migrate
   ```
4. Start the app:
   ```
   npm run dev
   ```
5. Open http://localhost:3000 and sign in with the `APP_PASSWORD` from `.env`.

## First use

1. **Vehicles → New vehicle.** Choose the dimensions PDF and the turning radius PDF. Values read from the drawings are outlined in green. Compare each with the drawing, correct any that are wrong, and save.
2. **Projects → New project → New scene.** Pick the vehicle.
3. In the scene, search for the location and zoom in to the turn.
4. Press **Add path points** and click along the route. The path is the track of the front bolster. Drag points to adjust.
5. For a multi-point manoeuvre, mark the stop point with **Change dir.** The legs alternate between forward and reverse.
6. Press play, or drag the slider. **Checks** in the side panel lists any stretch the vehicle cannot steer through.
7. Frame the map as you want it, then **Export video**.

Keyboard: Space plays or pauses, Ctrl+S saves, Esc leaves point-adding mode.

## Settings (`.env`)

| Setting | Purpose |
|---|---|
| `DATABASE_URL` | MySQL connection |
| `APP_PASSWORD` | The shared sign-in password |
| `AUTH_SECRET` | Random string (32+ characters) that signs the session cookie |
| `S3_BUCKET`, `S3_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | File storage. With `S3_BUCKET` empty, files are kept in `./storage` |
| `GOOGLE_MAPS_API_KEY` | Optional. Adds a "Satellite (Google)" map. Needs the Map Tiles API enabled |
| `ANTHROPIC_API_KEY` | Optional. When set, Claude reads the uploaded vehicle drawings instead of the built-in text reader. About 5 to 10 US cents per drawing (estimate); the drawing image is sent to Anthropic |

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` then `npm start` | Production build and server |
| `npm test` | Automated tests for the movement engine and drawing interpretation |
| `npm run typecheck`, `npm run lint` | Code checks |
| `npm run db:migrate` | Apply database migrations |

## Things to know

- **Video export needs HTTPS or localhost.** Browsers only allow video encoding on secure pages, and only Chrome and Edge support it. On the server the app must be served over https.
- **Drawing import reads text by OCR.** CAD exports draw labels as line strokes, not text, so the app recognises them from the picture. It was tuned on the two sample drawings (red dimension text) and will miss or misread labels on other styles; the form is always there to correct them. The text reader is downloaded from a public CDN the first time it is used.
- **The 55° steering limit and the bolster positions are defaults**, not values from a datasheet. Set them per vehicle when the real figures are known.
- **The prime mover is simplified.** It is drawn as one body hinged at the trailer front and aimed along the path. The trailer and load, which decide the swept path, follow the full steering model.
- **The Google key is sent to the browser**, as Google's tile service requires. Restrict it to your site's address in the Google Cloud console.

## Code layout

| Path | Contents |
|---|---|
| `src/lib/sim/` | Movement engine (`engine.ts`), path smoothing (`path.ts`), drawing (`render.ts`), data shapes (`types.ts`), tests |
| `src/lib/pdf/` | Drawing rendering and OCR (`read-drawing.ts`), matching values to fields (`interpret.ts`) |
| `src/lib/video-export.ts` | Frame-by-frame MP4 encoding |
| `src/components/` | Scene editor, vehicle editor, playback bar |
| `src/app/api/` | API routes |
| `src/proxy.ts` | Sign-in check for every page and API route |
| `prisma/` | Database schema and migrations |
