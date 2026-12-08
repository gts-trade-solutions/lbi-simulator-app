# LBI Vehicle Movement Simulation — Implementation Plan

Status: approved 2026-11-30. Version 1 is built; see section 9 for what has and has not been verified.
Last updated: 2026-11-30
Companion document: `REQUIREMENTS.md` (what was asked for and decided).

---

## 1. What version 1 delivers

A user can:

1. Log in with the shared password.
2. Create a vehicle by uploading the dimensions PDF and the turning radius PDF, confirming the values the app read from them, and seeing the vehicle drawn to scale.
3. Create a project and add a scene at a critical location on the map (normal or satellite view).
4. Draw the vehicle's path through the scene, including reverse legs for multi-point manoeuvres.
5. Play the animation with play, pause, rewind, speed control and manual seek, with the swept path shown.
6. Export the animation as an MP4 video at 30 or 60 frames per second.

Obstacles, hazards, topography overlays and road profiling follow in versions 1.1 and 1.2 (section 7).

## 2. Technology choices

| Area | Choice | Reason |
|---|---|---|
| Framework | Next.js (App Router) with TypeScript | Fixed requirement; one codebase for pages and API. |
| Database access | MySQL through Prisma | Typed queries and versioned schema migrations. |
| File storage | S3 with direct browser uploads through signed URLs; local-disk fallback when S3 is not configured | Large PDFs and photos do not pass through the server; development works before the bucket exists. |
| Map engine | MapLibre GL JS | Open source, draws to a canvas that can be captured for video, accepts tiles from any provider. |
| Base maps | OpenStreetMap (normal), Esri World Imagery (satellite, no key), Google satellite tiles (with key), Mappls (optional, later) | Selected per scene. Provider sits behind an adapter. |
| Simulation drawing | A separate canvas layer over the map | Same drawing code is used for live playback and video export. |
| PDF reading | pdf.js in the browser | Extracts text labels and renders pages to images. |
| Video export | Frame-by-frame rendering encoded to H.264 MP4 with the browser's built-in video encoder | Every frame is rendered, so the frame rate is exact regardless of computer speed. Works in Chrome and Edge. |
| Login | One shared password in the environment file, signed session cookie | Simplest option; replaceable when the app joins the route survey app. |
| Hosting | Ubuntu, nginx, pm2 | Fixed requirement. |

One point to verify during the Google setup: Google's terms for showing its imagery inside an exported video. If they do not allow it, exports use the Esri imagery or the topography drawing while live viewing can still use Google.

## 3. How the vehicle is modelled

### 3.1 Vehicle definition

A vehicle is a saved set of numbers, all in metres, all editable:

- Prime mover: length, width, front and rear axle positions, hitch position.
- Drawbar length.
- Trailer: front module length and width, spacer length, rear module length and width, number of axle lines per module.
- Bolster positions (default: centre of each module).
- Load: length, width, height, front and rear overhang.
- Overall height.
- Steering: mode (both modules steered, or passive rear), maximum steering angle (default 55°).
- Turning radii as entered from the turning diagram, with a note of what each refers to.

### 3.2 Reading the PDFs

1. pdf.js extracts every text label with its position (for the samples: `41.25M`, `12M`, `12M (SPACER)`, `13.9M`, `4.2M`, `7M`, `52.6M`, `4.05M`, `5.25M`, `R24M`, `R18.8M`).
2. Rules match labels to fields: `R…M` values are radii, the largest length is the overall length, a label containing "SPACER" is the spacer, and so on.
3. The form is shown beside the drawing with the matched values filled in. Unmatched fields are left blank and highlighted.
4. The user confirms or corrects, and saves. The original PDFs stay attached to the vehicle.

### 3.3 Movement

- The front bolster point follows the drawn path.
- The rear axle group steers to follow the same track, limited by the maximum steering angle. When the limit is hit, the rear trails and the app marks that stretch of the path.
- The prime mover leads through the drawbar when moving forward and pushes when reversing.
- The whole movement is calculated in advance in 5 cm steps and stored as a list of positions. Playback, rewind and seek read from that list, so seeking is instant.
- The swept path is the union of every outline in that list.

### 3.4 Turning-circle test

Each vehicle page has a test view that drives the vehicle around a constant-radius circle and reports the inner and outer swept radii next to the values entered from the turning diagram. This shows at a glance whether the model and the diagram agree, and lets the user adjust the steering angle or bolster positions.

## 4. Scene editor

- Search or pan to a location; choose normal or satellite view; set map rotation.
- Draw the path by clicking points; curves are smoothed and points can be dragged. Each leg is marked forward or reverse, and a stop point between legs creates a multi-point manoeuvre.
- Choose the vehicle and the safety margins for this scene.
- Playback bar: play, pause, step, rewind, speed (0.25× to 8×), seek slider with distance and time read-out.
- Display switches: vehicle outline, axle modules, swept path, clearance margin, path line.

## 5. Data stored

| Table | Holds |
|---|---|
| vehicles | Name, all dimensions and steering settings, links to the source PDFs |
| projects | Name, client, notes |
| scenes | Project, name, map centre, zoom, rotation, base map, vehicle, safety margins |
| paths | Scene, ordered legs with their points and direction |
| obstacles (v1.1) | Scene, ground or overhead, footprint, height or clearance, status, photo |
| hazards (v1.1) | Scene, position, category, note, photo |
| overlays (v1.2) | Scene, PDF page image, the two matching point pairs, opacity |
| road_edges (v1.2) | Scene, traced edge lines |
| files | Storage key, original name, type, size |

## 6. Version 1 build steps

| Step | Work | Result you can check |
|---|---|---|
| 1 | Project setup, database schema, file storage, login, project list | Log in, create a project, upload a file |
| 2 | Map page with normal and satellite views, location search, scale bar | Pan and zoom the map at true scale |
| 3 | Vehicle library: PDF upload, label extraction, confirmation form, scaled 2D drawing | The sample vehicle drawn from the sample PDFs |
| 4 | Movement engine with automated tests, turning-circle test view | Simulated radii shown against the diagram values |
| 5 | Scene editor: path drawing with forward and reverse legs | A saved path at a real junction |
| 6 | Playback with swept path | Play, pause, rewind and seek the animation |
| 7 | MP4 export at 30 and 60 fps, screenshot of current frame | A video file ready for a presentation |
| 8 | Deployment guide and configuration for nginx and pm2 | App running on the VPS |

