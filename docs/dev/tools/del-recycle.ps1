# 安全删除：一律放入回收站，不做永久删除。
# 用法： pwsh -File tools\del-recycle.ps1 -Path "D:\some\dir"
param(
  [Parameter(Mandatory = $true)][string]$Path
)
Add-Type -AssemblyName Microsoft.VisualBasic

$full = (Resolve-Path -LiteralPath $Path -ErrorAction Stop).ProviderPath
if ($full -eq '' -or $full -eq $env:SystemDrive + '\' ) {
  throw "拒绝删除：路径为空或盘符根目录 ($full)"
}
if ($full.Length -lt 12) { throw "拒绝删除：路径过短，疑似误传 ($full)" }

if (Test-Path -LiteralPath $full -PathType Container) {
  [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory(
    $full,
    [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs,
    [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin)
  Write-Output "已放入回收站(目录): $full"
}
elseif (Test-Path -LiteralPath $full -PathType Leaf) {
  [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile(
    $full,
    [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs,
    [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin)
  Write-Output "已放入回收站(文件): $full"
}
else {
  Write-Output "目标不存在，无需删除: $full"
}
