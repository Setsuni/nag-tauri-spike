// Tauri host for the overlay spike. Throwaway code. Fake data only.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl,
    WebviewWindowBuilder, WindowEvent,
};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

/// The measurement script is built into the exe. The app writes it to the results folder.
const SAMPLE_SCRIPT: &str = include_str!("../../../tools/sample.ps1");

/// All windows must use the same WebView2 arguments, or WebView2 refuses to start the second one.
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required";

/// Like Nag: the overlay is 50 px taller at the top.
const TOP_EXTRA: i32 = 50;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Clone, Serialize)]
struct SpikeState {
    mode: String,
    load: String,
    recording: bool,
    app: String,
    runtime: String,
}

/// A rectangle in physical screen pixels.
#[derive(Clone, Deserialize)]
struct Rect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// Every monitor in physical pixels, and the union of them.
#[derive(Clone, PartialEq)]
struct LayoutData {
    monitors: Vec<Value>,
    min_x: i32,
    min_y: i32,
    max_x: i32,
    max_y: i32,
}

impl LayoutData {
    /// Where the overlay must be: x, y, width, height in physical pixels (50 px taller at the top).
    fn target(&self) -> (i32, i32, u32, u32) {
        (
            self.min_x,
            self.min_y - TOP_EXTRA,
            (self.max_x - self.min_x).max(1) as u32,
            (self.max_y - self.min_y + TOP_EXTRA).max(1) as u32,
        )
    }
}

struct Shared {
    state: Mutex<SpikeState>,
    regions: Mutex<Vec<Rect>>,
    sampler: Mutex<Option<Child>>,
    checklists: Mutex<Vec<Value>>,
    results_dir: PathBuf,
    stamp: String,
    layout: Mutex<LayoutData>,
}

fn hidden_powershell(script: &PathBuf, extra: &[String]) -> Command {
    let mut command = Command::new("powershell.exe");
    command.args([
        "-WindowStyle",
        "Hidden",
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
    ]);
    command.arg(script);
    command.args(extra);
    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);
    command
}

fn write_mode_file(shared: &Shared) {
    let state = shared.state.lock().unwrap().clone();
    let _ = fs::write(
        shared.results_dir.join("mode.txt"),
        format!("{},{}", state.mode, state.load),
    );
}

