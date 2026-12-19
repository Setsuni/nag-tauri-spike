// The control window. It sets the mode and the load, records, and saves the checklist.
( function () {
    const host = window.spikeHost;
    const CHECKLIST = [
        [ 'never-black', 'The overlay was never black.' ],
        [ 'positions', 'The marks are in the right place on every monitor (four corners and the centre label).' ],
        [ 'on-top-windowed', 'The overlay stays on top of EverQuest in windowed mode.' ],
        [ 'on-top-fullscreen', 'The overlay stays on top of EverQuest in full-screen windowed mode.' ],
        [ 'clicks-through', 'Clicks reach EverQuest through the overlay.' ],
        [ 'dps-clicks', 'The DPS panel takes clicks.' ],
        [ 'beep', 'I heard the beep.' ],
        [ 'voice', 'I heard the voice.' ],
    ];

    const statusElement = document.getElementById( 'status' );
    const recordingStatus = document.getElementById( 'recording-status' );
    const checklistElement = document.getElementById( 'checklist' );
    let state = { mode: 'A', load: 'light', recording: false, app: '', runtime: '' };
    let monitorCount = 0;


    function showState() {
        document.querySelectorAll( 'input[name=mode]' ).forEach( ( input ) => {
            input.checked = input.value === state.mode;
        } );
        document.querySelectorAll( 'input[name=load]' ).forEach( ( input ) => {
            input.checked = input.value === state.load;
        } );
        statusElement.textContent = 'App: ' + state.app + '\nRuntime: ' + state.runtime + '\nMonitors: ' + monitorCount;
        recordingStatus.textContent = state.recording ? 'RECORDING' : 'Not recording.';
        recordingStatus.className = state.recording ? 'on' : '';
    }


    function buildChecklist() {
        CHECKLIST.forEach( ( item ) => {
            const label = document.createElement( 'label' );
            const box = document.createElement( 'input' );
            box.type = 'checkbox';
            box.dataset.id = item[ 0 ];
            label.appendChild( box );
            label.appendChild( document.createTextNode( ' ' + item[ 1 ] ) );
            checklistElement.appendChild( label );
        } );
    }


    async function start() {
        buildChecklist();
        state = await host.getState();
        const layout = await host.getMonitors();
        monitorCount = layout.monitors.length;
        showState();
        host.onState( ( newState ) => {
            state = newState;
            showState();
        } );
        document.querySelectorAll( 'input[name=mode]' ).forEach( ( input ) => {
            input.addEventListener( 'change', () => host.setState( { mode: input.value } ) );
        } );
        document.querySelectorAll( 'input[name=load]' ).forEach( ( input ) => {
            input.addEventListener( 'change', () => host.setState( { load: input.value } ) );
        } );
        document.getElementById( 'start-recording' ).addEventListener( 'click', () => host.startRecording() );
        document.getElementById( 'stop-recording' ).addEventListener( 'click', () => host.stopRecording() );
        document.getElementById( 'test-sound' ).addEventListener( 'click', () => host.testSound() );
        document.getElementById( 'open-results' ).addEventListener( 'click', () => host.openResults() );
        document.getElementById( 'quit' ).addEventListener( 'click', () => host.quit() );
        document.getElementById( 'save-checklist' ).addEventListener( 'click', async () => {
            const items = {};
            checklistElement.querySelectorAll( 'input' ).forEach( ( box ) => {
                items[ box.dataset.id ] = box.checked;
            } );
            await host.saveChecklist( { items: items, note: document.getElementById( 'note' ).value } );
            document.getElementById( 'save-status' ).textContent = 'Saved at ' + new Date().toLocaleTimeString();
        } );
    }

    start();
} )();
