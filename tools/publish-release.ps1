# Publishes a GitHub release and uploads the portable exe.
# Usage: powershell -File tools\publish-release.ps1 -Tag v1.0.0 -Title "E-Book-Read V1.0.0" -NotesFile path\to\notes.md
# Authentication comes from Git Credential Manager (already used for git push).

param(
  [Parameter(Mandatory = $true)][string]$Tag,
  [Parameter(Mandatory = $true)][string]$Title,
  [Parameter(Mandatory = $true)][string]$NotesFile,
  [string]$AssetPath = '',
  [string]$AssetName = 'E-Book-Read.exe',
  [string]$Repo = 'sbit-clude/E_Book_Read'
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Set-Location (Join-Path $PSScriptRoot '..')

if (-not $AssetPath) { $AssetPath = Join-Path $PSScriptRoot '..\dist\E-Book-Read.exe' }
$assetPath = (Resolve-Path -LiteralPath $AssetPath).Path
$notes = Get-Content -LiteralPath $NotesFile -Raw -Encoding UTF8

$cred = "protocol=https`nhost=github.com`n`n" | git credential fill 2>$null
$token = ($cred | Select-String '^password=' | Select-Object -First 1).Line
if ($token) { $token = $token -replace '^password=', '' }
if (-not $token) { throw 'No GitHub credential found via git credential manager.' }

$headers = @{
  Authorization = "Bearer $token"
  'User-Agent'  = 'e-book-read-release'
  Accept        = 'application/vnd.github+json'
}
$api = "https://api.github.com/repos/$Repo"

# Reuse an existing release for this tag if there is one.
$existing = $null
try {
  $existing = Invoke-RestMethod -Method Get -Uri "$api/releases/tags/$Tag" -Headers $headers
} catch {
  $existing = $null
}

if ($existing) {
  $release = $existing
  $body = @{ name = $Title; body = $notes; draft = $false; prerelease = $false } | ConvertTo-Json -Depth 5
  $release = Invoke-RestMethod -Method Patch -Uri "$api/releases/$($release.id)" -Headers $headers -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
  Write-Output "Updated existing release $($release.id)"
} else {
  $body = @{
    tag_name         = $Tag
    target_commitish = 'master'
    name             = $Title
    body             = $notes
    draft            = $false
    prerelease       = $false
  } | ConvertTo-Json -Depth 5
  $release = Invoke-RestMethod -Method Post -Uri "$api/releases" -Headers $headers -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
  Write-Output "Created release $($release.id)"
}

$assets = @()
try { $assets = @(Invoke-RestMethod -Method Get -Uri "$api/releases/$($release.id)/assets" -Headers $headers) } catch { $assets = @() }
$alreadyUploaded = $assets | Where-Object { $_.name -eq $AssetName }

if ($alreadyUploaded) {
  Write-Output "Asset already exists: $($alreadyUploaded.name) ($($alreadyUploaded.size) bytes)"
} else {
  $uploadUrl = "https://uploads.github.com/repos/$Repo/releases/$($release.id)/assets?name=$([uri]::EscapeDataString($AssetName))"
  Write-Output "Uploading $assetPath ..."
  $result = Invoke-WebRequest -Method Post -Uri $uploadUrl -Headers $headers -ContentType 'application/octet-stream' -InFile $assetPath -UseBasicParsing -TimeoutSec 1800
  $uploaded = $result.Content | ConvertFrom-Json
  Write-Output "Uploaded: $($uploaded.name) ($($uploaded.size) bytes) -> $($uploaded.browser_download_url)"
}

Write-Output "Release: $($release.html_url)"
Write-Output "Tag: $Tag"
