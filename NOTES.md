# Notes: findings while building the spike

Written during the build. Updated after the CI runs.

## Design deviations

- **sample.ps1 in the Tauri exe.** `tauri build --no-bundle` makes one exe with no resource folder.
  So the script is built into the exe (`include_str!`) and written to the results folder.
  The Electron app ships it as an extraResource.
- **Mode C.** Click-through goes off for 50 ms, then on again, every 500 ms. A plain 500 ms
  on/off flip would block the game's clicks half the time during an hour of play.
- **Overlay not focusable in Tauri.** `focusable(false)`. The Electron overlay copies Nag's options
  and has no `focusable: false`; it uses `showInactive()`.
- **Extra setting in both hosts.** Autoplay without a user gesture is allowed
  (`--autoplay-policy=no-user-gesture-required`), so the overlay can beep.
- **Same WebView2 arguments for all Tauri windows.** WebView2 refuses windows with different
  arguments that share one data folder.
- **Electron overlay bounds** use Nag's formula (display bounds x scale factor), passed to `setBounds`,
  which reads device-independent pixels. On scaled displays the real window may not match the monitors.
  Both hosts now read the window's real place back from Windows and give it to the page as the origin.
  The page draws marks from the real monitor rectangles. So a mark off its monitor is a real host problem.
  `system-<app>.json` has `overlay_expected`, `overlay_actual` and `overlay_covers_all_monitors`.
- **Layout is live.** Both hosts check the monitors every second and place the overlay again when they
  change (plug or unplug). They also place it again in the first 4 s. The page asks for the layout every 2 s.
- **sample.ps1 skips itself.** It leaves out its own process, the `-InfoOnly` run and explorer.exe, so the
  sampler's own CPU is not counted for either app. Each process has its own reading time.
- **Results files.** `system-electron.json` and `system-tauri.json` (one per app, so the second app does
  not overwrite the first). If Documents cannot be written, the temp folder is used.
- **Mark maths** is in `overlay/geometry.js`. Test it with `node tools/test-geometry.js`.
- The `-Stamp` parameter was added to sample.ps1 so all result files share one date stamp.
