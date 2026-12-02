# Preserve Project source identity across imports and refreshes

Project source text belongs to one Project, not to a chat or the credential store. Moving a Standalone chat into a Project moves its history but does not promote chat material to reusable Project sources. File text enters through the GUI; the sidecar fetches URL text without cookies or credentials and updates it only on explicit refresh, preserving a learner's rename.

PDF extraction runs locally: use the text layer first and local OCR when needed, with language data on disk. Page bitmaps never go to a provider. If any page is unreadable, confirmation consumes a pending preview rather than repeating OCR or silently saving a partial document. A PDF replacement and its confirmation can target the same source ID, without creating a parallel source. Text/file replacements use the edit endpoint instead.

Passages retain input separators so a complete document can be reassembled with `join('')`; PDFs preserve page attribution. A replacement reuses passage IDs when both text and page still match so existing solution citations continue to withhold the same passages while practice is unfinished. Internal passage IDs let the sidecar validate citations, but are not part of the learner-facing source metadata.

The Node OCR adapter receives a filesystem path to its shipped language data, not a file URL. If source detail withholds solution passages, the GUI leaves the replacement draft empty rather than prefilling a partial document that could overwrite the original.
