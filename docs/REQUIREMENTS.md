# LBI Vehicle Movement Simulation — Requirements Record

Status: requirements discussion in progress. No code written yet.
Last updated: 2026-11-24

This file is the single record of what has been asked for, what was read from the input drawings, what has been decided, and what is still open. Update it whenever a decision changes, so nobody has to search chat history.

LBI = Location Based Intelligence, the term used by the route survey team.

---

## 1. Purpose

A web app for route survey presentations. It shows a real map from the top view and plays a to-scale 2D simulation of an over-dimensional vehicle moving through turns and other difficult stretches of a route, so the team can show where the vehicle fits, where it does not, and which obstacles must be removed.

## 2. Fixed technology

| Layer | Choice |
|---|---|
| Frontend and backend | Next.js |
| Database | MySQL |
| File and image storage | Amazon S3 (a new bucket will be created for this project) |
| Hosting | Ubuntu VPS, nginx reverse proxy, pm2 process manager |
| Development machine | Windows 11, Node 22, MySQL installed locally |

Later the app will be connected to the existing route survey app, which is also built in Next.js.

## 3. Original feature notes (from the user)

1. Satellite view and normal view map in the application.
2. Road profiling on the map.
3. Show hazards on the map as images.
4. Import a topography drawing and its dimensions.
5. Import the turning radius diagram and analyse its dynamics.
6. Render a 2D vehicle from the imported vehicle dimensions and dynamics.
7. Run the vehicle on the roads on the map.
8. Mark obstacles for removal.
9. Add or remove obstacles on the map manually, with image and dimensions.

## 4. Input drawings

Both files were supplied on 2026-11-24 from the Downloads folder.

### 4.1 Vehicle dimensions — `GA_drawings-Model.pdf`

| Item | Value | Source |
|---|---|---|
| Overall length | 52.6 m | labelled |
| Prime mover length | 7 m | labelled |
| Load length | 41.25 m | labelled |
| Load width | 4.2 m | labelled |
| Load height | 4.05 m | labelled |
| Overall height including saddle | 5.25 m | labelled |
| Deck height | 1.2 m ± 300 mm | labelled |
| Front axle module length | 12 m | labelled |
| Spacer length | 12 m | labelled |
| Rear axle module length | 13.9 m | labelled |
| Load overhang behind rear module | about 3.35 m | calculated: 41.25 − (12 + 12 + 13.9) |
| Gap from prime mover to load front (drawbar) | about 4.35 m | calculated: 52.6 − 7 − 41.25 |
| Front bolster centre, from load front | about 5.6 to 6 m | estimated from the drawing, not labelled |
| Rear bolster centre, from load front | about 31 to 34 m | estimated from the drawing, not labelled |
| Axle module width | about 3 m | estimated from the drawing, not labelled |

Layout as drawn: prime mover, drawbar, front hydraulic axle module carrying a bolster/turntable, a spacer beam joining it to the rear axle module, which carries the second bolster/turntable. The load rests on the two turntables. The top view shows a beam between the two modules, so the trailer is treated as one unit with two steerable axle groups.

### 4.2 Turning radius — `TCD.pdf`

| Item | Value |
|---|---|
| Outer radius | 24 m |
| Inner radius | 18.8 m |

### 4.3 Findings on the turning diagram

**Finding 1: the diagram is not drawn to scale.** The two arcs are drawn at a ratio of about 0.53, while 18.8 / 24 is 0.78.

**Finding 2: the two radii cannot both be swept-path limits of the load.** A rigid 41.25 m × 4.2 m load with its inner side at 18.8 m has its outer corners at about 30.9 m. A 5.2 m wide band (24 − 18.8) cannot contain it.

**Finding 3: the diagram shows a steered rear module.** The load sits symmetrically across the turn, with the front and rear modules at the same distance from the turn centre. A trailer that only trails behind would sit with its rear end tucked toward the centre. Also, a passively trailing unit with roughly 25 to 28 m between its support points could not turn inside a 24 m radius at all.

**Resolved 2026-11-24:** the two PDFs are reference samples and may come from two different projects, so the mismatch between them is expected. They show the kind of input the app will always receive. The app must therefore not assume the two drawings agree; it shows a turning-circle test so the user can see how the simulated vehicle compares with the entered radii.

**Working interpretation of the radius labels (default, editable per vehicle):**
- 24 m is the radius followed by the centre of the axle modules.
- 18.8 m is the inner edge of the load.

Check: with about 25 m between module centres, module centres on a 24 m circle put the load centreline at about 20.5 m and the load inner edge at about 18.4 m. That is close to the labelled 18.8 m. Under this reading the outer front corner of the load sweeps at roughly 30 m, which the diagram does not label.

