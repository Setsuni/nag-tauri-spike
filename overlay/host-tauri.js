// Connects the pages to the Tauri host. In Electron, the preload script makes window.spikeHost instead.
( function () {
    if ( window.spikeHost || !window.__TAURI__ ) {
        return;
    }
    const invoke = window.__TAURI__.core.invoke;
    const listen = window.__TAURI__.event.listen;
    window.spikeHost = {
        getMonitors: () => invoke( 'get_monitors' ),
        getState: () => invoke( 'get_state' ),
        setState: ( partial ) => invoke( 'set_state', { mode: partial.mode || null, load: partial.load || null } ),
        setClickThrough: ( isOn ) => invoke( 'set_click_through', { isOn: isOn } ),
        setInteractiveRegions: ( rects ) => invoke( 'set_interactive_regions', { rects: rects } ),
        log: ( record ) => invoke( 'log_record', { record: record } ),
        startRecording: () => invoke( 'start_recording' ),
        stopRecording: () => invoke( 'stop_recording' ),
        saveChecklist: ( data ) => invoke( 'save_checklist', { data: data } ),
        testSound: () => invoke( 'test_sound' ),
        openResults: () => invoke( 'open_results' ),
        quit: () => invoke( 'quit' ),
        onState: ( callback ) => listen( 'spike-state', ( event ) => callback( event.payload ) ),
        onTestSound: ( callback ) => listen( 'spike-test-sound', () => callback() ),
    };
} )();