## 7. Later versions

**Version 1.1 — obstacles and hazards**
- Draw obstacle footprints with dimensions and a photo; photo shown on hover or click.
- Overhead obstacles with clearance height, checked against vehicle height plus margin.
- Collision check against the swept path, with touched obstacles highlighted.
- Mark obstacles "to be removed"; removal list for the scene.
- Hazard photo pins with category and note.

**Version 1.2 — topography and road profiling**
- Topography PDF overlay placed by two matching points, with opacity control.
- Road edge tracing and width measurement.
- Curve radius along the path, with turns tighter than the vehicle's limit flagged.
- Elevation and gradient profile. Public elevation data has a grid of roughly 30 to 90 m, so gradients over a short scene are indicative only.

**Version 1.3 — reporting and route overview**
- PDF report per project with a screenshot and findings for each scene.
- Whole-route overview with automatic snap to roads and scenes pinned along it.
- Mappls base map, if a key is provided.

**Later** — connection to the existing route survey app and its login.

## 8. Needed from the user before or during the build

| Item | Needed by step |
|---|---|
| Local MySQL user and password | 1 |
| S3 bucket name, region and access keys (local disk is used until then) | 1, optional until deployment |
| Google Maps Platform API key (Esri imagery is used until then) | 2, optional |
| VPS access details and domain name | 8 |

## 9. Version 1 build status (2026-11-30)

| Step | Status | How it was checked |
|---|---|---|
| 1. Setup, schema, storage, login | Built. Login and API protection verified. Database not yet connected on this computer (MySQL password needed), so saving and loading real records is untested. | Requests against the running app |
| 2. Map with normal and satellite views, search | Built and verified | Browser test |
| 3. Vehicle library with drawing import | Built and verified on the two sample PDFs: every labelled value was read correctly | Browser test with the sample files |
| 4. Movement engine and turning-circle test | Built and verified | 6 automated tests, browser test |
| 5. Scene editor with forward and reverse legs | Built and verified (add, drag, delete, direction change, save) | Browser test with stand-in data |
| 6. Playback with swept path | Built and verified | Browser test |
| 7. MP4 export | Built and verified at 30 fps: a 23.7 s, 1080 × 764 video rendered in about 32 s | Headless Edge on localhost |
| 8. Deployment guide, pm2 config | Written, not yet run on a server | — |

Not yet tested: 60 fps export, file storage on S3, the Google satellite option (no key yet), and drawings in styles other than the two samples.

## 10. Changes from the plan

| Planned | Built | Reason |
|---|---|---|
| Read text labels from the PDF with pdf.js | pdf.js renders the page and `tesseract.js` reads the labels by OCR | The sample PDFs contain no text; CAD exported the labels as line strokes. |
| Direct browser uploads to S3 with signed URLs | Uploads pass through the app server (25 MB limit) | Simpler, keeps the bucket fully private; drawings are small. Revisit if large files are added. |
| `mediabunny` for MP4 packaging | `mp4-muxer` | Its interface is stable and well documented. It is the predecessor of `mediabunny`; switching later is a small change. |
| `zustand`, `@turf/turf`, `polygon-clipping`, `terra-draw`, `recharts`, `pdf-lib` | Not installed yet | Not needed for version 1. The swept path is drawn by overlaying outlines, which needs no polygon merging. They come in with versions 1.1 to 1.3. |
| Explicit forward/reverse flag per leg | Legs alternate at each "direction change" point; only the starting direction is chosen | A flag per leg could contradict the drawn geometry. |

Additional findings:

- **Video export needs HTTPS or localhost**, because browsers only expose video encoding on secure pages. The server must therefore have a certificate (covered in `DEPLOYMENT.md`).
- **The prime mover is simplified**: one body hinged at the trailer front, aimed along the path. The trailer and load use the full steering model.
- **Steering warnings ignore bursts shorter than 2 m**, which occur when the rear corrects a small heading offset straight after a direction change.
- **Open item:** Google's terms for using its imagery in exported video have not been checked. Until they are, export with the default satellite or normal map.

## 11. Update 2026-12-01: second vehicle type and wider drawing support

Trigger: a second pair of sample drawings (JPEG images of a prime mover with a low-bed semi-trailer, blue dimension text) did not import. The reader only looked for red stroke text, and the model only covered the modular trailer.

| Change | Detail |
|---|---|
| Vehicle types | A vehicle is now either a **modular trailer with drawbar** (two steerable axle modules) or a **semi-trailer on a kingpin** (rear axles do not steer by default, so the trailer cuts the corner). Vehicles saved earlier are read as modular. |
| Semi-trailer fields | Trailer length and width, kingpin position, rear axle group centre, rear axle lines, and where the kingpin sits on the prime mover. |
| Fit to turning diagram | For a semi-trailer the inner and outer radius fix the distance from kingpin to rear axles. The app calculates it on import, and on request from a button. |
| Drawing reader | Reads red, blue/teal and plain printed text, from PDFs and images, in upright and rotated passes at several sizes. |
| Misread repair | Lost decimal points are corrected when heights add up (deck + load = overall), numbers split after the decimal point are rejoined, and truncated copies of a label are dropped. |
| Type detection | A drawing that labels axle modules and a spacer is treated as modular; one that labels only overall and load sizes is treated as a semi-trailer. The type can always be changed in the form. |

Checked: 15 automated tests pass. Both sample sets were imported in the running app; every labelled value landed in the right field. For the semi-trailer sample the turning test gives 5.0 m inner and 15.6 m outer against the diagram's 4.5 m and 15 m.

