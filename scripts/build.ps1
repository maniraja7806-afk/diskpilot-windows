# DiskPilot Build & Verification Script (Windows)
$ErrorActionPreference = "Stop"

Write-Host "==> 1. Typechecking and building React frontend..." -ForegroundColor Cyan
npm run build

Write-Host "==> 2. Running Vitest frontend tests..." -ForegroundColor Cyan
npm test

Write-Host "==> 3. Running Rust unit tests..." -ForegroundColor Cyan
Push-Location src-tauri
cargo test --lib
Pop-Location

Write-Host "==> 4. Building Tauri 2 Windows executable and installers (.exe / .msi)..." -ForegroundColor Cyan
npx tauri build

Write-Host "==> Build complete! Installers are in src-tauri\target\release\bundle\" -ForegroundColor Green
