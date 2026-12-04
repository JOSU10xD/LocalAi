param(
  [string]$Abi = "arm64-v8a",
  [switch]$Universal,
  [int]$MaxWorkers = 1
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$AndroidDir = Join-Path $RepoRoot "android"
$DistDir = Join-Path $RepoRoot "dist"

# Resolve JDK 17
if (-not $env:JAVA_HOME -or -not (Test-Path (Join-Path $env:JAVA_HOME "bin\java.exe"))) {
  $jdkCandidate = Get-ChildItem "$env:LOCALAPPDATA\Programs\jdk-17" -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($jdkCandidate) { $env:JAVA_HOME = $jdkCandidate.FullName }
}
if (-not $env:JAVA_HOME -or -not (Test-Path (Join-Path $env:JAVA_HOME "bin\java.exe"))) {
  throw "JAVA_HOME is not configured and Temurin JDK 17 was not found."
}

# Resolve Android SDK
if (-not $env:ANDROID_HOME -or -not (Test-Path $env:ANDROID_HOME)) {
  $sdkCandidate = "$env:LOCALAPPDATA\Android\Sdk"
  if (Test-Path $sdkCandidate) { $env:ANDROID_HOME = $sdkCandidate }
}
if (-not $env:ANDROID_HOME -or -not (Test-Path $env:ANDROID_HOME)) {
  throw "ANDROID_HOME is not configured and Android SDK was not found."
}
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME

$env:PATH = "$(Join-Path $env:JAVA_HOME 'bin');$(Join-Path $env:ANDROID_HOME 'platform-tools');$(Join-Path $env:ANDROID_HOME 'cmdline-tools\latest\bin');$env:PATH"

# Ensure android/local.properties exists
$localProps = Join-Path $AndroidDir "local.properties"
if (-not (Test-Path $localProps)) {
  $escapedSdk = $env:ANDROID_HOME.Replace('\', '\\').Replace(':', '\:')
  "sdk.dir=$escapedSdk" | Set-Content -Path $localProps -Encoding ASCII
}

# Load persistent release keystore config if not already supplied via env
if (-not $env:MYAPP_UPLOAD_STORE_FILE) {
  $signingJson = Join-Path $env:USERPROFILE ".verdant\android-signing.json"
  if (-not (Test-Path $signingJson)) {
    throw "Persistent release signing config not found at $signingJson."
  }
  $cfg = Get-Content -Path $signingJson -Raw | ConvertFrom-Json
  if (-not (Test-Path $cfg.storeFile)) {
    throw "Keystore file not found at $($cfg.storeFile)."
  }
  $env:MYAPP_UPLOAD_STORE_FILE = $cfg.storeFile
  $env:MYAPP_UPLOAD_STORE_PASSWORD = $cfg.storePassword
  $env:MYAPP_UPLOAD_KEY_ALIAS = $cfg.keyAlias
  $env:MYAPP_UPLOAD_KEY_PASSWORD = $cfg.keyPassword
}

# Memory & parallelism caps tuned for local Windows RAM
$env:GRADLE_OPTS = "-Xmx384m -XX:ActiveProcessorCount=2"
$env:NODE_OPTIONS = "--max-old-space-size=1024"
$env:CMAKE_BUILD_PARALLEL_LEVEL = "2"

Push-Location $AndroidDir
try {
  & ".\gradlew.bat" assembleRelease `
    "-PreactNativeArchitectures=$Abi" `
    --no-daemon `
    "--max-workers=$MaxWorkers" `
    "-Dorg.gradle.parallel=false" `
    "-Dkotlin.compiler.execution.strategy=in-process" `
    --console=plain `
    --no-watch-fs `
    --stacktrace
  if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
  }
} finally {
  Pop-Location
}

New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

$apksigner = Join-Path $env:ANDROID_HOME "build-tools\36.0.0\apksigner.bat"
if (-not (Test-Path $apksigner)) {
  $apksigner = (Get-ChildItem (Join-Path $env:ANDROID_HOME "build-tools") -Filter "apksigner.bat" -Recurse | Select-Object -First 1).FullName
}

$arm64Out = Join-Path $AndroidDir "app\build\outputs\apk\release\app-arm64-v8a-release.apk"
if (-not (Test-Path $arm64Out)) {
  throw "Expected ARM64 release APK missing at $arm64Out"
}
$destArm64 = Join-Path $DistDir "Verdant-Nocturne-android-arm64.apk"
Copy-Item $arm64Out $destArm64 -Force

Write-Host "Verifying $destArm64..."
& $apksigner verify --print-certs $destArm64
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$hashArm64 = (Get-FileHash $destArm64 -Algorithm SHA256).Hash
$sizeArm64 = (Get-Item $destArm64).Length
Write-Host "ARM64 APK: $destArm64 ($sizeArm64 bytes, SHA-256: $hashArm64)"

if ($Universal) {
  $univOut = Join-Path $AndroidDir "app\build\outputs\apk\release\app-universal-release.apk"
  if (Test-Path $univOut) {
    $destUniv = Join-Path $DistDir "Verdant-Nocturne-android-universal.apk"
    Copy-Item $univOut $destUniv -Force
    & $apksigner verify --print-certs $destUniv
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $hashUniv = (Get-FileHash $destUniv -Algorithm SHA256).Hash
    $sizeUniv = (Get-Item $destUniv).Length
    Write-Host "Universal APK: $destUniv ($sizeUniv bytes, SHA-256: $hashUniv)"
  }
}