Limits: for a semi-trailer the drawings label only overall and load sizes, so trailer length, kingpin position and prime mover length are estimates until real figures are entered. Import takes about 6 to 9 seconds per drawing.

## 12. Update 2026-12-01: drawings read by Claude (optional)

Reason: the built-in reader recognises text and then guesses which number belongs to which field from its position on the page. That guessing is tied to the drawing styles seen so far.

| Item | Detail |
|---|---|
| Switch | Set `ANTHROPIC_API_KEY` in `.env`. Without it nothing changes and the built-in reader is used. |
| What happens | The browser renders the drawing to one image (up to 2400 pixels on the long side) and sends it to the app server, which asks Claude (`claude-opus-5-5`) for the fields in a fixed structure. |
| Dimensions drawing | Vehicle type, overall length and height, load size, prime mover size, trailer and module lengths, drawbar length, axle line counts. |
| Turning diagram | Outer and inner radius, and a maximum steering angle if one is labelled. |
| Estimates | Prime mover size, trailer width and drawbar length may be measured from the drawing's proportions when unlabelled. These are shown in amber and marked "estimated". An estimated trailer length is ignored; the trailer is sized from the labelled overall length. |
| Notes | Anything Claude could not read or place is shown as a note under the drawing. |
| Fall back | If the key is rejected, the account is out of credit or Anthropic cannot be reached, the built-in reader runs and the reason is shown. |
| Checks | Values outside a believable range are dropped. The user still confirms every value in the form. |
| Privacy | The drawing image leaves the server and goes to Anthropic. Confirm this is acceptable for client drawings. |
| Cost | About 5 to 10 US cents per drawing. This is an estimate, not a measured figure. |

Code: `src/lib/pdf/ai-read.ts` (request and prompt), `src/lib/pdf/ai-schema.ts` (fields and checks), `src/app/api/read-drawing/route.ts`.

Checked: 21 automated tests pass. In the browser, with Claude's answer simulated, the form fills correctly for the semi-trailer sample; with a simulated failure, the built-in reader takes over and reads both PDF samples as before. With a real key, both sample sets were read through the running app: every labelled value landed in the right field, the vehicle type was correct for both, and each dimensions drawing took about 20 seconds (turning diagrams about 5). Claude also reported that both sample drawings are not drawn to scale lengthwise, so it left unlabelled lengths blank; unlabelled widths were estimated and marked.

**Wheel sets per axle line (added 2026-12-01).** Each axle group now has a "wheel sets per axle line" value (1 to 8, default 2; a pair of twin tyres is one set), so a low-bed with four wheel sets side by side is drawn correctly. It is editable in the vehicle form and Claude reads it from a plan view when the drawing has one. It changes the drawing of the vehicle only; the swept path is still calculated from the body and load outlines.

## 13. Update 2026-12-02: version 1.1 — obstacles and hazards, and the satellite zoom fix

Version 1.1 was built before the first deployment, at the user's request. The database was also confirmed working on the development computer: real projects, scenes and vehicles save and load.

### 13.1 Obstacles

Obstacles are added in the scene editor, on the "Obstacles" tab. They are saved inside the scene, so no database change was needed. Scenes saved before this version open as before, with no obstacles.

| Item | Detail |
|---|---|
| Shapes | **Pole or tree** (a circle with a diameter), **Box** (length, width and angle typed in), **Outline** (click each corner of the footprint), **Cable or line** (click along it; not closed). |
| Editing | Click an obstacle on the map or in the list to select it. Drag the white handles to move it or its corners. The Delete key removes the selected one. |
| Details | Name, type, note and up to 12 photos each. Photos are reduced to 1920 pixels before upload. |
| Photo on hover | Pointing at an obstacle or pin on the map shows a card with its size, check result, note and first photo. Clicking opens it in the list with all photos. |
| Collision check | The load, trailer body and prime mover are checked against every obstacle every 0.1 m of travel. Result per obstacle: touched, inside the side clearance margin (with the gap in metres), or clear. |
| Overhead obstacles | Tick "Overhead" and enter the clearance height. If the vehicle passes under it, the clearance is compared with the vehicle's overall height plus the overhead margin (a new field under Movement, default 0.3 m). With no height entered it is flagged as needing one. |
| To be removed | Ticking this takes the obstacle out of the conflicts and puts it on the scene's removal list, which downloads as a CSV file (name, type, size, latitude, longitude, check result, note). |
| Checks panel | Each conflict is listed; clicking it selects the obstacle and moves the playback to the first contact. |
| Video | Obstacles, labels and hazard pins appear in the exported video. They can be switched off under "Show". |

### 13.2 Hazard pins

A numbered warning pin with a category, a note and photos, for things to report that have no footprint to check (narrow road, poor surface, weak culvert and so on). Pins can be dragged.

### 13.2a Pits and trenches (added 2026-12-03)

Requested by the user: pits that have to be filled for the vehicle to pass.

| Item | Detail |
|---|---|
| Adding | "Pit or trench" tool: click each corner, then enter the depth. Any obstacle shape can also be turned into a pit with the "Pit or trench" tick box (a round pothole, a rectangular drain). |
| Check | A pit is checked against the wheels only: the axle groups and the prime mover. A load that overhangs a pit is not a conflict. Result: the wheels pass over it, wheels inside the side margin (with the gap), or clear. |
| Filling | "To be filled before the move" takes the pit out of the conflicts and puts it on the list, which is now the "Removal and filling list". Each row says Fill or Remove. |
| Fill volume | Plan area times depth, shown in the form, the list and the CSV file. It is a rough figure: it assumes vertical sides and a flat bottom. |
| On the map | A dark patch with the status colour on its edge, labelled with its depth. |

Limit: the wheel check uses the full width of each axle group and of the prime mover, not single tyre tracks, so a narrow pit that would pass between the wheels is still reported.

### 13.3 Limits

- Every part of the vehicle is treated as being as tall as its overall height when passing under an overhead obstacle.
- A ground obstacle has no height: a low kerb counts as touched even if the load would pass over it. Mark such items as notes or hazard pins for now.
- Corners can be moved but not added to an existing outline; delete and redraw it.
- Deleting an obstacle does not delete its photo files from storage.

