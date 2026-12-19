# Nag overlay test: steps

This test compares two apps. Both show the same fake overlay on top of your screens.
The overlay shows fake timers, floating numbers, alert text and a DPS panel.
Nothing in the test reads EverQuest. No data of yours is in the results.

## Before you start

1. Unzip the kit. It has two files: `nag-spike-tauri.exe` and `nag-spike-electron.exe`.
2. Windows may show a blue box: "Windows protected your PC". The apps are not signed.
   To run an app anyway:
   1. Click **More info**.
   2. Click **Run anyway**.
3. The Tauri app needs the WebView2 runtime. Windows 11 and updated Windows 10 have it.
   If the Tauri app does not start, install the WebView2 Runtime from Microsoft
   (the "Evergreen Bootstrapper"). Then try again.
4. The Electron app starts slowly the first time. Wait up to 30 seconds.
5. Run only one app at a time. Quit the first app before you start the second.

## Test one app

Do these steps for the Tauri app. Then do them again for the Electron app.

1. Start EverQuest. Play as you normally do.
2. Start the app. A transparent overlay covers all your monitors. A control window opens.
   In mode A, a small DPS panel window opens too.
3. In the control window, choose a **Mode** and a **Load**.
4. Click **Start recording**.
5. Play for at least 1 hour in this mode. Look at the overlay as you play.
   Click the DPS panel sometimes.
6. Watch for a black overlay. If it turns black, write the time and the mode in the Note box.
7. Click **Test sound and voice**. You must hear a beep and a voice.
8. Tick the boxes in the checklist. See `checklist.md`.
9. Click **Save checklist**.
10. Click **Stop recording**.
11. Repeat steps 3 to 10 for the other modes and loads that you were asked to test.
    If nobody told you which, test mode A with raid load, then mode B with light load,
    then mode C with light load. One hour each.
12. Click **Quit**.

## Send the results

1. Click **Open results folder**. It is normally `Documents\NagSpike`.
   If Windows keeps your Documents folder in OneDrive, the button still opens the right folder.
2. Zip the whole folder.
3. Send the zip to Setsuni.

The folder has only numbers, your ticked checklist, and a short system description
(Windows version, monitor sizes and scaling, GPU name). It has no names and no game data.
