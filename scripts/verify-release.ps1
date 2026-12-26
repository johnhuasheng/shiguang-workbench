param([string]$Version, [switch]$UpdateChecksums)
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$taskPackage = Get-Content -LiteralPath (Join-Path $taskRoot 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if (!$Version) { $Version = $taskPackage.version }
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid version.' }
$taskName = "拾光工作台-v$Version-Windows-x64"
$taskBundle = Join-Path $taskRoot ("release/" + $taskName)
$taskZipPath = $taskBundle + '.zip'
$taskOutput = Join-Path $taskRoot ("tests/output/v$Version")
$taskApp = Get-Content -LiteralPath (Join-Path $taskBundle 'resources/app/package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($taskApp.version -ne $Version -or $taskApp.main -ne 'dist-electron/main.cjs') { throw 'Application manifest mismatch.' }
$taskEntries = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
$taskRecords = [Collections.Generic.List[object]]::new()
$taskSources = [Collections.Generic.List[object]]::new()
Add-Type -AssemblyName System.IO.Compression.FileSystem
$taskZip = [IO.Compression.ZipFile]::OpenRead($taskZipPath)
try {
    foreach ($taskEntry in $taskZip.Entries) {
        $taskNormalized = $taskEntry.FullName.Replace('\', '/')
        if ($taskNormalized.EndsWith('/')) { continue }
        $taskPrefix = $taskName + '/'
        if (!$taskNormalized.StartsWith($taskPrefix, [StringComparison]::Ordinal)) { throw 'Unexpected ZIP root.' }
        $taskRelative = $taskNormalized.Substring($taskPrefix.Length)
        $taskDisk = [IO.Path]::GetFullPath((Join-Path $taskBundle $taskRelative))
        if (!$taskDisk.StartsWith($taskBundle + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'ZIP path outside release folder.' }
        if (!$taskEntries.Add($taskRelative)) { throw "Duplicate ZIP entry: $taskRelative" }
        if (!(Test-Path -LiteralPath $taskDisk -PathType Leaf)) { throw "Missing file: $taskRelative" }
        $taskStream = $taskEntry.Open()
        $taskHasher = [Security.Cryptography.SHA256]::Create()
        try { $taskDigest = [BitConverter]::ToString($taskHasher.ComputeHash($taskStream)).Replace('-', '') }
        finally { $taskStream.Dispose(); $taskHasher.Dispose() }
        $taskDiskHash = (Get-FileHash -LiteralPath $taskDisk -Algorithm SHA256).Hash
        if ($taskDigest -ne $taskDiskHash) { throw "ZIP file differs: $taskRelative" }
        $taskRecords.Add([PSCustomObject]@{ File = $taskRelative; SHA256 = $taskDigest; Matches = $true })
        $taskSourceRelative = $null
        foreach ($taskFolder in @('dist/', 'dist-electron/', 'assets/')) {
            if ($taskRelative.StartsWith('resources/app/' + $taskFolder, [StringComparison]::Ordinal)) {
                $taskSourceRelative = $taskRelative.Substring('resources/app/'.Length)
            }
        }
        if ($taskSourceRelative -and $taskPackage.version -eq $Version) {
            $taskSourceHash = (Get-FileHash -LiteralPath (Join-Path $taskRoot $taskSourceRelative) -Algorithm SHA256).Hash
            if ($taskSourceHash -ne $taskDiskHash) { throw "Build file differs: $taskSourceRelative" }
            $taskSources.Add([PSCustomObject]@{ File = $taskSourceRelative; SHA256 = $taskSourceHash; Matches = $true })
        }
    }
} finally { $taskZip.Dispose() }
$taskQueue = [Collections.Generic.Queue[string]]::new()
$taskQueue.Enqueue($taskBundle)
$taskDiskCount = 0
while ($taskQueue.Count) {
    foreach ($taskItem in (Get-ChildItem -LiteralPath $taskQueue.Dequeue() -Force)) {
        if ($taskItem.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Release folder contains a link.' }
        if ($taskItem.PSIsContainer) { $taskQueue.Enqueue($taskItem.FullName); continue }
        $taskRelative = $taskItem.FullName.Substring($taskBundle.Length + 1).Replace('\', '/')
        if (!$taskEntries.Contains($taskRelative)) { throw "Unarchived release file: $taskRelative" }
        $taskDiskCount++
    }
}
if ($taskDiskCount -ne $taskRecords.Count) { throw 'Release file count mismatch.' }
$taskReports = @()
if (Test-Path -LiteralPath $taskOutput) {
    foreach ($taskFile in (Get-ChildItem -LiteralPath $taskOutput -Filter '*report.json')) {
        $taskReport = Get-Content -LiteralPath $taskFile.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
        if (!$taskReport.bundle -or $taskReport.bundle -ne $taskBundle) { continue }
        $taskChecks = @($taskReport.checks | Where-Object { $null -ne $_ })
        $taskErrors = @($taskReport.errors | Where-Object { $null -ne $_ })
        if (!$taskChecks.Count -or @($taskChecks | Where-Object { $_.passed -ne $true }).Count -or $taskErrors.Count -or $taskReport.failure -or $taskReport.passed -eq $false) { throw "Failed report: $($taskFile.Name)" }
        $taskReports += [PSCustomObject]@{ File = $taskFile.Name; Checks = $taskChecks.Count; PageErrors = $taskErrors.Count; Passed = $true }
    }
}
$taskZipHash = (Get-FileHash -LiteralPath $taskZipPath -Algorithm SHA256).Hash
$taskResult = [ordered]@{
    Version = $Version; CheckedAt = [DateTimeOffset]::Now.ToString('o'); Archive = $taskName + '.zip'
    ArchiveBytes = (Get-Item -LiteralPath $taskZipPath).Length; ArchiveSHA256 = $taskZipHash
    ZipFilesAllMatch = $true; ReleaseFiles = $taskRecords.Count; ContentChecks = @($taskRecords.ToArray())
    SourceBuildChecks = @($taskSources.ToArray()); CurrentPackageReports = $taskReports
}
New-Item -ItemType Directory -Path $taskOutput -Force | Out-Null
$taskEncoding = [Text.UTF8Encoding]::new($false)
$taskReportPath = Join-Path $taskOutput '交付校验.json'
[IO.File]::WriteAllText($taskReportPath, ($taskResult | ConvertTo-Json -Depth 7), $taskEncoding)
if ($UpdateChecksums) {
    $taskChecksums = Join-Path $taskRoot 'release/SHA256SUMS.txt'
    $taskLines = @()
    if (Test-Path -LiteralPath $taskChecksums) { $taskLines = @([IO.File]::ReadAllLines($taskChecksums) | Where-Object { $_ -notmatch ('\s' + [regex]::Escape($taskName + '.zip') + '$') }) }
    $taskLines += $taskZipHash.ToLowerInvariant() + '  ' + $taskName + '.zip'
    [IO.File]::WriteAllLines($taskChecksums, $taskLines, $taskEncoding)
}
[PSCustomObject]@{ Version = $Version; ReleaseFiles = $taskRecords.Count; BuildFilesMatched = $taskSources.Count; Reports = $taskReports.Count; ArchiveSHA256 = $taskZipHash; Report = $taskReportPath }
