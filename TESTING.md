# Testing Guide - Document Annotation & Evidence Search POC

## Quick Start Testing

### Prerequisites
- Backend running on `http://localhost:3000`
- Frontend running on `http://localhost:5173`
- Browser with JavaScript enabled

## Manual Testing Workflow

### Test 1: Document Upload and Display

**Steps:**
1. Open http://localhost:5173 in browser
2. Click on the "Choose File" button or drag-drop a file
3. Verify document loads and displays content

**Expected Results:**
- ✅ File upload succeeds
- ✅ Document info shown (file name, size, type)
- ✅ Source document section displays sample content

**Test Files:** Use sample DOCX, PPTX, or PDF

---

### Test 2: Text Selection and Highlighting

**Steps:**
1. After document upload, try to select text in the source document
2. Select: "Cough tab with 0.5mg of phosphate"
3. Release mouse

**Expected Results:**
- ✅ Selected text appears in "Selected Text" box
- ✅ Text highlighted visually in document
- ✅ "Find Evidence" button becomes enabled

---

### Test 3: Exact Match Search

**Steps:**
1. Highlight: "Cough tab with 0.5mg of phosphate"
2. Enter any URL in "Supporting Document URL"
3. Click "Find Evidence"
4. Wait for processing

**Expected Results:**
- ✅ Search completes within 1 second
- ✅ Confidence score: ~95-100%
- ✅ Match type: "exact"
- ✅ Location shows: Page 1, Para X
- ✅ Annotation created in list

---

### Test 4: Fuzzy Match Search

**Steps:**
1. Highlight partial text: "Cough tab with 0.5mg"
2. Click "Find Evidence"
3. Observe confidence and match type

**Expected Results:**
- ✅ Confidence score: ~85-95%
- ✅ Match type: "fuzzy"
- ✅ Still finds the complete phrase in document

---

### Test 5: Case-Insensitive Match

**Steps:**
1. Highlight: "COUGH TAB WITH 0.5MG OF PHOSPHATE"
2. Click "Find Evidence"

**Expected Results:**
- ✅ Confidence score: ~95%
- ✅ Match type: "exact"
- ✅ Matches lowercase version in document

---

### Test 6: Multiple Annotations

**Steps:**
1. Create 3 different annotations with different texts
2. Scroll down to "Annotations" section
3. Verify all 3 appear in the list

**Expected Results:**
- ✅ All annotations listed
- ✅ Each shows correct highlighted text
- ✅ Each shows correct confidence score
- ✅ Each shows correct location

---

### Test 7: Annotation Management

**Steps:**
1. Create an annotation
2. Click archive button on an annotation
3. Verify it's hidden from list
4. Create another and delete it
5. Verify it's gone

**Expected Results:**
- ✅ Archive toggles status
- ✅ Delete removes annotation
- ✅ List updates in real-time
- ✅ No errors displayed

---

## API Testing

### Test Backend Health

```bash
curl http://localhost:3000/health
```

**Expected Response:**
```json
{
  "status": "ok",
  "timestamp": "2026-06-15T10:30:00.000Z"
}
```

---

### Test Document Upload (API)

```bash
# Create a test file
echo "Test document content" > test.txt

# Upload it (convert to DOCX for real test)
curl -X POST http://localhost:3000/api/v1/documents \
  -H "X-User-Id: test-user" \
  -F "file=@test.txt"
```

**Expected Response:**
```json
{
  "documentId": "uuid-...",
  "fileName": "test.txt",
  "contentType": "docx",
  "size": 23,
  "message": "Document uploaded successfully"
}
```

---

### Test Create Annotation (API)

```bash
curl -X POST http://localhost:3000/api/v1/annotations \
  -H "Content-Type: application/json" \
  -H "X-User-Id: test-user" \
  -d '{
    "sourceDocumentId": "uuid-source",
    "highlightedText": "Cough tab with 0.5mg of phosphate",
    "highlightStartOffset": 0,
    "highlightEndOffset": 35,
    "searchQuery": "Cough tab with 0.5mg of phosphate",
    "supportingDocumentUrl": "https://example.com/doc.pdf",
    "userComment": "Found supporting evidence"
  }'
```

