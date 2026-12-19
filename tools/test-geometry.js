'use strict';
// Run with: node tools/test-geometry.js
// Checks the mark maths for three monitor layouts. A mark must land on its monitor's physical pixels.
const assert = require( 'assert' );
const geometry = require( '../overlay/geometry.js' );

const TOP_EXTRA = 50;

// A window that covers the union of the monitors, 50 px taller at the top.
function windowFor( monitors ) {
    const minX = Math.min( ...monitors.map( ( m ) => m.x ) );
    const minY = Math.min( ...monitors.map( ( m ) => m.y ) );
    const maxX = Math.max( ...monitors.map( ( m ) => m.x + m.width ) );
    const maxY = Math.max( ...monitors.map( ( m ) => m.y + m.height ) );
    return { x: minX, y: minY - TOP_EXTRA, width: maxX - minX, height: maxY - minY + TOP_EXTRA };
}

const layouts = [
    {
        name: 'single 100 %',
        ratios: [ 1 ],
        monitors: [ { index: 1, x: 0, y: 0, width: 1920, height: 1080, scale: 1 } ],
    },
    {
        name: '100 % and 150 % side by side (150 % on the left)',
        ratios: [ 1, 1.5 ],
        monitors: [
            { index: 1, x: 0, y: 0, width: 2560, height: 1440, scale: 1 },
            { index: 2, x: -3840, y: 0, width: 3840, height: 2160, scale: 1.5 },
        ],
    },
    {
        name: '100 % and 150 % side by side (150 % on the right)',
        ratios: [ 1, 1.5 ],
        monitors: [
            { index: 1, x: 0, y: 0, width: 2560, height: 1440, scale: 1 },
            { index: 2, x: 2560, y: -360, width: 3840, height: 2160, scale: 1.5 },
        ],
    },
    {
        name: '125 % laptop below a 100 % monitor',
        ratios: [ 1, 1.25 ],
        monitors: [
            { index: 1, x: 0, y: 0, width: 1920, height: 1080, scale: 1 },
            { index: 2, x: 0, y: 1080, width: 2880, height: 1800, scale: 1.25 },
        ],
    },
];

let checks = 0;
layouts.forEach( ( layoutCase ) => {
    const actual = windowFor( layoutCase.monitors );
    const layout = {
        origin: { x: actual.x, y: actual.y },
        size: { width: actual.width, height: actual.height },
        monitors: layoutCase.monitors,
    };
    assert.ok( geometry.coversAllMonitors( actual, layoutCase.monitors ), layoutCase.name + ': window must cover all' );
    layoutCase.ratios.forEach( ( ratio ) => {
        layoutCase.monitors.forEach( ( monitor ) => {
            const box = geometry.monitorBox( layout, ratio, monitor );
            // Mark position, converted back to physical pixels, must be the monitor's own pixels.
            const back = geometry.cssToPhysical( layout, ratio, box );
            assert.ok( Math.abs( back.x - monitor.x ) < 0.01, layoutCase.name + ' x' );
            assert.ok( Math.abs( back.y - monitor.y ) < 0.01, layoutCase.name + ' y' );
            assert.ok( Math.abs( back.w - monitor.width ) < 0.01, layoutCase.name + ' w' );
            assert.ok( Math.abs( back.h - monitor.height ) < 0.01, layoutCase.name + ' h' );
            assert.ok( geometry.isBoxInsidePage( layout, ratio, box ), layoutCase.name + ': box inside the page' );
            checks += 5;
        } );
    } );
    console.log( 'ok  ' + layoutCase.name );
} );

// A window that is too small (for example the Nag formula on a scaled screen) must be reported.
const small = { x: 0, y: -50, width: 1920, height: 1130 };
assert.ok( !geometry.coversAllMonitors( small, layouts[ 1 ].monitors ), 'small window must not cover' );
console.log( 'ok  a too small window is detected' );
console.log( checks + ' checks passed' );