### 13.4 Satellite view: "Map data not yet available"

Cause: the Esri imagery has a different deepest zoom level in each area (level 19 at one of the user's scenes, only level 18 at another). Past that level Esri sends a grey placeholder picture instead of an error, and the map showed it.

Fix: satellite tiles now go through a loader (`src/lib/esri-tiles.ts`) that recognises the placeholder and builds the tile from the deepest level that has imagery, enlarged. The picture becomes soft when zoomed in past the available detail, but never blank. The loader recognises the placeholder by its exact size and content; if Esri ever changes that picture, the message would come back and the two constants at the top of the file need updating.

Sharper imagery is a separate matter: it needs a different source. The Google satellite option (needs `GOOGLE_MAPS_API_KEY`) is usually sharper in India, and version 1.2 adds an overlay for the user's own topography drawing.

### 13.5 Code and checks

Code: `src/lib/sim/obstacle-types.ts` (data), `src/lib/sim/obstacles.ts` (check), `src/lib/sim/render-obstacles.ts` (drawing), `src/components/ObstaclePanel.tsx`, `src/components/useDragMarkers.ts`, `src/lib/photo.ts`, `src/lib/esri-tiles.ts`.

Checked (2026-12-02): 31 automated tests pass (10 new, for distances, the collision check, overhead clearance and old scenes). The production build succeeds. In the browser, against the real database, in a throw-away copy of a saved scene: a pole on the path was reported as touched and one beside it as clear with a 1.28 m gap; an outline was drawn and finished with Enter; a cable finished with a double-click was flagged for its height, then reported "too low by 0.6 m" at 5 m clearance under the 5.6 m vehicle; a photo uploaded; hover cards appeared for a wall, a pole and a pin; the conflict link moved the playback to the contact; everything was still there after saving and reloading. Zoomed in to a 2 m scale bar, the satellite view showed enlarged imagery and no placeholder.

Not yet tested: obstacles in an exported video file (they use the same drawing code as the screen), the CSV download, and photo upload from a phone.

Checked for pits (2026-12-03): 32 automated tests pass. In the browser, a pit drawn across the path was reported as "the wheels pass over it"; with 0.6 m depth the form showed about 8.4 m³ of fill; after ticking "To be filled" it moved to the list and left the conflicts.

## 14. Update 2026-12-03: Settings page

Requested by the user: a place to set the defaults (speed, side clearance margin, colours of the swept path and other markers).

A "Settings" link in the top bar opens one page of app-wide settings, shared by everyone who signs in.

| Group | Settings | Applies to |
|---|---|---|
| New scenes start with | Speed, side clearance margin, overhead margin, map view, and which layers are shown | Scenes created afterwards. Existing scenes keep their own values, and each scene can still be changed in the editor. |
| Video export starts with | Frame rate and video speed | The starting choices in the export window. |
| Colours | Swept path, margin band, forward and reverse path, steering limit, the five obstacle result colours, hazard pin; strength (opacity) of the swept path and margin band | Every scene, old and new, on screen and in exported video. |

"Reset to original" puts the page back to the built-in values; nothing is stored until Save is pressed.

Not adjustable yet: the colours of the vehicle itself (load, trailer, prime mover) and of the numbered path points.

Storage: a new table, `AppSetting`, holding one row. **Deployment and updates must run `npm run db:migrate`** to create it (migration `20261203000000_settings`).

Code: `src/lib/settings.ts`, `src/app/api/settings/route.ts`, `src/app/settings/page.tsx`.

Checked in the browser against the real database, with the original settings put back afterwards: values changed on the page were stored; a scene created afterwards started with the new speed, margin and layer choice; an existing scene kept its own speed but was drawn with the new swept-path colour; the export window opened at the new frame rate; an invalid colour was refused; the settings address needs a login.

Also on this date: labels of ground obstacles are now drawn above the swept path so they stay readable.


**Clearance margin drawing (changed 2026-12-03).** The margin used to be filled across the whole swept path, underneath it, so its colour tinted the swept colour. It is now drawn outside the swept path only, and the two colours are independent. Settings also has "Clearance margin drawn as": a band as wide as the margin, or a line along its outer edge with a thickness in pixels (1 to 12). The line sits at the true margin distance from the swept path. Checked by screenshot on a saved scene in both styles.

**Margins in centimetres (changed 2026-12-03).** The side clearance margin and the overhead margin are typed and shown in centimetres, on the Settings page and in the scene editor. They are still stored in metres, so saved scenes are unaffected.

**Autosave (added 2026-12-03).** The scene editor saves by itself a set time after the last change. Settings has "Saving scenes": whether autosave is on when a scene is opened (default on) and the delay in seconds (default 3, 1 to 120). The editor top bar has an Autosave tick box for the scene that is open. Autosave waits while an outline is still being drawn, does not retry in a loop after a failed save (it shows "Autosave failed" until the next change), and does not save a scene with an empty name. The Save button and Ctrl+S still work. Checked in the browser: a change was stored 3 seconds later, a margin typed as 80 cm was stored as 0.8 m, and with autosave off a change stayed unsaved.

**Reordering obstacles and pins (added 2026-12-03).** Each row in the obstacle list and the hazard pin list has up and down arrows that move it one place. The order is used for the lists, the removal and filling list and its CSV, the pin numbers on the map, and which obstacle is drawn on top where two overlap. Checked in the browser: the new order was stored.

**Obstacle names (changed 2026-12-03).** An obstacle no longer gets a fixed name when it is created. Unless the user types one, it is shown as its kind and its number within that kind, in list order: "Pit 1", "Pole 1", "Tree 2". The numbers follow when the list is reordered, an obstacle is deleted or its type is changed. Names the app gave in the earlier version ("Pole 2", "Obstacle 3") are treated as not typed, so existing scenes are renumbered the same way. A typed name is kept as it is.

## 15. Update 2026-12-03: view-only links for clients

Requested by the user: show a client the same view as the scene editor, viewable but not editable. Agreed in discussion before building: a share link per scene, with choices made when the link is created.

| Item | Detail |
|---|---|
| Creating | "Share" button in the scene editor's top bar. One link per scene, with a long random code: `/view/<code>`. No sign-in is needed to open it. |
| What the viewer gets | The map, vehicle, swept path, obstacles with photos and check results, playback, map view switch and the "Show" layer switches (which change their own screen only). |
| What is removed | Path points, drawing tools, drag handles, reorder arrows, name and vehicle boxes, Save, autosave, Share, place search and Settings. Details are shown as text. |
| Choices per link | Show or hide hazard pins, notes, and the removal and filling list; allow video export (off by default); expiry (never, or 1, 7, 30 or 90 days); optional PIN of 4 to 8 digits. |
| Always current | The link shows the scene as it is now. |
| Replace link | Creates a new address; the old one stops working at once. |
| Stop sharing | The link stops working at once. |
| PIN | Stored only as a salted hash. A correct PIN is remembered in that browser for 12 hours. Five wrong tries lock the link for 10 minutes. Changing or removing the PIN ends earlier unlocks. |

How the "cannot edit" is enforced: the link's routes (`/api/share/...`) only read. Every route that writes still needs the app login, so a viewer has nothing to write with, whatever they do in their browser. Hidden notes and hidden pins are left out on the server and never reach the viewer's browser. Photos are served through the link only if they belong to that scene.

Limits:
- A viewer who is allowed video export uses the same imagery as the app; Google's terms for its imagery in video are still unchecked.
- With the removal list hidden, an obstacle still shows "to be removed" in its own row.
- The wrong-PIN counter is kept in memory, so it resets if the app restarts, and assumes one app process (pm2 fork mode, as in the deployment guide).
- Links are per scene. A link for a whole project is not built yet.
- A client can only open a link once the app is on its public address.

Storage: a new table, `ShareLink` (migration `20261203010000_share_links`). Run `npm run db:migrate` when deploying.

Code: `src/lib/share.ts`, `src/lib/share-server.ts`, `src/app/api/scenes/[id]/share`, `src/app/api/share/[token]` (scene, `unlock`, `files`), `src/app/view/[token]/page.tsx`, `src/components/ShareDialog.tsx`; the scene editor runs in a `shared` mode.

Checked against the real database in a throw-away project, as a visitor with no login: the scene loaded through the link; saving the scene, changing the link and reading the settings were all refused (401), and the link's own address refused PUT and DELETE (405); with notes and pins switched off the private text was absent from the response; with a PIN the visitor got "PIN required", a wrong PIN was refused, and the right PIN opened the page in the browser; the page had no editable fields, path points, handles or arrows; a replaced link and a stopped link both returned 404. 33 automated tests pass.

Not yet tested: the Share window itself by hand (its server calls are tested), an expired link, photos through a link, video export by a viewer, and the lock after five wrong PINs.


**Map views per link (added 2026-12-03).** The Share window has "Map views the viewer can use": satellite and normal map with a switch, satellite only, or normal map only. With one view chosen the viewer gets no switch and the page opens in that view, whatever the scene was last saved with. Checked in the browser for all three choices.

## 16. Update 2026-12-03: S3 file storage connected

The S3 settings were added to `.env` on the development computer and tested: write, read and delete in the bucket worked, the 7 files already stored on local disk were copied into the bucket under the same keys, every file was then read back through the running app with the right size, and a new upload through the app landed in the bucket and not on local disk. The local `storage` folder is no longer used while `S3_BUCKET` is set; its files were left in place as a backup. The production server needs the same four settings.

**Wording (changed 2026-12-03).** At the user's request, what the app called a "scene" is now called a "location" everywhere on screen (lists, buttons, dialogs, settings, the share window and the view-only page). The sidebar section of the editor that holds the place search and the map switch, previously "Location", is now "Map". Only the wording changed: addresses still use `/scenes/...`, and the database, the code and these documents still say "scene".

**Load weight (added 2026-12-03).** The vehicle form has a "Load weight" box in the Load section, in tonnes, optional. It is stored with the vehicle and shown on the vehicle list. It is a record only: it does not change the movement or the checks. Vehicles saved earlier open with it empty.

**Wheel sets per axle line (changed 2026-12-03).** The limit is 16 instead of 8, in the vehicle form, the stored data and the drawing reader. With more than a few sets the wheel marks are drawn thinner so they stay separate.

**Maximum dimensions and full-page view (added 2026-12-03).** The vehicle form's top view now shows the maximum length, width and height of the whole combination including the load: length and width as dimension lines on the drawing, all three as figures under it. A "Full page" button opens the same drawing over the whole page with the three figures (and the load weight, if entered) in the header; Esc or Close returns to the form. Checked in the browser on the three saved vehicles.

**Every dimension on the full-page view (changed 2026-12-03).** The user meant "as many dimensions as possible", not only the overall size. The full-page vehicle view now dimensions each part on the drawing: prime mover, drawbar, front module, spacer and rear module (or prime mover and trailer for a semi-trailer), the load length, the maximum length, the distance between steering centres (or kingpin to rear axles), and the widths of the prime mover, the trailer or modules and the load. The small preview in the form keeps the maximum length and width only, for lack of room. Checked by screenshot on a modular trailer and a semi-trailer.

**Small vehicle preview (changed 2026-12-03).** The small top view in the vehicle form now shows five dimensions on the drawing: load length, load width, maximum length, prime mover width and the distance between steering centres (or kingpin to rear axles). A line under it says these are the main dimensions only and links to the full-page view for every part.

**Plainer rear wheel options (changed 2026-12-03).** In the vehicle form the steering drop-down ("Steered" / "Passive") is replaced by the question "Do the rear wheels steer?" with two described choices, each with a small sketch and a typical vehicle. The card is now "Rear wheels and steering". Field names were reworded: "axle lines" are "rows of wheels", "wheel sets per axle line" is "wheel sets in each row", "steering centre" is "turning point", "rear axle group centre" is "middle of the rear wheels", and each has a one-line explanation. Only wording and layout changed; stored data and the movement are the same.

## 17. Update 2026-12-03: dimensions on the map

Requested by the user: a way to add the dimensions of the road, or of anything on it, to the map. Agreed in discussion before building.

| Item | Detail |
|---|---|
| Where | A third tab in the location editor, "Dimensions". |
| Straight line | Click the two ends; the dimension ends by itself and the tool stays on for the next one. |
| Along a curve | Click along the line; double-click or Enter to finish. The value is the length along it. |
| Value | Worked out from the map, shown with "≈" and a dashed line. Typing a figure in "Measured on site" replaces it: the label then shows that figure with a solid line, and the list still shows what the map gives. |
| Name | "What it measures": free text with suggestions (Road width, Carriageway width, Shoulder width, Gate opening, Bridge width, Gap, Length). |
| Editing | Click a dimension on the map or in the list; drag its end handles; reorder with the arrows; Delete key or button. |
| Shown | On the map, in exported video and on the client's view-only page. There is a "Dimensions" switch under Show, a default for it in Settings, a colour for the line in Settings, and a "Dimensions" tick box on each share link (on by default). When it is off the dimensions are not sent to the viewer at all. |
| Units | Metres, two decimals. |

Limits: a distance taken from the map is only as good as the imagery and the clicks, roughly half a metre to a metre. Dimensions are annotation only: they are not compared with the swept path (road edge tracing is planned for version 1.2). Areas are not measured.

Stored inside the location's data, so no database change. Code: `src/lib/sim/dimensions.ts`, `src/components/DimensionPanel.tsx`, `drawDimensions` in `src/lib/sim/render-obstacles.ts`.

Checked in the browser on a throw-away location: two straight dimensions and one along a curve were drawn; a single click followed by Esc left nothing behind; a site figure of 7.2 m replaced the map figure on the label; all three were stored by autosave; a viewer's link received them, and received none with the tick box off. 33 automated tests pass.

Not yet tested: dimensions in an exported video file, dragging the end handles, and the Dimensions tab on the view-only page.

## 18. Update 2026-12-03: leaving a drawing tool, click filter and undo

Problem reported by the user: with a drawing tool on, trying to move the map often added a point, and it was not obvious how to leave the tool. Agreed in discussion before building. The same three changes apply to path points, obstacles and dimensions.

| Change | Detail |
|---|---|
| Bar on the map | While any tool is on, a bar at the top of the map names it ("Adding path points", "Drawing an outline", "Measuring straight lines" and so on) with **Undo** and **Done** buttons. Done, Esc and a right-click on the map all leave the tool; a shape in progress is finished first. |
| Click filter | With a tool on, a click only adds something if the button was released within about a third of a second and within 4 pixels of where it went down. A held press or a drag moves the map and adds nothing. |
| Undo and redo | Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z), and two buttons in the top bar. Up to 100 steps of everything in the location's data: points, obstacles, pins, dimensions, margins, speed, shown layers. A drag counts as one step. The history starts empty each time a location is opened. Inside a text box the keys undo typing, as usual. |

