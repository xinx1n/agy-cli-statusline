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

$OkIcon = [string][char]0x2713
$SkipIcon = [string][char]0x00B7
$ErrIcon = [string][char]0x2717

function Write-Header {
    param([string]$Subtitle)
    Write-Host ""
    Write-Host -NoNewline "agy-cli-statusline" -ForegroundColor White
    Write-Host "  $Subtitle" -ForegroundColor DarkGray
    Write-Host ""
}

function Write-Ok {
    param([string]$Label, [string]$Message)
    Write-Host -NoNewline "  $OkIcon " -ForegroundColor Green
    Write-Host -NoNewline ("{0,-10}" -f $Label) -ForegroundColor White
    Write-Host " $Message"
}

function Write-Skip {
    param([string]$Label, [string]$Message)
    Write-Host ("  $SkipIcon {0,-10} {1}" -f $Label, $Message) -ForegroundColor DarkGray
}

function Write-Err {
    param([string]$Message)
    Write-Host -NoNewline "  $ErrIcon " -ForegroundColor Red
    Write-Host -NoNewline ("{0,-10}" -f "Error") -ForegroundColor White
    Write-Host " $Message"
}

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
        Write-Ok "Backup" $backupPath
    }
    $json = $Object | ConvertTo-Json -Depth 20
    [System.IO.File]::WriteAllText($Path, $json + "`n", $Utf8NoBom)
}

if ($Uninstall) {
    Write-Header "uninstaller"
    if (Test-Path -LiteralPath $TargetScript) {
        Remove-Item -LiteralPath $TargetScript -Force
        Write-Ok "Script" "removed $TargetScript"
    } else {
        Write-Skip "Script" "nothing to remove"
    }

    if (Test-Path -LiteralPath $SettingsFile) {
        $settings = Read-SettingsObject -Path $SettingsFile
        if ($settings.PSObject.Properties["statusLine"]) {
            $settings.PSObject.Properties.Remove("statusLine")
            Write-SettingsObject -Path $SettingsFile -Object $settings
            Write-Ok "Settings" "removed statusLine from $SettingsFile"
        } else {
            Write-Skip "Settings" "no statusLine entry (unchanged)"
        }
    } else {
        Write-Skip "Settings" "no settings.json found"
    }

    Write-Host ""
    Write-Host -NoNewline "  Done! " -ForegroundColor Cyan
    Write-Host "agy CLI will fall back to its built-in status line."
    Write-Host ""
    exit 0
}

$RuntimeCmd = $null
$RuntimeName = $null
if ($RuntimeCmd = Get-Command bun -ErrorAction SilentlyContinue) {
    $RuntimeName = "bun"
} elseif ($RuntimeCmd = Get-Command node -ErrorAction SilentlyContinue) {
    $RuntimeName = "node"
} else {
    Write-Err "neither 'bun' nor 'node' was found in PATH. Please install Bun (recommended) or Node.js first."
    exit 1
}

$LocalScript = if ($PSScriptRoot) { Join-Path $PSScriptRoot "statusline.mjs" } else { $null }
$IsLocal = $LocalScript -and (Test-Path -LiteralPath $LocalScript)
if ($IsLocal) {
    Write-Header "installer"
} else {
    Write-Header "installer (remote)"
}

Write-Ok "Runtime" "$RuntimeName ($($RuntimeCmd.Source))"

if (-not (Test-Path -LiteralPath $AgyDir)) {
    New-Item -ItemType Directory -Path $AgyDir -Force | Out-Null
}

if ($IsLocal) {
    Copy-Item -LiteralPath $LocalScript -Destination $TargetScript -Force
    Write-Ok "Script" "copied to $TargetScript"
} elseif (-not [string]::IsNullOrWhiteSpace($RawBase)) {
    $url = $RawBase.TrimEnd("/") + "/statusline.mjs"
    Invoke-WebRequest -Uri $url -OutFile $TargetScript -UseBasicParsing
    Write-Ok "Script" "downloaded to $TargetScript"
} else {
    Write-Err "local statusline.mjs not found and -RawBase / AGY_STATUSLINE_RAW_BASE is not set."
    exit 1
}

$TargetArg = if ($TargetScript -match '\s') { "`"$TargetScript`"" } else { $TargetScript }
$CommandStr = "$RuntimeName $TargetArg"

$settings = Read-SettingsObject -Path $SettingsFile
$existing = $settings.PSObject.Properties["statusLine"]
$isSame = $false
if ($existing -and $null -ne $existing.Value) {
    $cur = $existing.Value
    $props = @($cur.PSObject.Properties)
    if (
        $props.Count -eq 3 -and
        $cur.PSObject.Properties["type"] -and $cur.type -eq "command" -and
        $cur.PSObject.Properties["command"] -and $cur.command -eq $CommandStr -and
        $cur.PSObject.Properties["enabled"] -and $cur.enabled -eq $true
    ) {
        $isSame = $true
    }
}

if ($isSame) {
    Write-Skip "Settings" "already up to date (no backup needed)"
} else {
    $statusLineObj = [PSCustomObject]@{
        type    = "command"
        command = $CommandStr
        enabled = $true
    }
    $settings | Add-Member -MemberType NoteProperty -Name "statusLine" -Value $statusLineObj -Force
    Write-SettingsObject -Path $SettingsFile -Object $settings
    Write-Ok "Settings" "updated $SettingsFile"
}

Write-Host ""
Write-Host -NoNewline "  Done! " -ForegroundColor Cyan
Write-Host "Run /statusline or start a new turn in agy to refresh."
Write-Host "  Tip: Windows Terminal is recommended for best UTF-8 & 256-color rendering." -ForegroundColor DarkGray
Write-Host ""
