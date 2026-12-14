param(
    [switch]$Uninstall,
    [string]$RawBase = $(if ($env:AGY_STATUSLINE_RAW_BASE) { $env:AGY_STATUSLINE_RAW_BASE } else { "https://raw.githubusercontent.com/xinx1n/agy-cli-statusline/master" })
)

$ErrorActionPreference = "Stop"

$DefaultDir = Join-Path $HOME ".gemini\antigravity-cli"
$IsCustomDir = [bool]$env:AGY_CONFIG_DIR
$AgyDir = if ($IsCustomDir) { $env:AGY_CONFIG_DIR } else { $DefaultDir }
$SettingsFile = Join-Path $AgyDir "settings.json"
$TargetScript = Join-Path $AgyDir "statusline.mjs"
$Utf8NoBom = [System.Text.UTF8Encoding]::new($false)

function Read-SettingsObject {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) {
        return [PSCustomObject]@{}
    }
    $raw = [System.IO.File]::ReadAllText($Path, $Utf8NoBom)
    if ([string]::IsNullOrWhiteSpace($raw)) {
        return [PSCustomObject]@{}
    }
    try {
        $obj = $raw | ConvertFrom-Json
    } catch {
        throw "Failed to parse $Path. Refusing to overwrite a corrupt settings.json. Error: $_"
    }
    if ($null -eq $obj -or $obj -is [array] -or $obj -is [string] -or $obj -is [ValueType]) {
        throw "$Path must contain a JSON object."
    }
    return $obj
}

function Write-SettingsObject {
    param([string]$Path, $Object)
    $parent = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $parent)) {
        New-Item -ItemType Directory -Path $parent -Force | Out-Null
    }
    if (Test-Path -LiteralPath $Path) {
        $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
        $backupPath = "$Path.agy-cli-statusline.$stamp.bak"
        Copy-Item -LiteralPath $Path -Destination $backupPath -Force
        Write-Host "Backed up existing settings to $backupPath"
    }
    $json = $Object | ConvertTo-Json -Depth 20
    [System.IO.File]::WriteAllText($Path, $json + "`n", $Utf8NoBom)
}

if ($Uninstall) {
    if (Test-Path -LiteralPath $TargetScript) {
        Remove-Item -LiteralPath $TargetScript -Force
    }
    if (Test-Path -LiteralPath $SettingsFile) {
        $settings = Read-SettingsObject -Path $SettingsFile
        if ($settings.PSObject.Properties["statusLine"]) {
            $settings.PSObject.Properties.Remove("statusLine")
        }
        Write-SettingsObject -Path $SettingsFile -Object $settings
    }
    Write-Host "Uninstalled agy-cli-statusline from $AgyDir"
    exit 0
}

$RuntimeName = $null
if (Get-Command bun -ErrorAction SilentlyContinue) {
    $RuntimeName = "bun"
} elseif (Get-Command node -ErrorAction SilentlyContinue) {
    $RuntimeName = "node"
} else {
    throw "Neither 'bun' nor 'node' was found in PATH. Please install Bun (recommended) or Node.js first."
}

if (-not (Test-Path -LiteralPath $AgyDir)) {
    New-Item -ItemType Directory -Path $AgyDir -Force | Out-Null
}

$LocalScript = if ($PSScriptRoot) { Join-Path $PSScriptRoot "statusline.mjs" } else { $null }
if ($LocalScript -and (Test-Path -LiteralPath $LocalScript)) {
    Copy-Item -LiteralPath $LocalScript -Destination $TargetScript -Force
    Write-Host "Copied statusline.mjs to $TargetScript"
} elseif (-not [string]::IsNullOrWhiteSpace($RawBase)) {
    $url = $RawBase.TrimEnd("/") + "/statusline.mjs"
    Invoke-WebRequest -Uri $url -OutFile $TargetScript -UseBasicParsing
    Write-Host "Downloaded statusline.mjs from $url"
} else {
    throw "Local statusline.mjs not found and -RawBase / AGY_STATUSLINE_RAW_BASE is not set."
}

$TargetArg = if ($TargetScript -match '\s') { "`"$TargetScript`"" } else { $TargetScript }
$CommandStr = "$RuntimeName $TargetArg"

$settings = Read-SettingsObject -Path $SettingsFile
$statusLineObj = [PSCustomObject]@{
    type    = "command"
    command = $CommandStr
    enabled = $true
}
$settings | Add-Member -MemberType NoteProperty -Name "statusLine" -Value $statusLineObj -Force
Write-SettingsObject -Path $SettingsFile -Object $settings

Write-Host "Updated $SettingsFile (runtime: $RuntimeName)"
Write-Host "Done! Restart or refresh agy CLI (or run /statusline) to apply."
Write-Host "Tip: Use Windows Terminal for best UTF-8 and 256-color symbol rendering."
