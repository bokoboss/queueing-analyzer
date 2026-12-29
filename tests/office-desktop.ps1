# Optional Windows integration check. Use the generated fixtures and uncached XLSX copies only.
[CmdletBinding()]
param([ValidateSet('Excel','Word','Both')][string]$Application='Both', [switch]$UiSample)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if ($UiSample) {
    $fixtures = Join-Path $root 'output/samples'
    $source = Join-Path $root 'tmp/office-ui-input'
    $target = New-Item -ItemType Directory -Force -Path (Join-Path $root 'tmp/ms-ui')
    $cases = @('G08')
} else {
    $fixtures = Join-Path $root 'output/report-checks'
    $source = Join-Path $root 'tmp/office-input'
    $target = New-Item -ItemType Directory -Force -Path (Join-Path $root 'tmp/ms-office')
    $cases = @('G08','A01','A01-fixed','A02','A03','zero','unstable','critical','seeded',
               'grid','warm-loss','censored','heterogeneous','imported','decimal','confirmation')
}
$component = $null

function Close-TestApplication {
    param($Instance)
    if ($null -ne $Instance) {
        try { $Instance.Quit() }
        finally { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($Instance) }
    }
}

if ($Application -ne 'Word') {
    if (Get-Process -Name EXCEL -ErrorAction SilentlyContinue) { throw 'Excel is already in use' }
    try {
        $component = New-Object -ComObject Excel.Application
        $component.Visible = $false
        $component.AutomationSecurity = 3 # msoAutomationSecurityForceDisable
        $component.DisplayAlerts = $false
        Write-Output "Excel $($component.Version) build $($component.Build)"
        foreach ($name in $cases) {
            $inputPath = Join-Path $source "$name.xlsx"
            $book = $component.Workbooks.Open($inputPath,0,$true)
            try {
                if ($book.RepairMode) { throw "Excel repaired $name" }
                $component.CalculateFullRebuild()
                if ($component.CalculationState -ne 0) { throw "Incomplete recalculation for $name" }
                $sheet = $book.Worksheets.Item('Formula Checks')
                $runId = $book.Worksheets.Item('Run Metadata').Range('B2').Value2
                $count = $sheet.UsedRange.Rows.Count - 1
                if ($count -lt 1) { throw "No check formulas in $name" }
                for ($i=2; $i -le $count+1; $i++) {
                    $delta = $sheet.Range("D$i")
                    if (!$delta.HasFormula -or $delta.Value2 -isnot [double]) {
                        throw "$name row $i has no numeric difference. $($delta.Text)"
                    }
                }
                $book.SaveCopyAs((Join-Path $target.FullName "$name.xlsx"))
                Write-Output "$name $runId $count check rows"
            } finally { $book.Close($false) }
        }
    } finally {
        Close-TestApplication $component
        $component = $null
    }
}

if ($Application -ne 'Excel') {
    if (Get-Process -Name WINWORD -ErrorAction SilentlyContinue) { throw 'Word is already in use' }
    try {
        $component = New-Object -ComObject Word.Application
        $component.Visible = $false
        $component.AutomationSecurity = 3
        $component.DisplayAlerts = 0
        Write-Output "Word $($component.Version) build $($component.Build)"
        foreach ($name in $cases) {
            # Disable converter prompts, open read-only and keep out of Recent Files.
            $doc = $component.Documents.Open((Join-Path $fixtures "$name.docx"),$false,$true,$false)
            try {
                $doc.Repaginate()
                $tables = $doc.Tables.Count
                $pages = $doc.ComputeStatistics(2)
                if (!$tables -or !$pages) { throw "Incomplete Word document for $name" }
                $doc.ExportAsFixedFormat((Join-Path $target.FullName "$name.pdf"),17)
                Write-Output "$name $pages pages $tables tables"
            } finally { $doc.Close(0) }
        }
    } finally { Close-TestApplication $component }
}
