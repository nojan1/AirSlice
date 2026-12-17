# Changelog

## 0.4.14

- MakerWorld print profiles show their own pictures, settings (layer height, walls, infill), rating, print count and the maker's notes under the picked profile, besides the model's.

## 0.4.13

- Move objects on the plate: tap "Move" in the 3D preview and drag an object (or a single STL) where you want it. "Arrange" lays all objects out in rows in the middle of the plate ("Centre" for a single model). The slice keeps the placement. A warning shows when something sticks out past the plate.
- 3MF files from CAD programs (no Bambu/Orca project data) are placed in the middle of the plate as shown in the preview. Parts that overlap, like a donut with its icing and sprinkles, are joined into one object instead of being laid out side by side.
- Coloured parts in CAD 3MF files (like the donut's dough, icing and sprinkles) show in their colours and print in them: each colour becomes a filament to match to an AMS tray.
- The 3D preview's buttons sit under the preview instead of on top of it, and its help texts can be closed (×); a closed one stays closed.
- The tab bar stays at the bottom of the screen on iPhone after scrolling down and up again.

## 0.4.12

- Turn and tip models on the plate: every object of a 3MF project (and a single STL, OBJ or STEP) can be rotated flat on the plate and tipped forward or sideways, in 15° steps or by any angle. A tipped object is put down flat where it stood.
- Lay on face: tap "Lay on face" in the 3D preview, then the face that should lie on the plate, and the model turns so that face is down, at any angle.
- Rotating an STL, OBJ or STEP file works now: OrcaSlicer crashed on it before. The slice keeps the turn exactly as previewed (OrcaSlicer's import and arrange used to turn it on their own).
- Supports in 3D: after slicing, "Supports" in the preview shows every support from the G-code in green around a see-through model.
- Fixed: plate 2 of a project could take another plate's colour when two colours shared one tray.
- Queue plate N stays on the file and slices in the background, so plate after plate can be queued; queued plates are marked and failed slices shown.
- Colours no loaded tray holds are left unpicked (⚠) before slicing, instead of quietly going to the nearest tray.

## 0.4.11

- Fixed: a colour that isn't loaded was matched to any tray with the same material, so a yellow part could come out white, and "slice all" copied that choice to every plate. A tray far from the model's colour no longer counts as a match: the print says which colour is missing, asks before starting, and other plates only get trays holding their colour.
- Clear queue: empties the queue for one printer type in one go.
- Missing filament is a small ⚠ you tap (or hover) for the details, instead of long red text.
- The queue shows the colours each print needs, with missing ones marked, and a "Not loaded" line per printer type.
- The printer status opens as an overlay over the page you're on, closed with its handle or a swipe down.
- Several printers: the print page shows a line per printer (two plus "+N more" past three), and the overlay switches printers with tabs or a sideways swipe.

## 0.4.10

- Starting a queued print now opens it first: its trays and print options are shown as saved and can be changed (for example after swapping spools between prints), then it starts on a free printer of its type, or the changes are saved for later. Picking trays that need a new slice keeps its place in the queue.
- A queued print remembers what its chosen trays held. If a spool was swapped since, the queue says which tray changed, and a start without opening it (Home Assistant, the MCP's `start_next`) is refused instead of printing in the wrong colour.
- Prints queued before they're sliced (slice all, queue this plate, queue the next plate) are in the queue right away, shown as slicing, and can be moved or removed meanwhile.
- Fixed: after slicing with chosen trays (as slice all does), the filament list showed the trays' colours on the model side too, hiding the model's own colours. It shows the model's colours again.

## 0.4.9

- Fixed: a project made for another printer (for example a P1P profile printed on a P1S) lost the settings its author had changed, such as supports turned on and tuned to come off easily, or extra walls. They're kept now; your own quick settings still come first, and a different layer height preset keeps its own layer height.

## 0.4.8

- Fixed: an STL, or a 3MF without slicer settings, was printed with a 5 mm brim nobody chose, since OrcaSlicer's default adds one when it thinks the part needs it. These now get a brim only when you choose one; projects keep their own brim setting.
- Fixed: on iPhone, STL files were greyed out in the file picker. All files can be picked now, and AirSlice checks the file type itself.
- Fixed: the installed app could keep showing an old version after an update. Pages are now always checked for a newer version.

## 0.4.7

- Fixed: picking a preset such as Strong cleared the chosen supports, and choosing supports unmarked the preset. Supports are now their own choice: they stay when you switch presets, unless a saved preset sets supports itself.

## 0.4.6

- Supports are now a row of choices on the slice page (as set up, none, tree, normal) instead of folded away under the other settings.
- AirSlice tells you when a model needs supports: sliced without them, OrcaSlicer's check for floating parts and overhangs shows up on the sliced page, with a button that slices it again with tree supports. A print started through the MCP (`print_file`) isn't started when the model needs supports and none were chosen.

## 0.4.5

- Fixed: a 3MF without slicer settings, as CAD programs export it, made OrcaSlicer crash ("signal 11") while slicing. It now slices with the printer's default filament, or with the chosen tray's.
- MCP: new tool `upload_file` makes a job from a file without slicing or printing it, so an assistant can upload a model, slice it and show time, weight and cost before anyone decides to print.

## 0.4.4

- Fixed: a project made for another printer could fail with "G-code conflicts" when this printer's prime tower landed on a model. A prime tower the project's author turned off now stays off, and if the tower still collides AirSlice slices again without it (filament changes still purge into the chute).

## 0.4.3

- Prices in the queue: each print shows what it will cost with the trays it will print from, and each printer type shows the total for everything waiting. The Home Assistant queue sensor has the cost per print too.
- A rough price before slicing: MakerWorld profiles and the plates of a downloaded project show "≈ kr" from their own time and weight, with your general price per kg and per hour. The chosen plate shows the total for all copies. After slicing you get the exact price as before.
- Fixed: a print already in the queue showed a price without its filament on its own page.
- Filament on the external spool, or not matched to a tray yet, now counts at the general price in estimates instead of being left out.
- Home Assistant integration: the last print's details stay after it ends, and the camera says where its picture comes from. Update the integration too.

## 0.4.2

- The Home Assistant integration can now show what the printers are doing, not just the history: live status, pause, resume and stop, the chamber light, print speed, the camera, the queue with a start-next button, what's in each tray, and events for automations. Update the integration too.
- A dashboard card for the print history, served by the integration.

## 0.4.1

- New notification, "The printer needs you": a print that paused (with the printer's own reason, such as running out of filament), a serious printer error, and lost contact during a print. It's on for your existing notifications; turn it off per notification under Settings.
- A warning when a spool holds too little for a print: on the print page, on the queue card, and in notifications. Another tray with the same filament counts as a backup, so you're only warned when the printer would really run out. It needs a remaining amount from Spoolman or the AMS; the print page says when neither knows.
- New notification five minutes before a print is done. You can turn it off per notification.

## 0.4.0

- AirSlice is now an MCP server (`/api/mcp`) for AI assistants such as Claude Code. Sign in with an API key. The assistant can look up models, slice, queue, start prints once you confirm the plate is clear, read printer status and history, and get a camera picture.
- The assistant can print a file in the colours you name ("red", "white PETG"), matched to the closest loaded spool, and list what's loaded. A colour nothing loaded matches is refused instead of guessed.

## 0.3.6

- The 3D preview keeps ribs, sharp edges and thin walls. Detailed models looked soft, and thin shells (like an egg) showed pits, since the preview merged nearby points. Small, detailed parts no longer take the detail from big ones next to them.
- Opening a detailed plate's preview the first time takes a few seconds longer. After that it comes from the cache.

## 0.3.4

- Fixed the plate preview showing the earlier result after slicing again.
- Print several plates of a file together on one build plate, with their colours.
- A 3MF can now have copies alongside other files on the plate.
- The filament list shows only what the chosen plates use, when the file tells. Painted models and colour changes by layer still list every filament.
- A link with several files or print profiles asks which one to add, and added files show plate pictures.
- Plate and file names wrap instead of being cut off.

## 0.3.3

- Upload several files at once, on the start page or when adding to a plate.
- Each file on a plate has its own card with what applies to it alone, and everything else is under "Whole print", both before and after slicing.
- Filaments printing from the same tray are now merged when slicing, so a print no longer purges and changes filament between them. Time and filament use drop to match. This changes what the printer does, so try a small print first.
- After slicing, choosing trays that give another number of colours slices again by itself. Choosing another tray with the same number of colours updates the cost straight away, using the spool's price from Spoolman.

## 0.3.2

- Fixed "couldn't read the added model" for 3MF files from Bambu Studio with settings OrcaSlicer refuses.
- Fixed "the models don't all fit" when it was really the prime tower running off the bed. AirSlice now slices once more without a tower and says so in the job log. Filament changes still purge, but colours may come out a bit less clean.

## 0.3.1

- "More models on this plate" is now a button that opens a dialog: paste a link or choose a file, pick from your MakerWorld collections, or pick an earlier model from History.

## 0.3.0

- Add more models to a plate: on the slicing page, paste a link or choose a file, and set copies and a tray for each. OrcaSlicer arranges the plate and says so if everything doesn't fit.
- The first model keeps its colours and settings. An added model prints in one colour, so a multi-colour one loses its colours, and a 3MF project as the first model can't have copies while models are added.

## 0.2.1

- MakerWorld downloads work again. MakerWorld stopped sending a download link through the route AirSlice used, which showed up as "couldn't reach the file host".
- A missing or unusable download link now says so, instead of blaming the network.

## 0.2.0

- History on a phone: swipe a job to the left to remove it, instead of to the right.
- Prints started on the printer or from another app are followed too and kept in History, marked "Started outside AirSlice", with a photo of the result, notifications and the plug's auto-off. AirSlice doesn't know their filament, so their cost is print time only.
- Prints that ran now stay in History for good, until you remove them. The "Jobs to keep" option only counts jobs that never printed.
- Multi-colour prints show how much filament went to purging and the prime tower.
- New API for the print history (`GET /api/prints`), and `POST /api/prints/import` with `tools/import-arkiv` for prints from an older log.
- New Home Assistant integration in `custom_components/airslice`: print sensors, `airslice.list_prints` and result photos as media.

## 0.1.3

- Changing an AMS HT's filament or re-reading its RFID tag now goes to the right unit.
- A job that's printing can't be removed from the history, by swipe or ✕, so its result isn't lost. A second finger on a row no longer counts as a swipe.
- Printing from an AMS that's drying is refused straight away instead of after the upload, and automatic tray matching picks another unit when one has the same filament.
- The Dry button no longer stays hidden when an AMS shows up late after the printer starts, an unrelated printer message no longer counts as a failed drying start, and the dialog doesn't reopen by itself after a print or drying elsewhere.
- PCTG is suggested 65 °C for drying instead of 80 °C.

## 0.1.2

- History on a phone: swipe a job to the right to remove it. On a computer the ✕ button stays and now asks first.
- Unlinking the Bambu Lab account or removing the Thingiverse token asks first.
- Drying an AMS 2 Pro or AMS HT shows on the printer card with the time left, also when it was started on the printer's screen. A print can't start from a unit that's drying, and the plug's auto-off waits for drying to finish.
- Start and stop drying from the printer card, with temperature, hours and spool turning suggested from what's loaded. Not on a P1S or P1P, which ignore the command (start it on the printer's screen). Unconfirmed on other printers, so AirSlice says so first and asks you to report whether it worked.
- The plug's auto-off no longer turns off a plug you turned on by hand, after something else had turned it off following a print.

## 0.1.1

- A job from MakerWorld, Printables or Thingiverse links to its other files ("Other files", "Other print profiles") and to the original page. On the model page, files you printed before are marked, and a file you haven't printed is picked first.
- The history shows the model's own picture instead of the camera photo of the result (the photo is still on the job's page).
- "Printing on…" notifications carry the plate render, or the site's picture of the file or model, instead of a camera picture of the empty bed. "Sliced" and "printer is free" notifications fall back to the site's picture too.
- Fixed: Printables and Thingiverse pictures didn't show once the app's service worker was active.

## 0.1.0

First alpha.

- Print from MakerWorld, Printables and Thingiverse links, MakerWorld collections (Explore), or an uploaded 3MF, STL, OBJ or STEP file. Model pages with pictures, description and every print profile with time and weight.
- Slices on the server with OrcaSlicer: the file's own settings when it was made for your printer, otherwise your printer's profile; pre-sliced files go straight through. Quick settings and presets, build plates, objects per plate, copies, size and rotation.
- Filament matched to the AMS trays, adjustable before printing; tray editing, RFID re-read and Spoolman.
- 3D plate preview and a layer view of the sliced G-code.
- A queue by printer type: any free printer of the type takes the next print once someone confirms the plate is clear; a queued print can be sliced again for another type.
- Live printer cards: progress, temperatures, fans, AMS, camera, HMS messages in plain words with wiki links, pause, resume, stop, speed and light. Printer setup under Settings → Printers, with a connection test that also catches Developer Mode being off.
- Notifications through Home Assistant, Telegram, ntfy or the browser (Web Push), with pictures and times, per target events and language.
- History with costs, energy, result photos, favourites, print again and statistics.
- Optional Home Assistant power plug: turned on for a print, off after a cool-down.
- Settings → About → Copy diagnostics for bug reports, with secrets left out.
- Runs as a Home Assistant add-on or a Docker container; English and Swedish.