fn build_dps_window(app: &AppHandle) -> Result<(), String> {
    WebviewWindowBuilder::new(app, "dps", WebviewUrl::App("dps.html".into()))
        .title("Nag Spike - DPS panel")
        .inner_size(300.0, 260.0)
        .always_on_top(true)
        .resizable(false)
        .additional_browser_args(BROWSER_ARGS)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Opens or closes the DPS window to match the mode, and tells every window about the state.
fn apply_mode(app: &AppHandle, shared: &Shared) -> Result<(), String> {
    write_mode_file(shared);
    let mode = shared.state.lock().unwrap().mode.clone();
    if mode == "A" {
        if app.get_webview_window("dps").is_none() {
            build_dps_window(app)?;
        }
    } else if let Some(window) = app.get_webview_window("dps") {
        let _ = window.close();
    }
    let state = shared.state.lock().unwrap().clone();
    let _ = app.emit("spike-state", state);
    Ok(())
}

fn shutdown(app: &AppHandle) {
    if let Some(shared) = app.try_state::<Shared>() {
        if let Some(mut child) = shared.sampler.lock().unwrap().take() {
            let _ = child.kill();
        }
    }
    app.exit(0);
}

/// Reads the monitors from Windows (physical pixels). Returns None when there is no answer.
fn read_layout(app: &AppHandle) -> Option<LayoutData> {
    let monitors = app.available_monitors().ok()?;
    if monitors.is_empty() {
        return None;
    }
    let mut layout = LayoutData {
        monitors: Vec::new(),
        min_x: i32::MAX,
        min_y: i32::MAX,
        max_x: i32::MIN,
        max_y: i32::MIN,
    };
    for (index, monitor) in monitors.iter().enumerate() {
        let position = monitor.position();
        let size = monitor.size();
        layout.min_x = layout.min_x.min(position.x);
        layout.min_y = layout.min_y.min(position.y);
        layout.max_x = layout.max_x.max(position.x + size.width as i32);
        layout.max_y = layout.max_y.max(position.y + size.height as i32);
        layout.monitors.push(json!({
            "index": index + 1,
            "x": position.x,
            "y": position.y,
            "width": size.width,
            "height": size.height,
            "scale": monitor.scale_factor(),
        }));
    }
    Some(layout)
}

/// What the page needs, all in physical pixels: every monitor, and where the overlay window really is.
/// The origin is the window's real top-left corner (read back from Windows), not the number we asked for.
/// So a mark that is off its monitor means the window is really misplaced.
fn layout_json(app: &AppHandle) -> Value {
    let shared = app.state::<Shared>();
    let layout = shared.layout.lock().unwrap().clone();
    let (ex, ey, ew, eh) = layout.target();
    let mut actual = (ex, ey, ew as i64, eh as i64);
    if let Some(overlay) = app.get_webview_window("overlay") {
        if let (Ok(position), Ok(size)) = (overlay.inner_position(), overlay.inner_size()) {
            actual = (position.x, position.y, size.width as i64, size.height as i64);
        }
    }
    let covers = layout.monitors.iter().all(|m| {
        let x = m["x"].as_i64().unwrap_or(0);
        let y = m["y"].as_i64().unwrap_or(0);
        let w = m["width"].as_i64().unwrap_or(0);
        let h = m["height"].as_i64().unwrap_or(0);
        (actual.0 as i64) <= x
            && (actual.1 as i64) <= y
            && actual.0 as i64 + actual.2 >= x + w
            && actual.1 as i64 + actual.3 >= y + h
    });
    json!({
        "origin": { "x": actual.0, "y": actual.1 },
        "size": { "width": actual.2, "height": actual.3 },
        "monitors": layout.monitors,
        "expected": { "x": ex, "y": ey, "width": ew, "height": eh },
        "covers_all_monitors": covers,
    })
}

#[tauri::command]
async fn get_monitors(app: AppHandle) -> Result<Value, String> {
    Ok(layout_json(&app))
}

#[tauri::command]
async fn get_state(shared: State<'_, Shared>) -> Result<SpikeState, String> {
    Ok(shared.state.lock().unwrap().clone())
}

#[tauri::command]
async fn set_state(
    app: AppHandle,
    shared: State<'_, Shared>,
    mode: Option<String>,
    load: Option<String>,
) -> Result<SpikeState, String> {
    {
        let mut state = shared.state.lock().unwrap();
        if let Some(mode) = mode {
            state.mode = mode;
        }
        if let Some(load) = load {
            state.load = load;
        }
    }
    apply_mode(&app, &shared)?;
    let state = shared.state.lock().unwrap().clone();
    Ok(state)
}

#[tauri::command]
async fn set_click_through(app: AppHandle, is_on: bool) -> Result<(), String> {
    if let Some(overlay) = app.get_webview_window("overlay") {
        overlay
            .set_ignore_cursor_events(is_on)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn set_interactive_regions(shared: State<'_, Shared>, rects: Vec<Rect>) -> Result<(), String> {
    *shared.regions.lock().unwrap() = rects;
    Ok(())
}

#[tauri::command]
async fn log_record(shared: State<'_, Shared>, record: Value) -> Result<(), String> {
    let state = shared.state.lock().unwrap().clone();
    if !state.recording {
        return Ok(());
    }
    let path = shared
        .results_dir
        .join(format!("tauri-{}-frames.csv", shared.stamp));
    let is_new = !path.exists();
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    if is_new {
        writeln!(file, "time,app,mode,load,fps,slow_frames_over_50ms").map_err(|e| e.to_string())?;
    }
    writeln!(
        file,
        "{},tauri,{},{},{},{}",
        record["time"].as_str().unwrap_or(""),
        state.mode,
        state.load,
        record["fps"],
        record["slow"]
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn start_recording(app: AppHandle, shared: State<'_, Shared>) -> Result<(), String> {
    {
        let mut sampler = shared.sampler.lock().unwrap();
        if sampler.is_some() {
            return Ok(());
        }
        let script = shared.results_dir.join("sample.ps1");
        fs::write(&script, SAMPLE_SCRIPT).map_err(|e| e.to_string())?;
        write_mode_file(&shared);
        let extra = vec![
            "-HostPid".to_string(),
            std::process::id().to_string(),
            "-App".to_string(),
            "tauri".to_string(),
            "-OutDir".to_string(),
            shared.results_dir.to_string_lossy().to_string(),
            "-ModeFile".to_string(),
            shared.results_dir.join("mode.txt").to_string_lossy().to_string(),
            "-Stamp".to_string(),
            shared.stamp.clone(),
        ];
        let child = hidden_powershell(&script, &extra)
            .spawn()
            .map_err(|e| e.to_string())?;
        *sampler = Some(child);
    }
    shared.state.lock().unwrap().recording = true;
    let state = shared.state.lock().unwrap().clone();
    let _ = app.emit("spike-state", state);
    Ok(())
}

#[tauri::command]
async fn stop_recording(app: AppHandle, shared: State<'_, Shared>) -> Result<(), String> {
    if let Some(mut child) = shared.sampler.lock().unwrap().take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    shared.state.lock().unwrap().recording = false;
    let state = shared.state.lock().unwrap().clone();
    let _ = app.emit("spike-state", state);
    Ok(())
}

#[tauri::command]
async fn save_checklist(shared: State<'_, Shared>, data: Value) -> Result<(), String> {
    let state = shared.state.lock().unwrap().clone();
    let mut saves = shared.checklists.lock().unwrap();
    saves.push(json!({
        "time": chrono::Local::now().to_rfc3339(),
        "mode": state.mode,
        "load": state.load,
        "items": data["items"],
        "note": data["note"],
    }));
    let document = json!({ "app": "tauri", "saves": *saves });
    fs::write(
        shared
            .results_dir
            .join(format!("tauri-{}-checklist.json", shared.stamp)),
        serde_json::to_string_pretty(&document).unwrap(),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn test_sound(app: AppHandle) -> Result<(), String> {
    let _ = app.emit("spike-test-sound", ());
    Ok(())
}

#[tauri::command]
async fn open_results(shared: State<'_, Shared>) -> Result<(), String> {
    Command::new("explorer.exe")
        .arg(&shared.results_dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn quit(app: AppHandle) -> Result<(), String> {
    shutdown(&app);
    Ok(())
}

/// Writes system-tauri.json: Windows version, monitors, GPU name, WebView2 version. Nothing personal.
fn write_system_json(app: &AppHandle) {
    let shared = app.state::<Shared>();
    let script = shared.results_dir.join("sample.ps1");
    let mut windows = Value::Null;
    let mut gpu = Value::Null;
    if let Ok(output) = hidden_powershell(&script, &["-InfoOnly".to_string()]).output() {
        if let Ok(info) = serde_json::from_slice::<Value>(&output.stdout) {
            windows = info["windows"].clone();
            gpu = info["gpu"].clone();
        }
    }
    let runtime = shared.state.lock().unwrap().runtime.clone();
    let layout = layout_json(app);
    let document = json!({
        "time": chrono::Local::now().to_rfc3339(),
        "app": "tauri",
        "runtime": runtime,
        "windows": windows,
        "gpu": gpu,
        "monitor_count": layout["monitors"].as_array().map(|m| m.len()).unwrap_or(0),
        "monitors": layout["monitors"],
        "overlay_expected": layout["expected"],
        "overlay_actual": { "x": layout["origin"]["x"], "y": layout["origin"]["y"], "width": layout["size"]["width"], "height": layout["size"]["height"] },
        "overlay_covers_all_monitors": layout["covers_all_monitors"],
    });
    let _ = fs::write(
        shared.results_dir.join("system-tauri.json"),
        serde_json::to_string_pretty(&document).unwrap(),
    );
}

/// Sets the overlay position and size in physical pixels.
fn place_overlay(app: &AppHandle) {
    let shared = app.state::<Shared>();
    let (x, y, width, height) = shared.layout.lock().unwrap().target();
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.set_position(PhysicalPosition::new(x, y));
        let _ = overlay.set_size(PhysicalSize::new(width, height));
    }
}

/// One background loop. 33 ms tick: mode B cursor check. About every 500 ms: mode C switch.
/// About every 1 s: always on top again, like Nag.
fn start_loop(app: AppHandle) {
    std::thread::spawn(move || {
        let mut tick: u64 = 0;
        let mut last_mode = String::new();
        let mut current: Option<bool> = None;
        loop {
            std::thread::sleep(Duration::from_millis(33));
            tick += 1;
            let shared = app.state::<Shared>();
            let mode = shared.state.lock().unwrap().mode.clone();
            let overlay = match app.get_webview_window("overlay") {
                Some(window) => window,
                None => continue,
            };
            if mode != last_mode {
                last_mode = mode.clone();
                current = None;
            }
            if tick % 30 == 0 {
                let _ = overlay.set_always_on_top(true);
                // Same as the Electron host: place again in the first 4 s and when the monitors change.
                let mut changed = false;
                if let Some(fresh) = read_layout(&app) {
                    let mut stored = shared.layout.lock().unwrap();
                    if *stored != fresh {
                        *stored = fresh;
                        changed = true;
                    }
                }
                if changed || tick <= 120 {
                    place_overlay(&app);
                }
            }
            if mode == "B" {
                if let Ok(position) = app.cursor_position() {
                    let regions = shared.regions.lock().unwrap().clone();
                    let inside = regions.iter().any(|r| {
                        position.x >= r.x
                            && position.x < r.x + r.w
                            && position.y >= r.y
                            && position.y < r.y + r.h
                    });
                    let wanted = !inside;
                    if current != Some(wanted) {
                        let _ = overlay.set_ignore_cursor_events(wanted);
                        current = Some(wanted);
                    }
                }
            } else if mode == "C" {
                if tick % 15 == 0 {
                    // Click-through goes off for 50 ms, then on again. Clicks still reach the game.
                    let _ = overlay.set_ignore_cursor_events(false);
                    std::thread::sleep(Duration::from_millis(50));
                    let _ = overlay.set_ignore_cursor_events(true);
                    current = Some(true);
                }
            } else if current != Some(true) {
                let _ = overlay.set_ignore_cursor_events(true);
                current = Some(true);
            }
        }
    });
}

fn main() {
    tauri::Builder::default()
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } = event {
                if window.label() == "control" {
                    shutdown(window.app_handle());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_monitors,
            get_state,
            set_state,
            set_click_through,
            set_interactive_regions,
            log_record,
            start_recording,
            stop_recording,
            save_checklist,
            test_sound,
            open_results,
            quit
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let layout = read_layout(&handle).unwrap_or(LayoutData {
                monitors: Vec::new(),
                min_x: 0,
                min_y: 0,
                max_x: 1280,
                max_y: 720,
            });
            let mut results_dir = handle.path().document_dir()?.join("NagSpike");
            if fs::create_dir_all(&results_dir).is_err() {
                // Documents is read-only or missing: use the temp folder so the app still starts.
                results_dir = std::env::temp_dir().join("NagSpike");
                fs::create_dir_all(&results_dir)?;
            }
            fs::write(results_dir.join("sample.ps1"), SAMPLE_SCRIPT)?;
            let runtime = tauri::webview_version().unwrap_or_else(|_| "unknown".to_string());
            let shared = Shared {
                state: Mutex::new(SpikeState {
                    mode: "A".to_string(),
                    load: "light".to_string(),
                    recording: false,
                    app: "tauri".to_string(),
                    runtime: format!("WebView2 {}", runtime),
                }),
                regions: Mutex::new(Vec::new()),
                sampler: Mutex::new(None),
                checklists: Mutex::new(Vec::new()),
                results_dir,
                stamp: chrono::Local::now().format("%Y%m%d-%H%M%S").to_string(),
                layout: Mutex::new(layout),
            };
            write_mode_file(&shared);
            app.manage(shared);

            let overlay = WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("index.html".into()))
                .title("Nag Spike Overlay")
                .transparent(true)
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .shadow(false)
                .focusable(false)
                .focused(false)
                .visible(false)
                .additional_browser_args(BROWSER_ARGS)
                .build()?;
            place_overlay(&handle);
            overlay.set_ignore_cursor_events(true)?;
            overlay.show()?;
            place_overlay(&handle);

            WebviewWindowBuilder::new(app, "control", WebviewUrl::App("control.html".into()))
                .title("Nag Spike - Control (Tauri)")
                .inner_size(560.0, 820.0)
                .additional_browser_args(BROWSER_ARGS)
                .build()?;
            build_dps_window(&handle)?;

            // Wait until the window has settled on its final place, then write the system description.
            let info_handle = handle.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(6));
                write_system_json(&info_handle);
            });
            start_loop(handle);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the Tauri app");
}
