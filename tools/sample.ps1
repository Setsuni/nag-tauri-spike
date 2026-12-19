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
if ( -not $OutDir ) { $OutDir = Join-Path $env:USERPROFILE 'Documents\NagSpike' }
$csvPath = Join-Path $OutDir "$App-$Stamp.csv"
if ( -not ( Test-Path $csvPath ) ) {
    'time,app,mode,load,cpu_percent,memory_mb,gpu_percent,process_count' | Out-File -FilePath $csvPath -Encoding ascii
}


# Returns the host process id and the ids of all its child processes, at any depth.
function Get-TreeIds( [int]$RootPid ) {
    $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId
    $ids = New-Object 'System.Collections.Generic.HashSet[int]'
    [void]$ids.Add( $RootPid )
    $added = $true
    while ( $added ) {
        $added = $false
        foreach ( $p in $all ) {
            if ( $ids.Contains( [int]$p.ParentProcessId ) -and $ids.Add( [int]$p.ProcessId ) ) { $added = $true }
        }
    }
    return [int[]]@( $ids )
}


# Returns a table: process id -> total CPU seconds used so far.
function Get-CpuSeconds( $ids ) {
    $table = @{}
    foreach ( $id in $ids ) {
        $process = Get-Process -Id $id -ErrorAction SilentlyContinue
        if ( $process ) { $table[ $id ] = $process.TotalProcessorTime.TotalSeconds }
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
    $firstAt = Get-Date
    Start-Sleep -Seconds 2
    $secondTimes = Get-CpuSeconds $ids
    $secondAt = Get-Date

    $cpuSeconds = 0.0
    foreach ( $id in $secondTimes.Keys ) {
        if ( $firstTimes.ContainsKey( $id ) ) { $cpuSeconds += $secondTimes[ $id ] - $firstTimes[ $id ] }
    }
    $elapsed = ( $secondAt - $firstAt ).TotalSeconds
    $cpuPercent = ''
    if ( $elapsed -gt 0 ) { $cpuPercent = [math]::Round( 100 * $cpuSeconds / $elapsed, 1 ) }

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
