// The overlay page. Fake data only. The same file runs in the Tauri app and in the Electron app.
( function () {
    const host = window.spikeHost;
    const stage = document.getElementById( 'stage' );
    const TIMER_NAMES = [
        'Soandso - Tash', 'Soandso - Mez', 'Soandso - Slow', 'Soandso - Malo',
        'Soandso - Haste', 'Soandso - Clarity', 'Soandso - Regen', 'Soandso - Shield',
    ];
    const ALERT_TEXTS = [ 'Soandso is MEZZED', 'Tash FADING', 'Incoming: Root', 'Mana low' ];

    let layout = null;
    let state = { mode: 'A', load: 'light', recording: false };
    let primary = null;
    let panel = null;
    let marksElement = null;
    let alertElement = null;
    let timers = [];
    let fctBudget = 0;


    const geometry = window.SpikeGeometry;
    let layoutKey = '';


    // Converts a physical screen position to CSS pixels inside this page.
    function toCss( physicalX, physicalY ) {
        return geometry.toCss( layout, window.devicePixelRatio, physicalX, physicalY );
    }


    function makeElement( className, parent ) {
        const element = document.createElement( 'div' );
        element.className = className;
        parent.appendChild( element );
        return element;
    }


    // Draws the outline, four corner marks and the centre label of every monitor.
    function buildMarks() {
        if ( marksElement ) {
            marksElement.remove();
        }
        marksElement = makeElement( 'marks', stage );
        const ratio = window.devicePixelRatio;
        layout.monitors.forEach( ( monitor ) => {
            const box = geometry.monitorBox( layout, ratio, monitor );
            const topLeft = box;
            const width = box.width;
            const height = box.height;
            const outline = makeElement( 'monitor-outline', marksElement );
            outline.style.left = topLeft.left + 'px';
            outline.style.top = topLeft.top + 'px';
            outline.style.width = width + 'px';
            outline.style.height = height + 'px';
            [ [ 0, 0 ], [ 1, 0 ], [ 0, 1 ], [ 1, 1 ] ].forEach( ( corner ) => {
                const mark = makeElement( 'corner-mark', marksElement );
                mark.style.left = ( topLeft.left + corner[ 0 ] * ( width - 28 ) ) + 'px';
                mark.style.top = ( topLeft.top + corner[ 1 ] * ( height - 28 ) ) + 'px';
            } );
            const label = makeElement( 'monitor-label', marksElement );
            label.textContent = 'Monitor ' + monitor.index + ' - ' + monitor.width + 'x' + monitor.height
                + ' - scale ' + Math.round( monitor.scale * 100 ) + '% - page ratio ' + ratio;
            label.style.left = ( topLeft.left + width / 2 ) + 'px';
            label.style.top = ( topLeft.top + height / 2 ) + 'px';
        } );
    }


    // The monitor that holds the fake timers, alerts and numbers.
    function pickPrimary() {
        primary = layout.monitors.find( ( monitor ) => monitor.x === 0 && monitor.y === 0 ) || layout.monitors[ 0 ];
        const topLeft = toCss( primary.x, primary.y );
        const ratio = window.devicePixelRatio;
        primary.css = {
            left: topLeft.left,
            top: topLeft.top,
            width: primary.width / ratio,
            height: primary.height / ratio,
        };
    }


    function buildTimers() {
        timers.forEach( ( timer ) => timer.element.remove() );
        timers = TIMER_NAMES.map( ( name, index ) => {
            const element = makeElement( 'timer', stage );
            element.style.left = ( primary.css.left + 24 ) + 'px';
            element.style.top = ( primary.css.top + 140 + index * 28 ) + 'px';
            const fill = makeElement( 'timer-fill', element );
            const label = makeElement( 'timer-label', element );
            const nameSpan = document.createElement( 'span' );
            nameSpan.textContent = name;
            const timeSpan = document.createElement( 'span' );
            label.appendChild( nameSpan );
            label.appendChild( timeSpan );
            const total = 20000 + Math.random() * 40000;
            return { element: element, fill: fill, timeSpan: timeSpan, total: total, endsAt: Date.now() + total * Math.random() };
        } );
    }


    function tickTimers() {
        const now = Date.now();
        timers.forEach( ( timer ) => {
            if ( now >= timer.endsAt ) {
                timer.total = 20000 + Math.random() * 40000;
                timer.endsAt = now + timer.total;
            }
            const remaining = timer.endsAt - now;
            timer.fill.style.width = ( 100 * remaining / timer.total ) + '%';
            timer.timeSpan.textContent = Math.ceil( remaining / 1000 ) + 's';
        } );
    }


    function showAlert() {
        if ( !alertElement ) {
            alertElement = makeElement( 'alert-text', stage );
            alertElement.style.left = ( primary.css.left + primary.css.width / 2 ) + 'px';
            alertElement.style.top = ( primary.css.top + 90 ) + 'px';
        }
        alertElement.textContent = ALERT_TEXTS[ Math.floor( Math.random() * ALERT_TEXTS.length ) ];
        alertElement.classList.remove( 'show' );
        void alertElement.offsetWidth;
        alertElement.classList.add( 'show' );
    }


    function spawnFloatingNumber() {
        const element = makeElement( 'fct', stage );
        element.textContent = String( Math.floor( 50 + Math.random() * 2500 ) );
        element.style.left = ( primary.css.left + primary.css.width / 2 + ( Math.random() - 0.5 ) * 320 ) + 'px';
        element.style.top = ( primary.css.top + primary.css.height / 2 + ( Math.random() - 0.5 ) * 120 ) + 'px';
        element.style.setProperty( '--dx', ( ( Math.random() - 0.5 ) * 160 ) + 'px' );
        element.addEventListener( 'animationend', () => element.remove() );
    }


    function tickFloatingNumbers() {
        const perSecond = state.load === 'raid' ? 40 : 5;
        fctBudget += perSecond * 0.05;
        while ( fctBudget >= 1 ) {
            fctBudget -= 1;
            spawnFloatingNumber();
        }
    }


    // Tells the host where the clicks must stop (physical screen pixels).
    function reportRegions() {
        if ( state.mode === 'A' || !panel ) {
            host.setInteractiveRegions( [] );
            return;
        }
        const box = panel.getBoundingClientRect();
        host.setInteractiveRegions( [ geometry.cssToPhysical( layout, window.devicePixelRatio, box ) ] );
    }


    function applyState( newState ) {
        state = newState;
        if ( panel ) {
            panel.style.display = state.mode === 'A' ? 'none' : 'block';
        }
        reportRegions();
    }


    // A short beep made in memory. No sound file in the repository.
    function makeBeepUrl() {
        const sampleRate = 22050;
        const count = Math.floor( sampleRate * 0.35 );
        const buffer = new ArrayBuffer( 44 + count * 2 );
        const view = new DataView( buffer );
        const writeText = ( offset, text ) => {
            for ( let i = 0; i < text.length; i++ ) {
                view.setUint8( offset + i, text.charCodeAt( i ) );
            }
        };
        writeText( 0, 'RIFF' );
        view.setUint32( 4, 36 + count * 2, true );
        writeText( 8, 'WAVEfmt ' );
        view.setUint32( 16, 16, true );
        view.setUint16( 20, 1, true );
        view.setUint16( 22, 1, true );
        view.setUint32( 24, sampleRate, true );
        view.setUint32( 28, sampleRate * 2, true );
        view.setUint16( 32, 2, true );
        view.setUint16( 34, 16, true );
        writeText( 36, 'data' );
        view.setUint32( 40, count * 2, true );
        for ( let i = 0; i < count; i++ ) {
            const fade = Math.min( 1, ( count - i ) / 2000 );
            view.setInt16( 44 + i * 2, Math.sin( 2 * Math.PI * 880 * i / sampleRate ) * 12000 * fade, true );
        }
        return URL.createObjectURL( new Blob( [ buffer ], { type: 'audio/wav' } ) );
    }
    const beepUrl = makeBeepUrl();


    function speak( text ) {
        if ( window.speechSynthesis ) {
            window.speechSynthesis.speak( new SpeechSynthesisUtterance( text ) );
        }
    }


    function playTestSound() {
        new Audio( beepUrl ).play().catch( () => {} );
        speak( 'Spike test' );
    }


    // Counts frames and logs the frame rate every 5 s.
    function startFrameLogging() {
        let frames = 0;
        let slowFrames = 0;
        let last = performance.now();
        let windowStart = last;
        function onFrame( now ) {
            frames++;
            if ( now - last > 50 ) {
                slowFrames++;
            }
            last = now;
            if ( now - windowStart >= 5000 ) {
                host.log( {
                    kind: 'frames',
                    time: new Date().toISOString(),
                    fps: Math.round( 10 * frames * 1000 / ( now - windowStart ) ) / 10,
                    slow: slowFrames,
                } );
                frames = 0;
                slowFrames = 0;
                windowStart = now;
            }
            requestAnimationFrame( onFrame );
        }
        requestAnimationFrame( onFrame );
    }


    function build() {
        pickPrimary();
        buildMarks();
        buildTimers();
        if ( alertElement ) {
            alertElement.remove();
            alertElement = null;
        }
        if ( !panel ) {
            panel = createDpsPanel( stage );
        }
        panel.style.left = ( primary.css.left + primary.css.width - 300 ) + 'px';
        panel.style.top = ( primary.css.top + primary.css.height - 320 ) + 'px';
        panel.style.display = state.mode === 'A' ? 'none' : 'block';
        reportRegions();
    }


    // Asks the host for the real window position and the monitors. Rebuilds only when something changed
    // (a monitor was unplugged, the window moved, the scale changed).
    async function refreshLayout() {
        const fresh = await host.getMonitors();
        const key = JSON.stringify( [ fresh.origin, fresh.size, fresh.monitors, window.devicePixelRatio ] );
        if ( key === layoutKey ) {
            return;
        }
        layoutKey = key;
        layout = fresh;
        build();
    }


    async function start() {
        state = await host.getState();
        await refreshLayout();
        host.onState( applyState );
        host.onTestSound( playTestSound );
        window.addEventListener( 'resize', () => {
            refreshLayout();
        } );
        setInterval( refreshLayout, 2000 );
        setInterval( tickTimers, 250 );
        setInterval( showAlert, 6000 );
        setInterval( tickFloatingNumbers, 50 );
        setInterval( reportRegions, 1000 );
        setInterval( () => speak( 'Spike automatic voice line' ), 5 * 60 * 1000 );
        startFrameLogging();
        showAlert();
    }

    start();
} )();
