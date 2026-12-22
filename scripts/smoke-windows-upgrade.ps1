$ErrorActionPreference = 'Stop'
$previousVersion = '1.3.10'
$version = node -p "require('./package.json').version"
$previousInstaller = Join-Path $env:RUNNER_TEMP "Otzar-Seforim-Setup-$previousVersion.exe"
$upgradeInstaller = (Resolve-Path "dist/Otzar-Seforim-Setup-$version.exe").Path

function Invoke-CheckedProcess($Executable, $Arguments) {
    $process = Start-Process -FilePath $Executable -ArgumentList $Arguments -Wait -PassThru
    if ($process.ExitCode -ne 0) {
        throw "$Executable ($Arguments) exited with code $($process.ExitCode)"
    }
}

function Assert-InstalledVersion($Executable, $Expected) {
    $info = (Get-Item $Executable).VersionInfo
    $actual = "$($info.ProductMajorPart).$($info.ProductMinorPart).$($info.ProductBuildPart)"
    if ($actual -ne $Expected) {
        throw "Expected installed version $Expected, found $actual."
    }
}

# The fresh-install check ran first on this runner. Uninstall it so this test
# follows a real previous-version installation and uses its installer registry entry.
$installDir = Join-Path $env:LOCALAPPDATA 'Programs\Otzar Seforim'
$app = Join-Path $installDir 'Otzar Seforim.exe'
$uninstaller = Join-Path $installDir 'Uninstall Otzar Seforim.exe'
Invoke-CheckedProcess $uninstaller '/S /currentuser'

# Start the baseline with a fresh smoke-test profile. The previous step already
# opened the current database schema, which the older app cannot open.
$smokeProfile = Join-Path ([System.IO.Path]::GetTempPath()) 'OtzarSeforim-SmokeTests'
if (Test-Path -LiteralPath $smokeProfile) {
    $backupProfile = Join-Path $env:RUNNER_TEMP "OtzarSeforim-FreshInstallSmoke-$([Guid]::NewGuid())"
    Move-Item -LiteralPath $smokeProfile -Destination $backupProfile
}

$url = "https://github.com/dakulefsky/PDF/releases/download/v$previousVersion/Otzar-Seforim-Setup-$previousVersion.exe"
curl.exe --fail --silent --show-error --location --retry 3 $url --output $previousInstaller
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$requiredHash = '00FxwOv932+3BJTM0yG8oNi/iV1gMRPGTqYdzP18iz5N+KdXua/Q6xJa4bxxDb7VJRwt6ItHj/TGvATqMFRkUg=='
$actualHash = [Convert]::ToBase64String([Convert]::FromHexString((Get-FileHash $previousInstaller -Algorithm SHA512).Hash))
if ($actualHash -ne $requiredHash) { throw 'The public baseline installer failed SHA-512 verification.' }

Invoke-CheckedProcess $previousInstaller '/S /currentuser'
Assert-InstalledVersion $app $previousVersion
Invoke-CheckedProcess $app '--smoke-test'
# Exactly the update arguments v1.3.10 passes on Restart and Install (without /S).
# A wizard would block unattended CI, so enforce a time limit on the installer.
$process = Start-Process -FilePath $upgradeInstaller -ArgumentList '--updated --force-run' -PassThru
if (!$process.WaitForExit(180000)) {
    Stop-Process -Id $process.Id -Force
    throw 'The in-app upgrade did not finish silently.'
}
if ($process.ExitCode -ne 0) { throw "Upgrade failed with exit code $($process.ExitCode)" }
# The older updater requests a relaunch. Ensure the new app actually opens.
$deadline = (Get-Date).AddSeconds(30)
do {
    $relaunched = @(Get-Process -Name 'Otzar Seforim' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $app })
    if ($relaunched.Count -gt 0) { break }
    Start-Sleep -Milliseconds 500
} while ((Get-Date) -lt $deadline)
if ($relaunched.Count -eq 0) { throw 'The silent upgrade did not relaunch the reader.' }
$relaunched | Stop-Process -Force
Start-Sleep -Seconds 2
Assert-InstalledVersion $app $version
Invoke-CheckedProcess $app '--smoke-test-persist'
Write-Output "Verified Windows installer upgrade $previousVersion to $version with study metadata preserved."
