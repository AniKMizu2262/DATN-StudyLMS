& {
    $ErrorActionPreference = 'Stop'
    $base = 'http://localhost:3000/api'
    $utf8 = [System.Text.Encoding]::UTF8

    function Request-Api {
        param($Name, $Method, $Endpoint, $Token = '', $Body = $null, $Expected = 200, [switch]$Multipart, [int]$FileCount = 0)
        $p = @{ Uri = "$base$Endpoint"; Method = $Method; UseBasicParsing = $true; ErrorAction = 'Stop' }
        if ($Token) { $p.Headers = @{ Authorization = "Bearer $Token" } }
        if ($null -ne $Body) {
            if ($Multipart -or $FileCount -gt 0) {
                $boundary = 'Kdocument-' + [guid]::NewGuid().ToString('N')
                # ASCII fixture, UTF-8 JSON. Works in Windows PowerShell 5.1 and PowerShell 7.
                $json = $Body | ConvertTo-Json -Depth 10 -Compress
                $payload = "--$boundary`r`nContent-Disposition: form-data; name=`"payload`"`r`n`r`n$json`r`n"
                if ($FileCount -gt 0) {
                    for ($i = 1; $i -le $FileCount; $i++) {
                        $payload += "--$boundary`r`nContent-Disposition: form-data; name=`"attachment`"; filename=`"multi-$i.txt`"`r`nContent-Type: text/plain`r`n`r`nMULTI FILE $i`r`n"
                    }
                } else {
                    $payload += "--$boundary`r`nContent-Disposition: form-data; name=`"attachment`"; filename=`"day29-test.txt`"`r`nContent-Type: text/plain`r`n`r`nDAY29 FILE TEST`r`n"
                }
                $payload += "--$boundary--`r`n"
                $p.ContentType = "multipart/form-data; boundary=$boundary"
                $p.Body = $utf8.GetBytes($payload)
            } else {
                $p.ContentType = 'application/json; charset=utf-8'
                $p.Body = $utf8.GetBytes(($Body | ConvertTo-Json -Depth 10 -Compress))
            }
        }
        $data = $null; $details = ''
        try {
            $r = Invoke-WebRequest @p
            $status = [int]$r.StatusCode
            if ($r.Content) { $data = $r.Content | ConvertFrom-Json }
        } catch {
            if (-not $_.Exception.Response) { throw }
            $status = [int]$_.Exception.Response.StatusCode
            $details = $_.ErrorDetails.Message
        }
        if ($status -ne $Expected -or ($status -lt 400 -and $data.success -ne $true)) {
            Write-Host "[FAIL] $Name - HTTP $status (expected $Expected)" -ForegroundColor Red
            Write-Host $details
            throw "Test failed: $Name"
        }
        Write-Host "[PASS] $Name - HTTP $status" -ForegroundColor Green
        return $data
    }
    function Assert-True($Condition, $Name) {
        if (-not $Condition) { throw "Assertion failed: $Name" }
        Write-Host "[PASS] $Name" -ForegroundColor Green
    }
    function Login($Role, $DefaultEmail) {
        $email = Read-Host "$Role email [$DefaultEmail]"
        if (-not $email) { $email = $DefaultEmail }
        $password = Read-Host "$Role password" -AsSecureString
        $cred = [PSCredential]::new($email, $password)
        $login = Request-Api "$Role login" POST '/auth/login' '' @{ email = $email; password = $cred.GetNetworkCredential().Password }
        if (-not $login.data.token) { throw 'Missing JWT' }
        return $login.data.token
    }
    function Check-File($Name, $Endpoint, $Token, $Content = 'DAY29 FILE TEST') {
        $tmp = [System.IO.Path]::GetTempFileName()
        try {
            Invoke-WebRequest -Uri "$base$Endpoint" -Headers @{ Authorization = "Bearer $Token" } -UseBasicParsing -OutFile $tmp -ErrorAction Stop
            Assert-True ([System.IO.File]::ReadAllText($tmp) -ceq $Content) $Name
        } finally { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
    }

    Write-Host '===== DAY29 MULTI-FILE SUBMISSION TEST =====' -ForegroundColor Cyan
    $teacher = Login 'TEACHER' 'teacher.test@kdocument.local'
    $student = Login 'STUDENT' 'student.test@kdocument.local'
    $tc = Request-Api 'Teacher classes' GET '/classes/mine' $teacher
    $sc = Request-Api 'Student classes' GET '/classes/mine' $student
    $studentClassIds = @($sc.data | ForEach-Object { $_.class_id })
    $shared = @($tc.data | Where-Object { $_.status -eq 'ACTIVE' -and $_.class_id -in $studentClassIds })
    if ($shared.Count -eq 0) { throw 'No shared ACTIVE class. Join the student to a test class first.' }
    $shared | Format-Table class_id, class_name, status | Out-Host
    $classId = [int](Read-Host 'Select TEST class_id')
    if ($classId -notin @($shared.class_id)) { throw 'Select a class from the displayed list.' }
    $ep = "/classes/$classId/assignments"
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $future = [DateTime]::UtcNow.AddDays(7).ToString('yyyy-MM-ddTHH:mm:ssZ')
    $past = [DateTime]::UtcNow.AddDays(-1).ToString('yyyy-MM-ddTHH:mm:ssZ')

    # Verify draft confidentiality and leave no draft behind.
    $draftId = $null
    try {
        $draft = Request-Api 'Teacher creates draft with file' POST $ep $teacher @{ title = "DAY29 DRAFT $stamp"; status = 'DRAFT' } 201 -Multipart
        $draftId = $draft.data.assignment_id
        $list = Request-Api 'Student reads assignments' GET $ep $student
        Assert-True ($draftId -notin @($list.data.assignment_id)) 'Draft hidden from student list'
        $null = Request-Api 'Student cannot read draft' GET "$ep/$draftId" $student $null 404
        $null = Request-Api 'Student cannot download draft file' GET "$ep/$draftId/attachment" $student $null 404
        $null = Request-Api 'Student cannot submit to draft' PUT "$ep/$draftId/submission" $student @{ answer_text = 'test' } 404
    } finally {
        if ($draftId) { $null = Request-Api 'Delete test draft' DELETE "$ep/$draftId" $teacher }
    }

    $a = Request-Api 'Teacher publishes test assignment with file' POST $ep $teacher @{ title = "DAY29 MULTI-FILE E2E $stamp"; instructions = 'Submit your answer'; max_score = 10; due_at = $future } 201 -Multipart
    $id = $a.data.assignment_id
    $item = "$ep/$id"
    Write-Host "TEST ASSIGNMENT ID: $id" -ForegroundColor Yellow
    Assert-True ($a.data.status -eq 'PUBLISHED') 'Direct publish still works'
    $detail = Request-Api 'Student opens published assignment' GET $item $student
    Assert-True ($null -eq $detail.data.my_submission) 'No previous submission'
    Check-File 'Student downloads original question file' "$item/attachment" $student
    $null = Request-Api 'Student cannot create assignments' POST $ep $student @{ title = 'Unauthorized' } 403
    $null = Request-Api 'Student cannot list other submissions' GET "$item/submissions" $student $null 403
    $null = Request-Api 'Empty submission rejected' PUT "$item/submission" $student @{ answer_text = ' ' } 400
    $first = Request-Api 'Student submits text' PUT "$item/submission" $student @{ answer_text = 'First answer' } 201
    $studentId = $first.data.student_id
    Assert-True ($first.data.answer_text -eq 'First answer' -and $null -eq $first.data.score) 'Submission saved ungraded'
    $second = Request-Api 'Student resubmits with file' PUT "$item/submission" $student @{ answer_text = 'Updated answer' } 200 -Multipart
    Assert-True ($second.data.original_name -eq 'day29-test.txt' -and $second.data.answer_text -eq 'Updated answer') 'File and text metadata saved'
    Check-File 'Student downloads own file' "$item/submission/attachment" $student
    $null = Request-Api 'Student updates text keeping original file' PUT "$item/submission" $student @{ answer_text = 'Final answer'; keep_attachment = $true }
    Check-File 'Teacher downloads student file' "$item/submissions/$studentId/attachment" $teacher
    $null = Request-Api 'Student cannot access teacher download route' GET "$item/submissions/$studentId/attachment" $student $null 403
    $roster = Request-Api 'Teacher lists submissions' GET "$item/submissions" $teacher
    $entry = $roster.data | Where-Object { $_.student_id -eq $studentId } | Select-Object -First 1
    Assert-True ($entry.submission.answer_text -eq 'Final answer') 'Teacher sees latest submission'
    $multi = Request-Api 'Keep original and upload two additional files' PUT "$item/submission" $student @{ answer_text = 'Multiple files'; keep_file_ids = @(1) } 200 -FileCount 2
    Assert-True (@($multi.data.attachments).Count -eq 3) 'Three files saved'
    Check-File 'Student downloads second file' "$item/submission/attachment/2" $student 'MULTI FILE 1'
    Check-File 'Teacher downloads third file' "$item/submissions/$studentId/attachment/3" $teacher 'MULTI FILE 2'
    $null = Request-Api 'Student cannot use teacher multi-file route' GET "$item/submissions/$studentId/attachment/2" $student $null 403
    $null = Request-Api 'Nonexistent file rejected' GET "$item/submission/attachment/5" $student $null 404
    $null = Request-Api 'Reject six files' PUT "$item/submission" $student @{ answer_text = 'Too many'; keep_file_ids = @() } 400 -FileCount 6
    $null = Request-Api 'Reject combined count over five' PUT "$item/submission" $student @{ keep_file_ids = @(1,2,3) } 400 -FileCount 3
    $null = Request-Api 'Reject invalid retained ID' PUT "$item/submission" $student @{ keep_file_ids = @(5) } 400
    $null = Request-Api 'Reject duplicate retained ID' PUT "$item/submission" $student @{ keep_file_ids = @(1,1) } 400
    $null = Request-Api 'Reject removing all content' PUT "$item/submission" $student @{ keep_file_ids = @() } 400
    $kept = Request-Api 'Remove original first file and keep two others' PUT "$item/submission" $student @{ answer_text = 'Final answer'; keep_file_ids = @(2,3) }
    Assert-True (@($kept.data.attachments).Count -eq 2 -and $kept.data.original_name -eq 'multi-1.txt') 'Remaining files promoted correctly'
    Check-File 'First remaining file intact' "$item/submission/attachment/1" $student 'MULTI FILE 1'
    Check-File 'Second remaining file intact' "$item/submissions/$studentId/attachment/2" $teacher 'MULTI FILE 2'
    $null = Request-Api 'Removed slot no longer exists' GET "$item/submission/attachment/3" $student $null 404
    $studentList = Request-Api 'Student list includes all file metadata' GET $ep $student
    $studentRow = $studentList.data | Where-Object { $_.assignment_id -eq $id } | Select-Object -First 1
    Assert-True (@($studentRow.my_submission.attachments).Count -eq 2) 'Student list shows two files'
    $roster = Request-Api 'Teacher roster includes all file metadata' GET "$item/submissions" $teacher
    $entry = $roster.data | Where-Object { $_.student_id -eq $studentId } | Select-Object -First 1
    Assert-True (@($entry.submission.attachments).Count -eq 2) 'Teacher sees both files'
    $null = Request-Api 'Set deadline in past' PATCH $item $teacher @{ due_at = $past }
    $null = Request-Api 'Late submission blocked' PUT "$item/submission" $student @{ answer_text = 'Late' } 409
    $null = Request-Api 'Extend deadline' PATCH $item $teacher @{ due_at = $future }
    $null = Request-Api 'Close assignment' PATCH "$item/status" $teacher @{ status = 'CLOSED' }
    $null = Request-Api 'Closed assignment blocks submission' PUT "$item/submission" $student @{ answer_text = 'Closed' } 409
    $null = Request-Api 'Reopen assignment' PATCH "$item/status" $teacher @{ status = 'PUBLISHED' }
    $null = Request-Api 'Student cannot grade' PATCH "$item/submissions/$studentId/grade" $student @{ score = 10 } 403
    $null = Request-Api 'Grade above maximum rejected' PATCH "$item/submissions/$studentId/grade" $teacher @{ score = 11 } 400
    $zero = Request-Api 'Teacher grades zero' PATCH "$item/submissions/$studentId/grade" $teacher @{ score = 0; feedback = 'Zero is valid' }
    Assert-True ($null -ne $zero.data.score -and [decimal]$zero.data.score -eq 0) 'Zero is a real grade'
    $null = Request-Api 'Graded submission cannot be overwritten' PUT "$item/submission" $student @{ answer_text = 'Overwrite' } 409
    $null = Request-Api 'Graded files cannot be replaced' PUT "$item/submission" $student @{ keep_file_ids = @() } 409 -FileCount 2
    $null = Request-Api 'Maximum score locked after grading' PATCH $item $teacher @{ max_score = 20 } 409
    $null = Request-Api 'Teacher corrects grade' PATCH "$item/submissions/$studentId/grade" $teacher @{ score = 9.5; feedback = 'Good work' }
    $result = Request-Api 'Student sees own grade' GET $item $student
    Assert-True ($result.data.my_submission.student_id -eq $studentId -and [decimal]$result.data.my_submission.score -eq 9.5 -and $result.data.my_submission.feedback -eq 'Good work') 'Own grade and feedback correct'
    $null = Request-Api 'Close completed test assignment' PATCH "$item/status" $teacher @{ status = 'CLOSED' }
    Write-Host "CLASS ID: $classId | ASSIGNMENT ID: $id | STUDENT ID: $studentId"
    Write-Host 'ALL DAY29 MULTI-FILE TESTS PASSED' -ForegroundColor Green
}
