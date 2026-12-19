'use strict';
// Electron host for the overlay spike. Throwaway code. Fake data only.
const { app, BrowserWindow, ipcMain, screen, shell } = require( 'electron' );
const path = require( 'path' );
const fs = require( 'fs' );
const { spawn, execFile } = require( 'child_process' );

app.commandLine.appendSwitch( 'autoplay-policy', 'no-user-gesture-required' );

// Like Nag: the overlay is 50 px taller at the top.
const TOP_EXTRA = 50;
const overlayDirectory = app.isPackaged
    ? path.join( process.resourcesPath, 'overlay' )
    : path.join( __dirname, '..', 'overlay' );
const sampleScriptSource = app.isPackaged
    ? path.join( process.resourcesPath, 'sample.ps1' )
    : path.join( __dirname, '..', 'tools', 'sample.ps1' );

let resultsDirectory = '';
let stamp = '';
let overlayWindow = null;
let controlWindow = null;
let dpsWindow = null;
let sampler = null;
let regions = [];
let checklists = [];
let nagBounds = null;
let lastNagBoundsKey = '';
let startedAt = Date.now();
let state = {
    mode: 'A',
    load: 'light',
    recording: false,
    app: 'electron',
    runtime: 'Electron ' + process.versions.electron + ', Chromium ' + process.versions.chrome,
};


function pad( number ) {
    return String( number ).padStart( 2, '0' );
}


function makeStamp() {
    const now = new Date();
    return '' + now.getFullYear() + pad( now.getMonth() + 1 ) + pad( now.getDate() )
        + '-' + pad( now.getHours() ) + pad( now.getMinutes() ) + pad( now.getSeconds() );
}


// Nag's bounds formula, copied as it is: display bounds x scale factor, 50 px taller at the top.
// Electron reads these numbers as device-independent pixels (DIP), so on scaled screens the real
// window can differ from the monitors. That is part of what the spike measures.
function computeNagBounds() {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    screen.getAllDisplays().forEach( ( display ) => {
        const scale = display.scaleFactor;
        minX = Math.min( minX, display.bounds.x * scale );
        minY = Math.min( minY, display.bounds.y * scale );
        maxX = Math.max( maxX, ( display.bounds.x + display.bounds.width ) * scale );
        maxY = Math.max( maxY, ( display.bounds.y + display.bounds.height ) * scale );
    } );
    return {
        x: Math.round( minX ),
        y: Math.round( minY ) - TOP_EXTRA,
        width: Math.round( maxX - minX ),
        height: Math.round( maxY - minY ) + TOP_EXTRA,
    };
}


// What the page needs, all in physical pixels: every monitor, and where the overlay window really is.
// The origin is the window's real top-left corner (read back from Windows), not the number we asked for.
// So a mark that is off its monitor means the window is really misplaced.
function computeLayout() {
    const monitors = screen.getAllDisplays().map( ( display, index ) => {
        const physical = screen.dipToScreenRect( null, display.bounds );
        return {
            index: index + 1,
            x: physical.x,
            y: physical.y,
            width: physical.width,
            height: physical.height,
            scale: display.scaleFactor,
        };
    } );
    const minX = Math.min( ...monitors.map( ( m ) => m.x ) );
    const minY = Math.min( ...monitors.map( ( m ) => m.y ) );
    const maxX = Math.max( ...monitors.map( ( m ) => m.x + m.width ) );
    const maxY = Math.max( ...monitors.map( ( m ) => m.y + m.height ) );
    const expected = { x: minX, y: minY - TOP_EXTRA, width: maxX - minX, height: maxY - minY + TOP_EXTRA };
    let actual = expected;
    if ( overlayWindow && !overlayWindow.isDestroyed() ) {
        const real = screen.dipToScreenRect( overlayWindow, overlayWindow.getBounds() );
        actual = { x: real.x, y: real.y, width: real.width, height: real.height };
    }
    return {
        origin: { x: actual.x, y: actual.y },
        size: { width: actual.width, height: actual.height },
        monitors: monitors,
        expected: expected,
        covers_all_monitors: monitors.every( ( m ) => actual.x <= m.x && actual.y <= m.y
            && actual.x + actual.width >= m.x + m.width && actual.y + actual.height >= m.y + m.height ),
    };
}


// Sets the overlay bounds from Nag's formula. Done again in the first seconds and when the monitors change.
function applyNagBounds() {
    nagBounds = computeNagBounds();
    lastNagBoundsKey = JSON.stringify( nagBounds );
    overlayWindow.setBounds( nagBounds );
}


