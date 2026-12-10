$ErrorActionPreference = 'Stop'
$previousVersion = '1.3.4'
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

$url = "https://github.com/dakulefsky/PDF/releases/download/v$previousVersion/Otzar-Seforim-Setup-$previousVersion.exe"
curl.exe --fail --silent --show-error --location --retry 3 $url --output $previousInstaller
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$requiredHash = 'EnV85QlxolOxgd+XRvXecyI/FfyazWHPf8JoaJo0J/6TXAMwZCESjGjn/CuD0nyOwMqbSTejM35whdaoyfaAZQ=='
$actualHash = [Convert]::ToBase64String([Convert]::FromHexString((Get-FileHash $previousInstaller -Algorithm SHA512).Hash))
if ($actualHash -ne $requiredHash) { throw 'The public baseline installer failed SHA-512 verification.' }

Invoke-CheckedProcess $previousInstaller '/S /currentuser'
Assert-InstalledVersion $app $previousVersion
Invoke-CheckedProcess $app '--smoke-test'
Invoke-CheckedProcess $upgradeInstaller '/S /currentuser'
Assert-InstalledVersion $app $version
Invoke-CheckedProcess $app '--smoke-test-persist'
Write-Output "Verified Windows installer upgrade $previousVersion to $version with study metadata preserved."
