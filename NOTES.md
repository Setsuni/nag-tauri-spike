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
- **Electron overlay bounds** use Nag's formula (display bounds x scale factor). Electron reads
  these numbers as device-independent pixels, so on scaled displays the window may not match.
  The page draws marks from the real monitor rectangles, so an error shows up on screen.
- The `-Stamp` parameter was added to sample.ps1 so all result files share one date stamp.
