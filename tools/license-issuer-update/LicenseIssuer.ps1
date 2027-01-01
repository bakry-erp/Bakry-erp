# Bakry ERP Local License Issuer — V1.1 DPAPI + self-verified signature
# Compatible target: Windows 7 SP1 / Windows 10 / Windows 11 with Windows PowerShell 2.0+.
# Requires the private key file in .\keys. Never upload this folder to GitHub.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$issuerRoot = Join-Path $env:LOCALAPPDATA 'BakryERP\LicenseIssuer'
$keyDirectory = Join-Path $issuerRoot 'keys'
$logDirectory = Join-Path $issuerRoot 'logs'
$protectedKeyPath = Join-Path $keyDirectory 'issuer-private-key.dpapi'
$legacyKeyPath = Join-Path $root 'keys\issuer-private-key.cng'
$logPath = Join-Path $logDirectory 'license-issuance.csv'
$dpapiEntropy = [System.Text.Encoding]::UTF8.GetBytes('BakryERP.LocalLicense.Issuer.DPAPI.v1')

function Test-CngPrivateBlob([byte[]]$blob) {
    return ($null -ne $blob -and $blob.Length -eq 104 -and [BitConverter]::ToUInt32($blob,0) -eq 0x32534345 -and [BitConverter]::ToUInt32($blob,4) -eq 32)
}
function Remove-LegacyPrivateKey([string]$path) {
    if (-not (Test-Path -LiteralPath $path)) { return }
    try {
        $length = (New-Object System.IO.FileInfo($path)).Length
        $stream = [System.IO.File]::Open($path,[System.IO.FileMode]::Open,[System.IO.FileAccess]::Write,[System.IO.FileShare]::None)
        try {
            $zero = New-Object byte[] ([Math]::Min([int]$length,1048576))
            $remaining = $length
            while ($remaining -gt 0) {
                $count = [int][Math]::Min($zero.Length,$remaining)
                $stream.Write($zero,0,$count)
                $remaining -= $count
            }
            $stream.Flush()
        } finally { $stream.Dispose() }
    } catch { }
    try { [System.IO.File]::Delete($path) } catch { throw 'تعذر حذف النسخة الخام القديمة من المفتاح بعد نجاح حماية DPAPI. لا تستخدم الأداة قبل تأمين هذا الملف يدوياً.' }
}
function Get-ProtectedIssuerKey() {
    Add-Type -AssemblyName System.Security
    if (-not (Test-Path -LiteralPath $keyDirectory)) { [void][System.IO.Directory]::CreateDirectory($keyDirectory) }
    if (-not (Test-Path -LiteralPath $logDirectory)) { [void][System.IO.Directory]::CreateDirectory($logDirectory) }
    $scope = [System.Security.Cryptography.DataProtectionScope]::CurrentUser
    if (Test-Path -LiteralPath $protectedKeyPath) {
        $protected = [System.IO.File]::ReadAllBytes($protectedKeyPath)
        $raw = [System.Security.Cryptography.ProtectedData]::Unprotect($protected,$dpapiEntropy,$scope)
        if (-not (Test-CngPrivateBlob $raw)) { throw 'مفتاح DPAPI المحفوظ ليس مفتاح ECDSA P-256 صالحاً.' }
        Remove-LegacyPrivateKey $legacyKeyPath
        [Array]::Clear($raw,0,$raw.Length)
        return $true
    }
    if (-not (Test-Path -LiteralPath $legacyKeyPath)) {
        throw 'لم يتم العثور على مفتاح إصدار محمي. احتفظ بمجلد keys القديم أثناء أول تحديث حتى تتم هجرته تلقائياً.'
    }
    $raw = [System.IO.File]::ReadAllBytes($legacyKeyPath)
    if (-not (Test-CngPrivateBlob $raw)) { throw 'ملف المفتاح القديم غير صالح؛ لم يتم تعديله.' }
    $protected = [System.Security.Cryptography.ProtectedData]::Protect($raw,$dpapiEntropy,$scope)
    [System.IO.File]::WriteAllBytes($protectedKeyPath,$protected)
    $roundTrip = [System.Security.Cryptography.ProtectedData]::Unprotect([System.IO.File]::ReadAllBytes($protectedKeyPath),$dpapiEntropy,$scope)
    if (-not (Test-CngPrivateBlob $roundTrip) -or $roundTrip.Length -ne $raw.Length) { throw 'فشل اختبار قراءة المفتاح بعد حمايته بـ DPAPI؛ احتفظ بالنسخة القديمة كما هي.' }
    for ($i=0; $i -lt $raw.Length; $i++) { if ($raw[$i] -ne $roundTrip[$i]) { throw 'فشل اختبار تطابق المفتاح بعد حماية DPAPI؛ لم يتم حذف النسخة القديمة.' } }
    Remove-LegacyPrivateKey $legacyKeyPath
    [Array]::Clear($roundTrip,0,$roundTrip.Length)
    [Array]::Clear($raw,0,$raw.Length)
    return $true
}

