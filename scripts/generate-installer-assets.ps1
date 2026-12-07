param(
  [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot)
)

Add-Type -AssemblyName System.Drawing

$output = Join-Path $ProjectRoot "src-tauri\installer"
New-Item -ItemType Directory -Force -Path $output | Out-Null
$iconPath = Join-Path $ProjectRoot "src-tauri\icons\128x128.png"
$icon = [System.Drawing.Image]::FromFile($iconPath)
$navy = [System.Drawing.Color]::FromArgb(19, 27, 43)
$accent = [System.Drawing.Color]::FromArgb(91, 145, 163)
$muted = [System.Drawing.Color]::FromArgb(184, 196, 205)
$text = [System.Drawing.Color]::FromArgb(19, 27, 43)

function New-Bitmap([int]$width, [int]$height) {
  return New-Object System.Drawing.Bitmap $width, $height, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
}

function Set-GraphicsQuality([System.Drawing.Graphics]$graphics) {
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit
}

$header = New-Bitmap 150 57
$graphics = [System.Drawing.Graphics]::FromImage($header)
Set-GraphicsQuality $graphics
$graphics.Clear([System.Drawing.Color]::White)
$graphics.DrawImage($icon, 10, 12, 33, 33)
$font = New-Object System.Drawing.Font "Segoe UI Semibold", 12, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
$brush = New-Object System.Drawing.SolidBrush $text
$graphics.DrawString("SeekPlay", $font, $brush, 51, 19)
$pen = New-Object System.Drawing.Pen $accent, 2
$graphics.DrawLine($pen, 51, 43, 137, 43)
$header.Save((Join-Path $output "header.bmp"), [System.Drawing.Imaging.ImageFormat]::Bmp)
$graphics.Dispose(); $header.Dispose(); $font.Dispose(); $brush.Dispose(); $pen.Dispose()

$sidebar = New-Bitmap 164 314
$graphics = [System.Drawing.Graphics]::FromImage($sidebar)
Set-GraphicsQuality $graphics
$graphics.Clear($navy)
$graphics.DrawImage($icon, 20, 24, 42, 42)
$titleFont = New-Object System.Drawing.Font "Segoe UI Semibold", 22, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
$bodyFont = New-Object System.Drawing.Font "Segoe UI", 11, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
$smallFont = New-Object System.Drawing.Font "Segoe UI", 7, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
$whiteBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
$mutedBrush = New-Object System.Drawing.SolidBrush $muted
$accentBrush = New-Object System.Drawing.SolidBrush $accent
$graphics.DrawString("SeekPlay", $titleFont, $whiteBrush, 18, 82)
$graphics.FillRectangle($accentBrush, 20, 119, 34, 3)
$graphics.DrawString("Watch together.`nStay connected.", $bodyFont, $mutedBrush, 20, 137)
$graphics.DrawString("LOCAL WATCH PARTIES", $smallFont, $mutedBrush, 20, 283)
$sidebar.Save((Join-Path $output "sidebar.bmp"), [System.Drawing.Imaging.ImageFormat]::Bmp)
$graphics.Dispose(); $sidebar.Dispose(); $titleFont.Dispose(); $bodyFont.Dispose(); $smallFont.Dispose()
$whiteBrush.Dispose(); $mutedBrush.Dispose(); $accentBrush.Dispose()
$icon.Dispose()

Write-Output "Installer artwork written to $output"