As agreed, the single-click tools (pole or tree, box, hazard pin) stay on until Done, so several can be placed in a row.

Not undone by Ctrl+Z: the location's name, the chosen vehicle, and the map position. An uploaded photo that is undone stays in storage.

Code: `src/components/useHistoryState.ts`; the bar, filter and keys are in `src/components/SceneEditor.tsx`.

Checked in the browser on a throw-away location: a clean click added a point; dragging the map, a half-second press and a 6-pixel nudge each added nothing; Undo in the bar, Ctrl+Y and Ctrl+Z each moved the point count as expected; after Done a click added nothing; a right-click left the pole tool and kept the pole already placed; the bar appeared for the path, obstacle and dimension tools and went away on Esc.

**Path points switch (added 2026-12-03).** The Show list in the location editor has a "Path points" switch for the numbered points along the path, with a default for it in Settings. While it is off the points come back for as long as the "Add path points" tool is on. Also on this date: a Done button under the active tool in the side panel, in addition to the one on the map, and the "What it measures" box for dimensions became a real drop-down with an "Other (type your own)" choice.

**Path points on the view-only page (changed 2026-12-03).** The numbered path points are now shown on a client's view-only page, where they had been left out. They cannot be dragged there. The Share window has a "Path points" tick box (on by default); with it off the points are hidden and the viewer gets no switch for them. Checked in the browser: all points shown by default, a drag moved the map and not the point, and none shown with the tick box off.

