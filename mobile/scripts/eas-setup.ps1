# Sends the app's settings to Expo so cloud builds use your live backend. Run from the mobile folder: .\scripts\eas-setup.ps1
$ErrorActionPreference = 'Stop'
$api  = 'https://civic-production-ae046a05.up.railway.app/api/v1'
$site = 'https://civic-web-page.vercel.app'

$local = @{}
Get-Content .env | ForEach-Object { if ($_ -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$') { $local[$Matches[1]] = $Matches[2].Trim().Trim('"') } }
foreach ($k in 'EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_KEY') { if (-not $local[$k]) { throw "$k is missing in .env" } }

$vars = [ordered]@{
  EXPO_PUBLIC_API_URL      = $api
  EXPO_PUBLIC_SITE_URL     = $site
  EXPO_PUBLIC_SUPABASE_URL = $local['EXPO_PUBLIC_SUPABASE_URL']
  EXPO_PUBLIC_SUPABASE_KEY = $local['EXPO_PUBLIC_SUPABASE_KEY']
}
foreach ($name in $vars.Keys) {
  Write-Host "Setting $name ..."
  eas env:create --environment preview --environment production --name $name --value $vars[$name] --visibility plaintext --non-interactive --force
  if ($LASTEXITCODE -ne 0) { throw "Could not set $name" }
}
Write-Host "`nAll settings saved on Expo. Next: eas build --profile preview --platform android" -ForegroundColor Green