function writeModeFile() {
    fs.writeFileSync( path.join( resultsDirectory, 'mode.txt' ), state.mode + ',' + state.load );
}


function broadcastState() {
    BrowserWindow.getAllWindows().forEach( ( window ) => window.webContents.send( 'spike-state', state ) );
}


function createWindow( file, options ) {
    const window = new BrowserWindow( Object.assign( {
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            preload: path.join( __dirname, 'preload.js' ),
        },
    }, options ) );
    window.setMenuBarVisibility( false );
    window.loadFile( path.join( overlayDirectory, file ) );
    return window;
}


// Nag's overlay window options, copied as they are.
function createOverlayWindow() {
    nagBounds = computeNagBounds();
    overlayWindow = createWindow( 'index.html', {
        x: nagBounds.x,
        y: nagBounds.y,
        width: nagBounds.width,
        height: nagBounds.height,
        transparent: true,
        frame: false,
        resizable: false,
        movable: false,
        skipTaskbar: true,
        enableLargerThanScreen: true,
        show: false,
    } );
    overlayWindow.setIgnoreMouseEvents( true, { forward: false } );
    overlayWindow.setAlwaysOnTop( true, 'screen-saver' );
    overlayWindow.setVisibleOnAllWorkspaces( true );
    overlayWindow.setFullScreenable( false );
    applyNagBounds();
    overlayWindow.showInactive();
}


function applyMode() {
    writeModeFile();
    if ( state.mode === 'A' ) {
        if ( !dpsWindow || dpsWindow.isDestroyed() ) {
            dpsWindow = createWindow( 'dps.html', { width: 300, height: 260, alwaysOnTop: true, resizable: false } );
            dpsWindow.setTitle( 'Nag Spike - DPS panel' );
        }
    } else if ( dpsWindow && !dpsWindow.isDestroyed() ) {
        dpsWindow.close();
    }
    broadcastState();
}


// One loop each: always on top (1 s), mode B cursor check (33 ms), mode C switch (500 ms).
function startLoops() {
    let current = null;
    let lastMode = '';
    setInterval( () => {
        overlayWindow.setAlwaysOnTop( true, 'screen-saver' );
        overlayWindow.setVisibleOnAllWorkspaces( true );
        // Same as the Tauri host: place again in the first 4 s and when the monitors change.
        const wanted = JSON.stringify( computeNagBounds() );
        if ( wanted !== lastNagBoundsKey || Date.now() - startedAt < 4000 ) {
            applyNagBounds();
        }
    }, 1000 );
    setInterval( () => {
        if ( state.mode !== lastMode ) {
            lastMode = state.mode;
            current = null;
        }
        if ( state.mode === 'B' ) {
            const point = screen.dipToScreenPoint( screen.getCursorScreenPoint() );
            const inside = regions.some( ( r ) => point.x >= r.x && point.x < r.x + r.w && point.y >= r.y && point.y < r.y + r.h );
            const wanted = !inside;
            if ( current !== wanted ) {
                overlayWindow.setIgnoreMouseEvents( wanted, { forward: false } );
                current = wanted;
            }
        } else if ( state.mode === 'A' && current !== true ) {
            overlayWindow.setIgnoreMouseEvents( true, { forward: false } );
            current = true;
        }
    }, 33 );
    setInterval( () => {
        if ( state.mode === 'C' ) {
            // Click-through goes off for 50 ms, then on again. Clicks still reach the game.
            overlayWindow.setIgnoreMouseEvents( false );
            setTimeout( () => overlayWindow.setIgnoreMouseEvents( true, { forward: false } ), 50 );
            current = true;
        }
    }, 500 );
}


function startRecording() {
    if ( sampler ) {
        return;
    }
    const script = path.join( resultsDirectory, 'sample.ps1' );
    fs.copyFileSync( sampleScriptSource, script );
    writeModeFile();
    sampler = spawn( 'powershell.exe', [
        '-WindowStyle', 'Hidden', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script,
        '-HostPid', String( process.pid ), '-App', 'electron', '-OutDir', resultsDirectory,
        '-ModeFile', path.join( resultsDirectory, 'mode.txt' ), '-Stamp', stamp,
    ], { windowsHide: true, stdio: 'ignore' } );
    state.recording = true;
    broadcastState();
}