**Path points start hidden on the view-only page (changed 2026-12-03).** At the user's request the view-only page now opens with the numbered path points off, whatever the location is set to in the editor. The viewer can switch them on with "Path points" in the Show list, unless that tick box is off on the share link. The editor's own setting is not changed by this.

**Cautions per link (added 2026-12-03).** The Share window has a "Cautions in the Checks section" tick box, on by default. With it off, the view-only page keeps the path length and tightest radius in Checks but leaves out every message: turns that are too tight, obstacles in conflict, and the all-clear messages (an all-clear shown while problems are hidden would mislead). It does not change the obstacle list or the colours on the map, which still show each obstacle's result.

**RACE Innovations logo (added 2026-12-03).** The company logo is shown in the top bar of the app pages, on the sign-in page, on the client's view-only page, and in the location editor on wide screens (its top bar is full on smaller ones). Clicking it opens `https://raceinnovations.in/intellect/lbi` in the same tab. The image was taken from the company website (`/images/logo_v2.png`, 831 x 156 pixels) and is stored in the app at `public/brand/race-innovations-logo.png`; the `brand/` folder is served without a login so the logo also loads on the sign-in and view-only pages.

## 19. Update 2026-12-03: obstacle form rework, edge-case pass, logo placement and watermark

Requested by the user: tidy the obstacle options, look across the app for cases that were missed, place the logo well, add a watermark on the map, and use the large "R" logo from the company site's footer where it fits.

