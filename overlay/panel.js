// The fake DPS panel. It takes clicks. The overlay and the small DPS window both use it.
function createDpsPanel( parent ) {
    const names = [ 'Soandso', 'Otherguy', 'Tankfake', 'Healfake' ];
    const totals = names.map( () => 1000 + Math.random() * 4000 );
    let sortByName = false;

    const panel = document.createElement( 'div' );
    panel.className = 'dps-panel';
    const title = document.createElement( 'div' );
    title.className = 'dps-title';
    title.textContent = 'DPS meter (fake data)';
    const list = document.createElement( 'div' );
    list.className = 'dps-list';
    const buttons = document.createElement( 'div' );
    buttons.className = 'dps-buttons';
    const hitButton = document.createElement( 'button' );
    hitButton.textContent = 'Add hit';
    const sortButton = document.createElement( 'button' );
    sortButton.textContent = 'Sort: DPS';
    buttons.appendChild( hitButton );
    buttons.appendChild( sortButton );
    panel.appendChild( title );
    panel.appendChild( list );
    panel.appendChild( buttons );
    parent.appendChild( panel );

    function render() {
        const rows = names.map( ( name, index ) => ( { name: name, value: totals[ index ] } ) );
        if ( sortByName ) {
            rows.sort( ( a, b ) => a.name.localeCompare( b.name ) );
        } else {
            rows.sort( ( a, b ) => b.value - a.value );
        }
        list.textContent = '';
        rows.forEach( ( row ) => {
            const line = document.createElement( 'div' );
            line.className = 'dps-row';
            line.textContent = row.name + '  ' + row.value.toFixed( 1 );
            list.appendChild( line );
        } );
    }

    hitButton.addEventListener( 'click', () => {
        totals[ 0 ] += 500;
        render();
    } );
    sortButton.addEventListener( 'click', () => {
        sortByName = !sortByName;
        sortButton.textContent = sortByName ? 'Sort: name' : 'Sort: DPS';
        render();
    } );
    setInterval( () => {
        totals.forEach( ( value, index ) => {
            totals[ index ] = value + Math.random() * 120;
        } );
        render();
    }, 1000 );
    render();
    return panel;
}
