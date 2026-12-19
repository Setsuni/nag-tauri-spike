'use strict';
const { contextBridge, ipcRenderer } = require( 'electron' );

// The same object the Tauri host makes with invoke. See overlay/host-tauri.js.
contextBridge.exposeInMainWorld( 'spikeHost', {
    getMonitors: () => ipcRenderer.invoke( 'get_monitors' ),
    getState: () => ipcRenderer.invoke( 'get_state' ),
    setState: ( partial ) => ipcRenderer.invoke( 'set_state', partial ),
    setClickThrough: ( isOn ) => ipcRenderer.invoke( 'set_click_through', isOn ),
    setInteractiveRegions: ( rects ) => ipcRenderer.invoke( 'set_interactive_regions', rects ),
    log: ( record ) => ipcRenderer.invoke( 'log_record', record ),
    startRecording: () => ipcRenderer.invoke( 'start_recording' ),
    stopRecording: () => ipcRenderer.invoke( 'stop_recording' ),
    saveChecklist: ( data ) => ipcRenderer.invoke( 'save_checklist', data ),
    testSound: () => ipcRenderer.invoke( 'test_sound' ),
    openResults: () => ipcRenderer.invoke( 'open_results' ),
    quit: () => ipcRenderer.invoke( 'quit' ),
    onState: ( callback ) => {
        ipcRenderer.on( 'spike-state', ( event, state ) => callback( state ) );
    },
    onTestSound: ( callback ) => {
        ipcRenderer.on( 'spike-test-sound', () => callback() );
    },
} );
