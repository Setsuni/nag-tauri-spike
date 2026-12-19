# Measures the CPU, memory and GPU use of one app (and all its child processes).
# Started by the host app while it records. It stops when the host process is gone.
param(
    [int]$HostPid = 0,
    [string]$App = 'unknown',
    [string]$OutDir = '',
    [string]$ModeFile = '',
    [string]$Stamp = '',
    [switch]$InfoOnly
)

$ErrorActionPreference = 'SilentlyContinue'

# -InfoOnly: print the Windows version and the GPU names as JSON, then stop.
if ( $InfoOnly ) {
    $os = Get-CimInstance Win32_OperatingSystem
    $gpuNames = @( Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name } )
    $info = [ordered]@{
        windows = "$( $os.Caption ) $( $os.Version )"
        gpu     = $gpuNames
    }
    $info | ConvertTo-Json -Compress
    exit 0
}

if ( -not $Stamp ) { $Stamp = Get-Date -Format 'yyyyMMdd-HHmmss' }
if ( -not $OutDir ) { $OutDir = Join-Path ( [Environment]::GetFolderPath( 'MyDocuments' ) ) 'NagSpike' }
$csvPath = Join-Path $OutDir "$App-$Stamp.csv"
if ( -not ( Test-Path $csvPath ) ) {
    'time,app,mode,load,cpu_percent,memory_mb,gpu_percent,process_count' | Out-File -FilePath $csvPath -Encoding ascii
}


# Returns the host process id and the ids of all its child processes, at any depth.
# Skipped, with everything below them: this script itself (and its console), the other
# sample.ps1 run (-InfoOnly), and explorer.exe (started by "Open results folder"). They are not the app,
# and counting them would add the same extra load to both apps, which would distort the comparison.
function Get-TreeIds( [int]$RootPid ) {
    $all = @( Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine )
    $children = @{}
    foreach ( $p in $all ) {
        $parent = [int]$p.ParentProcessId
        if ( -not $children.ContainsKey( $parent ) ) { $children[ $parent ] = New-Object System.Collections.ArrayList }
        [void]$children[ $parent ].Add( $p )
    }
    $ids = New-Object 'System.Collections.Generic.HashSet[int]'
    [void]$ids.Add( $RootPid )
    $queue = New-Object System.Collections.Generic.Queue[int]
    $queue.Enqueue( $RootPid )
    while ( $queue.Count -gt 0 ) {
        $current = $queue.Dequeue()
        if ( -not $children.ContainsKey( $current ) ) { continue }
        foreach ( $child in $children[ $current ] ) {
            $childId = [int]$child.ProcessId
            if ( $childId -eq $PID -or $childId -eq $RootPid ) { continue }
            if ( $child.Name -eq 'explorer.exe' ) { continue }
            if ( $child.CommandLine -and $child.CommandLine -like '*sample.ps1*' ) { continue }
            if ( $ids.Add( $childId ) ) { $queue.Enqueue( $childId ) }
        }
    }
    return [int[]]@( $ids )
}


# Returns a table: process id -> @( total CPU seconds so far, time of the reading in seconds ).
# Each process has its own reading time, because reading many processes takes a moment.
$clock = [System.Diagnostics.Stopwatch]::StartNew()
function Get-CpuSeconds( $ids ) {
    $table = @{}
    foreach ( $id in $ids ) {
        $process = Get-Process -Id $id -ErrorAction SilentlyContinue
        if ( $process ) {
            $cpu = $process.TotalProcessorTime.TotalSeconds
            $table[ $id ] = @( $cpu, $clock.Elapsed.TotalSeconds )
        }
    }
    return $table
}


# Returns the summed GPU use (percent) of the given processes. Returns '' when the counters are missing.
function Get-GpuPercent( $ids ) {
    $sum = 0.0
    try {
        $samples = ( Get-Counter '\GPU Engine(*)\Utilization Percentage' -ErrorAction Stop ).CounterSamples
        foreach ( $sample in $samples ) {
            if ( $sample.InstanceName -match '^pid_(\d+)_' -and $ids -contains [int]$Matches[ 1 ] ) { $sum += $sample.CookedValue }
        }
        return [math]::Round( $sum, 1 )
    } catch { }
    try {
        # Fallback that does not depend on the Windows language.
        $rows = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction Stop
        foreach ( $row in $rows ) {
            if ( $row.Name -match '^pid_(\d+)_' -and $ids -contains [int]$Matches[ 1 ] ) { $sum += $row.UtilizationPercentage }
        }
        return [math]::Round( $sum, 1 )
    } catch { }
    return ''
}


while ( Get-Process -Id $HostPid -ErrorAction SilentlyContinue ) {
    $ids = @( Get-TreeIds $HostPid )
    $firstTimes = Get-CpuSeconds $ids
    Start-Sleep -Seconds 2
    # Look again: a process that started in these 2 s is counted from its start (its first reading is 0).
    $ids = @( Get-TreeIds $HostPid )
    $secondTimes = Get-CpuSeconds $ids

    # Total CPU seconds used in the interval. 100 % = one core fully busy.
    # A process that ended between the readings is left out (its last seconds are unknown).
    $cpuSeconds = 0.0
    foreach ( $id in $secondTimes.Keys ) {
        if ( $firstTimes.ContainsKey( $id ) ) {
            $elapsed = $secondTimes[ $id ][ 1 ] - $firstTimes[ $id ][ 1 ]
            if ( $elapsed -gt 0 ) {
                # Scale to a 2 s interval, so every process has the same weight in time.
                $cpuSeconds += ( $secondTimes[ $id ][ 0 ] - $firstTimes[ $id ][ 0 ] ) / $elapsed
            }
        } else {
            $cpuSeconds += $secondTimes[ $id ][ 0 ] / 2.0
        }
    }
    # $cpuSeconds now holds the sum of ( CPU seconds per wall second ), the load in cores.
    $cpuPercent = [math]::Round( 100 * $cpuSeconds, 1 )

    $memoryBytes = 0
    foreach ( $id in $ids ) {
        $process = Get-Process -Id $id -ErrorAction SilentlyContinue
        if ( $process ) { $memoryBytes += $process.WorkingSet64 }
    }
    $memoryMb = [math]::Round( $memoryBytes / 1MB, 1 )

    $gpuPercent = Get-GpuPercent $ids

    $mode = ''
    $load = ''
    if ( $ModeFile -and ( Test-Path $ModeFile ) ) {
        $parts = ( Get-Content $ModeFile -Raw ).Trim().Split( ',' )
        if ( $parts.Length -ge 2 ) { $mode = $parts[ 0 ]; $load = $parts[ 1 ] }
    }

    $row = '{0},{1},{2},{3},{4},{5},{6},{7}' -f ( Get-Date -Format 's' ), $App, $mode, $load, $cpuPercent, $memoryMb, $gpuPercent, $ids.Count
    Add-Content -Path $csvPath -Value $row -Encoding ascii
    Start-Sleep -Seconds 2
}
