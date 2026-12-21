$ErrorActionPreference = 'Stop'
$previousVersion = '1.3.7'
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
$requiredHash = 'EP/Nl9VVg+UNHuZEJWtsRhOkMM2GydhHn3MAl4AEiVV70ax7ygR+4eEw+D8nU9pflHro4XDA/Hz6X9TAuJqV5Q=='
$actualHash = [Convert]::ToBase64String([Convert]::FromHexString((Get-FileHash $previousInstaller -Algorithm SHA512).Hash))
if ($actualHash -ne $requiredHash) { throw 'The public baseline installer failed SHA-512 verification.' }

Invoke-CheckedProcess $previousInstaller '/S /currentuser'
Assert-InstalledVersion $app $previousVersion
Invoke-CheckedProcess $app '--smoke-test'
Invoke-CheckedProcess $upgradeInstaller '/S /currentuser'
Assert-InstalledVersion $app $version
Invoke-CheckedProcess $app '--smoke-test-persist-legacy'
Write-Output "Verified Windows installer upgrade $previousVersion to $version with study metadata preserved."
