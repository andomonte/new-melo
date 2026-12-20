# Atualiza o sumario do Word e exporta o PDF (precisa do Word instalado).
param([string]$docx,[string]$pdf)
$ErrorActionPreference='Stop'
$w=New-Object -ComObject Word.Application
$w.Visible=$false; $w.DisplayAlerts=0
try{
 $x=$w.Documents.Open($docx)
 $x.TablesOfContents.Item(1).Update()
 $x.Save()
 $x.ExportAsFixedFormat($pdf,17)
 try{ $x.Close($false) }catch{}
} finally { try{ $w.Quit() }catch{} }