## 5. Decisions made so far

| # | Topic | Decision |
|---|---|---|
| D1 | Steering model | Both axle groups are steered. The simulation guides the front and rear bolster points along the route, limits each by a maximum steering angle, and lets the rear fall back to trailing when the limit is reached. A "passive rear" mode stays available as a switch for other vehicles. |
| D2 | Spacer | Treated as drawn: a beam joining the two modules. No separate setting needed. |
| D3 | Route drawing | Keep both: automatic snap to roads between points, and manual tracing with draggable points for junctions. |
| D4 | Road profiling | All three: road width and edges, elevation and gradient, curve radius at each turn. |
| D5 | Topography drawings | Arrive as PDF. See section 7 for the proposed handling. |
| D6 | Diagram import | The app reads the text labels from the PDF, pre-fills a form, and the user confirms or corrects before the vehicle is created. |
| D7 | Obstacles | Have a real footprint drawn to scale in 2D. Hovering or clicking shows the uploaded photo. Overhead obstacles are wanted if feasible. |
| D8 | Obstacle removal | The user draws or selects an obstacle on the map and marks it "to be removed". No external notification. |
| D9 | Playback | Play, pause, rewind and manual seek in the browser are required. Video export, PDF export and screenshots are nice to have. |
| D10 | Login | As simple as possible for version 1 (internal app). Must not block later connection to the route survey app. |
| D11 | Storage in development | MySQL local; S3 bucket to be created by the user. |
| D12 | Simulation is 2D top view only | Height is stored as a number and compared, never drawn in 3D. |

## 6. Map provider — analysis

Requirement: top-view map, satellite view is nice to have, MapmyIndia (Mappls) suggested by management, and real-world dimensions should map automatically.

On scale: every web map gives true ground scale automatically. The app converts metres to screen pixels from the latitude and zoom, so a 52.6 m vehicle is drawn at 52.6 m on any provider without calibration. This does not depend on the provider chosen.

| Provider | Normal map in India | Satellite | Cost and keys | Notes |
|---|---|---|---|---|
| Mappls (MapmyIndia) | Strongest Indian road and address data | Hybrid style using ISRO Bhuvan imagery. Sharpness at junction level is unverified and needs a side-by-side test. | Needs a Mappls account and key; pricing not confirmed | Management preference. Uses its own JavaScript SDK. |
| Google Maps | Good | Generally the sharpest in India | API key with billing; India pricing has a free monthly quota | Must be shown through Google's own SDK or tile API. |
| Esri imagery + OpenStreetMap | Adequate, variable in rural India | Good in cities, variable elsewhere | No key | Fastest way to start. |

**Recommendation:** build the simulation as its own drawing layer that sits on top of any map, with the map provider behind a small adapter. Start with the free tiles so work is not blocked, add Mappls as the normal view once a key is available, and choose the satellite source after comparing providers at one real junction from a past survey. Sharpness matters because clearances of under a metre are being judged.