### 19.1 Obstacle form

| Before | Now |
|---|---|
| A type list that included "Overhead cable" and "Pit or trench", plus two separate tick boxes, "Overhead" and "Pit". The three could contradict each other (a "Pole" ticked as a pit, an "Overhead cable" not ticked as overhead). | One choice, "How the vehicle meets it": **Ground**, **Overhead** or **Pit**, each with a line saying what is checked. The type list then offers only the types of that kind. Changing the kind keeps the type if it still fits and otherwise picks the first of the new kind. |
| Types | Ground: building or wall, pole, tree, sign board, kerb or median, street furniture, other. Overhead: cable, structure, tree branch, other. Pit: pit or trench, open drain, other. |
| Box "Angle" | "Turned by", with a line explaining the direction. |
| Outlines and lines | Their size is shown in the form, with a reminder that the handles on the map change the shape. |
| Picking on the map | The picked row scrolls into view in the list (also for hazard pins and dimensions). |

### 19.2 Edge cases found and fixed

| Case | Fix |
|---|---|
| "Clear path" forgot the map origin when only dimensions remained, which would have moved them. | The origin is kept while any obstacle, pin or dimension exists. |
| Choosing a drawing tool while its layer was switched off under Show: clicks seemed to do nothing. | Choosing a tool switches its layer back on. |
| A location with an empty name was never saved, with only "Unsaved changes" shown. | The status reads "Not saved: the location needs a name". |
| Going past the stored limits (300 obstacles, pins or dimensions; 100 points in one shape) made every later save fail with a technical message. | Adding stops at the limit with a plain message. |
| Space pressed on a focused button in the side panel also started the playback. | Space starts the playback only when no button or link has the focus. |
| The export window did not close with Esc, and the editor's shortcuts acted behind it. | Esc closes it (not while rendering) and shortcuts are held back. |
| Closing or reloading the tab lost unsaved changes on the Settings page and in the vehicle form without asking. | Both now ask first, as the location editor already did. |
| Vehicle form messages still said "steering centre" after the fields were renamed. | They say "turning point". |

Known and left as they are: moving between pages inside the app does not ask about unsaved changes on the Settings and vehicle pages (only closing or reloading the tab does); deleting an obstacle does not delete its photo files from storage; the wrong-PIN counter of a share link resets when the app restarts.

### 19.3 Logo and watermark

| Place | What is shown |
|---|---|
| Top bar of the app pages, the location editor and the view-only page | The "R" mark, at the far left, linking to `https://raceinnovations.in/intellect/lbi`. The earlier wide logo there was too small to read, and the blue truck tile was removed so there is one mark, not two. |
| Sign-in page | The "R" mark, large and centred, above the app name. |
| Browser tab | The "R" mark on a white tile (`src/app/icon.png`), replacing the framework's default icon. |
| Map | Watermark: the wide logo on a white plate in the top left corner, in the editor and on the view-only page. It cannot be clicked, so it never gets in the way of the map. |
| Exported video | The same watermark, top left of every frame. |

The "R" mark was taken from the company site's footer (`/images/l.png`, 9000 x 11250 pixels) and reduced to 195 x 320 for the app (`public/brand/race-innovations-mark.png`).

Checked in the browser on a throw-away location: the obstacle form showed the right fields and types for each kind and the names renumbered when the kind changed; Space on a button did not start the playback; the empty-name status appeared; a hidden layer came back when its tool was chosen; the export window closed with Esc; the logo files and tab icon load without a login; no page errors. Screenshots of the sign-in page, editor and view-only page were reviewed. 33 automated tests pass.

Not yet tested: the watermark in an exported video file, the limits at 300 items, and the unsaved-changes prompts (browsers do not show them to automated tests).

**Logo links (changed 2026-12-03).** The logo in the top bar of the app pages and the location editor now leads to the home page (the project list). The watermark on the map is a link to `https://raceinnovations.in/intellect/lbi`, opening in a new tab so the map is not left. On the sign-in page and the client's view-only page, where there is no home page to go to, the top logo still leads to the company page.

## 20. Update 2026-12-03: text on any point of the map

Requested by the user: add text to any kind of point on the map, shown on the client's page when it is pointed at or clicked.

| Kind | Where the text is typed | How it is shown |
|---|---|---|
| Path point | Route tab: the speech-bubble button on the point's row opens a text box. A point with text gets an amber dot on its marker and its text under its row. | Card beside the point on hover; a click or tap shows it too. |
| Obstacle | Its "Note" box (already existed). | Hover card with size, result, note and photo; a click or tap also opens it in the list. |
| Hazard pin | Its "Note" box (already existed). | Hover card with category, note and photo; a click or tap also opens it in the list. |
| Dimension | New "Text shown on the map" box. | Card on hover or click, only when it has text (its value is already on the map). The text is also shown in the Dimensions list. |

A mouse shows the card on hover and a touch screen shows it on tap, for every kind, so there is no per-kind setting.

On the client's view-only page the numbered path points start hidden, but **a point that carries text stays on the map**, so its text can be read. The "Notes" tick box of a share link now also covers the text on path points and dimensions: with it off, none of that text is sent to the viewer. With "Path points" off on a link, no points are shown, with or without text.

Checked in the browser on a throw-away location: text typed on point 3 showed its dot and its card in the editor and was stored; a point without text showed no card; on the client page only point 3 was on the map, its card appeared on hover, went away when the pointer left and appeared again on a click; the dimension's card showed its text; with Notes off no text reached the client.

While testing, the development server was found serving an older copy of the share options until it was restarted. That is a quirk of the development mode on this computer, not of the app: after a batch of changes, restart `npm run dev` if something that should have changed has not. A production build does not have this.

