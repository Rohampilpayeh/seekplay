Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap 1024, 1024
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
$bg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 11, 13, 18))
$g.FillRectangle($bg, 0, 0, 1024, 1024)
$purple = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 150, 133, 255))
$g.FillEllipse($purple, 112, 112, 800, 800)
$tri = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 13, 11, 24))
$pts = [System.Drawing.PointF[]]@(
  (New-Object System.Drawing.PointF 430, 350),
  (New-Object System.Drawing.PointF 430, 674),
  (New-Object System.Drawing.PointF 715, 512)
)
$g.FillPolygon($tri, $pts)
$bmp.Save('C:\Users\Admin\Downloads\seekplay\icon-source.png', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