Sources: [Mappls style documentation](https://developer.mappls.com/documentation/sdk/mappls-web-maps/components/Set-mappls-style), [MapmyIndia map style options](https://help.mapmyindia.com/?p=2096), [Mappls web SDK](https://github.com/mappls-api/mappls-web-maps-js), [Google Maps Platform India pricing](https://mapsplatform.google.com/intl/en_in/pricing/).

## 7. Topography drawing (PDF) — proposed handling

1. Upload the PDF; the original is stored in S3 and each page is converted to an image.
2. Place it on the map by picking two points on the drawing and the same two points on the map. This sets position, rotation and scale in one step. Alternative: enter the drawing scale (for example 1:500) or one known dimension, then drag and rotate.
3. Show it as an overlay with an opacity slider, so it can be compared with the satellite image or used instead of it.
4. Run the simulation directly over the drawing. At tight junctions a survey drawing is usually more accurate than satellite imagery.
5. Dimensions and levels printed on the drawing are extracted as text and listed for reference. Contours and levels are not converted into a terrain model in version 1.

## 8. Other proposed behaviour (defaults unless changed)

- Vehicles are saved in a library, so the same vehicle can be reused across projects and other vehicles added later.
- Work is organised as project → route → critical locations, each critical location being a saved simulation scene.
- The simulation draws the vehicle outline, the wheel modules, and the swept path (the full area the vehicle and load cover through the turn).
- Collision check: any obstacle footprint or road edge touched by the swept path is highlighted, with an adjustable safety margin.
- Overhead obstacles (cables, gantries, bridges) store a clearance height. The app flags any whose clearance is below vehicle height plus a margin when the swept path passes under them.
- Obstacle states: existing, to be removed, removed. "To be removed" obstacles are listed in a summary for the presentation.
- Hazards are photo pins with a category and a note. They are informational and not part of the collision check.
- Elevation and gradient come from a public elevation data service, shown as a profile chart along the route.
- Curve radius is calculated along the route and compared with the vehicle's minimum turning radius; turns tighter than the vehicle can make are flagged automatically.

## 9. Second round of answers (2026-11-24)

| # | Question | Answer | Resulting decision |
|---|---|---|---|
| A | What do the TCD radii refer to? | The two PDFs are reference samples, possibly from different projects. | Radii are stored per vehicle as entered. The app does not force them to agree with the dimensions drawing. |
| B | Steering angle and bolster positions | Not available. Inputs will always look like the sample PDFs. | The app derives defaults: each bolster at the centre of its axle module, maximum steering angle 55° (assumed typical for hydraulic modular axles, not taken from a datasheet). Both editable per vehicle. |
| C | Map keys and cost | Acceptable if it costs less than 1 US dollar per animation. | Google satellite imagery is allowed. Estimated cost is well under one cent per map session; to be confirmed against Google's current price list when the key is created. |
| D | Automatic dimensions | Whichever is more accurate. | True scale is automatic. Road edges are traced by the user on the imagery or the topography drawing, and width is measured from them. |
| E | Whole route or critical points | Mostly critical turns or points. | The unit of work is a "scene": one critical location with its own path, obstacles and animation. |
| F | Reversing | Yes, reversing and multi-point manoeuvres. | A path is a sequence of legs, each marked forward or reverse. |
| G | Safety margins | Decided per animation. | Defaults of 0.5 m lateral and 0.3 m overhead (proposed), editable in each scene. |
| H | Existing route survey app | Leave for now. | No integration in version 1. Version 1 = animation in the app plus video export at a good frame rate. |
| I | One vehicle or many | First of many configurations. | Vehicle library confirmed. |

## 10. Still to be supplied by the user

| Item | Needed for |
|---|---|
| Google Maps Platform API key with billing enabled | Sharp satellite view |
| New S3 bucket name, region and access keys | File storage |
| Local MySQL user and password for a new database | Development |
| Mappls key, if the Mappls normal view is wanted | Optional |

## 11. Change log

| Date | Change |
|---|---|
| 2026-11-24 | First version: drawings read, first round of answers recorded, map analysis and open questions added. |
| 2026-11-24 | Second round of answers recorded; open questions closed. Implementation plan written in `IMPLEMENTATION_PLAN.md`. |
| 2026-11-30 | Build approved and version 1 built. Finding: the sample PDFs hold no text (labels are line strokes), so the import uses OCR. Status and deviations are in `IMPLEMENTATION_PLAN.md` sections 9 and 10. |
| 2026-12-01 | Second vehicle type (semi-trailer on a kingpin) and wider drawing support added after a second pair of sample drawings failed to import. Optional drawing reading by Claude (Anthropic API) added. Details in `IMPLEMENTATION_PLAN.md` sections 11 and 12. |
| 2026-12-02 | Database confirmed working with real projects. Version 1.1 built at the user's request, before the first deployment: obstacles, overhead clearance, collision check, removal list and hazard photo pins. Satellite view no longer shows "Map data not yet available" when zoomed in. Details in `IMPLEMENTATION_PLAN.md` section 13. |
| 2026-12-03 | Pits and trenches added to the obstacles: checked against the wheels only, marked "to be filled", with depth and a rough fill volume on the removal and filling list. Details in `IMPLEMENTATION_PLAN.md` section 13.2a. |
| 2026-12-03 | Settings page added for app-wide defaults (speed, margins, map view, shown layers, video export) and colours. Needs a database migration. Details in `IMPLEMENTATION_PLAN.md` section 14. |
| 2026-12-03 | Same day: margins in centimetres, margin drawn as band or line, autosave, in-app confirmation dialogs, obstacle reordering and automatic numbering by type. View-only share links for clients added, with per-link choices (pins, notes, removal list, video export, expiry, PIN). Needs a database migration. Details in `IMPLEMENTATION_PLAN.md` sections 14 and 15. |
| 2026-12-08 | Sideways stability added to the vehicle page: safe tilt angle and tipping angle, shown as a tilting rear view, with the values readable from a stability drawing. No database change. Details in `IMPLEMENTATION_PLAN.md` section 22. |