**Full-page photo viewer (added 2026-12-03).** Clicking a photo thumbnail of an obstacle or hazard pin, in the editor or on the client's view-only page, now opens it over the whole page instead of in a new browser tab. The viewer shows what the photos belong to and "Photo 1 of 2", fits the photo to the page, and has previous and next arrows (also the left and right arrow keys), a strip of thumbnails, a button to switch between fit and full size (clicking the photo does the same), a button to open the file in a new tab, and Close (also Esc, or a click beside the photo). Checked in the browser in the editor and on a client link with two photos: opening, the arrow key, full size and Esc all worked, and the obstacle stayed selected afterwards. The two test photos were removed from storage.

**Photo viewer zoom reworked (2026-12-03).** The first version only switched between "fitted" and the photo's own pixel size, which did nothing for a photo no larger than the screen and left a zoomed photo in the top left corner. Zoom is now relative to the fitted photo, from 100% to 800%: click a spot on the photo to zoom in there (click again to fit), scroll the mouse wheel to zoom towards the pointer, drag to move a zoomed photo (it cannot be dragged off the page), and use the zoom out, zoom in and fit buttons with the percentage between them, or the +, - and 0 keys. The keys (also Esc and the arrows) now work wherever the focus is; before, they stopped after a click on the photo. Checked in the browser in the editor and on a client link.

## 21. Update 2026-12-08: side view of the vehicle

Requested by the user: see the side view dimensions of the vehicle the way the top view is seen. The plan was agreed before building.

| Item | Detail |
|---|---|
| Where | The vehicle form's drawing card is now "Top and side view, to scale": the top view, and under it a side view, both facing left. |
| Small side view | Load length, maximum length, deck height, load height and maximum height. |
| Full page | One drawing with the top view above the side view, at the same scale and with their noses in line, so a length reads straight down from one to the other. The side view carries every part length (as the top view does) and the three heights. |
| Deck height | Not a field of its own: it is the overall height minus the load height, and is shown, not typed. |
| New optional fields | **Prime mover height** (Prime mover section) and **Wheel diameter** of the trailer's wheels (trailer section). Both are only used to draw the side view. When entered, the prime mover's height gets its own dimension line. Claude reads both from a drawing when a side view labels them. |

What is to scale and what is not: the lengths, deck height and load height are the vehicle's own. The prime mover's shape (cab, frame, three axles) and its wheels are a standard outline. The cab height is 3 m and the trailer wheels 0.8 m (modular) or 1 m (semi-trailer) unless entered. A line under the drawing says which of these were not entered. If the load height is not smaller than the overall height, no deck height can be worked out; a 1.2 m deck is drawn and the line says so. A wheel is never drawn taller than the deck. A semi-trailer is drawn with a flat deck; a gooseneck is not modelled.

The side view is on the vehicle page only; it is not on the location editor or the client's view-only page. No database change: the two fields are stored inside the vehicle's data, and vehicles saved earlier open with them empty.

Code: `src/components/VehicleViews.tsx` (the top and side views now share their layout and dimension-line code), `src/lib/sim/types.ts`, the drawing reader in `src/lib/pdf/`.

Checked in the browser on the three saved vehicles, without saving: both views drew on the form and on the full page for a modular trailer and a semi-trailer; typing a prime mover height of 3.6 m and a wheel diameter added the height's dimension line and removed the "not entered" wording. 33 automated tests pass.

Not yet tested: the two new values being read from a drawing by Claude.

## 22. Update 2026-12-08: sideways stability (tipping angle)

Requested by the user, with a sample stability drawing (rear view of the load on the trailer, level and tilted 7°). Agreed before building: show the safe angle the team gives and the largest angle before the vehicle tips, as an animation on the vehicle page; assume the middle of the load when no centre of gravity is entered; keep the wheel width optional and fill it in automatically where possible; read the values from the drawing.

| Item | Detail |
|---|---|
| Calculation | Tipping angle = atan(half the width across the wheels / height of the centre of gravity). The vehicle tips when the weight, acting straight down from the centre of gravity, passes the outer edge of the downhill wheels. |
| New fields | Card "Stability (sideways tilt)" on the vehicle form: **Safe tilt angle** (default 7°), **Centre of gravity height** (optional) and **Width across the wheels** (optional). |
| When left empty | Centre of gravity: deck height plus half the load height (the middle of the load). Width across the wheels: the trailer's width. The result card says which of the two were not entered. |
| Result card | "Stability: tilt before tipping", beside the form: a rear view on a cross slope with the safe angle and the tipping angle marked on a scale of angles. Play tilts it from level to the safe angle, pauses, and goes on to the tipping angle. A slider sets any tilt; a button returns to the safe angle. Green within the safe angle, amber past it, red once it tips. Figures: safe angle, tips over at, room to spare. A warning shows when the safe angle is not below the tipping angle. |
| From a drawing | Third slot in the Drawings card, "Stability drawing (rear view)". Claude reads load width, load height, overall height and the tilt angle from labels, and may measure the centre of gravity height and the wheel width from the drawing's proportions (shown as "estimated"). It needs the Anthropic API key; the built-in text reader cannot read this kind of drawing. |

Limits, stated on the card: the check treats the vehicle as rigid and standing still, with the centre of gravity on the centre line. Suspension and tyre give, wind and movement lower the real limit. The trailer's own weight is not included unless the centre of gravity height entered already allows for it.

The stability drawing is read but not kept with the vehicle (the dimensions and turning drawings are). No database change: the values are stored inside the vehicle's data, and vehicles saved earlier open with a 7° safe angle and the two optional fields empty.

Code: `src/lib/sim/stability.ts` (calculation, with tests), `src/components/StabilityView.tsx` (drawing and animation), `src/lib/sim/types.ts`, the drawing reader in `src/lib/pdf/` and `src/app/api/read-drawing/route.ts`.

Checked in the browser on a saved vehicle, without saving: the card at rest, the slider, and Play (level, safe angle, tipping angle). The sample drawing was read by Claude: load 4.2 m wide and 4.4 m high, 5.6 m overall, 7°, with the centre of gravity (3.0 m) and wheel width (2.2 m) estimated, giving a tipping angle of 20.1°. 39 automated tests pass.

Not yet tested: a semi-trailer in the browser, and a stability drawing supplied as a PDF.