function stopRecording() {
    if ( sampler ) {
        sampler.kill();
        sampler = null;
    }
    state.recording = false;
    broadcastState();
}


function writeSystemJson() {
    const layout = computeLayout();
    const script = path.join( resultsDirectory, 'sample.ps1' );
    execFile( 'powershell.exe', [ '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-InfoOnly' ],
        { windowsHide: true }, ( error, stdout ) => {
            let info = {};
            try {
                info = JSON.parse( stdout );
            } catch ( parseError ) {
                info = {};
            }
            const document = {
                time: new Date().toISOString(),
                app: 'electron',
                runtime: state.runtime,
                windows: info.windows || null,
                gpu: info.gpu || null,
                monitor_count: layout.monitors.length,
                monitors: layout.monitors,
                overlay_expected: layout.expected,
                overlay_actual: { x: layout.origin.x, y: layout.origin.y, width: layout.size.width, height: layout.size.height },
                overlay_asked_for: nagBounds,
                overlay_covers_all_monitors: layout.covers_all_monitors,
            };
            fs.writeFileSync( path.join( resultsDirectory, 'system-electron.json' ), JSON.stringify( document, null, 2 ) );
        } );
}


function registerCommands() {
    ipcMain.handle( 'get_monitors', () => computeLayout() );
    ipcMain.handle( 'get_state', () => state );
    ipcMain.handle( 'set_state', ( event, partial ) => {
        if ( partial && partial.mode ) {
            state.mode = partial.mode;
        }
        if ( partial && partial.load ) {
            state.load = partial.load;
        }
        applyMode();
        return state;
    } );
    ipcMain.handle( 'set_click_through', ( event, isOn ) => {
        overlayWindow.setIgnoreMouseEvents( isOn, { forward: false } );
    } );
    ipcMain.handle( 'set_interactive_regions', ( event, rects ) => {
        regions = rects;
    } );
    ipcMain.handle( 'log_record', ( event, record ) => {
        if ( !state.recording ) {
            return;
        }
        const file = path.join( resultsDirectory, 'electron-' + stamp + '-frames.csv' );
        if ( !fs.existsSync( file ) ) {
            fs.writeFileSync( file, 'time,app,mode,load,fps,slow_frames_over_50ms\n' );
        }
        fs.appendFileSync( file, [ record.time, 'electron', state.mode, state.load, record.fps, record.slow ].join( ',' ) + '\n' );
    } );
    ipcMain.handle( 'start_recording', () => startRecording() );
    ipcMain.handle( 'stop_recording', () => stopRecording() );
    ipcMain.handle( 'save_checklist', ( event, data ) => {
        checklists.push( {
            time: new Date().toISOString(),
            mode: state.mode,
            load: state.load,
            items: data.items,
            note: data.note,
        } );
        fs.writeFileSync( path.join( resultsDirectory, 'electron-' + stamp + '-checklist.json' ),
            JSON.stringify( { app: 'electron', saves: checklists }, null, 2 ) );
    } );
    ipcMain.handle( 'test_sound', () => {
        overlayWindow.webContents.send( 'spike-test-sound' );
    } );
    ipcMain.handle( 'open_results', () => shell.openPath( resultsDirectory ) );
    ipcMain.handle( 'quit', () => app.quit() );
}


app.whenReady().then( () => {
    resultsDirectory = path.join( app.getPath( 'documents' ), 'NagSpike' );
    try {
        fs.mkdirSync( resultsDirectory, { recursive: true } );
    } catch ( error ) {
        // Documents is read-only or missing: use the temp folder so the app still starts.
        resultsDirectory = path.join( app.getPath( 'temp' ), 'NagSpike' );
        fs.mkdirSync( resultsDirectory, { recursive: true } );
    }
    stamp = makeStamp();
    fs.copyFileSync( sampleScriptSource, path.join( resultsDirectory, 'sample.ps1' ) );
    writeModeFile();
    registerCommands();
    createOverlayWindow();
    controlWindow = createWindow( 'control.html', { width: 580, height: 860, title: 'Nag Spike - Control (Electron)' } );
    controlWindow.on( 'closed', () => app.quit() );
    applyMode();
    // Wait until the window has settled on its final place, then write the system description.
    setTimeout( writeSystemJson, 6000 );
    startLoops();
} );


app.on( 'before-quit', () => {
    if ( sampler ) {
        sampler.kill();
        sampler = null;
    }
} );