try {
    $issuerKeyReady = Get-ProtectedIssuerKey
    if (-not $issuerKeyReady) { throw 'تعذر تجهيز مخزن المفتاح الخاص.' }

    if (-not ('BakryCngSigner' -as [type])) {
        $cngSource = @'
using System;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

public static class BakryCngSigner
{
    [DllImport("bcrypt.dll", CharSet = CharSet.Unicode)]
    private static extern int BCryptOpenAlgorithmProvider(out IntPtr phAlgorithm, string pszAlgId, string pszImplementation, int dwFlags);

    [DllImport("bcrypt.dll", CharSet = CharSet.Unicode)]
    private static extern int BCryptImportKeyPair(IntPtr hAlgorithm, IntPtr hImportKey, string pszBlobType, out IntPtr phKey, byte[] pbInput, int cbInput, int dwFlags);

    [DllImport("bcrypt.dll")]
    private static extern int BCryptSignHash(IntPtr hKey, IntPtr pPaddingInfo, byte[] pbInput, int cbInput, byte[] pbOutput, int cbOutput, out int pcbResult, int dwFlags);

    [DllImport("bcrypt.dll")]
    private static extern int BCryptVerifySignature(IntPtr hKey, IntPtr pPaddingInfo, byte[] pbHash, int cbHash, byte[] pbSignature, int cbSignature, int dwFlags);

    [DllImport("bcrypt.dll")]
    private static extern int BCryptDestroyKey(IntPtr hKey);

    [DllImport("bcrypt.dll")]
    private static extern int BCryptCloseAlgorithmProvider(IntPtr hAlgorithm, int dwFlags);

    private static void Check(int status, string operation)
    {
        if (status != 0)
            throw new InvalidOperationException(operation + " failed (NTSTATUS 0x" + status.ToString("X8") + "). تأكد من Windows 7 SP1 وتحديثاته.");
    }

    public static byte[] SignData(byte[] data, byte[] privateBlob)
    {
        if (data == null || privateBlob == null) throw new ArgumentNullException();
        if (privateBlob.Length != 104 || BitConverter.ToUInt32(privateBlob, 0) != 0x32534345 || BitConverter.ToUInt32(privateBlob, 4) != 32)
            throw new CryptographicException("ملف المفتاح الخاص غير صالح أو لا يطابق ECDSA P-256.");

        byte[] hash;
        using (SHA256 sha = SHA256.Create()) hash = sha.ComputeHash(data);

        IntPtr algorithm = IntPtr.Zero;
        IntPtr key = IntPtr.Zero;
        try
        {
            Check(BCryptOpenAlgorithmProvider(out algorithm, "ECDSA_P256", null, 0), "BCryptOpenAlgorithmProvider");
            Check(BCryptImportKeyPair(algorithm, IntPtr.Zero, "ECCPRIVATEBLOB", out key, privateBlob, privateBlob.Length, 0), "BCryptImportKeyPair");
            byte[] signature = new byte[64];
            int written = 0;
            Check(BCryptSignHash(key, IntPtr.Zero, hash, hash.Length, signature, signature.Length, out written, 0), "BCryptSignHash");
            if (written != 64) throw new CryptographicException("طول توقيع ECDSA غير متوقع: " + written);
            return signature;
        }
        finally
        {
            if (key != IntPtr.Zero) BCryptDestroyKey(key);
            if (algorithm != IntPtr.Zero) BCryptCloseAlgorithmProvider(algorithm, 0);
            Array.Clear(hash, 0, hash.Length);
        }
    }

    public static bool VerifyData(byte[] data, byte[] signature, byte[] publicBlob)
    {
        if (data == null || signature == null || publicBlob == null) throw new ArgumentNullException();
        if (signature.Length != 64 || publicBlob.Length != 72 || BitConverter.ToUInt32(publicBlob, 0) != 0x31534345 || BitConverter.ToUInt32(publicBlob, 4) != 32)
            throw new CryptographicException("مفتاح التحقق أو توقيع ECDSA P-256 غير صالح.");
        byte[] hash;
        using (SHA256 sha = SHA256.Create()) hash = sha.ComputeHash(data);
        IntPtr algorithm = IntPtr.Zero;
        IntPtr key = IntPtr.Zero;
        try
        {
            Check(BCryptOpenAlgorithmProvider(out algorithm, "ECDSA_P256", null, 0), "BCryptOpenAlgorithmProvider(verify)");
            Check(BCryptImportKeyPair(algorithm, IntPtr.Zero, "ECCPUBLICBLOB", out key, publicBlob, publicBlob.Length, 0), "BCryptImportKeyPair(public)");
            return BCryptVerifySignature(key, IntPtr.Zero, hash, hash.Length, signature, signature.Length, 0) == 0;
        }
        finally
        {
            if (key != IntPtr.Zero) BCryptDestroyKey(key);
            if (algorithm != IntPtr.Zero) BCryptCloseAlgorithmProvider(algorithm, 0);
            Array.Clear(hash, 0, hash.Length);
        }
    }
}
'@
        Add-Type -TypeDefinition $cngSource -Language CSharp
    }

    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    [System.Windows.Forms.Application]::EnableVisualStyles()

    function Add-Label($form, [string]$text, [int]$x, [int]$y, [int]$w, [int]$h) {
        $c = New-Object System.Windows.Forms.Label
        $c.Text = $text
        $c.Location = New-Object System.Drawing.Point -ArgumentList $x, $y
        $c.Size = New-Object System.Drawing.Size -ArgumentList $w, $h
        $c.TextAlign = [System.Drawing.ContentAlignment]::MiddleRight
        $c.RightToLeft = [System.Windows.Forms.RightToLeft]::Yes
        $c.Font = New-Object System.Drawing.Font -ArgumentList 'Tahoma', 9
        $form.Controls.Add($c)
        return $c
    }
    function Add-TextBox($form, [int]$x, [int]$y, [int]$w, [int]$h) {
        $c = New-Object System.Windows.Forms.TextBox
        $c.Location = New-Object System.Drawing.Point -ArgumentList $x, $y
        $c.Size = New-Object System.Drawing.Size -ArgumentList $w, $h
        $c.Font = New-Object System.Drawing.Font -ArgumentList 'Tahoma', 10
        $c.RightToLeft = [System.Windows.Forms.RightToLeft]::No
        $form.Controls.Add($c)
        return $c
    }
    function Add-Button($form, [string]$text, [int]$x, [int]$y, [int]$w, [int]$h) {
        $c = New-Object System.Windows.Forms.Button
        $c.Text = $text
        $c.Location = New-Object System.Drawing.Point -ArgumentList $x, $y
        $c.Size = New-Object System.Drawing.Size -ArgumentList $w, $h
        $c.Font = New-Object System.Drawing.Font -ArgumentList 'Tahoma', 9
        $form.Controls.Add($c)
        return $c
    }
    function To-Base64Url([byte[]]$bytes) {
        return [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
    }
    function Csv-Value([string]$value) {
        return '"' + $value.Replace('"', '""') + '"'
    }
    function Get-UtcStamp([DateTime]$date) {
        return $date.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", [Globalization.CultureInfo]::InvariantCulture)
    }
    function Json-Quote([string]$value) {
        $builder = New-Object System.Text.StringBuilder
        [void]$builder.Append('"')
        foreach ($character in ([string]$value).ToCharArray()) {
            $code = [int]$character
            switch ($code) {
                8  { [void]$builder.Append('\b'); break }
                9  { [void]$builder.Append('\t'); break }
                10 { [void]$builder.Append('\n'); break }
                12 { [void]$builder.Append('\f'); break }
                13 { [void]$builder.Append('\r'); break }
                34 { [void]$builder.Append('\"'); break }
                92 { [void]$builder.Append('\\'); break }
                default {
                    if ($code -lt 32) { [void]$builder.Append(('\u{0:X4}' -f $code)) }
                    else { [void]$builder.Append($character) }
                }
            }
        }
        [void]$builder.Append('"')
        return $builder.ToString()
    }

    $form = New-Object System.Windows.Forms.Form
    $form.Text = 'مولد أكواد الاشتراك الموحد — Bakry ERP / حسابك ERP'
    $form.StartPosition = 'CenterScreen'
    $form.Size = New-Object System.Drawing.Size -ArgumentList 640, 860
    $form.MinimumSize = New-Object System.Drawing.Size -ArgumentList 640, 800
    $form.MaximumSize = New-Object System.Drawing.Size -ArgumentList 640, 800
    $form.RightToLeft = [System.Windows.Forms.RightToLeft]::Yes
    $form.RightToLeftLayout = $true
    $form.Font = New-Object System.Drawing.Font -ArgumentList 'Tahoma', 9
    $form.BackColor = [System.Drawing.Color]::WhiteSmoke

    $title = Add-Label $form 'مولد أكواد الاشتراك الموحد — Bakry ERP / حسابك ERP' 25 15 575 35
    $title.Font = New-Object System.Drawing.Font -ArgumentList 'Tahoma', 14, ([System.Drawing.FontStyle]::Bold)
    $title.TextAlign = [System.Drawing.ContentAlignment]::MiddleCenter

    Add-Label $form 'البرنامج المراد تفعيل اشتراكه:' 25 62 575 25 | Out-Null
    $appInput = New-Object System.Windows.Forms.ComboBox
    $appInput.Location = New-Object System.Drawing.Point -ArgumentList 25, 89
    $appInput.Size = New-Object System.Drawing.Size -ArgumentList 575, 32
    $appInput.DropDownStyle = [System.Windows.Forms.ComboBoxStyle]::DropDownList
    $appInput.Font = New-Object System.Drawing.Font -ArgumentList 'Tahoma', 10
    [void]$appInput.Items.Add('معرض البكري — Bakry ERP')
    [void]$appInput.Items.Add('حسابك ERP')
    $appInput.SelectedIndex = 0
    $form.Controls.Add($appInput)

    Add-Label $form 'اسم العميل (مطلوب):' 25 125 575 25 | Out-Null
    $customerInput = Add-TextBox $form 25 152 575 30

    Add-Label $form 'Installation ID — انسخه من شاشة التفعيل في جهاز العميل:' 25 192 575 30 | Out-Null
    $idInput = Add-TextBox $form 25 224 575 32

    Add-Label $form 'بصمة جهاز Windows — انسخ SHA-256 من شاشة التفعيل:' 25 265 575 25 | Out-Null
    $fingerprintInput = Add-TextBox $form 25 292 575 32
    Add-Label $form 'مدة الاشتراك:' 25 336 575 25 | Out-Null
    $planInput = New-Object System.Windows.Forms.ComboBox
    $planInput.Location = New-Object System.Drawing.Point -ArgumentList 25, 363
    $planInput.Size = New-Object System.Drawing.Size -ArgumentList 575, 32
    $planInput.DropDownStyle = [System.Windows.Forms.ComboBoxStyle]::DropDownList
    $planInput.Font = New-Object System.Drawing.Font -ArgumentList 'Tahoma', 10
    [void]$planInput.Items.Add('دائم')
    [void]$planInput.Items.Add('سنوي — 12 شهر')
    [void]$planInput.Items.Add('نصف سنوي — 6 أشهر')
    [void]$planInput.Items.Add('ربع سنوي — 3 أشهر')
    [void]$planInput.Items.Add('مدة مخصصة — بالشهور')
    [void]$planInput.Items.Add('مدة مخصصة — بالأيام')
    $planInput.SelectedIndex = 1
    $form.Controls.Add($planInput)

    Add-Label $form 'المدة المخصصة (تُستخدم فقط عند اختيار مدة مخصصة):' 25 408 575 25 | Out-Null
    $durationInput = New-Object System.Windows.Forms.NumericUpDown
    $durationInput.Location = New-Object System.Drawing.Point -ArgumentList 25, 437
    $durationInput.Size = New-Object System.Drawing.Size -ArgumentList 575, 30
    $durationInput.Minimum = 1
    $durationInput.Maximum = 3650
    $durationInput.Value = 1
    $durationInput.Font = New-Object System.Drawing.Font -ArgumentList 'Tahoma', 10
    $form.Controls.Add($durationInput)

    $hint = Add-Label $form 'للمدد المخصصة: 1 إلى 120 شهراً أو 1 إلى 3650 يوماً.' 25 472 575 24
    $hint.ForeColor = [System.Drawing.Color]::DimGray

    $generateButton = Add-Button $form 'إصدار كود مرتبط بجهاز Windows' 25 509 575 42
    $generateButton.BackColor = [System.Drawing.Color]::FromArgb(35, 99, 235)
    $generateButton.ForeColor = [System.Drawing.Color]::White
    $generateButton.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
    $generateButton.Font = New-Object System.Drawing.Font -ArgumentList 'Tahoma', 11, ([System.Drawing.FontStyle]::Bold)

    Add-Label $form 'كود التفعيل الناتج — انسخه بالكامل:' 25 565 575 25 | Out-Null
    $codeOutput = New-Object System.Windows.Forms.TextBox
    $codeOutput.Location = New-Object System.Drawing.Point -ArgumentList 25, 593
    $codeOutput.Size = New-Object System.Drawing.Size -ArgumentList 575, 105
    $codeOutput.Multiline = $true
    $codeOutput.ScrollBars = [System.Windows.Forms.ScrollBars]::Vertical
    $codeOutput.ReadOnly = $true
    $codeOutput.WordWrap = $true
    $codeOutput.Font = New-Object System.Drawing.Font -ArgumentList 'Consolas', 9
    $codeOutput.RightToLeft = [System.Windows.Forms.RightToLeft]::No
    $form.Controls.Add($codeOutput)

    $copyButton = Add-Button $form 'نسخ الكود' 25 651 180 38
    $saveButton = Add-Button $form 'حفظ الكود في ملف TXT' 220 711 220 38
    $clearButton = Add-Button $form 'مسح الحقول' 455 711 145 38
    $statusLabel = Add-Label $form 'جاهز لإصدار ترخيص مرتبط ببصمة Windows.' 25 760 575 28
    $statusLabel.ForeColor = [System.Drawing.Color]::DarkGreen

    $planInput.Add_SelectedIndexChanged({
        if ($planInput.SelectedIndex -eq 4) {
            $durationInput.Maximum = 120
            if ($durationInput.Value -gt 120) { $durationInput.Value = 12 }
            $durationInput.Enabled = $true
            $hint.Text = 'أدخل عدد الشهور: من 1 إلى 120.'
        } elseif ($planInput.SelectedIndex -eq 5) {
            $durationInput.Maximum = 3650
            $durationInput.Enabled = $true
            $hint.Text = 'أدخل عدد الأيام: من 1 إلى 3650.'
        } else {
            $durationInput.Enabled = $false
            $hint.Text = 'المدة محددة تلقائياً حسب نوع الاشتراك المختار.'
        }
    })
    $planInput.SelectedIndex = 1

    $generateButton.Add_Click({
        try {
            $customer = ([string]$customerInput.Text).Trim()
            if ([string]::IsNullOrWhiteSpace($customer)) { throw 'اكتب اسم العميل قبل إصدار الكود.' }
            $issuerApp = if ($appInput.SelectedIndex -eq 1) { 'hesabak-erp-local' } else { 'bakry-erp-local' }
            $applicationLabel = if ($appInput.SelectedIndex -eq 1) { 'حسابك ERP' } else { 'معرض البكري' }
            $rawId = ([string]$idInput.Text).Trim()
            if ($rawId -notmatch '^(?i)[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') { throw 'Installation ID غير صحيح. انسخه كما يظهر في شاشة التفعيل المحلية.' }
            $parsedId = New-Object System.Guid -ArgumentList $rawId
            $installId = $parsedId.ToString('D').ToLowerInvariant()
            $deviceFingerprint = ([string]$fingerprintInput.Text).Trim().ToLowerInvariant()
            if ($deviceFingerprint.Length -ne 64 -or $deviceFingerprint -notmatch '^[0-9a-f]{64}') { throw 'بصمة Windows يجب أن تكون 64 خانة SHA-256. انسخ البصمة من شاشة تفعيل نسخة EXE.' }
            if ([string]::IsNullOrEmpty($customer)) { throw 'اكتب اسم العميل قبل إصدار الكود حتى يسجل في سجل التراخيص.' }
            if ($customer.Length -gt 160) { throw 'اسم العميل يجب ألا يتجاوز 160 حرفاً.' }
            $now = [DateTime]::UtcNow
            $expires = $null
            $plan = ''
            $planLabel = ''
            switch ($planInput.SelectedIndex) {
                0 { $plan = 'permanent'; $planLabel = 'دائم' }
                1 { $plan = 'annual'; $planLabel = 'سنوي'; $expires = $now.AddMonths(12) }
                2 { $plan = 'semiannual'; $planLabel = 'نصف سنوي'; $expires = $now.AddMonths(6) }
                3 { $plan = 'quarterly'; $planLabel = 'ربع سنوي'; $expires = $now.AddMonths(3) }
                4 {
                    $months = [int]$durationInput.Value
                    if ($months -lt 1 -or $months -gt 120) { throw 'عدد الشهور يجب أن يكون بين 1 و120.' }
                    $plan = 'custom'; $planLabel = 'مدة مخصصة (' + $months + ' شهر)'; $expires = $now.AddMonths($months)
                }
                5 {
                    $days = [int]$durationInput.Value
                    if ($days -lt 1 -or $days -gt 3650) { throw 'عدد الأيام يجب أن يكون بين 1 و3650.' }
                    $plan = 'custom'; $planLabel = 'مدة مخصصة (' + $days + ' يوم)'; $expires = $now.AddDays($days)
                }
                default { throw 'اختر مدة الاشتراك أولاً.' }
            }
            if (Test-Path -LiteralPath $logPath) {
                $existingLog = [System.IO.File]::ReadAllText($logPath,[System.Text.Encoding]::UTF8)
                if ($existingLog.IndexOf('"' + $installId + '"',[StringComparison]::OrdinalIgnoreCase) -ge 0) {
                    $choice = [System.Windows.Forms.MessageBox]::Show('يوجد إصدار سابق مسجل لهذا Installation ID. الكود الجديد سيكون ترخيصاً بديلاً/تجديداً عند تفعيله، وقد يحل محل الترخيص السابق. هل تريد الاستمرار؟','تأكيد إعادة الإصدار',[System.Windows.Forms.MessageBoxButtons]::YesNo,[System.Windows.Forms.MessageBoxIcon]::Warning)
                    if ($choice -ne [System.Windows.Forms.DialogResult]::Yes) { throw 'تم إلغاء الإصدار بناءً على اختيارك.' }
                }
            }
            $licenseId = [Guid]::NewGuid().ToString('D').ToLowerInvariant()
            $nonce = [Guid]::NewGuid().ToString('D').ToLowerInvariant()
            $issuedAt = Get-UtcStamp $now
            $expiryJson = 'null'
            $expiryStamp = 'دائم'
            if ($null -ne $expires) {
                $expiryStamp = Get-UtcStamp $expires
                $expiryJson = '"' + $expiryStamp + '"'
            }
            $json = '{"app":"' + $issuerApp + '","version":1,"licenseId":"' + $licenseId + '","installationId":"' + $installId + '","deviceFingerprint":"' + $deviceFingerprint + '","customerName":' + (Json-Quote $customer) + ',"plan":"' + $plan + '","planLabel":' + (Json-Quote $planLabel) + ',"issuedAt":"' + $issuedAt + '","expiresAt":' + $expiryJson + ',"nonce":"' + $nonce + '","issuerKeyId":"bakry-issuer-p256-v1","features":["local-business-write","local-password-management"]}'
            $payloadPart = To-Base64Url ([System.Text.Encoding]::UTF8.GetBytes($json))
            $keyBlob = [System.Security.Cryptography.ProtectedData]::Unprotect([System.IO.File]::ReadAllBytes($protectedKeyPath),$dpapiEntropy,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)
            if (-not (Test-CngPrivateBlob $keyBlob)) { throw 'فشل التحقق من المفتاح الخاص المحمي في DPAPI.' }
            try {
                $signature = [BakryCngSigner]::SignData([System.Text.Encoding]::UTF8.GetBytes($payloadPart), $keyBlob)
            } finally { [Array]::Clear($keyBlob,0,$keyBlob.Length) }
            $publicBlob = [Convert]::FromBase64String('RUNTMSAAAACa2pxiBG+JjkBAM7faqyHKhRV2OkP+7+Fsy7GKAg1AIgU54LE9LeMx3HBi6rYoPf8S5ePI+TiHoKSrwwijmSvb')
            $signingInput = [System.Text.Encoding]::UTF8.GetBytes($payloadPart)
            if (-not [BakryCngSigner]::VerifyData($signingInput,$signature,$publicBlob)) { throw 'فشل التحقق المحلي من توقيع الكود. لم يتم عرضه أو تسجيله.' }
            $token = 'BKRY1.' + $payloadPart + '.' + (To-Base64Url $signature)
            $codeOutput.Text = $token
            $statusLabel.Text = 'تم إصدار ترخيص ' + $applicationLabel + ': ' + $planLabel + ' — الانتهاء: ' + $expiryStamp
            $statusLabel.ForeColor = [System.Drawing.Color]::DarkGreen

            try {
                if (-not (Test-Path -LiteralPath $logDirectory)) { [void][System.IO.Directory]::CreateDirectory($logDirectory) }
                if (-not (Test-Path -LiteralPath $logPath)) {
                    $header = 'Customer,InstallationId,LicenseId,Plan,IssuedAt,ExpiresAt' + "`r`n"
                    [System.IO.File]::AppendAllText($logPath, $header, [System.Text.Encoding]::UTF8)
                }
                $customer = $customer.Replace("`r", ' ').Replace("`n", ' ')
                $row = (Csv-Value $customer) + ',' + (Csv-Value $installId) + ',' + (Csv-Value $licenseId) + ',' + (Csv-Value $planLabel) + ',' + (Csv-Value $issuedAt) + ',' + (Csv-Value $expiryStamp) + "`r`n"
                [System.IO.File]::AppendAllText($logPath, $row, [System.Text.Encoding]::UTF8)
            } catch {
                [System.Windows.Forms.MessageBox]::Show('تم إصدار الكود، لكن تعذر حفظ سجل العمليات: ' + $_.Exception.Message, 'تنبيه', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Warning) | Out-Null
            }
        } catch {
            $statusLabel.Text = 'تعذر إصدار الترخيص.'
            $statusLabel.ForeColor = [System.Drawing.Color]::DarkRed
            [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'خطأ في إصدار الترخيص', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null
        }
    })

    $copyButton.Add_Click({
        if ([string]::IsNullOrEmpty($codeOutput.Text)) {
            [System.Windows.Forms.MessageBox]::Show('أصدر كوداً أولاً.', 'تنبيه') | Out-Null
        } else {
            [System.Windows.Forms.Clipboard]::SetText($codeOutput.Text)
            $statusLabel.Text = 'تم نسخ كود التفعيل.'
            $statusLabel.ForeColor = [System.Drawing.Color]::DarkGreen
        }
    })
    $saveButton.Add_Click({
        if ([string]::IsNullOrEmpty($codeOutput.Text)) {
            [System.Windows.Forms.MessageBox]::Show('أصدر كوداً أولاً.', 'تنبيه') | Out-Null
        } else {
            $dialog = New-Object System.Windows.Forms.SaveFileDialog
            $dialog.Filter = 'Text File (*.txt)|*.txt'
            $dialog.FileName = if ($appInput.SelectedIndex -eq 1) { 'Hesabak_Local_License.txt' } else { 'Bakry_Local_License.txt' }
            if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
                [System.IO.File]::WriteAllText($dialog.FileName, $codeOutput.Text, [System.Text.Encoding]::UTF8)
                $statusLabel.Text = 'تم حفظ الكود في الملف المحدد.'
            }
        }
    })
    $clearButton.Add_Click({
        $customerInput.Clear()
        $idInput.Clear()
        $codeOutput.Clear()
        $planInput.SelectedIndex = 1
        $durationInput.Value = 1
        $statusLabel.Text = 'تم مسح الحقول.'
        $statusLabel.ForeColor = [System.Drawing.Color]::DarkGreen
    })

    [void]$form.ShowDialog()
} catch {
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'Bakry ERP License Issuer', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null
    } catch {
        Write-Host $_.Exception.Message
        Read-Host 'اضغط Enter للإغلاق' | Out-Null
    }
    exit 1
}
) { throw 'بصمة Windows يجب أن تكون 64 خانة SHA-256. انسخ البصمة من شاشة تفعيل نسخة EXE.' }
            $customer = ([string]$customerInput.Text).Trim()
            if ([string]::IsNullOrEmpty($customer)) { throw 'اكتب اسم العميل قبل إصدار الكود حتى يسجل في سجل التراخيص.' }
            if ($customer.Length -gt 160) { throw 'اسم العميل يجب ألا يتجاوز 160 حرفاً.' }
            $now = [DateTime]::UtcNow
            $expires = $null
            $plan = ''
            $planLabel = ''
            switch ($planInput.SelectedIndex) {
                0 { $plan = 'permanent'; $planLabel = 'دائم' }
                1 { $plan = 'annual'; $planLabel = 'سنوي'; $expires = $now.AddMonths(12) }
                2 { $plan = 'semiannual'; $planLabel = 'نصف سنوي'; $expires = $now.AddMonths(6) }
                3 { $plan = 'quarterly'; $planLabel = 'ربع سنوي'; $expires = $now.AddMonths(3) }
                4 {
                    $months = [int]$durationInput.Value
                    if ($months -lt 1 -or $months -gt 120) { throw 'عدد الشهور يجب أن يكون بين 1 و120.' }
                    $plan = 'custom'; $planLabel = 'مدة مخصصة (' + $months + ' شهر)'; $expires = $now.AddMonths($months)
                }
                5 {
                    $days = [int]$durationInput.Value
                    if ($days -lt 1 -or $days -gt 3650) { throw 'عدد الأيام يجب أن يكون بين 1 و3650.' }
                    $plan = 'custom'; $planLabel = 'مدة مخصصة (' + $days + ' يوم)'; $expires = $now.AddDays($days)
                }
                default { throw 'اختر مدة الاشتراك أولاً.' }
            }
            if (Test-Path -LiteralPath $logPath) {
                $existingLog = [System.IO.File]::ReadAllText($logPath,[System.Text.Encoding]::UTF8)
                if ($existingLog.IndexOf('"' + $installId + '"',[StringComparison]::OrdinalIgnoreCase) -ge 0) {
                    $choice = [System.Windows.Forms.MessageBox]::Show('يوجد إصدار سابق مسجل لهذا Installation ID. الكود الجديد سيكون ترخيصاً بديلاً/تجديداً عند تفعيله، وقد يحل محل الترخيص السابق. هل تريد الاستمرار؟','تأكيد إعادة الإصدار',[System.Windows.Forms.MessageBoxButtons]::YesNo,[System.Windows.Forms.MessageBoxIcon]::Warning)
                    if ($choice -ne [System.Windows.Forms.DialogResult]::Yes) { throw 'تم إلغاء الإصدار بناءً على اختيارك.' }
                }
            }
            $licenseId = [Guid]::NewGuid().ToString('D').ToLowerInvariant()
            $nonce = [Guid]::NewGuid().ToString('D').ToLowerInvariant()
            $issuedAt = Get-UtcStamp $now
            $expiryJson = 'null'
            $expiryStamp = 'دائم'
            if ($null -ne $expires) {
                $expiryStamp = Get-UtcStamp $expires
                $expiryJson = '"' + $expiryStamp + '"'
            }
            $json = '{"app":"bakry-erp-local","version":1,"licenseId":"' + $licenseId + '","installationId":"' + $installId + '","customerName":' + (Json-Quote $customer) + ',"plan":"' + $plan + '","planLabel":' + (Json-Quote $planLabel) + ',"issuedAt":"' + $issuedAt + '","expiresAt":' + $expiryJson + ',"nonce":"' + $nonce + '","issuerKeyId":"bakry-issuer-p256-v1","features":["local-business-write","local-password-management"]}'
            $payloadPart = To-Base64Url ([System.Text.Encoding]::UTF8.GetBytes($json))
            $keyBlob = [System.Security.Cryptography.ProtectedData]::Unprotect([System.IO.File]::ReadAllBytes($protectedKeyPath),$dpapiEntropy,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)
            if (-not (Test-CngPrivateBlob $keyBlob)) { throw 'فشل التحقق من المفتاح الخاص المحمي في DPAPI.' }
            try {
                $signature = [BakryCngSigner]::SignData([System.Text.Encoding]::UTF8.GetBytes($payloadPart), $keyBlob)
            } finally { [Array]::Clear($keyBlob,0,$keyBlob.Length) }
            $publicBlob = [Convert]::FromBase64String('RUNTMSAAAACa2pxiBG+JjkBAM7faqyHKhRV2OkP+7+Fsy7GKAg1AIgU54LE9LeMx3HBi6rYoPf8S5ePI+TiHoKSrwwijmSvb')
            $signingInput = [System.Text.Encoding]::UTF8.GetBytes($payloadPart)
            if (-not [BakryCngSigner]::VerifyData($signingInput,$signature,$publicBlob)) { throw 'فشل التحقق المحلي من توقيع الكود. لم يتم عرضه أو تسجيله.' }
            $token = 'BKRY1.' + $payloadPart + '.' + (To-Base64Url $signature)
            $codeOutput.Text = $token
            $statusLabel.Text = 'تم إصدار الترخيص: ' + $planLabel + ' — الانتهاء: ' + $expiryStamp
            $statusLabel.ForeColor = [System.Drawing.Color]::DarkGreen

            try {
                if (-not (Test-Path -LiteralPath $logDirectory)) { [void][System.IO.Directory]::CreateDirectory($logDirectory) }
                if (-not (Test-Path -LiteralPath $logPath)) {
                    $header = 'Customer,InstallationId,LicenseId,Plan,IssuedAt,ExpiresAt' + "`r`n"
                    [System.IO.File]::AppendAllText($logPath, $header, [System.Text.Encoding]::UTF8)
                }
                $customer = $customer.Replace("`r", ' ').Replace("`n", ' ')
                $row = (Csv-Value $customer) + ',' + (Csv-Value $installId) + ',' + (Csv-Value $licenseId) + ',' + (Csv-Value $planLabel) + ',' + (Csv-Value $issuedAt) + ',' + (Csv-Value $expiryStamp) + "`r`n"
                [System.IO.File]::AppendAllText($logPath, $row, [System.Text.Encoding]::UTF8)
            } catch {
                [System.Windows.Forms.MessageBox]::Show('تم إصدار الكود، لكن تعذر حفظ سجل العمليات: ' + $_.Exception.Message, 'تنبيه', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Warning) | Out-Null
            }
        } catch {
            $statusLabel.Text = 'تعذر إصدار الترخيص.'
            $statusLabel.ForeColor = [System.Drawing.Color]::DarkRed
            [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'خطأ في إصدار الترخيص', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null
        }
    })

    $copyButton.Add_Click({
        if ([string]::IsNullOrEmpty($codeOutput.Text)) {
            [System.Windows.Forms.MessageBox]::Show('أصدر كوداً أولاً.', 'تنبيه') | Out-Null
        } else {
            [System.Windows.Forms.Clipboard]::SetText($codeOutput.Text)
            $statusLabel.Text = 'تم نسخ كود التفعيل.'
            $statusLabel.ForeColor = [System.Drawing.Color]::DarkGreen
        }
    })
    $saveButton.Add_Click({
        if ([string]::IsNullOrEmpty($codeOutput.Text)) {
            [System.Windows.Forms.MessageBox]::Show('أصدر كوداً أولاً.', 'تنبيه') | Out-Null
        } else {
            $dialog = New-Object System.Windows.Forms.SaveFileDialog
            $dialog.Filter = 'Text File (*.txt)|*.txt'
            $dialog.FileName = 'Bakry_Local_License.txt'
            if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
                [System.IO.File]::WriteAllText($dialog.FileName, $codeOutput.Text, [System.Text.Encoding]::UTF8)
                $statusLabel.Text = 'تم حفظ الكود في الملف المحدد.'
            }
        }
    })
    $clearButton.Add_Click({
        $customerInput.Clear()
        $idInput.Clear()
        $codeOutput.Clear()
        $planInput.SelectedIndex = 1
        $durationInput.Value = 1
        $statusLabel.Text = 'تم مسح الحقول.'
        $statusLabel.ForeColor = [System.Drawing.Color]::DarkGreen
    })

    [void]$form.ShowDialog()
} catch {
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'Bakry ERP License Issuer', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null
    } catch {
        Write-Host $_.Exception.Message
        Read-Host 'اضغط Enter للإغلاق' | Out-Null
    }
    exit 1
}