**Expected Response:**
```json
{
  "annotationId": "uuid-...",
  "sourceDocumentId": "uuid-source",
  "highlightedText": "Cough tab with 0.5mg of phosphate",
  "locationReference": {
    "matchedText": "Cough tab with 0.5mg of phosphate",
    "confidence": 0.98,
    "matchType": "exact",
    "pageNumber": 1,
    "paragraphNumber": 5
  },
  "createdAt": "2026-06-15T10:30:00.000Z",
  "status": "active"
}
```

---

### Test List Annotations (API)

```bash
curl "http://localhost:3000/api/v1/annotations" \
  -H "X-User-Id: test-user"
```

**Expected Response:**
```json
{
  "annotations": [
    { /* annotation 1 */ },
    { /* annotation 2 */ }
  ],
  "pagination": {
    "total": 2,
    "limit": 20,
    "offset": 0
  }
}
```

---

### Test Get Single Annotation (API)

```bash
curl "http://localhost:3000/api/v1/annotations/annotation-id-here" \
  -H "X-User-Id: test-user"
```

**Expected Response:**
```json
{
  "annotationId": "annotation-id-here",
  "sourceDocumentId": "uuid-source",
  /* full annotation data */
}
```

---

### Test Update Annotation (API)

```bash
curl -X PATCH http://localhost:3000/api/v1/annotations/annotation-id \
  -H "Content-Type: application/json" \
  -H "X-User-Id: test-user" \
  -d '{
    "userComment": "Updated comment",
    "tags": ["verified", "important"]
  }'
```

**Expected Response:**
```json
{
  "annotationId": "annotation-id",
  "userComment": "Updated comment",
  "tags": ["verified", "important"],
  "updatedAt": "2026-06-15T10:31:00.000Z"
}
```

---

### Test Delete Annotation (API)

```bash
curl -X DELETE http://localhost:3000/api/v1/annotations/annotation-id \
  -H "X-User-Id: test-user"
```

**Expected Response:**
- HTTP 204 No Content (empty response)

---

## Error Testing

### Test 1: Missing Required Fields

```bash
curl -X POST http://localhost:3000/api/v1/annotations \
  -H "Content-Type: application/json" \
  -d '{
    "highlightedText": "Some text"
    # Missing required fields
  }'
```

