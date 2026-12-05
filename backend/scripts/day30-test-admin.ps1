$ErrorActionPreference = 'Stop'
$base = 'http://localhost:3000/api'
function Login-Account($role) {
    $email = Read-Host "$role email"
    $credential = [PSCredential]::new($email, (Read-Host "$role password" -AsSecureString))
    $body = @{email=$email; password=$credential.GetNetworkCredential().Password} | ConvertTo-Json
    $result = Invoke-RestMethod -Uri "$base/auth/login" -Method Post -ContentType 'application/json' -Body $body
    if (-not $result.success -or -not $result.data.token) { throw "$role login failed" }
    return $result.data.token
}
function Test-Overview($name, $token, $expected) {
    $headers = @{}
    if ($token) { $headers.Authorization = "Bearer $token" }
    $response = $null
    try {
        $response = Invoke-WebRequest -Uri "$base/admin/overview" -Headers $headers -UseBasicParsing
        $status = [int]$response.StatusCode
    } catch {
        if (-not $_.Exception.Response) { throw }
        $status = [int]$_.Exception.Response.StatusCode
        if ($status -ne $expected) { Write-Host $_.ErrorDetails.Message -ForegroundColor Red }
    }
    if ($status -ne $expected) { throw "$name - HTTP $status; expected $expected" }
    if ($expected -eq 200) {
        $payload = $response.Content | ConvertFrom-Json
        if (-not $payload.success -or $null -eq $payload.data.totals.users_total -or $null -eq $payload.data.totals.questions_total) { throw 'Invalid overview payload' }
        $payload.data.totals | Format-List | Out-Host
    }
    Write-Host "[PASS] $name - HTTP $status" -ForegroundColor Green
}
Test-Overview 'No token' '' 401
$admin = Login-Account 'ADMIN'
Test-Overview 'Admin statistics' $admin 200
$teacher = Login-Account 'TEACHER'
Test-Overview 'Teacher denied' $teacher 403
$student = Login-Account 'STUDENT'
Test-Overview 'Student denied' $student 403
Write-Host 'ALL DAY30 ADMIN TESTS PASSED' -ForegroundColor Green
