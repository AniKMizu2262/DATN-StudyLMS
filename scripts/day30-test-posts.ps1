& {
    $ErrorActionPreference = 'Stop'
    $base = 'http://localhost:3000/api'
    function Api {
        param($Name, $Method, $Endpoint, $Token = '', $Body = $null, $Expected = 200)
        $p = @{ Uri = "$base$Endpoint"; Method = $Method; UseBasicParsing = $true; ErrorAction = 'Stop' }
        if ($Token) { $p.Headers = @{ Authorization = "Bearer $Token" } }
        if ($null -ne $Body) {
            $p.ContentType = 'application/json; charset=utf-8'
            $p.Body = [Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Depth 10 -Compress))
        }
        $data = $null; $details = ''
        try {
            $r = Invoke-WebRequest @p
            $status = [int]$r.StatusCode
            $details = $r.Content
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
        $cred = [PSCredential]::new($email, (Read-Host "$Role password" -AsSecureString))
        $login = Api "$Role login" POST '/auth/login' '' @{ email = $email; password = $cred.GetNetworkCredential().Password }
        if (-not $login.data.token) { throw 'Missing JWT' }
        return $login.data.token
    }
    Write-Host '===== DAY30 CLASS POSTS AND COMMENTS =====' -ForegroundColor Cyan
    $teacher = Login 'TEACHER' 'teacher.test@kdocument.local'
    $student = Login 'STUDENT' 'student.test@kdocument.local'
    $tc = Api 'Teacher classes' GET '/classes/mine' $teacher
    $sc = Api 'Student classes' GET '/classes/mine' $student
    $shared = @($tc.data | Where-Object { $_.status -eq 'ACTIVE' -and $_.class_id -in @($sc.data.class_id) })
    if (-not $shared.Count) { throw 'No shared ACTIVE class.' }
    $shared | Format-Table class_id,class_name,status | Out-Host
    $classId = [int](Read-Host 'Select TEST class_id')
    if ($classId -notin @($shared.class_id)) { throw 'Select a displayed class.' }
    $ep = "/classes/$classId/posts"
    $null = Api 'Unauthenticated access blocked' GET $ep '' $null 401
    $null = Api 'Student reads feed' GET $ep $student
    $null = Api 'Teacher reads feed' GET $ep $teacher
    $null = Api 'Student cannot create post' POST $ep $student @{ title = 'Unauthorized' } 403
    $null = Api 'Empty title rejected' POST $ep $teacher @{ title = ' ' } 400
    $null = Api 'Duplicate attachments rejected' POST $ep $teacher @{ title = 'Duplicate'; document_ids = @(1,1) } 400
    $null = Api 'More than ten attachments rejected' POST $ep $teacher @{ title = 'Too many'; document_ids = @(1..11) } 400
    $null = Api 'Student cannot list attachment candidates' GET "$ep/available-documents" $student $null 403
    $available = Api 'Teacher lists available documents' GET "$ep/available-documents" $teacher
    $legacy = Api 'Legacy classroom materials still readable' GET "/classes/$classId/materials" $teacher
    $legacyIds = @($legacy.data.document_id)
    $docs = @($available.data)
    $ids = @()
    if ($docs.Count -gt 0) {
        $docs | Format-Table document_id,title | Out-Host
        $suggested = @($docs | Where-Object { $_.document_id -in $legacyIds } | Select-Object -First 2 | ForEach-Object { $_.document_id })
        $choice = Read-Host "Enter 1 or 2 existing PDF IDs separated by comma; Enter uses $($suggested -join ','); 0 skips attachments"
        if ($choice -eq '0') { $ids = @() }
        elseif ($choice) { $ids = @($choice.Split(',') | ForEach-Object { [int]$_.Trim() }) }
        else { $ids = $suggested }
        foreach ($docId in $ids) { if ($docId -notin @($docs.document_id)) { throw 'Invalid document selection.' } }
    }
    if (-not $ids.Count) { Write-Warning 'Attachment tests skipped: no physical PDF selected.' }
    $postId = $null; $archivedByTest = $false
    try {
        $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        $post = Api 'Teacher publishes post' POST $ep $teacher @{ title = "DAY30 POST TEST $stamp"; content = 'Read the attached materials.'; document_ids = $ids } 201
        $postId = $post.data.post_id
        $item = "$ep/$postId"
        Assert-True ($postId -gt 0) 'Post ID returned'
        $detail = Api 'Student reads published post' GET $item $student
        Assert-True (@($detail.data.documents).Count -eq $ids.Count) 'Attachment count matches'
        foreach ($docId in $ids) { Assert-True ($docId -in @($detail.data.documents.document_id)) "Attached document $docId retained" }
        $list = Api 'Student sees post in feed' GET $ep $student
        Assert-True ($postId -in @($list.data.post_id)) 'New post appears in feed'
        $null = Api 'Student cannot edit post' PATCH $item $student @{title='Unauthorized'} 403
        $null = Api 'Student cannot delete post' DELETE $item $student $null 403
        $edited = Api 'Teacher edits post' PATCH $item $teacher @{title="DAY30 EDITED $stamp"; content='Updated instructions'}
        Assert-True ($edited.data.content -eq 'Updated instructions' -and @($edited.data.documents).Count -eq $ids.Count) 'Edit preserves attachment links'
        $null = Api 'Empty comment rejected' POST "$item/comments" $student @{content=' '} 400
        $null = Api 'Oversized comment rejected' POST "$item/comments" $student @{content=('x' * 2001)} 400
        $c1 = Api 'Student asks question' POST "$item/comments" $student @{content='Can you explain this topic?'} 201
        $c2 = Api 'Teacher answers' POST "$item/comments" $teacher @{content='Read the first section.'} 201
        $comment1 = "$item/comments/$($c1.data.comment_id)"
        $comment2 = "$item/comments/$($c2.data.comment_id)"
        $comments = Api 'Student reads discussion' GET "$item/comments" $student
        Assert-True (@($comments.data).Count -eq 2) 'Both comments visible'
        $detail = Api 'Read updated post count' GET $item $teacher
        Assert-True ($detail.data.comment_count -eq 2) 'Comment count correct'
        $c1edit = Api 'Student edits own comment' PATCH $comment1 $student @{content='Updated question'}
        Assert-True ($c1edit.data.content -eq 'Updated question') 'Comment edit saved'
        $null = Api 'Teacher cannot edit student comment' PATCH $comment1 $teacher @{content='Unauthorized'} 403
        $null = Api 'Student cannot edit teacher comment' PATCH $comment2 $student @{content='Unauthorized'} 403
        $null = Api 'Student cannot delete teacher comment' DELETE $comment2 $student $null 403
        $null = Api 'Teacher deletes student comment for moderation' DELETE $comment1 $teacher
        $c3 = Api 'Student adds another comment' POST "$item/comments" $student @{content='Thanks'} 201
        $null = Api 'Student deletes own comment' DELETE "$item/comments/$($c3.data.comment_id)" $student
        $null = Api 'Deleted comment not editable' PATCH "$item/comments/$($c3.data.comment_id)" $student @{content='Gone'} 404
        $archive = Read-Host 'Test archive/restore this TEST class? [y/N]'
        if ($archive -eq 'y') {
            $null = Api 'Archive test class' PATCH "/classes/$classId/status" $teacher @{status='ARCHIVED'}
            $archivedByTest = $true
            $null = Api 'Archived feed remains readable' GET $ep $student
            $null = Api 'Archived comments remain readable' GET "$item/comments" $student
            $null = Api 'Archived class blocks comments' POST "$item/comments" $student @{content='Blocked'} 409
            $null = Api 'Archived class blocks post edits' PATCH $item $teacher @{title='Blocked'} 409
            $null = Api 'Archived class blocks post deletion' DELETE $item $teacher $null 409
            $null = Api 'Restore test class' PATCH "/classes/$classId/status" $teacher @{status='ACTIVE'}
            $archivedByTest = $false
        } else { Write-Warning 'Archive tests skipped.' }
        if ($ids.Count) {
            $noDocs = Api 'Teacher removes attachment links' PATCH $item $teacher @{document_ids=@()}
            Assert-True (@($noDocs.data.documents).Count -eq 0) 'Attachment links removed'
            $restored = Api 'Teacher reattaches documents' PATCH $item $teacher @{document_ids=$ids}
            Assert-True (@($restored.data.documents).Count -eq $ids.Count) 'Links restored'
        }
        $null = Api 'Teacher deletes test post' DELETE $item $teacher
        $postId = $null
        $null = Api 'Deleted post inaccessible' GET $item $student $null 404
        $null = Api 'Deleted post comments inaccessible' GET "$item/comments" $student $null 404
        $after = Api 'Legacy classroom materials unaffected' GET "/classes/$classId/materials" $teacher
        foreach ($oldId in $legacyIds) { Assert-True ($oldId -in @($after.data.document_id)) "Legacy document $oldId retained" }
        if ($ids.Count) {
            $afterDocs = Api 'Original documents still available' GET "$ep/available-documents" $teacher
            foreach ($docId in $ids) { Assert-True ($docId -in @($afterDocs.data.document_id)) "Original document $docId retained" }
        }
        Write-Host 'ALL DAY30 CLASS POSTS AND COMMENTS TESTS PASSED' -ForegroundColor Green
    } finally {
        if ($archivedByTest) {
            try { $null = Api 'Cleanup: restore class' PATCH "/classes/$classId/status" $teacher @{status='ACTIVE'} } catch { Write-Warning "Restore class $classId manually: $_" }
        }
        if ($postId) {
            try { $null = Api 'Cleanup: delete test post' DELETE "$ep/$postId" $teacher } catch { Write-Warning "Delete test post $postId manually: $_" }
        }
    }
}