**Expected:**
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Missing required fields"
  }
}
```

---

### Test 2: Invalid Document Format

- Try uploading a .txt, .exe, or other unsupported file
- Should fail with error message

**Expected:**
```json
{
  "error": {
    "code": "UNSUPPORTED_FORMAT",
    "message": "Supported formats: DOCX, PPTX, PDF"
  }
}
```

---

### Test 3: Non-existent Annotation

```bash
curl http://localhost:3000/api/v1/annotations/nonexistent-id
```

**Expected:**
```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Annotation not found"
  }
}
```

---

## Performance Testing

### Measure Text Matching Speed

1. Upload a large document (5MB+)
2. Highlight text
3. Click "Find Evidence"
4. Check browser console for timing

**Expected:**
- ✅ Parsing: < 2 seconds
- ✅ Matching: < 500ms
- ✅ Total: < 3 seconds

---

### Test with Multiple Annotations

1. Create 50+ annotations
2. Load annotation list
3. Verify no significant slowdown

**Expected:**
- ✅ List loads in < 1 second
- ✅ Smooth scrolling
- ✅ No UI freezes

---

## Browser Console Testing

### Check for Errors

1. Open Developer Tools (F12)
2. Go to Console tab
3. Perform actions in the UI
4. Verify no errors appear

**Expected:**
- ✅ No red error messages
- ✅ No warnings for missing dependencies
- ✅ Network requests show 200-201 status

---

### Monitor Network Requests

1. Open Developer Tools > Network tab
2. Perform annotation creation
3. Observe requests

**Expected:**
- ✅ POST /api/v1/annotations returns 201
- ✅ GET requests return 200
- ✅ No 4xx or 5xx errors

---

## Document Format Testing

### Test DOCX Support

**Sample Content:**
- Paragraph with "Cough tab with 0.5mg of phosphate"
- Multiple paragraphs
- Different formatting

**Test:**
- Upload DOCX
- Highlight "Cough tab with 0.5mg of phosphate"
- Search and verify match

**Expected:**
- ✅ Text found
- ✅ Correct paragraph number
- ✅ High confidence

---

### Test PDF Support

**Sample Content:**
- PDF with text "Cough tab with 0.5mg of phosphate"
- Multiple pages

**Test:**
- Upload PDF
- Highlight text
- Search and verify

**Expected:**
- ✅ Text extracted correctly
- ✅ Page number identified
- ✅ Match found

---

### Test PPTX Support

**Sample Content:**
- PowerPoint with "Cough tab with 0.5mg of phosphate" in a slide

**Test:**
- Upload PPTX
- Highlight text
- Search

**Expected:**
- ✅ Text extracted from slide
- ✅ Slide number identified
- ✅ Match found

---

## Text Matching Strategy Testing

### Exact Match Test
```
Source: "Cough tab with 0.5mg of phosphate"
Target: "Cough tab with 0.5mg of phosphate"
Expected: confidence = 1.0, type = "exact"
```

### Case-Insensitive Test
```
Source: "COUGH TAB WITH 0.5MG OF PHOSPHATE"
Target: "Cough tab with 0.5mg of phosphate"
Expected: confidence = 0.95, type = "exact"
```

### Fuzzy Match Test
```
Source: "Cough tab with 0.5 phosphate"  (missing "mg of")
Target: "Cough tab with 0.5mg of phosphate"
Expected: confidence = 0.85-0.95, type = "fuzzy"
```

### Whitespace Normalization Test
```
Source: "Cough  tab  with   0.5mg of phosphate"
Target: "Cough tab with 0.5mg of phosphate"
Expected: confidence = 0.93, type = "exact"
```

---

## Regression Testing Checklist

- [ ] Document upload works
- [ ] Text selection highlights properly
- [ ] Search creates annotation
- [ ] Annotations display in list
- [ ] Edit annotation updates
- [ ] Archive annotation hides it
- [ ] Delete annotation removes it
- [ ] API returns correct format
- [ ] Error messages are helpful
- [ ] No console errors
- [ ] No memory leaks
- [ ] All 3 formats supported
- [ ] Confidence scores reasonable
- [ ] Match types correct
- [ ] UI responsive on mobile

---

## Test Data

### Sample Document Content
```
Clinical Trial Report - Phase 2B

The medication treatment included Cough tab with 0.5mg of phosphate 
as the primary active ingredient. This compound has been extensively 
studied and demonstrated excellent safety profile.

Clinical data from multiple trials show that Cough tab with 0.5mg 
of phosphate effectively treats symptoms in patients.
```

### Test Queries
1. "Cough tab with 0.5mg of phosphate" (exact)
2. "Cough tab with 0.5mg" (fuzzy)
3. "COUGH TAB WITH 0.5MG OF PHOSPHATE" (case)
4. "Cough  tab  with   0.5mg of phosphate" (whitespace)
5. "Clinical Trial Report" (paragraph)

---

## Continuous Testing

### Before Committing Code
- [ ] Run full UI workflow (upload → search → annotate)
- [ ] Test API endpoints with curl
- [ ] Check browser console for errors
- [ ] Verify no TypeScript compilation errors
- [ ] Test in multiple browsers

### Before Merging to Main
- [ ] All manual tests pass
- [ ] API tests successful
- [ ] No performance degradation
- [ ] Documentation updated
- [ ] Code reviewed

---

## Troubleshooting Tests

If tests fail, check:

1. **Backend not running?**
   - `curl http://localhost:3000/health`
   - Should return success

2. **Frontend not connecting?**
   - Check browser console (F12)
   - Verify proxy in vite.config.ts
   - Check CORS in backend

3. **Document parsing fails?**
   - Ensure file is valid DOCX/PPTX/PDF
   - Check file size (max 50MB POC)
   - Verify MIME type

4. **No matches found?**
   - Check text exists in document
   - Try exact match first
   - Verify document parsed successfully

---

## Success Criteria

All of the following must pass for "green light":

- ✅ 10/10 manual tests pass
- ✅ All API endpoints work
- ✅ No console errors
- ✅ 3 document formats supported
- ✅ Text matching has reasonable confidence
- ✅ UI is responsive
- ✅ Annotations persist during session
- ✅ Error messages are helpful

---

**Ready to test?** Start with "Test 1: Document Upload" above!
