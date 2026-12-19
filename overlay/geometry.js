// Position maths for the overlay page. No framework, no host calls, so node can test it.
// Every number from the host is in physical screen pixels. The page works in CSS pixels.
( function ( root ) {

    // Converts a physical screen position to CSS pixels inside the page.
    // The layout origin is the physical position of the overlay window's top-left corner.
    function toCss( layout, ratio, physicalX, physicalY ) {
        return {
            left: ( physicalX - layout.origin.x ) / ratio,
            top: ( physicalY - layout.origin.y ) / ratio,
        };
    }


    // The CSS box of one monitor: the place where its outline and corner marks are drawn.
    function monitorBox( layout, ratio, monitor ) {
        const topLeft = toCss( layout, ratio, monitor.x, monitor.y );
        return {
            left: topLeft.left,
            top: topLeft.top,
            width: monitor.width / ratio,
            height: monitor.height / ratio,
        };
    }


    // Converts a CSS box of the page back to a physical screen rectangle (for the click-through check).
    function cssToPhysical( layout, ratio, box ) {
        return {
            x: layout.origin.x + box.left * ratio,
            y: layout.origin.y + box.top * ratio,
            w: box.width * ratio,
            h: box.height * ratio,
        };
    }


    // True when the real overlay window covers every monitor. Both are in physical pixels.
    function coversAllMonitors( actual, monitors ) {
        return monitors.every( ( monitor ) => actual.x <= monitor.x
            && actual.y <= monitor.y
            && actual.x + actual.width >= monitor.x + monitor.width
            && actual.y + actual.height >= monitor.y + monitor.height );
    }


    // True when the monitor's box lies inside the page (the window). A mark outside it cannot be seen.
    function isBoxInsidePage( layout, ratio, box ) {
        return box.left >= -0.5 && box.top >= -0.5
            && box.left + box.width <= layout.size.width / ratio + 0.5
            && box.top + box.height <= layout.size.height / ratio + 0.5;
    }

    const api = {
        toCss: toCss,
        monitorBox: monitorBox,
        cssToPhysical: cssToPhysical,
        coversAllMonitors: coversAllMonitors,
        isBoxInsidePage: isBoxInsidePage,
    };
    root.SpikeGeometry = api;
    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = api;
    }
} )( typeof window !== 'undefined' ? window : globalThis );
