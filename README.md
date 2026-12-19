# Nag Tauri overlay spike

Throwaway test code. It uses fake data only. It has no Nag code and no game data.

It answers one question: can Tauri 2 show Nag's overlays as well as Electron 45 does?

- `overlay/`: the overlay page (plain HTML, CSS, JS). Both apps load it.
- `tauri/`: the Tauri 2 app (Rust).
- `electron/`: the Electron 45 app.
- `tools/sample.ps1`: the measurement script (CPU, memory, GPU).
- `kit/`: the steps and the checklist for testers.
- `NOTES.md`: what we found while building the spike.

## Get the test apps

Open the latest green run in the **Actions** tab. Download the artifact `nag-spike-test-kit`.
It has both exes and the kit. Read `kit/steps.md`.

The apps are not signed. Windows SmartScreen warns about them. The steps explain how to run them.
The Tauri app needs the WebView2 runtime.

## Results

The apps write results to `Documents\NagSpike`. Testers send that folder back.
