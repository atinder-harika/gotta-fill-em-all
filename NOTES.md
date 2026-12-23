# Why things are the way they are

## A Chrome side panel
- **Why:** people lose their place when they switch between a form and a help page.
- **How:** the extension opens a side panel that shows the Next.js app, and a content script highlights the matching form fields.
- **Trade-off:** the panel loads the app from a fixed address, so it needs a hosted server to work for other people. The extension also asks for access to every site.

## Search over your own documents
- **How:** an uploaded document is stored in MongoDB with an embedding from Gemini. When you ask something, MongoDB's text search finds up to 5 matches, and Gemini answers from them.
- **Trade-off:** the embeddings are stored but not used for the search yet. Real vector search is the next step.

## The embedding cache
- **Why:** the same question shouldn't pay for a second call to Gemini.
- **How:** a map in memory, kept for 24 hours and at most 1,000 entries. The key is a hash of the full text.
- **The bug:** the key used to be the first 100 characters, so two texts with the same opening shared one embedding.
- **Trade-off:** a restart empties it, and a second server would have its own copy.

## Documents belong to one user
- **The bug:** the hackathon version saved who uploaded a document but never checked it, so every signed-in user could list and search all documents.
- **How:** the list and both searches now filter on the signed-in user. There's no automated test for this yet.

## DigitalOcean Droplet with Docker
- **Why:** one small server, one command to deploy, and it fitted the hackathon's prize.
- **Trade-off:** it costs money every month, so it's switched off.
